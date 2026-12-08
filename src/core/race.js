// Two-player race on one course. Both players are ordinary Sessions on the
// SAME Course object (same ledges, wind, weather, moving ledges, falling
// rocks and night), stepped in lockstep from one clock: the race advances the
// course's shared state once per tick (moving ledges, crumble timers), then
// each player's session. A player who falls waits RACE.respawnDelay and
// starts again from the last ledge they stood on; the first to stand
// (settled, not sliding) on RACE.goal wins.

import { RACE, PHYSICS } from '../config.js';
import { Course, advanceCrumbles } from './world.js';
import { Session } from './session.js';
import { Scoreboard, createMemoryStorage } from './scoring.js';
import { randomSeed } from './rng.js';

export class Race {
  constructor(seed = randomSeed(), { players = RACE.players, goal = RACE.goal, P = PHYSICS, climbers = [] } = {}) {
    this.P = P;
    this.goal = goal;
    this.course = new Course(seed);
    this.course.ensure(goal + 2);
    this.course.setTime(0);
    this.tick = 0;
    this.acc = 0;
    this.events = []; // shared-course events: { type: 'collapse', index }
    this.players = Array.from({ length: players }, (_, id) => {
      const session = new Session({ scoreboard: new Scoreboard(createMemoryStorage()), physics: P });
      session.start(seed, { course: this.course, checkpoints: false, climber: climbers[id] }); // each player's own climber
      return {
        id,
        session,
        respawnLeft: 0, // seconds of countdown while waiting to start again (after a fall)
        falls: 0,
        finishTime: null, // race time when he stood on the goal ledge
      };
    });
    this.winner = null; // player id
    this.winTime = null;
    this.finished = false; // the result can be shown
    this.crumbleScratch = [];
  }

  get seed() {
    return this.course.seed;
  }

  get time() {
    return this.tick * this.P.dt;
  }

  /** Advance by frame time (whole fixed ticks). */
  update(dt) {
    if (this.finished) return;
    this.acc += Math.min(dt, this.P.maxFrameDt);
    while (this.acc >= this.P.dt && !this.finished) {
      this.acc -= this.P.dt;
      this.step();
    }
  }

  /** One fixed tick of the whole race. */
  step() {
    if (this.finished) return;
    const h = this.P.dt;
    this.tick++;
    const t = this.time;
    // the shared course: moving ledges, and every crumble timer exactly once
    this.course.setTime(t);
    advanceCrumbles(this.#ledgesInPlay(), h, t, (l) => this.events.push({ type: 'collapse', index: l.index }));

    for (const p of this.players) {
      const s = p.session;
      if (p.finishTime !== null) continue; // done: stands on the goal
      if (s.state === 'over') {
        // fell: count down, then start again from the last ledge stood on (time lost)
        if (p.respawnLeft <= 0) {
          p.respawnLeft = RACE.respawnDelay;
          p.falls++;
        }
        p.respawnLeft -= h;
        if (p.respawnLeft <= 0) {
          p.respawnLeft = 0;
          s.respawn(s.currentIndex);
          s.tick = this.tick;
        }
        continue;
      }
      s.tick = this.tick - 1; // in step with the race clock
      s.step();
      // settled on the goal ledge (a landing that slides off the rim does not count)
      if (s.state === 'ready' && s.currentIndex >= this.goal) this.#finish(p, t);
    }
    if (this.winner !== null && !this.finished) {
      const allDone = this.players.every((p) => p.finishTime !== null);
      if (allDone || t - this.winTime >= RACE.graceSeconds) this.finished = true;
    }
  }

  #finish(p, t) {
    p.finishTime = t;
    if (this.winner === null) {
      this.winner = p.id;
      this.winTime = t;
    }
  }

  /** Ledges any player may be near (for the shared crumble timers). */
  #ledgesInPlay() {
    const out = this.crumbleScratch;
    out.length = 0;
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of this.players) {
      lo = Math.min(lo, p.session.currentIndex);
      hi = Math.max(hi, p.session.currentIndex);
    }
    for (let i = Math.max(0, lo - 3); i <= hi + 4; i++) out.push(this.course.ledge(i));
    return out;
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }
}
