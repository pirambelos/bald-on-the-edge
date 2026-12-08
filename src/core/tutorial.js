// The interactive tutorial: a fixed course (TutorialCourse) and the step
// tracker (TutorialRun). Each step teaches one thing by having the player do
// it; it is complete when the climber has reached the step's goal ledge and
// done what it asks (moved the aim, settled on the ledge, swung on the rope).
// A fall retries the current step from its start ledge, on a fresh copy of
// the course. TutorialStore remembers whether the tutorial was offered (the
// first launch) and finished. Tutorial runs never count for anything: the
// session is a practice run and Game skips ghosts, achievements, dailies.

import { TUTORIAL } from '../config.js';
import { Course, makeLedge, makeAnchor, makeRockLine } from './world.js';
import { makeGoat } from './wildlife.js';
import { createMemoryStorage } from './scoring.js';

const CALM = Object.freeze({ x: 0, z: 0 });
const FORWARD = Object.freeze({ x: 0, z: 1 }); // the tutorial climbs along +z

/** The hand-built tutorial course; calm, wide filler ledges continue past its end. */
export class TutorialCourse extends Course {
  constructor(T = TUTORIAL) {
    super(T.seed);
    this.T = T;
    this.ledges = [];
    this.winds = [];
    this.movers = [];
    let z = 0;
    T.course.forEach((e, i) => {
      const prev = this.ledges[i - 1];
      if (prev) z += prev.radius + e.gap + e.radius;
      const l = makeLedge(i, e.side ?? 0, z, e.top, e.radius, { crumbly: Boolean(e.crumbly), look: (i * 0.37) % 1 });
      this.ledges.push(l);
      this.winds.push(T.winds[i] ?? CALM);
    });
    const at = (i) => this.ledges[i];
    const a = T.anchor;
    at(a.from).anchor = makeAnchor(at(a.from), at(a.from + 1), a.along, a.side, a.rise);
    const r = T.rocks;
    at(r.from).rocks = makeRockLine(at(r.from), at(r.from + 1), r);
    const g = T.goat;
    at(g.on).goat = makeGoat(at(g.on), FORWARD, g);
    this.end = T.course.length - 1; // the last tutorial ledge
  }

  ensure(count) {
    while (this.ledges.length < count) {
      const prev = this.ledges[this.ledges.length - 1];
      const R = this.T.fillerRadius;
      this.ledges.push(makeLedge(prev.index + 1, prev.x, prev.z + prev.radius + this.T.fillerGap + R, prev.top, R, { look: 0.5 }));
      this.winds.push(CALM);
    }
  }
}

/** Progress through the tutorial steps. */
export class TutorialRun {
  constructor(steps = TUTORIAL.steps, { aimMoved = TUTORIAL.aimMoved } = {}) {
    this.steps = steps;
    this.aimMoved = aimMoved;
    this.index = 0;
    this.done = false;
    this.#resetStep();
  }

  get step() {
    return this.steps[this.index];
  }

  /** The ledge the current step starts from (and a retry after a fall). */
  get startLedge() {
    return this.step.from;
  }

  #resetStep() {
    this.aimed = false;
    this.swung = false;
    this.reached = 0; // highest ledge stood on during this attempt
  }

  /** A (re)start of the current step: on its start ledge. */
  restartStep() {
    this.#resetStep();
    this.reached = this.step.from;
  }

  /** Feed a session event. */
  observe(e) {
    if (this.done) return;
    if (e.type === 'hook') this.swung = true;
    else if (e.type === 'land') this.reached = Math.max(this.reached, e.index);
  }

  /**
   * Check the current step against the session now ({ state, currentIndex,
   * aimOffset }). Returns the step just completed (and moves on), or null.
   */
  update(s) {
    if (this.done) return null;
    const step = this.step;
    if (Math.abs(s.aimOffset) >= this.aimMoved && (s.state === 'ready' || s.state === 'charging')) this.aimed = true;
    if (this.reached < step.goal) return null;
    if (step.needs === 'aim' && !this.aimed) return null;
    if (step.needs === 'rope' && !this.swung) return null;
    if (step.needs === 'settle' && !(s.state === 'ready' && s.currentIndex === step.goal)) return null;
    const reached = this.reached;
    this.index++;
    if (this.index >= this.steps.length) {
      this.index = this.steps.length - 1;
      this.done = true;
    } else {
      this.#resetStep();
      this.reached = reached; // already standing on the next step's start
    }
    return step;
  }
}

/** Whether the tutorial was offered (first launch) and finished, kept in storage. */
export class TutorialStore {
  constructor(storage = createMemoryStorage(), key = TUTORIAL.storageKey) {
    this.storage = storage;
    this.key = key;
    this.reload();
  }

  /** Read the state again (another profile's storage). */
  reload() {
    this.state = { offered: false, finished: false };
    try {
      const d = JSON.parse(this.storage.getItem(this.key) ?? 'null');
      if (d && typeof d === 'object') this.state = { offered: d.offered === true, finished: d.finished === true };
    } catch {
      /* start fresh */
    }
  }

  #save() {
    try {
      this.storage.setItem(this.key, JSON.stringify(this.state));
    } catch {
      /* not kept */
    }
  }

  get finished() {
    return this.state.finished;
  }

  /** Offer it automatically? Only on the very first launch (and never once finished). */
  shouldOffer() {
    return !this.state.offered && !this.state.finished;
  }

  markOffered() {
    this.state.offered = true;
    this.#save();
  }

  markFinished() {
    this.state.finished = true;
    this.state.offered = true;
    this.#save();
  }
}
