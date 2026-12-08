// Graphics quality, the deciding part. On the first launch the level is picked
// automatically: Low straight away when the browser reports a software
// renderer or no hardware acceleration; otherwise the first seconds of play
// are measured (FrameRateProbe) and below QUALITY.minFps it is Low, else High.
// A level the player picked in Settings is never overridden, and both kinds
// of choice are kept (core/settings.js: quality, qualitySource).

import { QUALITY } from '../config.js';

export const QUALITY_LEVELS = QUALITY.levels;
export const isQuality = (q) => QUALITY_LEVELS.includes(q);

/** Does the renderer name (or a failed hardware-acceleration check) mean software rendering? */
export function isSoftwareRenderer(name, noHardware = false) {
  return Boolean(noHardware) || QUALITY.software.test(String(name ?? ''));
}

/** Measures the frame rate over QUALITY.window seconds of play, after QUALITY.warmup. */
export class FrameRateProbe {
  constructor({ warmup = QUALITY.warmup, window = QUALITY.window } = {}) {
    this.warmup = warmup;
    this.window = window;
    this.elapsed = 0;
    this.measured = 0;
    this.frames = 0;
  }

  /** One frame of play that took dt seconds. */
  feed(dt) {
    if (this.done) return;
    this.elapsed += dt;
    if (this.elapsed <= this.warmup) return;
    this.measured += dt;
    this.frames++;
  }

  get done() {
    return this.measured >= this.window;
  }

  /** Frames per second over the window (null until done). */
  get fps() {
    return this.done ? this.frames / this.measured : null;
  }
}

/**
 * The automatic decision.
 * @param {{ quality: string|null, source: 'user'|'auto'|null }} current  what is saved
 * @param {{ software?: boolean, fps?: number|null }} seen  the renderer check, the measured frame rate (null: not yet)
 * @returns {{ quality, source: 'auto' }|null}  a new automatic choice, or null (keep what there is / still measuring)
 */
export function decideQuality(current, { software = false, fps = null } = {}) {
  if (current.source === 'user') return null; // the player's pick is never overridden
  if (current.source === 'auto' && isQuality(current.quality)) return null; // decided on an earlier launch
  if (software) return { quality: 'low', source: 'auto' };
  if (fps === null || fps === undefined) return null;
  return { quality: fps < QUALITY.minFps ? 'low' : QUALITY.fastLevel, source: 'auto' };
}

/** The level to draw now. */
export function effectiveQuality(current) {
  return isQuality(current.quality) ? current.quality : QUALITY.meanwhile;
}
