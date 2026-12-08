// Sound orchestration: settings (mute/volume, remembered), the synth engine,
// unlocking audio on the first user gesture, the start-screen controls and the
// per-frame continuous voices.

import { AudioSettings } from '../sound/settings.js';
import { SoundEngine } from '../sound/engine.js';
import { MusicEngine } from '../sound/music.js';
import { screenAngle } from '../core/cameraMath.js';

export class AudioController {
  constructor(storage, hud) {
    this.hud = hud;
    this.settings = new AudioSettings(storage);
    this.sound = new SoundEngine(this.settings);
    this.music = new MusicEngine(this.sound);
    this.params = { windStrength: 0, windAngle: 0, menu: true, charging: false, power: 0, swinging: false, swingSpeed: 0 };
    hud.onSoundControls({
      onMute: () => this.toggleMute(),
      onVolume: (v) => this.setVolume(v),
      onMusic: (v) => this.setMusicVolume(v),
    });
    hud.setSoundControls(this.settings.muted, this.settings.volume, this.settings.musicVolume);
    this.listeners = []; // other views of the sound settings (the settings screen)
    this.#unlockOnFirstGesture();
  }

  /** Browsers allow audio only after a user gesture: start it on the first click, tap or key press. */
  #unlockOnFirstGesture() {
    const unlock = () => {
      this.sound.unlock();
      if (!this.sound.ready) return;
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
  }

  /** Another profile's sound settings, applied at once. */
  reload() {
    this.settings.reload();
    this.#apply();
  }

  toggleMute() {
    this.settings.setMuted(!this.settings.muted);
    this.#apply();
  }

  #apply() {
    this.sound.applySettings();
    this.refreshHud();
  }

  /** The sound controls' labels (also after a language change). */
  refreshHud() {
    this.hud.setSoundControls(this.settings.muted, this.settings.volume, this.settings.musicVolume);
    for (const fn of this.listeners) fn(this.settings);
  }

  setVolume(v) {
    this.settings.setVolume(v);
    if (v > 0 && this.settings.muted) this.settings.setMuted(false);
    this.#apply();
  }

  setMusicVolume(v) {
    this.settings.setMusicVolume(v);
    if (v > 0 && this.settings.muted) this.settings.setMuted(false);
    this.#apply();
  }

  setMuted(muted) {
    this.settings.setMuted(muted);
    this.#apply();
  }

  /** Every frame: the music for the game state (core/music.js musicTarget). */
  updateMusic(target) {
    this.music.update(target);
  }

  /** Continuous voices for the live game. */
  updateLive(s, cameraYaw) {
    const p = this.params;
    const charging = s.state === 'charging';
    p.windStrength = Math.hypot(s.wind.x, s.wind.z);
    p.windAngle = screenAngle(s.wind, cameraYaw);
    p.menu = s.state === 'menu';
    p.charging = charging;
    p.power = s.power;
    p.swinging = s.state === 'swinging';
    p.swingSpeed = Math.hypot(s.player.vel.x, s.player.vel.y, s.player.vel.z);
    this.sound.update(p);
  }

  /** Continuous voices while watching the fall: only the wind of that moment. */
  updateReplay(wind, cameraYaw) {
    const p = this.params;
    p.windStrength = Math.hypot(wind.x, wind.z);
    p.windAngle = screenAngle(wind, cameraYaw);
    p.menu = false;
    p.charging = false;
    p.power = 0;
    p.swinging = false;
    p.swingSpeed = 0;
    this.sound.update(p);
  }
}
