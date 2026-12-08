import { describe, it, expect, afterEach } from 'vitest';
import { EN } from '../src/strings/en.js';
import { PT_BR } from '../src/strings/pt-BR.js';
import { TEXT, setLanguage, language, pickLanguage, keyName, padName, LANGUAGE_CODES } from '../src/strings.js';
import { num, clock, weekday, dateLabel } from '../src/strings/format.js';
import { SettingsStore } from '../src/core/settings.js';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { solveSoon } from './helpers.js';

afterEach(() => setLanguage('en'));

const tokens = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const tags = (s) => [...s.matchAll(/<\/?(\w+)/g)].map((m) => m[1]).sort();

/** Call a text function with sample values: small distinct numbers (or lists for joins). */
function sample(fn) {
  const args = Array.from({ length: fn.length }, (_, i) => 101 + i);
  try {
    return { out: String(fn(...args)), args };
  } catch {
    try {
      const lists = args.map((a) => [`a${a}`, `b${a}`]);
      return { out: String(fn(...lists)), args: lists.flat() };
    } catch {
      const keys = args.map((_, i) => `2026-12-0${i + 1}`); // date keys (daily climb)
      return { out: String(fn(...keys)), args: [] };
    }
  }
}

function compare(en, pt, path, problems) {
  if (typeof en !== typeof pt || Array.isArray(en) !== Array.isArray(pt)) {
    problems.push(`${path}: ${typeof en} vs ${typeof pt}`);
    return;
  }
  if (typeof en === 'string') {
    if (JSON.stringify(tokens(en)) !== JSON.stringify(tokens(pt))) problems.push(`${path}: placeholders ${tokens(en)} vs ${tokens(pt)}`);
    if (JSON.stringify(tags(en)) !== JSON.stringify(tags(pt))) problems.push(`${path}: markup differs`);
    if (en.trim() && !pt.trim()) problems.push(`${path}: empty`);
  } else if (typeof en === 'function') {
    if (en.length !== pt.length) problems.push(`${path}: ${en.length} vs ${pt.length} arguments`);
    const a = sample(en);
    const b = sample(pt);
    for (const v of a.args) {
      const s = String(v);
      if (a.out.includes(s) !== b.out.includes(s)) problems.push(`${path}: placeholder ${s} used in only one language`);
    }
  } else if (Array.isArray(en)) {
    if (en.length !== pt.length) problems.push(`${path}: ${en.length} vs ${pt.length} entries`);
    en.forEach((v, i) => compare(v, pt[i], `${path}[${i}]`, problems));
  } else if (en && typeof en === 'object') {
    const ka = Object.keys(en).sort();
    const kb = Object.keys(pt).sort();
    for (const k of ka) if (!kb.includes(k)) problems.push(`${path}.${k}: missing in pt-BR`);
    for (const k of kb) if (!ka.includes(k)) problems.push(`${path}.${k}: only in pt-BR`);
    for (const k of ka) if (k in pt) compare(en[k], pt[k], `${path}.${k}`, problems);
  }
}

