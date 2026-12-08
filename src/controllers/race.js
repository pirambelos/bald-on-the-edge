// The two-player split-screen race (presentation and input around core/race.js).
// Each player has their own climber model (player 2 in other colours), rope,
// cap, aim arrow, wind streaks, raindrops, camera and HUD half; both share
// the one world (ledges, rocks) drawn by Game. Every frame the scene is
// rendered twice, once per half, with that player's camera, weather blend
// and effects. Night falls from NIGHT.startLedge (past the race goal), so the
// race needs no headlamp.

import { raceName } from '../raceNames.js';
import * as THREE from 'three';
import { Race } from '../core/race.js';
import { screenAngle } from '../core/cameraMath.js';
import { randomSeed } from '../core/rng.js';
import { RACE } from '../config.js';
import { CAMERA, EFFECTS, ROCK_VIEW, SOUND, WEATHER_VIEW, LEDGE_VIEW, RACE_VIEW } from '../viewConfig.js';
import { TEXT, keyName } from '../strings.js';
import { PlayerView } from '../view/player.js';
import { CapView } from '../view/cap.js';
import { CameraRig } from '../view/cameraRig.js';
import { AimArrow, WindStreaks, RopeView, RainView } from '../view/effects.js';
import { setWetness, setNightGlow } from '../view/worldView.js';
import { RaceInput } from '../raceInput.js';
import { RaceHud } from '../raceHud.js';
import { landingFeedback } from './feedback.js';
import { defaultOutfit, sameOutfit } from '../core/outfit.js';
import { ChargeControl } from '../core/chargeControl.js';
import { Captioner } from '../core/captions.js';
import { outfitLook, disposeObject } from '../view/outfit.js';

export class RaceController {
  /**
   * @param {object} o  { stage, world, rocks, audio, fixedSeed, outfits: () => [outfit, outfit], onWin, onStart, onBack }
   */
  constructor({ stage, world, rocks, wildlife, audio, fixedSeed = null, outfits = () => [defaultOutfit(0), defaultOutfit(1)], climbers = () => [], onWin = () => {}, onStart, onBack }) {
    this.climbers = climbers;
    this.outfits = outfits;
    this.captionsUi = null; // set by Game: captions per player
    this.onWin = onWin;
    this.stage = stage;
    this.world = world;
    this.rocks = rocks;
    this.wildlife = wildlife;
    this.flightLists = [[], []];
    this.audio = audio;
    this.fixedSeed = fixedSeed;
    this.onBack = onBack;
    this.input = new RaceInput();
    this.hud = new RaceHud();
    this.hud.onButtons({ start: onStart, again: () => this.start(), back: () => this.exit() });
    this.race = null;
    this.active = false;
    this.resultShown = false;
    this.size = { w: 0, h: 0 };
    this.views = [0, 1].map((p) => {
      const camera = stage.camera.clone();
      const outfit = defaultOutfit(p);
      const look = outfitLook(outfit, p);
      const v = {
        outfit,
        player: new PlayerView({ palette: look.palette }),
        cap: new CapView(null, look.palette),
        rope: new RopeView({ color: look.rope }),
        arrow: new AimArrow(),
        streaks: new WindStreaks(),
        rain: new RainView(),
        camera,
        rig: new CameraRig(camera),
        anchorY: 0,
        fallFrom: { x: 0, z: 0 },
        charge: new ChargeControl(), // hold or tap (the settings)
        captioner: new Captioner(),
        mix: { rain: 0, fog: 0 },
        side: 0, // drawn sideways offset (m), see RACE_VIEW.sideBySide
        drawPos: { x: 0, y: 0, z: 0 },
        rainOn: false,
        pose: { state: 'ready', pos: null, yaw: 0, power: 0, vel: null, wind: null, cause: null, anchor: null, capOn: true },
        hudState: { score: 0, goal: RACE.goal, time: 0, power: 0, windStrength: 0, windAngle: 0, message: '' },
      };
      v.objects = [v.player.root, v.cap.root, v.rope.line, v.arrow.group, v.streaks.lines, v.rain.lines];
      for (const o of v.objects) o.visible = false;
      stage.scene.add(...v.objects);
      return v;
    });
  }

