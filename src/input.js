// Unified input: mouse, keyboard and touch are reduced to
//   - "press" / "release" events (start and release a charge, or confirm a menu)
//   - an aim offset in radians relative to the direction of the next ledge
//
// Mouse: hold a button to charge, release to jump; the horizontal cursor
//        position aims (screen centre = straight at the next ledge).
// Keys:  Space (hold/release), arrows or A/D to steer the aim, Enter confirms,
//        R restarts, G shows/hides the ghost (on the start and game-over screens),
//        M mutes/unmutes the sound, C restarts from the last checkpoint (game over),
//        Escape closes the fall replay.
// Touch: hold to charge; drag sideways while holding to aim; lift to jump.
// Gamepad: hold A / cross to charge, left stick steers the aim, B / circle
//        goes back, Start confirms.
//
// `device` is the kind of input used last ('keyboard', 'mouse', 'touch' or
// 'gamepad'), so hints can name the right controls.
//
// Each device holds the charge on its own: holding Space and the mouse
// button together, then letting go of one, keeps charging until both are
// released. The handler methods are DOM-free so they can be unit tested;
// attach() wires them to real DOM events.

import { AIM, SETTINGS } from './config.js';
import { clamp } from './core/math.js';

// one-shot key actions -> event type
const KEY_EVENTS = { confirm: 'confirm', restart: 'restart', ghost: 'toggleGhost', mute: 'toggleMute', checkpoint: 'checkpoint', back: 'back', photo: 'photo' };

export class Input {
  constructor({ maxAim = AIM.maxOffset, keyRate = AIM.keyRate, touchGain = AIM.touchGain } = {}) {
    this.maxAim = maxAim;
    this.keyRate = keyRate;
    this.touchGain = touchGain;
    this.aim = 0;
    this.holds = new Set(); // devices currently holding the charge: 'key', 'mouse', 'touch', 'pen'
    this.left = false;
    this.right = false;
    this.events = [];
    this.activePointer = null;
    this.touchStart = null;
    this.device = 'keyboard';
    this.padAxis = 0;
    this.padButtons = { back: false, confirm: false, photo: false };
    this.setKeymap(SETTINGS.keys);
    this.setPadMap(SETTINGS.pad);
  }

  /** The keys of each action ({ charge: ['Space'], left: [...], ... }: the settings). */
  setKeymap(keys) {
    this.keys = {};
    for (const [action, codes] of Object.entries(keys)) this.keys[action] = new Set(codes);
    this.left = this.right = false;
  }

  /** The gamepad buttons ({ charge, back, confirm }). */
  setPadMap(pad) {
    this.pad = { ...pad };
  }

  /** True while any device holds the charge. */
  get held() {
    return this.holds.size > 0;
  }

  // --- DOM-free handlers -----------------------------------------------------

  press(source) {
    if (this.holds.has(source)) return;
    const wasHeld = this.held;
    this.holds.add(source);
    if (!wasHeld) this.events.push({ type: 'press', source });
  }

  release(source) {
    if (!this.holds.delete(source)) return;
    if (!this.held) this.events.push({ type: 'release', source });
  }

  keyDown(code, repeat = false) {
    const used = this.#key(code, repeat);
    if (used) this.device = 'keyboard';
    return used;
  }

