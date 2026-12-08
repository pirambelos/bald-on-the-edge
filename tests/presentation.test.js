import { describe, it, expect } from 'vitest';
import { COLORS, cssVariables } from '../src/theme.js';
import { TEXT } from '../src/strings.js';

function leaves(obj, out = []) {
  for (const v of Object.values(obj)) {
    if (v && typeof v === 'object') leaves(v, out);
    else out.push(v);
  }
  return out;
}

describe('theme', () => {
  it('defines every colour once', () => {
    const hex = leaves(COLORS)
      .filter((v) => typeof v === 'string' && v.startsWith('#'))
      .map((v) => v.toLowerCase());
    expect(new Set(hex).size).toBe(hex.length);
  });

  it('feeds CSS variables from the palette', () => {
    const palette = new Set(leaves(COLORS));
    for (const [name, value] of Object.entries(cssVariables())) {
      expect(name.startsWith('--')).toBe(true);
      expect(palette.has(value)).toBe(true);
    }
  });
});

describe('strings', () => {
  it('has a message for every way to fall', () => {
    for (const cause of ['missed', 'bonked', 'slipped', 'crumbled', 'unknown']) {
      expect(typeof TEXT.causes[cause]).toBe('string');
    }
    expect(TEXT.toasts.milestone(10)).toContain('10');
    expect(TEXT.seed('abc')).toContain('abc');
  });
});
