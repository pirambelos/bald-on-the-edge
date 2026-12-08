// Procedural course generation. A course is an endless, lazily extended list
// of ledges (stone pillars / cliff tops) plus the wind that blows while
// jumping off each ledge. Everything derives from one seed, and generation is
// chunk-independent and time-independent: extending to N ledges always yields
// the same N ledges, whenever it happens (new ledges are placed from the rest
// position of the previous one, never from where a moving ledge happens to be).
//
// Reachability guarantee: every candidate ledge is verified with the jump
// solver (from the previous ledge's centre, under that ledge's wind, with at
// most WORLD.solverMaxPower power and within the aim limit). Candidates that
// fail are shrunk (closer, flatter, calmer) until they pass.

import { WORLD, PHYSICS, LEDGE_WINDOW, KILL_WINDOW, WEATHER, MOTION, CHECKPOINT, ROCKS, GOAT, BIRDS, BIOMES } from '../config.js';
import { drawWildlife, makeGoat, makeFlock } from './wildlife.js';
import { drawBiome, summitWind, zoneAt } from './biome.js';
import { CLIMBER_IDS, climberPhysics } from './climber.js';

/** Every climber's physics: each crossing is proven for each of them. */
const ALL_PHYSICS = () => CLIMBER_IDS.map((id) => climberPhysics(id));
import { pathClearOfRocks } from './rocks.js';
import { STILL, makeMotion, applyMotion } from './motion.js';
import { createRng } from './rng.js';
import { clamp, lerp, dirFromYaw } from './math.js';
import { solveLedgeToLedge, solveRopeCrossing, solveMovingCrossing, jumpPath } from './solver.js';
import { launchVelocity } from './physics.js';

/** Checkpoint ledges: every CHECKPOINT.every ledges (not the start ledge). */
export function isCheckpointIndex(index) {
  return index > 0 && index % CHECKPOINT.every === 0;
}

export function difficultyAt(index) {
  return clamp(index / WORLD.difficultyRamp, 0, 1);
}

/** A ledge record. Runtime state (crumble timer, collapse) is declared here too. */
export function makeLedge(index, x, z, top, radius, extra = {}) {
  return {
    index,
    x,
    z,
    top,
    radius,
    bottom: WORLD.floorY,
    crumbly: false,
    anchor: null, // rope anchor {x, y, z} hanging in the gap after this ledge, or null
    rocks: null, // falling-rock line over the gap after this ledge (core/rocks.js), or null
    goat: null, // a goat wandering on this ledge's top (core/wildlife.js), or null
    icy: false, // an icy top (snow zone): much slipperier, a slight slide after every landing (core/biome.js)
    flock: null, // a flock of birds resting on this ledge's top (core/wildlife.js), or null
    weather: 'clear', // 'clear' | 'rain' | 'fog' while standing on / jumping from this ledge
    motion: null, // moving ledges: path (core/motion.js); x/z/top are then the current position
    vel: STILL, // current velocity (moving ledges)
    delta: STILL, // movement during the last update (moving ledges)
    prevTop: null, // top before the last update (moving ledges)
    look: 0, // visual variation seed in [0,1)
    crumbleLeft: null, // seconds until collapse once a crumbly ledge is stepped on; null = not started
    crumbleStart: null, // run time (s) the crumbling started
    collapsed: false,
    collapseTime: null, // run time (s) it collapsed (views animate from it, so replays can scrub)
    ...extra,
  };
}

/**
 * Seeded weather stretches: clear until WEATHER.firstAt, then alternating
 * clear stretches and rain or fog stretches. Its own RNG stream, advanced
 * once per ledge in order, so it is chunk-independent.
 */
export class WeatherPlan {
  constructor(seed) {
    this.rng = createRng(`${seed}#weather`);
    this.kind = 'clear';
    this.left = WEATHER.firstAt + this.#length(WEATHER.firstClear);
  }

