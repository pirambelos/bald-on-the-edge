// The climber choice on the start screen (you / race player 1, and race
// player 2): a pair of buttons per row with a line about the chosen climber,
// and the HUD badge naming your climber. DOM only; the choice is saved in the
// settings (core/settings.js setClimber).

import { CLIMBER_IDS } from './core/climber.js';
import { TEXT } from './strings.js';

export class ClimberUi {
  /** @param {SettingsStore} settings */
  constructor(settings, doc = document) {
    this.settings = settings;
    this.doc = doc;
    this.root = doc.getElementById('climber-pick');
    this.badge = doc.getElementById('climber-badge');
    this.root.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.root.addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.code === 'Enter') e.stopPropagation(); // (the button's own click)
    });
    settings.onChange(() => this.render());
    this.render();
  }

  render() {
    const T = TEXT.climbers;
    const doc = this.doc;
    const chosen = this.settings.values.climbers;
    this.root.textContent = '';
    const title = doc.createElement('span');
    title.className = 'climber-title';
    title.textContent = T.title;
    this.root.appendChild(title);
    T.rows.forEach((label, player) => {
      const row = doc.createElement('div');
      row.className = 'climber-row';
      const name = doc.createElement('span');
      name.className = 'climber-row-name';
      name.textContent = label;
      row.appendChild(name);
      for (const id of CLIMBER_IDS) {
        const b = doc.createElement('button');
        b.type = 'button';
        b.dataset.climber = id;
        b.dataset.player = String(player);
        b.textContent = T.names[id];
        b.setAttribute('aria-pressed', String(chosen[player] === id));
        b.title = T.about[id];
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          this.settings.setClimber(player, id);
        });
        row.appendChild(b);
      }
      if (player === 0) {
        const about = doc.createElement('span');
        about.className = 'climber-about';
        about.textContent = T.about[chosen[0]];
        row.appendChild(about);
      }
      this.root.appendChild(row);
    });
    this.badge.textContent = T.names[chosen[0]];
    this.badge.title = T.hudTitle;
  }

  /** The HUD badge: the climber of the run being played. */
  setBadge(id) {
    this.badge.textContent = TEXT.climbers.names[id];
  }
}
