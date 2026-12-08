// The game rules as a pure, render-free state machine. The browser layer
// (src/game.js) feeds it input and draws whatever state it exposes; tests
// drive it directly.
//
// Time advances only in fixed ticks of PHYSICS.dt (update() turns frame time
// into whole ticks). Every rule, including the charge curve and crumble
// timers, runs per tick, and jumps are recorded with the tick they happened
// on (as is every change of the grip that hooks rope anchors), so a run is
// fully described by its seed and its input list and can be
// replayed exactly at any frame rate (see core/ghost.js).
//
// States:
//   menu     - title screen, nothing simulated
//   ready    - standing on a ledge, may start charging
//   charging - power ping-pongs while the jump is held
//   air      - ballistic flight (also used for falling after a slip/collapse)
//   swinging - hanging from a rope anchor while the grip is held (pendulum)
//   sliding  - skidding across a ledge top after touchdown
//   staggering - pushed towards the edge by a falling rock; holding still recovers
//   over     - fell below the kill line; waiting for restart

import { PHYSICS, CHARGE, AIM, CRUMBLE, SESSION, ROPE, CAP, ROCKS, GOAT, BIRDS } from '../config.js';
import { landsOnGoat, makeFlight, flockCenter } from './wildlife.js';
import { windAt, chargePeriodAt, zoneAt } from './biome.js';
import { climberPhysics, isClimber, DEFAULT_CLIMBER } from './climber.js';
import { rockAt, rockWarning, rockHits, pushDirection } from './rocks.js';
import { batteryStep, beamAt, nightAt } from './night.js';
import { createCap, resetCap, knockCap, capStep } from './cap.js';
import { STILL } from './motion.js';
import { Course, killLineNear, isCheckpointIndex, advanceCrumbles } from './world.js';
import { Scoreboard } from './scoring.js';
import { chargePower, launchVelocity, airTick, slideStep, slideVelocityFromLanding, findAnchor } from './physics.js';
import { clamp, yawTo } from './math.js';
import { randomSeed } from './rng.js';
import { solveJump, solveRopeCrossing, jumpPath } from './solver.js';

/** A jump's power on the CHARGE.powerSteps grid (0..1). Idempotent. */
export const quantizePower = (p) => Math.round(clamp(p, 0, 1) * CHARGE.powerSteps) / CHARGE.powerSteps;
/** A jump's aim offset on the AIM.steps grid, within AIM.maxOffset (cut towards 0). Idempotent. */
export const quantizeAim = (a) => Math.trunc(clamp(a, -AIM.maxOffset, AIM.maxOffset) * AIM.steps) / AIM.steps;

const NO_EVENTS = Object.freeze([]);
const rockScratch = {}; // rockAt output, reused each tick
const goatScratch = {};
const flockScratch = {};
const gustScratch = { x: 0, z: 0 };
const withoutScratch = [];
const dirScratch = {};

/** `list` without `item` (into a reused array). */
function without(list, item) {
  withoutScratch.length = 0;
  for (const l of list) if (l !== item) withoutScratch.push(l);
  return withoutScratch;
}

