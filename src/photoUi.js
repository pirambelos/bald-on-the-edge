// The photo mode panel: the controls hint for the device in use, sliders
// for field of view, tilt, depth of field, time of day, rain and fog,
// filter / frame / picture size choices, Save and Leave, and a button to hide
// the panel for a clean view. DOM only: values go to PhotoMode (core/photo.js).

import { PHOTO } from './config.js';
import { TEXT } from './strings.js';

const RANGES = {
  fov: { min: PHOTO.fov[0], max: PHOTO.fov[1], step: 1 },
  roll: { min: -PHOTO.roll, max: PHOTO.roll, step: 0.01 },
  dof: { min: 0, max: 1, step: 0.01 },
  night: { min: 0, max: 1, step: 0.01 },
  rain: { min: 0, max: 1, step: 0.01 },
  fog: { min: 0, max: 1, step: 0.01 },
};

export class PhotoUi {
  /** @param {{ onSet(name, value), onSave(), onLeave(), sizeOf(k): {width,height} }} cb */
  constructor(cb, doc = document) {
    this.cb = cb;
    this.doc = doc;
    this.panel = doc.getElementById('photo-panel');
    this.showBtn = doc.getElementById('photo-show');
    this.showBtn.addEventListener('click', () => this.#hidden(false));
    for (const el of [this.panel, this.showBtn]) {
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      // typing / arrow keys on a focused control stay with the control
      el.addEventListener('keydown', (e) => {
        if (e.code !== 'Escape') e.stopPropagation();
      });
    }
    this.openBtn = doc.getElementById('photo-open');
    this.device = null;
    this.retranslate();
  }

  /** (Re)apply the texts in the current language (Game reopens an open panel). */
  retranslate() {
    this.showBtn.textContent = TEXT.photo.show;
    this.openBtn.title = TEXT.photo.openTitle;
    this.openBtn.setAttribute('aria-label', TEXT.photo.open);
    this.doc.getElementById('replay-photo').textContent = TEXT.photo.open;
    this.device = null;
  }

  #hidden(h) {
    this.panel.classList.toggle('hidden', h);
    this.showBtn.classList.toggle('hidden', !h);
  }

  /** Open the panel for a fresh shot. */
  open(shot, device) {
    const T = TEXT.photo;
    const doc = this.doc;
    const p = this.panel;
    p.textContent = '';
    const el = (tag, text, cls) => {
      const e = doc.createElement(tag);
      if (text !== undefined) e.textContent = text;
      if (cls) e.className = cls;
      return e;
    };
    p.appendChild(el('h3', T.title));
    this.hint = p.appendChild(el('p', '', 'photo-hint'));
    this.setDevice(device);
    for (const [name, r] of Object.entries(RANGES)) {
      const label = p.appendChild(el('label', T[name]));
      const input = el('input');
      input.type = 'range';
      Object.assign(input, { min: r.min, max: r.max, step: r.step });
      input.value = String(shot[name]);
      input.dataset.photo = name;
      input.addEventListener('input', () => this.cb.onSet(name, Number(input.value)));
      label.appendChild(input);
    }
    const choice = (name, options, labelOf) => {
      const label = p.appendChild(el('label', T[name]));
      const select = el('select');
      select.dataset.photo = name;
      for (const o of options) {
        const opt = el('option', labelOf(o));
        opt.value = String(o);
        select.appendChild(opt);
      }
      select.value = String(shot[name]);
      select.addEventListener('change', () => this.cb.onSet(name, name === 'size' ? Number(select.value) : select.value));
      label.appendChild(select);
    };
    choice('filter', PHOTO.filters, (f) => T.filters[f]);
    choice('frame', PHOTO.frames, (f) => T.frames[f]);
    choice('size', PHOTO.sizes, (k) => {
      const s = this.cb.sizeOf(k);
      return T.sizeOption(k, s.width, s.height);
    });
    const actions = p.appendChild(el('p', undefined, 'photo-actions'));
    const button = (text, fn) => {
      const b = el('button', text);
      b.type = 'button';
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        b.blur();
        fn();
      });
      actions.appendChild(b);
      return b;
    };
    button(T.save, () => this.cb.onSave());
    button(T.hide, () => this.#hidden(true));
    button(T.leave, () => this.cb.onLeave());
    this.msg = p.appendChild(el('p', '', 'photo-msg'));
    this.#hidden(false);
  }

  setDevice(device) {
    if (device === this.device || !this.hint) return;
    this.device = device;
    this.hint.textContent = TEXT.photo.hints[device] ?? TEXT.photo.hints.keyboard;
  }

  message(text) {
    if (this.msg) this.msg.textContent = text;
  }

  close() {
    this.panel.classList.add('hidden');
    this.showBtn.classList.add('hidden');
    this.panel.textContent = '';
    this.hint = this.msg = null;
    this.device = null;
  }
}
