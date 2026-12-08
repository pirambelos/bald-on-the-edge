// Rendering and presentation tuning (no gameplay effect). Gameplay values are
// in src/config.js, colours in src/theme.js.

export const RENDER = {
  maxPixelRatio: 2,
  exposure: 1.05,
  fov: 60,
  near: 0.1,
  far: 1000,
  envIntensity: 0.35, // environment map strength (gives the bald head its gloss)
  envBlur: 0.04,
};

export const SCENE = {
  skyRadius: 450,
  skySegments: [32, 16],
  skyHorizonPower: 0.55, // gradient curve above the horizon
  skyAbyssPower: 0.5, // gradient curve below the horizon
  sunDiscPower: 400,
  sunDiscStrength: 1.5,
  sunHaloPower: 12,
  sunHaloStrength: 0.18,
  fogNear: 45,
  fogFar: 190,
  fogAbyssMix: 0.3, // fog colour = horizon blended this far towards the abyss
  hemiIntensity: 0.9,
  sunIntensity: 2.4,
  sunOffset: [18, 34, -14], // sun position relative to the focus point
  shadowMapSize: 2048,
  shadowHalfExtent: 22, // half size of the orthographic shadow frustum (m)
  shadowNear: 1,
  shadowFar: 120,
  shadowBias: -0.0005,
  shadowNormalBias: 0.03,
  mountains: {
    seed: 'mountains',
    count: 26,
    angleJitter: 0.08,
    height: [40, 95],
    radius: [25, 45],
    distance: [230, 300],
    baseY: -70,
    minSides: 5,
    extraSides: 3,
  },
  mist: { size: 900, y: -26, opacity: 0.55 },
};

export const CAMERA = {
  distance: 7.5, // behind the climber
  height: 3.2, // above the look target
  targetHeight: 1.3, // look target above the feet
  shoulder: 1.6, // over-the-shoulder offset so the climber doesn't hide the aim arrow
  lookAhead: 3, // look this far ahead along the aim
  lookDrop: 0.4, // and this far below the target
  posDamping: 5, // exponential smoothing rates (1/s)
  yawDamping: 4,
  lookDamping: 8,
  fallLookDamping: 12,
  clipMargin: 0.35, // keep this far in front of rock (m)
  fall: {
    // When the run is being lost (slip, collapse, deep fall, game over) the camera
    // parks above and beside the spot he fell from and watches him drop.
    trigger: 4.5, // a miss counts as a fall once this far below the last ledge top (m)
    side: 3, // away from the ledge he fell from (m)
    back: 4, // behind, along the view direction (m)
    height: 5, // above the last ledge top (m)
    minAbove: 2.5, // never lower than this above the climber (m)
    liftMargin: 0.6, // clearance kept above any rock the camera would be inside (m)
    damping: 3, // how fast it moves to the fall position (1/s)
    followFloor: 1, // chase view: stop following a jump down this far below the last ledge top (m)
  },
  menuSwayAmplitude: 0.6, // title-screen camera sway (rad)
  menuSwaySpeed: 0.25,
};

