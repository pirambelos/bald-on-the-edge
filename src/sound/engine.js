// Every sound is synthesized with the Web Audio API: no audio files.
//
// Continuous voices (started once, then steered every frame):
//   wind   - looping noise -> band-pass -> gain -> stereo panner
//   charge - oscillator whose pitch follows the power bar
//   creak  - sawtooth -> narrow band-pass, loudness/pitch follow swing speed
// One-shots (built per event): jump whoosh, landing thuds (normal / slippery
// rim / crumbly), rope clink, collapse rumble, fall cry.
//
// Browsers only allow audio after a user gesture, so nothing is created until
// unlock() is called from a click or key press. Without Web Audio support the
// engine silently does nothing.

import { SOUND as S } from '../viewConfig.js';
import { windSound, chargeFrequency, creakSound, thudGain } from './mapping.js';

export class SoundEngine {
  /** @param {import('./settings.js').AudioSettings} settings */
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.windOut = { gain: 0, freq: 0, pan: 0 };
    this.voice = S.voices.sturdy; // the climber's own sounds (setVoice)
    this.creakOut = { gain: 0, freq: 0 };
  }

  /** The climber whose jump, landing and cry sounds play ('sturdy' | 'wiry'). */
  setVoice(climber) {
    this.voice = S.voices[climber] ?? S.voices.sturdy;
  }

  get ready() {
    return this.ctx !== null;
  }

  /** Create (or resume) the audio context. Call from a user gesture. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.#build();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.ctx.suspend();
      else this.ctx.resume();
    });
  }

  applySettings() {
    if (!this.ctx) return;
    this.#set(this.master.gain, this.settings.gain);
    this.#set(this.musicBus.gain, this.settings.musicGain);
  }

  // --- graph -----------------------------------------------------------------

  #build() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.settings.gain;
    this.master.connect(ctx.destination);
    // the music has its own bus (own volume; mute silences it too)
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.settings.musicGain;
    this.musicBus.connect(ctx.destination);

    const len = Math.floor(ctx.sampleRate * S.noiseSeconds);
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    // wind
    const windSrc = this.#noiseSource(true);
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.Q.value = S.wind.q;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.windPan = ctx.createStereoPanner();
    windSrc.connect(this.windFilter).connect(this.windGain).connect(this.windPan).connect(this.master);
    windSrc.start();

    // charge tone
    this.chargeOsc = ctx.createOscillator();
    this.chargeOsc.type = S.charge.type;
    this.chargeGain = ctx.createGain();
    this.chargeGain.gain.value = 0;
    this.chargeOsc.connect(this.chargeGain).connect(this.master);
    this.chargeOsc.start();

    // rope creak
    this.creakOsc = ctx.createOscillator();
    this.creakOsc.type = S.rope.creakType;
    const creakBand = ctx.createBiquadFilter();
    creakBand.type = 'bandpass';
    creakBand.frequency.value = S.rope.creakBandFreq;
    creakBand.Q.value = S.rope.creakQ;
    this.creakGain = ctx.createGain();
    this.creakGain.gain.value = 0;
    this.creakOsc.connect(creakBand).connect(this.creakGain).connect(this.master);
    this.creakOsc.start();
  }

  #noiseSource(loop = false) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = loop;
    return src;
  }

  #set(param, value) {
    param.setTargetAtTime(value, this.ctx.currentTime, S.smoothing);
  }

  /** A gain node with an attack/decay envelope, connected to the master bus. */
  #envelope(peak, duration, attack = S.envelope.attack) {
    const g = this.ctx.createGain();
    const t = this.ctx.currentTime;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(S.envelope.silence, t + duration);
    g.connect(this.master);
    return g;
  }

  // --- continuous voices -------------------------------------------------------

  /**
   * @param {object} p  { windStrength, windAngle, menu, charging, power, swinging, swingSpeed }
   */
  update(p) {
    if (!this.ctx) return;
    const w = windSound(p.windStrength, p.windAngle, this.windOut);
    this.#set(this.windGain.gain, w.gain * (p.menu ? S.wind.menuFactor : 1));
    this.#set(this.windFilter.frequency, w.freq);
    this.#set(this.windPan.pan, w.pan);

    this.#set(this.chargeGain.gain, p.charging ? S.charge.gain : 0);
    if (p.charging) this.#set(this.chargeOsc.frequency, chargeFrequency(p.power));

    const c = creakSound(p.swinging ? p.swingSpeed : 0, this.creakOut);
    this.#set(this.creakGain.gain, c.gain);
    this.#set(this.creakOsc.frequency, c.freq);
  }

  // --- one-shots -----------------------------------------------------------------

  jump(power) {
    if (!this.ctx) return;
    const W = S.whoosh;
    const t = this.ctx.currentTime;
    const src = this.#noiseSource();
    const band = this.ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = W.q;
    band.frequency.setValueAtTime(W.startFreq * this.voice.whoosh, t);
    band.frequency.exponentialRampToValueAtTime(W.endFreq * this.voice.whoosh, t + W.duration);
    src.connect(band).connect(this.#envelope(W.gain * (W.minShare + (1 - W.minShare) * power), W.duration, W.attack));
    src.start(t);
    src.stop(t + W.duration);
  }

  /** @param {'normal'|'rim'|'crumbly'} kind */
  land(kind, impact) {
    if (!this.ctx) return;
    const T = S.thud;
    const t = this.ctx.currentTime;
    const peak = thudGain(impact) * this.voice.thudGain; // a light climber lands lighter, higher
    // body thump: a falling sine plus a dull noise puff
    const osc = this.ctx.createOscillator();
    osc.frequency.setValueAtTime(T.startFreq * this.voice.thud, t);
    osc.frequency.exponentialRampToValueAtTime(T.endFreq * this.voice.thud, t + T.duration);
    osc.connect(this.#envelope(peak, T.duration));
    osc.start(t);
    osc.stop(t + T.duration);
    const puff = this.#noiseSource();
    const low = this.ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = T.noiseCutoff;
    puff.connect(low).connect(this.#envelope(peak * T.puffShare, T.duration * T.puffShare));
    puff.start(t);
    puff.stop(t + T.duration);

    if (kind === 'rim') this.#skid(t);
    else if (kind === 'crumbly') this.#crackle(t, S.crackle);
  }

  #skid(t) {
    const K = S.skid;
    const src = this.#noiseSource();
    const high = this.ctx.createBiquadFilter();
    high.type = 'bandpass';
    high.frequency.setValueAtTime(K.startFreq, t);
    high.frequency.exponentialRampToValueAtTime(K.endFreq, t + K.duration);
    src.connect(high).connect(this.#envelope(K.gain, K.duration, K.attack));
    src.start(t);
    src.stop(t + K.duration);
  }

  /** A run of short filtered noise bursts (crumbling ledge, rock breaking off). */
  #crackle(t, C, scale = 1) {
    for (let i = 0; i < C.bursts; i++) {
      const start = t + i * C.spacing;
      const src = this.#noiseSource();
      const band = this.ctx.createBiquadFilter();
      band.type = 'bandpass';
      const variant = ((i * C.pitchScatter) % C.pitchVariants) / (C.pitchVariants - 1); // a fixed scatter of pitches across the bursts
      band.frequency.value = C.freq * (1 - C.freqSpread / 2 + C.freqSpread * variant);
      band.Q.value = C.q;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(C.gain * scale, start + C.attack);
      g.gain.exponentialRampToValueAtTime(S.envelope.silence, start + C.burstLength);
      g.connect(this.master);
      src.connect(band).connect(g);
      src.start(start, (i * C.offsetStep) % S.noiseSeconds);
      src.stop(start + C.burstLength + C.tail);
    }
  }

  /** A rock breaking off somewhere above; `gain` 0..1 falls off with distance. */
  rockWarning(gain) {
    if (!this.ctx || gain <= 0) return;
    this.#crackle(this.ctx.currentTime, S.rockCrumble, gain);
  }

  /** Metallic clink when the rope hooks an anchor. */
  hook() {
    if (!this.ctx) return;
    const R = S.rope;
    const t = this.ctx.currentTime;
    for (const mult of [1, R.clinkPartial]) {
      const osc = this.ctx.createOscillator();
      osc.frequency.value = R.clinkFreq * mult;
      osc.connect(this.#envelope(R.clinkGain / mult, R.clinkDuration / mult));
      osc.start(t);
      osc.stop(t + R.clinkDuration);
    }
  }

  /** Deep rumble when a ledge collapses. */
  collapse() {
    if (!this.ctx) return;
    const R = S.rumble;
    const t = this.ctx.currentTime;
    const src = this.#noiseSource();
    const low = this.ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = R.cutoff;
    src.connect(low).connect(this.#envelope(R.gain, R.duration, R.attack));
    src.start(t);
    src.stop(t + R.duration);
    const osc = this.ctx.createOscillator();
    osc.frequency.value = R.toneFreq;
    osc.connect(this.#envelope(R.gain * R.toneShare, R.duration, R.toneAttack));
    osc.start(t);
    osc.stop(t + R.duration);
  }

  /** A short falling "whoaaa": a sliding sawtooth through two vowel formants, with vibrato. */
  cry() {
    const k = this.voice.cry;
    this.#voice(k === 1 ? S.cry : { ...S.cry, startFreq: S.cry.startFreq * k, endFreq: S.cry.endFreq * k });
  }

  /** The goat's bleat (same voice, high and wobbly). */
  bleat() {
    this.#voice(S.bleat);
  }

  /** Wings: a flock taking off. */
  flutter() {
    if (!this.ctx) return;
    this.#crackle(this.ctx.currentTime, S.flutter, 1);
  }

  #voice(C) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(C.startFreq, t);
    osc.frequency.exponentialRampToValueAtTime(C.endFreq, t + C.duration);
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = C.vibratoFreq;
    const depth = this.ctx.createGain();
    depth.gain.value = C.vibratoDepth;
    lfo.connect(depth).connect(osc.frequency);
    const out = this.#envelope(C.gain, C.duration, C.attack);
    for (const f of C.formants) {
      const band = this.ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = f;
      band.Q.value = C.q;
      osc.connect(band).connect(out);
    }
    osc.start(t);
    lfo.start(t);
    osc.stop(t + C.duration);
    lfo.stop(t + C.duration);
  }
}
