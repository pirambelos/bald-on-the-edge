// Checkpoints around the game: the offer on the game-over screen, the stored
// checkpoint for a reload, and the start-screen "continue" button.

import { CheckpointStore } from '../core/checkpoint.js';
import { isDailySeed } from '../core/daily.js';

export class CheckpointController {
  constructor(storage, hud, fixedSeed) {
    this.hud = hud;
    this.fixedSeed = fixedSeed;
    this.store = new CheckpointStore(storage);
    this.offered = null; // { seed, index } offered on the game-over screen
  }

  /** The stored checkpoint, if it belongs to a course this page can play (a fixed ?seed must match). */
  stored() {
    const cp = this.store.load();
    if (!cp || isDailySeed(cp.seed) || (this.fixedSeed && cp.seed !== this.fixedSeed)) return null;
    return cp;
  }

  /** What "restart from checkpoint" means right now: the offer after a fall, else the stored one. */
  target(state) {
    return state === 'over' ? this.offered : this.stored();
  }

  /** A run starts: forget the offer; a fresh normal run replaces the remembered checkpoint. */
  onRunStart({ daily, fromCheckpoint }) {
    this.offered = null;
    if (!daily && !fromCheckpoint) this.store.clear();
  }

  /** Game over of a normal run: offer (and remember across a reload) its last checkpoint. */
  onGameOver(s) {
    this.offered = s.checkpoint !== null ? { seed: s.seed, index: s.checkpoint } : null;
    if (this.offered) this.store.save(s.seed, s.checkpoint);
    else this.store.clear();
  }

  showContinue() {
    this.hud.setContinue(this.stored());
  }
}