  /** Start a race (again) on a new course, or on the fixed ?seed course. */
  start() {
    const climbers = [...this.climbers()]; // each player's own climber
    this.race = new Race(this.fixedSeed ?? randomSeed(), { climbers });
    this.active = true;
    this.resultShown = false;
    this.world.showFlags = false; // no checkpoints in a race
    this.world.reset();
    this.rocks.reset();
    this.wildlife.reset();
    this.input.detach();
    this.input.attach(window);
    const outfits = this.outfits();
    this.race.players.forEach((p, i) => {
      const s = p.session;
      const v = this.views[i];
      this.#dress(v, outfits[i], i, s.climber);
      s.outfit = { ...outfits[i] };
      this.input.resetAim(i);
      this.input.drainEvents(i);
      v.charge.cancel(s);
      v.captioner.reset();
      v.anchorY = s.player.pos.y;
      v.fallFrom.x = s.standing.x;
      v.fallFrom.z = s.standing.z;
      v.mix.rain = s.weather === 'rain' ? 1 : 0;
      v.mix.fog = s.weather === 'fog' ? 1 : 0;
      v.side = this.#sideTarget(i);
      v.player.root.visible = true;
      v.arrow.group.visible = true;
      v.streaks.lines.visible = true;
      v.rig.snap(s.player.pos, s.aimYaw);
      s.drainEvents();
    });
    this.hud.show(true);
  }

