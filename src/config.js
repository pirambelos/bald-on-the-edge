// Gameplay tuning: every number that shapes the rules lives here, so balance
// changes never require hunting through modules. Rendering tuning is in
// src/viewConfig.js, colours in src/theme.js, user-facing text in src/strings.js.

const DEG = Math.PI / 180;

export const PHYSICS = {
  gravity: 20, // m/s^2, snappier than real gravity so jumps feel punchy
  launchPitch: 50 * DEG, // fixed takeoff angle above the horizon
  minSpeed: 4, // launch speed at 0% power (m/s)
  maxSpeed: 15.5, // launch speed at 100% power (m/s)
  dt: 1 / 120, // fixed simulation step (s)
  maxFrameDt: 0.1, // longest frame the simulation accepts (s); longer frames are clamped
  landingKeep: 0.35, // fraction of horizontal speed kept as slide after touchdown
  muGrip: 0.9, // friction coefficient on the safe inner part of a ledge
  muRim: 0.1, // friction coefficient on the slippery rim
  rimStart: 0.72, // rim begins at this fraction of the ledge radius
  sideHitEpsilon: 0.02, // feet must be this far below a top to count as a side hit (m)
  sideRestitution: 0.25, // bounce off pillar sides
  sidePushOut: 0.01, // how far outside the rim a side hit puts the body (m)
  fallMargin: 12, // game over once this far below the lowest nearby ledge top
  maxFlightTime: 8, // safety cap for simulations (s)
};

/**
 * Weather along the course, decided per ledge by the course seed (its own RNG
 * stream, so it doesn't disturb the ledge layout). The weather of a ledge is
 * the weather while standing on it and jumping from it.
 */
export const WEATHER = {
  firstAt: 10, // ledges before this are always clear
  firstClear: [0, 4], // clear ledges before the first weather stretch
  clearLength: [4, 9], // ledges per stretch (inclusive ranges)
  rainLength: [3, 6],
  fogLength: [2, 5],
  rainShare: 0.5, // chance a weather stretch is rain rather than fog
  rain: {
    rimStart: 0.55, // the slippery rim starts further in (wider rim)
    muGrip: 0.55, // wet tops are slicker
    muRim: 0.06,
  },
};

/** Moving ledges: from ledge 15 on, some ledges drift sideways or bob on a fixed sine path. */
export const MOTION = {
  from: 15,
  chance: 0.25,
  bobShare: 0.4, // share of moving ledges that bob up and down (the rest drift sideways)
  sideAmplitude: [0.8, 1.8], // m, either side of the rest position
  bobAmplitude: [0.5, 1.2], // m, above and below
  period: [4, 7], // s for a full cycle
  departSamples: 16, // departure moments across a cycle tried when proving a jump
};

/**
 * Falling rocks: from ledge 15 on, rocks break off the cliffs high above some
 * gaps and fall along a fixed vertical line, on a fixed schedule (period and
 * phase per gap), so they come at the same moments for the same course.
 */
export const ROCKS = {
  from: 15,
  chance: 0.3,
  along: [0.05, 0.95], // where the fall line crosses the gap (fraction from the departure ledge; near the ends it passes over a ledge's rim)
  side: 0.8, // max sideways offset of the fall line (m)
  centerClearance: 0.6, // plus the rock radius: the fall line keeps this far from both ledge centres, so standing there is safe (m)
  // (no rock line after a crumbly ledge: waiting there for the gap between rocks would make it collapse)
  radius: [0.45, 0.75], // rock size (m)
  period: [3.5, 6], // s between two rocks on the same line
  dropHeight: 14, // rocks break off this far above the higher of the two tops (m)
  gravity: 20, // m/s^2
  warnLead: 0.8, // the shadow and the crumbling sound start this long before a rock breaks off (s)
  bodyRadius: 0.35, // the climber as a capsule for hits (m)
  bodyHeight: 1.8,
  airKnock: 4.5, // sideways speed a rock gives a climber in the air (m/s)
  airDownShare: 0.25, // share of the rock's downward speed passed on to him
  missedMargin: 0.05, // falling this far below every top he could still land on, the jump has already missed (m)
  staggerSpeed: 2.4, // a rock hitting him on a ledge pushes him towards the edge at up to this speed (m/s)...
  staggerEdgeMargin: 0.25, // ...but never so fast that, holding still, he would stop closer than this to the edge (m)
  staggerMu: 0.6, // friction while staggering, holding still...
  staggerHeldShare: 0.25, // ...and the share of it left while he holds the jump input (off balance)
  departSamples: 24, // departure moments across the rock period tried when proving a crossing
};

