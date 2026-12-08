// Captions for the important sounds, from session events: wind gusts,
// crumbling ledges, falling rocks, goat bleats, the rope grabbing (and the
// birds). captionFor maps one event to a caption id (or null); Captioner
// keeps the same caption from repeating within CAPTIONS.repeatGap of run time.

import { CAPTIONS } from '../config.js';

/**
 * The caption for a session event, or null.
 * @param {object} e  the event
 * @param {{ wind: {x, z} }} s  the session (the wind for the next jump, after a landing)
 */
export function captionFor(e, s) {
  switch (e.type) {
    case 'rockWarning':
      return 'rocks';
    case 'crumbleStart':
      return 'crumbling';
    case 'collapse':
      return 'collapse';
    case 'goatBump':
      return 'goat';
    case 'hook':
      return 'rope';
    case 'unhook':
      return 'ropeLetGo';
    case 'flockTakeoff':
      return 'birds';
    case 'capOff':
      return e.reason === 'gust' ? 'gust' : null;
    case 'land':
      return s && Math.hypot(s.wind.x, s.wind.z) >= CAPTIONS.gustWind ? 'gust' : null;
    default:
      return null;
  }
}

export class Captioner {
  constructor(gap = CAPTIONS.repeatGap) {
    this.gap = gap;
    this.last = new Map(); // caption id -> time shown
  }

  reset() {
    this.last.clear();
  }

  /** The caption to show for this event at run time `time`, or null (none, or shown just now). */
  next(e, s, time) {
    const id = captionFor(e, s);
    if (!id) return null;
    const t = this.last.get(id);
    if (t !== undefined && time - t < this.gap && time >= t) return null;
    this.last.set(id, time);
    return id;
  }
}
