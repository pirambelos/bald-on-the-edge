// HUD of the two-player race: one panel per half of the screen (name and
// keys, ledge count, time, power bar, wind arrow, a message line), and the
// result screen. Pure presentation; writes the DOM only when a value changes.

import { TEXT } from './strings.js';
import { raceName } from './raceNames.js';
import { HUD } from './viewConfig.js';
import { WORLD } from './config.js';

const RAD_TO_DEG = 180 / Math.PI;
const WIND_ARROW = '<path d="M20 3 L31 18 L24 18 L24 37 L16 37 L16 18 L9 18 Z" />';

export class RaceHud {
  constructor(doc = document) {
    this.doc = doc;
    this.root = doc.getElementById('race-hud');
    this.result = doc.getElementById('race-result');
    this.halves = TEXT.race.names.map((name, i) => {
      const half = doc.createElement('div');
      half.className = `race-half p${i + 1}`;
      half.innerHTML = `<div class="race-top"><span class="race-name"></span><span class="race-keys"></span><span class="race-score"></span><span class="race-time"></span></div><div class="race-msg"></div><svg class="race-wind" viewBox="0 0 40 40" aria-hidden="true">${WIND_ARROW}</svg><div class="race-power"><div class="race-power-fill"></div></div>`;
      this.root.appendChild(half);
      const q = (sel) => half.querySelector(sel);
      return {
        name: q('.race-name'),
        keys: q('.race-keys'),
        score: q('.race-score'),
        time: q('.race-time'),
        msg: q('.race-msg'),
        wind: q('.race-wind'),
        power: q('.race-power-fill'),
        shown: { score: null, time: null, msg: null, wind: null, power: null },
      };
    });
    this.exit = doc.createElement('div');
    this.exit.className = 'race-exit';
    this.root.appendChild(this.exit);
    this.retranslate();
  }

  /** (Re)apply the texts in the current language (live values on their next update). */
  retranslate() {
    const doc = this.doc;
    this.halves.forEach((h, i) => {
      h.name.textContent = raceName(i);
      for (const k of Object.keys(h.shown)) h.shown[k] = null;
    });
    this.exit.textContent = TEXT.race.exitHint;
    doc.getElementById('race-start').textContent = TEXT.race.start;
    doc.getElementById('race-start').title = TEXT.race.startTitle;
    doc.getElementById('race-again').textContent = TEXT.race.again;
    doc.getElementById('race-back').textContent = TEXT.race.back;
  }

  /** The players' keys as shown in their halves (the settings; names via keyName). */
  setKeys(names) {
    names.forEach((k, i) => (this.halves[i].keys.textContent = TEXT.race.controls(k.charge, k.left, k.right)));
  }

  /** Wire the start-screen button and the result buttons (they never start anything else). */
  onButtons({ start, again, back }) {
    const wire = (id, fn) => {
      const btn = this.doc.getElementById(id);
      btn.addEventListener('pointerdown', (e) => e.stopPropagation());
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        btn.blur();
        fn();
      });
    };
    wire('race-start', start);
    wire('race-again', again);
    wire('race-back', back);
  }

  show(on) {
    this.root.classList.toggle('hidden', !on);
    this.result.classList.add('hidden'); // a new race, or leaving: no result on screen
  }

  /** @param {number} i  player; s { score, goal, time, power, windStrength, windAngle, message } */
  update(i, s) {
    const h = this.halves[i];
    const set = (key, value, write) => {
      if (h.shown[key] === value) return;
      h.shown[key] = value;
      write(value);
    };
    set('score', TEXT.race.score(s.score, s.goal), (v) => (h.score.textContent = v));
    set('time', TEXT.race.time(s.time), (v) => (h.time.textContent = v));
    set('msg', s.message ?? '', (v) => (h.msg.textContent = v));
    set('power', Math.round(s.power * 100) / 100, (v) => (h.power.style.transform = `scaleY(${v})`));
    const scale = HUD.windArrowMinScale + Math.min(1, s.windStrength / WORLD.maxWindHard) * HUD.windArrowScaleRange;
    const wind = `rotate(${Math.round(s.windAngle * RAD_TO_DEG)}deg) scale(${scale.toFixed(2)})`;
    set('wind', wind, (v) => {
      h.wind.style.transform = v;
      h.wind.style.opacity = s.windStrength < HUD.windCalm ? String(HUD.windCalmOpacity) : '1';
    });
  }

  /** @param {{ winner: string, lines: string[] }} r */
  showResult(r) {
    this.doc.getElementById('race-winner').textContent = r.winner;
    this.doc.getElementById('race-times').textContent = r.lines.join('\n');
    this.result.classList.remove('hidden');
  }
}
