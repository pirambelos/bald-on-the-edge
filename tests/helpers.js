// Shared test helpers.

/**
 * A jump to the next ledge as soon as one exists: with moving ledges the jump
 * may only be possible later in their cycle, so the session is stepped (still
 * standing) until the solver finds one. Returns the solution or null.
 */
export function solveSoon(s, opts = {}, { dt = 1 / 60, maxSeconds = 10 } = {}) {
  for (let t = 0; t <= maxSeconds; t += dt) {
    if (s.state !== 'ready' && s.state !== 'charging') return null;
    const sol = s.solveNextJump(opts);
    if (sol) return sol;
    s.update(dt);
  }
  return null;
}
