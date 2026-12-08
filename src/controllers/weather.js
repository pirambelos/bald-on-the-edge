// Weather and time-of-day presentation: eases the displayed rain/fog/night
// blend towards the current ledge's weather and nightfall and shows it (fog,
// sky colours and haze, sun / moon / stars, wet rock, raindrops, HUD icon and
// the warning a ledge ahead).

import { WEATHER_VIEW, NIGHT_VIEW, BIOME_VIEW } from '../viewConfig.js';
import { setWetness, setBiomeLook } from '../view/worldView.js';
import { biomeWeights } from '../core/biome.js';

const target = {};
const weights = { crags: 1, snow: 0, summit: 0 };

export class WeatherController {
  constructor(stage, rainView, hud) {
    this.stage = stage;
    this.rainView = rainView;
    this.hud = hud;
    this.mix = { rain: 0, fog: 0, night: 0, snow: 0, summit: 0 }; // displayed blend, easing towards the current weather / time of day / biome
    this.snowView = null; // biome particles (set by Game)
  }

  /** Ease the biome look towards the zone of ledge `index` (blended over the border ledges). */
  easeBiome(dt, index) {
    biomeWeights(index, target);
    const k = Math.min(1, dt * BIOME_VIEW.rate);
    this.mix.snow += (target.snow - this.mix.snow) * k;
    this.mix.summit += (target.summit - this.mix.summit) * k;
  }

  /** Jump straight to the biome look of ledge `index` (a run or a race starts). */
  snapBiome(index) {
    biomeWeights(index, target);
    this.mix.snow = target.snow;
    this.mix.summit = target.summit;
  }

  /** Live game: weather where the climber is, with a warning when the next ledge differs. */
  updateLive(dt, s) {
    const playing = s.state !== 'menu';
    const current = playing ? s.weather : 'clear';
    this.easeBiome(dt, playing ? s.currentIndex : 0);
    const next = playing && s.state !== 'over' ? s.nextWeather : current;
    this.ease(dt, current, next !== current ? next : null, s.wind, playing ? s.night : 0);
  }

  /** Ease the blend towards `current`; `ahead` (or null) is the warning for the next ledge. */
  ease(dt, current, ahead, wind, night = 0) {
    const mix = this.mix;
    const k = Math.min(1, dt * WEATHER_VIEW.transitionRate);
    mix.rain += ((current === 'rain' ? 1 : 0) - mix.rain) * k;
    mix.fog += ((current === 'fog' ? 1 : 0) - mix.fog) * k;
    mix.night += (night - mix.night) * Math.min(1, dt * NIGHT_VIEW.transitionRate); // a slow dusk
    this.show(dt, mix.rain, mix.fog, wind, mix.night, mix.snow, mix.summit);
    this.hud.setWeather(current, ahead);
  }

  /** Show a rain/fog/night blend as is, moving raindrops by `dt`. */
  show(dt, rain, fog, wind, night = 0, snow = 0, summit = 0) {
    weights.snow = snow;
    weights.summit = summit;
    weights.crags = Math.max(0, 1 - snow - summit);
    this.stage.setBiome(weights); // (before the atmosphere, which starts from the biome's sky)
    setBiomeLook(weights);
    this.stage.setAtmosphere(rain, fog, night);
    setWetness(rain);
    const cam = this.stage.camera.position;
    this.rainView.update(dt, cam.x, cam.y, cam.z, wind, rain);
    this.snowView?.update(dt, cam.x, cam.y, cam.z, wind, snow, summit);
  }
}
