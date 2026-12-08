// Fall replay data. FallRecorder keeps a ring buffer of per-tick snapshots of
// everything the view needs to redraw a moment exactly (climber, rope, cap,
// wind, weather and the rain/fog blend that was on screen, current ledge);
// ledges themselves are redrawn from the
// course at the snapshot's run time (moving ledges follow their path,
// crumbles and collapses are functions of time). It is fed by Session.onTick
// and stops at game over, so it holds the last seconds before the fall.

import { PHYSICS } from '../config.js';
import { liftOutOfRock, segmentCylinderHit } from './cameraMath.js';

function blankSnapshot() {
  return {
    tick: 0,
    time: 0,
    index: 0,
    state: 'ready',
    cause: null,
    pos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    yaw: 0,
    power: 0,
    capOn: true,
    anchor: null,
    cap: { state: 'on', pos: { x: 0, y: 0, z: 0 }, rot: { x: 0, z: 0 } },
    wind: { x: 0, z: 0 },
    weather: 'clear',
    rain: 0, // rain / fog blend shown on screen at that moment (0..1)
    snow: 0, // biome look shown at that moment (0..1 each; the rest is the crags)
    summit: 0,
    fog: 0,
    night: 0, // night blend shown on screen at that moment (0..1)
    battery: 1, // headlamp battery (the beam follows from it and the tick)
  };
}

export class FallRecorder {
  constructor(seconds, dt = PHYSICS.dt) {
    this.capacity = Math.ceil(seconds / dt) + 1;
    this.buffer = Array.from({ length: this.capacity }, blankSnapshot); // preallocated: no per-tick garbage
    this.reset();
  }

  reset() {
    this.outfit = null; // what the climber wore in the recorded run
    this.flights = null; // the run's bird flights (core/wildlife.js; append-only, so any moment can be drawn)
    this.count = 0;
    this.head = 0; // next slot to write
    this.done = false;
  }

  /**
   * Record the session's state after a tick (Session.onTick). `mix` is the
   * rain/fog blend on screen ({rain, fog}), so the replay shows the weather
   * exactly as it looked. Stops after the first game-over tick.
   */
  capture(s, mix = null, night = null) {
    if (this.done) return;
    this.outfit = s.outfit;
    this.flights = s.flights;
    this.climber = s.climber; // the replay draws the run's climber
    const f = this.buffer[this.head];
    f.tick = s.tick;
    f.time = s.time;
    f.index = s.currentIndex;
    f.state = s.state;
    f.cause = s.cause;
    f.pos.x = s.player.pos.x;
    f.pos.y = s.player.pos.y;
    f.pos.z = s.player.pos.z;
    f.vel.x = s.player.vel.x;
    f.vel.y = s.player.vel.y;
    f.vel.z = s.player.vel.z;
    f.yaw = s.player.yaw;
    f.power = s.power;
    f.capOn = s.capOn;
    f.anchor = s.rope ? s.rope.anchor : null;
    f.cap.state = s.cap.state;
    f.cap.pos.x = s.cap.pos.x;
    f.cap.pos.y = s.cap.pos.y;
    f.cap.pos.z = s.cap.pos.z;
    f.cap.rot.x = s.cap.rot.x;
    f.cap.rot.z = s.cap.rot.z;
    f.wind.x = s.wind.x;
    f.wind.z = s.wind.z;
    f.weather = s.weather;
    f.rain = mix ? mix.rain : s.weather === 'rain' ? 1 : 0;
    f.fog = mix ? mix.fog : s.weather === 'fog' ? 1 : 0;
    f.snow = mix?.snow ?? 0;
    f.summit = mix?.summit ?? 0;
    f.night = night ?? s.night;
    f.battery = s.battery;
    this.head = (this.head + 1) % this.capacity;
    this.count = Math.min(this.count + 1, this.capacity);
    if (s.state === 'over') this.done = true;
  }

  /** The recorded snapshots, oldest first (copies, safe to keep). */
  frames() {
    const out = [];
    const start = (this.head - this.count + this.capacity) % this.capacity;
    for (let i = 0; i < this.count; i++) out.push(structuredClone({ ...this.buffer[(start + i) % this.capacity], anchor: null }));
    // anchors are shared course objects: re-attach by reference rather than cloning
    for (let i = 0; i < this.count; i++) out[i].anchor = this.buffer[(start + i) % this.capacity].anchor;
    return out;
  }
}

/** Index of the snapshot at (or nearest to) a tick. */
export function frameIndexAt(frames, tick) {
  if (!frames.length) return -1;
  const i = tick - frames[0].tick;
  return Math.max(0, Math.min(frames.length - 1, i));
}

/**
 * Playback state of a replay: a fractional frame index (the playhead), play /
 * pause and scrubbing. advance() returns how much game time the scene should
 * animate this frame: 0 while paused or scrubbing, so nothing moves on its own.
 */