  #length([min, max]) {
    return min + Math.floor(this.rng.next() * (max - min + 1));
  }

  /** Weather of the next ledge in order. */
  next() {
    while (this.left <= 0) {
      if (this.kind === 'clear') {
        this.kind = this.rng.chance(WEATHER.rainShare) ? 'rain' : 'fog';
        this.left = this.#length(this.kind === 'rain' ? WEATHER.rainLength : WEATHER.fogLength);
      } else {
        this.kind = 'clear';
        this.left = this.#length(WEATHER.clearLength);
      }
    }
    this.left--;
    return this.kind;
  }
}

/**
 * Crossing proofs are pure functions of the two ledges and the wind, and the
 * same course is generated several times (the run, the ghost's copy, the next
 * attempt on the same seed), so their results are cached.
 */
const proofCache = new Map();

function cachedProof(parts, prove) {
  const key = parts.join('|');
  if (proofCache.has(key)) return proofCache.get(key);
  const ok = Boolean(prove());
  if (proofCache.size >= WORLD.proofCacheSize) proofCache.delete(proofCache.keys().next().value);
  proofCache.set(key, ok);
  return ok;
}

/** Everything about a ledge that a crossing proof depends on (rest position, size, surface, motion). */
function ledgeKey(l) {
  const b = l.motion ? l.motion.base : l;
  const m = l.motion;
  return [b.x, b.z, b.top, l.radius, l.weather, l.icy ? 'icy' : '', m ? `${m.axis},${m.amplitude},${m.period},${m.phase},${m.dir.x},${m.dir.z}` : '-'].join(',');
}

/** A wind for proof cache keys (with its summit gust). */
function windKey(w) {
  return w.gust ? `${w.x},${w.z},${w.gust.amp},${w.gust.period},${w.gust.phase}` : `${w.x},${w.z}`;
}

function makeWind(rng, index) {
  const d = difficultyAt(index);
  const max = lerp(WORLD.maxWindEasy, WORLD.maxWindHard, d);
  const strength = index === 0 ? max * WORLD.firstWindFactor * rng.next() : max * Math.sqrt(rng.next());
  const angle = rng.range(0, Math.PI * 2);
  return { x: Math.sin(angle) * strength, z: Math.cos(angle) * strength };
}

export class Course {
  constructor(seed) {
    this.seed = String(seed);
    this.rng = createRng(this.seed);
    this.ledges = [];
    this.winds = []; // winds[i] blows while jumping off ledge i
    this.heading = 0;
    this.weatherPlan = new WeatherPlan(this.seed);
    this.motionRng = createRng(`${this.seed}#motion`); // own stream: motion never shifts the layout's randomness
    this.movers = []; // ledges with a motion path
    this.rocksRng = createRng(`${this.seed}#rocks`); // own stream too
    this.wildRng = createRng(`${this.seed}#wildlife`); // and the animals
    this.biomeRng = createRng(`${this.seed}#biome`); // and the biomes (icy ledges, summit gusts)
    this.time = 0;
    const first = makeLedge(0, 0, 0, 0, WORLD.startRadius, { look: this.rng.next(), weather: this.weatherPlan.next() });
    this.ledges.push(first);
    this.winds.push(makeWind(this.rng, 0));
    // further ledges are generated on demand (ensure / ledge / range), one at a time
  }

  get length() {
    return this.ledges.length;
  }

  /** Make sure at least `count` ledges exist. */
  ensure(count) {
    while (this.ledges.length < count) this.#generateNext();
  }

  ledge(i) {
    this.ensure(i + 1);
    return this.ledges[i];
  }

  windFor(i) {
    this.ensure(i + 2);
    return this.winds[i];
  }

  /** Ledges with index in [from, to] (clamped), generating as needed. */
  range(from, to) {
    this.ensure(to + 1);
    return this.ledges.slice(Math.max(0, from), to + 1);
  }

  /** Place every moving ledge at run time t (seconds). Called by the session each tick. */
  setTime(t) {
    this.time = t;
    for (const l of this.movers) applyMotion(l, t);
  }

