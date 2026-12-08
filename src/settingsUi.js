// The settings screen (from the start screen): remap the keyboard (solo and
// the two race players) and the gamepad, reset the controls, choose the
// charge mode and switch the accessibility options. Changes go straight to
// the SettingsStore (core/settings.js), which saves them and applies them at
// once. Remapping: click an action, then press the new key (or gamepad
// button); Escape cancels. Clashes are listed as warnings.

import { SETTINGS } from './config.js';
import { QUALITY_LEVELS, effectiveQuality } from './core/quality.js';
import { TEXT, keyName, padName, LANGUAGE_CODES } from './strings.js';

export class SettingsUi {
  /** @param {SettingsStore} store */
  constructor(store, { onClose }, doc = document, win = window, nav = globalThis.navigator) {
    this.store = store;
    this.onClose = onClose;
    this.doc = doc;
    this.nav = nav;
    this.isOpen = false;
    this.capture = null; // { kind: 'key' | 'race' | 'pad', action, player, button, before }
    this.screen = doc.getElementById('screen-settings');
    this.panel = doc.getElementById('settings-panel');
    this.startScreen = doc.getElementById('screen-start');
    this.openBtn = doc.getElementById('settings-open');
    this.#click(this.openBtn, () => this.open());
    this.gameBtn = doc.getElementById('settings-hud'); // in the HUD: settings during a climb (Game pauses it)
    this.inGame = false;
    this.retranslate();
    this.screen.addEventListener('pointerdown', (e) => e.stopPropagation());
    // a key pressed while remapping goes to the remap, never to the game (capture phase, before Input)
    win.addEventListener(
      'keydown',
      (e) => {
        if (!this.capture) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.code === 'Escape') this.capture = null;
        else if (this.capture.kind === 'key') store.remapKey(this.capture.action, e.code);
        else if (this.capture.kind === 'race') store.remapRaceKey(this.capture.player, this.capture.action, e.code);
        else return; // waiting for a gamepad button
        this.justCaptured = true; // its keyup must not reach the game either
        this.capture = null;
        this.render();
      },
      true,
    );
    win.addEventListener(
      'keyup',
      (e) => {
        if (this.justCaptured) {
          this.justCaptured = false;
          e.stopImmediatePropagation();
        }
      },
      true,
    );
    store.onChange(() => {
      if (this.isOpen) this.render();
    });
  }

  #click(btn, fn) {
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
    });
  }

  /** (Re)apply the texts in the current language (the open screen is redrawn). */
  retranslate() {
    this.openBtn.textContent = TEXT.settings.open;
    this.openBtn.title = TEXT.settings.openTitle;
    if (this.gameBtn) {
      this.gameBtn.title = TEXT.settings.openInGame;
      this.gameBtn.setAttribute('aria-label', TEXT.settings.openInGame);
    }
    if (this.isOpen) this.render();
  }

  /** @param {boolean} inGame  opened during a climb: the start screen stays hidden */
  open(inGame = false) {
    if (this.isOpen) return;
    this.isOpen = true;
    this.inGame = inGame;
    this.capture = null;
    this.render();
    this.screen.classList.remove('hidden');
    this.startScreen.classList.add('hidden');
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.capture = null;
    this.screen.classList.add('hidden');
    if (!this.inGame) this.startScreen.classList.remove('hidden');
    this.inGame = false;
    this.onClose?.();
  }

  /** Escape: cancel a remap first, else close. Returns true if it was used. */
  back() {
    if (this.capture) {
      this.capture = null;
      this.render();
      return true;
    }
    this.close();
    return true;
  }

  /** Every frame while open: a gamepad button pressed for a remap. */
  tick() {
    const c = this.capture;
    if (!this.isOpen || !c || c.kind !== 'pad') return;
    const pads = this.nav?.getGamepads ? [...this.nav.getGamepads()].filter((p) => p && p.connected) : [];
    if (!pads.length) {
      if (!c.noPad) {
        c.noPad = true;
        this.render();
      }
      return;
    }
    const pressed = pads[0].buttons.map((b) => Boolean(b?.pressed));
    if (!c.before) {
      c.before = pressed; // buttons already down when the remap started don't count
      return;
    }
    const i = pressed.findIndex((p, k) => p && !c.before[k]);
    c.before = pressed;
    if (i < 0) return;
    this.capture = null;
    this.store.remapPad(c.action, i);
    this.render();
  }

  render() {
    const T = TEXT.settings;
    const v = this.store.values;
    const doc = this.doc;
    const p = this.panel;
    p.textContent = '';
    const el = (tag, text, cls) => {
      const e = doc.createElement(tag);
      if (text !== undefined) e.textContent = text;
      if (cls) e.className = cls;
      return e;
    };
    p.appendChild(el('h2', T.title));
    const cap = this.capture;
    const bindRow = (grid, label, value, active, onClick) => {
      grid.appendChild(el('span', label));
      const b = el('button', active ? (cap.kind === 'pad' ? T.pressButton : T.pressKey) : value, `bind${active ? ' capturing' : ''}`);
      b.type = 'button';
      this.#click(b, onClick);
      grid.appendChild(b);
    };
    const warn = (list, name) => {
      for (const c of list) p.appendChild(el('p', '\u26A0 ' + T.conflict(name(c.code), c.actions.map((a) => this.#actionName(a))), 'settings-warning'));
    };
    const conflicts = this.store.conflicts;

    // keyboard (solo, tutorial)
    p.appendChild(el('h3', T.controls));
    let grid = el('div', undefined, 'settings-grid');
    for (const action of Object.keys(SETTINGS.keys)) {
      const active = cap?.kind === 'key' && cap.action === action;
      bindRow(grid, T.actions[action], v.keys[action].map(keyName).join(' / '), active, () => this.#start({ kind: 'key', action }));
    }
    p.appendChild(grid);
    warn(conflicts.keys, keyName);

    // race keys
    p.appendChild(el('h3', T.race));
    grid = el('div', undefined, 'settings-grid');
    v.raceKeys.forEach((keys, player) => {
      for (const action of Object.keys(keys)) {
        const active = cap?.kind === 'race' && cap.player === player && cap.action === action;
        bindRow(grid, `${T.raceNames[player]}: ${T.actions[action]}`, keyName(keys[action]), active, () => this.#start({ kind: 'race', player, action }));
      }
    });
    p.appendChild(grid);
    warn(conflicts.race, keyName);

    // gamepad
    p.appendChild(el('h3', T.pad));
    grid = el('div', undefined, 'settings-grid');
    for (const action of Object.keys(SETTINGS.pad)) {
      const active = cap?.kind === 'pad' && cap.action === action;
      bindRow(grid, T.actions[action], padName(v.pad[action]), active, () => this.#start({ kind: 'pad', action }));
    }
    p.appendChild(grid);
    if (cap?.kind === 'pad' && cap.noPad) p.appendChild(el('p', T.noPad, 'settings-warning'));
    warn(conflicts.pad, padName);
    const reset = el('button', T.reset);
    reset.type = 'button';
    this.#click(reset, () => {
      this.capture = null;
      this.store.resetControls();
    });
    p.appendChild(el('p')).appendChild(reset);

    // sound: effects and music volumes side by side, and mute (the same settings as the start screen's)
    if (this.audio) {
      const a = this.audio.settings;
      p.appendChild(el('h3', T.sound));
      const slider = (label, value, id, onInput) => {
        const l = el('label', label);
        const input = el('input');
        input.type = 'range';
        Object.assign(input, { min: 0, max: 1, step: 0.05, id });
        input.value = String(value);
        input.addEventListener('input', () => onInput(Number(input.value)));
        l.appendChild(input);
        p.appendChild(l);
      };
      slider(T.effectsVolume, a.volume, 'settings-volume', (v) => this.audio.setVolume(v));
      slider(T.musicVolume, a.musicVolume, 'settings-music', (v) => this.audio.setMusicVolume(v));
      const mute = el('label');
      const box = el('input');
      box.type = 'checkbox';
      box.id = 'settings-mute';
      box.checked = a.muted;
      box.addEventListener('change', () => this.audio.setMuted(box.checked));
      mute.append(box, T.muteAll);
      p.appendChild(mute);
    }

    // language (each one named in its own language)
    p.appendChild(el('h3', T.language));
    const langSelect = el('select');
    langSelect.id = 'settings-language';
    const auto = el('option', T.languageAuto);
    auto.value = '';
    langSelect.appendChild(auto);
    for (const code of LANGUAGE_CODES) {
      const o = el('option', TEXT.languageNames[code]);
      o.value = code;
      o.lang = code;
      langSelect.appendChild(o);
    }
    langSelect.value = v.language ?? '';
    langSelect.addEventListener('change', () => this.store.set('language', langSelect.value || null));
    langSelect.addEventListener('keydown', (e) => e.stopPropagation());
    p.appendChild(el('p')).appendChild(langSelect);

    // graphics level (picked automatically on the first launch until the player picks one)
    p.appendChild(el('h3', T.graphics));
    const qSelect = el('select');
    qSelect.id = 'settings-quality';
    for (const level of QUALITY_LEVELS) {
      const o = el('option', T.qualities[level]);
      o.value = level;
      qSelect.appendChild(o);
    }
    qSelect.value = effectiveQuality({ quality: v.quality, source: v.qualitySource });
    qSelect.addEventListener('change', () => this.store.setQuality(qSelect.value));
    qSelect.addEventListener('keydown', (e) => e.stopPropagation());
    const qRow = p.appendChild(el('p'));
    qRow.appendChild(qSelect);
    if (v.qualitySource !== 'user') qRow.appendChild(el('span', ' ' + (v.qualitySource === 'auto' ? T.qualityAuto : T.qualityPending)));
    p.appendChild(el('p', T.qualityHint)).className = 'settings-hint';

    // charge mode
    p.appendChild(el('h3', T.chargeMode));
    for (const mode of SETTINGS.chargeModes) {
      const label = el('label');
      const input = el('input');
      input.type = 'radio';
      input.name = 'charge-mode';
      input.value = mode;
      input.checked = v.chargeMode === mode;
      input.addEventListener('change', () => input.checked && this.store.set('chargeMode', mode));
      label.append(input, T.chargeModes[mode]);
      p.appendChild(label);
    }

    // accessibility switches
    for (const flag of SETTINGS.flags) {
      const label = el('label');
      const input = el('input');
      input.type = 'checkbox';
      input.dataset.flag = flag;
      input.checked = v[flag];
      input.addEventListener('change', () => this.store.set(flag, input.checked));
      label.append(input, T.flags[flag]);
      p.appendChild(label);
    }
    for (const input of p.querySelectorAll('input')) {
      // Space / Enter on a focused option must not reach the game
      input.addEventListener('keydown', (e) => e.stopPropagation());
      input.addEventListener('keyup', (e) => e.stopPropagation());
    }

    const close = el('button', T.close);
    close.type = 'button';
    this.#click(close, () => this.close());
    p.appendChild(el('p')).appendChild(close);
  }

  #actionName(a) {
    const m = /^p(\d)\.(\w+)$/.exec(a);
    if (m) return `${TEXT.settings.raceNames[Number(m[1]) - 1]} ${TEXT.settings.actions[m[2]]}`;
    return TEXT.settings.actions[a] ?? a;
  }

  #start(capture) {
    this.capture = capture;
    this.render();
  }
}
