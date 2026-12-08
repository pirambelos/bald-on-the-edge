// The ghost of the best run around the game: the setting, which course a run
// races on, the replaying runner, its translucent views and saving new bests.

import { GhostStore, GhostRunner } from '../core/ghost.js';
import { isDailySeed } from '../core/daily.js';
import { TEXT } from '../strings.js';
import { PlayerView, applyGhostLook } from '../view/player.js';
import { RopeView } from '../view/effects.js';
import { CapView } from '../view/cap.js';
import { Headlamp } from '../view/headlamp.js';
import * as THREE from 'three';
import { NIGHT_VIEW, GHOST_VIEW } from '../viewConfig.js';
import { COLORS } from '../theme.js';
import { defaultOutfit, sameOutfit } from '../core/outfit.js';
import { outfitLook, disposeObject } from '../view/outfit.js';

export class GhostController {
  constructor(storage, hud, scene, fixedSeed) {
    this.hud = hud;
    this.fixedSeed = fixedSeed;
    this.store = new GhostStore(storage);
    this.runner = null; // GhostRunner replaying the best run on this run's seed, if any
    this.scene = scene;
    this.challenge = null; // { name, target } while racing a challenge code
    this.climber = 'sturdy'; // the player's climber: he races his own climber's ghost (set by Game)
    this.build = 'sturdy'; // the ghost views' climber look
    this.label = null; // the sender's name tag (challenge)
    this.outfit = defaultOutfit(0); // what the ghost views wear: the outfit of the run being replayed
    const look = outfitLook(this.outfit);
    this.view = new PlayerView({ ghost: true, palette: look.palette });
    this.view.root.visible = false;
    this.rope = new RopeView({ ghost: true, color: look.rope });
    this.capView = new CapView(applyGhostLook, look.palette);
    this.pose = { state: 'ready', pos: null, yaw: 0, power: 0, vel: null, wind: null, cause: null, anchor: null, capOn: true };
    this.lamp = new Headlamp(scene, { light: false, opacity: NIGHT_VIEW.cone.ghostOpacity }); // its beam, without light
    this.beam = {};
    scene.add(this.view.root, this.rope.line, this.capView.root);
    hud.onGhostToggle(() => this.toggle());
  }

  get enabled() {
    return this.store.enabled;
  }

  /** Daily courses don't become the default ghost-race course. */
  bestNormalRun() {
    return this.store.best((seed) => !isDailySeed(seed), this.climber);
  }

  /**
   * Course for a normal run: a fixed ?seed wins; otherwise, with the ghost on,
   * the course of the best recorded run (so the ghost can race you); otherwise random.
   */
  nextSeed() {
    if (this.fixedSeed) return this.fixedSeed;
    if (this.store.enabled) return this.bestNormalRun()?.seed;
    return undefined;
  }

  /** Show or hide the ghost (start screen button, or G). Takes effect next run. */
  toggle() {
    this.store.enabled = !this.store.enabled;
    if (!this.store.enabled) this.runner = null;
    this.refreshOption();
  }

  refreshOption() {
    const enabled = this.store.enabled;
    let hint;
    if (this.fixedSeed) {
      const run = this.store.forSeed(this.fixedSeed, this.climber);
      hint = run ? TEXT.ghost.fixedSeedHint(this.fixedSeed) : TEXT.ghost.fixedSeedEmpty(this.fixedSeed);
    } else {
      const best = this.bestNormalRun();
      hint = best ? TEXT.ghost.raceHint(best.score, best.seed) : TEXT.ghost.emptyHint;
    }
    this.hud.setGhostOption(enabled, enabled ? hint : TEXT.ghost.offHint);
  }

  /** A run starts on `seed`; practice runs (from a checkpoint) race no ghost, it replays from the start. */
  onRunStart(seed, practice) {
    const run = this.store.enabled && !practice ? this.store.forSeed(seed, this.climber) : null;
    this.runner = run ? new GhostRunner(run) : null;
    this.challenge = null;
    this.setLabel(null);
    if (run) this.dress(run.outfit ?? defaultOutfit(0), run.climber);
  }