  /** Dress a player's climber, loose cap and rope in their outfit (rebuilt only when it changes). */
  #dress(v, outfit, p, build = 'sturdy') {
    if (sameOutfit(outfit, v.outfit) && build === v.build) return;
    v.outfit = { ...outfit };
    v.build = build;
    const look = outfitLook(outfit, p);
    const scene = this.stage.scene;
    scene.remove(v.player.root, v.cap.root);
    disposeObject(v.player.root);
    disposeObject(v.cap.root);
    v.player = new PlayerView({ palette: look.palette, build });
    v.cap = new CapView(null, look.palette);
    v.rope.setColor(look.rope);
    v.objects[0] = v.player.root;
    v.objects[1] = v.cap.root;
    v.player.root.visible = v.cap.root.visible = false;
    scene.add(v.player.root, v.cap.root);
  }

  /** Leave the race for the start screen. */
  exit() {
    if (!this.active) return;
    this.active = false;
    this.race = null;
    this.input.detach();
    this.hud.show(false);
    for (const v of this.views) for (const o of v.objects) o.visible = false;
    this.stage.fullView();
    this.onBack();
  }

  /** Enter on the result screen races again. */
  confirm() {
    if (this.resultShown) this.start();
  }

  // --- per frame -----------------------------------------------------------------

  frame(dt) {
    const race = this.race;
    this.input.readPads(typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : null);
    this.input.update(dt);
    race.players.forEach((p, i) => this.#handleInput(p, i));
    race.update(dt);
    for (const e of race.drainEvents()) if (e.type === 'collapse') this.audio.sound.collapse();
    race.players.forEach((p, i) => this.#handleEvents(p, i));
    if (race.finished && !this.resultShown) {
      this.#showResult();
      if (race.winner !== null) this.onWin(race.winner); // once per race
    }
    this.#pregenerate();

    // shared world: ledges and rocks around both climbers
    const [a, b] = race.players.map((p) => p.session.currentIndex);
    this.world.update(dt, race.course, a, race.time, b);
    this.world.highlightAnchor(null);
    this.rocks.update(race.course, a, race.time, b);
    race.players.forEach((p, i) => (this.flightLists[i] = p.session.flights));
    this.wildlife.update(race.course, a, race.time, this.flightLists, b);
    setNightGlow(0);
    this.rocks.setNight(0);

    race.players.forEach((p, i) => this.#updatePlayer(dt, p, i));
    this.audio.updateLive(race.players[0].session, this.views[0].rig.yaw);
    this.#render();
  }

  #handleInput(p, i) {
    const s = p.session;
    const v = this.views[i];
    const done = p.finishTime !== null || this.race.finished;
    for (const e of this.input.drainEvents(i)) {
      if (done) continue;
      if (e.type === 'press') v.charge.press(s);
      else if (e.type === 'release') v.charge.release(s);
      else if (e.type === 'cancel') v.charge.cancel(s);
    }
    if (done) return;
    if (s.state === 'ready' || s.state === 'charging') s.setAimOffset(this.input.aim(i));
    v.charge.update(s, this.input.held(i));
  }

  /** Settings: the players' keys and gamepad button, and the charge mode (at once, also mid-race). */
  applySettings(v) {
    this.input.setKeys(v.raceKeys, v.pad.charge);
    this.hud.setKeys(v.raceKeys.map((k) => ({ charge: keyName(k.charge), left: keyName(k.left), right: keyName(k.right) })));
    for (const view of this.views) view.charge.setMode(v.chargeMode);
  }

  /** The graphics level's share of the wind streaks and raindrops. */
  setParticles(fraction) {
    for (const view of this.views) {
      view.streaks.setQuality(fraction);
      view.rain.setQuality(fraction);
    }
  }

  #handleEvents(p, i) {
    const s = p.session;
    const v = this.views[i];
    const sound = this.audio.sound;
    for (const e of s.drainEvents()) {
      if (this.captionsUi?.enabled) {
        const caption = v.captioner.next(e, s, s.time);
        if (caption) this.captionsUi.show(caption, `${raceName(i)}: `);
      }
      switch (e.type) {
        case 'land':
          v.player.land(e.impact);
          this.input.resetAim(i);
          v.anchorY = e.top;
          v.fallFrom.x = e.ledgeX;
          v.fallFrom.z = e.ledgeZ;
          sound.land(landingFeedback(e).sound, e.impact);
          break;
        case 'jump':
          sound.jump(e.power);
          break;
        case 'hook':
          sound.hook();
          break;
        case 'rockWarning': {
          const d = Math.hypot(e.x - s.player.pos.x, e.y - s.player.pos.y, e.z - s.player.pos.z);
          sound.rockWarning(Math.max(0, 1 - d / ROCK_VIEW.soundRange));
          break;
        }
        case 'rockHit':
          sound.land('normal', SOUND.rockHit.impact);
          break;
        case 'goatBump':
          sound.bleat();
          sound.land('normal', SOUND.rockHit.impact);
          break;
        case 'flockTakeoff':
          sound.flutter();
          break;
        case 'gameover':
          sound.cry();
          break;
        case 'respawn':
          this.input.resetAim(i);
          v.charge.cancel(s);
          v.anchorY = s.player.pos.y;
          v.fallFrom.x = s.standing.x;
          v.fallFrom.z = s.standing.z;
          v.rig.snap(s.player.pos, s.aimYaw);
          break;
        default:
          break;
      }
    }
  }

  /** Build one ledge per frame ahead of the leader (as the solo game does). */
  #pregenerate() {
    const course = this.race.course;
    const lead = Math.max(...this.race.players.map((p) => p.session.currentIndex));
    if (course.length < lead + LEDGE_VIEW.ahead + LEDGE_VIEW.pregenerateAhead) course.ensure(course.length + 1);
  }

  #losing(s, v) {
    if (s.state === 'over') return true;
    if (s.state !== 'air') return false;
    return s.cause === 'slipped' || s.cause === 'crumbled' || s.cause === 'goat' || s.player.pos.y < v.anchorY - CAMERA.fall.trigger;
  }

  /**
   * Both climbers on the ground on the same ledge would stand inside each other
   * (every jump aims at the ledge centre): draw them side by side instead,
   * across the direction to the next ledge. View only, the rules are untouched.
   */
  #sideTarget(i) {
    const [a, b] = this.race.players.map((p) => p.session);
    const grounded = (s) => s.standing && s.state !== 'air' && s.state !== 'swinging' && s.state !== 'over';
    if (!grounded(a) || !grounded(b) || a.standing !== b.standing) return 0;
    return (i === 0 ? -1 : 1) * RACE_VIEW.sideBySide;
  }

  #updatePlayer(dt, p, i) {
    const s = p.session;
    const v = this.views[i];
    const race = this.race;
    v.side += (this.#sideTarget(i) - v.side) * Math.min(1, dt * RACE_VIEW.sideEase);
    const yaw0 = s.baseYaw;
    const pos = v.drawPos;
    pos.x = s.player.pos.x - Math.cos(yaw0) * v.side; // right of the yaw direction: (-cos, 0, sin)
    pos.y = s.player.pos.y;
    pos.z = s.player.pos.z + Math.sin(yaw0) * v.side;
    const pose = v.pose;
    pose.state = s.state;
    pose.pos = pos;
    pose.yaw = s.player.yaw;
    pose.power = s.power;
    pose.vel = s.player.vel;
    pose.wind = s.wind;
    pose.cause = s.cause;
    pose.anchor = s.rope ? s.rope.anchor : null;
    pose.capOn = s.capOn;
    v.player.update(dt, pose);
    v.cap.update(s.cap);
    v.rope.update(v.player.hand, pose.anchor);
    const onGround = (s.state === 'ready' || s.state === 'charging') && p.finishTime === null;
    const charging = s.state === 'charging';
    v.arrow.update(onGround, pos, s.player.yaw, charging ? s.power : 0);
    v.streaks.update(dt, pos.x, Math.max(pos.y, v.anchorY) + EFFECTS.streaks.heightAbove, pos.z, s.wind);

    // weather where this climber is, eased like the solo game
    const k = Math.min(1, dt * WEATHER_VIEW.transitionRate);
    v.mix.rain += ((s.weather === 'rain' ? 1 : 0) - v.mix.rain) * k;
    v.mix.fog += ((s.weather === 'fog' ? 1 : 0) - v.mix.fog) * k;

    const camYaw = onGround ? s.aimYaw : v.rig.yaw;
    v.rig.update(dt, pos, camYaw, v.anchorY, this.world.cameraCylinders(), this.#losing(s, v) ? v.fallFrom : null);
    const cam = v.camera.position;
    v.rain.update(dt, cam.x, cam.y, cam.z, s.wind, v.mix.rain);
    v.rainOn = v.rain.lines.visible;

    const h = v.hudState;
    h.score = Math.min(s.currentIndex, race.goal);
    h.time = p.finishTime ?? race.time;
    h.power = charging ? s.power : 0;
    h.windStrength = Math.hypot(s.wind.x, s.wind.z);
    h.windAngle = screenAngle(s.wind, v.rig.yaw);
    if (p.finishTime !== null) h.message = TEXT.race.finished;
    else if (s.state === 'over' && p.respawnLeft > 0) h.message = TEXT.race.respawn(p.respawnLeft);
    else if (race.time < RACE_VIEW.goMessageSeconds) h.message = TEXT.race.go;
    else h.message = '';
    this.hud.update(i, h);
  }

  /** Draw each half with its own camera, weather and effects. */
  #render() {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const half = Math.floor((W - RACE_VIEW.dividerPx) / 2);
    if (this.size.w !== W || this.size.h !== H) {
      this.size.w = W;
      this.size.h = H;
      for (const v of this.views) {
        v.camera.aspect = half / H;
        v.camera.updateProjectionMatrix();
      }
    }
    this.views.forEach((v, i) => {
      // only this player's streaks and raindrops show in their half
      this.views.forEach((o, j) => {
        o.streaks.lines.visible = i === j;
        o.rain.lines.visible = i === j && o.rainOn;
      });
      const s = this.race.players[i].session;
      const pos = s.player.pos;
      this.stage.setAtmosphere(v.mix.rain, v.mix.fog, 0);
      setWetness(v.mix.rain);
      this.stage.follow(pos.x, Math.max(pos.y, v.anchorY - CAMERA.fall.followFloor), pos.z, v.camera);
      this.stage.renderView(v.camera, i === 0 ? 0 : W - half, 0, half, H);
    });
  }

  /** The texts in the current language: the HUD halves, and the result screen if it is up. */
  retranslate() {
    this.hud.retranslate();
    if (this.active && this.resultShown) this.#showResult();
  }

  #showResult() {
    this.resultShown = true;
    const race = this.race;
    const names = [raceName(0), raceName(1)];
    const lines = race.players.map((p) =>
      p.finishTime !== null
        ? TEXT.race.resultLine(names[p.id], TEXT.race.time(p.finishTime, 2))
        : TEXT.race.notFinished(names[p.id], p.session.currentIndex),
    );
    this.hud.showResult({ winner: TEXT.race.winner(names[race.winner]), lines });
  }
}
