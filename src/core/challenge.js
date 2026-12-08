// Shareable challenge codes: a finished run (its course and every input) plus
// the sender's name and outfit, as a short text a friend can paste. Pasted on
// the start screen it starts a run on the same course (from the same
// checkpoint, with the daily rules for a daily course) racing the sender's run
// as a ghost, which replays exactly because the session is fixed-tick and the
// inputs are stored exactly (jump power and aim are on a grid, see
// quantizePower / quantizeAim in session.js).
//
// Layout (bytes, then base64url after CHALLENGE.prefix):
//   version, rules fingerprint (u32), flags (bit0: daily rules), seed (text),
//   startIndex, score, reachTick, ticks, name (text), outfit (4 item indices),
//   input count, inputs, checksum (u32 FNV-1a of everything before it)
// Numbers are unsigned varints; an input is varint(tickDelta * 5 + type) with
// type 0 jump (then 3 bytes: power step << 12 | zigzag aim step), 1 grip on,
// 2 grip off, 3 charge, 4 cancel. About 7 bytes per jump (charge + jump).
// packCode / unpackCode expose the raw bytes (tests, tools).
// Decoding checks the checksum first (a code changed by hand or cut short),
// then the version and the rules fingerprint (made by a game with other rules).

import { CHALLENGE, CHARGE, AIM, OUTFIT } from '../config.js';
import { rulesFingerprint } from './ghost.js';
import { sanitizeOutfit } from './outfit.js';
import { CLIMBER_IDS, DEFAULT_CLIMBER } from './climber.js';

export const CHALLENGE_ERROR = {
  notCode: 'notCode', // no code in the text
  damaged: 'damaged', // changed by hand or incomplete (checksum)
  version: 'version', // another code layout
  rules: 'rules', // made by a version of the game with different rules
};

const PACK_MASK = 0xfff; // 12 bits each for the power step and the zigzag aim step
const TYPES = ['jump', 'gripOn', 'gripOff', 'charge', 'cancel'];
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** The fingerprint of the rules as a number (stored in every code). */
export function rulesId() {
  return parseInt(rulesFingerprint(), 36) >>> 0;
}

function fnv(bytes, end = bytes.length) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < end; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

class Writer {
  constructor() {
    this.bytes = [];
  }
  u8(v) {
    this.bytes.push(v & 0xff);
  }
  u32(v) {
    for (let i = 0; i < 4; i++) this.u8(v >>> (8 * i));
  }
  varint(v) {
    if (!Number.isInteger(v) || v < 0) throw new Error(`not a count: ${v}`);
    while (v >= 0x80) {
      this.u8((v % 0x80) | 0x80);
      v = Math.floor(v / 0x80);
    }
    this.u8(v);
  }
  text(s) {
    const b = new TextEncoder().encode(s);
    this.varint(b.length);
    for (const x of b) this.u8(x);
  }
}

class Reader {
  constructor(bytes, end) {
    this.bytes = bytes;
    this.end = end;
    this.i = 0;
  }
  u8() {
    if (this.i >= this.end) throw new Error('short');
    return this.bytes[this.i++];
  }
  u32() {
    let v = 0;
    for (let i = 0; i < 4; i++) v += this.u8() * 2 ** (8 * i);
    return v >>> 0;
  }
  varint() {
    let v = 0;
    let scale = 1;
    for (let n = 0; n < 8; n++) {
      const b = this.u8();
      v += (b & 0x7f) * scale;
      if (b < 0x80) return v;
      scale *= 0x80;
    }
    throw new Error('varint');
  }
  text() {
    const n = this.varint();
    if (this.i + n > this.end) throw new Error('short');
    const s = new TextDecoder('utf-8', { fatal: true }).decode(this.bytes.slice(this.i, this.i + n));
    this.i += n;
    return s;
  }
}

const zig = (n) => (n >= 0 ? n * 2 : -n * 2 - 1);
const unzig = (z) => (z % 2 === 0 ? z / 2 : -(z + 1) / 2);

function toBase64Url(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = i + 2 < bytes.length ? 4 : i + 1 < bytes.length ? 3 : 2;
    for (let k = 0; k < chars; k++) out += B64[(n >> (18 - 6 * k)) & 63];
  }
  return out;
}

function fromBase64Url(s) {
  if (s.length % 4 === 1) return null;
  const bytes = [];
  let acc = 0;
  let bits = 0;
  for (const ch of s) {
    const v = B64.indexOf(ch);
    if (v < 0) return null;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
    }
  }
  return Uint8Array.from(bytes);
}

