// The climber: a stout little bald mountaineer built from primitives, with a
// glossy head, ginger moustache, red scarf and mustard backpack. Origin is at
// the feet; the model faces +Z. Proportions are in SHAPE, pose tuning in
// viewConfig POSE, colours in theme COLORS.climber.

import * as THREE from 'three';
import { COLORS } from '../theme.js';
import { POSE, GHOST_VIEW, CAP_VIEW, CLIMBER_MATERIAL, A11Y_VIEW, CLIMBER_VIEW } from '../viewConfig.js';
import { A11Y } from './accessibility.js';
import { buildCapModel } from './cap.js';

/** Body proportions in metres (the climber is about 1.9 m to the top of the head). */
const SHAPE = {
  hipY: 0.72,
  legX: 0.13,
  leg: { radius: 0.11, length: 0.38, offsetY: -0.3 },
  boot: { size: [0.2, 0.14, 0.3], y: -0.65, z: 0.04 },
  torso: { radius: 0.27, length: 0.32, y: 1.04 },
  pack: { size: [0.42, 0.46, 0.22], y: 1.08, z: -0.3 },
  roll: { radius: 0.09, length: 0.5, y: 1.37, z: -0.3 },
  shoulder: { x: 0.34, y: 1.28 },
  arm: { radius: 0.075, length: 0.34, offsetY: -0.25 },
  hand: { radius: 0.085, y: -0.5 },
  scarf: { radius: 0.19, tube: 0.075, y: 1.36 },
  scarfTail: { pos: [0.08, 1.36, -0.18], size: [0.12, 0.04, 0.42], offsetZ: -0.2 },
  headY: 1.62,
  skull: { radius: 0.28, stretchY: 1.05 },
  ear: { radius: 0.065, x: 0.27, y: -0.02 },
  eye: { radius: 0.036, x: 0.095, y: 0.03, z: 0.245 },
  brow: { size: [0.1, 0.022, 0.03], x: 0.1, y: 0.1, z: 0.245, tilt: 0.18 },
  moustache: { radius: 0.035, length: 0.12, x: 0.07, y: -0.1, z: 0.25, droop: 0.35 },
  nose: { radius: 0.055, y: -0.03, z: 0.28 },
};

/** Geometry detail (radial / height segments) per body part. */
const SEGMENTS = {
  limb: [4, 10],
  torso: [6, 14],
  roll: 12,
  hand: [12, 10],
  scarf: [8, 18],
  skull: [32, 24],
  small: [10, 8], // ears, eyes
  moustache: [4, 8],
  nose: [12, 10],
};

function mesh(geo, mat, { x = 0, y = 0, z = 0, shadow = true } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = false;
  return m;
}

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Translucent, shadowless look for the ghost (climber and its cap). Each part
 * keeps its colour, tinted towards the ghost blue, so the ghost shows the
 * outfit its run was climbed in.
 */
export function applyGhostLook(root) {
  const body = new THREE.Color(COLORS.ghost.body);
  const byColor = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const hex = o.material.color ? o.material.color.getHex() : body.getHex();
    if (!byColor.has(hex)) {
      byColor.set(
        hex,
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(hex).lerp(body, GHOST_VIEW.tint),
          emissive: COLORS.ghost.glow,
          emissiveIntensity: GHOST_VIEW.emissiveIntensity,
          transparent: true,
          opacity: GHOST_VIEW.opacity,
          depthWrite: false,
        }),
      );
    }
    o.material.dispose();
    o.material = byColor.get(hex);
    o.castShadow = false;
    o.renderOrder = 1;
  });
}

/** Soft round glint texture drawn procedurally (no image asset). */
function glintTexture() {
  const size = CAP_VIEW.glintTextureSize;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, alpha] of CAP_VIEW.glintStops) grad.addColorStop(at, `rgba(${COLORS.climber.glintMask}, ${alpha})`);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

export class PlayerView {
  /** @param {{ghost?: boolean}} opts  ghost: a translucent, shadowless copy (the best-run replay) */
  /** palette: colour overrides for COLORS.climber (the second race player) */
  constructor({ ghost = false, palette = null, build = 'sturdy' } = {}) {
    this.palette = palette;
    this.build = build; // 'sturdy' | 'wiry': each climber's own look (core/climber.js)
    this.root = new THREE.Group();
    this.rig = new THREE.Group();
    this.root.add(this.rig);
    this.squash = 0; // landing squash impulse
    this.time = 0;
    this.hand = { x: 0, y: 0, z: 0 }; // where the rope leaves the hands while swinging
    this._ropeDir = new THREE.Vector3();
    this._tilt = new THREE.Quaternion();
    this._yaw = new THREE.Quaternion();
    this.ghost = ghost;
    this.#build();
    this.#buildCap();
    if (build === 'wiry') this.#wiry();
    if (ghost) applyGhostLook(this.root);
    this.bald = null; // last applied shine state
  }

