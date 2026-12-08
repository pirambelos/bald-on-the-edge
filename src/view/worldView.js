// Turns course data into meshes: faceted stone pillars whose flat tops show
// the safe (mossy) zone and the slippery rim, cracked tops for crumbly
// ledges, and collapse animations. Only a window of ledges around the player
// exists in the scene at any time.

import * as THREE from 'three';
import { CRUMBLE } from '../config.js';
import { rimStartFor } from '../core/physics.js';
import { isCheckpointIndex } from '../core/world.js';
import { lerp } from '../core/math.js';
import { COLORS } from '../theme.js';
import { LEDGE_VIEW as V, ANCHOR_VIEW as AV, WEATHER_VIEW as WV, FLAG_VIEW as FV, REPLAY, NIGHT_VIEW as NV, A11Y_VIEW } from '../viewConfig.js';
import { A11Y } from './accessibility.js';
import { BIOME_VIEW as BV } from '../viewConfig.js';
import { zoneAt } from '../core/biome.js';

const mats = {
  rock: new THREE.MeshStandardMaterial({ color: COLORS.ledge.rockTint, vertexColors: true, flatShading: true, roughness: V.rockRoughness }),
  rockCrumbly: new THREE.MeshStandardMaterial({ color: COLORS.ledge.crumblyTint, vertexColors: true, flatShading: true, roughness: V.crumblyRoughness }),
  moss: new THREE.MeshStandardMaterial({ color: COLORS.ledge.moss, roughness: V.mossRoughness }),
  dust: new THREE.MeshStandardMaterial({ color: COLORS.ledge.dust, roughness: V.dustRoughness }),
  rim: new THREE.MeshStandardMaterial({ color: COLORS.ledge.rim, roughness: V.rimRoughness, metalness: V.rimMetalness }),
  ice: new THREE.MeshStandardMaterial({ color: COLORS.biomes.snow.ice, roughness: BV.iceRoughness, metalness: BV.iceMetalness }),
  snowPile: new THREE.MeshStandardMaterial({ color: COLORS.biomes.snow.snowPile, roughness: BV.snowRoughness, flatShading: true }),
  // cracks smoulder at night (emissive raised by setNightGlow)
  crack: new THREE.MeshStandardMaterial({ color: COLORS.ledge.crack, emissive: COLORS.night.crackGlow, emissiveIntensity: 0, roughness: V.crumblyRoughness }),
};
// dry looks, to blend back to when the rain stops
const DRY = {
  rockRoughness: mats.rock.roughness,
  mossRoughness: mats.moss.roughness,
  rimRoughness: mats.rim.roughness,
  rockColor: mats.rock.color.clone(),
  crumblyColor: mats.rockCrumbly.color.clone(),
};
const WET_TINT = new THREE.Color(COLORS.weather.wetRock);
const LOOKS = {
  rock: [new THREE.Color(COLORS.ledge.rockTint), new THREE.Color(COLORS.biomes.snow.rock), new THREE.Color(COLORS.biomes.summit.rock)],
  moss: [new THREE.Color(COLORS.ledge.moss), new THREE.Color(COLORS.biomes.snow.moss), new THREE.Color(COLORS.biomes.summit.moss)],
};

/** The biome look of the rock and the tops ({ crags, snow, summit } weights); applied with the wetness. */
export function setBiomeLook(w) {
  const mix = (out, [a, b, c]) =>
    out.setRGB(a.r * w.crags + b.r * w.snow + c.r * w.summit, a.g * w.crags + b.g * w.snow + c.g * w.summit, a.b * w.crags + b.b * w.snow + c.b * w.summit);
  mix(DRY.rockColor, LOOKS.rock);
  mix(mats.moss.color, LOOKS.moss);
}

/** Snow piled along a rim (snow and summit zones): a bumpy white ring that marks where it gets slippery. */
function snowPile(ledge) {
  const S = BV.snowPile;
  const geo = new THREE.TorusGeometry(ledge.radius - S.tube, S.tube, S.radial, S.segments);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const a = Math.atan2(pos.getY(i), pos.getX(i));
    const z = pos.getZ(i);
    if (z > 0) pos.setZ(i, z + S.bumpHeight * (1 + Math.sin(a * S.bumps + ledge.look * Math.PI * 2))); // bumps on top
  }
  geo.computeVertexNormals();
  const ring = new THREE.Mesh(geo, mats.snowPile);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = ledge.top + S.lift;
  ring.receiveShadow = true;
  return ring;
}

