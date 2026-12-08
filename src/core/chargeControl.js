// The charge mode: how press / release of the jump input drive a session.
//   hold: press starts charging, release jumps; holding in the air grips a
//         rope anchor (the original controls).
//   tap:  a tap starts charging, the next tap jumps; in the air a tap grabs a
//         rope anchor and the next tap lets go (nothing has to be held).
// A press while still sliding is remembered and starts the charge once he
// settles (in hold mode only while still held). Both modes reach the same
// session calls, so the same timing gives the same jump. Used by the solo
// game, the tutorial and each race player.

export class ChargeControl {
  constructor(mode = 'hold') {
    this.mode = mode;
    this.pending = false; // pressed while sliding: charge once settled
    this.grip = false; // tap mode: the rope grip toggled by taps in the air
  }

  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.pending = false;
    this.grip = false;
  }

  /** The jump input went down. */
  press(s) {
    const st = s.state;
    if (this.mode === 'tap') {
      if (st === 'charging') {
        s.release();
        return;
      }
      if (st === 'air' || st === 'swinging') {
        this.grip = !this.grip;
        return;
      }
    }
    if (!s.beginCharge()) this.pending = st === 'sliding';
  }

  /** The jump input came up. */
  release(s) {
    if (this.mode === 'tap') return; // taps only
    this.pending = false;
    s.release();
  }

  /** Focus lost or the like: drop a charge, never jump. */
  cancel(s) {
    this.pending = false;
    this.grip = false;
    s.cancelCharge();
  }

  /** Every frame, with whether the jump input is held now. */
  update(s, held) {
    if (this.mode === 'tap' && s.state !== 'air' && s.state !== 'swinging') this.grip = false; // a new jump starts without a grip
    if (this.pending && s.state === 'ready' && (this.mode === 'tap' || held)) {
      this.pending = false;
      s.beginCharge();
    }
    s.setGrip(this.mode === 'tap' ? this.grip : held);
  }
}
