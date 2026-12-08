import { describe, it, expect } from 'vitest';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';

describe('scoreboard', () => {
  it('scores the highest ledge reached and persists the best', () => {
    const storage = createMemoryStorage();
    const s = new Scoreboard(storage, 'k');
    expect(s.best).toBe(0);
    expect(s.reach(1)).toBe(true);
    expect(s.reach(3)).toBe(true);
    expect(s.reach(2)).toBe(false); // going back does not score
    expect(s.score).toBe(3);
    expect(s.best).toBe(3);
    expect(s.newBest).toBe(true);
    expect(storage.getItem('k')).toBe('3');

    const again = new Scoreboard(storage, 'k');
    expect(again.best).toBe(3);
    again.reach(2);
    expect(again.newBest).toBe(false);
    expect(storage.getItem('k')).toBe('3');
    again.reset();
    expect(again.score).toBe(0);
  });

  it('ignores garbage in storage and survives a throwing storage', () => {
    const s = new Scoreboard(createMemoryStorage({ k: 'nope' }), 'k');
    expect(s.best).toBe(0);
    const throwing = { getItem: () => null, setItem: () => { throw new Error('full'); } };
    const t = new Scoreboard(throwing, 'k');
    expect(() => t.reach(5)).not.toThrow();
    expect(t.best).toBe(5);
  });
});
