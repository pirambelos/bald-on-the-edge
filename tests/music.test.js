import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { MUSIC } from '../src/config.js';
import { SOUND } from '../src/viewConfig.js';
import { musicTarget, Conductor } from '../src/core/music.js';
import { AudioSettings } from '../src/sound/settings.js';
import { createMemoryStorage } from '../src/core/scoring.js';
import { EN } from '../src/strings/en.js';
import { PT_BR } from '../src/strings/pt-BR.js';

const play = (o = {}) => musicTarget({ screen: 'play', charging: false, power: 0, height: 0, crumbling: false, rockComing: false, night: 0, zone: 'crags', ...o });

describe('which layers play', () => {
  it('a calm theme on the start screen, the climbing theme in play, nothing behind game over', () => {
    const menu = musicTarget({ screen: 'menu' });
    expect(menu.theme).toBe('calm');
    expect(menu.layers).toMatchObject({ pad: true, arp: true, bass: false, drums: 0, pulse: 0, tension: false });
    expect(menu.tempo).toBe(MUSIC.calm.tempo);
    const p = play();
    expect(p.theme).toBe('climb');
    expect(p.layers).toMatchObject({ pad: true, bass: true, arp: false, drums: 0, pulse: 0, tension: false });
    expect(musicTarget({ screen: 'over' }).theme).toBe('none');
  });

  it('a quiet pulse while charging that rises with the power', () => {
    expect(play({ charging: false, power: 0.9 }).layers.pulse).toBe(0);
    const levels = [0, 0.2, 0.5, 0.8, 1].map((power) => play({ charging: true, power }).layers.pulse);
    expect(levels[0]).toBe(1); // it starts quietly the moment charging begins
    for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeGreaterThanOrEqual(levels[i - 1]);
    expect(levels.at(-1)).toBe(MUSIC.pulseSteps);
  });

  it('more percussion the higher he gets', () => {
    const [a, b, c] = MUSIC.drumsFrom;
    expect(play({ height: a - 1 }).layers.drums).toBe(0);
    expect(play({ height: a }).layers.drums).toBe(1);
    expect(play({ height: b }).layers.drums).toBe(2);
    expect(play({ height: c }).layers.drums).toBe(3);
    expect(play({ height: 500 }).layers.drums).toBe(3);
  });

  it('a tense layer on a crumbling ledge or with a rock coming', () => {
    expect(play().layers.tension).toBe(false);
    expect(play({ crumbling: true }).layers.tension).toBe(true);
    expect(play({ rockComing: true }).layers.tension).toBe(true);
  });

  it('a change of key and instruments at night and in each biome', () => {
    const keys = new Set();
    for (const zone of ['crags', 'snow', 'summit']) {
      for (const night of [0, 1]) {
        const t = play({ zone, night });
        expect(t.voice).toBe(zone);
        expect(t.night).toBe(night === 1);
        expect(t.tempo).toBe(MUSIC.tempo[zone]);
        keys.add(t.key);
        expect(SOUND.music.voices[zone]).toBeTruthy();
      }
    }
    expect(keys.size).toBe(6); // every biome, day and night, in its own key
    expect(play({ night: MUSIC.nightFrom - 0.01 }).night).toBe(false);
  });
});

