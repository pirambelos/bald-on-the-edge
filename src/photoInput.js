// Photo mode controls (fixed, separate from the game's):
//   keyboard: W A S D fly, Q / E down / up, arrow keys look, Enter saves, Esc leaves
//   mouse:    drag to look, wheel to fly forward / back
//   touch:    one finger drags to look; two fingers pinch to fly forward / back and drag to move sideways / up
//   gamepad:  left stick flies, right stick looks, LB / RB down / up, A saves, B leaves
// sample(dt) turns what is held and what moved since the last call into a
// movement for PhotoMode.move. Handlers are DOM-free; attach() wires them.

import { PHOTO } from './config.js';
import { PHOTO_VIEW as V } from './viewConfig.js';

const MOVE = { KeyW: ['forward', 1], KeyS: ['forward', -1], KeyD: ['right', 1], KeyA: ['right', -1], KeyE: ['up', 1], KeyQ: ['up', -1] };
const LOOK = { ArrowLeft: ['yaw', 1], ArrowRight: ['yaw', -1], ArrowUp: ['pitch', 1], ArrowDown: ['pitch', -1] };
const PAD = { save: 0, leave: 1, down: 4, up: 5 };

export class PhotoInput {
  constructor() {
    this.keys = new Set();
    this.pointers = new Map(); // id -> { x, y, type }
    this.acc = { yaw: 0, pitch: 0, dolly: 0, panX: 0, panY: 0 };
    this.pad = { lx: 0, ly: 0, rx: 0, ry: 0, up: 0, down: 0 };
    this.padWas = { save: false, leave: false };
    this.events = []; // 'save' | 'leave'
    this.listeners = [];
    this.device = 'keyboard'; // used last: picks the controls hint
  }

  keyDown(code) {
    this.device = 'keyboard';
    if (code === 'Escape') this.events.push('leave');
    else if (code === 'Enter' || code === 'NumpadEnter') this.events.push('save');
    else if (MOVE[code] || LOOK[code]) this.keys.add(code);
    else return false;
    return true;
  }

  keyUp(code) {
    return this.keys.delete(code);
  }

  pointerDown(id, type, x, y) {
    this.device = type === 'mouse' ? 'mouse' : 'touch';
    this.pointers.set(id, { x, y, type });
  }

  pointerMove(id, x, y) {
    const p = this.pointers.get(id);
    if (!p) return;
    if (this.pointers.size === 1) {
      this.acc.yaw -= (x - p.x) * V.dragLook;
      this.acc.pitch -= (y - p.y) * V.dragLook;
      p.x = x;
      p.y = y;
      return;
    }
    // two fingers: pinch flies, the midpoint moves sideways / up
    const [a, b] = [...this.pointers.values()];
    const before = Math.hypot(a.x - b.x, a.y - b.y);
    const mid0 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    p.x = x;
    p.y = y;
    const after = Math.hypot(a.x - b.x, a.y - b.y);
    const mid1 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    this.acc.dolly += (after - before) * V.pinchStep;
    this.acc.panX -= (mid1.x - mid0.x) * V.panStep;
    this.acc.panY += (mid1.y - mid0.y) * V.panStep;
  }

  pointerUp(id) {
    this.pointers.delete(id);
  }

  wheel(deltaY) {
    this.device = 'mouse';
    this.acc.dolly -= Math.sign(deltaY) * V.wheelStep;
  }

  readPads(pads) {
    const pad = pads ? [...pads].find((p) => p && p.connected) : null;
    const P = this.pad;
    if (!pad) {
      P.lx = P.ly = P.rx = P.ry = P.up = P.down = 0;
      return;
    }
    const axis = (i) => {
      const v = pad.axes?.[i] ?? 0;
      return Math.abs(v) > V.padDeadzone ? v : 0;
    };
    const down = (i) => Boolean(pad.buttons?.[i]?.pressed);
    P.lx = axis(0);
    P.ly = axis(1);
    P.rx = axis(2);
    P.ry = axis(3);
    P.up = down(PAD.up) ? 1 : 0;
    P.down = down(PAD.down) ? 1 : 0;
    if (P.lx || P.ly || P.rx || P.ry || P.up || P.down || down(PAD.save) || down(PAD.leave)) this.device = 'gamepad';
    for (const name of ['save', 'leave']) {
      const now = down(PAD[name]);
      if (now && !this.padWas[name]) this.events.push(name);
      this.padWas[name] = now;
    }
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  /** What to do this frame: held movement (-1..1) plus the drags since the last call. */
  sample(dt) {
    const m = { forward: 0, right: 0, up: 0, ...this.acc };
    for (const code of this.keys) {
      const mv = MOVE[code];
      if (mv) m[mv[0]] += mv[1];
      const lk = LOOK[code];
      if (lk) m[lk[0]] += lk[1] * PHOTO.lookSpeed * dt;
    }
    const P = this.pad;
    m.forward -= P.ly;
    m.right += P.lx;
    m.up += P.up - P.down;
    m.yaw -= P.rx * V.padLookSpeed * dt;
    m.pitch -= P.ry * V.padLookSpeed * dt;
    for (const k of ['forward', 'right', 'up']) m[k] = Math.max(-1, Math.min(1, m[k]));
    this.acc = { yaw: 0, pitch: 0, dolly: 0, panX: 0, panY: 0 };
    return m;
  }

  /** Listen while photo mode is on (keys first, so the game never sees them). */
  attach(surface, win = window) {
    const on = (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts);
      this.listeners.push(() => target.removeEventListener(type, fn, opts));
    };
    on(
      win,
      'keydown',
      (e) => {
        if (this.keyDown(e.code)) e.preventDefault();
        e.stopImmediatePropagation();
      },
      true,
    );
    on(
      win,
      'keyup',
      (e) => {
        this.keyUp(e.code);
        e.stopImmediatePropagation();
      },
      true,
    );
    on(
      surface,
      'pointerdown',
      (e) => {
        if (e.target?.closest?.('[data-photo-ui]')) return; // the photo panel's own controls
        this.pointerDown(e.pointerId, e.pointerType, e.clientX, e.clientY);
        e.stopImmediatePropagation();
      },
      true,
    );
    on(win, 'pointermove', (e) => this.pointerMove(e.pointerId, e.clientX, e.clientY));
    on(win, 'pointerup', (e) => this.pointerUp(e.pointerId));
    on(win, 'pointercancel', (e) => this.pointerUp(e.pointerId));
    on(surface, 'wheel', (e) => {
      this.wheel(e.deltaY);
      e.preventDefault();
    }, { passive: false });
    on(win, 'blur', () => {
      this.keys.clear();
      this.pointers.clear();
    });
  }

  detach() {
    for (const off of this.listeners) off();
    this.listeners = [];
    this.keys.clear();
    this.pointers.clear();
    this.events = [];
  }
}
