// DOM overlay: score / best, power bar, wind indicator, toasts, and the
// start and game-over screens. Pure presentation; the game tells it what to
// show. All text comes from src/strings.js.

import { TEXT } from './strings.js';
import { WORLD } from './config.js';
import { HUD, SOUND, REPLAY, BIOME_VIEW } from './viewConfig.js';

const RAD_TO_DEG = 180 / Math.PI;

/** Small line icons for the weather readout (stroke uses the HUD ink colour). */
const WEATHER_ICONS = {
  clear:
    '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="7"/><path d="M20 4v5M20 31v5M4 20h5M31 20h5M8.7 8.7l3.5 3.5M27.8 27.8l3.5 3.5M8.7 31.3l3.5-3.5M27.8 12.2l3.5-3.5"/></svg>',
  rain: '<svg viewBox="0 0 40 40"><path d="M11 24h18a7 7 0 0 0 0-14 9 9 0 0 0-17 2 6 6 0 0 0-1 12z"/><path d="M14 29l-2 5M21 29l-2 5M28 29l-2 5"/></svg>',
  fog: '<svg viewBox="0 0 40 40"><path d="M6 13h28M10 20h24M6 27h28M12 34h18"/></svg>',
};

/** Fill every [data-text] / [data-html] element from TEXT. */
function renderStaticText(doc) {
  for (const el of doc.querySelectorAll('[data-text]')) el.textContent = TEXT[el.dataset.text];
  for (const el of doc.querySelectorAll('[data-html]')) el.innerHTML = TEXT[el.dataset.html];
  const list = doc.getElementById('controls');
  list.innerHTML = TEXT.controls.map((line) => `<li>${line}</li>`).join('');
  doc.getElementById('wind').title = TEXT.windTitle;
  doc.getElementById('power').setAttribute('aria-label', TEXT.powerLabel);
  for (const el of doc.querySelectorAll('[data-text-sound]')) el.textContent = TEXT.sound[el.dataset.textSound];
  for (const el of doc.querySelectorAll('[data-text-checkpoint]')) el.textContent = TEXT.checkpoint[el.dataset.textCheckpoint];
  for (const el of doc.querySelectorAll('[data-text-replay]')) el.textContent = TEXT.replay[el.dataset.textReplay];
  for (const el of doc.querySelectorAll('[data-text-night]')) el.textContent = TEXT.night[el.dataset.textNight];
  doc.getElementById('mute-toggle').title = TEXT.sound.toggleTitle;
}

/** Show a full-screen message instead of the game (e.g. no WebGL). */
export function showFatal(html, doc = document) {
  doc.getElementById('fatal-message').innerHTML = html;
  doc.getElementById('fatal').classList.remove('hidden');
  doc.getElementById('hud').classList.add('hidden');
  doc.getElementById('screen-start').classList.add('hidden');
}

export class Hud {
  constructor(doc = document) {
    this.doc = doc;
    renderStaticText(doc);
    const $ = (id) => doc.getElementById(id);
    this.el = {
      hud: $('hud'),
      score: $('score'),
      best: $('best'),
      power: $('power'),
      powerFill: $('power-fill'),
      windArrow: $('wind-arrow'),
      windSpeed: $('wind-speed'),
      seed: $('seed'),
      toast: $('toast'),
      start: $('screen-start'),
      startBest: $('start-best'),
      over: $('screen-over'),
      overCause: $('over-cause'),
      overScore: $('over-score'),
      overBest: $('over-best'),
      overNew: $('over-new'),
      overHint: $('over-hint'),
      overGhost: $('over-ghost'),
      overCap: $('over-cap'),
      ghostScore: $('ghost-score'),
      ghostToggle: $('ghost-toggle'),
      ghostHint: $('ghost-hint'),
      weather: $('weather'),
      weatherIcon: $('weather-icon'),
      weatherLabel: $('weather-label'),
      weatherAhead: $('weather-ahead'),
      overWatch: $('over-watch'),
      lamp: $('lamp'),
      lampFill: $('lamp-fill'),
      replay: $('replay'),
      replayPlay: $('replay-play'),
      replayScrub: $('replay-scrub'),
      replayTime: $('replay-time'),
      replayClose: $('replay-close'),
      continueCheckpoint: $('continue-checkpoint'),
      overFromCheckpoint: $('over-from-checkpoint'),
      overFromStart: $('over-from-start'),
      overPractice: $('over-practice'),
      dailyStart: $('daily-start'),
      dailyInfo: $('daily-info'),
      dailyHistory: $('daily-history'),
      dailyStreak: $('daily-streak'),
      overDaily: $('over-daily'),
      muteToggle: $('mute-toggle'),
      volume: $('volume'),
      musicVolume: $('music-volume'),
      unlock: $('unlock-banner'),
      overChallenge: $('over-challenge'),
      zone: $('zone'),
      zoneCard: $('zone-card'),
      zoneCardTitle: $('zone-card-title'),
      zoneCardText: $('zone-card-text'),
    };
    this.announcements = [];
    this.announceLeft = 0;
    this.shownZone = null;
    this.zoneCardLeft = 0;
    this.zoneCardId = null;
    this.el.volume.step = String(SOUND.volumeStep);
    this.el.musicVolume.step = String(SOUND.volumeStep);
    this.el.dailyStart.title = TEXT.daily.title;
    this.el.replayScrub.max = String(REPLAY.sliderSteps);
    this.shownReplay = { playing: null, step: -1, time: null };
    this.shownLamp = { visible: null, level: -1, low: null };
    this.shownDailyInfo = null;
    this.el.weather.title = TEXT.weather.title;
    this.shownWeather = null;
    this.shownAhead = undefined;
    this.el.ghostToggle.title = TEXT.ghost.toggleTitle;
    this.el.overGhost.textContent = TEXT.ghost.saved;
    this.shownGhostScore = null;
    this.toastTimer = 0;
    this.shown = { score: -1, best: -1, power: -1, charging: null, windDeg: null, windScale: null, windCalm: null, windText: null };
  }

