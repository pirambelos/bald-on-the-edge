// Every colour in the game, in one place. The UI colours are pushed into CSS
// custom properties at start-up (applyTheme), so style.css carries no colour
// literals of its own.

export const COLORS = {
  sky: {
    zenith: '#3f7fc9',
    horizon: '#f3d7b0',
    abyss: '#9fb3c8',
    sunGlow: '#ffd999',
  },
  light: {
    hemiSky: '#cfe3ff',
    hemiGround: '#6b5a48',
    sun: '#fff1dc',
  },
  scenery: {
    mountains: '#7d8fa6',
    mist: '#dfe7ef',
  },
  ledge: {
    rockTint: '#ffffff', // multiplied with the vertex colours below
    rockLight: '#b9a99a',
    rockDark: '#4e4a52',
    crumblyTint: '#e8b896',
    moss: '#6f9a4a',
    dust: '#b28a5c',
    rim: '#9fd0ec', // icy, slippery
    crack: '#3b2a20',
  },
  rocks: {
    stone: '#7a6f66',
    shadow: '#1a1410', // the growing shadow announcing a rock
  },
  // the wiry climber's own gear (the outfit still dresses him)
  wiryGear: {
    strap: '#2a2d36',
    lens: '#5fd0e8',
  },
  // biome looks (the crags are the base palette above): sky, far mountains, mist and fog, rock, tops
  biomes: {
    snow: {
      zenith: '#6f9fd6',
      horizon: '#e4ecf5',
      abyss: '#c9d6e4',
      mountains: '#dfe7f1',
      mist: '#f4f8fc',
      fog: '#d9e3ee',
      rock: '#d6dbe3',
      moss: '#e9eef4',
      snowPile: '#fbfdff',
      ice: '#a9d8f2',
      flake: '#fdfeff',
    },
    summit: {
      zenith: '#24406e',
      horizon: '#b7c3d6',
      abyss: '#8292ab',
      mountains: '#9aa6b8',
      mist: '#cfd6e2',
      fog: '#a9b5c7',
      rock: '#9097a3',
      moss: '#a7a08c',
      flake: '#eef4fb',
    },
  },
  // high-contrast mode for the HUD and screens: opaque panels, white text, a strong accent
  uiContrast: {
    panel: 'rgba(0, 0, 0, 0.88)',
    ink: '#fdfdfd',
    accent: '#fff200',
    border: '#f4f4f4',
    shadow: 'rgba(0, 0, 0, 1)',
  },
  // high-contrast mode: rims, hazards and anchors in strong, distinct colours
  contrast: {
    rim: '#ffe81a',
    crumbly: '#ff7b00',
    crack: '#ff1f1f',
    anchor: '#00e0ff',
    rockRing: '#ff2e9a',
    goat: '#ff4fd8',
  },
  wildlife: {
    goatCoat: '#ebe4d2',
    goatFace: '#d5c8ad',
    goatHorn: '#6e5c46',
    goatHoof: '#37302a',
    outcrop: '#8a7d70', // the goat's rock beside its ledge
    bird: '#2c2b33',
    birdWing: '#4b4753',
  },
  flag: {
    cloth: '#ff7a2f',
    pole: '#e8e2d4',
  },
  anchor: {
    metal: '#8c96a3',
    glow: '#ffd27a', // lights up when the anchor is in reach
    rope: '#6e4f2c',
  },
  climber: {
    skin: '#f0bf8f',
    jacket: '#2f8f83',
    pants: '#3c4757',
    boots: '#5a3a26',
    pack: '#d9a441',
    roll: '#8a5a9e',
    scarf: '#d8433b',
    moustache: '#b5562b',
    eyes: '#1d1d24',
    capWool: '#3f5bd1',
    capBrim: '#f0e9dc',
    capPompom: '#f7f1e6',
    headShine: '#fff6d8', // the sun glinting off the bare head
    noGlow: '#000000', // the head's emissive colour while the cap is on
    glintMask: '255, 255, 255', // RGB of the glint sprite's alpha mask (tinted by headShine)
  },
  night: {
    zenith: '#05070f',
    horizon: '#1b2140',
    abyss: '#0a0d18',
    fog: '#121628', // distant ledges fade into this: dark silhouettes against the sky
    hemiSky: '#3a4a78',
    stars: '#f8f9ff',
    moon: '#e9edf5',
    moonLight: '#9fb3ff',
    lamp: '#ffe9b8', // headlamp light and beam
    anchorGlow: '#7fd4ff', // anchors glow cool blue in the dark
    crackGlow: '#ff7a2a', // crumbling ledges' cracks smoulder
    rockGlow: '#ffb347', // the warning ring of a falling rock
  },
  weather: {
    fog: '#c9d1d8',
    rainSky: '#7c8794',
    rainDrop: '#cfe2f5',
    wetRock: '#a9acb5', // tint multiplied into wet rock
  },
  // the second race player: same climber, different clothes
  climber2: {
    jacket: '#7c4dd6',
    pants: '#2f3a4a',
    pack: '#3fae6a',
    scarf: '#f0c43a',
    capWool: '#e05a8a',
  },
  ghost: {
    body: '#bfe6ff', // translucent replay of the best run
    glow: '#6fb8ff',
  },
  effects: {
    powerLow: '#ffe066',
    powerMid: '#ff9f40',
    powerHigh: '#ff4d3d',
    streak: '#f4f8ff', // faintly cool white
  },
  ui: {
    ink: '#fdf7ee',
    accent: '#ffcf4a',
    warn: '#ff8a3d',
    bad: '#ff5a4e',
    good: '#8ef0a6',
    shadow: 'rgba(20, 24, 40, 0.55)',
    panel: 'rgba(20, 28, 48, 0.32)',
    track: 'rgba(20, 24, 40, 0.3)',
    trackBorder: 'rgba(255, 255, 255, 0.8)',
    vignetteInner: 'rgba(20, 30, 50, 0.15)',
    vignetteOuter: 'rgba(20, 30, 50, 0.55)',
  },
};

