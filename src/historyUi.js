// The run history screen (from the start screen): lifetime statistics (totals,
// falls by cause, best run per zone, a chart of the ledge reached over the
// kept runs), the list of the last runs with sorting and filters, a Replay
// button on the runs that keep one, and Clear history behind a confirmation.
// DOM only (the data is core/history.js). Works with mouse, touch and keyboard
// (native buttons and selects, Escape goes back) and gamepad (tick(): D-pad or
// stick moves the focus, A presses, B goes back through Game).

import { HISTORY, BIOMES } from './config.js';
import { TEXT } from './strings.js';
import { queryRuns } from './core/history.js';

const SORTS = { date: ['date', 'desc'], dateAsc: ['date', 'asc'], score: ['score', 'desc'], time: ['time', 'desc'] };
const PAD = { up: 12, down: 13, left: 14, right: 15, press: 0 };

export class HistoryUi {
  /** @param {HistoryStore} store  @param {{ onWatch(entry), onClose() }} cb */
  constructor(store, { onWatch, onClose }, doc = document) {
    this.store = store;
    this.onWatch = onWatch;
    this.onClose = onClose;
    this.doc = doc;
    this.isOpen = false;
    this.confirming = false;
    this.query = { sort: 'date', mode: 'all', cause: 'all' };
    this.message = '';
    this.screen = doc.getElementById('screen-history');
    this.panel = doc.getElementById('history-panel');
    this.startScreen = doc.getElementById('screen-start');
    this.openBtn = doc.getElementById('history-open');
    this.openBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.openBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openBtn.blur();
      this.open();
    });
    this.screen.addEventListener('pointerdown', (e) => e.stopPropagation());
    // Space / Enter on a focused control stay with it (they never start a run)
    this.screen.addEventListener('keydown', (e) => {
      if (e.code !== 'Escape') e.stopPropagation();
    });
    this.padWas = {};
    this.retranslate();
  }

  retranslate() {
    this.openBtn.textContent = TEXT.history.open;
    this.openBtn.title = TEXT.history.openTitle;
    if (this.isOpen) this.render();
  }

  open() {
    if (this.isOpen) return;
    this.isOpen = true;
    this.confirming = false;
    this.message = '';
    this.render();
    this.screen.classList.remove('hidden');
    this.startScreen.classList.add('hidden');
    this.panel.scrollTop = 0; // the statistics first (a gamepad's first move focuses the controls)
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.confirming = false;
    this.screen.classList.add('hidden');
    this.startScreen.classList.remove('hidden');
    this.onClose?.();
  }

  /** Escape / B: leave the confirmation first, else the screen. */
  back() {
    if (this.confirming) {
      this.confirming = false;
      this.render();
      return;
    }
    this.close();
  }

  /** Gamepad: move the focus with the D-pad (or the stick), A presses the focused control. */
  tick(pads) {
    if (!this.isOpen) return;
    const pad = pads ? [...pads].find((p) => p && p.connected) : null;
    if (!pad) return;
    const ax = pad.axes ?? [];
    const now = {
      up: pad.buttons?.[PAD.up]?.pressed || (ax[1] ?? 0) < -0.6,
      down: pad.buttons?.[PAD.down]?.pressed || (ax[1] ?? 0) > 0.6,
      left: pad.buttons?.[PAD.left]?.pressed || (ax[0] ?? 0) < -0.6,
      right: pad.buttons?.[PAD.right]?.pressed || (ax[0] ?? 0) > 0.6,
      press: pad.buttons?.[PAD.press]?.pressed,
    };
    const edge = (k) => now[k] && !this.padWas[k];
    if (edge('up') || edge('left')) this.#moveFocus(-1);
    if (edge('down') || edge('right')) this.#moveFocus(1);
    if (edge('press')) {
      const el = this.doc.activeElement;
      if (el && this.panel.contains(el)) {
        if (el.tagName === 'SELECT') {
          el.selectedIndex = (el.selectedIndex + 1) % el.options.length; // A steps through the choices
          el.dispatchEvent(new Event('change', { bubbles: true }));
        } else el.click();
      }
    }
    this.padWas = now;
  }

  #moveFocus(dir) {
    const items = [...this.panel.querySelectorAll('button, select')].filter((e) => !e.disabled);
    if (!items.length) return;
    const i = items.indexOf(this.doc.activeElement);
    const next = items[(i + dir + items.length) % items.length];
    next.focus();
    next.scrollIntoView?.({ block: 'nearest' });
  }

  render() {
    const T = TEXT.history;
    const doc = this.doc;
    const p = this.panel;
    const focusedKey = this.doc.activeElement?.dataset?.key;
    p.textContent = '';
    const el = (tag, text, cls) => {
      const e = doc.createElement(tag);
      if (text !== undefined) e.textContent = text;
      if (cls) e.className = cls;
      return e;
    };
    const button = (text, key, fn, cls) => {
      const b = el('button', text, cls);
      b.type = 'button';
      b.dataset.key = key;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        fn();
      });
      return b;
    };
    p.appendChild(el('h2', T.title));

    if (this.confirming) {
      const box = p.appendChild(el('div', undefined, 'history-confirm'));
      box.setAttribute('role', 'alertdialog');
      box.appendChild(el('h3', T.confirmTitle));
      box.appendChild(el('p', T.confirmText));
      const row = box.appendChild(el('p'));
      row.appendChild(
        button(T.confirmYes, 'yes', () => {
          this.store.clear(true);
          this.confirming = false;
          this.render();
        }, 'danger'),
      );
      row.appendChild(
        button(T.confirmNo, 'no', () => {
          this.confirming = false;
          this.render();
        }),
      );
      row.querySelector('[data-key="no"]').focus(); // the safe choice is focused
      return;
    }

    // lifetime statistics
    const t = this.store.totals;
    p.appendChild(el('h3', T.statsTitle));
    const stats = p.appendChild(el('div', undefined, 'history-stats'));
    for (const k of ['runs', 'jumps', 'ledges', 'swings', 'dodged']) {
      const s = stats.appendChild(el('div', undefined, 'history-stat'));
      s.appendChild(el('b', numberText(t[k])));
      s.appendChild(el('span', T.stats[k]));
    }
    const cols = p.appendChild(el('div', undefined, 'history-cols'));
    const falls = cols.appendChild(el('div'));
    falls.appendChild(el('h4', T.fallsTitle));
    const fallEntries = Object.entries(t.falls).sort((a, b) => b[1] - a[1]);
    if (!fallEntries.length) falls.appendChild(el('p', T.noFalls, 'history-muted'));
    const ul = falls.appendChild(el('ul', undefined, 'history-falls'));
    for (const [cause, n] of fallEntries) ul.appendChild(el('li', `${T.causeNames[cause] ?? cause}: ${numberText(n)}`));
    const best = cols.appendChild(el('div'));
    best.appendChild(el('h4', T.bestTitle));
    const bl = best.appendChild(el('ul', undefined, 'history-falls'));
    for (const z of BIOMES.zones) {
      const b = t.best[z.id];
      bl.appendChild(el('li', `${TEXT.zones.names[z.id]}: ${b ? T.bestLine(b.score, b.date) : T.noBest}`));
    }

    // the chart: ledge reached over the kept runs, oldest to newest
    const chart = this.store.chart;
    if (chart.length) {
      p.appendChild(el('h4', T.chartTitle));
      const max = Math.max(...chart, 1);
      const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', `0 0 ${HISTORY.maxRuns * 4} 40`);
      svg.setAttribute('preserveAspectRatio', 'none');
      svg.setAttribute('class', 'history-chart');
      svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', T.chartLabel(chart.length, max));
      chart.forEach((v, i) => {
        const h = Math.max(0.6, (v / max) * 38);
        const r = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
        Object.entries({ x: i * 4 + 0.5, y: 40 - h, width: 3, height: h }).forEach(([k, val]) => r.setAttribute(k, String(val)));
        svg.appendChild(r);
      });
      p.appendChild(svg);
    }

    // the list: sorting and filters
    p.appendChild(el('h3', T.listTitle));
    const controls = p.appendChild(el('div', undefined, 'history-controls'));
    const select = (label, key, options, value, onChange) => {
      const l = controls.appendChild(el('label', label));
      const s = el('select');
      s.dataset.key = key;
      for (const [v, text] of options) {
        const o = el('option', text);
        o.value = v;
        s.appendChild(o);
      }
      s.value = value;
      s.addEventListener('change', () => onChange(s.value));
      l.appendChild(s);
    };
    const causes = ['missed', 'bonked', 'slipped', 'crumbled', 'rocked', 'goat', 'raceWin'];
    select(T.sort, 'sort', Object.keys(SORTS).map((k) => [k, T.sorts[k]]), this.query.sort, (v) => this.#set('sort', v));
    select(T.filterMode, 'mode', [['all', T.all], ...HISTORY.modes.map((m) => [m, T.modes[m]])], this.query.mode, (v) => this.#set('mode', v));
    select(T.filterCause, 'cause', [['all', T.all], ...causes.map((c) => [c, T.causeNames[c]])], this.query.cause, (v) => this.#set('cause', v));

    const [sort, dir] = SORTS[this.query.sort];
    const runs = queryRuns(this.store.runs, { sort, dir, mode: this.query.mode, cause: this.query.cause });
    p.appendChild(el('p', this.store.runs.length ? T.shown(runs.length, this.store.runs.length) : T.empty, 'history-muted'));
    if (this.message) p.appendChild(el('p', this.message, 'settings-warning'));
    const list = p.appendChild(el('ol', undefined, 'history-list'));
    for (const r of runs) {
      const li = list.appendChild(el('li'));
      const main = li.appendChild(el('div', undefined, 'history-run'));
      main.appendChild(el('span', T.when(r.date), 'history-date'));
      main.appendChild(el('span', r.seed, 'history-seed'));
      const who = r.mode === 'race' && r.climber2 ? `${TEXT.climbers.names[r.climber]} / ${TEXT.climbers.names[r.climber2]}` : TEXT.climbers.names[r.climber];
      main.appendChild(el('span', `${T.modes[r.mode]} · ${who}`, 'history-mode')); // with the climber of the run
      main.appendChild(el('b', T.ledge(r.score)));
      main.appendChild(el('span', TEXT.race.time(r.time)));
      const end = r.mode === 'race' ? T.raceWinner(TEXT.race.names[r.winner ?? 0]) : (T.causeNames[r.cause] ?? r.cause);
      main.appendChild(el('span', end, 'history-end'));
      if (r.code) {
        const b = button(T.watch, `watch-${r.id}`, () => this.#watch(r));
        b.title = T.watchTitle;
        li.appendChild(b);
      }
    }
    const actions = p.appendChild(el('p', undefined, 'history-actions'));
    if (this.store.runs.length || this.store.totals.runs) {
      actions.appendChild(
        button(T.clear, 'clear', () => {
          this.confirming = true;
          this.render();
        }, 'danger'),
      );
    }
    actions.appendChild(button(T.close, 'close', () => this.close()));
    p.appendChild(el('p', T.padHint, 'history-muted'));
    if (focusedKey) p.querySelector(`[data-key="${focusedKey}"]`)?.focus();
  }

  #set(key, value) {
    this.query[key] = value;
    this.render();
  }

  #watch(entry) {
    if (!this.onWatch(entry)) {
      this.message = TEXT.history.replayGone;
      this.render();
    }
  }
}

/** A count in the chosen language (2,048 / 2.048). */
const numberText = (n) => TEXT.history.count(n);
