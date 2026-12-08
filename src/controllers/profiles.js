// Player profiles around the game (the rules and storage are core/profiles.js):
// switching reloads every store from the new profile's data and has Game
// redraw the start screen, so its settings, language and outfit apply at once
// without a page reload; the profile name on the start screen, the HUD and as
// the challenge-code sender; and the race players' profiles (each player picks
// one, or plays as a guest). Also the debug API: window.__bote.profiles.

import { ProgressStore } from '../core/achievements.js';
import { SettingsStore } from '../core/settings.js';
import { setRaceNames } from '../raceNames.js';
import { ProfilesUi } from '../profilesUi.js';

export class ProfilesController {
  /**
   * @param {object} o
   * @param {ProfilesStore} o.store
   * @param {ProgressStore} o.progress  the active profile's (reloaded in place)
   * @param {SettingsStore} o.settings  the active profile's (reloaded in place)
   * @param {() => {reload(): void}[]} o.stores  every store to read again after a switch (the settings last: their listeners redraw)
   * @param {() => boolean} o.canSwitch  only on the start screen
   * @param {(switched: boolean) => void} o.onChanged  a name changed, or (switched) another profile is active
   */
  constructor({ store, progress, settings, stores, canSwitch, onChanged }, doc = globalThis.document) {
    this.store = store;
    this.progress = progress;
    this.settings = settings;
    this.stores = stores;
    this.canSwitch = canSwitch;
    this.onChanged = onChanged;
    this.racePicks = [store.activeId, null]; // a profile id, or null: a guest
    this.ui = doc ? new ProfilesUi(this, doc) : null;
    this.#refresh();
  }

  // --- the debug API (window.__bote.profiles) and the screen's actions ------------------

  /** Every profile: [{ id, name, active }]. */
  list() {
    return this.store.list.map((p) => ({ id: p.id, name: p.name, active: p.id === this.store.activeId }));
  }

  active() {
    const p = this.store.active;
    return { id: p.id, name: p.name };
  }

  /** A new empty profile (not switched to); null if the name is not 1..16 characters or there are already 4. */
  create(name) {
    const p = this.store.create(name);
    if (p) this.#refresh();
    return p;
  }

  rename(id, name) {
    if (!this.store.rename(id, name)) return false;
    this.#refresh();
    this.onChanged(false);
    return true;
  }

  /** Play as `id`: its settings, language, outfit and records at once. Only on the start screen. */
  switch(id) {
    if (!this.store.get(id) || !this.canSwitch()) return false;
    if (id === this.store.activeId) return true;
    const old = this.store.activeId;
    this.store.switchTo(id);
    if (this.racePicks[0] === old) this.#pick(0, id);
    this.#reload();
    return true;
  }

  /**
   * Delete a profile and all of its data (the screen asks first). Not the last
   * one; deleting the active profile switches to another (start screen only).
   * Returns { ok, switched }.
   */
  delete(id) {
    if (!this.store.get(id) || !this.store.canDelete) return { ok: false, switched: false };
    if (id === this.store.activeId && !this.canSwitch()) return { ok: false, switched: false };
    const r = this.store.remove(id);
    if (this.racePicks[1] === id) this.racePicks[1] = null;
    if (this.racePicks[0] === id) this.#pick(0, this.store.activeId);
    if (r.switched) this.#reload();
    else this.#refresh();
    return r;
  }

  /** Everything stored for one profile (the active one by default): { id, name, data }. */
  export(id = this.store.activeId) {
    return this.store.exportProfile(id);
  }

  // --- the race ------------------------------------------------------------------------

  /** Race player i (0, 1) plays as profile `id`, or as a guest (null). */
  setRacePick(i, id) {
    if (!(i in this.racePicks) || (id !== null && !this.store.get(id))) return false;
    this.#pick(i, id);
    this.#refresh();
    this.onChanged(false);
    return true;
  }

  /** One profile plays one race player: picking the other player's profile makes them a guest. */
  #pick(i, id) {
    this.racePicks[i] = id;
    if (id !== null && this.racePicks[1 - i] === id) this.racePicks[1 - i] = null;
  }

  /**
   * Race player i's outfit and climber: their profile's own (outfit 0, climber
   * 0); a guest takes the active profile's slot i (the wardrobe's "Player 2").
   */
  racePlayer(i) {
    const id = this.racePicks[i];
    if (!id) return { outfit: this.progress.outfit(i), climber: this.settings.values.climbers[i] };
    if (id === this.store.activeId) return { outfit: this.progress.outfit(0), climber: this.settings.values.climbers[0] };
    const view = this.store.view(id);
    return { outfit: new ProgressStore(view).outfit(0), climber: new SettingsStore(view).values.climbers[0] };
  }

  raceOutfits() {
    return [0, 1].map((i) => this.racePlayer(i).outfit);
  }

  raceClimbers() {
    return [0, 1].map((i) => this.racePlayer(i).climber);
  }

  // --- internals -----------------------------------------------------------------------

  /** Another profile is active: every store reads its data, then Game redraws. */
  #reload() {
    for (const s of this.stores()) s.reload();
    this.#refresh();
    this.onChanged(true);
  }

  #refresh() {
    setRaceNames(this.racePicks.map((id) => this.store.get(id)?.name ?? null));
    this.ui?.render();
  }

  retranslate() {
    this.ui?.retranslate();
  }
}