/** CSS custom property name -> colour. style.css only uses these variables. */
/**
 * Outfit item colours (items and unlocks in config.js OUTFIT / ACHIEVEMENTS).
 * cap / jacket items override COLORS.climber keys; rope and beam are one colour.
 * The default items reuse the base palette.
 */
export const OUTFIT_COLORS = {
  cap: {
    blue: { capWool: COLORS.climber.capWool },
    rose: { capWool: COLORS.climber2.capWool },
    scarlet: { capWool: '#c8202c', capPompom: '#ffd23f' },
    gold: { capWool: '#e3b021', capBrim: '#7a4b12', capPompom: '#fff3b0' },
    snow: { capWool: '#eef4fb', capBrim: '#9cc3e6', capPompom: '#7fb2e5' },
    forest: { capWool: '#2e6b3a', capBrim: '#c9b48a', capPompom: '#e4d6b4' },
  },
  jacket: {
    teal: {},
    violet: { jacket: COLORS.climber2.jacket, pants: COLORS.climber2.pants, pack: COLORS.climber2.pack, scarf: COLORS.climber2.scarf },
    orange: { jacket: '#f07b1d', scarf: '#2b4a8c' },
    slate: { jacket: '#5c6673', pants: '#2b2f36', scarf: '#c7ccd3' },
    crimson: { jacket: '#a3172d', pack: '#e7c25a', scarf: '#f5efe2' },
    gold: { jacket: '#d9a520', pants: '#4a3420', scarf: '#8e1f2f' },
  },
  rope: {
    hemp: COLORS.anchor.rope,
    lime: '#9be22d',
    scarlet: '#e0322f',
    azure: '#2f8fe0',
    gold: '#f2c230',
  },
  beam: {
    warm: COLORS.night.lamp,
    red: '#ff6a5c',
    ice: '#bfe4ff',
    green: '#9dffb0',
    violet: '#d2a8ff',
  },
};

export function cssVariables(colors = COLORS) {
  return {
    '--ink': colors.ui.ink,
    '--accent': colors.ui.accent,
    '--warn': colors.ui.warn,
    '--bad': colors.ui.bad,
    '--good': colors.ui.good,
    '--shadow': colors.ui.shadow,
    '--panel': colors.ui.panel,
    '--track': colors.ui.track,
    '--track-border': colors.ui.trackBorder,
    '--vignette-inner': colors.ui.vignetteInner,
    '--vignette-outer': colors.ui.vignetteOuter,
    '--page-bg': colors.sky.abyss,
    '--power-low': colors.effects.powerLow,
    '--power-mid': colors.effects.powerMid,
    '--power-high': colors.effects.powerHigh,
    '--ghost': colors.ghost.body,
    '--lamp': colors.night.lamp,
    '--hc-panel': colors.uiContrast.panel,
    '--hc-ink': colors.uiContrast.ink,
    '--hc-accent': colors.uiContrast.accent,
    '--hc-border': colors.uiContrast.border,
    '--hc-shadow': colors.uiContrast.shadow,
  };
}

export function applyTheme(root = document.documentElement) {
  for (const [name, value] of Object.entries(cssVariables())) root.style.setProperty(name, value);
}