/**
 * Mountain wildlife (core/wildlife.js). Like the rocks, the goats are pure
 * functions of run time, so every replay of a course sees them in the same
 * place; the birds take off when the climber lands near them (deterministic
 * from the run's inputs). Its own RNG stream: the layout never shifts.
 */
export const GOAT = {
  from: 20,
  chance: 0.25,
  // only on still, firm, non-checkpoint ledges reached from a still, firm ledge with no rocks over the gap,
  // so waiting on the ledge before for the goat to leave always works
  stay: [6, 9], // s on the ledge top per visit (wandering)...
  away: [3, 4.5], // ...then this long on its outcrop beside the ledge: the top is free (s)
  hop: 0.5, // a hop between the outcrop and the top takes this long; it is not on the top meanwhile (s)
  hopHeight: 0.7, // (m)
  wander: 0.55, // waypoints within this fraction of the ledge radius
  speed: 0.7, // walking speed (m/s)
  pause: [0.8, 2.2], // standing still at each waypoint (s)
  bodyRadius: 0.45, // landing within this plus ROCKS.bodyRadius of it bumps him off (m)
  bumpSpeed: 3.5, // he is butted away at least this fast (m/s)...
  bumpUp: 3.5, // ...and up (m/s), fast enough to clear the rim
  clearMargin: 0.4, // past the rim (m)
  outcropGap: 0.45, // the outcrop sits this far outside the rim, across the course (m)
  outcropDrop: 0.5, // and this far below the top (m)
  solverMargin: 0.4, // solveNextJump (autoplay, tests) keeps this much extra room from the goat (m)
};

export const BIRDS = {
  from: 6,
  chance: 0.22,
  count: [5, 9], // birds in a flock
  restSpread: 0.5, // they rest within this fraction of the ledge radius from its centre
  triggerRange: 4.5, // a landing this close (horizontal, m) startles them (also from the neighbouring ledges)
  burst: 0.9, // first they swirl up to around his head (s)...
  duration: 4.5, // ...then fly off across the course, rising, until gone (s)
  speed: 3.2, // (m/s)
  rise: 1.6, // (m/s)
  headHeight: 1.6, // where they swirl around him (m above his feet)
  swirl: 1.1, // flock radius (m)
  pushRadius: 1.4, // flying through the flock centre this close (m)...
  push: 1.6, // ...pushes him this much along their flight (m/s), once per flight
};

/**
 * Biomes along the climb (core/biome.js): zones by ledge index. Their own RNG
 * stream ('#biome'), so the layout never shifts. Icy ledges and the summit's
 * gusts are part of the generator's proofs, so every crossing stays possible.
 */
export const BIOMES = {
  zones: [
    { id: 'crags', from: 0 },
    { id: 'snow', from: 60 },
    { id: 'summit', from: 120 },
  ],
  blend: 4, // the look blends over this many ledges around each border
  icy: {
    chance: 0.35, // of the ledges in the snow zone (not checkpoints)
    friction: 0.4, // an icy top's friction is this share of the normal one (rim and middle)
    landingKeep: 0.45, // share of the landing's horizontal speed kept as a slide (normally PHYSICS.landingKeep 0.35)
    minSlide: 0.5, // and always at least this slide (m/s) along the landing direction
  },
  summit: {
    windFactor: 1.35, // stronger wind
    gustAmp: [0.25, 0.45], // gusts: the wind swells and drops by this share during a jump...
    gustPeriod: [0.7, 1.3], // ...this often (s), timed from the jump so the generator can prove it
    chargeFactor: 0.75, // thin air: the power bar's cycle is this much shorter
  },
};

