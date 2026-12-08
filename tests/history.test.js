import { describe, it, expect } from 'vitest';
import { HISTORY, PHYSICS } from '../src/config.js';
import { HistoryStore, queryRuns, runMode, rerun, emptyTotals } from '../src/core/history.js';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { FallRecorder } from '../src/core/replay.js';
import { encodeChallenge, decodeChallenge } from '../src/core/challenge.js';
import { solveSoon } from './helpers.js';

const newSession = () => new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });

/** Play a short run that falls; returns the session (with an optional fall recorder). */
function playRun(seed, opts = {}, jumps = 3, rec = null) {
  const s = newSession();
  if (rec) s.onTick = (x) => rec.capture(x);
  s.start(seed, opts);
  for (let j = 0; j < jumps && s.state !== 'over'; j++) {
    const sol = solveSoon(s);
    s.beginCharge();
    for (let k = 0; k < 7; k++) s.step();
    s.jump(sol.power, sol.aimOffset);
    for (let k = 0; k < 900 && s.state !== 'ready' && s.state !== 'over'; k++) s.step();
  }
  for (let t = 0; t < 6 && s.state !== 'over'; t++) {
    if (s.state === 'ready') s.jump(t % 2 ? 0.05 : 1, (t % 2 ? -1 : 1) * 1.2);
    for (let k = 0; k < 2400 && s.state !== 'over' && s.state !== 'ready'; k++) s.step();
  }
  return s;
}

/** What Game records at game over. */
const entryOf = (s, { challenge = false, daily = false, date = 1_800_000_000_000 } = {}) => ({
  date,
  seed: s.seed,
  mode: runMode({ challenge, daily, startIndex: s.startIndex }),
  startIndex: s.startIndex,
  score: s.score,
  time: s.run.ticks * PHYSICS.dt,
  cause: s.cause,
  jumps: s.run.inputs.filter((e) => e.type === 'jump').length,
  swings: 0,
  dodged: 0,
  code: encodeChallenge(s.run, ''),
});

describe('recording runs', () => {
  it('each kind of run with its mode, ledge, time and how it ended', () => {
    const h = new HistoryStore();
    const normal = playRun('hist-n');
    const daily = playRun('daily-2026-12-05', { checkpoints: false });
    const cp = playRun('hist-cp', { startIndex: 20 });
    const ch = playRun('hist-ch');
    h.record(entryOf(normal));
    h.record(entryOf(daily, { daily: true }));
    h.record(entryOf(cp));
    h.record(entryOf(ch, { challenge: true }));
    h.record({ date: 1_800_000_100_000, seed: 'race-1', mode: 'race', startIndex: 0, score: 30, time: 61.2, cause: 'raceWin', winner: 1, jumps: 40 });
    expect(h.runs.map((r) => r.mode)).toEqual(['race', 'challenge', 'checkpoint', 'daily', 'normal']);
    const n = h.runs.at(-1);
    expect(n).toMatchObject({ seed: 'hist-n', score: normal.score, cause: normal.cause, startIndex: 0 });
    expect(n.time).toBeCloseTo(normal.run.ticks * PHYSICS.dt, 9);
    expect(['missed', 'bonked', 'slipped']).toContain(n.cause);
    expect(h.runs[2]).toMatchObject({ mode: 'checkpoint', startIndex: 20 });
    expect(h.runs[0]).toMatchObject({ mode: 'race', winner: 1, cause: 'raceWin' });
    expect(runMode({ challenge: true, startIndex: 20 })).toBe('challenge');
    expect(h.record({ date: 1, seed: 'x', mode: 'nonsense', score: 1, time: 1, cause: 'missed' })).toBeNull();
  });
});

describe('sorting and filtering', () => {
  const runs = [
    { id: 1, date: 100, mode: 'normal', score: 12, time: 40, cause: 'missed' },
    { id: 2, date: 300, mode: 'daily', score: 30, time: 90, cause: 'rocked' },
    { id: 3, date: 200, mode: 'normal', score: 5, time: 95, cause: 'rocked' },
    { id: 4, date: 400, mode: 'race', score: 30, time: 61, cause: 'raceWin' },
  ];
  it('by date, ledge or time, either way, and by mode and ending', () => {
    expect(queryRuns(runs).map((r) => r.id)).toEqual([4, 2, 3, 1]);
    expect(queryRuns(runs, { sort: 'date', dir: 'asc' }).map((r) => r.id)).toEqual([1, 3, 2, 4]);
    expect(queryRuns(runs, { sort: 'score' }).map((r) => r.id)).toEqual([4, 2, 1, 3]);
    expect(queryRuns(runs, { sort: 'time' }).map((r) => r.id)).toEqual([3, 2, 4, 1]);
    expect(queryRuns(runs, { mode: 'normal' }).map((r) => r.id)).toEqual([3, 1]);
    expect(queryRuns(runs, { cause: 'rocked', sort: 'score', dir: 'asc' }).map((r) => r.id)).toEqual([3, 2]);
    expect(queryRuns(runs, { mode: 'daily', cause: 'missed' })).toEqual([]);
    expect(runs.map((r) => r.id)).toEqual([1, 2, 3, 4]); // the stored list is untouched
  });
});

