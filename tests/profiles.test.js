import { describe, it, expect } from 'vitest';
import * as CONFIG from '../src/config.js';
import * as VIEW from '../src/viewConfig.js';
import { PROFILES, STORAGE_KEY, SETTINGS, ACHIEVEMENTS, HISTORY, TUTORIAL, GHOST, DAILY, CHECKPOINT, CHALLENGE } from '../src/config.js';
import { SOUND } from '../src/viewConfig.js';
import { ProfilesStore, cleanProfileName, storageKeys } from '../src/core/profiles.js';
import { ProfilesController } from '../src/controllers/profiles.js';
import { raceName } from '../src/raceNames.js';
import { Scoreboard, createMemoryStorage } from '../src/core/scoring.js';
import { SettingsStore } from '../src/core/settings.js';
import { ProgressStore } from '../src/core/achievements.js';
import { HistoryStore } from '../src/core/history.js';
import { TutorialStore } from '../src/core/tutorial.js';
import { GhostStore } from '../src/core/ghost.js';
import { DailyStore } from '../src/core/daily.js';
import { CheckpointStore } from '../src/core/checkpoint.js';
import { AudioSettings } from '../src/sound/settings.js';

/** Every key the game stored before profiles, with sound values. */
function legacySave() {
  return {
    [STORAGE_KEY]: '42',
    [`${STORAGE_KEY}.wiry`]: '17',
    [CHECKPOINT.storageKey]: JSON.stringify({ seed: 'abc', index: 20 }),
    [DAILY.storageKey]: JSON.stringify({ version: 1, days: [] }),
    [GHOST.storageKey]: JSON.stringify({ version: 0, runs: [] }),
    [GHOST.enabledKey]: '0',
    [ACHIEVEMENTS.storageKey]: JSON.stringify({ version: ACHIEVEMENTS.formatVersion, unlocked: ['ledge10'], totals: { jumps: 77 }, outfits: [] }),
    [CHALLENGE.nameKey]: 'Ana',
    [TUTORIAL.storageKey]: JSON.stringify({ offered: true, finished: true }),
    [SETTINGS.storageKey]: JSON.stringify({ version: SETTINGS.formatVersion, settings: { language: 'pt-BR', climbers: ['wiry', 'sturdy'], quality: 'low', qualitySource: 'user', reducedMotion: true } }),
    [HISTORY.storageKey]: 'x', // replaced below by a real history
    [SOUND.storageMutedKey]: '1',
    [SOUND.storageVolumeKey]: '0.3',
    [SOUND.storageMusicKey]: '0.6',
  };
}

function withHistory(data) {
  const mem = createMemoryStorage();
  const h = new HistoryStore(mem);
  h.record({ date: 1, seed: 's1', mode: 'normal', startIndex: 0, score: 9, time: 12, cause: 'missed', climber: 'sturdy', jumps: 9, swings: 1, dodged: 0 });
  data[HISTORY.storageKey] = mem.getItem(HISTORY.storageKey);
  return data;
}

/** Every storage key string in the tuning files (the keys the game stores). */
function configKeys() {
  const found = new Set();
  const walk = (v) => {
    if (typeof v === 'string') {
      if (v.startsWith(PROFILES.prefix)) found.add(v);
    } else if (v && typeof v === 'object' && !(v instanceof RegExp)) for (const x of Object.values(v)) walk(x);
  };
  walk(CONFIG);
  walk(VIEW);
  found.delete(PROFILES.prefix);
  found.delete(PROFILES.dataPrefix);
  found.delete(PROFILES.indexKey);
  found.add(`${STORAGE_KEY}.wiry`); // built from STORAGE_KEY in game.js
  return [...found].sort();
}

