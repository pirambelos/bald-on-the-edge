// The daily climb around the game: attempts, the start-screen panel (history,
// streak, countdown) and the result on the game-over screen.

import { DailyStore, formatCountdown } from '../core/daily.js';
import { DAILY } from '../config.js';
import { DAILY_VIEW } from '../viewConfig.js';
import { TEXT } from '../strings.js';

export class DailyController {
  constructor(storage, hud) {
    this.hud = hud;
    this.store = new DailyStore(storage);
    this.run = null; // { key, seed, attempt } while playing a daily attempt
    this.day = null; // day key the start screen last showed
    this.clock = 0; // seconds since the info line was refreshed
  }

  /** Use one of today's attempts; null (and a refreshed panel) when none are left. */
  startAttempt() {
    const attempt = this.store.startAttempt();
    if (!attempt) this.refresh();
    return attempt;
  }

  /** Record the finished attempt's score; returns { best, left } for the game-over screen, or null. */
  finish(score) {
    if (!this.run) return null;
    const best = this.store.finishAttempt(this.run.key, score);
    return { best, left: this.store.attemptsLeft(this.run.key) };
  }

  hudLabel() {
    return TEXT.daily.hudLabel(this.run.key, this.run.attempt, DAILY.attempts);
  }

  /** Redraw the daily panel (history, streak, button) and its info line. */
  refresh() {
    const d = this.store;
    this.day = d.today();
    this.hud.setDaily({ canPlay: d.attemptsLeft() > 0, history: d.history(), today: this.day, streak: d.streak() });
    this.#refreshInfo();
  }

  /** Start screen: keep the countdown current and notice midnight. */
  tick(dt) {
    this.clock += dt;
    if (this.clock < DAILY_VIEW.infoRefresh) return;
    this.clock = 0;
    this.#refreshInfo();
  }

  #refreshInfo() {
    const d = this.store;
    const today = d.today();
    if (today !== this.day) return this.refresh(); // midnight passed (or the clock moved)
    this.hud.setDailyInfo(TEXT.daily.info(d.attemptsLeft(), DAILY.attempts, d.day(today).best, formatCountdown(d.msUntilNext())));
  }
}
