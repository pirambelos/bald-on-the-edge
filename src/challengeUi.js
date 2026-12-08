// Challenge codes on screen: the paste box on the start screen and the share
// block (the active profile's name as the sender + "Copy challenge code") on the game-over screen, with the
// clipboard and its fallbacks (a selected text box to copy by hand, or
// pasting by hand, when the browser does not allow clipboard access). DOM
// only; codes are made and read by core/challenge.js. Keys typed in these
// fields never reach the game.

import { CHALLENGE } from './config.js';
import { TEXT } from './strings.js';

export class ChallengeUi {
  /**
   * @param {() => string} nameOf  the sender's name (the active profile's)
   * @param {{ onAccept: (text: string) => void, onLeave: () => void, makeCode: (name: string) => string|null }} cb
   */
  constructor(nameOf, { onAccept, onLeave, makeCode }, doc = document, nav = globalThis.navigator) {
    this.nameOf = nameOf;
    this.doc = doc;
    this.nav = nav;
    this.onAccept = onAccept;
    this.makeCode = makeCode;
    const $ = (id) => doc.getElementById(id);
    this.el = {
      input: $('challenge-input'),
      paste: $('challenge-paste'),
      accept: $('challenge-accept'),
      msg: $('challenge-msg'),
      name: $('share-name'),
      copy: $('share-copy'),
      shareMsg: $('share-msg'),
      code: $('share-code'),
      leave: $('over-leave-challenge'),
      share: doc.querySelector('.share'),
    };
    const e = this.el;
    this.retranslate();
    e.name.maxLength = CHALLENGE.maxName;
    e.name.readOnly = true; // the sender is the active profile (renamed in Profiles)
    this.refreshName();
    for (const field of [e.input, e.name, e.code]) this.#isolate(field);
    for (const box of [doc.querySelector('.challenge-box'), e.share]) box.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    e.input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') this.#accept();
    });
    e.input.addEventListener('input', () => this.message(''));
    this.#button(e.accept, () => this.#accept());
    this.#button(e.paste, () => this.#paste());
    this.#button(e.copy, () => this.#copy());
    this.#button(e.leave, onLeave);
  }

  /** (Re)apply the texts in the current language (messages are cleared). */
  retranslate() {
    const e = this.el;
    e.input.placeholder = TEXT.challenge.inputPlaceholder;
    e.paste.textContent = TEXT.challenge.paste;
    e.accept.textContent = TEXT.challenge.accept;
    e.accept.title = TEXT.challenge.acceptTitle;
    e.name.placeholder = TEXT.challenge.namePlaceholder;
    e.copy.textContent = TEXT.challenge.copy;
    e.copy.title = TEXT.challenge.copyTitle;
    e.leave.textContent = TEXT.challenge.leave;
    e.msg.textContent = '';
    e.shareMsg.textContent = '';
  }

  /** Keys and clicks in a text field stay in the field (Space, R, Enter... must not play). */
  #isolate(field) {
    for (const type of ['keydown', 'keyup', 'pointerdown']) field.addEventListener(type, (ev) => ev.stopPropagation());
  }

  #button(btn, fn) {
    btn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      btn.blur();
      fn();
    });
  }

  /** The sender's name shown in the share block (after a profile switch or rename). */
  refreshName() {
    this.el.name.value = this.nameOf();
  }

  get name() {
    return this.el.name.value;
  }

  /** Message under the paste box ('' clears it). */
  message(text, bad = false) {
    this.el.msg.textContent = text;
    this.el.msg.classList.toggle('bad', bad);
  }

  #accept() {
    this.onAccept(this.el.input.value);
  }

  async #paste() {
    try {
      const text = await this.nav.clipboard.readText();
      this.el.input.value = text;
      this.#accept();
    } catch {
      this.message(TEXT.challenge.pasteDenied, true);
      this.el.input.focus();
    }
  }

  async #copy() {
    this.refreshName();
    const code = this.makeCode(this.el.name.value);
    if (!code) return;
    const box = this.el.code;
    box.value = code;
    try {
      await this.nav.clipboard.writeText(code);
      box.classList.add('hidden');
      this.#shareMessage(TEXT.challenge.copied);
    } catch {
      // not allowed (permissions, insecure page, old browser): show it selected to copy by hand
      box.classList.remove('hidden');
      box.focus();
      box.select();
      let copied = false;
      try {
        copied = this.doc.execCommand('copy');
      } catch {
        copied = false;
      }
      this.#shareMessage(copied ? TEXT.challenge.copied : TEXT.challenge.copyFallback);
    }
  }

  #shareMessage(text) {
    this.el.shareMsg.textContent = text;
  }

  /** Game over: the share block for a run that can be shared, and the leave button in a challenge. */
  showOver({ canShare, inChallenge }) {
    this.el.share.classList.toggle('hidden', !canShare);
    this.el.code.classList.add('hidden');
    this.el.code.value = '';
    this.#shareMessage('');
    this.el.leave.classList.toggle('hidden', !inChallenge);
  }

  /** Start screen: clear the box after a challenge was accepted. */
  clearInput() {
    this.el.input.value = '';
    this.message('');
  }
}