describe('profiles: migration of the save data from before profiles', () => {
  it('knows every key the game stores', () => {
    const legacy = Object.keys(PROFILES.legacy)
      .map((s) => PROFILES.prefix + s)
      .sort();
    expect(legacy).toEqual(configKeys());
    expect(Object.keys(legacySave()).sort()).toEqual(configKeys());
  });

  it('moves every old key into a first profile named Player, losing nothing, and removes the old keys', () => {
    const old = withHistory(legacySave());
    const base = createMemoryStorage(old);
    const profiles = new ProfilesStore(base);
    expect(profiles.list).toEqual([{ id: 'p1', name: 'Player' }]);
    expect(profiles.activeId).toBe('p1');
    expect(profiles.migrated.sort()).toEqual(Object.keys(old).sort());
    expect(profiles.dropped).toEqual([]);
    // each value byte for byte under the profile, nothing left under the old keys
    const exp = profiles.exportProfile('p1');
    for (const [k, v] of Object.entries(old)) {
      expect(exp.data[k.slice(PROFILES.prefix.length)]).toBe(v);
      expect(base.getItem(k)).toBeNull();
    }
    // the stores read it all through the profile's storage
    const st = profiles.storage;
    expect(new Scoreboard(st).best).toBe(42);
    expect(new Scoreboard(st, `${STORAGE_KEY}.wiry`).best).toBe(17);
    const settings = new SettingsStore(st).values;
    expect(settings.language).toBe('pt-BR');
    expect(settings.climbers).toEqual(['wiry', 'sturdy']);
    expect(settings.quality).toBe('low');
    expect(settings.reducedMotion).toBe(true);
    const progress = new ProgressStore(st);
    expect(progress.unlocked.has('ledge10')).toBe(true);
    expect(progress.totals.jumps).toBe(77);
    expect(new HistoryStore(st).runs).toHaveLength(1);
    expect(new TutorialStore(st).finished).toBe(true);
    expect(new GhostStore(st).enabled).toBe(false);
    expect(new CheckpointStore(st).load()).toEqual({ seed: 'abc', index: 20 });
    const audio = new AudioSettings(st);
    expect([audio.muted, audio.volume, audio.musicVolume]).toEqual([true, 0.3, 0.6]);
    expect(st.getItem(CHALLENGE.nameKey)).toBe('Ana');
  });

  it('never reads the old keys again after the first launch', () => {
    const base = createMemoryStorage({ [STORAGE_KEY]: '42' });
    new ProfilesStore(base);
    base.setItem(STORAGE_KEY, '99'); // an old key written by something else later
    const again = new ProfilesStore(base);
    expect(new Scoreboard(again.storage).best).toBe(42);
    expect(again.migrated).toEqual([]);
  });

  it('gives an empty profile, without crashing, for corrupt old data', () => {
    const base = createMemoryStorage({
      [STORAGE_KEY]: 'lots',
      [SETTINGS.storageKey]: '{not json',
      [ACHIEVEMENTS.storageKey]: '[[[',
      [HISTORY.storageKey]: '{"runs": 5}',
      [SOUND.storageVolumeKey]: 'loud',
      [GHOST.enabledKey]: 'maybe',
    });
    const profiles = new ProfilesStore(base);
    expect(profiles.list).toEqual([{ id: 'p1', name: 'Player' }]);
    expect(profiles.dropped.sort()).toEqual([STORAGE_KEY, SETTINGS.storageKey, ACHIEVEMENTS.storageKey, SOUND.storageVolumeKey, GHOST.enabledKey].sort());
    const st = profiles.storage;
    expect(new Scoreboard(st).best).toBe(0);
    expect(new SettingsStore(st).values.language).toBeNull();
    expect(new ProgressStore(st).unlockedCount).toBe(0);
    expect(new HistoryStore(st).runs).toEqual([]); // valid JSON, wrong shape: the store starts empty
    expect(new AudioSettings(st).volume).toBe(SOUND.defaultVolume);
    expect(storageKeys(base).filter((k) => !k.startsWith(PROFILES.dataPrefix) && k !== PROFILES.indexKey)).toEqual([]);
  });

  it('survives a storage that cannot be listed or read', () => {
    const broken = {
      getItem: () => null,
      setItem: () => {
        throw new Error('full');
      },
      removeItem: () => {},
      key: () => {
        throw new Error('blocked');
      },
      get length() {
        return 3;
      },
    };
    const profiles = new ProfilesStore(broken);
    expect(profiles.list).toEqual([{ id: 'p1', name: 'Player' }]);
    expect(new Scoreboard(profiles.storage).best).toBe(0);
  });

  it('rebuilds a corrupt profile index from the profile data still stored', () => {
    const base = createMemoryStorage({ [STORAGE_KEY]: '5' });
    const a = new ProfilesStore(base);
    a.create('Bia');
    base.setItem(PROFILES.indexKey, '{broken');
    const b = new ProfilesStore(base);
    expect(b.list.map((p) => p.id)).toEqual(['p1']);
    expect(new Scoreboard(b.storage).best).toBe(5);
  });
});

