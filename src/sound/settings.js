// Sound settings (mute, effects volume, music volume), remembered in storage. DOM-free.

import { SOUND } from '../viewConfig.js';
import { clamp } from '../core/math.js';

export class AudioSettings {
  constructor(storage, { mutedKey = SOUND.storageMutedKey, volumeKey = SOUND.storageVolumeKey, musicKey = SOUND.storageMusicKey } = {}) {
    this.storage = storage;
    this.mutedKey = mutedKey;
    this.volumeKey = volumeKey;
    this.musicKey = musicKey;
    this.reload();
  }

  /** Read the sound settings again (another profile's storage). */
  reload() {
    const get = (k) => {
      try {
        return this.storage.getItem(k);
      } catch {
        return null;
      }
    };
    this.muted = get(this.mutedKey) === '1';
    const v = Number.parseFloat(get(this.volumeKey) ?? '');
    this.volume = Number.isFinite(v) ? clamp(v, 0, 1) : SOUND.defaultVolume;
    const m = Number.parseFloat(get(this.musicKey) ?? '');
    this.musicVolume = Number.isFinite(m) ? clamp(m, 0, 1) : SOUND.defaultMusicVolume;
  }

  setMusicVolume(volume) {
    const v = Number(volume);
    this.musicVolume = Number.isFinite(v) ? clamp(v, 0, 1) : this.musicVolume;
    this.#save(this.musicKey, String(this.musicVolume));
  }

  /** The gain the music bus should have (mute silences it too). */
  get musicGain() {
    return this.muted ? 0 : this.musicVolume;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this.#save(this.mutedKey, this.muted ? '1' : '0');
  }

  setVolume(volume) {
    const v = Number(volume);
    this.volume = Number.isFinite(v) ? clamp(v, 0, 1) : this.volume;
    this.#save(this.volumeKey, String(this.volume));
  }

  /** The gain the master bus should have. */
  get gain() {
    return this.muted ? 0 : this.volume;
  }

  #save(key, value) {
    try {
      this.storage.setItem(key, value);
    } catch {
      /* storage blocked: keep the setting for this session */
    }
  }
}