/**
 * Nightfall and the headlamp. Night falls with progress along the course
 * (by ledge index), and the headlamp battery is simulated per tick, so the
 * ghost, the daily climb, checkpoints and the fall replay match their run.
 */
export const NIGHT = {
  startLedge: 40, // the sky starts darkening when the climber reaches this ledge...
  endLedge: 50, // ...and it is full night from here on
  batteryDrain: 0.22, // battery per second while charging a jump
  batteryRefill: 0.1, // battery per second while standing still
  lowBattery: 0.3, // below this the beam flickers and narrows
  lowDim: 0.6, // share of brightness lost when the battery is empty
  beamAngle: 0.42, // headlamp cone half-angle (rad)...
  lowBeamAngle: 0.2, // ...narrowed to this with an empty battery
  flickerTicks: 6, // the flicker changes every this many ticks
  flickerChance: 0.7, // chance of a dark flicker per block, at an empty battery
  flickerDim: 0.15, // brightness during a dark flicker
};

/** Two-player race on one screen (core/race.js). */
export const RACE = {
  players: 2,
  goal: 30, // first to stand on this ledge wins
  respawnDelay: 2.5, // after a fall: seconds of countdown before starting again from the last ledge stood on
  graceSeconds: 20, // after the winner finishes, the other player has this long to finish too
  // controls: keyboard per player (codes) and one gamepad each (index = player)
  keys: [
    { left: 'KeyA', right: 'KeyD', charge: 'KeyW' },
    { left: 'ArrowLeft', right: 'ArrowRight', charge: 'ArrowUp' },
  ],
  padDeadzone: 0.25, // stick deflection ignored
  padChargeButton: 0, // the bottom face button (A / Cross)
};

export const ROPE = {
  reach: 3.6, // an anchor can be hooked when it is this close to the climber's feet (m)
  minLength: 1.2, // shortest rope (m)
};

export const CAP = {
  headHeight: 1.7, // where the cap sits above the feet (m)
  gustWind: 3.0, // wind (m/s^2) at the top of a jump that blows the cap off
  hardLanding: 12.5, // landing speed (m/s) that knocks the cap off
  inheritVelocity: 0.9, // share of the climber's velocity the cap keeps when knocked off
  kickUp: 1, // extra upward speed when knocked off (m/s)
  kickWind: 1.5, // extra speed downwind when knocked off (m/s)
  gravityFactor: 0.7, // a woolly cap falls slower than a climber
  windFactor: 1.5, // and the wind pushes it harder
  drag: 0.6, // horizontal air drag (1/s)
  spinX: 7, // tumbling rates while flying (rad/s)
  spinZ: 4.5,
  lostDepth: 25, // gone once this far below the nearest ledge top (m)
  maxFlightTime: 10, // gone if still flying after this long (s)
  ledgeWindow: 2, // ledges either side of the cap checked for landing and hits
};

export const CHARGE = {
  period: 2.2, // seconds for a full 0 -> 1 -> 0 power cycle (ping-pong)
  powerSteps: 2048, // a jump's power is rounded to 1/2048: replays and challenge codes store it in 12 bits
};

export const AIM = {
  maxOffset: 75 * DEG, // how far the aim may deviate from the next ledge direction
  keyRate: 1.4, // rad/s when steering with arrows or A/D
  touchGain: 1.6, // multiplier for relative touch dragging
  steps: 1024, // a jump's aim offset is cut to 1/1024 rad (towards 0, about 0.06 deg): stored in 12 bits
  padDeadzone: 0.25, // gamepad stick: ignore smaller tilts (buttons: SETTINGS.pad)
};