describe('changes in time with the beat', () => {
  it('layers change on the next beat, keys / instruments / tempo on the next bar, never in between', () => {
    const c = new Conductor(10, play());
    const beat = 60 / MUSIC.tempo.crags;
    const bar = beat * MUSIC.beatsPerBar;
    // charging starts a bit after a beat: the pulse comes in on the next beat
    const now = 10 + beat * 2.3;
    c.update(now, play({ charging: true, power: 0.5 }));
    expect(c.current.layers.pulse).toBe(0);
    expect(c.pending.at).toBeCloseTo(10 + beat * 3, 9);
    expect(c.stateAt(10 + beat * 2.99).layers.pulse).toBe(0);
    expect(c.stateAt(10 + beat * 3).layers.pulse).toBeGreaterThan(0);
    c.update(10 + beat * 3.01, play({ charging: true, power: 0.5 }));
    expect(c.current.layers.pulse).toBeGreaterThan(0);
    // night falls mid-bar: the key and instruments change on the next bar line
    c.update(10 + beat * 5.4, play({ charging: true, power: 0.5, night: 1 }));
    expect(c.pending.at).toBeCloseTo(10 + bar * 2, 9);
    expect(c.current.night).toBe(false);
    c.update(10 + bar * 2 + 0.001, play({ charging: true, power: 0.5, night: 1 }));
    expect(c.current.night).toBe(true);
  });

  it('a new tempo starts from its bar line, and changing back before it lands cancels it', () => {
    const c = new Conductor(0, play());
    const bar = (60 / MUSIC.tempo.crags) * MUSIC.beatsPerBar;
    c.update(0.5, play({ zone: 'summit' }));
    expect(c.pending.at).toBeCloseTo(bar, 9);
    c.update(0.6, play()); // back to the crags before the bar line: nothing changes
    expect(c.pending).toBeNull();
    c.update(0.7, play({ zone: 'summit' }));
    c.update(bar + 0.01, play({ zone: 'summit' }));
    expect(c.tempo).toBe(MUSIC.tempo.summit);
    expect(c.origin).toBeCloseTo(bar, 9);
    const sBeat = 60 / MUSIC.tempo.summit;
    expect(c.next(bar + 0.01)).toBeCloseTo(bar + sBeat, 9); // the summit's beat grid
  });

  it('stingers start on the next beat', () => {
    const c = new Conductor(2, play());
    const beat = 60 / MUSIC.tempo.crags;
    expect(c.sting(2 + beat * 4.2)).toBeCloseTo(2 + beat * 5, 9);
    expect(c.sting(2 + beat * 4)).toBeCloseTo(2 + beat * 4, 9); // exactly on a beat: now
    expect(c.next(1)).toBe(2); // never before the first bar line
  });
});

describe('music settings', () => {
  it('its own volume, saved; mute silences it too', () => {
    const storage = createMemoryStorage();
    const a = new AudioSettings(storage);
    expect(a.musicVolume).toBe(SOUND.defaultMusicVolume);
    a.setMusicVolume(0.3);
    a.setVolume(0.9);
    const b = new AudioSettings(storage);
    expect(b.musicVolume).toBe(0.3);
    expect(b.volume).toBe(0.9);
    expect(b.musicGain).toBe(0.3);
    b.setMuted(true);
    expect(new AudioSettings(storage).musicGain).toBe(0);
    b.setMusicVolume(7);
    expect(b.musicVolume).toBe(1);
  });

  it('labelled in both languages', () => {
    for (const T of [EN, PT_BR]) {
      expect(T.sound.music).toBeTruthy();
      expect(T.settings.musicVolume).toBeTruthy();
      expect(T.settings.effectsVolume).toBeTruthy();
    }
  });
});

describe('no audio files', () => {
  it('nothing in the project (or the built page) is an audio file, and no source loads one', () => {
    const root = path.resolve(__dirname, '..');
    const audio = /\.(mp3|ogg|wav|m4a|aac|flac|opus|webm|mid|midi)$/i;
    const found = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (['node_modules', '.git'].includes(e.name)) continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (audio.test(e.name)) found.push(p);
      }
    };
    walk(root);
    expect(found).toEqual([]);
    const sources = [];
    const scan = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) scan(p);
        else if (/\.(js|html|css)$/.test(e.name)) sources.push(p);
      }
    };
    scan(path.join(root, 'src'));
    sources.push(path.join(root, 'index.html'));
    for (const f of sources) {
      const text = fs.readFileSync(f, 'utf8');
      expect(/\.(mp3|ogg|wav|m4a)['"`]/i.test(text), f).toBe(false);
      expect(/decodeAudioData|new Audio\(|<audio/i.test(text), f).toBe(false);
    }
  });
});