  /** The ledges that matter around index i: collisions, crumble timers, jump solving. */
  nearby(i, out = null) {
    if (!out) return this.range(i - LEDGE_WINDOW.behind, i + LEDGE_WINDOW.ahead);
    // fill a reused array instead of slicing a new one
    const from = Math.max(0, i - LEDGE_WINDOW.behind);
    const to = i + LEDGE_WINDOW.ahead;
    this.ensure(to + 1);
    out.length = 0;
    for (let k = from; k <= to; k++) out.push(this.ledges[k]);
    return out;
  }

  #generateNext() {
    const rng = this.rng;
    const prev = this.ledges[this.ledges.length - 1];
    // place from where prev rests, not where a moving prev happens to be right now
    const rest = prev.motion ? prev.motion.base : prev;
    const wind = this.winds[prev.index];
    const index = prev.index + 1;
    const d = difficultyAt(index);

    // Draw every random value up front so retries don't change the stream
    // consumption pattern (keeps generation stable and easy to reason about).
    const radius = clamp(
      lerp(WORLD.maxRadius, WORLD.minRadius, d) * rng.range(1 - WORLD.radiusJitter, 1 + WORLD.radiusJitter),
      WORLD.minRadius,
      WORLD.maxRadius,
    );
    let gap = rng.range(WORLD.minGap, lerp(WORLD.maxGapEasy, WORLD.maxGapHard, d));
    this.heading = clamp(
      this.heading + rng.range(-WORLD.headingStep, WORLD.headingStep),
      -WORLD.maxHeadingDrift,
      WORLD.maxHeadingDrift,
    );
    // bias heights back towards the middle of the allowed band
    const mid = (WORLD.topMin + WORLD.topMax) / 2;
    let dh =
      rng.range(-WORLD.heightStepDown, lerp(WORLD.heightStepUpEasy, WORLD.heightStepUpHard, d)) -
      (rest.top - mid) * WORLD.heightPull;
    // (the random draw happens first, so checkpoints don't shift the stream)
    const crumbly =
      index >= WORLD.crumbleFrom && rng.chance(lerp(WORLD.crumbleChanceEasy, WORLD.crumbleChanceHard, d)) && !isCheckpointIndex(index);
    const look = rng.next();
    const baseWind = makeWind(rng, index); // (drawn here, in the layout stream's order)
    const anchorRoll = rng.next();
    const anchorAlong = rng.range(...WORLD.anchorAlong);
    const anchorSide = rng.range(-WORLD.anchorSide, WORLD.anchorSide);
    const anchorRise = rng.range(...WORLD.anchorRise);
    const weather = this.weatherPlan.next(); // known before solving: rain changes how ledges grip
    const rr = this.rocksRng;
    const rockDraw = {
      roll: rr.next(),
      along: rr.range(...ROCKS.along),
      side: rr.range(-ROCKS.side, ROCKS.side),
      radius: rr.range(...ROCKS.radius),
      period: rr.range(...ROCKS.period),
      phase: rr.next(), // fraction of the period
    };
    const wild = drawWildlife(this.wildRng); // same number of draws for every ledge
    const bio = drawBiome(this.biomeRng); // same number of draws for every ledge
    const icy = zoneAt(index) === 'snow' && bio.icyRoll < BIOMES.icy.chance && !isCheckpointIndex(index);
    const nextWind = zoneAt(index) === 'summit' ? summitWind(baseWind, bio) : baseWind; // the summit: stronger, gusty
    const mr = this.motionRng;
    const moveRoll = mr.next();
    const bob = mr.chance(MOTION.bobShare);
    const moveAmp = mr.range(...(bob ? MOTION.bobAmplitude : MOTION.sideAmplitude));
    const movePeriod = mr.range(...MOTION.period);
    const movePhase = mr.range(0, Math.PI * 2);
    const moves = index >= MOTION.from && !crumbly && moveRoll < MOTION.chance && !isCheckpointIndex(index);
    const dir = dirFromYaw(this.heading);
    const place = (g, top) => {
      const dist = prev.radius + g + radius;
      const x = rest.x + dir.x * dist;
      const z = rest.z + dir.z * dist;
      const ledge = makeLedge(index, x, z, top, radius, { crumbly, look, weather, icy });
      if (moves) {
        ledge.motion = makeMotion({
          axis: bob ? 'bob' : 'side',
          amplitude: moveAmp,
          period: movePeriod,
          phase: movePhase,
          dir: { x: dir.z, z: -dir.x }, // across the course
          base: { x, z, top },
        });
        ledge.vel = { x: 0, y: 0, z: 0 };
        ledge.delta = { x: 0, y: 0, z: 0 };
      }
      return ledge;
    };
    // A gap with a moving ledge on either side must be crossable at some moment of the cycle.
    // ...and possible for every climber (core/climber.js).
    const crossable = (cand, wind) =>
      ALL_PHYSICS().every((P) =>
        cachedProof(['cross', P.climber, ledgeKey(prev), ledgeKey(cand), windKey(wind)], () =>
          prev.motion || cand.motion
            ? solveMovingCrossing(prev, cand, wind, MOTION.departSamples, WORLD.solverMaxPower, P)
            : solveLedgeToLedge(prev, cand, wind, [prev, cand], P),
        ),
      );