export const WORLD = {
  floorY: -60, // pillars extend down to here (hidden in mist)
  startRadius: 3,
  minRadius: 1.25,
  maxRadius: 2.4,
  radiusJitter: 0.15, // +-15% random variation around the difficulty radius
  minGap: 1.4, // edge-to-edge gap (m)
  maxGapEasy: 2.6,
  maxGapHard: 6.2,
  difficultyRamp: 40, // ledge index at which difficulty is maxed
  headingStep: 0.45, // max random turn of the course per ledge (rad)
  maxHeadingDrift: 0.65, // radians the course may bend away from +Z
  heightStepDown: 2.6, // a new ledge may be up to this much lower...
  heightStepUpEasy: 1.6, // ...or this much higher at difficulty 0...
  heightStepUpHard: 2.6, // ...and this much higher at full difficulty
  heightPull: 0.15, // fraction of the offset from the band's middle pulled back per ledge
  topMin: -7,
  topMax: 9,
  maxWindEasy: 1.0, // m/s^2 lateral acceleration
  maxWindHard: 4.5,
  firstWindFactor: 0.3, // the first jump's wind is at most this fraction of the easy maximum
  crumbleFrom: 5, // first ledge index that may crumble
  crumbleChanceEasy: 0.12,
  crumbleChanceHard: 0.3,
  solverMaxPower: 0.88, // generated jumps must be makeable with at most this power
  proofCacheSize: 4000, // crossing proofs remembered across courses (same seed generated again)
  // Shrinking an unreachable candidate until the solver accepts it:
  generateAttempts: 12,
  gapShrink: 0.8,
  minShrunkGap: 0.8,
  heightShrink: 0.7,
  windShrinkFromAttempt: 6,
  windShrink: 0.7,
  fallbackGap: 1, // last resort: a calm, level hop with this gap (m)
  // Rope anchors hanging in some gaps (the gap after ledge i, for i >= anchorFrom):
  anchorFrom: 8,
  anchorChance: 0.35,
  anchorAlong: [0.4, 0.6], // where along the gap, as a fraction from the departure ledge
  anchorSide: 0.6, // max sideways offset from the line between the ledges (m)
  anchorRise: [2.6, 4.2], // height above the higher of the two tops (m)
};

/** Ledges considered around the current index (collisions, crumble timers, solver). */
export const LEDGE_WINDOW = { behind: 3, ahead: 4 };

/** Ledges scanned for the lowest top when placing the game-over line. */
export const KILL_WINDOW = { behind: 3, ahead: 6 };

export const SOLVER = {
  powerSteps: 200, // power samples scanned for a sign change
  bisections: 30, // refinement steps once a bracket is found
  maxSettleSteps: 20000, // cap on simulated slide steps after touchdown
  floorMargin: 0.05, // a simulated jump stops once it falls this far below the target's highest top
  // Proving an anchored gap can be crossed with the rope:
  ropePowers: [0.55, 0.5, 0.6, 0.45, 0.65, 0.4, 0.7, 0.35, 0.75, 0.8, 0.3, 0.85, 0.9, 0.95, 1], // tried in this order
  ropeAimOffsets: [0, 0.1, -0.1], // around the direction of the anchor (rad)
  maxSwingTicks: 360, // how long a swing is simulated before giving up
  releaseStride: 2, // release moments tried every this many ticks of the swing
};

export const CRUMBLE = {
  delay: 2.4, // seconds between touchdown and collapse
};

export const SESSION = {
  restartDelay: 0.6, // seconds before a game-over screen accepts input
  menuSeed: 'title', // course shown behind the title screen when no seed is fixed
};

export const STORAGE_KEY = 'bald-on-the-edge.best';

