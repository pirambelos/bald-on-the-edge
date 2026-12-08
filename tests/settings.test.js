import { describe, it, expect } from 'vitest';
import { SETTINGS, TUTORIAL, PHYSICS, CAPTIONS } from '../src/config.js';
import { SettingsStore, defaultSettings, conflicts } from '../src/core/settings.js';
import { ChargeControl } from '../src/core/chargeControl.js';
import { captionFor, Captioner } from '../src/core/captions.js';
import { Session } from '../src/core/session.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { TutorialCourse } from '../src/core/tutorial.js';
import { goatAt } from '../src/core/wildlife.js';
import { Input } from '../src/input.js';
import { RaceInput } from '../src/raceInput.js';
import { TEXT } from '../src/strings.js';

const newSession = () => new Session({ scoreboard: new Scoreboard(createMemoryStorage(), 'best') });
const tutorialSession = (startIndex) => {
  const s = newSession();
  s.start(TUTORIAL.seed, { course: new TutorialCourse(), shared: false, startIndex, checkpoints: false, tutorial: true });
  return s;
};

describe('remapping controls', () => {
  it('a remapped key drives the game; clashes are reported; reset brings the defaults back', () => {
    const store = new SettingsStore();
    const input = new Input();
    store.onChange((v) => input.setKeymap(v.keys));
    expect(store.remapKey('charge', 'KeyJ')).toBe(true);
    input.keyDown('Space');
    expect(input.drainEvents()).toEqual([]);
    input.keyDown('KeyJ');
    expect(input.drainEvents().map((e) => e.type)).toEqual(['press']);
    input.keyUp('KeyJ');
    input.drainEvents();
    expect(store.conflicts.keys).toEqual([]);
    store.remapKey('restart', 'KeyJ');
    expect(store.conflicts.keys).toEqual([{ code: 'KeyJ', actions: ['charge', 'restart'] }]);
    expect(store.remapKey('nonsense', 'KeyQ')).toBe(false);
    expect(store.remapKey('left', 'not a code!')).toBe(false);
    store.set('captions', true);
    store.resetControls();
    expect(store.values.keys).toEqual(SETTINGS.keys);
    expect(store.conflicts.keys).toEqual([]);
    expect(store.values.captions).toBe(true); // the other options stay
    input.keyDown('Space');
    expect(input.drainEvents().map((e) => e.type)).toEqual(['press']);
  });

  it('gamepad buttons and the race keys remap too, with their own clash checks', () => {
    const store = new SettingsStore();
    expect(store.remapPad('charge', 2)).toBe(true);
    const input = new Input();
    input.setPadMap(store.values.pad);
    const pad = (i) => [{ connected: true, axes: [0, 0], buttons: Array.from({ length: 12 }, (_, k) => ({ pressed: k === i })) }];
    input.readPads(pad(0));
    expect(input.drainEvents()).toEqual([]);
    input.readPads(pad(2));
    expect(input.drainEvents().map((e) => e.type)).toEqual(['press']);
    store.remapPad('back', 2);
    expect(store.conflicts.pad).toEqual([{ code: 2, actions: ['charge', 'back'] }]);
    // race: player 2 charging with player 1's key clashes (both play at once)
    store.remapRaceKey(1, 'charge', 'KeyW');
    expect(store.conflicts.race).toEqual([{ code: 'KeyW', actions: ['p1.charge', 'p2.charge'] }]);
    store.remapRaceKey(1, 'charge', 'KeyL');
    const race = new RaceInput();
    race.setKeys(store.values.raceKeys, store.values.pad.charge);
    race.keyDown('KeyL');
    race.update(0.01);
    expect(race.drainEvents(1).map((e) => e.type)).toEqual(['press']);
    expect(race.drainEvents(0)).toEqual([]);
    expect(conflicts({ a: ['X', 'Y'], b: 'Y', c: 'Z' })).toEqual([{ code: 'Y', actions: ['a', 'b'] }]);
  });
});

describe('settings are kept', () => {
  it('saved on every change and restored on the next launch; junk is ignored', () => {
    const storage = createMemoryStorage();
    const a = new SettingsStore(storage);
    let heard = 0;
    a.onChange(() => heard++);
    a.remapKey('left', 'KeyQ');
    a.remapPad('confirm', 7);
    a.remapRaceKey(0, 'left', 'KeyZ');
    a.set('chargeMode', 'tap');
    for (const f of SETTINGS.flags) a.set(f, true);
    expect(heard).toBe(4 + SETTINGS.flags.length);
    expect(a.set('chargeMode', 'wiggle')).toBe(false);
    expect(a.set('largeText', 'yes')).toBe(false);
    const b = new SettingsStore(storage);
    expect(b.values).toEqual(a.values);
    expect(b.values.chargeMode).toBe('tap');
    const junk = createMemoryStorage({
      [SETTINGS.storageKey]: JSON.stringify({ version: SETTINGS.formatVersion, settings: { keys: { charge: 'Space', left: [] }, pad: { back: -1 }, chargeMode: 'x', captions: 1, reducedMotion: true } }),
    });
    const c = new SettingsStore(junk);
    expect(c.values).toEqual({ ...defaultSettings(), reducedMotion: true });
    expect(new SettingsStore(createMemoryStorage({ [SETTINGS.storageKey]: '{' })).values).toEqual(defaultSettings());
  });
});