    let ledge = null;
    let w = wind;
    for (let attempt = 0; attempt < WORLD.generateAttempts; attempt++) {
      const cand = place(gap, clamp(rest.top + dh, WORLD.topMin, WORLD.topMax));
      if (crossable(cand, w)) {
        ledge = cand;
        break;
      }
      gap = Math.max(WORLD.minShrunkGap, gap * WORLD.gapShrink);
      dh *= WORLD.heightShrink;
      if (attempt >= WORLD.windShrinkFromAttempt) w = { ...w, x: w.x * WORLD.windShrink, z: w.z * WORLD.windShrink }; // (a summit gust stays)
    }
    if (!ledge) {
      // Last resort: a short, level, calm hop that is always makeable.
      w = { x: 0, z: 0 };
      ledge = place(WORLD.fallbackGap, rest.top);
      ledge.motion = null; // the fallback hop is always still...
      ledge.icy = false; // ...and never icy
      ledge.vel = STILL;
      ledge.delta = STILL;
    }
    this.winds[prev.index] = w;
    if (prev.index >= WORLD.anchorFrom && anchorRoll < WORLD.anchorChance && !prev.motion && !ledge.motion) {
      prev.anchor = placeAnchor(prev, ledge, w, anchorAlong, anchorSide, anchorRise);
    }
    // (not after a crumbly ledge: waiting there for the gap between rocks would make it collapse)
    if (prev.index >= ROCKS.from && rockDraw.roll < ROCKS.chance && !prev.motion && !ledge.motion && !prev.anchor && !prev.crumbly) {
      prev.rocks = placeRocks(prev, ledge, w, rockDraw);
    }
    // A goat only where waiting on the ledge before for it to leave always works:
    // both ledges still and firm, no rocks over the gap, no checkpoint.
    if (
      index >= GOAT.from &&
      wild.goatRoll < GOAT.chance &&
      !ledge.motion &&
      !ledge.crumbly &&
      !prev.motion &&
      !prev.crumbly &&
      !prev.rocks &&
      !isCheckpointIndex(index)
    ) {
      ledge.goat = makeGoat(ledge, dir, wild);
    }
    if (index >= BIRDS.from && wild.flockRoll < BIRDS.chance && !ledge.goat && !ledge.motion) ledge.flock = makeFlock(ledge, wild);
    this.ledges.push(ledge);
    this.winds.push(nextWind);
    if (ledge.motion) {
      this.movers.push(ledge);
      applyMotion(ledge, this.time);
    }
  }
}

/**
 * A falling-rock line over the gap between two still ledges. Kept only if it
 * stays clear of both ledge centres (standing there is always safe) and the
 * proven jump across can be made without being hit at some departure moment
 * of the rock cycle, i.e. by waiting for the gap between rocks.
 */