export const CHECKPOINT = {
  every: 20, // ledges 20, 40, 60, ... are checkpoints (never crumbly, never moving)
  storageKey: 'bald-on-the-edge.checkpoint', // last checkpoint of the last run, for a reload on the game-over screen
};

export const DAILY = {
  storageKey: 'bald-on-the-edge.daily',
  formatVersion: 1,
  attempts: 3, // runs per day; the best counts
  historyDays: 7, // days shown on the start screen
  keepDays: 60, // days kept in storage
  seedPrefix: 'daily-', // seed = prefix + UTC date, e.g. daily-2026-12-02
};

export const GHOST = {
  storageKey: 'bald-on-the-edge.ghosts', // best run per course seed (replay data)
  enabledKey: 'bald-on-the-edge.ghost-enabled',
  formatVersion: 5, // 2: inputs with rope grips; 3: layouts from rest positions; 4: charge start/cancel (headlamp battery); 5: power/aim on a grid
  maxRuns: 10, // seeds kept; the lowest-scoring runs are dropped first
};

/**
 * Outfits: cosmetic items for the climber in four slots. Item colours are in
 * theme.js OUTFIT_COLORS, names in strings.js. An item is unlocked when it is
 * a default item or the achievement that rewards it is unlocked.
 * Cosmetic only: not part of the ghost rules fingerprint.
 */
export const OUTFIT = {
  slots: ['cap', 'jacket', 'rope', 'beam'],
  items: {
    cap: ['blue', 'rose', 'scarlet', 'gold', 'snow', 'forest'],
    jacket: ['teal', 'violet', 'orange', 'slate', 'crimson', 'gold'],
    rope: ['hemp', 'lime', 'scarlet', 'azure', 'gold'],
    beam: ['warm', 'red', 'ice', 'green', 'violet'],
  },
  // unlocked from the start; the default outfit of player 1 (solo) and of player 2 (race)
  free: { cap: ['blue', 'rose'], jacket: ['teal', 'violet'], rope: ['hemp'], beam: ['warm'] },
  defaults: [
    { cap: 'blue', jacket: 'teal', rope: 'hemp', beam: 'warm' },
    { cap: 'rose', jacket: 'violet', rope: 'hemp', beam: 'warm' },
  ],
};

/**
 * Achievements. Each is "stat >= goal", where the stat is counted in one run
 * (scope 'run', back to 0 every run) or over all runs (scope 'total', saved).
 * Stats (core/achievements.js):
 *   run:   maxIndex (highest ledge), ropeCrossings (rope swings that land on a
 *          ledge further up), rimStreak (landings in a row on new ledges clear
 *          of the slippery rim), rainLedges / movingLedges (new ledges landed
 *          in the rain / on moving ledges), darkLowLandings (new ledges landed
 *          in the dark with a low battery), darkLedges (new ledges in full night)
 *   total: rocksDodged (rocks that fell past within dodgeRange without hitting
 *          him), jumps, capPickups, dailyCapClimbs (daily attempts ended at
 *          dailyMinScore or higher with the cap never knocked off), raceWins
 * Practice runs (from a checkpoint) do not count; in the two-player race only
 * the win counts. Every achievement rewards one item.
 */
