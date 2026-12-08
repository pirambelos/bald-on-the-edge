// Captions on screen for the important sounds (ids from core/captions.js):
// a short stack in the lower middle, each line fading after a few seconds.

import { TEXT } from './strings.js';
import { A11Y_VIEW } from './viewConfig.js';

export class CaptionsUi {
  constructor(doc = document) {
    this.doc = doc;
    this.root = doc.getElementById('captions');
    this.lines = []; // { el, left }
    this.enabled = false;
  }

  /** @param {string} id  caption id; prefix: e.g. "Player 1: " in the race */
  show(id, prefix = '') {
    if (!this.enabled || !TEXT.captions[id]) return;
    const el = this.doc.createElement('span');
    el.textContent = prefix + TEXT.captions[id];
    this.root.appendChild(el);
    this.lines.push({ el, left: A11Y_VIEW.captionSeconds });
    while (this.lines.length > A11Y_VIEW.captionLines) this.lines.shift().el.remove();
  }

  tick(dt) {
    for (const line of this.lines) line.left -= dt;
    while (this.lines.length && this.lines[0].left <= 0) this.lines.shift().el.remove();
  }

  clear() {
    for (const line of this.lines) line.el.remove();
    this.lines = [];
  }
}
