// The frame loop and the glue between the pure rules (core/session.js), input,
// the three.js views and the HUD. Feature orchestration lives in controllers
// (src/controllers/): audio, weather, daily climb, checkpoints, ghost and the
// fall replay. The frame loop allocates nothing: views receive plain
// arguments or reused scratch objects.

import * as THREE from 'three';
import { Session } from './core/session.js';
import { Scoreboard, createBrowserStorage } from './core/scoring.js';
import { screenAngle } from './core/cameraMath.js';
import { PHYSICS } from './config.js';
import { CAMERA, EFFECTS, LEDGE_VIEW, ROCK_VIEW, SOUND, NIGHT_VIEW } from './viewConfig.js';
import { TEXT } from './strings.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { createStage } from './view/scene.js';
import { PlayerView } from './view/player.js';
import { WorldView } from './view/worldView.js';
import { CameraRig } from './view/cameraRig.js';
import { AimArrow, WindStreaks, RopeView, RainView, SnowView } from './view/effects.js';
import { zoneAt } from './core/biome.js';
import { musicTarget } from './core/music.js';
import { MUSIC } from './config.js';
import { setBiomeLook } from './view/worldView.js';
import { CapView } from './view/cap.js';
import { RocksView } from './view/rocks.js';
import { WildlifeView } from './view/wildlife.js';
import { Headlamp } from './view/headlamp.js';
import { setNightGlow } from './view/worldView.js';
import { AudioController } from './controllers/audio.js';
import { WeatherController } from './controllers/weather.js';
import { DailyController } from './controllers/daily.js';
import { CheckpointController } from './controllers/checkpoint.js';
import { GhostController } from './controllers/ghost.js';
import { ReplayController } from './controllers/replay.js';
import { landingFeedback } from './controllers/feedback.js';
import { RaceController } from './controllers/race.js';
import { ProgressStore, AchievementTracker } from './core/achievements.js';
import { sameOutfit } from './core/outfit.js';
import { outfitLook, disposeObject } from './view/outfit.js';
import { Wardrobe } from './wardrobe.js';
import { encodeChallenge, decodeChallenge, challengeResult } from './core/challenge.js';
import { ChallengeUi } from './challengeUi.js';
import { TutorialCourse, TutorialRun, TutorialStore } from './core/tutorial.js';
import { TutorialUi } from './tutorialUi.js';
import { TUTORIAL } from './config.js';
import { SettingsStore } from './core/settings.js';
import { ChargeControl } from './core/chargeControl.js';
import { Captioner } from './core/captions.js';
import { SettingsUi } from './settingsUi.js';
import { CaptionsUi } from './captionsUi.js';
import { A11Y } from './view/accessibility.js';
import { setHighContrast } from './view/worldView.js';
import { setGoatContrast } from './view/wildlife.js';
import { keyName, padName, setLanguage, language, pickLanguage } from './strings.js';
import { PhotoMode } from './core/photo.js';
import { HistoryStore, runMode, rerun } from './core/history.js';
import { HistoryUi } from './historyUi.js';
import { ClimberUi } from './climberUi.js';
import { DEFAULT_CLIMBER } from './core/climber.js';
import { STORAGE_KEY } from './config.js';
import { biomeWeights } from './core/biome.js';
import { ACHIEVEMENTS } from './config.js';
import { PhotoInput } from './photoInput.js';
import { PhotoUi } from './photoUi.js';
import { PhotoRenderer } from './view/photoRenderer.js';
import { setWetness } from './view/worldView.js';
import { PHOTO } from './config.js';
import { QUALITY } from './config.js';
import { QUALITY_VIEW } from './viewConfig.js';
import { FrameRateProbe, decideQuality, effectiveQuality, isSoftwareRenderer } from './core/quality.js';
import { ProfilesStore } from './core/profiles.js';
import { ProfilesController } from './controllers/profiles.js';

/** Standing on a ledge that has started to crumble (the music's tense layer). */
const onCrumblingLedge = (s) => Boolean(s.standing?.crumbly && s.standing.crumbleLeft !== null && !s.standing.collapsed);