export const LEDGE_VIEW = {
  sides: 9, // polygon sides of a pillar; the collision circle is inscribed
  heightSegments: 10,
  bottomFlare: 1.35, // bottom radius / top radius
  noiseAmplitude: 0.1, // side wall roughness (fraction of radius)
  noisePhaseScale: 100, // ledge.look -> noise phase
  // side wall noise: sum of sines in angle / height with these weights (they add up to 1)
  noiseWaves: [
    { angle: 3, phase: 1, height: 0.35, weight: 0.5 },
    { angle: 5, phase: -0.7, height: 0.9, weight: 0.3 },
    { angle: 0, phase: 1, height: 1.7, weight: 0.2 },
  ],
  rockRoughness: 0.95,
  crumblyRoughness: 1,
  mossRoughness: 0.95,
  dustRoughness: 1,
  rimRoughness: 0.15, // the icy rim is glossy
  rimMetalness: 0.05,
  noiseBase: 0.06,
  noiseFadeDepth: 12, // roughness fades in over the top 1/12 of the height
  colorGradientPower: 2.2, // dark base -> light top
  lookHueRange: 0.06,
  lookLightRange: 0.08,
  behind: 4, // ledges kept in the scene behind / ahead of the current one
  ahead: 16,
  pregenerateAhead: 8, // generate this many ledges beyond the visible window, one per frame, to avoid hitches
  capLift: 0.02, // decal heights above the top face (avoid z-fighting)
  rimLift: 0.015,
  crackLift: 0.03,
  capSegments: 28,
  rimSegments: 40,
  cracks: 5,
  crackWidth: 0.05,
  crackThickness: 0.01,
  crackSpin: 10, // ledge.look -> first crack angle
  crackAngleStep: 1.3, // rad between cracks
  crackLengthBase: 0.5, // crack length as a share of the radius...
  crackLengthStep: 0.08, // ...plus this per variant
  crackLengthVariants: 5,
  crackScatter: 37, // multiplier spreading crack i over the length variants (a fixed, irregular-looking order)
  collapseGravity: 26, // m/s^2 of a collapsing pillar: faster than the climber falls (20), so the ground drops away from under him instead of swallowing him
  collapseSpinZ: 0.3, // rad/s
  collapseSpinX: 0.2,
  removeAfterDrop: 60, // dispose a collapsed pillar after falling this far (m)
  shakeBase: 0.02, // crumble shake amplitude (m), grows by shakeExtra
  shakeExtra: 0.07,
  shakeFreqX: 47,
  shakeFreqZ: 53,
  cameraRadiusScale: 1.3, // camera collision cylinder vs visual radius
  cameraRadiusPad: 0.15,
  cameraTopPad: 0.05,
};

/** Surface of the climber's materials (colours are in theme COLORS.climber). */
export const CLIMBER_MATERIAL = {
  headRoughness: 0.16, // the glossy bald head
  headClearcoat: 1,
  headClearcoatRoughness: 0.03,
  headEnvIntensity: 1.6,
  skinRoughness: 0.6,
  clothRoughness: 0.8,
  eyeRoughness: 0.3,
};

export const POSE = {
  squashDecay: 4, // landing squash fades at this rate (1/s)
  impactForFullSquash: 14, // landing speed (m/s) giving the full squash
  crouchSquash: 0.22, // max squash while charging
  landSquash: 0.25, // max squash on landing
  squashWiden: 0.4, // sideways bulge per unit of squash
  idleArmZ: 0.12, // arms slightly away from the body
  idleBreathSpeed: 2,
  idleBreathArm: 0.05,
  idleHeadSpeed: 1.3,
  idleHeadTilt: 0.04,
  chargeArmSwing: 0.9, // arms swing back with power
  chargeHeadTilt: -0.15,
  fallSpeed: 9, // falling faster than this (m/s) switches to the flail pose
  flailArmX: -2.6,
  flailArmXAmp: 0.6,
  flailArmXFreq: 22,
  flailArmZ: 0.5,
  flailArmZAmp: 0.4,
  flailArmZFreq: 17,
  flailLegAmp: 0.7,
  flailLegFreq: 19,
  flailHeadTilt: 0.3,
  jumpRiseSpeed: 8, // vertical speed treated as "fully rising"
  jumpArmRaise: -2.4,
  jumpArmBase: -0.6,
  jumpArmZ: 0.35,
  jumpLegTuck: -0.5,
  jumpLean: 0.15,
  slideArmZ: 1.1, // arms out for balance
  staggerArmZ: 1.4, // hit on a ledge: arms flung out...
  staggerWobbleAmp: 0.5, // ...windmilling
  staggerWobbleFreq: 11,
  staggerLean: -0.3,
  swingArmX: -3.0, // arms straight up holding the rope
  swingArmZ: 0.12,
  swingLegAmp: 0.25, // legs dangle a little
  swingLegFreq: 5,
  ropeHandHeight: 2.0, // the rope leaves the hands this far from the feet (m)
  slideLean: -0.2,
  scarfWindFull: 4, // wind (m/s^2) at which the scarf streams fully
  scarfHang: 0.9, // pitch of the scarf tail in calm air
  scarfLift: 0.8, // how much full wind lifts it
  scarfFlutterBase: 6,
  scarfFlutterWind: 10,
  scarfFlutterAmp: 0.12,
  scarfFlutterMin: 0.3,
  scarfMinWind: 0.02,
};