export class Session {
  constructor({ scoreboard = new Scoreboard(), physics = PHYSICS } = {}) {
    this.baseP = physics; // each run plays with its climber's version of it (start)
    this.P = physics;
    this.climber = DEFAULT_CLIMBER;
    this.scoreboard = scoreboard;
    this.state = 'menu';
    this.events = [];
    this.course = null;
    this.player = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0 };
    this.standing = null;
    this.currentIndex = 0;
    this.aimOffset = 0;
    this.chargeTime = 0;
    this.power = 0;
    this.wind = { x: 0, z: 0 };
    this.killY = -Infinity;
    this.cause = null;
    this.acc = 0;
    this.tick = 0; // fixed ticks since the run started
    this.stateTime = 0;
    this.bonked = false;
    this.recording = null; // { seed, inputs: [{ tick, type: 'jump', power, aimOffset } | { tick, type: 'grip', on }], reachTick, endTick }
    this.grip = false; // jump input held (hooks rope anchors while airborne)
    this.rope = null; // { anchor, length } while swinging
    this.near = { index: -1, ledges: [], anchors: [], rocks: [] }; // cached around currentIndex
    this.rockHits = new Map(); // rock line -> cycle that already hit him (one hit per rock)
    this.rockWarned = new Map(); // rock line -> cycle already announced
    this.rockPending = new Map(); // rock line -> announced cycle not yet past him (for 'rockPassed')
    this.flights = []; // birds that took off this run (core/wildlife.js), in order; a new array every run
    this.bumpedLedge = null; // the ledge a goat just butted him off: no landing on it until he is below its top
    this.zonesSeen = new Set(); // biome zones reached this run
    this.outfit = null; // what the climber wears this run (cosmetic: { cap, jacket, rope, beam }), kept with the run
    this.rockTick = null; // tick of the last rock hit (the mistake, if it loses the run)
    this.battery = 1; // headlamp battery (0..1), per tick: drains while charging, refills standing still
    this.shared = false; // on a course shared with other sessions (race)
    this.tutorial = false; // a tutorial run (never counts)
    this.cap = createCap(); // the woolly cap (core/cap.js)
    this.startIndex = 0; // ledge the run started on (> 0: continued from a checkpoint)
    this.practice = false; // continued from a checkpoint: not counted for the best or the ghost
    this.checkpoint = null; // last checkpoint ledge reached this run
    this.checkpoints = true; // whether checkpoints count in this run (not in the daily climb)
    this.lastJumpTick = 0; // ticks of the events that can be "the mistake" of a fall
    this.fallTick = null;
    this.bonkTick = null;
    this.onTick = null; // optional observer called after every tick (fall replay recorder)
  }

  /**
   * Begin a new run. Without a seed a random one is used. `startIndex` > 0
   * continues from that checkpoint ledge: the score starts there and the run
   * is practice (it never touches the best score). `checkpoints: false` (the
   * daily climb) turns checkpoint detection off.
   */
  start(seed = randomSeed(), { startIndex = 0, checkpoints = true, course = null, shared = Boolean(course), outfit = null, tutorial = false, climber = DEFAULT_CLIMBER } = {}) {
    // the climber of this run: his physics (core/climber.js), kept with the run
    this.climber = isClimber(climber) ? climber : DEFAULT_CLIMBER;
    this.P = climberPhysics(this.climber, this.baseP);
    // `course`: a given course instead of one from the seed. Shared (the race): its
    // clock (moving ledges) and crumble timers are advanced once per tick by the
    // owner (core/race.js); not shared (the tutorial's fixed course): by this session.
    // `tutorial`: a tutorial run, a practice run that never counts for anything.
    this.shared = shared;
    this.course = course ?? new Course(seed);
    if (!this.shared) this.course.setTime(0);
    this.startIndex = startIndex;
    this.tutorial = tutorial;
    this.practice = startIndex > 0 || tutorial;
    this.checkpoints = checkpoints; // false in the daily climb: no checkpoint is noted or announced
    this.checkpoint = startIndex > 0 ? startIndex : null; // last checkpoint reached this run
    this.scoreboard.reset(startIndex, !this.practice);
    const first = this.course.ledge(startIndex);
    this.player.pos = { x: first.x, y: first.top, z: first.z };
    this.player.vel = { x: 0, y: 0, z: 0 };
    this.standing = first;
    this.currentIndex = startIndex;
    this.aimOffset = 0;
    this.chargeTime = 0;
    this.power = 0;
    this.cause = null;
    this.acc = 0;
    this.tick = 0;
    this.bonked = false;
    this.lastJumpTick = 0;
    this.fallTick = null;
    this.bonkTick = null;
    this.rockTick = null;
    this.rockHits.clear();
    this.rockWarned.clear();
    this.rockPending.clear();
    this.flights = []; // (a new array: a fall replay may still hold the last run's)
    this.zonesSeen = new Set([zoneAt(startIndex)]); // zones reached this run ('zone' event the first time)
    this.bumpedLedge = null;
    this.outfit = outfit ? { ...outfit } : null;
    this.battery = 1;
    this.recording = { seed: this.course.seed, inputs: [], reachTick: 0, endTick: null };
    this.grip = false;
    this.rope = null;
    this.near.index = -1;
    resetCap(this.cap);
    this.wind = this.course.windFor(startIndex);
    this.killY = killLineNear(this.course, startIndex);
    this.player.yaw = this.baseYaw;
    this.#setState('ready');
    this.#emit({ type: 'start', seed: this.course.seed });
  }

  /**
   * Show a course behind the title screen without starting a run: the course
   * is laid out and the climber placed on ledge 0, but nothing is simulated
   * until start() is called.
   */
  showMenu(seed = SESSION.menuSeed) {
    this.start(seed);
    this.events.length = 0;
    this.#setState('menu');
  }

  /** The finished (or current) run as replay data: seed, score, length and every jump. */
  get run() {
    if (!this.recording) return null;
    return {
      seed: this.recording.seed,
      startIndex: this.startIndex,
      checkpoints: this.checkpoints, // false: a daily climb (same course rules, no checkpoints)
      tutorial: this.tutorial, // tutorial runs are never kept or shared
      climber: this.climber, // ghosts, codes and replays play it with the same climber
      score: this.score,
      reachTick: this.recording.reachTick,
      ticks: this.recording.endTick ?? this.tick, // the run's length: up to the fall that ended it
      inputs: this.recording.inputs.map((e) => ({ ...e })), // in the order they happened
      outfit: this.outfit ? { ...this.outfit } : null, // cosmetic: the ghost wears it
    };
  }

  /** Run time in seconds (stops at game over). */
  get time() {
    return this.tick * this.P.dt;
  }

  /**
   * Time for the views: the run time, continuing on the game-over screen so
   * what is already in motion there (a collapsing pillar, moving ledges, the
   * ghost) keeps moving while the simulation itself has stopped.
   */
  get viewTime() {
    return this.state === 'over' ? this.time + this.stateTime : this.time;
  }

  /** viewTime in ticks. */
  get viewTick() {
    return Math.round(this.viewTime / this.P.dt);
  }

  /**
   * The tick of the mistake that lost the run: slipping off or the ledge
   * collapsing (the fall), hitting a pillar side, or the jump that missed.
   */
  get mistakeTick() {
    if ((this.cause === 'slipped' || this.cause === 'crumbled') && this.fallTick !== null) return this.fallTick;
    if (this.cause === 'bonked' && this.bonkTick !== null) return this.bonkTick;
    if (this.cause === 'rocked' && this.rockTick !== null) return this.rockTick;
    return this.lastJumpTick;
  }

  /** How far night has fallen where the climber is (0 day .. 1 night). */
  get night() {
    return nightAt(this.currentIndex);
  }

  /** The headlamp beam now ({ intensity, angle, low }), from the battery and the tick. */
  beam(out = {}) {
    return beamAt(this.battery, this.tick, out);
  }

  /** Weather where the climber is (the ledge he stands on or last left). */
  get weather() {
    return this.course ? this.course.ledge(this.currentIndex).weather : 'clear';
  }

  /** Weather on the next ledge (used for the warning a ledge ahead). */
  get nextWeather() {
    return this.course ? this.nextLedge.weather : 'clear';
  }

  /** True while the cap is on the climber's head. */
  get capOn() {
    return this.cap.state === 'on';
  }

  get seed() {
    return this.course?.seed ?? null;
  }

  get score() {
    return this.scoreboard.score;
  }

  get best() {
    return this.scoreboard.best;
  }

  /** True when this run has beaten the previously stored best score. */
  get newBest() {
    return this.scoreboard.newBest;
  }

  get nextLedge() {
    return this.course ? this.course.ledge(this.currentIndex + 1) : null;
  }

  /** Direction from the player to the next ledge; aim offsets are relative to it. */
  get baseYaw() {
    const next = this.nextLedge;
    return next ? yawTo(this.player.pos, next) : 0;
  }

  get aimYaw() {
    return this.baseYaw + this.aimOffset;
  }

  get canRestart() {
    return this.state === 'menu' || (this.state === 'over' && this.stateTime >= SESSION.restartDelay);
  }

  /**
   * A jump (power, aimOffset) that lands on the next ledge from where the
   * climber stands, or null. Used for automated play-testing and tests.
   */
  solveNextJump(opts = {}) {
    if (!this.course) return null;
    const i = this.currentIndex;
    const { target = this.nextLedge, ledges = this.course.nearby(i), ...rest } = opts;
    const sol = solveJump(this.player.pos, target, this.course.windFor(i), ledges, {
      baseYaw: this.baseYaw,
      startTime: this.tick * this.P.dt, // moving ledges: solve for this moment
      baseVel: this.standing?.vel ?? STILL,
      physics: this.P, // this run's climber
      ...rest,
    });
    // ...and for the goat to be out of the way where (and when) he would land
    if (sol && sol.landing && target?.goat) {
      const t = (this.tick + Math.round(sol.flightTime / this.P.dt)) * this.P.dt;
      if (landsOnGoat(target.goat, target, t, sol.landing.x, sol.landing.z, ROCKS.bodyRadius + GOAT.solverMargin, goatScratch)) return null;
    }
    // ...and for birds in the air to pass if the jump would go through them (they clear in well under a crumble's time)
    if (sol && this.#throughBirds(sol, ledges)) return null;
    return sol;
  }

  /** Would this jump fly through a flock that is still in the air (and has not pushed him)? */
  #throughBirds(sol, ledges) {
    const t0 = this.time;
    const live = this.flights.filter((f) => !f.pushed && t0 - f.time <= BIRDS.duration);
    if (!live.length) return false;
    const v = launchVelocity(quantizePower(sol.power), sol.yaw, this.P);
    const base = this.standing?.vel ?? STILL;
    const path = jumpPath(this.player.pos, { x: v.x + base.x, y: v.y + base.y, z: v.z + base.z }, this.course.windFor(this.currentIndex), ledges, this.P);
    const reach = BIRDS.pushRadius + GOAT.solverMargin;
    for (let k = 0; k < path.length; k++) {
      const p = path[k];
      const t = t0 + (k + 1) * this.P.dt;
      for (const f of live) {
        const c = flockCenter(f, t - f.time, flockScratch);
        if (c && Math.hypot(p.x - c.x, p.y + ROCKS.bodyHeight / 2 - c.y, p.z - c.z) < reach) return true;
      }
    }
    return false;
  }

  /**
   * A rope crossing of the gap ahead, if it has an anchor: jump with
   * (power, aimOffset), hold the grip from the jump, let go `releaseAfter`
   * ticks later. Null if there is no anchor or no solution from here.
   */
  solveNextRopeJump() {
    const from = this.standing;
    if (!this.course || !from?.anchor) return null;
    const i = this.currentIndex;
    return solveRopeCrossing(this.player.pos, this.nextLedge, from.anchor, this.course.windFor(i), this.course.nearby(i), {
      baseYaw: this.baseYaw,
      physics: this.P,
    });
  }

  /**
   * Whether the jump input is held. While airborne, holding it hooks a rope
   * anchor in reach and letting go unhooks. Changes are recorded per tick so
   * replays reproduce rope swings exactly.
   */
  setGrip(on) {
    on = Boolean(on);
    if (on === this.grip) return;
    this.grip = on;
    if (this.recording && this.state !== 'menu') this.recording.inputs.push({ tick: this.tick, type: 'grip', on });
  }

  /** The anchor that holding the grip would hook right now (airborne only), or null. */
  get anchorInReach() {
    if (this.state !== 'air' || !this.course) return null;
    return findAnchor(this.player.pos, this.#nearby().anchors, ROPE.reach);
  }

  setAimOffset(offset) {
    this.aimOffset = clamp(offset, -AIM.maxOffset, AIM.maxOffset);
  }

  beginCharge() {
    if (this.state !== 'ready') return false;
    this.chargeTime = 0;
    this.power = 0;
    this.#setState('charging');
    this.#record({ type: 'charge' }); // charging drains the headlamp: replays must charge too
    return true;
  }

  /**
   * Start again after a fall (the two-player race): standing on ledge `index`
   * (or the nearest one before it that has not collapsed), ready to jump.
   */
  respawn(index) {
    let i = index;
    while (i > 0 && this.course.ledge(i).collapsed) i--;
    const l = this.course.ledge(i);
    this.player.pos = { x: l.x, y: l.top, z: l.z };
    this.player.vel = { x: 0, y: 0, z: 0 };
    this.standing = l;
    this.currentIndex = i;
    this.rope = null;
    this.cause = null;
    this.aimOffset = 0;
    this.chargeTime = 0;
    this.power = 0;
    this.near.index = -1;
    this.rockPending.clear();
    this.bumpedLedge = null;
    this.wind = this.course.windFor(i);
    this.killY = killLineNear(this.course, i);
    this.player.yaw = this.baseYaw;
    this.#setState('ready');
    this.#emit({ type: 'respawn', index: i });
    return i;
  }

  /** Drop a held charge without jumping (e.g. the window lost focus). */
  cancelCharge() {
    if (this.state !== 'charging') return false;
    this.chargeTime = 0;
    this.power = 0;
    this.#setState('ready');
    this.#record({ type: 'cancel' });
    return true;
  }

  /** Release a held charge and jump with the current power. */
  release() {
    if (this.state !== 'charging') return false;
    return this.jump(this.power, this.aimOffset);
  }

  /** Jump immediately with an explicit power and aim offset (used by release and tests). */
  jump(power, aimOffset = this.aimOffset) {
    if (this.state !== 'ready' && this.state !== 'charging') return false;
    // on a fixed grid, so a recorded run is exact as small integers (ghosts, challenge codes)
    this.setAimOffset(quantizeAim(aimOffset));
    this.aimOffset = quantizeAim(this.aimOffset); // still on the grid after clamping
    const yaw = this.aimYaw;
    this.power = quantizePower(power);
    const v = launchVelocity(this.power, yaw, this.P);
    const lv = this.standing?.vel ?? STILL; // a moving ledge adds its own velocity to the jump
    this.player.vel = { x: v.x + lv.x, y: v.y + lv.y, z: v.z + lv.z };
    this.player.yaw = yaw;
    this.wind = this.course.windFor(this.standing ? this.standing.index : this.currentIndex);
    this.standing = null;
    this.cause = 'missed';
    this.bonked = false;
    this.recording.inputs.push({ tick: this.tick, type: 'jump', power: this.power, aimOffset: this.aimOffset });
    this.lastJumpTick = this.tick;
    this.fallTick = null;
    this.bonkTick = null;
    this.#setState('air');
    this.#emit({ type: 'jump', power: this.power, yaw });
    return true;
  }

  /** Events since the last call (a shared empty array when there are none). */
  drainEvents() {
    if (this.events.length === 0) return NO_EVENTS;
    const e = this.events;
    this.events = [];
    return e;
  }

  /** Advance by frame time: runs as many whole fixed ticks as have accumulated. */
  update(dt) {
    if (this.state === 'menu' || !this.course) return;
    this.acc += Math.min(dt, this.P.maxFrameDt);
    const h = this.P.dt;
    while (this.acc >= h) {
      this.acc -= h;
      this.step();
    }
  }

  /** Advance exactly one fixed tick (replays and tests drive this directly). */
  step() {
    if (this.state === 'menu' || !this.course) return;
    const h = this.P.dt;
    this.stateTime += h;
    // Nothing is simulated behind the game-over screen: no course, timers, cap,
    // events or onTick. Only the time on that screen counts (restart delay, viewTime).
    if (this.state === 'over') return;
    this.tick++;
    if (!this.shared) this.course.setTime(this.tick * h); // moving ledges follow their paths
    const ride = this.standing;
    if (ride && ride.motion) {
      // carried along by the ledge he stands on (also while charging or sliding)
      this.player.pos.x += ride.delta.x;
      this.player.pos.y = ride.top;
      this.player.pos.z += ride.delta.z;
    }
    if (!this.shared) {
      advanceCrumbles(this.#nearby().ledges, h, this.time, (l) => this.#emit({ type: 'collapse', index: l.index }));
    }
    if (this.standing && this.standing.collapsed) {
      // the ledge under him crumbled away
      this.player.vel = { x: 0, y: 0, z: 0 };
      this.#fallFrom('crumbled');
    }

    switch (this.state) {
      case 'ready':
        this.player.yaw = this.aimYaw;
        break;
      case 'charging':
        this.chargeTime += h;
        this.power = chargePower(this.chargeTime, chargePeriodAt(this.currentIndex, CHARGE.period)); // thin summit air: faster
        this.player.yaw = this.aimYaw;
        break;
      case 'air':
      case 'swinging':
        this.#airStep();
        break;
      case 'sliding':
        this.#slideStep();
        break;
      case 'staggering':
        this.#staggerStep();
        break;
      default:
        break;
    }
    this.#rockStep();
    this.battery = batteryStep(this.battery, this.state, h);
    const capEvent = capStep(this.cap, this.course, this.wind, h, this.P);
    if (capEvent) {
      // where it came down and where he was at that tick (the game handles events later)
      this.#emit({ type: capEvent, ledgeIndex: this.cap.ledge ? this.cap.ledge.index : null, climberIndex: this.currentIndex });
    }
    if (this.onTick) this.onTick(this);
  }

  // --- internals -----------------------------------------------------------

  /** Ledges and anchors around the current index, rebuilt only when the index changes. */
  #nearby() {
    const near = this.near;
    if (near.index !== this.currentIndex) {
      near.index = this.currentIndex;
      this.course.nearby(this.currentIndex, near.ledges); // refilled in place, only when the index changes
      near.anchors.length = 0;
      near.rocks.length = 0;
      for (const l of near.ledges) {
        if (l.anchor) near.anchors.push(l.anchor);
        if (l.rocks) near.rocks.push(l.rocks);
      }
    }
    return near;
  }

  #airStep() {
    const near = this.#nearby();
    const prevVy = this.player.vel.y;
    let ledges = near.ledges;
    if (this.bumpedLedge) {
      if (this.player.pos.y < this.bumpedLedge.top - GOAT.clearMargin) this.bumpedLedge = null; // below it: its sides count again
      else ledges = without(near.ledges, this.bumpedLedge);
    }
    // the wind of this jump (summit gusts swell and drop with the time since the jump, as the generator proved)
    const w = windAt(this.wind, (this.tick - this.lastJumpTick - 1) * this.P.dt, gustScratch);
    const t = airTick(this.player, this.rope, this.grip, w, ledges, near.anchors, this.P);
    this.rope = t.rope;
    if (t.hooked) {
      this.#setState('swinging');
      this.#emit({ type: 'hook' });
    } else if (t.released) {
      this.#setState('air');
      this.#emit({ type: 'unhook' });
    }
    const r = t.result;
    if (r.type === 'land') {
      const goat = r.ledge.goat && landsOnGoat(r.ledge.goat, r.ledge, this.time, this.player.pos.x, this.player.pos.z, ROCKS.bodyRadius, goatScratch);
      if (goat) this.#goatBump(r.ledge, goat);
      else this.#land(r.ledge);
      return;
    }
    this.#birdPush();
    // A strong gust at the top of the jump blows the cap off.
    if (this.cap.state === 'on' && prevVy > 0 && this.player.vel.y <= 0 && Math.hypot(this.wind.x, this.wind.z) >= CAP.gustWind) {
      knockCap(this.cap, this.player.pos, this.player.vel, this.wind, this.currentIndex);
      this.#emit({ type: 'capOff', reason: 'gust' });
    }
    if (r.type === 'bonk' && !this.bonked) {
      this.bonked = true;
      this.bonkTick = this.tick;
      if (this.cause === 'missed') this.cause = 'bonked'; // a slip or collapse stays the cause
      this.#emit({ type: 'bonk', index: r.ledge.index });
    }
    const timedOut = this.state === 'air' && this.stateTime > this.P.maxFlightTime;
    if (this.player.pos.y < this.killY || timedOut) {
      this.#setState('over');
      this.recording.endTick = this.tick;
      this.scoreboard.save();
      this.#emit({ type: 'gameover', cause: this.cause, score: this.score, best: this.best, capOn: this.capOn });
    }
  }

  /**
   * He came down on the goat: butted up and away from it, fast enough to clear
   * the rim, and that ledge does not catch him (he falls past it).
   */
  #goatBump(ledge, goat) {
    const p = this.player.pos;
    let dx = p.x - goat.x;
    let dz = p.z - goat.z;
    let d = Math.hypot(dx, dz);
    if (d < 1e-6) {
      dx = p.x - ledge.x;
      dz = p.z - ledge.z;
      d = Math.hypot(dx, dz);
    }
    if (d < 1e-6) {
      dx = Math.sin(this.player.yaw);
      dz = Math.cos(this.player.yaw);
      d = 1;
    }
    dx /= d;
    dz /= d;
    // distance along (dx, dz) to the rim, and the speed that clears it before he is back down at the top
    const px = p.x - ledge.x;
    const pz = p.z - ledge.z;
    const b = px * dx + pz * dz;
    const toRim = -b + Math.sqrt(Math.max(0, b * b - (px * px + pz * pz - ledge.radius * ledge.radius)));
    const flight = (2 * GOAT.bumpUp) / this.P.gravity;
    const speed = Math.max(GOAT.bumpSpeed * (this.P.knockScale ?? 1), (toRim + GOAT.clearMargin) / flight);
    p.y = ledge.top;
    this.player.vel = { x: dx * speed, y: GOAT.bumpUp, z: dz * speed };
    this.rope = null;
    if (this.state !== 'air') this.#setState('air');
    this.cause = 'goat';
    this.bumpedLedge = ledge;
    this.#emit({ type: 'goatBump', index: ledge.index, x: goat.x, z: goat.z });
    if (this.cap.state === 'on') {
      knockCap(this.cap, p, this.player.vel, this.wind, ledge.index);
      this.#emit({ type: 'capOff', reason: 'goat' });
    }
  }

  /** Flying through a flock that took off: a small push along their flight, once per flight. */
  #birdPush() {
    if (!this.flights.length) return;
    const p = this.player.pos;
    for (const f of this.flights) {
      if (f.pushed) continue;
      const c = flockCenter(f, this.time - f.time, flockScratch);
      if (!c || Math.hypot(p.x - c.x, p.y + ROCKS.bodyHeight / 2 - c.y, p.z - c.z) > BIRDS.pushRadius) continue;
      f.pushed = true;
      const push = BIRDS.push * (this.P.knockScale ?? 1); // a light climber is pushed harder
      this.player.vel.x += f.dirX * push;
      this.player.vel.z += f.dirZ * push;
      this.#emit({ type: 'birdPush', index: f.index });
    }
  }

  /** A landing close to resting birds (on this ledge or a neighbour) makes them take off. */
  #startleFlocks(ledge) {
    const p = this.player.pos;
    for (let k = ledge.index - 1; k <= ledge.index + 1; k++) {
      if (k < 0 || k >= this.course.length) continue;
      const flock = this.course.ledge(k).flock;
      if (!flock || this.flights.some((f) => f.index === k)) continue;
      if (Math.hypot(p.x - flock.x, p.z - flock.z) > BIRDS.triggerRange) continue;
      // they swirl up around him, then fly off across the course (to the side their ledge is on), not along his path
      const next = this.course.ledge(ledge.index + 1);
      const nx = next.x - p.x;
      const nz = next.z - p.z;
      const n = Math.hypot(nx, nz) || 1;
      const side = (flock.x - p.x) * (nz / n) - (flock.z - p.z) * (nx / n) >= 0 ? 1 : -1;
      this.flights.push(makeFlight(flock, this.time, p.x, p.y, p.z, { x: (side * nz) / n, z: (-side * nx) / n }));
      this.#emit({ type: 'flockTakeoff', index: k });
    }
  }

  #land(ledge) {
    const vel = this.player.vel;
    const impact = -vel.y;
    this.standing = ledge;
    this.currentIndex = ledge.index;
    this.rope = null;
    const scored = this.scoreboard.reach(ledge.index);
    if (scored) this.recording.reachTick = this.tick;
    // The landing first, with everything a listener needs: several ticks run per
    // frame, so by the time it is handled the climber may already have slipped off.
    // The more specific events below come after it, so their messages win.
    this.#emit({
      type: 'land',
      index: ledge.index,
      ledge,
      x: this.player.pos.x,
      z: this.player.pos.z,
      ledgeX: ledge.x, // where the ledge was at that tick (moving ledges keep moving)
      ledgeZ: ledge.z,
      top: ledge.top,
      scored,
      impact,
      score: this.score,
      battery: this.battery,
    });
    this.#startleFlocks(ledge);
    const zone = zoneAt(ledge.index);
    if (!this.zonesSeen.has(zone)) {
      this.zonesSeen.add(zone);
      this.#emit({ type: 'zone', zone, index: ledge.index });
    }
    if (this.cap.state === 'resting' && this.cap.ledge === ledge) {
      resetCap(this.cap); // picks it up and puts it back on
      this.#emit({ type: 'capPickup' });
    } else if (this.cap.state === 'on' && impact >= CAP.hardLanding) {
      knockCap(this.cap, this.player.pos, vel, this.wind, ledge.index);
      this.#emit({ type: 'capOff', reason: 'landing' });
    }
    if (this.checkpoints && isCheckpointIndex(ledge.index) && (this.checkpoint === null || ledge.index > this.checkpoint)) {
      this.checkpoint = ledge.index;
      this.#emit({ type: 'checkpoint', index: ledge.index });
    }
    if (ledge.crumbly && ledge.crumbleLeft === null) {
      ledge.crumbleLeft = CRUMBLE.delay;
      ledge.crumbleStart = this.time;
      this.#emit({ type: 'crumbleStart', index: ledge.index });
    }
    // the slide is relative to the ledge, which carries him along
    const lv = ledge.vel ?? STILL;
    this.player.vel = slideVelocityFromLanding({ x: vel.x - lv.x, y: vel.y - lv.y, z: vel.z - lv.z }, this.P, ledge); // icy: a slight slide
    this.aimOffset = 0;
    this.wind = this.course.windFor(ledge.index);
    this.killY = killLineNear(this.course, ledge.index);
    this.#setState('sliding');
  }

  /** Falling rocks around him: announce each one, and react to a hit (once per rock). */
  #rockStep() {
    const rocks = this.#nearby().rocks;
    if (!rocks.length) return;
    const t = this.time;
    const r = rockScratch;
    for (const line of rocks) {
      const under = line.overIndex === null ? null : this.course.ledges[line.overIndex];
      if (rockWarning(line, t, under) > 0) {
        const cycle = Math.floor((t - line.phase + ROCKS.warnLead) / line.period);
        if (this.rockWarned.get(line) !== cycle) {
          this.rockWarned.set(line, cycle);
          this.rockPending.set(line, cycle);
          this.#emit({ type: 'rockWarning', x: line.x, y: line.refY, z: line.z });
        }
      }
      rockAt(line, t, r, under);
      if (r.active && this.rockHits.get(line) !== r.cycle && rockHits(r, line.radius, this.player.pos)) {
        this.rockHits.set(line, r.cycle);
        if (this.state === 'air' || this.state === 'swinging') this.#rockHitInAir(r);
        else if (this.standing) this.#rockHitOnLedge(r);
      }
      this.#rockPassed(line, r);
    }
  }

  /**
   * An announced rock that is down past his level (or gone) without hitting
   * him was dodged: 'rockPassed' with its horizontal distance (achievements).
   * Events only, the rules do not depend on it.
   */
  #rockPassed(line, r) {
    const c = this.rockPending.get(line);
    if (c === undefined) return;
    const past = r.cycle > c || (r.cycle === c && (!r.active || r.y < line.refY - 2 * line.radius));
    if (!past) return;
    this.rockPending.delete(line);
    if (this.rockHits.get(line) === c || this.state === 'over') return;
    const distance = Math.hypot(line.x - this.player.pos.x, line.z - this.player.pos.z);
    this.#emit({ type: 'rockPassed', distance });
  }

  /** Rising, or still above the top of some ledge around him (a bobbing one at its highest)? */
  #couldStillLand() {
    if (this.player.vel.y > 0) return true;
    const y = this.player.pos.y + ROCKS.missedMargin;
    for (const l of this.#nearby().ledges) {
      if (l.collapsed) continue;
      const m = l.motion;
      const top = m && m.axis === 'bob' ? m.base.top + m.amplitude : l.top;
      if (y >= top) return true;
    }
    return false;
  }

  /** Knocked sideways (off a rope too), pushed down a little, and the cap flies off. */
  #rockHitInAir(rock) {
    const v = this.player.vel;
    const blamed = this.#couldStillLand();
    if (blamed) this.rockTick = this.tick;
    if (this.rope) {
      this.rope = null;
      this.#setState('air');
    }
    const dir = pushDirection(rock, this.player.pos, { x: -v.z, z: v.x }, dirScratch);
    const knock = ROCKS.airKnock * (this.P.knockScale ?? 1);
    v.x += dir.x * knock;
    v.z += dir.z * knock;
    v.y = Math.min(v.y, rock.vy * ROCKS.airDownShare);
    // only blame the rock if the jump could still have worked: one that has
    // already missed (falling below every top) stays a miss for the game-over screen and replay
    if (blamed) this.cause = 'rocked';
    if (this.cap.state === 'on') {
      knockCap(this.cap, this.player.pos, v, this.wind, this.currentIndex);
      this.#emit({ type: 'capOff', reason: 'rock' });
    }
    this.#emit({ type: 'rockHit', where: 'air' });
  }

  /**
   * Staggers towards the edge (outwards from the ledge centre); a charge is
   * lost. The push is never so strong that holding still would not stop him
   * short of the edge, so standing still always saves him (and a climber
   * waiting off-centre, hit by rock after rock, ends up at the margin, not off).
   */
  #rockHitOnLedge(rock) {
    const l = this.standing;
    this.rockTick = this.tick;
    // outwards: from the ledge centre through him (away from the rock if he stands right at the centre)
    const dir = pushDirection(l, this.player.pos, { x: this.player.pos.x - rock.x, z: this.player.pos.z - rock.z }, dirScratch);
    const room = l.radius - Math.hypot(this.player.pos.x - l.x, this.player.pos.z - l.z) - ROCKS.staggerEdgeMargin;
    // (harder for a light climber, but never so hard that holding still would not stop him short of the edge)
    const speed = Math.min(ROCKS.staggerSpeed * (this.P.knockScale ?? 1), Math.sqrt(2 * ROCKS.staggerMu * this.P.gravity * Math.max(0, room)));
    this.player.vel.x = dir.x * speed; // relative to the ledge, like a slide
    this.player.vel.y = 0;
    this.player.vel.z = dir.z * speed;
    this.chargeTime = 0;
    this.power = 0;
    this.cause = 'rocked';
    this.#setState('staggering');
    this.#emit({ type: 'rockHit', where: 'ledge' });
  }

  /** Off balance: friction brings him to a stop unless he holds the jump input, then he slides much further. */
  #staggerStep() {
    const mu = ROCKS.staggerMu * (this.grip ? ROCKS.staggerHeldShare : 1);
    const r = slideStep(this.player, this.standing, this.P.dt, this.P, mu);
    if (r === 'stopped') this.#setState('ready');
    else if (r === 'off') this.#fallFrom('rocked');
  }

  #slideStep() {
    const r = slideStep(this.player, this.standing, this.P.dt, this.P);
    if (r === 'stopped') this.#setState('ready');
    else if (r === 'off') this.#fallFrom('slipped');
  }

  #fallFrom(cause) {
    // leaving the ledge: the slide velocity was relative to it
    const lv = this.standing?.vel ?? STILL;
    this.player.vel.x += lv.x;
    this.player.vel.y = lv.y;
    this.player.vel.z += lv.z;
    this.standing = null;
    this.cause = cause;
    this.fallTick = this.tick;
    this.#setState('air');
    this.#emit({ type: 'fall', cause });
  }

  #record(input) {
    if (this.recording && this.state !== 'menu') this.recording.inputs.push({ tick: this.tick, ...input });
  }

  #setState(s) {
    this.state = s;
    this.stateTime = 0;
  }

  #emit(e) {
    this.events.push(e);
  }
}