  /**
   * (Re)apply every text in the current language: the static ones now, the
   * live readouts on their next update (what is shown is forgotten), and the
   * game-over screen if it is up.
   */
  retranslate() {
    const doc = this.doc;
    renderStaticText(doc);
    this.el.dailyStart.title = TEXT.daily.title;
    this.el.weather.title = TEXT.weather.title;
    this.el.ghostToggle.title = TEXT.ghost.toggleTitle;
    this.el.overGhost.textContent = TEXT.ghost.saved;
    this.shown = { score: -1, best: -1, power: -1, charging: null, windDeg: null, windScale: null, windCalm: null, windText: null };
    this.shownWeather = null;
    this.shownAhead = undefined;
    this.shownReplay = { playing: null, step: -1, time: null };
    this.shownLamp = { visible: null, level: -1, low: null };
    this.shownDailyInfo = null;
    this.shownGhostScore = null;
    this.shownZone = null;
    if (this.zoneCardId && this.zoneCardLeft > 0) this.showZoneCard(this.zoneCardId);
    if (this.lastOver && !this.el.over.classList.contains('hidden')) this.showOver(this.lastOver);
  }

  /** The run label (bottom right): seed, daily attempt, challenge, tutorial. */
  setRunLabel(label) {
    this.el.seed.textContent = label;
  }

