// Player profiles on screen: the start screen's bar (the active profile's
// name, a switcher, the race players' profiles, "Profiles"), the profiles
// screen (switch, rename, delete behind a confirmation, create) and the HUD
// badge with the active profile's name. Names are always set as plain text
// (textContent / value), never as markup. DOM only; the actions go through
// controllers/profiles.js.

import { PROFILES } from './config.js';
import { TEXT } from './strings.js';

export class ProfilesUi {
  /** @param {ProfilesController} ctl */
  constructor(ctl, doc = document) {
    this.ctl = ctl;
    this.doc = doc;
    this.isOpen = false;
    this.renaming = null; // the id whose name is being edited
    this.confirming = null; // the id waiting for "Delete it" / "Keep it"
    const $ = (id) => doc.getElementById(id);
    this.el = {
      screen: $('screen-profiles'),
      bar: $('profile-bar'),
      label: $('profile-label'),
      name: $('profile-name'),
      switcher: $('profile-switch'),
      open: $('profiles-open'),
      raceTitle: $('profile-race-title'),
      race: [$('profile-race-0'), $('profile-race-1')],
      badge: $('profile-badge'),
      title: $('profiles-title'),
      list: $('profiles-list'),
      confirm: $('profiles-confirm'),
      confirmText: $('profiles-confirm-text'),
      yes: $('profiles-confirm-yes'),
      no: $('profiles-confirm-no'),
      newName: $('profiles-new-name'),
      create: $('profiles-create'),
      msg: $('profiles-msg'),
      close: $('profiles-close'),
    };
    const e = this.el;
    // nothing here may start a run (the page starts one on any press); Escape goes back through Game
    for (const box of [e.bar, e.screen]) {
      box.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      box.addEventListener('keydown', (ev) => {
        if (ev.code !== 'Escape') ev.stopPropagation();
      });
      box.addEventListener('keyup', (ev) => ev.stopPropagation());
    }
    e.newName.maxLength = PROFILES.maxName;
    e.switcher.addEventListener('change', () => {
      if (!this.ctl.switch(e.switcher.value)) this.render();
      e.switcher.blur();
    });
    e.race.forEach((sel, i) =>
      sel.addEventListener('change', () => {
        this.ctl.setRacePick(i, sel.value || null);
        sel.blur();
      }),
    );
    this.#button(e.open, () => this.open());
    this.#button(e.close, () => this.close());
    this.#button(e.create, () => this.#create());
    this.#button(e.yes, () => this.#delete());
    this.#button(e.no, () => this.#askDelete(null));
    e.newName.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') this.#create();
    });
    this.retranslate();
  }

  #button(btn, fn) {
    btn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      fn();
    });
  }

  retranslate() {
    const T = TEXT.profiles;
    const e = this.el;
    e.label.textContent = `${T.label}:`;
    e.switcher.title = T.switchTitle;
    e.open.textContent = T.manage;
    e.open.title = T.manageTitle;
    e.raceTitle.textContent = T.raceTitle;
    TEXT.race.names.forEach((n, i) => (this.doc.getElementById(`profile-race-label-${i}`).textContent = n));
    e.badge.title = T.hudTitle;
    e.title.textContent = T.title;
    e.newName.placeholder = T.newName;
    e.create.textContent = T.create;
    e.yes.textContent = T.confirmYes;
    e.no.textContent = T.confirmNo;
    e.close.textContent = T.close;
    e.msg.textContent = '';
    this.render();
  }

  #option(sel, value, text, selected) {
    const o = this.doc.createElement('option');
    o.value = value;
    o.textContent = text;
    o.selected = selected;
    sel.appendChild(o);
  }

  /** Everything that shows the profiles, from the controller's state. */
  render() {
    const e = this.el;
    const list = this.ctl.list();
    const active = this.ctl.active();
    e.name.textContent = active.name;
    e.badge.textContent = active.name;
    e.switcher.textContent = '';
    for (const p of list) this.#option(e.switcher, p.id, p.name, p.active);
    e.switcher.classList.toggle('hidden', list.length < 2);
    e.race.forEach((sel, i) => {
      sel.textContent = '';
      this.#option(sel, '', TEXT.profiles.guest, this.ctl.racePicks[i] === null);
      for (const p of list) this.#option(sel, p.id, p.name, this.ctl.racePicks[i] === p.id);
    });
    e.create.disabled = list.length >= PROFILES.max;
    if (this.isOpen) this.#renderList(list);
  }

  #renderList(list) {
    const T = TEXT.profiles;
    const doc = this.doc;
    const e = this.el;
    e.list.textContent = '';
    for (const p of list) {
      const li = doc.createElement('li');
      li.dataset.profile = p.id;
      if (this.renaming === p.id) {
        const input = doc.createElement('input');
        input.type = 'text';
        input.maxLength = PROFILES.maxName;
        input.value = p.name;
        input.className = 'profiles-rename';
        const save = () => this.#rename(p.id, input.value);
        input.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') save();
        });
        li.append(input, this.#make(T.save, save), this.#make(T.cancel, () => this.#startRename(null)));
        e.list.appendChild(li);
        queueMicrotask(() => input.focus());
        continue;
      }
      const name = doc.createElement('span');
      name.className = 'profiles-name';
      name.textContent = p.name;
      li.appendChild(name);
      if (p.active) {
        const tag = doc.createElement('span');
        tag.className = 'profiles-active';
        tag.textContent = T.active;
        li.appendChild(tag);
      } else li.appendChild(this.#make(T.use, () => this.#switch(p.id)));
      li.appendChild(this.#make(T.rename, () => this.#startRename(p.id)));
      const del = this.#make(T.del, () => this.#askDelete(p.id));
      del.classList.add('danger');
      del.disabled = list.length < 2;
      if (del.disabled) del.title = T.lastOne;
      li.appendChild(del);
      e.list.appendChild(li);
    }
    const c = this.confirming && list.find((p) => p.id === this.confirming);
    e.confirm.classList.toggle('hidden', !c);
    if (c) e.confirmText.textContent = T.confirm(c.name);
  }

  #make(text, fn) {
    const b = this.doc.createElement('button');
    b.type = 'button';
    b.textContent = text;
    this.#button(b, fn);
    return b;
  }

  #say(text) {
    this.el.msg.textContent = text;
  }

  open() {
    if (this.isOpen) return;
    this.isOpen = true;
    this.renaming = this.confirming = null;
    this.#say('');
    this.el.newName.value = '';
    this.el.screen.classList.remove('hidden');
    this.doc.body.classList.add('profiles-open'); // hides the start screen (CSS), whatever redraws it meanwhile
    this.render();
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.screen.classList.add('hidden');
    this.doc.body.classList.remove('profiles-open');
  }

  /** Escape: cancel the confirmation or the rename first, then leave the screen. */
  back() {
    if (this.confirming) this.#askDelete(null);
    else if (this.renaming) this.#startRename(null);
    else this.close();
  }

  #switch(id) {
    this.ctl.switch(id);
    this.#say('');
  }

  #startRename(id) {
    this.renaming = id;
    this.confirming = null;
    this.render();
  }

  #rename(id, name) {
    if (!this.ctl.rename(id, name)) return this.#say(TEXT.profiles.badName(PROFILES.maxName));
    this.renaming = null;
    this.#say(TEXT.profiles.renamed(this.ctl.list().find((p) => p.id === id).name));
    this.render();
  }

  #create() {
    if (this.ctl.list().length >= PROFILES.max) return this.#say(TEXT.profiles.full(PROFILES.max));
    const p = this.ctl.create(this.el.newName.value);
    if (!p) return this.#say(TEXT.profiles.badName(PROFILES.maxName));
    this.el.newName.value = '';
    this.#say(TEXT.profiles.created(p.name));
  }

  #askDelete(id) {
    if (id && this.ctl.list().length < 2) return this.#say(TEXT.profiles.lastOne);
    this.confirming = id;
    this.renaming = null;
    this.render();
    if (id) this.el.no.focus(); // the safe answer is focused
  }

  #delete() {
    const id = this.confirming;
    const p = this.ctl.list().find((q) => q.id === id);
    this.confirming = null;
    const r = p ? this.ctl.delete(id) : { ok: false };
    this.#say(r.ok ? TEXT.profiles.deleted(p.name) : TEXT.profiles.lastOne);
    this.render();
  }
}