export const EFFECTS = {
  arrow: {
    start: 0.7, // distance in front of the feet (m)
    baseLength: 1.6,
    powerLength: 3.2, // extra length at full power
    powerWidth: 0.4, // extra width at full power
    lift: 0.04,
    opacity: 0.85,
    shaftHalfWidth: 0.07,
    headHalfWidth: 0.2,
    headStart: 0.75, // fraction of the arrow where the head starts
  },
  streaks: {
    seed: 'streaks',
    count: 140,
    box: [26, 12, 26], // volume around the climber the streaks wrap in (m)
    heightAbove: 2, // box centre above the climber / last ledge
    baseSpeed: 3,
    speedPerWind: 3.5,
    opacityPerWind: 0.14,
    maxOpacity: 0.55,
    baseLength: 0.4,
    lengthPerWind: 0.35,
  },
};

export const CAP_VIEW = {
  domeRadius: 0.3, // a little larger than the skull
  domeStretchY: 0.95,
  brimRadius: 0.29,
  brimTube: 0.065,
  pompomRadius: 0.09,
  pompomY: 0.31,
  domeSegments: [20, 12],
  brimSegments: [8, 24],
  pompomSegments: [12, 10],
  onHeadY: 0.07, // cap origin above the head centre
  roughness: 1,
  // bare-head shine while the cap is off
  shineEnvIntensity: 3.2,
  shineEmissive: 0.35,
  glintSize: 0.9,
  glintY: 0.32,
  glintPulseSpeed: 3,
  glintPulseAmount: 0.25,
  glintOpacity: 0.9,
  glintTextureSize: 64,
  glintStops: [
    [0, 1],
    [0.25, 0.6],
    [1, 0],
  ], // radial alpha falloff of the glint sprite: [position, alpha]
};

export const ROCK_VIEW = {
  detail: 1, // dodecahedron subdivision
  roughness: 0.95,
  spinPerMetre: 0.3, // tumbling: rad per metre fallen
  shadowLift: 0.03, // above the height it is drawn at (m)
  shadowSegments: 28,
  shadowMinScale: 0.4, // shadow size relative to the rock: when the warning starts...
  shadowMaxScale: 1.6, // ...and when the rock arrives
  shadowOpacity: 0.55,
  soundRange: 25, // the crumbling sound fades out over this distance from the climber (m)
};

export const FLAG_VIEW = {
  poleHeight: 2.2,
  poleRadius: 0.05,
  clothSize: [0.9, 0.55, 0.03],
  offset: 0.6, // pole position as a fraction of the safe (mossy) radius
  poleSegments: 8,
  clothRoughness: 0.8,
  poleRoughness: 0.5,
};

export const ANCHOR_VIEW = {
  ringRadius: 0.28,
  ringTube: 0.06,
  ringSegments: [10, 24], // tube, around
  ringHang: 0.5, // the ring hangs this share of its radius below the anchor point
  boltSegments: 10,
  boltRadius: 0.07,
  boltLength: 0.5,
  plateSize: [0.36, 0.08, 0.36],
  metalness: 0.85,
  roughness: 0.3,
  glowIntensity: 1.2,
  ropeOpacity: 1,
  ghostRopeOpacity: 0.4,
};

export const WEATHER_VIEW = {
  transitionRate: 1.2, // how fast the look blends to new weather (per second)
  fogNear: 10, // fog bank: only the next one or two ledges stay clear (m from the camera)
  fogFar: 30,
  fogSkyMix: 0.85, // how much the fog hides the sky
  rainSkyMix: 0.4,
  rainFogFarFactor: 0.75, // rain also shortens the view a little
  sunDimRain: 0.45, // share of sunlight lost in rain / fog
  sunDimFog: 0.35,
  wetRoughness: 0.35, // rock and moss turn glossy in the rain
  wetRimRoughness: 0.04,
  rain: {
    seed: 'rain',
    count: 700,
    box: [30, 22, 30],
    fallSpeed: 22,
    windDrift: 1.2, // how much the wind slants the rain
    length: 0.7,
    opacity: 0.5,
    minAmount: 0.01, // below this the drops are hidden
  },
};

