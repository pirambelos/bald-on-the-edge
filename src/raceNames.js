// The names shown for the two race players: the profiles they picked
// (controllers/profiles.js), else the generic "Player 1" / "Player 2".

import { TEXT } from './strings.js';

const chosen = [null, null];

/** The players' names (null: the generic name). */
export function setRaceNames(names) {
  chosen[0] = names[0] ?? null;
  chosen[1] = names[1] ?? null;
}

export const raceName = (i) => chosen[i] ?? TEXT.race.names[i];