export const ACHIEVEMENTS = {
  storageKey: 'bald-on-the-edge.progress',
  formatVersion: 1,
  dodgeRange: 4, // a rock counts as dodged if it fell past this close (m, horizontal)
  darkFrom: 0.5, // "in the dark": nightAt(ledge) at least this
  dailyMinScore: 10, // a daily climb this high or higher counts as finished
  list: [
    { id: 'ledge10', stat: 'maxIndex', scope: 'run', goal: 10, reward: ['rope', 'lime'] },
    { id: 'ledge25', stat: 'maxIndex', scope: 'run', goal: 25, reward: ['cap', 'scarlet'] },
    { id: 'ledge50', stat: 'maxIndex', scope: 'run', goal: 50, reward: ['cap', 'gold'] },
    { id: 'ledge75', stat: 'maxIndex', scope: 'run', goal: 75, reward: ['jacket', 'gold'] },
    { id: 'firstRope', stat: 'ropeCrossings', scope: 'run', goal: 1, reward: ['rope', 'scarlet'] },
    { id: 'rope10', stat: 'ropeCrossings', scope: 'run', goal: 10, reward: ['rope', 'gold'] },
    { id: 'sureFooted', stat: 'rimStreak', scope: 'run', goal: 15, reward: ['jacket', 'orange'] },
    { id: 'rain10', stat: 'rainLedges', scope: 'run', goal: 10, reward: ['rope', 'azure'] },
    { id: 'moving10', stat: 'movingLedges', scope: 'run', goal: 10, reward: ['beam', 'green'] },
    { id: 'rocks20', stat: 'rocksDodged', scope: 'total', goal: 20, reward: ['jacket', 'slate'] },
    { id: 'lowBattery', stat: 'darkLowLandings', scope: 'run', goal: 3, reward: ['beam', 'red'] },
    { id: 'nightOwl', stat: 'darkLedges', scope: 'run', goal: 10, reward: ['beam', 'ice'] },
    { id: 'capBack', stat: 'capPickups', scope: 'total', goal: 1, reward: ['cap', 'forest'] },
    { id: 'dailyCap', stat: 'dailyCapClimbs', scope: 'total', goal: 1, reward: ['cap', 'snow'] },
    { id: 'raceWin', stat: 'raceWins', scope: 'total', goal: 1, reward: ['jacket', 'crimson'] },
    { id: 'jumps500', stat: 'jumps', scope: 'total', goal: 500, reward: ['beam', 'violet'] },
  ],
};

/** Shareable challenge codes (core/challenge.js). */
export const CHALLENGE = {
  prefix: 'BOTE-', // codes look like BOTE-<base64url>
  formatVersion: 1, // layout of the code's bytes
  maxName: 16, // characters of the sender's name kept in a code
  nameKey: 'bald-on-the-edge.name', // (before profiles: the sender's name; now the active profile's name is sent, the old value is kept in the profile)
};

/**
 * The interactive tutorial (core/tutorial.js): a fixed, hand-built course
 * and the steps taught on it. Each ledge entry: gap (edge to edge from the
 * ledge before, m), radius, top, side (sideways shift, m), wind (blowing while
 * jumping OFF this ledge, m/s^2), and optional crumbly / anchor (over the gap
 * after it: along, side, rise) / rocks (over the gap after it: along, side,
 * radius, period, phase) / goat (stay, away, phase, seed, side).
 * Steps: start ledge (retries start there after a fall), goal ledge, and what
 * else must have happened: 'aim' (the aim moved), 'settle' (standing still on
 * the goal), 'rope' (a rope swing during the step).
 */