export const NIGHT_VIEW = {
  transitionRate: 0.35, // how fast the sky follows the time of day (per second): a slow dusk
  hemiNight: 0.12, // ambient light left at night (enough for silhouettes)
  envNight: 0.15, // share of the environment reflections left at night
  moonIntensity: 0.25,
  moonDirection: [-0.5, 0.45, 0.75], // towards the moon (also its moonlight)
  moonDistance: 380,
  moonSize: 11,
  moonSegments: [20, 14],
  stars: { seed: 'stars', count: 900, size: 1.6, radius: 420, minHeight: 0.05 },
  lamp: {
    intensity: 70,
    distance: 42,
    decay: 1.2,
    penumbra: 0.45,
    height: 1.75, // the lamp sits on his forehead
    tilt: -0.22, // aims a little down (rad)
    aimDistance: 10, // the beam's target in front of him (m)
  },
  cone: { length: 9, opacity: 0.12, ghostOpacity: 0.08, segments: 24, heightSegments: 6, fadePower: 2.5 }, // the visible beam
  streakDim: 0.8, // wind streaks and raindrops lose this share of their brightness at night
  anchorGlow: 1.6, // emissive intensity of anchors at full night
  crackGlow: 1.4, // of crumbling ledges' cracks
  rockGlow: 0.6, // of falling rocks themselves
  rockRing: { opacity: 0.9, inner: 0.82, segments: 32 }, // glowing ring around a rock's warning shadow at night
  lampHudFrom: 0.05, // the battery gauge shows once it is this dark
};

export const GHOST_VIEW = {
  opacity: 0.5,
  emissiveIntensity: 0.3,
  tint: 0.2,
  // the challenge sender's name above the ghost (canvas sprite)
  label: { canvas: [512, 96], font: 'bold 56px system-ui, sans-serif', scale: [1.9, 0.36], height: 2.25, outline: 10 }, // each part keeps its own colour (the run's outfit), blended this much towards the ghost blue
};

