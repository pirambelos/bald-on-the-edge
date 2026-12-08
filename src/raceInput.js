// Input for the two-player race: one set of keys per player (RACE.keys) and
// one gamepad each (gamepad i = player i). Per player it yields an aim
// offset and press/release events, like Input does for the solo game. The
// handlers are DOM-free so they can be unit tested; attach() wires them.

import { AIM, RACE } from './config.js';
import { clamp } from './core/math.js';

function newPlayer() {
  return { aim: 0, keyHeld: false, padHeld: false, left: false, right: false, padAxis: 0, wasHeld: false, events: [] };
}

export class RaceInput {
  constructor({ keys = RACE.keys, maxAim = AIM.maxOffset, keyRate = AIM.keyRate, deadzone = RACE.padDeadzone } = {}) {
    this.keys = keys;
    this.padCharge = RACE.padChargeButton;
    this.maxAim = maxAim;
    this.keyRate = keyRate;
    this.deadzone = deadzone;
    this.players = keys.map(newPlayer);
    this.listeners = [];
  }

  /** The players' keys and the gamepad charge button (from the settings). */
  setKeys(keys, padCharge = this.padCharge) {
    this.keys = keys.map((k) => ({ ...k }));
    this.padCharge = padCharge;
  }

  held(p) {
    const s = this.players[p];
    return s.keyHeld || s.padHeld;
  }

  aim(p) {
    return this.players[p].aim;
  }

  /** Returns true if the key belongs to the race controls. */
  keyDown(code) {
    let used = false;
    this.keys.forEach((k, i) => {
      const s = this.players[i];
      if (code === k.left) s.left = used = true;
      else if (code === k.right) s.right = used = true;
      else if (code === k.charge) s.keyHeld = used = true;
    });
    return used;
  }

  keyUp(code) {
    let used = false;
    this.keys.forEach((k, i) => {
      const s = this.players[i];
      if (code === k.left) (s.left = false), (used = true);
      else if (code === k.right) (s.right = false), (used = true);
      else if (code === k.charge) (s.keyHeld = false), (used = true);
    });
    return used;
  }

  /** Gamepads (navigator.getGamepads()): stick X aims, the charge button holds. */
  readPads(pads) {
    this.players.forEach((s, i) => {
      const pad = pads?.[i];
      if (!pad || !pad.connected) {
        s.padHeld = false;
        s.padAxis = 0;
        return;
      }
      const x = pad.axes?.[0] ?? 0;
      s.padAxis = Math.abs(x) > this.deadzone ? x : 0;
      s.padHeld = Boolean(pad.buttons?.[this.padCharge]?.pressed);
    });
  }

  /** Steer the aims and turn hold changes into press / release events. */
  update(dt) {
    for (const s of this.players) {
      // positive aim = the climber's left: left key, or the stick pushed left
      const dir = (s.left ? 1 : 0) - (s.right ? 1 : 0) - s.padAxis;
      if (dir) s.aim = clamp(s.aim + dir * this.keyRate * dt, -this.maxAim, this.maxAim);
      const held = s.keyHeld || s.padHeld;
      if (held !== s.wasHeld) s.events.push({ type: held ? 'press' : 'release' });
      s.wasHeld = held;
    }
  }

  resetAim(p) {
    this.players[p].aim = 0;
  }

  drainEvents(p) {
    const s = this.players[p];
    const e = s.events;
    s.events = [];
    return e;
  }

  /** Forget held keys (window blur): a hold in progress is cancelled, not released. */
  clearHeld() {
    for (const s of this.players) {
      s.left = s.right = s.keyHeld = s.padHeld = false;
      if (s.wasHeld) s.events.push({ type: 'cancel' });
      s.wasHeld = false;
    }
  }

  attach(win = window) {
    const on = (type, fn) => {
      win.addEventListener(type, fn);
      this.listeners.push(() => win.removeEventListener(type, fn));
    };
    on('keydown', (e) => {
      if (this.keyDown(e.code)) e.preventDefault();
    });
    on('keyup', (e) => {
      if (this.keyUp(e.code)) e.preventDefault();
    });
    on('blur', () => this.clearHeld());
  }

  detach() {
    for (const off of this.listeners) off();
    this.listeners = [];
  }
}