describe('profiles: names, limits and isolation', () => {
  it('accepts names of 1 to 16 characters, as plain text', () => {
    expect(cleanProfileName('  Ana ')).toBe('Ana');
    expect(cleanProfileName('')).toBeNull();
    expect(cleanProfileName('   ')).toBeNull();
    expect(cleanProfileName('x'.repeat(16))).toBe('x'.repeat(16));
    expect(cleanProfileName('x'.repeat(17))).toBeNull();
    expect(cleanProfileName('<b>Zé</b>')).toBe('<b>Zé</b>'); // kept as typed, shown with textContent
    expect(cleanProfileName('a\nb')).toBe('ab');
  });

  it('holds at most 4 profiles', () => {
    const p = new ProfilesStore(createMemoryStorage());
    expect(p.create('B')).toMatchObject({ name: 'B' });
    expect(p.create('C')).not.toBeNull();
    expect(p.create('D')).not.toBeNull();
    expect(p.create('E')).toBeNull();
    expect(p.list).toHaveLength(PROFILES.max);
    expect(p.create('')).toBeNull();
    expect(p.rename('p1', 'y'.repeat(17))).toBe(false);
    expect(p.rename('p1', 'Renamed')).toBe(true);
    expect(p.active.name).toBe('Renamed');
  });

  it('keeps each profile its own data', () => {
    const base = createMemoryStorage({ [STORAGE_KEY]: '30' });
    const p = new ProfilesStore(base);
    const board = new Scoreboard(p.storage);
    const settings = new SettingsStore(p.storage);
    const progress = new ProgressStore(p.storage);
    const b = p.create('Bia');
    expect(p.activeId).toBe('p1'); // created, not switched to
    p.switchTo(b.id);
    for (const s of [board, settings, progress]) s.reload();
    expect(board.best).toBe(0);
    expect(settings.values.language).toBeNull();
    p.storage.setItem(STORAGE_KEY, '12');
    settings.setClimber(0, 'wiry');
    progress.totals.jumps = 3;
    progress.save();
    p.switchTo('p1');
    for (const s of [board, settings, progress]) s.reload();
    expect(board.best).toBe(30);
    expect(settings.values.climbers[0]).toBe('sturdy');
    expect(progress.totals.jumps).toBe(0);
    p.switchTo(b.id);
    for (const s of [board, settings, progress]) s.reload();
    expect(board.best).toBe(12);
    expect(settings.values.climbers[0]).toBe('wiry');
    expect(progress.totals.jumps).toBe(3);
  });
});

describe('profiles: deletion', () => {
  it('never deletes the last profile', () => {
    const p = new ProfilesStore(createMemoryStorage({ [STORAGE_KEY]: '8' }));
    expect(p.remove('p1')).toEqual({ ok: false, switched: false });
    expect(new Scoreboard(p.storage).best).toBe(8);
  });

  it('removes all of a profile data, and switches away from the active one', () => {
    const base = createMemoryStorage({ [STORAGE_KEY]: '8', [SETTINGS.storageKey]: JSON.stringify({ version: SETTINGS.formatVersion, settings: {} }) });
    const p = new ProfilesStore(base);
    const b = p.create('Bia');
    p.view(b.id).setItem(STORAGE_KEY, '3');
    expect(p.remove('p1')).toEqual({ ok: true, switched: true });
    expect(p.activeId).toBe(b.id);
    expect(storageKeys(base).filter((k) => k.startsWith(`${PROFILES.dataPrefix}p1.`))).toEqual([]);
    expect(p.exportProfile('p1')).toBeNull();
    const c = p.create('Caio');
    expect(c.id).not.toBe('p1'); // ids are never reused
    expect(p.remove(c.id)).toEqual({ ok: true, switched: false });
    expect(p.activeId).toBe(b.id);
    expect(new Scoreboard(p.storage).best).toBe(3);
  });
});