  /** Call `fn` when the start screen's ghost button is clicked (without starting a run). */
  onGhostToggle(fn) {
    const btn = this.el.ghostToggle;
    btn.addEventListener('pointerdown', (e) => e.stopPropagation()); // don't let the page start a run
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      btn.blur(); // keep Space for charging, not for re-clicking the button
      fn();
    });
  }

  /**
   * Weather readout: the current weather's icon and name, plus a warning when
   * the next ledge has different weather (`next` = null hides it).
   */
  setWeather(current, next) {
    if (current !== this.shownWeather) {
      this.shownWeather = current;
      this.el.weatherIcon.innerHTML = WEATHER_ICONS[current];
      this.el.weatherLabel.textContent = TEXT.weather.names[current];
    }
    if (next !== this.shownAhead) {
      this.shownAhead = next;
      this.el.weatherAhead.classList.toggle('hidden', !next);
      if (next) this.el.weatherAhead.textContent = TEXT.weather.ahead[next];
    }
  }

  /** Wire the fall replay: the game-over button and the player's controls. */
  onReplayControls({ onWatch, onPlayPause, onScrub, onClose }) {
    const guard = (el) => el.addEventListener('pointerdown', (e) => e.stopPropagation());
    const click = (el, fn) => {
      guard(el);
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        el.blur();
        fn();
      });
    };
    click(this.el.overWatch, onWatch);
    click(this.el.replayPlay, onPlayPause);
    click(this.el.replayClose, onClose);
    guard(this.el.replayScrub);
    this.el.replayScrub.addEventListener('input', () => onScrub(Number(this.el.replayScrub.value) / REPLAY.sliderSteps));
    this.el.replayScrub.addEventListener('change', () => this.el.replayScrub.blur());
    this.el.replayScrub.addEventListener('keydown', (e) => e.stopPropagation());
    this.el.replay.addEventListener('pointerdown', (e) => e.stopPropagation()); // clicks on the bar don't toggle pause
  }

  /** Headlamp battery gauge (shown at night); `low` makes it pulse. DOM writes only on change. */
  setLamp(visible, battery, low) {
    const shown = this.shownLamp;
    if (visible !== shown.visible) {
      this.el.lamp.classList.toggle('hidden', !visible);
      shown.visible = visible;
    }
    if (!visible) return;
    const level = Math.round(battery * 100) / 100;
    if (level !== shown.level) {
      this.el.lampFill.style.transform = `scaleY(${level})`;
      shown.level = level;
    }
    if (low !== shown.low) {
      this.el.lamp.classList.toggle('low', low);
      shown.low = low;
    }
  }

  /** Swap between the game-over screen and the replay controls. */
  showReplay(on) {
    this.el.replay.classList.toggle('hidden', !on);
    this.el.over.classList.toggle('hidden', on);
    this.el.hud.classList.toggle('hidden', on);
  }

  /** Replay controls: play/pause label, slider position (0..1) and time readout; DOM writes only on change. */
  setReplayState(playing, fraction, time, total) {
    const shown = this.shownReplay;
    if (playing !== shown.playing) {
      this.el.replayPlay.textContent = playing ? TEXT.replay.pause : TEXT.replay.play;
      shown.playing = playing;
    }
    const step = Math.round(fraction * REPLAY.sliderSteps);
    if (step !== shown.step && document.activeElement !== this.el.replayScrub) {
      this.el.replayScrub.value = String(step);
      shown.step = step;
    }
    const text = TEXT.replay.time(time, total);
    if (text !== shown.time) {
      this.el.replayTime.textContent = text;
      shown.time = text;
    }
  }

  /** Wire the checkpoint buttons (start screen "continue", game-over "from checkpoint" / "from start"). */
  onCheckpointButtons({ fromCheckpoint, fromStart }) {
    const wire = (btn, fn) => {
      btn.addEventListener('pointerdown', (e) => e.stopPropagation());
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        btn.blur();
        fn();
      });
    };
    wire(this.el.continueCheckpoint, fromCheckpoint);
    wire(this.el.overFromCheckpoint, fromCheckpoint);
    wire(this.el.overFromStart, fromStart);
  }

  /** Start screen: offer to continue from a stored checkpoint ({seed, index}) or hide it (null). */
  setContinue(cp) {
    const btn = this.el.continueCheckpoint;
    btn.classList.toggle('hidden', !cp);
    if (cp) btn.textContent = TEXT.checkpoint.continueRun(cp.index, cp.seed);
  }

  /** Call `fn` when the Daily climb button is clicked (without also starting a normal run). */
  onDailyStart(fn) {
    const btn = this.el.dailyStart;
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      btn.blur();
      fn();
    });
  }

  /**
   * Daily panel: button state, the 7-day history and the streak.
   * @param {{ canPlay: boolean, history: {key, best, attempts}[], today: string, streak: number }} d
   */
  setDaily({ canPlay, history, today, streak }) {
    const btn = this.el.dailyStart;
    btn.disabled = !canPlay;
    btn.textContent = canPlay ? TEXT.daily.button : TEXT.daily.buttonDone;
    this.el.dailyHistory.replaceChildren(
      ...history.map((d) => {
        const li = document.createElement('li');
        const weekday = TEXT.daily.weekday(d.key);
        li.className = `${d.best === null ? '' : 'played'} ${d.key === today ? 'today' : ''}`.trim();
        li.title = d.key;
        li.append(weekday);
        const b = document.createElement('b');
        b.textContent = d.best === null ? TEXT.daily.noScore : String(d.best);
        li.append(b);
        return li;
      }),
    );
    this.el.dailyStreak.textContent = TEXT.daily.streak(streak);
  }

  /** The daily info line (attempts, today's best, countdown); written only when it changes. */
  setDailyInfo(text) {
    if (text === this.shownDailyInfo) return;
    this.shownDailyInfo = text;
    this.el.dailyInfo.textContent = text;
  }

  /**
   * Wire the start screen's sound controls. Interacting with them never starts
   * a run, and they give the focus back so Space keeps charging.
   */
  onSoundControls({ onMute, onVolume, onMusic }) {
    const { muteToggle, volume, musicVolume } = this.el;
    for (const el of [muteToggle, volume, musicVolume]) el.addEventListener('pointerdown', (e) => e.stopPropagation());
    musicVolume.addEventListener('input', () => onMusic(Number(musicVolume.value)));
    musicVolume.addEventListener('change', () => musicVolume.blur());
    musicVolume.addEventListener('keydown', (e) => e.stopPropagation());
    muteToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      muteToggle.blur();
      onMute();
    });
    volume.addEventListener('input', () => onVolume(Number(volume.value)));
    volume.addEventListener('change', () => volume.blur());
    volume.addEventListener('keydown', (e) => e.stopPropagation()); // arrows move the slider, not the aim
  }

  setSoundControls(muted, volume, music) {
    this.el.muteToggle.textContent = muted ? TEXT.sound.off : TEXT.sound.on;
    this.el.muteToggle.setAttribute('aria-pressed', String(muted));
    this.el.volume.value = String(volume);
    if (music !== undefined) this.el.musicVolume.value = String(music);
  }

  /** Reflect the ghost setting on the start screen; `hint` explains what a run will do. */
  setGhostOption(enabled, hint) {
    this.el.ghostToggle.textContent = enabled ? TEXT.ghost.toggleOn : TEXT.ghost.toggleOff;
    this.el.ghostToggle.setAttribute('aria-pressed', String(enabled));
    this.el.ghostHint.textContent = hint;
  }

  /** The ghost's ledge count in the HUD, or null to hide it. */
  /** @param {{ name: string, target: number }} [challenge]  racing a challenge code's run */
  setGhostScore(score, challenge = null) {
    const text = score === null ? null : challenge ? TEXT.challenge.hudGhost(challenge.name, score, challenge.target) : TEXT.ghost.hud(score);
    if (text === this.shownGhostScore) return;
    this.shownGhostScore = text;
    this.el.ghostScore.classList.toggle('hidden', text === null);
    if (text !== null) this.el.ghostScore.textContent = text;
  }

  showStart(best) {
    this.el.hud.classList.remove('hidden');
    this.el.startBest.textContent = String(best);
    this.el.start.classList.remove('hidden');
    this.el.over.classList.add('hidden');
    this.el.hud.classList.add('dimmed');
  }

  /** @param {string} label  bottom-right run label (seed, or the daily attempt) */
  showPlaying(label) {
    this.el.hud.classList.remove('hidden');
    this.el.start.classList.add('hidden');
    this.el.over.classList.add('hidden');
    this.el.hud.classList.remove('dimmed');
    this.el.seed.textContent = label;
    this.shown.score = -1;
  }

  /**
   * @param {object} o  ... checkpoint: index offered for a restart (or null), practiceFrom: checkpoint the run started from (or null)
   */
  showOver(o) {
    this.lastOver = o; // (shown again in a new language)
    const { cause, score, best, newBest, ghostSaved = false, capKept = false, daily = null, checkpoint = null, practiceFrom = null, canWatch = false, challenge = null } = o;
    // challenge: { text, beat } the result against a challenge code's run
    this.el.overChallenge.classList.toggle('hidden', !challenge);
    if (challenge) {
      this.el.overChallenge.textContent = typeof challenge.text === 'function' ? challenge.text() : challenge.text;
      this.el.overChallenge.classList.toggle('good', challenge.beat);
    }
    this.el.overWatch.classList.toggle('hidden', !canWatch);
    this.el.overFromCheckpoint.classList.toggle('hidden', checkpoint === null);
    if (checkpoint !== null) this.el.overFromCheckpoint.textContent = TEXT.checkpoint.fromCheckpoint(checkpoint);
    this.el.overFromStart.classList.toggle('hidden', Boolean(daily) || Boolean(challenge));
    this.el.overPractice.classList.toggle('hidden', practiceFrom === null);
    if (practiceFrom !== null) this.el.overPractice.textContent = TEXT.checkpoint.practice(practiceFrom);
    this.el.overDaily.classList.toggle('hidden', !daily);
    if (daily) this.el.overDaily.textContent = TEXT.daily.over(daily.best, daily.left);
    this.el.overHint.textContent = daily ? TEXT.daily.backToStart : challenge ? TEXT.challenge.retryHint : TEXT.restartPrompt;
    this.el.overCap.classList.toggle('hidden', !capKept);
    this.el.overGhost.classList.toggle('hidden', !ghostSaved);
    this.el.overCause.textContent = TEXT.causes[cause] ?? TEXT.causes.unknown;
    this.el.overScore.textContent = String(score);
    this.el.overBest.textContent = String(best);
    this.el.overNew.classList.toggle('hidden', !newBest);
    this.el.overHint.classList.add('waiting');
    this.el.over.classList.remove('hidden');
    this.el.hud.classList.add('dimmed');
  }

  /** The split-screen race has its own HUD: hide the solo one and its screens. */
  showRace() {
    this.el.start.classList.add('hidden');
    this.el.over.classList.add('hidden');
    this.el.hud.classList.add('hidden');
  }

  setRestartReady(ready) {
    this.el.overHint.classList.toggle('waiting', !ready);
  }

  /** Queue an achievement-unlock banner (shown one after another, also during the race). */
  announce(text) {
    this.announcements.push(text);
  }

  /** The zone of the mountain the climber is in (HUD label). */
  setZone(id) {
    if (id === this.shownZone) return;
    this.shownZone = id;
    this.el.zone.textContent = TEXT.zones.names[id];
    this.el.zone.title = TEXT.zones.title;
  }

  /** The title card naming a zone (the first time it is reached in a run). */
  showZoneCard(id) {
    this.zoneCardId = id;
    this.el.zoneCardTitle.textContent = TEXT.zones.names[id];
    this.el.zoneCardText.textContent = TEXT.zones.cards[id];
    this.el.zoneCard.classList.remove('hidden');
    this.zoneCardLeft = BIOME_VIEW.zoneCardSeconds;
  }

  hideZoneCard() {
    this.zoneCardLeft = 0;
    this.zoneCardId = null;
    this.el.zoneCard.classList.add('hidden');
  }

  /** Show / advance the unlock banners; call every frame. */
  tickAnnouncements(dt) {
    if (this.zoneCardLeft > 0) {
      this.zoneCardLeft -= dt;
      if (this.zoneCardLeft <= 0) this.hideZoneCard();
    }
    if (this.announceLeft > 0) {
      this.announceLeft -= dt;
      if (this.announceLeft > 0) return;
      this.el.unlock.classList.add('hidden');
    }
    const next = this.announcements.shift();
    if (next === undefined) return;
    this.el.unlock.textContent = next;
    this.el.unlock.classList.remove('hidden');
    this.announceLeft = HUD.unlockSeconds;
  }

  toast(text, kind = '') {
    const t = this.el.toast;
    t.textContent = text;
    t.className = `show ${kind}`;
    this.toastTimer = HUD.toastSeconds;
  }

  /**
   * Update the live readouts; DOM writes only happen when a value changes.
   * @param {number} windAngle  screen-space angle of the wind (rad, clockwise from up)
   */
  update(dt, score, best, power, charging, windStrength, windAngle) {
    const shown = this.shown;
    if (score !== shown.score) {
      this.el.score.textContent = String(score);
      if (shown.score >= 0 && score > shown.score) {
        this.el.score.classList.remove('bump');
        void this.el.score.offsetWidth; // restart the CSS animation
        this.el.score.classList.add('bump');
      }
      shown.score = score;
    }
    if (best !== shown.best) {
      this.el.best.textContent = String(best);
      shown.best = best;
    }
    const p = Math.round(power * 1000) / 1000;
    if (p !== shown.power) {
      this.el.powerFill.style.transform = `scaleY(${p})`;
      shown.power = p;
    }
    if (charging !== shown.charging) {
      this.el.power.classList.toggle('active', charging);
      shown.charging = charging;
    }

    const calm = windStrength < HUD.windCalm;
    const deg = Math.round(windAngle * RAD_TO_DEG);
    const scale = Math.round((HUD.windArrowMinScale + Math.min(1, windStrength / WORLD.maxWindHard) * HUD.windArrowScaleRange) * 100) / 100;
    if (deg !== shown.windDeg || scale !== shown.windScale) {
      this.el.windArrow.style.transform = `rotate(${deg}deg) scale(${scale})`;
      shown.windDeg = deg;
      shown.windScale = scale;
    }
    if (calm !== shown.windCalm) {
      this.el.windArrow.style.opacity = calm ? String(HUD.windCalmOpacity) : '1';
      shown.windCalm = calm;
    }
    const text = calm ? TEXT.windCalm : TEXT.windSpeed(windStrength);
    if (text !== shown.windText) {
      this.el.windSpeed.textContent = text;
      shown.windText = text;
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.el.toast.className = '';
    }
  }
}