export class ReplayPlayer {
  constructor(frames, { slowMotion, scrubRate, dt = PHYSICS.dt }) {
    this.frames = frames;
    this.slowMotion = slowMotion;
    this.scrubRate = scrubRate;
    this.dt = dt;
    this.head = 0;
    this.playing = true;
  }

  get last() {
    return this.frames.length - 1;
  }

  get frame() {
    return this.frames[Math.floor(this.head)];
  }

  get progress() {
    return this.last > 0 ? this.head / this.last : 0;
  }

  /** Replayed time since the first frame (s) and the whole length. */
  get time() {
    return this.frame.time - this.frames[0].time;
  }

  get total() {
    return this.frames[this.last].time - this.frames[0].time;
  }

  togglePause() {
    if (!this.playing && this.head >= this.last) this.head = 0; // at the end: play again from the start
    this.playing = !this.playing;
  }

  scrubTo(fraction) {
    this.head = Math.max(0, Math.min(this.last, fraction * this.last));
    this.playing = false;
  }

  /**
   * @param {number} dt         real seconds since the last frame
   * @param {number} scrubDir   -1 / 0 / +1 while an arrow key is held
   * @returns {number} game seconds to animate (0 when paused or scrubbing)
   */
  advance(dt, scrubDir = 0) {
    let animDt = 0;
    if (scrubDir) {
      this.head += (scrubDir * this.scrubRate * dt) / this.dt;
      this.playing = false;
    } else if (this.playing) {
      this.head += (dt * this.slowMotion) / this.dt;
      animDt = dt * this.slowMotion;
    }
    if (this.head >= this.last) {
      this.head = this.last;
      this.playing = false;
    }
    this.head = Math.max(0, this.head);
    return animDt;
  }
}

/**
 * The point of the climber the camera must see: his chest, nudged sideways out
 * of the drawn rock when he is pressed against a pillar (after hitting its
 * side his body overlaps the pillar's corners a little).
 */
export function visiblePoint(climber, rock, cfg, out = { x: 0, y: 0, z: 0 }) {
  out.x = climber.x;
  out.y = climber.y + cfg.chestHeight;
  out.z = climber.z;
  for (const c of rock) {
    if (out.y >= c.top || out.y <= c.bottom) continue;
    const dx = out.x - c.x;
    const dz = out.z - c.z;
    const d = Math.hypot(dx, dz);
    if (d >= c.radius) continue;
    const k = d > 1e-6 ? (c.radius + cfg.bodyClearance) / d : 0;
    out.x = c.x + (d > 1e-6 ? dx * k : c.radius + cfg.bodyClearance);
    out.z = c.z + (d > 1e-6 ? dz * k : 0);
  }
  return out;
}

/** True if nothing in `rock` blocks the straight line from a to b. */
export function lineOfSight(a, b, rock) {
  for (const c of rock) if (segmentCylinderHit(a, b, c) !== null) return false;
  return true;
}

/**
 * Where the replay camera should be: on a circle around the mistake point
 * (`center`) at `angle`, above the climber, pulled in if he is far, and moved
 * (other angles, then higher, then straight above him) until no rock hides
 * his chest. Returns `out` ({x, y, z}); out.clear tells whether he is visible.
 */
export function replayCameraSpot(center, climber, angle, rock, cfg, out = { x: 0, y: 0, z: 0, clear: true }) {
  const target = visiblePoint(climber, rock, cfg);
  const tryAt = (a, extra) => {
    out.x = center.x + Math.sin(a) * cfg.orbitRadius;
    out.z = center.z + Math.cos(a) * cfg.orbitRadius;
    out.y = Math.max(center.y + cfg.orbitHeight, climber.y + cfg.minAbove) + extra;
    // keep him a readable size: pull in along the line of sight
    const dx = out.x - target.x;
    const dy = out.y - target.y;
    const dz = out.z - target.z;
    const d = Math.hypot(dx, dy, dz);
    if (d > cfg.maxViewDistance) {
      const k = cfg.maxViewDistance / d;
      out.x = target.x + dx * k;
      out.y = target.y + dy * k;
      out.z = target.z + dz * k;
    }
    liftOutOfRock(out, rock, cfg.liftMargin);
    return lineOfSight(out, target, rock);
  };
  for (const off of cfg.angleOffsets) {
    for (const extra of cfg.extraHeights) {
      if (tryAt(angle + off, extra)) {
        out.clear = true;
        return out;
      }
    }
  }
  // last resort: straight above him
  out.x = target.x + 0.01;
  out.y = target.y + cfg.overheadHeight;
  out.z = target.z;
  liftOutOfRock(out, rock, cfg.liftMargin);
  out.clear = lineOfSight(out, target, rock);
  return out;
}

/** Orbit angle for a replay at `progress` (0..1): `turns` full circles over the whole replay. */
export function replayOrbitAngle(startAngle, progress, turns) {
  return startAngle + progress * turns * Math.PI * 2;
}