/** Rain sheen: glossier, darker rock and moss (0 = dry, 1 = soaked). Shared by every pillar. */
export function setWetness(w) {
  mats.rock.roughness = lerp(DRY.rockRoughness, WV.wetRoughness, w);
  mats.rockCrumbly.roughness = mats.rock.roughness;
  mats.moss.roughness = lerp(DRY.mossRoughness, WV.wetRoughness, w);
  mats.dust.roughness = mats.moss.roughness;
  mats.rim.roughness = lerp(DRY.rimRoughness, WV.wetRimRoughness, w);
  mats.rock.color.copy(DRY.rockColor).lerp(WET_TINT, w);
  mats.rockCrumbly.color.copy(DRY.crumblyColor).multiply(mats.rock.color);
}

const flagMats = {
  cloth: new THREE.MeshStandardMaterial({ color: COLORS.flag.cloth, roughness: FV.clothRoughness, side: THREE.DoubleSide }),
  pole: new THREE.MeshStandardMaterial({ color: COLORS.flag.pole, roughness: FV.poleRoughness }),
};

/** Checkpoint flag on a ledge top (in the ledge group's frame). */
function buildFlag(ledge) {
  const flag = new THREE.Group();
  const a = ledge.look * Math.PI * 2;
  const r = ledge.radius * rimStartFor(ledge) * FV.offset;
  flag.position.set(Math.sin(a) * r, ledge.top, Math.cos(a) * r);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(FV.poleRadius, FV.poleRadius, FV.poleHeight, FV.poleSegments), flagMats.pole);
  pole.position.y = FV.poleHeight / 2;
  const cloth = new THREE.Mesh(new THREE.BoxGeometry(...FV.clothSize), flagMats.cloth);
  cloth.position.set(FV.clothSize[0] / 2, FV.poleHeight - FV.clothSize[1] / 2, 0);
  for (const m of [pole, cloth]) {
    m.castShadow = true;
    flag.add(m);
  }
  return flag;
}

const anchorMat = new THREE.MeshStandardMaterial({ color: COLORS.anchor.metal, metalness: AV.metalness, roughness: AV.roughness });
const anchorLitMat = anchorMat.clone();
anchorLitMat.emissive = new THREE.Color(COLORS.anchor.glow);
anchorLitMat.emissiveIntensity = AV.glowIntensity;
anchorMat.emissive = new THREE.Color(COLORS.night.anchorGlow); // dark by day, a cool glow at night

/** In the dark, anchors glow and crumbling ledges' cracks smoulder (0 day .. 1 night). */
export function setNightGlow(night) {
  const c = A11Y.highContrast ? A11Y_VIEW.contrastHazardEmissive : 0; // high contrast: they glow by day too
  anchorMat.emissiveIntensity = Math.max(NV.anchorGlow * night, c);
  mats.crack.emissiveIntensity = Math.max(NV.crackGlow * night, c);
}

/** High contrast on / off: strong colours for rims, crumbly ledges, cracks and anchors (shared materials). */
export function setHighContrast(on) {
  const C = COLORS.contrast;
  mats.rim.color.set(on ? C.rim : COLORS.ledge.rim);
  mats.rim.emissive.set(on ? C.rim : COLORS.climber.noGlow);
  mats.rim.emissiveIntensity = on ? A11Y_VIEW.contrastRimEmissive : 0;
  DRY.crumblyColor.set(on ? C.crumbly : COLORS.ledge.crumblyTint);
  mats.rockCrumbly.color.copy(DRY.crumblyColor).multiply(mats.rock.color);
  mats.crack.emissive.set(on ? C.crack : COLORS.night.crackGlow);
  anchorMat.emissive.set(on ? C.anchor : COLORS.night.anchorGlow);
}
const ROCK_LIGHT = new THREE.Color(COLORS.ledge.rockLight);
const ROCK_DARK = new THREE.Color(COLORS.ledge.rockDark);

/** Visual top radius: the collision circle is inscribed in the polygonal top. */
export const visualRadius = (ledge) => ledge.radius / Math.cos(Math.PI / V.sides);

function rockGeometry(ledge) {
  const vr = visualRadius(ledge);
  const height = ledge.top - ledge.bottom;
  const geo = new THREE.CylinderGeometry(vr, vr * V.bottomFlare, height, V.sides, V.heightSegments);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const phase = ledge.look * V.noisePhaseScale;
  const variation = ledge.look - 0.5;
  const light = ROCK_LIGHT.clone().offsetHSL(variation * V.lookHueRange, 0, variation * V.lookLightRange);
  const c = new THREE.Color();
  const half = height / 2;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y < half - 1e-4) {
      // Continuous noise in angle/height so seam vertices stay welded; the top ring stays exact.
      const a = Math.atan2(x, z);
      const depth = (half - y) / height;
      let n = 0;
      for (const w of V.noiseWaves) n += Math.sin(a * w.angle + phase * w.phase + y * w.height) * w.weight;
      const k = 1 + Math.min(1, depth * V.noiseFadeDepth) * (V.noiseBase + V.noiseAmplitude * n);
      pos.setX(i, x * k);
      pos.setZ(i, z * k);
    }
    const t = Math.pow(Math.max(0, Math.min(1, (y + half) / height)), V.colorGradientPower);
    c.copy(ROCK_DARK).lerp(light, t);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function flatOnTop(geo, mat, y) {
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  m.receiveShadow = true;
  return m;
}