/** Synthesized sound (src/sound/). Frequencies in Hz, times in s, gains 0..1. */
export const SOUND = {
  storageMutedKey: 'bald-on-the-edge.muted',
  storageVolumeKey: 'bald-on-the-edge.volume',
  defaultVolume: 0.7,
  storageMusicKey: 'bald-on-the-edge.music-volume',
  defaultMusicVolume: 0.45,
  volumeStep: 0.05,
  smoothing: 0.08, // time constant for continuous parameter changes
  envelope: { attack: 0.005, silence: 0.0001 }, // default attack (s); level treated as silent at the end
  noiseSeconds: 2, // length of the looping noise buffer
  wind: {
    minGain: 0.03, // a breath of air even when calm
    gainPerWind: 0.07,
    maxGain: 0.38,
    baseFreq: 280,
    freqPerWind: 170,
    q: 0.9,
    menuFactor: 0.6, // quieter behind the title screen
  },
  charge: { minFreq: 220, maxFreq: 880, gain: 0.07, type: 'triangle' },
  whoosh: { duration: 0.4, startFreq: 2400, endFreq: 500, gain: 0.35, q: 1.2, attack: 0.04, minShare: 0.4 }, // minShare: loudness at zero power
  thud: {
    duration: 0.25,
    startFreq: 110,
    endFreq: 45,
    gainPerImpact: 0.045, // per m/s of landing speed
    maxGain: 0.75,
    noiseCutoff: 500,
    puffShare: 0.6, // the noise puff: share of the thump's loudness and length
  },
  skid: { duration: 0.45, startFreq: 3200, endFreq: 1400, gain: 0.22, attack: 0.02 }, // slippery rim
  crackle: {
    bursts: 6,
    spacing: 0.045,
    burstLength: 0.03,
    freq: 1600,
    freqSpread: 0.4, // bursts vary in pitch by up to this share
    pitchScatter: 7, // burst i gets pitch variant (i * pitchScatter) % pitchVariants
    pitchVariants: 5,
    q: 2,
    gain: 0.3,
    attack: 0.003,
    tail: 0.01, // extra time before a burst's source stops (s)
    offsetStep: 0.13, // each burst reads the noise from a different place (s)
  }, // crumbly ledge
  rope: {
    clinkFreq: 1850,
    clinkDuration: 0.35,
    clinkGain: 0.18,
    clinkPartial: 2.76, // second, inharmonic partial of the metal ring
    creakType: 'sawtooth',
    creakMinFreq: 70,
    creakFreqPerSpeed: 11,
    creakBandFreq: 900,
    creakQ: 6,
    creakGainPerSpeed: 0.012,
    creakMaxGain: 0.12,
  },
  rockCrumble: {
    // a rock breaking off above: low, gritty bursts (same voice as the crumbly-ledge crackle)
    bursts: 8,
    spacing: 0.07,
    burstLength: 0.06,
    freq: 420,
    freqSpread: 0.5,
    pitchScatter: 3,
    pitchVariants: 4,
    q: 1.5,
    gain: 0.45,
    attack: 0.004,
    tail: 0.02,
    offsetStep: 0.21,
  },
  rockHit: { impact: 14 }, // a rock hit sounds like a landing at this speed
  // each climber's own small set of sounds: jump whoosh, landing thud and cry pitched and weighted differently
  voices: {
    sturdy: { whoosh: 1, thud: 1, thudGain: 1, cry: 1 },
    wiry: { whoosh: 1.35, thud: 1.45, thudGain: 0.7, cry: 1.3 },
  },
  // the music (sound/music.js): instruments per biome (darker at night), levels, envelopes
  music: {
    voices: {
      crags: { pad: 'triangle', lead: 'square', cutoff: 1800 },
      snow: { pad: 'sine', lead: 'triangle', cutoff: 2800, bell: 2 }, // a bell partial an octave up
      summit: { pad: 'sawtooth', lead: 'sawtooth', cutoff: 1100 },
    },
    night: { pad: 'sine', cutoffFactor: 0.45 },
    progression: [
      [0, 3, 7],
      [8, 12, 15],
      [3, 7, 10],
      [10, 14, 17],
    ], // i - VI - III - VII (semitones above the root)
    scale: [0, 2, 3, 5, 7, 8, 10, 12, 14], // natural minor, for the pulse and the stingers
    gain: { pad: 0.05, arp: 0.05, bass: 0.13, kick: 0.45, snare: 0.12, hat: 0.035, pulse: 0.06, tension: 0.035, sting: 0.09 },
    padAttack: 0.6,
    padRelease: 0.8,
    noteRelease: 0.18,
    kick: { from: 140, to: 45, length: 0.18 },
    snare: { freq: 1800, q: 0.8, length: 0.12 },
    hat: { freq: 8000, length: 0.035 },
    tensionInterval: 1, // a minor second above the root, trembling
    stingBest: [0, 4, 7, 12, 16], // a bright rising arpeggio (major) on a new best
    stingOver: [12, 10, 7, 3, 0, -5], // a falling phrase on game over
  },
  rumble: { duration: 1.6, cutoff: 160, toneFreq: 42, gain: 0.55, attack: 0.08, toneShare: 0.6, toneAttack: 0.1 },
  cry: { duration: 0.9, startFreq: 620, endFreq: 230, vibratoFreq: 7, vibratoDepth: 18, formants: [800, 1150], q: 8, gain: 0.25, attack: 0.03 },
  // the goat: a short, wobbly "meh-eh-eh" (same voice as the cry)
  bleat: { duration: 0.6, startFreq: 540, endFreq: 470, vibratoFreq: 13, vibratoDepth: 45, formants: [650, 1250], q: 6, gain: 0.2, attack: 0.02 },
  // birds taking off: quick, light, airy bursts (same voice as the crackle)
  flutter: { bursts: 16, spacing: 0.032, burstLength: 0.028, freq: 2400, freqSpread: 0.45, pitchScatter: 3, pitchVariants: 4, q: 0.8, gain: 0.22, attack: 0.003, tail: 0.01, offsetStep: 0.17 },
};

