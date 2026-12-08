// Adaptive music, the deciding part (sound/music.js plays it).
//
// musicTarget(game) says what should play for a game state: the theme (calm
// on the start screen, the climbing theme in play, nothing behind game over),
// its key, instruments ('voice': the biome, darker at night) and tempo, and
// the layers: pad, bass, drums (more as he gets higher), a pulse while
// charging that rises with the power, and a tense layer on a crumbling ledge
// or with a rock coming.
//
// Conductor keeps the music in time: a change of target never cuts in, it
// takes effect on the next beat (layers) or the next bar (theme, key, voice,
// tempo); stingers start on the next beat. Pure: it is driven with the audio
// clock's time.

import { MUSIC } from '../config.js';

const LAYERS_OFF = Object.freeze({ pad: false, bass: false, drums: 0, pulse: 0, tension: false, arp: false });

/**
 * @param {object} g  { screen: 'menu' | 'play' | 'over', charging, power (0..1), height (ledge), crumbling, rockComing, night (0..1), zone }
 */
export function musicTarget(g) {
  if (g.screen === 'menu') {
    return { theme: 'calm', tempo: MUSIC.calm.tempo, key: MUSIC.calm.key, voice: 'crags', night: false, layers: { ...LAYERS_OFF, pad: true, arp: true } };
  }
  if (g.screen !== 'play') return { theme: 'none', tempo: MUSIC.calm.tempo, key: MUSIC.calm.key, voice: 'crags', night: false, layers: { ...LAYERS_OFF } };
  const zone = g.zone ?? 'crags';
  const night = (g.night ?? 0) >= MUSIC.nightFrom;
  const drums = MUSIC.drumsFrom.filter((h) => (g.height ?? 0) >= h).length;
  const pulse = g.charging ? Math.max(1, Math.ceil((g.power ?? 0) * MUSIC.pulseSteps)) : 0;
  return {
    theme: 'climb',
    tempo: MUSIC.tempo[zone],
    key: MUSIC.keys[zone] + (night ? MUSIC.nightShift : 0),
    voice: zone,
    night,
    layers: { pad: true, bass: true, drums, pulse, tension: Boolean(g.crumbling || g.rockComing), arp: false },
  };
}

const sameLayers = (a, b) => a.pad === b.pad && a.bass === b.bass && a.drums === b.drums && a.pulse === b.pulse && a.tension === b.tension && a.arp === b.arp;
const sameFrame = (a, b) => a.theme === b.theme && a.tempo === b.tempo && a.key === b.key && a.voice === b.voice && a.night === b.night;

export class Conductor {
  constructor(start = 0, target = musicTarget({ screen: 'menu' })) {
    this.origin = start; // a bar line
    this.tempo = target.tempo;
    this.current = target;
    this.pending = null; // { at, state }
  }

  get beat() {
    return 60 / this.tempo;
  }

  get bar() {
    return this.beat * MUSIC.beatsPerBar;
  }

  get step() {
    return this.beat / MUSIC.stepsPerBeat;
  }

  /** The first beat (or bar) line at or after `time`. */
  next(time, unit = 'beat') {
    const len = unit === 'bar' ? this.bar : this.beat;
    const n = Math.ceil((time - this.origin) / len - 1e-9);
    return this.origin + Math.max(0, n) * len;
  }

  /**
   * Steer towards `target` at audio time `now`: a change waits for the next
   * beat (only layers differ) or bar (theme, key, voice or tempo differ).
   * Returns the state playing at `now`.
   */
  update(now, target) {
    this.arrive(now);
    const base = this.pending ? this.pending.state : this.current;
    if (sameFrame(target, base) && sameLayers(target.layers, base.layers)) return this.current;
    if (sameFrame(target, this.current) && sameLayers(target.layers, this.current.layers)) {
      this.pending = null; // back to what is playing: nothing to change
      return this.current;
    }
    const unit = sameFrame(target, this.current) ? 'beat' : 'bar';
    this.pending = { at: this.next(now, unit), state: target };
    return this.current;
  }

  /** Let a pending change take effect if `time` reached it (the scheduler calls this as it schedules ahead). */
  arrive(now) {
    if (!this.pending || now < this.pending.at) return;
    const { at, state } = this.pending;
    if (state.tempo !== this.tempo) {
      this.origin = at; // a new tempo counts from this bar line
      this.tempo = state.tempo;
    }
    this.current = state;
    this.pending = null;
  }

  /** The state that plays at `time` (now or a little ahead: the scheduler looks ahead). */
  stateAt(time) {
    return this.pending && time >= this.pending.at ? this.pending.state : this.current;
  }

  /** Start time of a stinger asked for at `now`: the next beat. */
  sting(now) {
    return this.next(now, 'beat');
  }
}