  #key(code, repeat) {
    const k = this.keys;
    let used = false;
    // (a key bound to two actions does both: the settings screen warns about it)
    if (k.left?.has(code)) used = this.left = true;
    if (k.right?.has(code)) used = this.right = true;
    if (k.charge?.has(code)) {
      used = true;
      if (!repeat) this.press('key');
    }
    for (const [action, type] of Object.entries(KEY_EVENTS)) {
      if (!k[action]?.has(code)) continue;
      used = true;
      if (!repeat) this.events.push({ type, source: 'key' });
    }
    return used;
  }

  keyUp(code) {
    const k = this.keys;
    let used = false;
    if (k.left?.has(code)) {
      this.left = false;
      used = true;
    }
    if (k.right?.has(code)) {
      this.right = false;
      used = true;
    }
    if (k.charge?.has(code)) {
      this.release('key');
      used = true;
    }
    return used;
  }

  /** x is in [0,1] across the viewport. */
  pointerDown(id, type, x) {
    this.device = type === 'mouse' ? 'mouse' : 'touch';
    if (this.activePointer !== null) return;
    this.activePointer = id;
    if (type === 'mouse') this.aimFromScreen(x);
    else this.touchStart = { x, aim: this.aim };
    this.press(type);
  }

  pointerMove(id, type, x) {
    if (type === 'mouse') {
      this.device = 'mouse';
      this.aimFromScreen(x);
    } else if (id === this.activePointer && this.touchStart) {
      this.setAim(this.touchStart.aim - (x - this.touchStart.x) * 2 * this.maxAim * this.touchGain);
    }
  }

  pointerUp(id, type) {
    if (id !== this.activePointer) return;
    this.activePointer = null;
    this.touchStart = null;
    this.release(type);
  }

  aimFromScreen(x) {
    // positive yaw turns towards the climber's left, i.e. screen left
    this.setAim((0.5 - x) * 2 * this.maxAim);
  }

  setAim(a) {
    this.aim = clamp(a, -this.maxAim, this.maxAim);
  }

  resetAim() {
    this.aim = 0;
    this.touchStart = null;
  }

  /**
   * Lose all held state (window blur, tab hidden). This is a cancel, not a
   * release: a charge in progress is dropped instead of turning into a jump.
   */
  clearHeld() {
    this.left = this.right = false;
    this.activePointer = null;
    this.touchStart = null;
    const wasHeld = this.held;
    this.holds.clear();
    if (wasHeld) this.events.push({ type: 'cancel', source: 'blur' });
  }

  /** Gamepads (navigator.getGamepads()): the first connected one plays. */
  readPads(pads) {
    const pad = pads ? [...pads].find((p) => p && p.connected) : null;
    if (!pad) {
      this.padAxis = 0;
      this.release('pad');
      return;
    }
    const x = pad.axes?.[0] ?? 0;
    this.padAxis = Math.abs(x) > AIM.padDeadzone ? x : 0;
    const down = (i) => Boolean(pad.buttons?.[i]?.pressed);
    const charge = down(this.pad.charge);
    if (charge || this.padAxis) this.device = 'gamepad';
    if (charge) this.press('pad');
    else this.release('pad');
    for (const [name, type] of [
      ['back', 'back'],
      ['confirm', 'confirm'],
      ['photo', 'photo'],
    ]) {
      const now = down(this.pad[name]);
      if (now && !this.padButtons[name]) {
        this.device = 'gamepad';
        this.events.push({ type, source: 'pad' });
      }
      this.padButtons[name] = now;
    }
  }

  update(dt) {
    // Right steers the aim to the climber's right, which is negative yaw (the stick pushed left aims left).
    const dir = (this.left ? 1 : 0) - (this.right ? 1 : 0) - this.padAxis;
    if (dir) this.setAim(this.aim + dir * this.keyRate * dt);
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  // --- DOM wiring -------------------------------------------------------------

  /** Listen on `surface` for pointer presses and on `win` for keys, moves and releases. */
  attach(surface, win = window) {
    const relX = (e) => e.clientX / Math.max(1, win.innerWidth);
    const type = (e) => e.pointerType || 'mouse';

    win.addEventListener('keydown', (e) => {
      if (this.keyDown(e.code, e.repeat)) e.preventDefault();
    });
    win.addEventListener('keyup', (e) => {
      if (this.keyUp(e.code)) e.preventDefault();
    });
    surface.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      try {
        surface.setPointerCapture?.(e.pointerId);
      } catch {
        /* the pointer is already gone: play the press anyway */
      }
      this.pointerDown(e.pointerId, type(e), relX(e));
      e.preventDefault();
    });
    win.addEventListener('pointermove', (e) => this.pointerMove(e.pointerId, type(e), relX(e)));
    win.addEventListener('pointerup', (e) => this.pointerUp(e.pointerId, type(e)));
    win.addEventListener('pointercancel', (e) => this.pointerUp(e.pointerId, type(e)));
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    win.addEventListener('blur', () => this.clearHeld());
  }
}