function buildLedge(ledge, showFlag) {
  const group = new THREE.Group();
  group.position.set(ledge.x, 0, ledge.z);

  const rock = new THREE.Mesh(rockGeometry(ledge), ledge.crumbly ? mats.rockCrumbly : mats.rock);
  rock.position.y = (ledge.top + ledge.bottom) / 2;
  rock.rotation.y = ledge.look * Math.PI * 2;
  rock.castShadow = true;
  rock.receiveShadow = true;
  group.add(rock);

  const safeR = ledge.radius * rimStartFor(ledge); // rain ledges have a wider slippery rim
  const capMat = ledge.icy ? mats.ice : ledge.crumbly ? mats.dust : mats.moss; // an icy top shows as ice
  group.add(flatOnTop(new THREE.CircleGeometry(safeR, V.capSegments), capMat, ledge.top + V.capLift));
  // The rim ring ends exactly at the collision radius: bare rock outside it means "you fall".
  group.add(flatOnTop(new THREE.RingGeometry(safeR, ledge.radius, V.rimSegments, 1), mats.rim, ledge.top + V.rimLift));
  if (zoneAt(ledge.index) !== 'crags') group.add(snowPile(ledge)); // snow piles on the rims mark them

  if (showFlag && isCheckpointIndex(ledge.index)) group.add(buildFlag(ledge));

  if (ledge.crumbly) {
    for (let i = 0; i < V.cracks; i++) {
      const a = ledge.look * V.crackSpin + i * V.crackAngleStep;
      const variant = (i * V.crackScatter) % V.crackLengthVariants; // a fixed scatter of lengths
      const len = ledge.radius * (V.crackLengthBase + variant * V.crackLengthStep);
      const crack = new THREE.Mesh(new THREE.BoxGeometry(V.crackWidth, V.crackThickness, len), mats.crack);
      crack.position.set(Math.sin(a) * len * 0.5, ledge.top + V.crackLift, Math.cos(a) * len * 0.5);
      crack.rotation.y = a;
      group.add(crack);
    }
  }
  return group;
}

/** A metal ring hanging from a bolt plate; the rope hooks the ring at `anchor`. */
function buildAnchor(anchor) {
  const group = new THREE.Group();
  group.position.set(anchor.x, anchor.y, anchor.z);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(AV.ringRadius, AV.ringTube, ...AV.ringSegments), anchorMat);
  const hang = AV.ringRadius * AV.ringHang; // the ring hangs this far below the anchor point
  ring.position.y = -hang;
  const bolt = new THREE.Mesh(new THREE.CylinderGeometry(AV.boltRadius, AV.boltRadius, AV.boltLength, AV.boltSegments), anchorMat);
  bolt.position.y = hang + AV.boltLength / 2;
  const plate = new THREE.Mesh(new THREE.BoxGeometry(...AV.plateSize), anchorMat);
  plate.position.y = hang + AV.boltLength;
  for (const m of [ring, bolt, plate]) {
    m.castShadow = true;
    group.add(m);
  }
  group.userData.meshes = [ring, bolt, plate];
  return group;
}

/** How far a collapsed pillar has fallen at run time t (0 before it collapses). */
export function collapseDrop(ledge, t) {
  if (ledge.collapseTime === null || t < ledge.collapseTime) return 0;
  const since = t - ledge.collapseTime;
  return 0.5 * V.collapseGravity * since * since;
}

function disposeGroup(group) {
  group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
  });
}

export class WorldView {
  constructor(scene) {
    this.scene = scene;
    this.items = new Map(); // ledge index -> { ledge, group, anchorGroup, drop, cylinder }
    this.lit = null; // anchor group currently glowing
    this.cylinders = []; // reused camera collision list
    this.rocks = []; // reused line-of-sight list
    this.showFlags = true; // checkpoint flags (off in the daily climb, which has no checkpoints)
  }

  reset() {
    for (const item of this.items.values()) this.#remove(item);
    this.items.clear();
  }

