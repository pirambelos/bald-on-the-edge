// The adaptive music, played: Web Audio synthesis only (no audio files),
// scheduled a little ahead on the audio clock (MUSIC.lookahead) from the
// Conductor's state, one 16th note at a time, so it never waits on a frame and
// every change lands on the beat. Each frame Game calls update() with the
// target for the game state; stingers (a new best, game over) start on the
// next beat. Nothing is created before the sound engine is unlocked.

import { MUSIC } from '../config.js';
import { SOUND } from '../viewConfig.js';
import { Conductor, musicTarget } from '../core/music.js';

const M = SOUND.music;
const freq = (midi) => 440 * 2 ** ((midi - 69) / 12);

export class MusicEngine {
  /** @param {import('./engine.js').SoundEngine} engine */
  constructor(engine) {
    this.engine = engine;
    this.conductor = null;
    this.nextStep = 0;
    this.count = 0;
  }

  get ctx() {
    return this.engine.ctx;
  }

  /** Every frame: steer towards the game state's music and schedule what is due. */
  update(target) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (!this.conductor) {
      this.conductor = new Conductor(now + 0.05, target);
      this.nextStep = this.conductor.origin;
      this.count = 0;
    }
    const c = this.conductor;
    c.update(now, target);
    if (this.nextStep < now) {
      // after a stall (tab in the background): pick the grid up again, never play a backlog
      this.count = Math.ceil((now - c.origin) / c.step);
      this.nextStep = c.origin + this.count * c.step;
    }
    const end = now + MUSIC.lookahead;
    while (this.nextStep < end) {
      const origin = c.origin;
      c.arrive(this.nextStep);
      if (c.origin !== origin) this.count = 0; // a new tempo from this bar line
      this.#step(c.current, this.count, this.nextStep, c);
      this.count++;
      this.nextStep = c.origin + this.count * c.step;
    }
  }

  /** A stinger on the next beat: 'best' (a new best) or 'over' (game over). */
  sting(kind) {
    const ctx = this.ctx;
    if (!ctx || !this.conductor) return;
    const at = this.conductor.sting(ctx.currentTime);
    const st = this.conductor.stateAt(at);
    const notes = kind === 'best' ? M.stingBest : M.stingOver;
    const len = this.conductor.step * (kind === 'best' ? 1 : 2);
    notes.forEach((n, i) => this.#tone(this.#voice(st).lead, freq(st.key + 12 + n), at + i * len, len * 1.6, M.gain.sting, this.#cutoff(st) * 1.5));
  }

  #voice(st) {
    const v = M.voices[st.voice] ?? M.voices.crags;
    return st.night ? { ...v, pad: M.night.pad } : v;
  }

  #cutoff(st) {
    return this.#voice(st).cutoff * (st.night ? M.night.cutoffFactor : 1);
  }

  /** Play 16th note `n` (counted from the tempo's bar line) at audio time `t`. */
  #step(st, n, t, c) {
    if (st.theme === 'none') return;
    const L = st.layers;
    const perBar = MUSIC.stepsPerBeat * MUSIC.beatsPerBar;
    const pos = n % perBar;
    const bar = Math.floor(n / perBar);
    const chord = M.progression[bar % M.progression.length];
    const v = this.#voice(st);
    const cutoff = this.#cutoff(st);
    if (L.pad && pos === 0) {
      for (const d of chord) this.#tone(v.pad, freq(st.key + d), t, c.bar, M.gain.pad, cutoff, M.padAttack, M.padRelease, v.bell);
    }
    if (L.arp && pos % 4 === 0) {
      const d = chord[(pos / 4) % chord.length] + 12;
      this.#tone(v.lead === 'square' ? 'triangle' : v.lead, freq(st.key + d), t, c.beat * 1.5, M.gain.arp, cutoff * 0.8);
    }
    if (L.bass && (pos === 0 || pos === 8)) this.#tone('sawtooth', freq(st.key - 12 + chord[0]), t, c.beat * 1.6, M.gain.bass, cutoff * 0.35);
    if (L.drums >= 1 && (pos === 0 || pos === 8 || (L.drums >= 3 && pos === 10))) this.#kick(t);
    if ((L.drums === 2 && pos % 4 === 2) || (L.drums >= 3 && pos % 2 === 0)) this.#hat(t); // offbeat 8ths, then every 8th
    if (L.drums >= 3 && (pos === 4 || pos === 12)) this.#snare(t);
    if (L.pulse > 0 && pos % 2 === 0) {
      const k = L.pulse / MUSIC.pulseSteps;
      const d = M.scale[Math.min(M.scale.length - 1, L.pulse)];
      this.#tone(v.lead, freq(st.key + 12 + d), t, c.step * 1.2, M.gain.pulse * (0.35 + 0.65 * k), cutoff);
    }
    if (L.tension) this.#tone('sawtooth', freq(st.key + 12 + M.tensionInterval), t, c.step * 0.9, M.gain.tension * (pos % 2 ? 0.6 : 1), cutoff * 1.2);
  }

  /** One note: oscillator -> low-pass -> envelope -> music bus. */
  #tone(type, f, t, length, gain, cutoff, attack = 0.01, release = M.noteRelease, bell = 0) {
    const ctx = this.ctx;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(gain, t + attack);
    env.gain.setValueAtTime(gain, t + Math.max(attack, length - release));
    env.gain.linearRampToValueAtTime(0, t + length + release);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = cutoff;
    lp.connect(env).connect(this.engine.musicBus);
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = f;
    osc.connect(lp);
    osc.start(t);
    osc.stop(t + length + release + 0.05);
    if (bell) {
      const b = ctx.createOscillator();
      b.type = 'sine';
      b.frequency.value = f * bell;
      b.connect(lp);
      b.start(t);
      b.stop(t + length + release + 0.05);
    }
  }

  #kick(t) {
    const ctx = this.ctx;
    const K = M.kick;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(K.from, t);
    osc.frequency.exponentialRampToValueAtTime(K.to, t + K.length);
    const env = ctx.createGain();
    env.gain.setValueAtTime(M.gain.kick, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + K.length);
    osc.connect(env).connect(this.engine.musicBus);
    osc.start(t);
    osc.stop(t + K.length + 0.02);
  }

  #noiseHit(t, type, f, q, length, gain) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.engine.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = f;
    filter.Q.value = q;
    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + length);
    src.connect(filter).connect(env).connect(this.engine.musicBus);
    src.start(t, (t * 7.31) % Math.max(0.01, SOUND.noiseSeconds - length)); // a different stretch of the noise each hit
    src.stop(t + length + 0.02);
  }

  #snare(t) {
    this.#noiseHit(t, 'bandpass', M.snare.freq, M.snare.q, M.snare.length, M.gain.snare);
  }

  #hat(t) {
    this.#noiseHit(t, 'highpass', M.hat.freq, 0.7, M.hat.length, M.gain.hat);
  }
}

export { musicTarget };