/** "Watch the fall" replay on the game-over screen. */
export const REPLAY = {
  seconds: 6, // how much of the end of the run is kept
  slowMotion: 0.35, // playback speed
  orbitRadius: 7.5, // the camera circles the moment of the mistake at this distance (m)
  orbitHeight: 3.5, // above the mistake point (m)
  turns: 1, // full circles around the mistake over the whole replay (angle follows replay progress)
  minAbove: 2, // never lower than this above the climber (m)
  maxViewDistance: 22, // pull the camera in along its line of sight if the climber is farther (m)
  chestHeight: 1, // the point of the climber that must stay visible, above his feet (m)
  bodyClearance: 0.05, // nudge that point just out of rock he is pressed against (m)
  lookBlend: 0.85, // look mostly at the climber (1), a little towards the mistake point (0)
  // when rock hides the climber, try other spots: angle offsets (rad) x extra heights (m)
  angleOffsets: [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4, 2.1, -2.1, 3.14],
  extraHeights: [0, 3, 7, 12],
  overheadHeight: 9, // last resort: straight above him (m)
  smoothing: 6, // camera position smoothing while playing (1/s); never at the cost of visibility
  rockRadiusScale: 1.12, // visibility checks use the drawn rock, slightly widened for its flare and bumps
  liftMargin: 0.6, // clearance kept above rock the camera would be inside (m)
  scrubRate: 1, // seconds of replay per second while holding an arrow key
  sliderSteps: 1000,
};

export const DAILY_VIEW = {
  infoRefresh: 0.25, // seconds between countdown refreshes on the start screen
};

export const HUD = {
  windCalm: 0.15, // below this the wind reads "calm"
  windCalmOpacity: 0.25,
  windArrowMinScale: 0.6,
  windArrowScaleRange: 0.6, // extra scale at WORLD.maxWindHard
  toastSeconds: 1.4,
  unlockSeconds: 3.2, // each achievement unlock banner shows this long (several queue up)
  milestoneEvery: 10,
};

/** Two-player split-screen race. */
export const RACE_VIEW = {
  goMessageSeconds: 2.5, // "race to ledge 30" shows this long at the start
  dividerPx: 3, // gap between the halves (CSS px), covered by the divider line
  sideBySide: 0.5, // both on one ledge: each climber is drawn this far to the side, so neither hides the other (m, view only)
  sideEase: 6, // how fast that drawn offset eases in and out (per second)
};

/** Mountain wildlife: the goat model and its outcrop, the birds (view/wildlife.js). */
export const WILDLIFE_VIEW = {
  goat: {
    body: [0.42, 0.42, 0.8], // box (x, y, z) m, facing +z
    bodyY: 0.62,
    leg: [0.09, 0.42, 0.09],
    legX: 0.13,
    legZ: 0.28,
    neck: [0.16, 0.34, 0.18],
    neckY: 0.9,
    neckZ: 0.38,
    head: [0.2, 0.22, 0.34],
    headY: 1.07,
    headZ: 0.5,
    horn: { radius: 0.035, length: 0.26, x: 0.06, tilt: 0.9, segments: 5 },
    beard: [0.06, 0.14, 0.06],
    legSwing: 0.55, // rad, while walking
    stepRate: 9, // rad/s of the leg swing
    roughness: 0.9,
  },
  outcrop: { radius: 0.55, detail: 0, squashY: 0.6 }, // the rock the goat waits on (top at the goat's feet)
  bird: {
    body: [0.08, 0.08, 0.24], // ellipsoid radii (m): big mountain choughs, so a swirl really gets in the way
    wingSpan: 0.4,
    wingDepth: 0.16,
    flapAngle: 0.9, // rad
    foldedAngle: -0.25, // wings while resting
    segments: [6, 4],
    roughness: 0.8,
  },
};

