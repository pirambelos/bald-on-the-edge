// Numbers, times and dates in the chosen language (set by setLanguage in
// strings.js). Used by the language files' text functions.

let locale = 'en';
const cache = new Map();

export function setLocale(code) {
  locale = code;
  cache.clear();
}

export function currentLocale() {
  return locale;
}

function nf(digits, grouping) {
  const key = `${digits}:${grouping}`;
  if (!cache.has(key)) cache.set(key, new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: grouping }));
  return cache.get(key);
}

/** A number with `digits` decimals in the chosen language (1.5 / 1,5; 2,048 / 2.048). */
export function num(n, digits = 0, grouping = true) {
  return nf(digits, grouping).format(n);
}

/** A run time as m:ss.t (decimal sign of the language): 1:02.5 / 1:02,5. */
export function clock(sec, digits = 1) {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${num(s, digits, false)}`;
}

/** The short weekday of a UTC date key (YYYY-MM-DD): Fri / sex. */
export function weekday(key) {
  return new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${key}T00:00:00Z`)).replace(/\.$/, '');
}

/** A UTC date key as a short date: Dec 3 / 3 de dez. */
export function dateLabel(key) {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${key}T00:00:00Z`));
}

/** A moment (ms since 1970) as a short local date and time: Dec 4, 14:05 / 4 de dez., 14:05. */
export function dateTime(ms) {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
}