export class Game {
  /**
   * @param {HTMLElement} container
   * @param {object} opts  { seed?: string } fixed seed for every run (else random per run)
   */
  constructor(container, { seed = null } = {}) {
    this.fixedSeed = seed;
    this.stage = createStage(container);
    // every store reads and writes the active profile's data (migrated on the first launch)
    const profileStore = new ProfilesStore(createBrowserStorage());
    const storage = profileStore.storage;
    // settings first: the language must be chosen before any text is put on screen
    this.settings = new SettingsStore(storage);
    setLanguage(pickLanguage(this.settings.values.language, Game.browserLanguages()));
    document.documentElement.lang = language();
    this.session = new Session({ scoreboard: new Scoreboard(storage) });
    // each climber's best is kept separately (the sturdy climber keeps the original record)
    this.scoreboards = { sturdy: this.session.scoreboard, wiry: new Scoreboard(storage, `${STORAGE_KEY}.wiry`) };
    this.input = new Input();
    this.input.attach(document.body); // whole page, so clicks on overlay screens count too
    this.hud = new Hud();
    // achievements, unlocked outfit items and the chosen outfits (saved)
    this.progress = new ProgressStore(storage);
    this.tracker = new AchievementTracker(this.progress);

    // views
    const scene = this.stage.scene;
    this.outfit = this.progress.outfit(0); // what the climber views wear now
    const look = outfitLook(this.outfit);
    this.player = new PlayerView({ palette: look.palette });
    this.world = new WorldView(scene);
    this.cameraRig = new CameraRig(this.stage.camera);
    this.arrow = new AimArrow();
    this.streaks = new WindStreaks();
    this.capView = new CapView(null, look.palette);
    this.rope = new RopeView({ color: look.rope });
    this.rain = new RainView();
    this.snow = new SnowView(); // biome particles: snowfall, summit spindrift
    this.rocks = new RocksView(scene);
    this.wildlife = new WildlifeView(scene);
    this.flightLists = [[]]; // the bird flights drawn: the live run's, or the replayed run's
    this.headlamp = new Headlamp(scene);
    this.headlamp.setColor(look.beam);
    scene.add(this.player.root, this.arrow.group, this.streaks.lines, this.capView.root, this.rope.line, this.rain.lines, this.snow.lines);

    // feature controllers
    this.audio = new AudioController(storage, this.hud);
    this.weather = new WeatherController(this.stage, this.rain, this.hud);
    this.weather.snowView = this.snow;
    this.daily = new DailyController(storage, this.hud);
    this.checkpoints = new CheckpointController(storage, this.hud, seed);
    this.ghost = new GhostController(storage, this.hud, scene, seed);
    this.replay = new ReplayController({
      hud: this.hud,
      input: this.input,
      session: () => this.session,
      camera: this.stage.camera,
      cameraYaw: () => this.cameraRig.yaw,
    });
    this.race = new RaceController({
      stage: this.stage,
      world: this.world,
      rocks: this.rocks,
      wildlife: this.wildlife,
      audio: this.audio,
      fixedSeed: seed,
      outfits: () => this.profiles.raceOutfits(), // each player's profile (or a guest)
      climbers: () => this.profiles.raceClimbers(),
      onWin: () => {
        this.#unlocked(this.tracker.raceWon());
        const race = this.race.race;
        this.history.record({
          date: Date.now(),
          seed: race.seed,
          mode: 'race',
          startIndex: 0,
          score: Math.max(...race.players.map((p) => p.session.currentIndex)),
          time: race.winTime,
          cause: 'raceWin',
          winner: race.winner,
          climber: race.players[0].session.climber,
          climber2: race.players[1].session.climber,
          jumps: race.players.reduce((n, p) => n + p.session.run.inputs.filter((i) => i.type === 'jump').length, 0),
          swings: 0,
          dodged: 0,
        });
      },
      onStart: () => this.startRace(),
      onBack: () => this.#showMenu(),
    });
    this.wardrobe = new Wardrobe(this.progress, this.tracker, {
      onChange: (p) => this.#dress(this.progress.outfit(p), p, this.settings.values.climbers[p]), // preview on the climber behind the menu
      onClose: () => this.#dress(this.progress.outfit(0), 0, this.#climber()),
    });
    this.tutorial = null; // the tutorial's progress (core/tutorial.js) while in the tutorial
    this.tutorialStore = new TutorialStore(storage);
    this.tutorialUi = new TutorialUi({
      onStart: () => this.startTutorial(),
      onRetry: () => this.#restart(),
      onLeave: () => this.#leaveTutorial(),
      onDecline: () => this.tutorialUi.showOffer(false),
    });
    this.challenge = null; // the challenge code's run this run races (decoded), or null
    this.challengeUi = new ChallengeUi(() => profileStore.active.name, {
      onAccept: (text) => this.acceptChallenge(text),
      onLeave: () => this.#leaveChallenge(),
      makeCode: (name) => {
        const s = this.session;
        return s.state === 'over' && s.run ? encodeChallenge(s.run, name, s.outfit) : null;
      },
    });
    this.session.onTick = (s) => this.replay.capture(s, this.weather.mix, this.weather.mix.night); // with the rain/fog/night shown on screen
    this.hud.onDailyStart(() => this.startDaily());
    this.hud.onCheckpointButtons({
      fromCheckpoint: () => this.startFromCheckpoint(),
      fromStart: () => {
        if (this.session.canRestart) this.#restart();
      },
    });

    this.swallowRelease = false; // the press that started a run must not also charge
    this.charge = new ChargeControl(); // hold or tap charging (the settings); remembers a press while sliding
    // settings: controls and accessibility, applied at once and kept
    this.captioner = new Captioner();
    this.captionsUi = new CaptionsUi();
    this.settingsUi = new SettingsUi(this.settings, {});
    this.settingsUi.audio = this.audio; // its Sound section
    this.lastRockWarning = -Infinity; // when the last falling rock was announced (the music's tense layer)
    // run history and lifetime statistics (kept), its screen, and replays of past runs
    this.history = new HistoryStore(storage);
    this.historyUi = new HistoryUi(this.history, { onWatch: (e) => this.watchFromHistory(e) });
    this.historyReplay = false; // the fall replay on screen came from the history
    this.climberUi = new ClimberUi(this.settings);
    this.profiles = new ProfilesController({
      store: profileStore,
      progress: this.progress,
      settings: this.settings,
      stores: () => [...Object.values(this.scoreboards), this.progress, this.daily.store, this.ghost.store, this.tutorialStore, this.history, this.audio, this.settings],
      canSwitch: () => this.session.state === 'menu' && !this.race.active && !this.replay.active && !this.photo.active && !this.wardrobe.isOpen && !this.settingsUi.isOpen && !this.historyUi.isOpen,
      onChanged: (switched) => this.#profileChanged(switched),
    });
    this.settings.onChange(() => {
      // a new climber chosen on the start screen: his look, best and ghost at once
      if (this.session.state !== 'menu' || this.race.active) return;
      this.#useClimber(this.#climber());
      this.#dress(this.progress.outfit(0), 0, this.#climber());
      this.hud.el.startBest.textContent = String(this.session.best);
      this.ghost.refreshOption();
    });
    this.runStats = { swings: 0, dodged: 0 };
    this.replay.onClosed = () => {
      if (!this.historyReplay) return;
      this.historyReplay = false;
      this.#showMenu();
      this.historyUi.open();
    };
    this.bestStung = false; // the new-best stinger plays once per run
    this.race.captionsUi = this.captionsUi; // the race shows captions too, per player
    // photo mode: a frozen moment, a free camera of its own; nothing of the game is changed
    this.photo = new PhotoMode();
    this.photoInput = new PhotoInput();
    this.photoRenderer = new PhotoRenderer(this.stage);
    this.photoCam = this.stage.camera.clone();
    this.photoFrom = null; // what the frozen moment shows: { feet, yaw, beam, wind, seed }
    this.photoUi = new PhotoUi({
      onSet: (name, value) => this.photo.set(name, value),
      onSave: () => this.#savePhoto(),
      onLeave: () => this.#leavePhoto(),
      sizeOf: (k) => this.photoRenderer.pictureSize(k),
    });
    const photoBtn = document.getElementById('photo-open');
    photoBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    photoBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      photoBtn.blur();
      this.enterPhoto();
    });
    const replayPhoto = document.getElementById('replay-photo');
    replayPhoto.addEventListener('pointerdown', (e) => e.stopPropagation());
    replayPhoto.addEventListener('click', (e) => {
      e.stopPropagation();
      replayPhoto.blur();
      this.enterPhoto();
    });
    this.replay.onPhoto = () => this.enterPhoto();
    const gear = document.getElementById('settings-hud');
    gear.addEventListener('pointerdown', (e) => e.stopPropagation());
    gear.addEventListener('click', (e) => {
      e.stopPropagation();
      gear.blur();
      this.openSettingsInGame();
    });
    this.settings.onChange((v) => this.#applySettings(v));
    this.#applySettings(this.settings.values);
    this.#autoQuality();
    this.anchorY = 0; // top of the last ledge stood on (camera stops following a fall below it)
    this.fallFrom = { x: 0, z: 0 }; // centre of the last ledge stood on (the fall view parks away from it)
    this.time = 0;
    this.clock = new THREE.Clock();
    this.pose = { state: 'ready', pos: null, yaw: 0, power: 0, vel: null, wind: null, cause: null, anchor: null, capOn: true }; // reused
    this.live = { ...this.pose }; // the live session's climber state, reused each frame
    // what #drawScene draws: the live game or a replayed moment (same shape as ReplayController.scene)
    this.liveScene = { dt: 0, index: 0, time: 0, climber: this.live, cap: null, highlight: null, streakY: 0, night: 0, beam: {}, flights: null };

    this.#showMenu();
    // the very first launch offers the tutorial (once)
    if (this.tutorialStore.shouldOffer()) {
      this.tutorialUi.showOffer(true);
      this.tutorialStore.markOffered();
    }
  }

  run() {
    this.stage.renderer.setAnimationLoop(() => {
      this.rawDt = this.clock.getDelta(); // (the unclamped frame time, for the graphics level's measurement)
      this.frame(Math.min(this.rawDt, PHYSICS.maxFrameDt));
    });
  }

  // --- starting runs -----------------------------------------------------------

  /** Start one of today's daily attempts (Daily climb button). */
  startDaily() {
    const s = this.session;
    if (s.state !== 'menu' && !s.canRestart) return;
    const attempt = this.daily.startAttempt();
    if (attempt) this.startRun(attempt);
  }

  /**
   * Continue from the checkpoint offered on the game-over screen, or (on the
   * start screen) the one stored before a reload. Not in the daily climb.
   */
  startFromCheckpoint() {
    const s = this.session;
    if (!s.canRestart) return;
    const cp = this.checkpoints.target(s.state);
    if (cp) this.startRun(null, cp);
  }

  /**
   * Paste box on the start screen: start a run against the code's run, or say
   * why the code cannot be loaded.
   */
  acceptChallenge(text) {
    if (this.session.state !== 'menu' || this.wardrobe.isOpen) return;
    const d = decodeChallenge(text);
    if (!d.ok) {
      this.challengeUi.message(TEXT.challenge.errors[d.error], true);
      return;
    }
    this.challengeUi.clearInput();
    this.startRun(null, null, d.challenge);
  }

  #challengeName(ch = this.challenge) {
    return ch.name || TEXT.challenge.anonymous;
  }

  #leaveChallenge() {
    if (!this.challenge || !this.session.canRestart) return;
    this.#showMenu();
  }

  /**
   * @param {{ key, seed, attempt }} [daily]  a daily attempt; omitted for a normal run
   * @param {{ seed, index }} [from]  continue from this checkpoint (practice run)
   * @param {object} [challenge]  a decoded challenge code: its course (and start), racing its run
   */
  /** The tutorial, from its first step (start screen button or the first-launch offer). */
  startTutorial() {
    if (this.session.state !== 'menu' || this.wardrobe.isOpen) return;
    this.tutorialUi.showOffer(false);
    this.startRun(null, null, null, new TutorialRun());
  }

  #leaveTutorial() {
    if (!this.tutorial) return;
    this.#showMenu();
  }

  /** Follow the tutorial: step completion, the hint for the device in use, a fall. */
  #tutorialFrame(s) {
    const t = this.tutorial;
    const n = t.steps.length;
    if (s.state === 'over') {
      this.tutorialUi.showFell(t.index, n, this.input.device);
      return;
    }
    const step = t.update(s);
    if (step) {
      this.hud.toast(TEXT.tutorial.stepDone, 'good');
      if (t.done) this.tutorialStore.markFinished();
    }
    if (t.done) this.tutorialUi.showDone();
    else this.tutorialUi.showStep(t.index, n, t.step.id, this.input.device);
  }

  /**
   * @param {object} [tutorial]  a TutorialRun: the tutorial's fixed course, from its current step
   */
  startRun(daily = null, from = null, challenge = null, tutorial = null) {
    const s = this.session;
    this.daily.run = daily;
    this.challenge = challenge;
    this.tutorial = tutorial;
    const outfit = this.progress.outfit(0);
    const climber = tutorial ? DEFAULT_CLIMBER : this.#climber();
    this.#useClimber(climber); // (before the ghost picks its course)
    if (tutorial) {
      // a fresh copy of the course every (re)try: crumbled ledges are back
      // (the tutorial teaches with the sturdy climber, the course it was built for)
      s.start(TUTORIAL.seed, { course: new TutorialCourse(), shared: false, startIndex: tutorial.startLedge, checkpoints: false, tutorial: true, outfit, climber: DEFAULT_CLIMBER });
      tutorial.restartStep();
    } else if (challenge) s.start(challenge.seed, { startIndex: challenge.startIndex, checkpoints: challenge.checkpoints, outfit, climber });
    else if (from) s.start(from.seed, { startIndex: from.index, outfit, climber });
    else s.start(daily ? daily.seed : this.ghost.nextSeed(), { checkpoints: !daily, outfit, climber });
    this.#dress(outfit, 0, s.climber);
    // the tutorial counts for nothing (no achievements, best, ghost, daily or checkpoint)
    this.tracker.startRun(tutorial ? null : s.startIndex > 0 ? 'practice' : daily ? 'daily' : 'solo', s.startIndex);
    // a challenge never touches the player's own checkpoint (it may be on another course)
    this.checkpoints.onRunStart({ daily: Boolean(daily) || Boolean(challenge) || Boolean(tutorial), fromCheckpoint: s.startIndex > 0 });
    this.replay.reset();
    if (tutorial) this.ghost.stop();
    else if (challenge) this.ghost.startChallenge(challenge, this.#challengeName());
    else this.ghost.onRunStart(s.seed, Boolean(from));
    this.world.showFlags = s.checkpoints; // the daily climb has no checkpoints
    this.world.reset();
    this.rocks.reset();
    this.wildlife.reset();
    this.input.resetAim();
    this.bestStung = false;
    this.runStats = { swings: 0, dodged: 0 };
    this.charge.cancel(s);
    this.captioner.reset();
    this.captionsUi.clear();
    this.anchorY = s.player.pos.y;
    this.fallFrom.x = s.standing.x;
    this.fallFrom.z = s.standing.z;
    // the run label as a function: it is written again in another language
    if (tutorial) {
      this.runLabel = () => TEXT.tutorial.label;
    } else if (challenge) {
      this.runLabel = () => {
        const kind = challenge.kind === 'checkpoint' ? TEXT.challenge.kinds.checkpoint(challenge.startIndex) : TEXT.challenge.kinds[challenge.kind];
        return TEXT.challenge.hudLabel(this.#challengeName(), challenge.score) + kind;
      };
      this.hud.toast(TEXT.challenge.started(this.#challengeName(), challenge.score), 'good');
    } else {
      const seed = s.seed;
      this.runLabel = () => (daily ? this.daily.hudLabel() : TEXT.seed(seed) + (from ? TEXT.checkpoint.hudTag(from.index) : ''));
    }
    this.hud.showPlaying(this.runLabel());
    // the biome look of where the run starts, and its title card if that is past the crags
    this.weather.snapBiome(s.startIndex);
    const zone = zoneAt(s.startIndex);
    if (zone !== zoneAt(0)) this.hud.showZoneCard(zone);
    else this.hud.hideZoneCard();
    this.world.update(0, s.course, s.currentIndex, 0);
    this.cameraRig.snap(s.player.pos, s.aimYaw);
  }

  /**
   * Dress the climber views (climber, loose cap, rope, headlamp beam) in
   * `outfit`; the models are rebuilt only when it changes.
   */
  #dress(outfit, player = 0, build = this.build ?? DEFAULT_CLIMBER) {
    if (sameOutfit(outfit, this.outfit) && build === this.build) return;
    this.outfit = { ...outfit };
    this.build = build;
    const look = outfitLook(outfit, player);
    const scene = this.stage.scene;
    const visible = this.player.root.visible;
    scene.remove(this.player.root, this.capView.root);
    disposeObject(this.player.root);
    disposeObject(this.capView.root);
    this.player = new PlayerView({ palette: look.palette, build });
    this.player.root.visible = visible;
    this.capView = new CapView(null, look.palette);
    scene.add(this.player.root, this.capView.root);
    this.rope.setColor(look.rope);
    this.headlamp.setColor(look.beam);
  }

  /** The chosen climber of the solo game (and race player 1). */
  #climber() {
    return this.settings.values.climbers[0];
  }

  /** Play as `id`: his best score, his ghosts, his sounds and the HUD badge. */
  #useClimber(id) {
    this.session.scoreboard = this.scoreboards[id] ?? this.scoreboards[DEFAULT_CLIMBER];
    this.ghost.climber = id;
    this.audio.sound.setVoice(id);
    this.climberUi?.setBadge(id);
  }

  /** Announce achievements just unlocked (banner) and refresh the wardrobe button. */
  #unlocked(list) {
    for (const a of list) {
      const item = TEXT.items[a.reward[0]][a.reward[1]];
      this.hud.announce(TEXT.wardrobe.unlocked(TEXT.achievements[a.id].name, item));
    }
    if (list.length) this.wardrobe.refreshButton();
  }

  /** Two-player split-screen race (start-screen button). */
  startRace() {
    if (this.session.state !== 'menu' || this.race.active || this.wardrobe.isOpen) return;
    this.tracker.startRun('race');
    // the race (to ledge 30) is in the crags: their look, no biome particles
    this.weather.snapBiome(0);
    const crags = { crags: 1, snow: 0, summit: 0 };
    this.stage.setBiome(crags);
    setBiomeLook(crags);
    this.snow.lines.visible = false;
    this.daily.run = null;
    this.ghost.stop();
    this.ghost.hide();
    this.hud.showRace();
    this.headlamp.update(this.session.player.pos, 0, {}, 0, false);
    for (const o of this.#soloObjects()) o.visible = false;
    this.input.drainEvents();
    this.race.start();
  }

  /** Scene objects of the solo climber (hidden during the race). */
  #soloObjects() {
    return [this.player.root, this.capView.root, this.rope.line, this.arrow.group, this.streaks.lines, this.rain.lines];
  }

  /** Main input during the race: Escape leaves, Enter races again from the result, M mutes. */
  #raceFrame(dt) {
    this.input.update(dt);
    for (const e of this.input.drainEvents()) {
      if (e.type === 'back') this.race.exit();
      else if (e.type === 'confirm') this.race.confirm();
      else if (e.type === 'toggleMute') this.audio.toggleMute();
    }
    if (this.race.active) this.race.frame(dt);
  }

  /**
   * Debug / automated play-testing helper (window.__bote.autoJump()): solve
   * and perform a jump to the next ledge. Returns the solution or null.
   */
  autoJump() {
    const s = this.session;
    if (s.state !== 'ready' && s.state !== 'charging') return null;
    const sol = s.solveNextJump();
    if (sol) s.jump(sol.power, sol.aimOffset);
    return sol;
  }

  #showMenu() {
    // Preview course behind the title screen.
    this.player.root.visible = this.streaks.lines.visible = true; // back from a race
    this.input.resetAim();
    this.tracker.startRun(null);
    this.#useClimber(this.#climber());
    this.#dress(this.progress.outfit(0), 0, this.#climber());
    this.wardrobe.refreshButton();
    this.daily.run = null;
    this.challenge = null;
    this.tutorial = null;
    this.tutorialUi.hide();
    this.tutorialUi.setStartButton(this.tutorialStore.finished);
    this.hud.hideZoneCard();
    this.ghost.stop();
    this.world.showFlags = true;
    this.world.reset();
    this.rocks.reset();
    this.wildlife.reset();
    if (this.fixedSeed) this.session.showMenu(this.fixedSeed);
    else this.session.showMenu();
    this.world.update(0, this.session.course, 0, 0);
    this.cameraRig.snap(this.session.player.pos, this.session.aimYaw);
    this.hud.showStart(this.session.best);
    this.checkpoints.showContinue();
    this.ghost.refreshOption();
    this.daily.refresh();
  }

  /** After a daily attempt, go back to the start screen instead of burning another attempt. */
  #restart() {
    if (this.tutorial) {
      if (this.tutorial.done) this.#showMenu();
      else this.startRun(null, null, null, this.tutorial); // retry the current step, not the whole tutorial
      return;
    }
    if (this.daily.run) this.#showMenu();
    else if (this.challenge) this.startRun(null, null, this.challenge); // try the challenge again
    else this.startRun();
  }

  // --- input and session events ------------------------------------------------

  #handleInput() {
    const s = this.session;
    if (this.historyUi.isOpen) {
      // the run history is a screen of its own: Escape (or B) goes back
      for (const e of this.input.drainEvents()) {
        if (e.type === 'back') this.historyUi.back();
        else if (e.type === 'toggleMute') this.audio.toggleMute();
      }
      return;
    }
    if (this.settingsUi.isOpen) {
      // the settings are a screen of their own: Escape cancels a remap or closes them
      for (const e of this.input.drainEvents()) {
        if (e.type === 'back') this.settingsUi.back();
        else if (e.type === 'toggleMute') this.audio.toggleMute();
      }
      return;
    }
    if (this.profiles.ui?.isOpen) {
      for (const e of this.input.drainEvents()) if (e.type === 'back') this.profiles.ui.back();
      return;
    }
    if (this.wardrobe.isOpen) {
      // the wardrobe is a screen of its own: Escape closes it, nothing starts a run
      for (const e of this.input.drainEvents()) {
        if (e.type === 'back') this.wardrobe.close();
        else if (e.type === 'toggleMute') this.audio.toggleMute();
      }
      return;
    }
    if (this.tutorialUi.offerOpen) {
      // the first-launch offer: Space / Enter / click starts the tutorial, Escape declines
      for (const e of this.input.drainEvents()) {
        if (e.type === 'press' || e.type === 'confirm') {
          this.swallowRelease = e.type === 'press';
          this.startTutorial();
        } else if (e.type === 'back') this.tutorialUi.showOffer(false);
      }
      return;
    }
    for (const e of this.input.drainEvents()) {
      if (this.tutorial && e.type === 'back') {
        this.#leaveTutorial();
        return;
      }
      if (this.tutorial?.done && (e.type === 'press' || e.type === 'confirm')) {
        this.swallowRelease = e.type === 'press';
        this.#leaveTutorial();
        return;
      }
      if (this.tutorial && (e.type === 'checkpoint' || e.type === 'toggleGhost')) continue;
      if (e.type === 'photo') {
        if (this.enterPhoto()) return; // frozen from here: the rest waits
        continue;
      }
      if (e.type === 'press' || e.type === 'confirm') {
        if (s.canRestart) {
          this.swallowRelease = e.type === 'press';
          if (s.state === 'over') this.#restart();
          else this.startRun();
        } else if (e.type === 'press') {
          this.charge.press(s);
        }
      } else if (e.type === 'release') {
        if (this.swallowRelease) this.swallowRelease = false;
        else this.charge.release(s);
      } else if (e.type === 'cancel') {
        // focus lost: drop the charge, never jump
        this.swallowRelease = false;
        this.charge.cancel(s);
      } else if (e.type === 'restart') {
        if (s.state !== 'menu' && (s.state !== 'over' || s.canRestart)) this.#restart();
      } else if (e.type === 'checkpoint') {
        if (s.state === 'over' || s.state === 'menu') this.startFromCheckpoint();
      } else if (e.type === 'back') {
        if (s.state === 'over') this.#leaveChallenge();
      } else if (e.type === 'toggleMute') {
        this.audio.toggleMute();
      } else if (e.type === 'toggleGhost') {
        if (s.state === 'menu' || s.state === 'over') this.ghost.toggle();
      }
    }
  }

  // --- photo mode ----------------------------------------------------------------

  /** Freeze the climb (or the fall replay) and take pictures with a free camera. */
  enterPhoto() {
    const s = this.session;
    if (this.photo.active || this.race.active || this.settingsUi.isOpen || this.wardrobe.isOpen) return false;
    let feet;
    let atmosphere;
    if (this.replay.active) {
      const v = this.replay.scene;
      if (!v.climber) return false;
      feet = v.climber.pos;
      atmosphere = { rain: v.rain, fog: v.fog, night: v.night };
      this.photoFrom = { feet: { ...feet }, yaw: v.climber.yaw, beam: { ...v.beam }, wind: { ...(v.wind ?? { x: 0, z: 0 }) }, seed: s.seed };
    } else {
      if (s.state === 'menu' || s.state === 'over') return false;
      feet = s.player.pos;
      atmosphere = { ...this.weather.mix };
      this.photoFrom = { feet: { ...feet }, yaw: s.player.yaw, beam: { ...this.liveScene.beam }, wind: { ...s.wind }, seed: s.seed };
    }
    const cam = this.stage.camera;
    const dir = cam.getWorldDirection(new THREE.Vector3());
    const target = { x: feet.x, y: feet.y + PHOTO.targetHeight, z: feet.z };
    this.photo.enter(
      { pos: { x: cam.position.x, y: cam.position.y, z: cam.position.z }, yaw: Math.atan2(dir.x, dir.z), pitch: Math.asin(Math.max(-1, Math.min(1, dir.y))) },
      target,
      atmosphere,
      cam.fov,
      this.world.cameraCylinders(),
    );
    // the game hears nothing while the picture is taken (and no held key turns into a jump later)
    this.input.clearHeld();
    this.input.drainEvents();
    this.photoInput.device = this.input.device;
    this.photoInput.attach(document.body);
    document.body.classList.add('photo-mode');
    this.photoUi.open(this.photo.shot, this.input.device);
    return true;
  }

  #leavePhoto() {
    if (!this.photo.active) return;
    this.photo.leave();
    this.photoInput.detach();
    this.photoUi.close();
    document.body.classList.remove('photo-mode');
    this.input.clearHeld();
    this.input.drainEvents();
    this.photoFrom = null;
    // the next frame draws the game exactly as it was: its camera, views and weather were never touched
  }

  #savePhoto() {
    const shot = this.photo.shot;
    this.#placePhotoCamera();
    const pic = this.photoRenderer.capture(this.photoCam, shot, this.photo.focus, shot.size);
    this.lastPhoto = { width: pic.width, height: pic.height, url: pic.url };
    const a = document.createElement('a');
    a.href = pic.url;
    a.download = TEXT.photo.filename(this.photoFrom?.seed ?? 'photo');
    a.click();
    this.photoUi.message(TEXT.photo.saved(pic.width, pic.height));
  }

  #placePhotoCamera() {
    const c = this.photo.cam;
    const cam = this.photoCam;
    cam.position.set(c.pos.x, c.pos.y, c.pos.z);
    cam.rotation.set(c.pitch, c.yaw + Math.PI, this.photo.shot.roll, 'YXZ'); // three looks down -z; yaw 0 looks along +z
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    if (cam.fov !== this.photo.shot.fov || cam.aspect !== aspect) {
      cam.fov = this.photo.shot.fov;
      cam.aspect = aspect;
      cam.updateProjectionMatrix();
    }
  }

  #photoFrame(dt) {
    this.input.drainEvents(); // (keys are captured by the photo controls; drop anything else)
    this.photoInput.readPads(typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : null);
    for (const e of this.photoInput.drainEvents()) {
      if (e === 'leave') {
        this.#leavePhoto();
        return;
      }
      if (e === 'save') this.#savePhoto();
    }
    this.photoUi.setDevice(this.photoInput.device);
    this.photo.move(this.photoInput.sample(dt), dt, this.world.cameraCylinders());
    this.#placePhotoCamera();
    // the shot's own time of day and weather (shown only: the run's weather is untouched)
    const shot = this.photo.shot;
    const from = this.photoFrom;
    this.stage.setAtmosphere(shot.rain, shot.fog, shot.night);
    setWetness(shot.rain);
    setNightGlow(shot.night);
    this.rocks.setNight(shot.night);
    this.headlamp.update(from.feet, from.yaw, from.beam, shot.night);
    const cp = this.photoCam.position;
    this.rain.update(0, cp.x, cp.y, cp.z, from.wind, shot.rain);
    const t = this.photo.target;
    this.stage.follow(t.x, t.y, t.z, this.photoCam);
    this.photoRenderer.render(this.photoCam, shot, this.photo.focus);
  }

  /** The browser's preferred languages (for the first start in the right language). */
  static browserLanguages() {
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    return nav ? (nav.languages?.length ? [...nav.languages] : [nav.language]) : [];
  }

  /**
   * Every text on screen in the new language, at once: the run, the replay,
   * photo mode and every screen stay exactly where they are.
   */
  #retranslate() {
    document.documentElement.lang = language();
    this.hud.retranslate();
    this.wardrobe.retranslate();
    this.historyUi.retranslate();
    this.climberUi?.render();
    if (this.session.state !== 'menu') this.climberUi?.setBadge(this.session.climber);
    this.challengeUi.retranslate();
    this.tutorialUi.retranslate();
    this.tutorialUi.setStartButton(this.tutorialStore.finished);
    this.race.retranslate();
    this.settingsUi.retranslate();
    this.photoUi.retranslate();
    this.profiles.retranslate();
    if (this.photo.active) this.photoUi.open(this.photo.shot, this.photoInput.device);
    this.captionsUi.clear();
    this.audio.refreshHud();
    this.ghost.refreshOption();
    this.daily.refresh();
    if (this.session.state === 'menu') this.checkpoints.showContinue();
    else if (this.runLabel) this.hud.setRunLabel(this.runLabel());
  }

  /**
   * The fall replay of a run from the history: the run is played again, tick
   * for tick, from its code into the session (which then stands where it
   * ended), and the normal "watch the fall" opens on it; closing it returns to
   * the history. False if the code cannot be read (another game version).
   */
  watchFromHistory(entry) {
    const d = entry.code ? decodeChallenge(entry.code) : null;
    if (!d?.ok) return false;
    const s = this.session;
    this.historyUi.close();
    this.ghost.stop();
    this.replay.reset();
    const mix = { rain: 0, fog: 0, snow: 0, summit: 0 };
    const weights = {};
    const live = s.onTick;
    s.onTick = (x) => {
      // the weather and biome look of each moment, as the run showed them
      mix.rain = x.weather === 'rain' ? 1 : 0;
      mix.fog = x.weather === 'fog' ? 1 : 0;
      biomeWeights(x.currentIndex, weights);
      mix.snow = weights.snow;
      mix.summit = weights.summit;
      this.replay.capture(x, mix, x.night);
    };
    rerun(s, d.challenge);
    s.onTick = live;
    s.drainEvents(); // (nothing of the run happens again: no sounds, toasts or achievements)
    this.world.reset();
    this.rocks.reset();
    this.wildlife.reset();
    this.#dress(s.outfit ?? this.progress.outfit(0), 0, s.climber);
    this.hud.showRace(); // (the HUD and the start screen out of the way)
    this.historyReplay = true;
    this.replay.open();
    if (!this.replay.active) {
      this.historyReplay = false;
      this.#showMenu();
      this.historyUi.open();
    }
    return true;
  }

  /** Settings during a climb: the climb waits (nothing is stepped) until they close. */
  openSettingsInGame() {
    const s = this.session;
    if (this.settingsUi.isOpen || this.photo.active || this.race.active || this.replay.active || s.state === 'menu') return false;
    this.input.clearHeld();
    this.input.drainEvents(); // (no held key turns into a jump later)
    this.settingsUi.open(true);
    return true;
  }

  /** What the music should follow now (core/music.js musicTarget). */
  #musicState() {
    const rockComing = this.time - this.lastRockWarning < MUSIC.tensionHold;
    if (this.race.active) {
      const race = this.race.race;
      if (race.finished) return { screen: 'menu' }; // the result screen: the calm theme
      const ps = race.players.map((p) => p.session);
      const charging = ps.filter((s) => s.state === 'charging');
      return {
        screen: 'play',
        charging: charging.length > 0,
        power: Math.max(0, ...charging.map((s) => s.power)),
        height: Math.max(...ps.map((s) => s.currentIndex)),
        crumbling: ps.some((s) => onCrumblingLedge(s)),
        rockComing,
        night: 0,
        zone: zoneAt(0),
      };
    }
    const s = this.session;
    if (s.state === 'menu') return { screen: 'menu' };
    if (s.state === 'over' || this.replay.active) return { screen: 'over' };
    return {
      screen: 'play',
      charging: s.state === 'charging',
      power: s.power,
      height: s.currentIndex,
      crumbling: onCrumblingLedge(s),
      rockComing,
      night: this.weather.mix.night,
      zone: zoneAt(s.currentIndex),
    };
  }

  /** A profile renamed, or (switched) another one active: its stores are already reloaded. */
  #profileChanged(switched) {
    this.challengeUi.refreshName();
    this.race.retranslate(); // the race players' names
    if (!switched) return;
    this.tutorialUi.showOffer(false); // the first-launch offer was for the profile before
    this.#showMenu();
    this.#autoQuality();
  }

  /** Apply the settings now (every change): controls, charge mode, accessibility. */
  #applySettings(v) {
    const lang = pickLanguage(v.language, Game.browserLanguages());
    if (lang !== language()) {
      setLanguage(lang);
      this.#retranslate();
    }
    this.input.setKeymap(v.keys);
    this.input.setPadMap(v.pad);
    this.charge.setMode(v.chargeMode);
    this.race.applySettings(v);
    // the graphics level (presentation only; applies at once, mid-run too)
    const q = QUALITY_VIEW[effectiveQuality({ quality: v.quality, source: v.qualitySource })];
    this.stage.setQuality(q);
    for (const p of [this.streaks, this.rain, this.snow]) p.setQuality(q.particles);
    this.race.setParticles(q.particles);
    this.photoRenderer.dof = q.dof;
    A11Y.reducedMotion = v.reducedMotion;
    A11Y.highContrast = v.highContrast;
    setHighContrast(v.highContrast);
    this.rocks.setHighContrast(v.highContrast);
    setGoatContrast(v.highContrast);
    this.captionsUi.enabled = v.captions;
    if (!v.captions) this.captionsUi.clear();
    const body = document.body.classList;
    body.toggle('reduced-motion', v.reducedMotion);
    body.toggle('large-text', v.largeText);
    body.toggle('high-contrast', v.highContrast);
    // the tutorial's hints name the keys and buttons in use, and explain tap mode
    this.tutorialUi.setControls(
      { charge: keyName(v.keys.charge[0]), left: keyName(v.keys.left[0]), right: keyName(v.keys.right[0]) },
      { charge: padName(v.pad.charge) },
      v.chargeMode === 'tap',
    );
  }

  /**
   * The automatic graphics level (first launch, nothing picked): Low at once
   * on a software renderer, otherwise the first seconds of play are measured.
   */
  #autoQuality() {
    this.qualityProbe = null;
    const v = this.settings.values;
    if (v.qualitySource) return; // picked, or decided on an earlier launch
    const info = this.stage.rendererInfo();
    const d = decideQuality({ quality: v.quality, source: v.qualitySource }, { software: isSoftwareRenderer(info.name, info.noHardware) });
    if (d) this.settings.setAutoQuality(d.quality);
    else this.qualityProbe = new FrameRateProbe(QUALITY);
  }

  /** One frame of play for the frame-rate measurement; decides when it is done. */
  #probeQuality(dt) {
    const probe = this.qualityProbe;
    if (this.settings.values.qualitySource) return void (this.qualityProbe = null); // picked meanwhile
    probe.feed(dt);
    if (!probe.done) return;
    this.qualityProbe = null;
    const v = this.settings.values;
    const d = decideQuality({ quality: v.quality, source: v.qualitySource }, { fps: probe.fps });
    if (d) this.settings.setAutoQuality(d.quality);
  }

  #handleEvents() {
    const s = this.session;
    const sound = this.audio.sound;
    for (const e of s.drainEvents()) {
      if (this.tutorial) this.tutorial.observe(e);
      const caption = this.captionsUi.enabled ? this.captioner.next(e, s, s.time) : null;
      if (caption) this.captionsUi.show(caption);
      this.#unlocked(this.tracker.handle(e));
      switch (e.type) {
        case 'land': {
          if (s.newBest && !this.bestStung && !s.practice) {
            this.bestStung = true;
            this.audio.music.sting('best'); // a bright sting the first time this run beats the best
          }
          // everything from the event: several ticks may have run, he may already have slipped off
          this.player.land(e.impact);
          this.input.resetAim();
          this.anchorY = e.top;
          this.fallFrom.x = e.ledgeX;
          this.fallFrom.z = e.ledgeZ;
          const fb = landingFeedback(e);
          sound.land(fb.sound, e.impact);
          if (fb.toast) this.hud.toast(fb.toast.text, fb.toast.kind);
          break;
        }
        case 'jump':
          sound.jump(e.power);
          break;
        case 'hook':
          sound.hook();
          this.runStats.swings++;
          break;
        case 'rockPassed':
          if (e.distance <= ACHIEVEMENTS.dodgeRange) this.runStats.dodged++;
          break;
        case 'collapse':
          sound.collapse();
          break;
        case 'checkpoint':
          this.hud.toast(TEXT.checkpoint.reached(e.index), 'good');
          break;
        case 'rockWarning': {
          this.lastRockWarning = this.time;
          // the crumbling above, louder the closer it is
          const d = Math.hypot(e.x - s.player.pos.x, e.y - s.player.pos.y, e.z - s.player.pos.z);
          sound.rockWarning(Math.max(0, 1 - d / ROCK_VIEW.soundRange));
          break;
        }
        case 'goatBump':
          sound.bleat();
          sound.land('normal', SOUND.rockHit.impact);
          this.hud.toast(TEXT.toasts.goat, 'bad');
          break;
        case 'zone':
          this.hud.showZoneCard(e.zone); // first time in this zone this run
          break;
        case 'flockTakeoff':
          sound.flutter();
          break;
        case 'birdPush':
          this.hud.toast(TEXT.toasts.birdPush, 'warn');
          break;
        case 'rockHit':
          sound.land('normal', SOUND.rockHit.impact);
          this.hud.toast(e.where === 'air' ? TEXT.toasts.rockAir : TEXT.toasts.rockLedge, 'bad');
          break;
        case 'capOff':
          if (e.reason !== 'goat') this.hud.toast(TEXT.toasts.capOff, 'warn'); // the goat's own message says it all
          break;
        case 'capLanded':
          if (e.ledgeIndex !== null && e.ledgeIndex > e.climberIndex) this.hud.toast(TEXT.toasts.capLandedAhead, 'good');
          break;
        case 'capPickup':
          this.hud.toast(TEXT.toasts.capPickup, 'good');
          break;
        case 'crumbleStart':
          this.hud.toast(TEXT.toasts.crumbling, 'warn');
          break;
        case 'fall':
          if (e.cause === 'slipped') this.hud.toast(TEXT.toasts.slipped, 'bad');
          break;
        case 'gameover':
          this.#gameOver(e);
          break;
        default:
          break;
      }
    }
  }

  #gameOver(e) {
    const s = this.session;
    this.audio.sound.cry();
    this.audio.music.sting('over'); // a falling phrase, on the beat
    if (this.tutorial) return; // no score screen: the tutorial panel offers to retry the step
    this.history.record({
      date: Date.now(),
      seed: s.seed,
      mode: runMode({ challenge: Boolean(this.challenge), daily: Boolean(this.daily.run), startIndex: s.startIndex }),
      startIndex: s.startIndex,
      score: s.score,
      time: s.run.ticks * PHYSICS.dt,
      cause: s.cause ?? 'unknown',
      jumps: s.run.inputs.filter((i) => i.type === 'jump').length,
      swings: this.runStats.swings,
      dodged: this.runStats.dodged,
      code: encodeChallenge(s.run, '', s.outfit), // its replay: the course and every input
      climber: s.climber,
    });
    const ghostSaved = this.ghost.offer(s.run);
    const ch = this.challenge;
    if (!this.daily.run && !ch) this.checkpoints.onGameOver(s);
    let challenge = null;
    if (ch) {
      const r = challengeResult(s.run, ch);
      const name = this.#challengeName();
      const score = s.score;
      // a function: the game-over screen can be shown again in another language
      const text = () => (r.beat ? TEXT.challenge.beat(name, ch.score) : r.tie ? TEXT.challenge.tie(name, ch.score) : TEXT.challenge.lost(name, ch.score, score));
      challenge = { text, beat: r.beat };
    }
    this.challengeUi.showOver({ canShare: s.run.inputs.some((i) => i.type === 'jump'), inChallenge: Boolean(ch) });
    this.hud.showOver({
      cause: e.cause,
      score: e.score,
      best: e.best,
      newBest: s.newBest,
      ghostSaved,
      capKept: e.capOn,
      daily: this.daily.finish(e.score),
      checkpoint: this.daily.run || ch ? null : (this.checkpoints.offered?.index ?? null),
      practiceFrom: s.practice && !ch ? s.startIndex : null,
      canWatch: this.replay.canWatch,
      challenge,
    });
  }

  // --- drawing -----------------------------------------------------------------

  /**
   * Course generation (with its jump and rope proofs) costs a few ms per ledge,
   * so build one ledge per frame ahead of need instead of several at once on landing.
   */
  #pregenerate(session) {
    const course = session.course;
    const want = session.currentIndex + LEDGE_VIEW.ahead + LEDGE_VIEW.pregenerateAhead;
    if (course && course.length < want) course.ensure(course.length + 1);
  }

  /** The run is being lost: a slip, a collapse, a deep fall after a miss, or game over. */
  #losing(s) {
    if (s.state === 'over') return true;
    if (s.state !== 'air') return false;
    return s.cause === 'slipped' || s.cause === 'crumbled' || s.cause === 'goat' || s.player.pos.y < this.anchorY - CAMERA.fall.trigger;
  }

  /**
   * Pose and draw the climber, his rope and a knocked-off cap from a state
   * ({ state, pos, yaw, power, vel, wind, cause, anchor, capOn }): the live
   * session or a replay snapshot.
   */
  #drawClimber(dt, src, cap) {
    const pose = this.pose;
    pose.state = src.state;
    pose.pos = src.pos;
    pose.yaw = src.yaw;
    pose.power = src.power;
    pose.vel = src.vel;
    pose.wind = src.wind;
    pose.cause = src.cause;
    pose.anchor = src.anchor;
    pose.capOn = src.capOn;
    this.player.update(dt, pose);
    this.capView.update(cap);
    this.rope.update(this.player.hand, src.anchor);
  }

  /**
   * Update the 3D scene for one moment, live or replayed: ledges (by time),
   * the climber with his rope and cap, the aim arrow and the wind streaks.
   * @param {object} v  { dt, index, time, climber, cap, highlight, streakY, night, beam }
   */
  #drawScene(v) {
    const c = v.climber;
    // time of day: the headlamp along his aim, and what still shows in the dark
    this.headlamp.update(c.pos, c.yaw, v.beam, v.night);
    setNightGlow(v.night);
    this.rocks.setNight(v.night);
    this.streaks.brightness = this.rain.brightness = 1 - NIGHT_VIEW.streakDim * v.night;
    this.world.update(v.dt, this.session.course, v.index, v.time);
    this.world.highlightAnchor(v.highlight);
    this.rocks.update(this.session.course, v.index, v.time);
    this.flightLists[0] = v.flights ?? this.flightLists[0];
    this.wildlife.update(this.session.course, v.index, v.time, this.flightLists);
    this.#drawClimber(v.dt, c, v.cap);
    const onGround = c.state === 'ready' || c.state === 'charging';
    this.arrow.update(onGround, c.pos, c.yaw, c.state === 'charging' ? c.power : 0);
    this.streaks.update(v.dt, c.pos.x, v.streakY + EFFECTS.streaks.heightAbove, c.pos.z, c.wind);
  }

  frame(dt) {
    this.time += dt;
    this.audio.updateMusic(musicTarget(this.#musicState()));
    this.hud.tickAnnouncements(dt);
    this.captionsUi.tick(dt);
    this.settingsUi.tick();
    if (this.photo.active) return this.#photoFrame(dt);
    if (this.replay.active) return this.#replayFrame(dt);
    if (this.race.active) return this.#raceFrame(dt);
    const s = this.session;
    if (s.state === 'menu') this.daily.tick(dt);

    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : null;
    this.input.readPads(pads);
    this.historyUi.tick(pads);
    this.input.update(dt);
    this.#handleInput();
    if (this.photo.active) return; // photo mode began: nothing moves from this moment on
    if (this.settingsUi.isOpen && s.state !== 'menu') {
      this.stage.render(); // settings during a climb: everything waits, as it was
      return;
    }
    if (s.state !== 'menu' && s.outfit) this.#dress(s.outfit, 0, s.climber); // back from watching the fall
    if (s.state === 'ready' || s.state === 'charging') s.setAimOffset(this.input.aim);
    if (s.state !== 'menu') this.charge.update(s, this.input.held); // the rope grip, and a charge pressed while sliding
    s.update(dt);
    if (this.qualityProbe && s.state !== 'menu' && s.state !== 'over' && !document.hidden) this.#probeQuality(this.rawDt ?? dt); // (a hidden tab's slowed frames say nothing)
    this.#handleEvents();
    if (this.tutorial && s.state !== 'menu') this.#tutorialFrame(s);
    if (s.state === 'over') {
      this.hud.setRestartReady(s.canRestart);
      s.course.setTime(s.viewTime); // the simulation stopped; things in motion keep moving on screen
    }

    const onGround = s.state === 'ready' || s.state === 'charging';
    const charging = s.state === 'charging';
    const wind = s.wind;
    const pos = s.player.pos;
    const menu = s.state === 'menu';

    this.#pregenerate(s);
    if (this.ghost.runner) this.#pregenerate(this.ghost.runner.session);
    const live = this.live;
    live.state = menu ? 'ready' : s.state;
    live.pos = pos;
    live.yaw = s.player.yaw;
    live.power = s.power;
    live.vel = s.player.vel;
    live.wind = wind;
    live.cause = s.cause;
    live.anchor = s.rope ? s.rope.anchor : null;
    live.capOn = s.capOn;
    const v = this.liveScene;
    v.dt = dt;
    v.index = s.currentIndex;
    v.time = menu ? 0 : s.viewTime;
    v.cap = menu ? null : s.cap;
    v.highlight = s.anchorInReach;
    v.streakY = Math.max(pos.y, this.anchorY);
    v.night = this.weather.mix.night;
    v.flights = s.flights;
    s.beam(v.beam);
    this.#drawScene(v);
    this.ghost.update(dt, s, v.night);

    let camYaw = onGround ? s.aimYaw : this.cameraRig.yaw;
    if (menu) camYaw = s.aimYaw + (A11Y.reducedMotion ? 0 : Math.sin(this.time * CAMERA.menuSwaySpeed) * CAMERA.menuSwayAmplitude);
    this.cameraRig.update(dt, pos, camYaw, this.anchorY, this.world.cameraCylinders(), this.#losing(s) ? this.fallFrom : null);
    this.stage.follow(pos.x, Math.max(pos.y, this.anchorY - CAMERA.fall.followFloor), pos.z);

    this.weather.updateLive(dt, s);
    this.hud.setZone(zoneAt(s.state === 'menu' ? 0 : s.currentIndex));
    this.hud.setLamp(!menu && v.night > NIGHT_VIEW.lampHudFrom, s.battery, v.beam.low > 0);
    this.hud.update(dt, s.score, s.best, charging ? s.power : 0, charging, Math.hypot(wind.x, wind.z), screenAngle(wind, this.cameraRig.yaw));
    this.audio.updateLive(s, this.cameraRig.yaw);
    this.stage.render();
  }

  /** "Watch the fall": the replay controller supplies the moment, drawn through the same pipeline. */
  #replayFrame(dt) {
    const v = this.replay.advance(dt);
    if (!v) return; // closed: the live game draws from the next frame
    if (v.outfit) this.#dress(v.outfit, 0, v.build ?? DEFAULT_CLIMBER); // the run's outfit and climber
    this.#drawScene(v);
    this.ghost.hide();
    this.replay.placeCamera(v, this.world.rockCylinders());
    const pos = v.climber.pos;
    this.stage.follow(pos.x, Math.max(pos.y, this.replay.focusFloor), pos.z);
    // the weather and time of day exactly as they looked at that moment (no fading from the game-over screen)
    this.weather.show(v.dt, v.rain, v.fog, v.wind, v.night, v.snow ?? 0, v.summit ?? 0);
    this.hud.setWeather(v.weather, null);
    this.replay.showControls();
    this.audio.updateReplay(v.wind, v.angle + Math.PI);
    this.stage.render();
  }
}