describe('charge modes', () => {
  /** Drive a session through ChargeControl with a script of { tick: action } (press / release). */
  function drive(s, mode, script, ticks, heldFrom = null) {
    const c = new ChargeControl(mode);
    let held = false;
    for (let t = 0; t < ticks; t++) {
      const a = script[t];
      if (a === 'press') {
        held = true;
        c.press(s);
      } else if (a === 'release') {
        held = false;
        c.release(s);
      }
      if (heldFrom) held = heldFrom(t, held);
      c.update(s, held);
      s.step();
    }
    return s;
  }

  it('hold (press ... release) and tap (tap ... tap) make the very same jump', () => {
    const hold = newSession();
    hold.start('modes');
    drive(hold, 'hold', { 5: 'press', 70: 'release' }, 400);
    const tap = newSession();
    tap.start('modes');
    drive(tap, 'tap', { 5: 'press', 6: 'release', 70: 'press', 71: 'release' }, 400);
    // (holding also records a grip while on the ledge, which does nothing there)
    const moves = (r) => r.inputs.filter((e) => e.type !== 'grip');
    expect(moves(tap.run)).toEqual(moves(hold.run));
    expect(tap.player.pos).toEqual(hold.player.pos);
    expect(tap.currentIndex).toBe(hold.currentIndex);
    expect(tap.currentIndex).toBeGreaterThan(0);
    expect(hold.run.inputs.filter((e) => e.type === 'jump')).toHaveLength(1);
  });

  it('the rope: holding through the swing (hold) = tap to grab, tap to let go (tap)', () => {
    const play = (mode) => {
      const s = tutorialSession(4); // the rope gap
      const sol = s.solveNextRopeJump();
      s.jump(sol.power, sol.aimOffset);
      const release = sol.releaseAfter;
      const script = mode === 'hold' ? { 0: 'press', [release - 1]: 'release' } : { 0: 'press', 1: 'release', [release - 1]: 'press', [release]: 'release' };
      // in hold mode the input is held from the grab to the let-go
      return drive(s, mode, script, 900, mode === 'hold' ? (t) => t < release - 1 : null);
    };
    const hold = play('hold');
    const tap = play('tap');
    expect(hold.currentIndex).toBe(5);
    expect(tap.run.inputs).toEqual(hold.run.inputs);
    expect(tap.player.pos).toEqual(hold.player.pos);
  });

  it('a press while sliding charges once he settles (tap mode needs no holding)', () => {
    for (const mode of ['hold', 'tap']) {
      const s = newSession();
      s.start('slide');
      s.state = 'sliding';
      const c = new ChargeControl(mode);
      c.press(s);
      expect(c.pending).toBe(true);
      s.state = 'ready';
      c.update(s, mode === 'hold');
      expect(s.state).toBe('charging');
    }
  });
});

describe('captions', () => {
  it('each listed sound gets a caption, from real events', () => {
    const seen = new Map();
    const collect = (s, ticks, until = () => false) => {
      for (let i = 0; i < ticks; i++) {
        s.step();
        for (const e of s.drainEvents()) {
          const id = captionFor(e, s);
          if (id && !seen.has(id)) seen.set(id, e.type);
        }
        if (until()) break;
      }
    };
    // wind gust: landing on a ledge with a strong wind for the next jump
    let s = tutorialSession(1);
    const sol = s.solveNextJump();
    s.jump(sol.power, sol.aimOffset);
    collect(s, 600, () => s.state === 'ready');
    // the rope grabbing
    s = tutorialSession(4);
    const rope = s.solveNextRopeJump();
    s.setGrip(true);
    s.jump(rope.power, rope.aimOffset);
    collect(s, rope.releaseAfter);
    s.setGrip(false);
    collect(s, 600, () => s.state === 'ready');
    // crumbling (and the collapse): onto the crumbly ledge and wait
    const j = s.solveNextJump();
    s.jump(j.power, j.aimOffset);
    collect(s, 2000, () => s.state === 'over');
    // falling rocks: stand under the rock line's ledge for a while
    s = tutorialSession(7);
    collect(s, Math.ceil(10 / PHYSICS.dt));
    // the goat: come down on it
    s = tutorialSession(8);
    const l = s.course.ledge(9);
    let t = 0;
    for (; !goatAt(l.goat, l, t).onTop || goatAt(l.goat, l, t).walking; t += PHYSICS.dt);
    const g = goatAt(l.goat, l, t);
    s.tick = Math.round(t / PHYSICS.dt) - 1;
    s.jump(0, 0);
    s.player.pos = { x: g.x, y: l.top + 0.02, z: g.z };
    s.player.vel = { x: 0, y: -1, z: 0 };
    collect(s, 5);
    for (const id of ['gust', 'rope', 'crumbling', 'collapse', 'rocks', 'goat']) {
      expect(seen.has(id), id).toBe(true);
      expect(TEXT.captions[id]).toBeTruthy();
    }
  });

  it('the same caption does not repeat within the gap', () => {
    const c = new Captioner();
    const e = { type: 'rockWarning' };
    expect(c.next(e, null, 1)).toBe('rocks');
    expect(c.next(e, null, 1 + CAPTIONS.repeatGap / 2)).toBeNull();
    expect(c.next({ type: 'hook' }, null, 1.1)).toBe('rope');
    expect(c.next(e, null, 1 + CAPTIONS.repeatGap + 0.01)).toBe('rocks');
    expect(captionFor({ type: 'capOff', reason: 'landing' }, null)).toBeNull();
    expect(captionFor({ type: 'capOff', reason: 'gust' }, null)).toBe('gust');
    c.reset();
    expect(c.next(e, null, 1.2)).toBe('rocks');
  });
});