/** A name fit for a code: trimmed, no control characters, at most CHALLENGE.maxName characters. */
export function cleanName(name) {
  const s = String(name ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();
  return [...s].slice(0, CHALLENGE.maxName).join('');
}

/** What kind of run: 'checkpoint' (started at a checkpoint), 'daily' (daily rules) or 'normal'. */
export function runKind(run) {
  if ((run.startIndex ?? 0) > 0) return 'checkpoint';
  return run.checkpoints === false ? 'daily' : 'normal';
}

/**
 * The code for a finished run (Session.run) sent by `name`, wearing `outfit`.
 * @returns {string}
 */
export function encodeChallenge(run, name = '', outfit = run.outfit) {
  const w = new Writer();
  w.u8(CHALLENGE.formatVersion);
  w.u32(rulesId());
  // flags: bit 0 the daily rules, bits 1-2 the climber
  w.u8((run.checkpoints === false ? 1 : 0) | (Math.max(0, CLIMBER_IDS.indexOf(run.climber ?? DEFAULT_CLIMBER)) << 1));
  w.text(String(run.seed));
  w.varint(run.startIndex ?? 0);
  w.varint(run.score);
  w.varint(run.reachTick);
  w.varint(run.ticks);
  w.text(cleanName(name));
  const o = sanitizeOutfit(outfit);
  for (const slot of OUTFIT.slots) w.u8(OUTFIT.items[slot].indexOf(o[slot]));
  w.varint(run.inputs.length);
  let last = 0;
  for (const e of run.inputs) {
    const type = e.type === 'grip' ? (e.on ? 1 : 2) : TYPES.indexOf(e.type);
    if (type < 0) throw new Error(`unknown input ${e.type}`);
    w.varint((e.tick - last) * TYPES.length + type);
    last = e.tick;
    if (type === 0) {
      const p = Math.round(e.power * CHARGE.powerSteps);
      const a = zig(Math.round(e.aimOffset * AIM.steps));
      if (p < 0 || p > PACK_MASK || a > PACK_MASK) throw new Error('jump outside the grid');
      const v = p * (PACK_MASK + 1) + a;
      w.u8(v >> 16);
      w.u8(v >> 8);
      w.u8(v);
    }
  }
  return packCode(w.bytes);
}

/** Sign raw code bytes (checksum) and write them as a code. */
export function packCode(bytes) {
  const all = [...bytes];
  const sum = fnv(all);
  for (let i = 0; i < 4; i++) all.push((sum >>> (8 * i)) & 0xff);
  return CHALLENGE.prefix + toBase64Url(all);
}

/** The raw bytes of a code, without its checksum (null if it is no code). */
export function unpackCode(text) {
  const body = findCode(text);
  const bytes = body && fromBase64Url(body);
  return bytes && bytes.length >= 4 ? [...bytes.slice(0, bytes.length - 4)] : null;
}

/** Find a code in pasted text (a chat message may wrap it or add words around it). */
export function findCode(text) {
  const compact = String(text ?? '').replace(/\s+/g, '');
  const at = compact.indexOf(CHALLENGE.prefix);
  if (at < 0) return null;
  const m = /^[A-Za-z0-9_-]+/.exec(compact.slice(at + CHALLENGE.prefix.length));
  return m ? m[0] : null;
}

/**
 * Read a code (or text containing one).
 * @returns {{ ok: true, challenge: object } | { ok: false, error: string }}
 *   challenge: { seed, startIndex, checkpoints, kind, score, reachTick, ticks, name, outfit, inputs }
 *   (a run Session/GhostRunner can replay, plus the sender)
 */
export function decodeChallenge(text) {
  const body = findCode(text);
  if (!body) return { ok: false, error: CHALLENGE_ERROR.notCode };
  const bytes = fromBase64Url(body);
  if (!bytes || bytes.length < 5) return { ok: false, error: CHALLENGE_ERROR.damaged };
  const end = bytes.length - 4;
  const sum = (bytes[end] | (bytes[end + 1] << 8) | (bytes[end + 2] << 16) | (bytes[end + 3] << 24)) >>> 0;
  if (sum !== fnv(bytes, end)) return { ok: false, error: CHALLENGE_ERROR.damaged };
  const r = new Reader(bytes, end);
  try {
    if (r.u8() !== CHALLENGE.formatVersion) return { ok: false, error: CHALLENGE_ERROR.version };
    if (r.u32() !== rulesId()) return { ok: false, error: CHALLENGE_ERROR.rules };
    const flags = r.u8();
    const seed = r.text();
    const startIndex = r.varint();
    const score = r.varint();
    const reachTick = r.varint();
    const ticks = r.varint();
    const name = cleanName(r.text());
    const outfit = {};
    for (const slot of OUTFIT.slots) outfit[slot] = OUTFIT.items[slot][r.u8()];
    const n = r.varint();
    const inputs = [];
    let tick = 0;
    for (let i = 0; i < n; i++) {
      const v = r.varint();
      const type = v % TYPES.length;
      tick += (v - type) / TYPES.length;
      if (type === 0) {
        const v = (r.u8() << 16) | (r.u8() << 8) | r.u8();
        const power = Math.floor(v / (PACK_MASK + 1)) / CHARGE.powerSteps;
        const aimOffset = unzig(v & PACK_MASK) / AIM.steps;
        if (power > 1 || Math.abs(aimOffset) > AIM.maxOffset) throw new Error('jump');
        inputs.push({ tick, type: 'jump', power, aimOffset });
      } else if (type === 1 || type === 2) inputs.push({ tick, type: 'grip', on: type === 1 });
      else inputs.push({ tick, type: TYPES[type] });
    }
    if (r.i !== end || !seed || score < startIndex) throw new Error('layout');
    const climber = CLIMBER_IDS[(flags >> 1) & 3];
    if (!climber || flags > 7) throw new Error('flags');
    const run = { seed, startIndex, checkpoints: (flags & 1) === 0, score, reachTick, ticks, inputs, climber };
    return { ok: true, challenge: { ...run, kind: runKind(run), name, outfit: sanitizeOutfit(outfit) } };
  } catch {
    return { ok: false, error: CHALLENGE_ERROR.damaged };
  }
}

/**
 * Did a run beat the challenge? Higher ledge wins; on the same ledge, reaching it sooner wins.
 * @returns {{ beat: boolean, tie: boolean }}
 */
export function challengeResult(run, challenge) {
  if (run.score !== challenge.score) return { beat: run.score > challenge.score, tie: false };
  if (run.reachTick !== challenge.reachTick) return { beat: run.reachTick < challenge.reachTick, tie: false };
  return { beat: false, tie: true };
}
