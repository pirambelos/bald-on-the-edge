import { describe, it, expect } from 'vitest';
import { SOUND } from '../src/viewConfig.js';
import { PHYSICS } from '../src/config.js';
import { AudioSettings } from '../src/sound/settings.js';
import { windSound, chargeFrequency, creakSound, thudGain, landingKind } from '../src/sound/mapping.js';
import { createMemoryStorage } from '../src/core/scoring.js';
import { chargePower } from '../src/core/physics.js';

describe('sound settings', () => {
  it('defaults, remembers mute and volume, and clamps', () => {
    const storage = createMemoryStorage();
    const a = new AudioSettings(storage);
    expect(a.muted).toBe(false);
    expect(a.volume).toBe(SOUND.defaultVolume);
    a.setVolume(0.3);
    a.setMuted(true);
    expect(a.gain).toBe(0);
    const b = new AudioSettings(storage);
    expect(b.muted).toBe(true);
    expect(b.volume).toBe(0.3);
    b.setMuted(false);
    expect(b.gain).toBe(0.3);
    b.setVolume(7);
    expect(b.volume).toBe(1);
    b.setVolume('nope');
    expect(b.volume).toBe(1);
    expect(new AudioSettings(createMemoryStorage({ [SOUND.storageVolumeKey]: 'x' })).volume).toBe(SOUND.defaultVolume);
  });
});

describe('sound mapping', () => {
  it('wind gets louder and higher with strength and pans with its direction', () => {
    const calm = windSound(0, 0, {});
    const strong = windSound(4, 0, {});
    expect(strong.gain).toBeGreaterThan(calm.gain);
    expect(strong.freq).toBeGreaterThan(calm.freq);
    expect(strong.gain).toBeLessThanOrEqual(SOUND.wind.maxGain);
    expect(windSound(2, Math.PI / 2, {}).pan).toBeCloseTo(1); // blowing to the right
    expect(windSound(2, -Math.PI / 2, {}).pan).toBeCloseTo(-1);
    expect(windSound(2, 0, {}).pan).toBeCloseTo(0);
  });

  it('the charge tone follows the power bar, up and back down', () => {
    expect(chargeFrequency(0)).toBe(SOUND.charge.minFreq);
    expect(chargeFrequency(1)).toBe(SOUND.charge.maxFreq);
    const rising = chargeFrequency(chargePower(0.5));
    const peak = chargeFrequency(chargePower(1.1));
    const falling = chargeFrequency(chargePower(1.7));
    expect(peak).toBeGreaterThan(rising);
    expect(falling).toBeLessThan(peak);
  });

  it('the rope creak follows swing speed; thuds follow impact', () => {
    expect(creakSound(0, {}).gain).toBe(0);
    expect(creakSound(8, {}).gain).toBeGreaterThan(creakSound(3, {}).gain);
    expect(creakSound(8, {}).freq).toBeGreaterThan(creakSound(3, {}).freq);
    expect(thudGain(12)).toBeGreaterThan(thudGain(4));
    expect(thudGain(1000)).toBe(SOUND.thud.maxGain);
  });

  it('picks the landing sound from the ledge and where you touched down', () => {
    const plain = { crumbly: false };
    expect(landingKind(plain, 0.2, PHYSICS.rimStart)).toBe('normal');
    expect(landingKind(plain, 0.9, PHYSICS.rimStart)).toBe('rim');
    expect(landingKind({ crumbly: true }, 0.9, PHYSICS.rimStart)).toBe('crumbly');
  });
});