  /** The wiry climber: slimmer and taller, with glacier goggles hung round his neck (under the scarf). */
  #wiry() {
    const W = CLIMBER_VIEW.wiry;
    this.root.scale.set(...W.scale);
    const G = W.goggles;
    const strap = new THREE.Mesh(new THREE.TorusGeometry(G.radius, G.tube, G.radial, G.segments), new THREE.MeshStandardMaterial({ color: COLORS.wiryGear.strap, roughness: G.strapRoughness }));
    strap.rotation.x = Math.PI / 2;
    strap.position.y = G.y;
    this.rig.add(strap);
    const lensMat = new THREE.MeshStandardMaterial({ color: COLORS.wiryGear.lens, roughness: G.lensRoughness, metalness: G.lensMetalness });
    for (const side of [-1, 1]) {
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(G.lensRadius, G.lensRadius, G.lensDepth, G.segments), lensMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(side * G.lensX, G.y, G.lensZ);
      this.rig.add(lens);
    }
  }

  /** The woolly cap on the head, and the sun glint shown when it is gone. */
  #buildCap() {
    this.cap = buildCapModel(this.palette);
    this.cap.position.y = CAP_VIEW.onHeadY;
    this.head.add(this.cap);
    if (this.ghost) return;
    this.glint = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glintTexture(),
        color: COLORS.climber.headShine,
        transparent: true,
        opacity: CAP_VIEW.glintOpacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.glint.position.y = CAP_VIEW.glintY;
    this.glint.visible = false;
    this.head.add(this.glint);
  }

  /** Cap on: normal head. Cap off: the bare head shines in the sun. */
  #setBald(bald, t) {
    this.cap.visible = !bald;
    if (this.ghost) return;
    if (bald) {
      const pulse = 1 + Math.sin(t * CAP_VIEW.glintPulseSpeed) * CAP_VIEW.glintPulseAmount;
      this.glint.scale.setScalar(CAP_VIEW.glintSize * pulse);
    }
    if (bald === this.bald) return;
    this.bald = bald;
    const head = this.materials.head;
    head.envMapIntensity = bald ? CAP_VIEW.shineEnvIntensity : CLIMBER_MATERIAL.headEnvIntensity;
    head.emissive.set(bald ? COLORS.climber.headShine : COLORS.climber.noGlow);
    head.emissiveIntensity = bald ? CAP_VIEW.shineEmissive : 0;
    this.glint.visible = bald;
  }

  #build() {
    const C = this.palette ? { ...COLORS.climber, ...this.palette } : COLORS.climber;
    const cloth = (color) => new THREE.MeshStandardMaterial({ color, roughness: CLIMBER_MATERIAL.clothRoughness });
    const mats = {
      head: new THREE.MeshPhysicalMaterial({
        color: C.skin,
        roughness: CLIMBER_MATERIAL.headRoughness,
        clearcoat: CLIMBER_MATERIAL.headClearcoat,
        clearcoatRoughness: CLIMBER_MATERIAL.headClearcoatRoughness,
        envMapIntensity: CLIMBER_MATERIAL.headEnvIntensity,
      }),
      skin: new THREE.MeshStandardMaterial({ color: C.skin, roughness: CLIMBER_MATERIAL.skinRoughness }),
      jacket: cloth(C.jacket),
      pants: cloth(C.pants),
      boots: cloth(C.boots),
      pack: cloth(C.pack),
      roll: cloth(C.roll),
      scarf: cloth(C.scarf),
      moustache: cloth(C.moustache),
      eyes: new THREE.MeshStandardMaterial({ color: C.eyes, roughness: CLIMBER_MATERIAL.eyeRoughness }),
    };
    this.materials = mats;
    const S = SHAPE;
    const rig = this.rig;

    // legs (pivot at the hip)
    this.legs = [-1, 1].map((side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * S.legX, S.hipY, 0);
      pivot.add(mesh(new THREE.CapsuleGeometry(S.leg.radius, S.leg.length, ...SEGMENTS.limb), mats.pants, { y: S.leg.offsetY }));
      pivot.add(mesh(new THREE.BoxGeometry(...S.boot.size), mats.boots, { y: S.boot.y, z: S.boot.z }));
      rig.add(pivot);
      return pivot;
    });

    // torso + backpack
    rig.add(mesh(new THREE.CapsuleGeometry(S.torso.radius, S.torso.length, ...SEGMENTS.torso), mats.jacket, { y: S.torso.y }));
    rig.add(mesh(new THREE.BoxGeometry(...S.pack.size), mats.pack, { y: S.pack.y, z: S.pack.z }));
    const roll = mesh(new THREE.CylinderGeometry(S.roll.radius, S.roll.radius, S.roll.length, SEGMENTS.roll), mats.roll, {
      y: S.roll.y,
      z: S.roll.z,
    });
    roll.rotation.z = Math.PI / 2;
    rig.add(roll);

    // arms (pivot at the shoulder)
    this.arms = [-1, 1].map((side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * S.shoulder.x, S.shoulder.y, 0);
      pivot.add(mesh(new THREE.CapsuleGeometry(S.arm.radius, S.arm.length, ...SEGMENTS.limb), mats.jacket, { y: S.arm.offsetY }));
      pivot.add(mesh(new THREE.SphereGeometry(S.hand.radius, ...SEGMENTS.hand), mats.skin, { y: S.hand.y }));
      rig.add(pivot);
      return pivot;
    });

    // scarf
    const scarf = mesh(new THREE.TorusGeometry(S.scarf.radius, S.scarf.tube, ...SEGMENTS.scarf), mats.scarf, { y: S.scarf.y });
    scarf.rotation.x = Math.PI / 2;
    rig.add(scarf);
    this.scarfTail = new THREE.Group();
    this.scarfTail.position.set(...S.scarfTail.pos);
    this.scarfTail.rotation.order = 'YXZ'; // pitch first, then swing downwind
    this.scarfTail.add(mesh(new THREE.BoxGeometry(...S.scarfTail.size), mats.scarf, { z: S.scarfTail.offsetZ }));
    rig.add(this.scarfTail);

    // head
    this.head = new THREE.Group();
    this.head.position.y = S.headY;
    rig.add(this.head);
    const skull = mesh(new THREE.SphereGeometry(S.skull.radius, ...SEGMENTS.skull), mats.head);
    skull.scale.set(1, S.skull.stretchY, 1);
    this.head.add(skull);
    for (const side of [-1, 1]) {
      this.head.add(mesh(new THREE.SphereGeometry(S.ear.radius, ...SEGMENTS.small), mats.skin, { x: side * S.ear.x, y: S.ear.y }));
      this.head.add(
        mesh(new THREE.SphereGeometry(S.eye.radius, ...SEGMENTS.small), mats.eyes, { x: side * S.eye.x, y: S.eye.y, z: S.eye.z, shadow: false }),
      );
      const brow = mesh(new THREE.BoxGeometry(...S.brow.size), mats.moustache, {
        x: side * S.brow.x,
        y: S.brow.y,
        z: S.brow.z,
        shadow: false,
      });
      brow.rotation.z = -side * S.brow.tilt;
      this.head.add(brow);
      const M = S.moustache;
      const tuft = mesh(new THREE.CapsuleGeometry(M.radius, M.length, ...SEGMENTS.moustache), mats.moustache, {
        x: side * M.x,
        y: M.y,
        z: M.z,
        shadow: false,
      });
      tuft.rotation.z = side * (Math.PI / 2 - M.droop);
      this.head.add(tuft);
    }
    this.head.add(mesh(new THREE.SphereGeometry(S.nose.radius, ...SEGMENTS.nose), mats.skin, { y: S.nose.y, z: S.nose.z, shadow: false }));
  }

  /** Called on touchdown with the impact speed. */
  land(impact) {
    this.squash = Math.min(1, impact / POSE.impactForFullSquash);
  }

  /**
   * Pose the climber.
   * @param {object} s  { state, pos, yaw, power, vel, wind, cause, anchor, capOn }  anchor: rope anchor while swinging
   */
  update(dt, s) {
    const P = POSE;
    this.time += dt;
    const t = this.time;
    this.root.position.set(s.pos.x, s.pos.y, s.pos.z);
    if (s.state === 'swinging' && s.anchor) this.#hangFrom(s.anchor, s.pos, s.yaw);
    else this.root.rotation.set(0, s.yaw, 0);
    this.squash = Math.max(0, this.squash - dt * P.squashDecay);

    let crouch = 0;
    let armX = 0;
    let armZ = P.idleArmZ;
    let legX = 0;
    let headTilt = 0;
    let lean = 0;

    if (s.state === 'charging') {
      crouch = s.power;
      armX = P.chargeArmSwing * s.power;
      headTilt = P.chargeHeadTilt * s.power;
    } else if (s.state === 'air' || s.state === 'over') {
      const falling = s.cause !== 'missed' || s.vel.y < -P.fallSpeed;
      if (falling) {
        armX = P.flailArmX + Math.sin(t * P.flailArmXFreq) * P.flailArmXAmp;
        armZ = P.flailArmZ + Math.sin(t * P.flailArmZFreq) * P.flailArmZAmp;
        legX = Math.sin(t * P.flailLegFreq) * P.flailLegAmp;
        headTilt = P.flailHeadTilt;
      } else {
        const up = Math.max(0, Math.min(1, s.vel.y / P.jumpRiseSpeed));
        armX = P.jumpArmRaise * up + P.jumpArmBase;
        armZ = P.jumpArmZ;
        legX = P.jumpLegTuck * up;
        lean = P.jumpLean;
      }
    } else if (s.state === 'swinging') {
      armX = P.swingArmX;
      armZ = P.swingArmZ;
      legX = Math.sin(t * P.swingLegFreq) * P.swingLegAmp;
    } else if (s.state === 'staggering') {
      armZ = P.staggerArmZ + Math.sin(t * P.staggerWobbleFreq) * P.staggerWobbleAmp;
      armX = Math.sin(t * P.staggerWobbleFreq * 0.5) * P.staggerWobbleAmp;
      lean = P.staggerLean;
    } else if (s.state === 'sliding') {
      armZ = P.slideArmZ;
      lean = P.slideLean;
    } else {
      armX = Math.sin(t * P.idleBreathSpeed) * P.idleBreathArm;
      headTilt = Math.sin(t * P.idleHeadSpeed) * P.idleHeadTilt;
    }

    const sq = Math.max(crouch * P.crouchSquash, this.squash * P.landSquash) * (A11Y.reducedMotion ? A11Y_VIEW.reducedSquash : 1);
    this.rig.scale.set(1 + sq * P.squashWiden, 1 - sq, 1 + sq * P.squashWiden);
    this.rig.rotation.x = lean;
    this.arms.forEach((a, i) => {
      const side = i === 0 ? -1 : 1;
      a.rotation.x = armX;
      a.rotation.z = side * armZ;
    });
    this.legs.forEach((l, i) => {
      l.rotation.x = legX * (i === 0 ? 1 : -1);
    });
    this.head.rotation.x = headTilt;
    this.#setBald(s.capOn === false, t);
    this.#poseScarf(t, s.yaw, s.wind);
  }

  /** Tilt the whole climber so he hangs along the rope, and update the hand point. */
  #hangFrom(anchor, feet, yaw) {
    const n = this._ropeDir.set(anchor.x - feet.x, anchor.y - feet.y, anchor.z - feet.z);
    const len = n.length() || 1;
    n.divideScalar(len);
    this._yaw.setFromAxisAngle(UP, yaw);
    this.root.quaternion.copy(this._tilt.setFromUnitVectors(UP, n)).multiply(this._yaw);
    const h = Math.min(POSE.ropeHandHeight, len);
    this.hand.x = feet.x + n.x * h;
    this.hand.y = feet.y + n.y * h;
    this.hand.z = feet.z + n.z * h;
  }

  /** The scarf tail streams downwind (wind is in world space; convert to local). */
  #poseScarf(t, yaw, wind) {
    const P = POSE;
    const c = Math.cos(-yaw);
    const sn = Math.sin(-yaw);
    const lx = wind.x * c + wind.z * sn;
    const lz = -wind.x * sn + wind.z * c;
    const strength = Math.min(1, Math.hypot(lx, lz) / P.scarfWindFull);
    // tail points along -Z when its group yaw is 0; aim it downwind
    const downwind = Math.atan2(-lx, -lz);
    this.scarfTail.rotation.y = strength > P.scarfMinWind ? downwind * strength : 0;
    // negative pitch lets it hang; stronger wind lifts it towards horizontal
    const flutter =
      Math.sin(t * (P.scarfFlutterBase + strength * P.scarfFlutterWind)) * P.scarfFlutterAmp * (P.scarfFlutterMin + strength);
    this.scarfTail.rotation.x = -(P.scarfHang - strength * P.scarfLift) + flutter;
  }
}