export const TUTORIAL = {
  seed: 'tutorial',
  storageKey: 'bald-on-the-edge.tutorial',
  aimMoved: 0.12, // rad of steering that counts as having aimed
  fillerGap: 2, // calm ledges past the end (only ever seen in the distance)
  fillerRadius: 2.6,
  course: [
    { radius: 3, top: 0 }, // 0: start
    { gap: 2, radius: 2.4, top: 0.3 }, // 1: first jump
    { gap: 2.2, radius: 2.3, top: 0.6, side: 1.5 }, // 2: aim
    { gap: 2.4, radius: 2.3, top: 0.4 }, // 3: reached against the crosswind off 2
    { gap: 2.2, radius: 1.5, top: 0.6 }, // 4: small, slippery rim
    { gap: 9.5, radius: 2.6, top: -1.5 }, // 5: too far to jump: the rope over the gap 4 -> 5
    { gap: 2, radius: 1.9, top: -1.2, crumbly: true }, // 6: crumbling
    { gap: 2.1, radius: 2.4, top: -0.9 }, // 7: past it; rocks over 7 -> 8
    { gap: 2.6, radius: 2.4, top: -0.7 }, // 8
    { gap: 2.2, radius: 2.5, top: -0.4 }, // 9: a goat
  ],
  winds: { 2: { x: 3.2, z: 0 } }, // departure ledge -> wind (a crosswind for the wind step)
  anchor: { from: 4, along: 0.5, side: 0, rise: 3.6 },
  rocks: { from: 7, along: 0.5, side: 0, radius: 0.6, period: 3.6, phase: 0.3 },
  goat: { on: 9, stay: 6.5, away: 3.8, phase: 0.2, seed: 7, side: 1 },
  steps: [
    { id: 'charge', from: 0, goal: 1 },
    { id: 'aim', from: 1, goal: 2, needs: 'aim' },
    { id: 'wind', from: 2, goal: 3 },
    { id: 'rim', from: 3, goal: 4, needs: 'settle' },
    { id: 'rope', from: 4, goal: 5, needs: 'rope' },
    { id: 'crumble', from: 5, goal: 7 },
    { id: 'rocks', from: 7, goal: 8 },
    { id: 'goat', from: 8, goal: 9 },
  ],
};

/**
 * Accessibility and control settings (core/settings.js), saved in storage.
 * Keys are KeyboardEvent.code values; gamepad buttons are standard-mapping
 * indices. Race keys are per player (the solo keys are separate).
 */
export const SETTINGS = {
  storageKey: 'bald-on-the-edge.settings',
  formatVersion: 1,
  keys: {
    charge: ['Space'],
    left: ['ArrowLeft', 'KeyA'],
    right: ['ArrowRight', 'KeyD'],
    confirm: ['Enter', 'NumpadEnter'],
    restart: ['KeyR'],
    ghost: ['KeyG'],
    mute: ['KeyM'],
    checkpoint: ['KeyC'],
    back: ['Escape'],
    photo: ['KeyP'],
  },
  pad: { charge: 0, back: 1, confirm: 9, photo: 3 },
  raceKeys: RACE.keys, // (defaults: W A D and the arrow keys)
  chargeModes: ['hold', 'tap'], // hold: press to charge, release to jump; tap: tap to start charging, tap again to jump
  flags: ['reducedMotion', 'captions', 'largeText', 'highContrast'],
  languages: ['en', 'pt-BR'], // (texts: src/strings/<code>.js)
};

/** On-screen captions for important sounds (core/captions.js). */
export const CAPTIONS = {
  gustWind: 3, // a ledge whose wind is at least this strong (m/s^2) gets a gust caption on landing
  repeatGap: 1.5, // the same caption is not repeated within this many seconds of run time
};

/**
 * Photo mode (core/photo.js): a free camera around the frozen climber. The
 * camera stays within maxDistance of him (and minDistance away), with a clear
 * line of sight, so it never goes inside rock.
 */
export const PHOTO = {
  minDistance: 0.7, // m from the climber's chest
  maxDistance: 9,
  targetHeight: 1.1, // the point it orbits / focuses: his chest, above his feet (m)
  rockMargin: 0.35, // stays this far in front of rock between it and him (m)
  speed: 3, // flying speed (m/s)
  lookSpeed: 1.6, // rad/s with keys or a stick
  maxPitch: 1.45, // rad up / down
  fov: [20, 100], // degrees
  roll: 0.6, // tilt, rad either way
  filters: ['none', 'mono', 'sepia', 'warm', 'cool', 'vivid'],
  frames: ['none', 'border', 'film', 'vignette'],
  sizes: [1, 2, 3], // saved picture: times the screen's resolution
};

/**
 * Adaptive music (core/music.js decides, sound/music.js plays; no audio
 * files). Keys are MIDI note numbers of the root; tempos in beats per minute.
 */