describe('translations', () => {
  it('every key exists in both languages with the same placeholders, markup and arguments', () => {
    const problems = [];
    compare(EN, PT_BR, 'TEXT', problems);
    expect(problems).toEqual([]);
  });

  it('Portuguese is really translated (not copied English) for the visible texts', () => {
    const same = [];
    const walk = (a, b, path) => {
      if (path.startsWith('TEXT.languageNames')) return; // each language's own name: the same everywhere
      if (typeof a === 'string' && a === b && a.length > 12 && !/^[\[<]?bald|\.png|BOTE|^<h2>Bald/i.test(a)) same.push(path);
      else if (a && typeof a === 'object') for (const k of Object.keys(a)) walk(a[k], b[k], `${path}.${k}`);
    };
    walk(EN, PT_BR, 'TEXT');
    expect(same).toEqual([]);
  });

  it('switching replaces TEXT in place (every module sees it), keys follow the language', () => {
    const t = TEXT;
    setLanguage('pt-BR');
    expect(t).toBe(TEXT);
    expect(language()).toBe('pt-BR');
    expect(TEXT.settings.title).toBe('Configurações');
    expect(keyName('Space')).toBe('Espaço');
    expect(keyName('KeyJ')).toBe('J');
    expect(padName(20)).toBe('Botão 20');
    setLanguage('en');
    expect(TEXT.settings.title).toBe('Settings');
    expect(keyName('Space')).toBe('Space');
    expect(setLanguage('fr')).toBe('en');
    expect(LANGUAGE_CODES).toEqual(['en', 'pt-BR']);
  });
});

describe('browser language', () => {
  it('starts in the browser language when it is one of ours, English otherwise; a saved choice wins', () => {
    expect(pickLanguage(null, ['pt-BR', 'en'])).toBe('pt-BR');
    expect(pickLanguage(null, ['pt-PT'])).toBe('pt-BR');
    expect(pickLanguage(null, ['pt'])).toBe('pt-BR');
    expect(pickLanguage(null, ['en-GB', 'pt-BR'])).toBe('en');
    expect(pickLanguage(null, ['de-DE', 'pt-BR'])).toBe('en');
    expect(pickLanguage(null, 'es')).toBe('en');
    expect(pickLanguage(null, [])).toBe('en');
    expect(pickLanguage(null, undefined)).toBe('en');
    expect(pickLanguage('en', ['pt-BR'])).toBe('en');
    expect(pickLanguage('pt-BR', ['en-US'])).toBe('pt-BR');
    expect(pickLanguage('xx', ['en-US'])).toBe('en');
  });

  it('the choice is kept between sessions (null follows the browser)', () => {
    const storage = createMemoryStorage();
    const a = new SettingsStore(storage);
    expect(a.values.language).toBeNull();
    expect(a.set('language', 'pt-BR')).toBe(true);
    expect(a.set('language', 'klingon')).toBe(false);
    expect(new SettingsStore(storage).values.language).toBe('pt-BR');
    a.set('language', null);
    expect(new SettingsStore(storage).values.language).toBeNull();
  });
});

describe('numbers, times and dates follow the language', () => {
  it('decimals, grouping, run times, weekdays and dates', () => {
    setLanguage('en');
    expect(num(1.5, 1)).toBe('1.5');
    expect(num(2048)).toBe('2,048');
    expect(clock(62.54)).toBe('1:02.5');
    expect(clock(61.234, 2)).toBe('1:01.23');
    expect(TEXT.race.time(9.5)).toBe('0:09.5');
    expect(TEXT.windSpeed(2.25)).toBe('2.3');
    expect(weekday('2026-12-04')).toBe('Fri');
    expect(dateLabel('2026-12-04')).toBe('Dec 4');
    expect(TEXT.replay.time(0.4, 6)).toBe('0.4 / 6.0 s');
    setLanguage('pt-BR');
    expect(num(1.5, 1)).toBe('1,5');
    expect(num(2048)).toBe('2.048');
    expect(clock(62.54)).toBe('1:02,5');
    expect(TEXT.race.time(61.234, 2)).toBe('1:01,23');
    expect(TEXT.windSpeed(2.25)).toBe('2,3');
    expect(weekday('2026-12-04')).toBe('sex');
    expect(dateLabel('2026-12-04')).toMatch(/^4 de dez/);
    expect(TEXT.replay.time(0.4, 6)).toBe('0,4 / 6,0 s');
    expect(TEXT.wardrobe.progress(1500, 2000)).toBe('1.500 / 2.000');
  });
});

describe('switching language mid-run', () => {
  it('the run goes on exactly as without the switch (texts are presentation only)', () => {
    const play = (switchAt) => {
      const s = new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });
      s.start('lang');
      for (let j = 0; j < 4; j++) {
        if (j === switchAt) setLanguage(language() === 'en' ? 'pt-BR' : 'en');
        const sol = solveSoon(s);
        s.jump(sol.power, sol.aimOffset);
        for (let k = 0; k < 600 && s.state !== 'ready' && s.state !== 'over'; k++) s.step();
      }
      return s;
    };
    const plain = play(-1);
    setLanguage('en');
    const switched = play(2);
    expect(language()).toBe('pt-BR');
    expect(switched.run).toEqual(plain.run);
    expect(switched.player.pos).toEqual(plain.player.pos);
  });
});
