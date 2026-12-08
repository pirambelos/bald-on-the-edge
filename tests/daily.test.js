import { describe, it, expect } from 'vitest';
import { DAILY } from '../src/config.js';
import { DailyStore, dayKey, dailySeed, isDailySeed, formatCountdown, addDays } from '../src/core/daily.js';
import { createMemoryStorage } from '../src/core/scoring.js';

const at = (iso) => Date.parse(iso);

function clock(iso) {
  const c = { t: at(iso) };
  c.now = () => c.t;
  c.set = (s) => {
    c.t = at(s);
  };
  return c;
}

describe('daily days', () => {
  it('uses the UTC date, whatever the time zone', () => {
    // 23:30 in New York on Dec 1 is already Dec 2 in UTC: same day for everyone
    expect(dayKey(at('2026-12-01T23:30:00-05:00'))).toBe('2026-12-02');
    expect(dayKey(at('2026-12-02T09:00:00+09:00'))).toBe('2026-12-02');
    expect(dailySeed('2026-12-02')).toBe('daily-2026-12-02');
    expect(isDailySeed('daily-2026-12-02')).toBe(true);
    expect(isDailySeed('abc')).toBe(false);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });

  it('counts down to the next UTC midnight', () => {
    const c = clock('2026-12-02T22:59:30Z');
    const store = new DailyStore(createMemoryStorage(), { now: c.now });
    expect(formatCountdown(store.msUntilNext())).toBe('01:00:30');
    expect(formatCountdown(-5)).toBe('00:00:00');
  });
});

describe('daily attempts', () => {
  it('allows three attempts a day and keeps the best', () => {
    const c = clock('2026-12-02T10:00:00Z');
    const storage = createMemoryStorage();
    const store = new DailyStore(storage, { now: c.now });
    const scores = [5, 9, 7];
    for (const score of scores) {
      const a = store.startAttempt();
      expect(a.seed).toBe('daily-2026-12-02');
      store.finishAttempt(a.key, score);
    }
    expect(store.startAttempt()).toBeNull();
    expect(store.attemptsLeft()).toBe(0);
    expect(store.day('2026-12-02').best).toBe(9);
    // survives a reload
    const again = new DailyStore(storage, { now: c.now });
    expect(again.day('2026-12-02')).toEqual({ attempts: DAILY.attempts, best: 9 });
    // a new day brings new attempts
    c.set('2026-12-03T00:00:01Z');
    expect(again.attemptsLeft()).toBe(DAILY.attempts);
    expect(again.startAttempt().seed).toBe('daily-2026-12-03');
  });

  it('an attempt started before midnight counts for its own day', () => {
    const c = clock('2026-12-02T23:59:00Z');
    const store = new DailyStore(createMemoryStorage(), { now: c.now });
    const a = store.startAttempt();
    c.set('2026-12-03T00:02:00Z');
    store.finishAttempt(a.key, 11);
    expect(store.day('2026-12-02').best).toBe(11);
    expect(store.day('2026-12-03').attempts).toBe(0);
  });

  it('a clock set back across midnight does not reopen a finished day', () => {
    const c = clock('2026-12-03T00:10:00Z');
    const storage = createMemoryStorage();
    const store = new DailyStore(storage, { now: c.now });
    for (let i = 0; i < DAILY.attempts; i++) store.finishAttempt(store.startAttempt().key, i);
    c.set('2026-12-02T23:50:00Z'); // clock goes back (or the zone changed and the clock was "fixed")
    const reloaded = new DailyStore(storage, { now: c.now });
    expect(reloaded.today()).toBe('2026-12-03');
    expect(reloaded.startAttempt()).toBeNull();
    expect(reloaded.msUntilNext()).toBeGreaterThan(0);
  });

  it('a reload mid-run does not give the attempt back', () => {
    const c = clock('2026-12-02T10:00:00Z');
    const storage = createMemoryStorage();
    new DailyStore(storage, { now: c.now }).startAttempt();
    expect(new DailyStore(storage, { now: c.now }).attemptsLeft()).toBe(DAILY.attempts - 1);
  });
});

describe('daily history and streak', () => {
  it('shows the last seven days and counts consecutive days played', () => {
    const c = clock('2026-11-25T12:00:00Z');
    const store = new DailyStore(createMemoryStorage(), { now: c.now });
    const play = (iso, score) => {
      c.set(iso);
      store.finishAttempt(store.startAttempt().key, score);
    };
    play('2026-11-25T12:00:00Z', 3);
    // gap on the 26th
    play('2026-11-27T12:00:00Z', 4);
    play('2026-11-28T12:00:00Z', 6);
    play('2026-11-29T23:59:59Z', 2);
    c.set('2026-11-30T08:00:00Z'); // not played yet today: streak still counts to yesterday
    expect(store.streak()).toBe(3);
    const h = store.history();
    expect(h).toHaveLength(7);
    expect(h[0].key).toBe('2026-11-24');
    expect(h[6].key).toBe('2026-11-30');
    expect(h.map((d) => d.best)).toEqual([null, 3, null, 4, 6, 2, null]);
    play('2026-11-30T09:00:00Z', 8);
    expect(store.streak()).toBe(4);
    c.set('2026-12-02T09:00:00Z'); // missed a day: streak gone
    expect(store.streak()).toBe(0);
  });

  it('ignores corrupt storage and forgets very old days', () => {
    expect(new DailyStore(createMemoryStorage({ [DAILY.storageKey]: '{bad' })).streak()).toBe(0);
    const c = clock('2026-01-01T12:00:00Z');
    const storage = createMemoryStorage();
    const store = new DailyStore(storage, { now: c.now });
    store.finishAttempt(store.startAttempt().key, 1);
    c.set('2026-06-01T12:00:00Z');
    store.finishAttempt(store.startAttempt().key, 2);
    expect(JSON.parse(storage.getItem(DAILY.storageKey)).days['2026-01-01']).toBeUndefined();
  });
});