describe('profiles: persistence', () => {
  it('restores the profiles and the last active one on the next launch', () => {
    const base = createMemoryStorage();
    const a = new ProfilesStore(base);
    const b = a.create('Bia');
    a.create('Caio');
    a.rename('p1', 'Ana');
    a.switchTo(b.id);
    a.storage.setItem(STORAGE_KEY, '21');
    const again = new ProfilesStore(base);
    expect(again.list.map((p) => p.name)).toEqual(['Ana', 'Bia', 'Caio']);
    expect(again.activeId).toBe(b.id);
    expect(new Scoreboard(again.storage).best).toBe(21);
  });

  it('exports one profile stored data', () => {
    const p = new ProfilesStore(createMemoryStorage({ [STORAGE_KEY]: '4', [SOUND.storageMutedKey]: '1' }));
    expect(p.exportProfile()).toEqual({ id: 'p1', name: 'Player', data: { best: '4', muted: '1' } });
  });
});

describe('profiles: the controller (window.__bote.profiles)', () => {
  function setup(menu = { on: true }) {
    const base = createMemoryStorage({ [STORAGE_KEY]: '10', [SETTINGS.storageKey]: JSON.stringify({ version: SETTINGS.formatVersion, settings: { language: 'pt-BR' } }) });
    const store = new ProfilesStore(base);
    const board = new Scoreboard(store.storage);
    const settings = new SettingsStore(store.storage);
    const progress = new ProgressStore(store.storage);
    const changes = [];
    const seen = [];
    settings.onChange((v) => seen.push(v.language));
    const ctl = new ProfilesController(
      { store, progress, settings, stores: () => [board, progress, settings], canSwitch: () => menu.on, onChanged: (s) => changes.push(s) },
      null,
    );
    return { store, board, settings, progress, ctl, changes, seen, menu };
  }

  it('switches at once: every store reads the new profile and the settings listeners hear it', () => {
    const t = setup();
    const b = t.ctl.create('Bia');
    expect(t.ctl.list()).toEqual([
      { id: 'p1', name: 'Player', active: true },
      { id: b.id, name: 'Bia', active: false },
    ]);
    expect(t.ctl.switch(b.id)).toBe(true);
    expect(t.ctl.active()).toEqual({ id: b.id, name: 'Bia' });
    expect(t.board.best).toBe(0);
    expect(t.seen.at(-1)).toBeNull(); // language back to the browser's
    expect(t.changes.at(-1)).toBe(true);
    t.ctl.switch('p1');
    expect(t.board.best).toBe(10);
    expect(t.seen.at(-1)).toBe('pt-BR');
  });

  it('only switches on the start screen', () => {
    const t = setup();
    const b = t.ctl.create('Bia');
    t.menu.on = false;
    expect(t.ctl.switch(b.id)).toBe(false);
    expect(t.ctl.delete('p1')).toEqual({ ok: false, switched: false }); // would switch
    expect(t.ctl.delete(b.id)).toEqual({ ok: true, switched: false });
    expect(t.ctl.active().id).toBe('p1');
  });

  it('deleting the active profile switches to another and reloads it', () => {
    const t = setup();
    const b = t.ctl.create('Bia');
    expect(t.ctl.delete('p1')).toEqual({ ok: true, switched: true });
    expect(t.ctl.active().id).toBe(b.id);
    expect(t.board.best).toBe(0);
    expect(t.ctl.delete(b.id)).toEqual({ ok: false, switched: false });
  });

  it('names the race players after their profiles, or as guests', () => {
    const t = setup();
    const b = t.ctl.create('Bia');
    expect([raceName(0), raceName(1)]).toEqual(['Player', 'Player 2']);
    t.ctl.setRacePick(1, b.id);
    expect(raceName(1)).toBe('Bia');
    t.ctl.rename(b.id, 'Beatriz');
    expect(raceName(1)).toBe('Beatriz');
    t.ctl.setRacePick(0, b.id); // one profile per player: player 2 becomes a guest
    expect([raceName(0), raceName(1)]).toEqual(['Beatriz', 'Player 2']);
    t.ctl.setRacePick(1, b.id);
    t.ctl.setRacePick(0, null);
    expect(raceName(0)).toBe('Player 1');
    // each player plays their profile's own climber
    const view = t.store.view(b.id);
    new SettingsStore(view).setClimber(0, 'wiry');
    expect(t.ctl.raceClimbers()).toEqual(['sturdy', 'wiry']);
    t.ctl.delete(b.id);
    expect(raceName(1)).toBe('Player 2');
  });

  it('exports a profile', () => {
    const t = setup();
    expect(t.ctl.export().data.best).toBe('10');
    expect(t.ctl.export('p9')).toBeNull();
  });
});
