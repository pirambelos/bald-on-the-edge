// Renderer, sky, fog, lights and distant scenery.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createRng } from '../core/rng.js';
import { COLORS } from '../theme.js';
import { RENDER, SCENE, WEATHER_VIEW as WV, NIGHT_VIEW as NV , QUALITY_VIEW } from '../viewConfig.js';
import { lerp } from '../core/math.js';

const SUN_OFFSET = new THREE.Vector3(...SCENE.sunOffset);

/** True if this browser can create a WebGL context at all. */
export function webglAvailable() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')));
  } catch {
    return false;
  }
}

function createSky() {
  const geo = new THREE.SphereGeometry(SCENE.skyRadius, ...SCENE.skySegments);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      zenith: { value: new THREE.Color(COLORS.sky.zenith) },
      horizon: { value: new THREE.Color(COLORS.sky.horizon) },
      abyss: { value: new THREE.Color(COLORS.sky.abyss) },
      sunColor: { value: new THREE.Color(COLORS.sky.sunGlow) },
      sunDir: { value: SUN_OFFSET.clone().normalize() },
      horizonPower: { value: SCENE.skyHorizonPower },
      abyssPower: { value: SCENE.skyAbyssPower },
      sunDisc: { value: new THREE.Vector2(SCENE.sunDiscPower, SCENE.sunDiscStrength) },
      sunHalo: { value: new THREE.Vector2(SCENE.sunHaloPower, SCENE.sunHaloStrength) },
      tint: { value: new THREE.Color(COLORS.weather.fog) }, // weather haze over the sky
      tintMix: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 zenith; uniform vec3 horizon; uniform vec3 abyss; uniform vec3 sunColor; uniform vec3 sunDir;
      uniform vec3 tint; uniform float tintMix;
      uniform float horizonPower; uniform float abyssPower; uniform vec2 sunDisc; uniform vec2 sunHalo;
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 col = h > 0.0 ? mix(horizon, zenith, pow(h, horizonPower)) : mix(horizon, abyss, pow(-h, abyssPower));
        float sun = max(dot(normalize(vDir), sunDir), 0.0);
        col += sunColor * (pow(sun, sunDisc.x) * sunDisc.y + pow(sun, sunHalo.x) * sunHalo.y);
        col = mix(col, tint, tintMix);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

/** A ring of low-poly far mountains for depth; follows the camera horizontally. */
/** The far peaks (`simple`: fewer, plainer ones for the Low graphics level, sharing `mat`). */
function createMountains(simple = null, mat = new THREE.MeshLambertMaterial({ color: COLORS.scenery.mountains, flatShading: true })) {
  const M = { ...SCENE.mountains, ...(simple ? { count: simple.count } : {}) };
  const group = new THREE.Group();
  const rng = createRng(M.seed);
  for (let i = 0; i < M.count; i++) {
    const a = (i / M.count) * Math.PI * 2 + rng.range(-M.angleJitter, M.angleJitter);
    const h = rng.range(...M.height);
    const sides = M.minSides + Math.floor(rng.next() * M.extraSides);
    const geo = new THREE.ConeGeometry(rng.range(...M.radius), h, simple ? simple.sides : sides, 1);
    const m = new THREE.Mesh(geo, mat);
    const r = rng.range(...M.distance);
    m.position.set(Math.sin(a) * r, h / 2 + M.baseY, Math.cos(a) * r);
    m.rotation.y = rng.next() * Math.PI;
    group.add(m);
  }
  return group;
}

function createMist() {
  const { size, y, opacity } = SCENE.mist;
  const mat = new THREE.MeshBasicMaterial({ color: COLORS.scenery.mist, transparent: true, opacity, depthWrite: false });
  const mist = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  mist.rotation.x = -Math.PI / 2;
  mist.position.y = y;
  return mist;
}

function createSun() {
  const sun = new THREE.DirectionalLight(COLORS.light.sun, SCENE.sunIntensity);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SCENE.shadowMapSize, SCENE.shadowMapSize);
  const sc = sun.shadow.camera;
  const e = SCENE.shadowHalfExtent;
  sc.left = -e;
  sc.right = e;
  sc.top = e;
  sc.bottom = -e;
  sc.near = SCENE.shadowNear;
  sc.far = SCENE.shadowFar;
  sun.shadow.bias = SCENE.shadowBias;
  sun.shadow.normalBias = SCENE.shadowNormalBias;
  return sun;
}