export const MUSIC = {
  calm: { tempo: 72, key: 57 }, // the start screen: A
  tempo: { crags: 100, snow: 96, summit: 110 },
  keys: { crags: 57, snow: 62, summit: 52 }, // A, D, E
  nightShift: -3, // at night the key drops (and the instruments darken)
  nightFrom: 0.5, // night blend from which the night instruments play
  drumsFrom: [5, 20, 45], // ledge heights adding kick, then hats, then snare and busier hats
  pulseSteps: 6, // the charge pulse rises in this many steps with the power
  tensionHold: 2.5, // a falling rock keeps the tense layer on this long after its warning (s)
  stepsPerBeat: 4, // 16th notes
  beatsPerBar: 4,
  lookahead: 0.25, // notes are scheduled this far ahead on the audio clock (s)
};

/** Run history and lifetime statistics (core/history.js). */
export const HISTORY = {
  storageKey: 'bald-on-the-edge.history',
  formatVersion: 1,
  maxRuns: 50, // runs listed (the oldest is dropped first)
  maxReplays: 10, // the newest runs keep their replay (a challenge code of the run)
  budget: 60000, // characters of storage at most: replays, then the oldest runs, go first to stay under it
  modes: ['normal', 'daily', 'checkpoint', 'challenge', 'race'],
};

/**
 * The climbers to choose from (core/climber.js). Each is PHYSICS with these
 * factors; the generator proves every crossing for every climber.
 *   speed: launch speed (farther jumps)       swing: gravity while on the rope (a faster pendulum)
 *   slip: friction on slippery rims and ice   wind: how hard the wind pushes
 *   knock: how hard rocks, birds and the goat push him
 */
export const CLIMBERS = {
  ids: ['sturdy', 'wiry'],
  sturdy: { speed: 1, swing: 1, slip: 1, wind: 1, knock: 1 },
  wiry: { speed: 1.06, swing: 1.3, slip: 0.7, wind: 1.3, knock: 1.35 },
};

/**
 * Graphics quality (core/quality.js decides; viewConfig.js QUALITY_VIEW says
 * what each level draws). Presentation only: nothing that affects play changes.
 */
export const QUALITY = {
  levels: ['low', 'medium', 'high'],
  meanwhile: 'medium', // while the first launch is still measuring
  fastLevel: 'high', // the automatic choice when the game runs fast enough
  minFps: 30, // slower than this in the first seconds of play: Low
  warmup: 1, // s of play ignored first (shaders compiling, the course building)...
  window: 4, // ...then the frame rate is measured over this long
  software: /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic|mesa offscreen/i, // renderer names without hardware acceleration
};

/**
 * Local player profiles (core/profiles.js). Every key the game stores lives
 * under `${dataPrefix}<id>.` (the suffix after `prefix` unchanged); the list
 * of profiles and the active one under indexKey.
 */
export const PROFILES = {
  prefix: 'bald-on-the-edge.', // every key the game stores starts with this
  dataPrefix: 'bald-on-the-edge.profile.', // a profile's data: dataPrefix + id + '.' + suffix
  indexKey: 'bald-on-the-edge.profiles',
  formatVersion: 1,
  max: 4,
  maxName: 16, // characters
  firstName: 'Player', // the profile that receives the save data from before profiles (a stored name, renameable)
  // the keys stored before profiles (suffix after `prefix`) and what a sound value looks like;
  // a value that does not fit is corrupt and is not carried over (its store starts empty)
  legacy: {
    best: 'count',
    'best.wiry': 'count',
    checkpoint: 'json',
    daily: 'json',
    ghosts: 'json',
    'ghost-enabled': 'flag',
    progress: 'json',
    name: 'text',
    tutorial: 'json',
    settings: 'json',
    history: 'json',
    muted: 'flag',
    volume: 'number',
    'music-volume': 'number',
  },
};