  /**
   * Race a challenge code's run (decoded by core/challenge.js) instead of the
   * stored best: the sender's outfit, and their name above the ghost.
   */
  startChallenge(ch, name) {
    this.runner = new GhostRunner(ch);
    this.challenge = { name, target: ch.score };
    this.dress(ch.outfit ?? defaultOutfit(0), ch.climber);
    this.setLabel(name);
  }

  /** A name tag floating above the ghost (null: none). Built in the browser only. */
  setLabel(text) {
    if (this.label) {
      this.scene.remove(this.label);
      this.label.material.map.dispose();
      this.label.material.dispose();
      this.label = null;
    }
    if (!text || typeof document === 'undefined') return;
    const L = GHOST_VIEW.label;
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = L.canvas;
    const g = canvas.getContext('2d');
    g.font = L.font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = L.outline;
    g.strokeStyle = COLORS.ghost.glow;
    g.fillStyle = COLORS.ui.ink;
    g.strokeText(text, canvas.width / 2, canvas.height / 2);
    g.fillText(text, canvas.width / 2, canvas.height / 2);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
    this.label.scale.set(L.scale[0], L.scale[1], 1);
    this.label.renderOrder = 3;
    this.label.visible = false;
    this.scene.add(this.label);
  }

  /** Dress the ghost in `outfit` (rebuilds the ghost models when it changes). */
  dress(outfit, build = 'sturdy') {
    if (sameOutfit(outfit, this.outfit) && build === this.build) return;
    this.build = build;
    this.outfit = { ...outfit };
    const look = outfitLook(outfit);
    this.scene.remove(this.view.root, this.capView.root);
    disposeObject(this.view.root);
    disposeObject(this.capView.root);
    this.view = new PlayerView({ ghost: true, palette: look.palette, build });
    this.view.root.visible = false;
    this.capView = new CapView(applyGhostLook, look.palette);
    this.scene.add(this.view.root, this.capView.root);
    this.rope.setColor(look.rope);
    this.lamp.setColor(look.beam);
  }

  stop() {
    this.runner = null;
    this.challenge = null;
    this.setLabel(null);
  }

  /** Keep a finished run if it is a new best for its course. Returns true if saved. */
  offer(run) {
    const saved = this.store.offer(run);
    if (saved) this.refreshOption();
    return saved;
  }

  /** Advance the ghost in step with the player's run and draw it (its beam too, at `night`). */
  update(dt, s, night = 0) {
    const g = this.runner;
    const active = Boolean(g) && s.state !== 'menu';
    if (active) g.advanceTo(s.viewTick); // in step with the run (and on past the player's game over)
    const visible = active && !g.finished;
    this.view.root.visible = visible;
    if (!visible) this.rope.update(null, null);
    this.capView.update(visible ? g.session.cap : null); // its cap goes when the ghost does
    this.hud.setGhostScore(active ? g.session.score : null, this.challenge);
    if (this.label) {
      this.label.visible = visible;
      if (visible) this.label.position.set(g.session.player.pos.x, g.session.player.pos.y + GHOST_VIEW.label.height, g.session.player.pos.z);
    }
    if (!visible) {
      this.lamp.update(s.player.pos, 0, this.beam, 0, false);
      return;
    }
    const gs = g.session;
    const pose = this.pose;
    pose.state = gs.state;
    pose.pos = gs.player.pos;
    pose.yaw = gs.player.yaw;
    pose.power = gs.power;
    pose.vel = gs.player.vel;
    pose.wind = gs.wind;
    pose.cause = gs.cause;
    pose.anchor = gs.rope ? gs.rope.anchor : null;
    pose.capOn = gs.capOn;
    this.view.update(dt, pose);
    this.rope.update(this.view.hand, pose.anchor);
    this.lamp.update(gs.player.pos, gs.player.yaw, gs.beam(this.beam), night);
  }

  /** Hide everything of the ghost (while the fall replay runs). */
  hide() {
    this.view.root.visible = false;
    if (this.label) this.label.visible = false;
    this.rope.update(null, null);
    this.capView.update(null);
    this.lamp.update(this.view.root.position, 0, this.beam, 0, false);
  }
}
