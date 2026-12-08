// Every text the player sees, in the chosen language. The texts themselves
// live in one file per language (src/strings/en.js, src/strings/pt-BR.js,
// same keys). TEXT is the current language: setLanguage replaces its
// contents in place, so every module reading TEXT gets the new language at
// once (UI modules re-apply the texts they set up front: retranslate()).

import { EN } from './strings/en.js';
import { PT_BR } from './strings/pt-BR.js';
import { setLocale } from './strings/format.js';

export const LANGUAGES = { en: EN, 'pt-BR': PT_BR };
export const LANGUAGE_CODES = Object.keys(LANGUAGES);

export const TEXT = {};
let current = null;

/** Switch every text (and number / date formatting) to `code` ('en' | 'pt-BR'). */
export function setLanguage(code) {
  const lang = LANGUAGES[code] ? code : 'en';
  current = lang;
  for (const k of Object.keys(TEXT)) delete TEXT[k];
  Object.assign(TEXT, LANGUAGES[lang]);
  setLocale(lang);
  return lang;
}

export function language() {
  return current;
}

/**
 * The language to start in: the player's choice if any, otherwise the
 * browser's language when it is one of ours (any Portuguese -> pt-BR,
 * English -> en), and English otherwise.
 * @param {string|null} chosen  the saved choice (null: follow the browser)
 * @param {string[]|string} browser  navigator.languages (or navigator.language)
 */
export function pickLanguage(chosen, browser) {
  if (chosen && LANGUAGES[chosen]) return chosen;
  const first = (Array.isArray(browser) ? browser[0] : browser) ?? '';
  return /^pt\b/i.test(first) ? 'pt-BR' : 'en';
}

setLanguage('en'); // until Game picks one

/** A key's name for the player (KeyboardEvent.code -> "A", "Space" / "Espaço", "←"...). */
export function keyName(code) {
  return TEXT.keyNames[code] ?? String(code).replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ');
}

/** A gamepad button's name (standard mapping). */
export function padName(i) {
  return TEXT.padNames[i] ?? TEXT.padButton(i);
}