/** Accessibility presentation: reduced motion and high contrast (view/accessibility.js). */
export const A11Y_VIEW = {
  reducedShake: 0.15, // share of the crumble shake kept
  reducedSquash: 0.3, // share of the landing / charging squash kept
  reducedOrbitTurns: 0.2, // the fall replay camera circles this much instead of REPLAY.turns
  reducedSwirl: 0.3, // share of the birds' swirl around the flock centre kept
  reducedFlap: 0.35, // share of their wing beat speed
  contrastRimEmissive: 0.5, // the high-contrast rim glows this much (seen in fog and at night)
  contrastHazardEmissive: 0.6, // cracks, anchors and the goat
  contrastRingOpacity: 0.9, // falling-rock warning rings, also by day
  captionSeconds: 3.5, // a caption stays this long
  captionLines: 3, // at most this many at once
};

/** Photo mode: controls, effects and the saved picture (photoInput.js, view/photoRenderer.js). */
export const PHOTO_VIEW = {
  dragLook: 0.005, // rad per pixel of a mouse / one-finger drag
  wheelStep: 0.6, // m forward / back per wheel notch
  pinchStep: 0.02, // m per pixel of pinch
  panStep: 0.01, // m per pixel of a two-finger drag
  padDeadzone: 0.2,
  padLookSpeed: 1.8, // rad/s at full stick
  maxAperture: 0.012, // depth of field at full strength (BokehPass aperture)...
  maxBlur: 0.012, // ...and its blur cap
  border: 0.045, // the white border frame, share of the shorter side
  film: 0.11, // the film frame's black bars, share of the height
  vignette: 0.75, // strength of the vignette frame
  maxSize: 8192, // never save larger than this many pixels a side (and the GPU's limit)
};

/** Biome presentation (view: scene.setBiome, worldView.setBiomeLook, SnowView). */
export const BIOME_VIEW = {
  rate: 0.6, // how fast the look follows the zone (per second; the zones also blend over BIOMES.blend ledges)
  snowPile: { tube: 0.08, lift: 0.04, radial: 5, segments: 28, bumps: 9, bumpHeight: 0.035 }, // the snow on the rims
  iceRoughness: 0.08,
  snowRoughness: 0.95,
  iceMetalness: 0.1,
  flakes: {
    count: 520,
    box: [26, 16, 26], // around the camera (m)
    seed: 'flakes',
    fallSnow: 1.1, // m/s in the snow zone...
    fallSummit: 0.5, // ...and at the summit, where it mostly blows sideways
    driftSnow: 0.25, // share of the wind
    driftSummit: 1.6,
    length: 0.09, // streak length per m/s of speed
    minLength: 0.05,
    opacity: 0.85,
    minAmount: 0.02,
  },
  zoneCardSeconds: 3.6,
};

/** The climbers' looks (view/player.js): the wiry one is slimmer and taller, with glacier goggles hung round his neck. */
export const CLIMBER_VIEW = {
  wiry: {
    scale: [0.84, 1.07, 0.84], // body proportions (x, y, z)
    goggles: { radius: 0.275, tube: 0.022, radial: 6, y: 1.24, lensRadius: 0.06, lensX: 0.09, lensZ: 0.285, lensDepth: 0.04, segments: 16, strapRoughness: 0.6, lensRoughness: 0.15, lensMetalness: 0.5 },
  },
};

/**
 * What each graphics level draws (core/quality.js picks the level). Only
 * presentation: ledges, rims, hazards, rocks, goats and birds are drawn the
 * same at every level.
 */
export const QUALITY_VIEW = {
  low: { pixelScale: 0.55, shadows: false, shadowMapSize: 512, particles: 0.25, mountains: 'simple', bloom: false, dof: false },
  medium: { pixelScale: 0.85, shadows: true, shadowMapSize: 1024, particles: 0.6, mountains: 'full', bloom: false, dof: true },
  high: { pixelScale: 1, shadows: true, shadowMapSize: 2048, particles: 1, mountains: 'full', bloom: true, dof: true },
  bloom: { strength: 0.07, radius: 0.1, threshold: 1 }, // subtle: the rims must read the same as on Low
  simpleMountains: { count: 12, sides: 4 }, // far peaks on Low
};