/** Stars on the upper sky, fixed by a seed; faded in at night. */
function createStars() {
  const S = NV.stars;
  const rng = createRng(S.seed);
  const pos = new Float32Array(S.count * 3);
  for (let i = 0; i < S.count; i++) {
    const a = rng.range(0, Math.PI * 2);
    const h = rng.range(S.minHeight, 1); // above the horizon
    const r = Math.sqrt(1 - h * h);
    pos[i * 3] = Math.cos(a) * r * S.radius;
    pos[i * 3 + 1] = h * S.radius;
    pos[i * 3 + 2] = Math.sin(a) * r * S.radius;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: COLORS.night.stars, size: S.size, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
  const stars = new THREE.Points(geo, mat);
  stars.frustumCulled = false;
  stars.renderOrder = -1;
  return stars;
}

function createMoon() {
  const mat = new THREE.MeshBasicMaterial({ color: COLORS.night.moon, transparent: true, opacity: 0, fog: false, depthWrite: false });
  const moon = new THREE.Mesh(new THREE.SphereGeometry(NV.moonSize, ...NV.moonSegments), mat);
  moon.frustumCulled = false;
  moon.renderOrder = -1;
  return moon;
}

/** A copy of a sky shader colour uniform. */
const u_ = (sky, name) => sky.material.uniforms[name].value.clone();

export function createStage(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, RENDER.maxPixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = RENDER.exposure;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const fogColor = new THREE.Color(COLORS.sky.horizon).lerp(new THREE.Color(COLORS.sky.abyss), SCENE.fogAbyssMix);
  scene.fog = new THREE.Fog(fogColor, SCENE.fogNear, SCENE.fogFar);

  // Environment map: gives the bald head its glossy reflections.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), RENDER.envBlur).texture;
  scene.environmentIntensity = RENDER.envIntensity;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(RENDER.fov, window.innerWidth / window.innerHeight, RENDER.near, RENDER.far);

  const sky = createSky();
  const mountains = createMountains();
  const mountainsLow = createMountains(QUALITY_VIEW.simpleMountains, mountains.children[0].material); // (the same material: the biome colours follow)
  mountainsLow.visible = false;
  const mist = createMist();
  const sun = createSun();
  scene.add(sky, mountains, mountainsLow, mist, sun, sun.target);
  let pixelScale = 1; // the graphics level's share of the render resolution
  let bloomOn = false;
  let composer = null;
  const pixelRatio = () => Math.min(window.devicePixelRatio, RENDER.maxPixelRatio) * pixelScale;
  /** Bloom (High): the scene through a light bloom pass, built on first use. */
  const bloomComposer = () => {
    if (!composer) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      const B = QUALITY_VIEW.bloom;
      composer.addPass(new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), B.strength, B.radius, B.threshold));
      composer.addPass(new OutputPass());
    }
    composer.setPixelRatio(pixelRatio());
    composer.setSize(window.innerWidth, window.innerHeight);
    return composer;
  };
  const hemi = new THREE.HemisphereLight(COLORS.light.hemiSky, COLORS.light.hemiGround, SCENE.hemiIntensity);
  scene.add(hemi);
  const clearFog = fogColor.clone();
  // the biomes' own skies, far mountains, mist and fog (the crags: the base palette)
  const B = COLORS.biomes;
  const looks = {
    crags: { zenith: u_(sky, 'zenith'), horizon: u_(sky, 'horizon'), abyss: u_(sky, 'abyss'), mountains: mountains.children[0].material.color.clone(), mist: mist.material.color.clone(), fog: fogColor.clone() },
    snow: { zenith: new THREE.Color(B.snow.zenith), horizon: new THREE.Color(B.snow.horizon), abyss: new THREE.Color(B.snow.abyss), mountains: new THREE.Color(B.snow.mountains), mist: new THREE.Color(B.snow.mist), fog: new THREE.Color(B.snow.fog) },
    summit: { zenith: new THREE.Color(B.summit.zenith), horizon: new THREE.Color(B.summit.horizon), abyss: new THREE.Color(B.summit.abyss), mountains: new THREE.Color(B.summit.mountains), mist: new THREE.Color(B.summit.mist), fog: new THREE.Color(B.summit.fog) },
  };
  const mix3 = (out, key, w) => {
    const a = looks.crags[key];
    const b = looks.snow[key];
    const c = looks.summit[key];
    return out.setRGB(a.r * w.crags + b.r * w.snow + c.r * w.summit, a.g * w.crags + b.g * w.snow + c.g * w.summit, a.b * w.crags + b.b * w.snow + c.b * w.summit);
  };
  const rainSky = new THREE.Color(COLORS.weather.rainSky);
  const fogBank = new THREE.Color(COLORS.weather.fog);
  // night
  const stars = createStars();
  const moon = createMoon();
  const moonDir = new THREE.Vector3(...NV.moonDirection).normalize();
  const moonLight = new THREE.DirectionalLight(COLORS.night.moonLight, 0);
  scene.add(stars, moon, moonLight, moonLight.target);
  const u = sky.material.uniforms;
  const day = {
    zenith: u.zenith.value.clone(),
    horizon: u.horizon.value.clone(),
    abyss: u.abyss.value.clone(),
    hemiSky: hemi.color.clone(),
    mist: mist.material.color.clone(),
  };
  const night = {
    zenith: new THREE.Color(COLORS.night.zenith),
    horizon: new THREE.Color(COLORS.night.horizon),
    abyss: new THREE.Color(COLORS.night.abyss),
    fog: new THREE.Color(COLORS.night.fog),
    hemiSky: new THREE.Color(COLORS.night.hemiSky),
  };

  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(pixelRatio()); // moved to another screen or zoomed
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  return {
    renderer,
    scene,
    camera,
    /** Keep sky, scenery and the shadow frustum centred on the focus point (x, y, z). */
    follow(x, y, z, cam = camera) {
      sky.position.copy(cam.position);
      mountains.position.set(cam.position.x, 0, cam.position.z);
      mountainsLow.position.copy(mountains.position);
      mist.position.x = cam.position.x;
      mist.position.z = cam.position.z;
      sun.target.position.set(x, y, z);
      sun.position.set(x, y, z).add(SUN_OFFSET);
      stars.position.copy(cam.position);
      moon.position.copy(cam.position).addScaledVector(moonDir, NV.moonDistance);
      moonLight.target.position.set(x, y, z);
      moonLight.position.set(x, y, z).addScaledVector(moonDir, NV.moonDistance * 0.1);
    },
    /**
     * Blend the look towards rain (0..1), fog (0..1) and night (0..1): fog
     * distance and colour, sky colours and haze, sun / ambient / moonlight,
     * stars and moon.
     */
    setAtmosphere(rain, fog, nightness = 0) {
      const far = lerp(SCENE.fogFar, SCENE.fogFar * WV.rainFogFarFactor, rain);
      scene.fog.near = lerp(SCENE.fogNear, WV.fogNear, fog);
      scene.fog.far = lerp(far, WV.fogFar, fog);
      scene.fog.color.copy(clearFog).lerp(rainSky, rain * WV.rainSkyMix).lerp(fogBank, fog).lerp(night.fog, nightness);
      u.zenith.value.copy(day.zenith).lerp(night.zenith, nightness);
      u.horizon.value.copy(day.horizon).lerp(night.horizon, nightness);
      u.abyss.value.copy(day.abyss).lerp(night.abyss, nightness);
      u.sunDisc.value.y = SCENE.sunDiscStrength * (1 - nightness);
      u.sunHalo.value.y = SCENE.sunHaloStrength * (1 - nightness);
      u.tint.value.copy(scene.fog.color);
      u.tintMix.value = Math.max(fog * WV.fogSkyMix, rain * WV.rainSkyMix);
      sun.intensity = SCENE.sunIntensity * (1 - rain * WV.sunDimRain - fog * WV.sunDimFog) * (1 - nightness);
      hemi.intensity = lerp(SCENE.hemiIntensity, NV.hemiNight, nightness);
      hemi.color.copy(day.hemiSky).lerp(night.hemiSky, nightness);
      scene.environmentIntensity = RENDER.envIntensity * lerp(1, NV.envNight, nightness);
      moonLight.intensity = NV.moonIntensity * nightness;
      mist.material.color.copy(day.mist).lerp(night.fog, nightness); // the unlit mist far below darkens too
      const clearSky = 1 - Math.max(fog, rain * WV.rainSkyMix); // weather hides the stars
      stars.material.opacity = nightness * clearSky;
      moon.material.opacity = nightness * clearSky;
      stars.visible = moon.visible = nightness > 0.01;
    },
    /**
     * The biome look ({ crags, snow, summit } weights, sum 1): the day sky,
     * the far mountains, the mist and the clear-weather fog the atmosphere
     * blends from (applied by the next setAtmosphere).
     */
    setBiome(w) {
      mix3(day.zenith, 'zenith', w);
      mix3(day.horizon, 'horizon', w);
      mix3(day.abyss, 'abyss', w);
      mix3(day.mist, 'mist', w);
      mix3(clearFog, 'fog', w);
      mix3(mountains.children[0].material.color, 'mountains', w); // (one material shared by every peak)
    },
    render() {
      if (bloomOn) composer.render();
      else renderer.render(scene, camera);
    },
    /**
     * A graphics level (viewConfig.js QUALITY_VIEW): render resolution,
     * shadows, bloom and the far mountains. Applies at once.
     */
    setQuality(q) {
      pixelScale = q.pixelScale;
      renderer.setPixelRatio(pixelRatio());
      sun.castShadow = q.shadows;
      if (sun.shadow.mapSize.x !== q.shadowMapSize) {
        sun.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
      mountains.visible = q.mountains !== 'simple';
      mountainsLow.visible = q.mountains === 'simple';
      bloomOn = q.bloom;
      if (bloomOn) bloomComposer();
    },
    /** The renderer's name and whether it lacks hardware acceleration (for the automatic graphics level). */
    rendererInfo() {
      const gl = renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      let noHardware = false;
      try {
        // a context that refuses to start without hardware acceleration
        const probe = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
        noHardware = !probe;
        probe?.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
        noHardware = false;
      }
      return { name: String(name ?? ''), noHardware };
    },
    /** Render one camera into a part of the canvas (split screen); pixels from the bottom-left. */
    renderView(cam, x, y, w, h) {
      renderer.setScissorTest(true);
      renderer.setViewport(x, y, w, h);
      renderer.setScissor(x, y, w, h);
      renderer.render(scene, cam);
    },
    /** Back to one full-canvas view. */
    fullView() {
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, window.innerWidth, window.innerHeight);
    },
  };
}