function placeRocks(from, to, wind, d) {
  const line = makeRockLine(from, to, d);
  if (!line) return null;
  const { x, z } = line;
  // every climber must find a gap between the rocks
  const ok = ALL_PHYSICS().every((P) =>
    cachedProof(['rocks', P.climber, ledgeKey(from), ledgeKey(to), windKey(wind), x, z, d.radius, d.period, line.phase], () => {
      const sol = solveLedgeToLedge(from, to, wind, [from, to], P);
      if (!sol) return false;
      const start = { x: from.x, y: from.top, z: from.z };
      const path = jumpPath(start, launchVelocity(sol.power, sol.yaw, P), wind, [from, to], P);
      for (let k = 0; k < ROCKS.departSamples; k++) {
        if (pathClearOfRocks(path, line, (k / ROCKS.departSamples) * line.period, P.dt)) return true;
      }
      return false;
    }),
  );
  return ok ? line : null;
}

/**
 * The rock line over the gap from -> to for draws d ({ along, side, radius,
 * period, phase }), or null if it would come too close to a ledge centre.
 * No crossing proof (placeRocks adds it; the tutorial course is tested).
 */
export function makeRockLine(from, to, d) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const len = Math.hypot(dx, dz) || 1;
  const x = from.x + dx * d.along + (-dz / len) * d.side;
  const z = from.z + dz * d.along + (dx / len) * d.side;
  const clear = ROCKS.centerClearance + d.radius;
  if (Math.hypot(x - from.x, z - from.z) < clear || Math.hypot(x - to.x, z - to.z) < clear) return null;
  const over = [from, to].find((l) => Math.hypot(x - l.x, z - l.z) < l.radius);
  const endY = over ? over.top : WORLD.floorY;
  const line = {
    x,
    z,
    radius: d.radius,
    period: d.period,
    phase: d.phase * d.period,
    y0: Math.max(from.top, to.top) + ROCKS.dropHeight,
    endY,
    refY: over ? over.top : Math.max(from.top, to.top), // where the shadow shows (the climber's level)
    overIndex: over ? over.index : null, // the ledge under the line, if any (it may collapse)
  };
  return line;
}

/**
 * An anchor in the gap between two ledges, kept only if the rope can carry the
 * climber across (the plain jump was already proven by the generator).
 */
function placeAnchor(from, to, wind, along, side, rise) {
  const anchor = makeAnchor(from, to, along, side, rise);
  const start = { x: from.x, y: from.top, z: from.z };
  // a rope every climber can use
  const ok = ALL_PHYSICS().every((P) =>
    cachedProof(['rope', P.climber, ledgeKey(from), ledgeKey(to), anchor.x, anchor.y, anchor.z, windKey(wind)], () =>
      solveRopeCrossing(start, to, anchor, wind, [from, to], { physics: P }),
    ),
  );
  return ok ? anchor : null;
}

/**
 * Advance the crumble timers of `ledges` by dt; a ledge whose timer runs out
 * collapses at run time `time` and `onCollapse(ledge)` is called. Used by a
 * session for its own course, or once per tick for a shared (race) course.
 */
export function advanceCrumbles(ledges, dt, time, onCollapse) {
  for (const l of ledges) {
    if (l.crumbleLeft === null || l.collapsed) continue;
    l.crumbleLeft -= dt;
    if (l.crumbleLeft <= 0) {
      l.crumbleLeft = 0;
      l.collapsed = true;
      l.collapseTime = time;
      onCollapse?.(l);
    }
  }
}

/** Lowest ledge top among ledges around an index; used for the fall/game-over line. */
export function killLineNear(course, index) {
  let min = Infinity;
  for (const l of course.range(index - KILL_WINDOW.behind, index + KILL_WINDOW.ahead)) min = Math.min(min, l.top);
  return min - PHYSICS.fallMargin;
}

/** A rope anchor over the gap from -> to (no proof: placeAnchor adds it; the tutorial course is tested). */
export function makeAnchor(from, to, along, side, rise) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const len = Math.hypot(dx, dz) || 1;
  return {
    x: from.x + dx * along + (-dz / len) * side,
    y: Math.max(from.top, to.top) + rise,
    z: from.z + dz * along + (dx / len) * side,
  };
}
