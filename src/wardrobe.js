// The wardrobe screen (from the start screen): every outfit item per slot,
// which are unlocked and how to unlock the others, dressing the climber (solo
// and race player 1) and race player 2, and the list of achievements with
// their progress. DOM only; the rules are in core/achievements.js. While it is
// open, the climber behind the menu wears the outfit being edited (preview).

import { ACHIEVEMENTS, OUTFIT } from './config.js';
import { COLORS } from './theme.js';
import { TEXT } from './strings.js';
import { achievementFor } from './core/achievements.js';
import { swatchColor } from './view/outfit.js';

export class Wardrobe {
  /**
   * @param {ProgressStore} progress
   * @param {AchievementTracker} tracker  for the achievement progress
   * @param {{ onChange: (player: number) => void, onClose: () => void }} cb
   */
  constructor(progress, tracker, { onChange, onClose }, doc = document) {
    this.progress = progress;
    this.tracker = tracker;
    this.onChange = onChange;
    this.onClose = onClose;
    this.doc = doc;
    this.isOpen = false;
    this.player = 0;
    const $ = (id) => doc.getElementById(id);
    this.el = {
      screen: $('screen-wardrobe'),
      start: $('screen-start'),
      open: $('wardrobe-open'),
      players: $('wardrobe-players'),
      slots: $('wardrobe-slots'),
      info: $('wardrobe-info'),
      list: $('wardrobe-achievements'),
      close: $('wardrobe-close'),
    };
    // nothing on this screen may start a run (the page starts one on any press)
    this.el.screen.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.screen.addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.code === 'Enter') e.stopPropagation();
    });
    this.#button(this.el.open, () => this.open());
    this.#button(this.el.close, () => this.close());
    this.tabs = TEXT.wardrobe.players.map((name, p) => {
      const b = doc.createElement('button');
      b.type = 'button';
      this.#button(b, () => {
        this.player = p;
        this.render();
        this.onChange(p);
      });
      this.el.players.appendChild(b);
      return b;
    });
    this.buttons = {};
    this.slotNames = {};
    for (const slot of OUTFIT.slots) {
      const row = doc.createElement('div');
      row.className = 'wardrobe-slot';
      const name = doc.createElement('span');
      name.className = 'wardrobe-slot-name';
      this.slotNames[slot] = name;
      row.appendChild(name);
      this.buttons[slot] = OUTFIT.items[slot].map((id) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.dataset.slot = slot;
        b.dataset.item = id;
        const sw = doc.createElement('span');
        sw.className = 'swatch';
        sw.style.background = swatchColor(slot, id, COLORS.climber);
        b.appendChild(sw);
        this.#button(b, () => this.#pick(slot, id));
        row.appendChild(b);
        return b;
      });
      this.el.slots.appendChild(row);
    }
    this.retranslate();
  }

  /** (Re)apply the texts in the current language. */
  retranslate() {
    const $ = (id) => this.doc.getElementById(id);
    $('wardrobe-title').textContent = TEXT.wardrobe.title;
    $('wardrobe-ach-title').textContent = TEXT.wardrobe.achievementsTitle;
    this.el.close.textContent = TEXT.wardrobe.close;
    this.el.open.title = TEXT.wardrobe.openTitle;
    this.tabs.forEach((b, p) => (b.textContent = TEXT.wardrobe.players[p]));
    for (const slot of OUTFIT.slots) this.slotNames[slot].textContent = TEXT.wardrobe.slots[slot];
    this.refreshButton();
    if (this.isOpen) {
      this.el.info.textContent = '';
      this.render();
    }
  }

  #button(btn, fn) {
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
    });
  }

  /** The start screen's button label: unlocked / total. */
  refreshButton() {
    this.el.open.textContent = TEXT.wardrobe.open(this.progress.unlockedCount, ACHIEVEMENTS.list.length);
  }

  /** How to unlock an item (or that it is free). */
  howTo(slot, id) {
    const a = achievementFor(slot, id);
    return a ? `${TEXT.achievements[a.id].name}: ${TEXT.achievements[a.id].how(a.goal)}` : TEXT.wardrobe.free;
  }

  #pick(slot, id) {
    const name = TEXT.items[slot][id];
    if (this.progress.wear(this.player, slot, id)) {
      this.el.info.textContent = TEXT.wardrobe.wearing(name);
      this.onChange(this.player);
    } else {
      this.el.info.textContent = `${name}: ${TEXT.wardrobe.locked(this.howTo(slot, id))}`;
    }
    this.render(false);
  }

  open() {
    if (this.isOpen) return;
    this.isOpen = true;
    this.player = 0;
    this.el.info.textContent = '';
    this.render();
    this.el.screen.classList.remove('hidden');
    this.el.start.classList.add('hidden'); // a screen of its own; the climber behind is the preview
    this.onChange(this.player);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.screen.classList.add('hidden');
    this.el.start.classList.remove('hidden');
    this.refreshButton();
    this.onClose();
  }

  render(list = true) {
    this.tabs.forEach((b, p) => b.setAttribute('aria-pressed', String(p === this.player)));
    const outfit = this.progress.outfit(this.player);
    for (const slot of OUTFIT.slots) {
      for (const b of this.buttons[slot]) {
        const id = b.dataset.item;
        const unlocked = this.progress.isUnlocked(slot, id);
        b.classList.toggle('locked', !unlocked);
        b.setAttribute('aria-pressed', String(outfit[slot] === id));
        const name = TEXT.items[slot][id];
        b.title = unlocked ? name : `${name} - ${TEXT.wardrobe.locked(this.howTo(slot, id))}`;
        b.setAttribute('aria-label', b.title);
      }
    }
    if (list) this.#renderList();
  }

  #renderList() {
    const ul = this.el.list;
    ul.textContent = '';
    for (const a of ACHIEVEMENTS.list) {
      const done = this.progress.unlocked.has(a.id);
      const li = this.doc.createElement('li');
      li.className = done ? 'done' : '';
      const t = TEXT.achievements[a.id];
      const name = this.doc.createElement('b');
      name.textContent = (done ? '✓ ' : '') + t.name;
      li.appendChild(name);
      li.appendChild(this.doc.createTextNode(t.how(a.goal)));
      const meta = this.doc.createElement('span');
      meta.className = 'meta';
      const reward = TEXT.wardrobe.reward(TEXT.items[a.reward[0]][a.reward[1]]);
      let state = done ? TEXT.wardrobe.done : '';
      if (!done && a.scope === 'total' && a.goal > 1) state = TEXT.wardrobe.progress(this.tracker.progressOf(a), a.goal);
      meta.textContent = state ? `${reward} · ${state}` : reward;
      li.appendChild(meta);
      ul.appendChild(li);
    }
  }
}
