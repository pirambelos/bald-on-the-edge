import { describe, it, expect } from 'vitest';
import { CHECKPOINT } from '../src/config.js';
import { Course, isCheckpointIndex } from '../src/core/world.js';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { GhostStore } from '../src/core/ghost.js';
import { CheckpointStore } from '../src/core/checkpoint.js';

const FRAME = 1 / 60;

function jumpNext(s) {
  for (let w = 0; w < 4000; w++) {
    if (s.state === 'ready') {
      const sol = s.solveNextJump();
      if (sol) return s.jump(sol.power, sol.aimOffset);
    }
    s.update(FRAME);
  }
  throw new Error('no jump');
}

function settle(s) {
  const events = [];
  for (let t = 0; t < 12 && s.state !== 'ready' && s.state !== 'over'; t += FRAME) {
    s.update(FRAME);
    events.push(...s.drainEvents());
  }
  return events;
}

describe('checkpoint ledges', () => {
  it('are every 20 ledges and never crumble or move', () => {
    expect(isCheckpointIndex(0)).toBe(false);
    expect(isCheckpointIndex(CHECKPOINT.every)).toBe(true);
    expect(isCheckpointIndex(CHECKPOINT.every + 1)).toBe(false);
    for (const seed of ['a', 'movers', 'crumble']) {
      const c = new Course(seed);
      c.ensure(130);
      for (let i = CHECKPOINT.every; i < 130; i += CHECKPOINT.every) {
        expect(c.ledges[i].crumbly).toBe(false);
        expect(c.ledges[i].motion).toBeNull();
      }
    }
  });
});

describe('checkpoints in a run', () => {
  it('reaching a checkpoint is remembered for the run', () => {
    const s = new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });
    s.start('cp');
    let seen = null;
    while (s.currentIndex < CHECKPOINT.every + 2) {
      jumpNext(s);
      for (const e of settle(s)) if (e.type === 'checkpoint') seen = e.index;
    }
    expect(seen).toBe(CHECKPOINT.every);
    expect(s.checkpoint).toBe(CHECKPOINT.every);
    expect(s.practice).toBe(false);
  });

  it('a run continued from a checkpoint starts there and never counts for the best or the ghost', () => {
    const storage = createMemoryStorage({ best: '7' });
    const s = new Session({ scoreboard: new Scoreboard(storage, 'best') });
    s.start('cp', { startIndex: CHECKPOINT.every });
    const ledge = s.course.ledges[CHECKPOINT.every];
    expect(s.state).toBe('ready');
    expect(s.currentIndex).toBe(CHECKPOINT.every);
    expect(s.player.pos).toEqual({ x: ledge.x, y: ledge.top, z: ledge.z });
    expect(s.score).toBe(CHECKPOINT.every);
    expect(s.practice).toBe(true);
    expect(s.checkpoint).toBe(CHECKPOINT.every);
    for (let n = 0; n < 3; n++) {
      jumpNext(s);
      settle(s);
    }
    expect(s.score).toBeGreaterThan(CHECKPOINT.every);
    expect(s.best).toBe(7); // untouched although the score is higher
    expect(storage.getItem('best')).toBe('7');
    s.jump(1, 1.3);
    settle(s);
    expect(s.state).toBe('over');
    const run = s.run;
    expect(run.startIndex).toBe(CHECKPOINT.every);
    expect(new GhostStore(createMemoryStorage()).offer(run)).toBe(false);
  });
});

describe('checkpoint store', () => {
  it('keeps the last checkpoint across a reload and ignores bad data', () => {
    const storage = createMemoryStorage();
    const store = new CheckpointStore(storage);
    expect(store.load()).toBeNull();
    store.save('abc', 40);
    expect(new CheckpointStore(storage).load()).toEqual({ seed: 'abc', index: 40 });
    store.clear();
    expect(store.load()).toBeNull();
    expect(new CheckpointStore(createMemoryStorage({ [CHECKPOINT.storageKey]: '{"seed":"x","index":13}' })).load()).toBeNull();
    expect(new CheckpointStore(createMemoryStorage({ [CHECKPOINT.storageKey]: 'nope' })).load()).toBeNull();
  });
});
