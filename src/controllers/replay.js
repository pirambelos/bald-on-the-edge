// "Watch the fall": records the last seconds of every run and, on the
// game-over screen, plays them back in slow motion. Each frame it turns the
// playhead into a scene state (the same shape Game draws the live game from)
// and places its own camera circling the mistake; Game does the drawing.

import { FallRecorder, frameIndexAt, ReplayPlayer, replayOrbitAngle } from '../core/replay.js';
import { beamAt } from '../core/night.js';
import { CAMERA, REPLAY, A11Y_VIEW } from '../viewConfig.js';
import { A11Y } from '../view/accessibility.js';
import { ReplayCamera } from '../view/replayCamera.js';

export class ReplayController {
  /**
   * @param {object} deps
   * @param {import('../hud.js').Hud} deps.hud
   * @param {import('../input.js').Input} deps.input
   * @param {() => import('../core/session.js').Session} deps.session
   * @param {THREE.Camera} deps.camera        the scene camera (moved while watching)
   * @param {() => number} deps.cameraYaw     the live camera's yaw (the replay starts from that side)
   */
  constructor({ hud, input, session, camera, cameraYaw }) {
    this.hud = hud;
    this.input = input;
    this.session = session;
    this.cameraYaw = cameraYaw;
    this.recorder = new FallRecorder(REPLAY.seconds);
    this.state = null; // playback state while watching
    this.camera = new ReplayCamera(camera);
    // the scene state handed to Game each frame (reused)
    this.scene = { dt: 0, index: 0, time: 0, climber: null, cap: null, highlight: null, streakY: 0, weather: 'clear', rain: 0, fog: 0, wind: null, angle: 0, night: 0, beam: {}, outfit: null, flights: null };
    hud.onReplayControls({
      onWatch: () => this.open(),
      onPlayPause: () => this.state?.player.togglePause(),
      onScrub: (f) => this.state?.player.scrubTo(f),
      onClose: () => this.close(),
    });
  }

  get active() {
    return this.state !== null;
  }

  /** Session.onTick: record the state after every tick, with the rain/fog/night blend shown on screen. */
  capture(s, weatherMix, night) {
    this.recorder.capture(s, weatherMix, night);
  }

  reset() {
    this.recorder.reset();
  }

  get canWatch() {
    return this.recorder.count > 1;
  }

  open() {
    const s = this.session();
    if (s.state !== 'over' || this.state) return;
    const frames = this.recorder.frames();
    if (frames.length < 2) return;
    const mistake = frames[frameIndexAt(frames, s.mistakeTick)];
    this.state = {
      player: new ReplayPlayer(frames, { slowMotion: REPLAY.slowMotion, scrubRate: REPLAY.scrubRate }),
      center: { x: mistake.pos.x, y: mistake.pos.y + CAMERA.targetHeight, z: mistake.pos.z },
      startAngle: this.cameraYaw() + Math.PI, // start roughly from the side the player was watching
    };
    this.camera.reset();
    this.input.drainEvents();
    this.hud.showReplay(true);
  }

  close() {
    if (!this.state) return;
    const s = this.session();
    this.state = null;
    s.course.setTime(s.viewTime); // put moving ledges back where the game-over screen shows them
    this.input.drainEvents();
    this.hud.showReplay(false);
    this.onClosed?.(); // (Game: back to the run history when the replay came from there)
  }

  /**
   * Handle the replay's input and move the playhead. Returns the scene state
   * for this frame, or null if the replay was closed.
   */
  advance(dt) {
    const input = this.input;
    input.update(dt);
    for (const e of input.drainEvents()) {
      if (e.type === 'back') {
        this.close();
        return null;
      }
      if (e.type === 'press' || e.type === 'confirm') this.state.player.togglePause();
      else if (e.type === 'photo' && this.onPhoto?.()) return null; // photo mode freezes this very moment (Game)
    }
    const r = this.state;
    const p = r.player;
    // game time to animate: 0 while paused or scrubbing, so nothing moves on its own
    const animDt = p.advance(dt, (input.left ? -1 : 0) + (input.right ? 1 : 0));
    const f = p.frame;
    this.session().course.setTime(f.time); // moving ledges where they were
    const v = this.scene;
    v.dt = animDt;
    v.index = f.index;
    v.time = f.time;
    v.climber = f;
    v.cap = f.cap;
    v.highlight = null;
    v.streakY = f.pos.y;
    v.weather = f.weather;
    v.rain = f.rain;
    v.fog = f.fog;
    v.snow = f.snow; // the biome look of that moment
    v.summit = f.summit;
    v.wind = f.wind;
    v.night = f.night;
    v.outfit = this.recorder.outfit; // he wears what he wore in that run
    v.build = this.recorder.climber; // and is the climber of that run
    v.flights = this.recorder.flights; // the birds of that run (drawn for the replayed moment)
    beamAt(f.battery, f.tick, v.beam); // the beam as it was (battery + flicker pattern of that tick)
    v.angle = replayOrbitAngle(r.startAngle, p.progress, A11Y.reducedMotion ? A11Y_VIEW.reducedOrbitTurns : REPLAY.turns); // calmer with reduced motion
    return v;
  }

  /** Circle the mistake, keeping the climber in view (never hidden by rock). */
  placeCamera(v, rock) {
    this.camera.update(v.dt, this.state.center, v.climber.pos, v.angle, rock);
  }

  /** Lowest point the scene focus (sky, shadows) follows down to. */
  get focusFloor() {
    return this.state.center.y - CAMERA.targetHeight;
  }

  /** Play/pause, slider and time readout. */
  showControls() {
    const p = this.state.player;
    this.hud.setReplayState(p.playing, p.progress, p.time, p.total);
  }
}
