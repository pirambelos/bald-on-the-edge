// The tutorial on screen: the step panel (progress, title, the hint for the
// input device in use, retry after a fall, leave), the completion message,
// the first-launch offer and the start screen's button. DOM only; the steps
// are core/tutorial.js.

import { TEXT } from './strings.js';

/** Fill {charge} / {left} / {right} with the names of the keys or buttons in use. */
const fill = (text, names) => text.replace(/\{(\w+)\}/g, (m, k) => names[k] ?? m);

export class TutorialUi {
  /** @param {{ onStart, onRetry, onLeave, onDecline }} cb */
  constructor({ onStart, onRetry, onLeave, onDecline }, doc = document) {
    const $ = (id) => doc.getElementById(id);
    this.el = {
      panel: $('tutorial-panel'),
      progress: $('tutorial-progress'),
      title: $('tutorial-title'),
      hint: $('tutorial-hint'),
      retry: $('tutorial-retry'),
      done: $('tutorial-done'),
      leave: $('tutorial-leave'),
      offer: $('tutorial-offer'),
      start: $('tutorial-start'),
      startScreen: $('screen-start'),
    };
    const e = this.el;
    this.doc = doc;
    this.retranslate();
    // the panel and the offer are screens of their own: a click there never starts or charges anything
    for (const el of [e.panel, e.offer]) el.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    const button = (el, fn) =>
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        el.blur();
        fn();
      });
    button(e.start, onStart);
    button(e.retry, onRetry);
    button(e.done, onLeave);
    button(e.leave, onLeave);
    button($('tutorial-offer-start'), onStart);
    button($('tutorial-offer-skip'), onDecline);
    this.offerOpen = false;
    this.shown = null; // what the panel shows: a key to skip rewriting it every frame
    this.controls = { keyboard: {}, gamepad: {}, tap: false, key: '' }; // control names for the hints (setControls)
  }

  /**
   * The controls the hints name: keyboard and gamepad names for charge /
   * left / right, and whether the tap charge mode is on.
   */
  setControls(keyboard, gamepad, tap) {
    this.controls = { keyboard, gamepad, tap, key: JSON.stringify([keyboard, gamepad, tap]) };
    this.shown = null;
  }

  #hint(text, device) {
    const names = device === 'gamepad' ? this.controls.gamepad : this.controls.keyboard;
    return fill(text, names);
  }

  /** (Re)apply the texts in the current language; the panel is redrawn on its next update. */
  retranslate() {
    const e = this.el;
    const $ = (id) => this.doc.getElementById(id);
    e.retry.textContent = TEXT.tutorial.retry;
    e.done.textContent = TEXT.tutorial.doneBack;
    e.leave.textContent = TEXT.tutorial.leave;
    e.start.title = TEXT.tutorial.startTitle;
    $('tutorial-offer-title').textContent = TEXT.tutorial.offerTitle;
    $('tutorial-offer-text').textContent = TEXT.tutorial.offerText;
    $('tutorial-offer-start').textContent = TEXT.tutorial.offerStart;
    $('tutorial-offer-skip').textContent = TEXT.tutorial.offerSkip;
    this.shown = null;
  }

  /** The start screen's button (with a tick once finished). */
  setStartButton(finished) {
    this.el.start.textContent = finished ? TEXT.tutorial.startDone : TEXT.tutorial.start;
  }

  showOffer(on) {
    if (on === this.offerOpen) return;
    this.offerOpen = on;
    this.el.offer.classList.toggle('hidden', !on);
    this.el.startScreen.classList.toggle('hidden', on); // a screen of its own over the menu
  }

  hide() {
    this.el.panel.classList.add('hidden');
    this.shown = null;
  }

  #panel(key, { progress = '', title, hint, retry = false, done = false }) {
    if (this.shown === key) return;
    this.shown = key;
    const e = this.el;
    e.panel.classList.remove('hidden');
    e.progress.textContent = progress;
    e.title.textContent = title;
    e.hint.textContent = hint;
    e.retry.classList.toggle('hidden', !retry);
    e.done.classList.toggle('hidden', !done);
    e.leave.classList.toggle('hidden', done);
  }

  /** The current step with the hint for `device` ('keyboard' | 'mouse' | 'touch' | 'gamepad'). */
  showStep(index, count, id, device) {
    const t = TEXT.tutorial.steps[id];
    const hint = this.#hint(t.hint[device] ?? t.hint.keyboard, device) + (this.controls.tap ? TEXT.tutorial.tapNote : '');
    this.#panel(`step:${id}:${device}:${this.controls.key}`, { progress: TEXT.tutorial.progress(index + 1, count), title: t.title, hint });
  }

  showFell(index, count, device) {
    this.#panel(`fell:${index}:${device}:${this.controls.key}`, {
      progress: TEXT.tutorial.progress(index + 1, count),
      title: TEXT.tutorial.fellTitle,
      hint: this.#hint(TEXT.tutorial.fellText[device] ?? TEXT.tutorial.fellText.keyboard, device),
      retry: true,
    });
  }

  showDone() {
    this.#panel('done', { title: TEXT.tutorial.doneTitle, hint: TEXT.tutorial.doneText, done: true });
  }
}