  #remove(item) {
    this.scene.remove(item.group);
    disposeGroup(item.group);
    if (item.anchorGroup) {
      this.scene.remove(item.anchorGroup);
      disposeGroup(item.anchorGroup);
      if (this.lit === item.anchorGroup) this.lit = null;
    }
  }

  /** Make the anchor that the grip would hook glow (null for none). */
  highlightAnchor(anchor) {
    let group = null;
    if (anchor) {
      for (const item of this.items.values()) {
        if (item.ledge.anchor === anchor) group = item.anchorGroup;
      }
    }
    if (group === this.lit) return;
    if (this.lit) for (const m of this.lit.userData.meshes) m.material = anchorMat;
    if (group) for (const m of group.userData.meshes) m.material = anchorLitMat;
    this.lit = group;
  }

  /**
   * Sync meshes with the course window around `index` and animate crumbles and
   * collapses at run time `time` (seconds). Crumble/collapse visuals are pure
   * functions of time (from ledge.crumbleStart / ledge.collapseTime), so the fall
   * replay can show any moment, backwards too.
   */
  update(dt, course, index, time, spanTo = index) {
    // spanTo: in the race the window covers both players (index..spanTo)
    const from = Math.max(0, Math.min(index, spanTo) - V.behind);
    const to = Math.max(index, spanTo) + V.ahead;
    course.ensure(to + 1);
    for (let i = from; i <= to; i++) {
      if (this.items.has(i)) continue;
      const ledge = course.ledges[i];
      // A collapsed ledge is gone once its fall has carried it out of view: never rebuild it then.
      if (collapseDrop(ledge, time) > V.removeAfterDrop) continue;
      // moving ledges are built at their rest position and moved as a whole each frame
      const group = buildLedge(ledge.motion ? { ...ledge, ...ledge.motion.base } : ledge, this.showFlags);
      this.scene.add(group);
      const anchorGroup = ledge.anchor ? buildAnchor(ledge.anchor) : null;
      if (anchorGroup) this.scene.add(anchorGroup);
      const vr = visualRadius(ledge);
      this.items.set(i, {
        ledge,
        group,
        anchorGroup,
        drop: 0,
        cylinder: {
          x: ledge.x,
          z: ledge.z,
          radius: vr * V.cameraRadiusScale + V.cameraRadiusPad,
          top: ledge.top + V.cameraTopPad,
          bottom: ledge.bottom,
        },
        // the rock as drawn (for line-of-sight checks): visual radius, slightly widened for flare and bumps
        rock: { x: ledge.x, z: ledge.z, radius: vr * REPLAY.rockRadiusScale, top: ledge.top, bottom: ledge.bottom },
      });
    }
    for (const [i, item] of this.items) {
      const l = item.ledge;
      item.drop = collapseDrop(l, time);
      if (i < from || i > to || item.drop > V.removeAfterDrop) {
        this.#remove(item);
        this.items.delete(i);
        continue;
      }
      const g = item.group;
      const c = item.cylinder;
      if (l.motion) {
        const base = l.motion.base;
        g.position.set(l.x, l.top - base.top, l.z);
        c.x = l.x;
        c.z = l.z;
        c.top = l.top + V.cameraTopPad;
        item.rock.x = l.x;
        item.rock.z = l.z;
        item.rock.top = l.top;
        continue;
      }
      g.position.set(l.x, 0, l.z);
      g.rotation.set(0, 0, 0);
      c.top = l.top + V.cameraTopPad - item.drop; // the camera volume falls with the pillar
      c.bottom = l.bottom - item.drop;
      item.rock.top = l.top - item.drop;
      item.rock.bottom = l.bottom - item.drop;
      if (l.collapseTime !== null && time >= l.collapseTime) {
        const since = time - l.collapseTime;
        g.position.y = -item.drop;
        g.rotation.set(since * V.collapseSpinX, 0, since * V.collapseSpinZ);
      } else if (l.crumbleStart !== null && time >= l.crumbleStart) {
        const urgency = Math.min(1, (time - l.crumbleStart) / CRUMBLE.delay);
        const amp = (V.shakeBase + urgency * V.shakeExtra) * (A11Y.reducedMotion ? A11Y_VIEW.reducedShake : 1);
        g.position.x = l.x + Math.sin(time * V.shakeFreqX) * amp;
        g.position.z = l.z + Math.cos(time * V.shakeFreqZ) * amp;
      }
    }
  }

  /** The rock as drawn, at its current height, for line-of-sight checks. Reuses one array. */
  rockCylinders() {
    const out = this.rocks;
    out.length = 0;
    for (const item of this.items.values()) out.push(item.rock);
    return out;
  }

  /** Collision volumes for the camera (slightly fatter than the rock meshes). Reuses one array. */
  cameraCylinders() {
    const out = this.cylinders;
    out.length = 0;
    for (const item of this.items.values()) {
      out.push(item.cylinder);
    }
    return out;
  }
}