describe('limits and the storage budget', () => {
  const entry = (i, code = 'BOTE-' + 'x'.repeat(800)) => ({ date: 1000 + i, seed: `s${i}`, mode: 'normal', startIndex: 0, score: i % 40, time: 10 + i, cause: 'missed', jumps: 3, code });

  it('the last 50 runs, replays for the newest 10, old runs dropped first', () => {
    const storage = createMemoryStorage();
    const h = new HistoryStore(storage, { budget: 1e9 });
    for (let i = 0; i < 60; i++) h.record(entry(i));
    expect(h.runs).toHaveLength(HISTORY.maxRuns);
    expect(h.runs[0].seed).toBe('s59');
    expect(h.runs.at(-1).seed).toBe('s10'); // s0..s9 dropped
    expect(h.runs.filter((r) => r.code).map((r) => r.seed)).toEqual(Array.from({ length: HISTORY.maxReplays }, (_, i) => `s${59 - i}`));
    expect(h.totals.runs).toBe(60); // the lifetime totals keep every run
    const again = new HistoryStore(storage, { budget: 1e9 });
    expect(again.runs).toEqual(h.runs);
    expect(again.totals).toEqual(h.totals);
  });

  it('never more than the budget: replays go first, then the oldest runs', () => {
    const storage = createMemoryStorage();
    const budget = 6000;
    const h = new HistoryStore(storage, { budget });
    for (let i = 0; i < 30; i++) h.record(entry(i));
    expect(storage.getItem(HISTORY.storageKey).length).toBeLessThanOrEqual(budget);
    expect(h.runs[0].seed).toBe('s29'); // the newest stay
    const kept = h.runs.filter((r) => r.code).length;
    expect(kept).toBeLessThan(HISTORY.maxReplays); // some replays had to go
    const tiny = new HistoryStore(createMemoryStorage(), { budget: 1500 });
    for (let i = 0; i < 30; i++) tiny.record(entry(i));
    expect(tiny.runs.every((r) => !r.code)).toBe(true);
    expect(tiny.runs.length).toBeLessThan(30);
    expect(tiny.runs[0].seed).toBe('s29');
    expect(tiny.size).toBeLessThanOrEqual(1500);
    expect(HISTORY.budget).toBeGreaterThan(HISTORY.maxReplays * 1700 + HISTORY.maxRuns * 300); // room for long-run replays
  });
});

describe('lifetime statistics', () => {
  it('jumps, ledges climbed, falls by cause, swings, dodges and the best run per biome', () => {
    const h = new HistoryStore();
    const rec = (score, cause, extra = {}) => h.record({ date: score, seed: `b${score}`, mode: 'normal', startIndex: 0, score, time: score, cause, jumps: score + 1, swings: 2, dodged: 1, ...extra });
    rec(12, 'missed');
    rec(40, 'rocked');
    rec(70, 'goat');
    rec(65, 'missed');
    rec(130, 'slipped', { startIndex: 120, mode: 'checkpoint' });
    h.record({ date: 999, seed: 'r', mode: 'race', startIndex: 0, score: 30, time: 50, cause: 'raceWin', jumps: 10, swings: 0, dodged: 0 });
    const t = h.totals;
    expect(t.runs).toBe(6);
    expect(t.jumps).toBe(13 + 41 + 71 + 66 + 131 + 10);
    expect(t.ledges).toBe(12 + 40 + 70 + 65 + 10 + 30);
    expect(t.falls).toEqual({ missed: 2, rocked: 1, goat: 1, slipped: 1 });
    expect(t.swings).toBe(10);
    expect(t.dodged).toBe(5);
    expect(t.best.crags).toMatchObject({ score: 40, seed: 'b40' });
    expect(t.best.snow).toMatchObject({ score: 70, seed: 'b70' });
    expect(t.best.summit).toMatchObject({ score: 130, mode: 'checkpoint' });
    expect(h.chart).toEqual([12, 40, 70, 65, 130, 30]);
  });
});

describe('replays from the history', () => {
  it('reopen exactly: the stored run, run again, passes through the very same moments', () => {
    const storage = createMemoryStorage();
    const rec = new FallRecorder(6);
    const s = playRun('hist-replay', {}, 4, rec);
    new HistoryStore(storage).record(entryOf(s));
    const stored = new HistoryStore(storage).runs[0];
    const run = decodeChallenge(stored.code).challenge;
    const rec2 = new FallRecorder(6);
    const again = newSession();
    again.onTick = (x) => rec2.capture(x);
    rerun(again, run);
    expect(again.state).toBe('over');
    expect(again.player.pos).toEqual(s.player.pos);
    const strip = (f) => ({ tick: f.tick, pos: f.pos, vel: f.vel, state: f.state, cap: f.cap.state });
    expect(rec2.frames().map(strip)).toEqual(rec.frames().map(strip));
  });

  it('checkpoint and daily runs too', () => {
    for (const opts of [{ startIndex: 20 }, { checkpoints: false }]) {
      const s = playRun('hist-replay2', opts, 2);
      const again = rerun(newSession(), decodeChallenge(encodeChallenge(s.run, '')).challenge);
      expect(again.player.pos).toEqual(s.player.pos);
      expect(again.score).toBe(s.score);
    }
  });
});

describe('clearing', () => {
  it('only with confirmation; then everything is gone, also after a reload', () => {
    const storage = createMemoryStorage();
    const h = new HistoryStore(storage);
    h.record({ date: 1, seed: 'c', mode: 'normal', startIndex: 0, score: 3, time: 5, cause: 'missed', jumps: 3 });
    expect(h.clear()).toBe(false);
    expect(h.clear('yes')).toBe(false);
    expect(h.runs).toHaveLength(1);
    expect(h.clear(true)).toBe(true);
    expect(h.runs).toEqual([]);
    expect(h.totals).toEqual(emptyTotals());
    expect(new HistoryStore(storage).runs).toEqual([]);
    expect(new HistoryStore(createMemoryStorage({ [HISTORY.storageKey]: '{nope' })).runs).toEqual([]);
  });
});
