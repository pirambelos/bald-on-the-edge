// Small gameplay visuals: the aim arrow at the climber's feet and wind
// streaks that drift with the current wind.

import * as THREE from 'three';
import { createRng } from '../core/rng.js';
import { COLORS } from '../theme.js';
import { EFFECTS, ANCHOR_VIEW, WEATHER_VIEW, BIOME_VIEW } from '../viewConfig.js';

export class AimArrow {
  constructor() {
    const A = EFFECTS.arrow;
    const shape = new THREE.Shape();
    // unit-length arrow pointing along +Y in shape space (mapped to +Z on the ground)
    shape.moveTo(-A.shaftHalfWidth, 0);
    shape.lineTo(A.shaftHalfWidth, 0);
    shape.lineTo(A.shaftHalfWidth, A.headStart);
    shape.lineTo(A.headHalfWidth, A.headStart);
    shape.lineTo(0, 1);
    shape.lineTo(-A.headHalfWidth, A.headStart);
    shape.lineTo(-A.shaftHalfWidth, A.headStart);
    shape.closePath();
    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(Math.PI / 2); // shape +Y -> world +Z, lying flat
    this.low = new THREE.Color(COLORS.effects.powerLow);
    this.high = new THREE.Color(COLORS.effects.powerHigh);
    this.material = new THREE.MeshBasicMaterial({
      color: this.low.clone(),
      transparent: true,
      opacity: A.opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.renderOrder = 2;
    this.mesh.position.z = A.start;
    this.group = new THREE.Group();
    this.group.add(this.mesh);
  }

  update(visible, pos, yaw, power) {
    const A = EFFECTS.arrow;
    this.group.visible = visible;
    if (!visible) return;
    this.group.position.set(pos.x, pos.y + A.lift, pos.z);
    this.group.rotation.y = yaw;
    this.mesh.scale.set(1 + power * A.powerWidth, 1, A.baseLength + power * A.powerLength);
    this.material.color.copy(this.low).lerp(this.high, power);
  }
}

/** A straight rope between the climber's hands and an anchor. */
export class RopeView {
  /** color: the rope of the outfit (default: the anchor rope colour) */
  constructor({ ghost = false, color = COLORS.anchor.rope } = {}) {
    this.positions = new Float32Array(6);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.material = new THREE.LineBasicMaterial({
      color,
      transparent: ghost,
      opacity: ghost ? ANCHOR_VIEW.ghostRopeOpacity : ANCHOR_VIEW.ropeOpacity,
    });
    this.line = new THREE.Line(geo, this.material);
    this.line.frustumCulled = false;
    this.line.visible = false;
  }

  setColor(color) {
    this.material.color.set(color);
  }

  /** Show the rope from `hand` to `anchor`, or hide it when anchor is null. */
  update(hand, anchor) {
    this.line.visible = Boolean(anchor);
    if (!anchor) return;
    const p = this.positions;
    p[0] = hand.x;
    p[1] = hand.y;
    p[2] = hand.z;
    p[3] = anchor.x;
    p[4] = anchor.y;
    p[5] = anchor.z;
    this.line.geometry.attributes.position.needsUpdate = true;
  }
}

/** Raindrops: short streaks falling around a point, slanted by the wind. */
export class RainView {
  constructor() {
    const R = WEATHER_VIEW.rain;
    const rng = createRng(R.seed);
    this.offsets = new Float32Array(R.count * 3);
    for (let i = 0; i < R.count; i++) {
      for (let k = 0; k < 3; k++) this.offsets[i * 3 + k] = rng.range(-0.5, 0.5) * R.box[k];
    }
    this.positions = new Float32Array(R.count * 6);
    this.active = R.count; // how many are drawn (the graphics level's share)
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.material = new THREE.LineBasicMaterial({ color: COLORS.weather.rainDrop, transparent: true, opacity: 0, depthWrite: false });
    this.lines = new THREE.LineSegments(geo, this.material);
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    this.brightness = 1; // dimmed at night
  }

  /** Draw only this share of the particles (the graphics level); applies at once. */
  setQuality(fraction) {
    const total = this.positions.length / 6;
    this.active = Math.max(1, Math.round(total * Math.min(1, Math.max(0, fraction))));
    this.lines.geometry.setDrawRange(0, this.active * 2);
  }

  /** @param {number} amount  0..1 rain strength (fades the drops in and out) */
  update(dt, cx, cy, cz, wind, amount) {
    const R = WEATHER_VIEW.rain;
    this.lines.visible = amount > R.minAmount;
    if (!this.lines.visible) return;
    this.material.opacity = R.opacity * amount * this.brightness;
    const [bx, by, bz] = R.box;
    const vx = wind.x * R.windDrift;
    const vz = wind.z * R.windDrift;
    const vy = -R.fallSpeed;
    const len = R.length / R.fallSpeed;
    const o = this.offsets;
    const p = this.positions;
    for (let i = 0; i < this.active; i++) {
      o[i * 3] = wrap(o[i * 3] + vx * dt, bx);
      o[i * 3 + 1] = wrap(o[i * 3 + 1] + vy * dt, by);
      o[i * 3 + 2] = wrap(o[i * 3 + 2] + vz * dt, bz);
      const x = cx + o[i * 3];
      const y = cy + o[i * 3 + 1];
      const z = cz + o[i * 3 + 2];
      p[i * 6] = x;
      p[i * 6 + 1] = y;
      p[i * 6 + 2] = z;
      p[i * 6 + 3] = x - vx * len;
      p[i * 6 + 4] = y - vy * len;
      p[i * 6 + 5] = z - vz * len;
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
  }
}

const wrap = (v, size) => ((((v + size / 2) % size) + size) % size) - size / 2;

export class WindStreaks {
  constructor() {
    const S = EFFECTS.streaks;
    const rng = createRng(S.seed);
    this.offsets = new Float32Array(S.count * 3);
    for (let i = 0; i < S.count; i++) {
      for (let k = 0; k < 3; k++) this.offsets[i * 3 + k] = rng.range(-0.5, 0.5) * S.box[k];
    }
    this.positions = new Float32Array(S.count * 6);
    this.active = S.count; // how many are drawn (the graphics level's share)
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.material = new THREE.LineBasicMaterial({ color: COLORS.effects.streak, transparent: true, opacity: 0, depthWrite: false });
    this.lines = new THREE.LineSegments(geo, this.material);
    this.lines.frustumCulled = false;
    this.brightness = 1; // dimmed at night
  }

  /** Draw only this share of the particles (the graphics level); applies at once. */
  setQuality(fraction) {
    const total = this.positions.length / 6;
    this.active = Math.max(1, Math.round(total * Math.min(1, Math.max(0, fraction))));
    this.lines.geometry.setDrawRange(0, this.active * 2);
  }

  /** Centre the streak volume at (cx, cy, cz) and drift it with the wind. */
  update(dt, cx, cy, cz, wind) {
    const S = EFFECTS.streaks;
    const [bx, , bz] = S.box;
    const strength = Math.hypot(wind.x, wind.z);
    this.material.opacity = Math.min(S.maxOpacity, strength * S.opacityPerWind) * this.brightness;
    const speed = S.baseSpeed + strength * S.speedPerWind;
    const nx = strength > 1e-6 ? wind.x / strength : 0;
    const nz = strength > 1e-6 ? wind.z / strength : 0;
    const len = S.baseLength + strength * S.lengthPerWind;
    const o = this.offsets;
    const p = this.positions;
    for (let i = 0; i < this.active; i++) {
      o[i * 3] = wrap(o[i * 3] + nx * speed * dt, bx);
      o[i * 3 + 2] = wrap(o[i * 3 + 2] + nz * speed * dt, bz);
      const x = cx + o[i * 3];
      const y = cy + o[i * 3 + 1];
      const z = cz + o[i * 3 + 2];
      p[i * 6] = x;
      p[i * 6 + 1] = y;
      p[i * 6 + 2] = z;
      p[i * 6 + 3] = x - nx * len;
      p[i * 6 + 4] = y;
      p[i * 6 + 5] = z - nz * len;
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
  }
}

/**
 * Biome particles around the camera: gentle falling snow in the snow zone,
 * fast spindrift blown along by the wind at the summit (blended by the two
 * amounts). Short streaks like the raindrops; nothing is allocated per frame.
 */
export class SnowView {
  constructor() {
    const F = BIOME_VIEW.flakes;
    const rng = createRng(F.seed);
    this.offsets = new Float32Array(F.count * 3);
    for (let i = 0; i < F.count; i++) {
      for (let k = 0; k < 3; k++) this.offsets[i * 3 + k] = rng.range(-0.5, 0.5) * F.box[k];
    }
    this.positions = new Float32Array(F.count * 6);
    this.active = F.count; // how many are drawn (the graphics level's share)
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.material = new THREE.LineBasicMaterial({ color: COLORS.biomes.snow.flake, transparent: true, opacity: 0, depthWrite: false });
    this.lines = new THREE.LineSegments(geo, this.material);
    this.lines.frustumCulled = false;
    this.lines.visible = false;
  }

  /** Draw only this share of the particles (the graphics level); applies at once. */
  setQuality(fraction) {
    const total = this.positions.length / 6;
    this.active = Math.max(1, Math.round(total * Math.min(1, Math.max(0, fraction))));
    this.lines.geometry.setDrawRange(0, this.active * 2);
  }

  /** @param {number} snow  0..1 snow-zone look; summit: 0..1 summit look */
  update(dt, cx, cy, cz, wind, snow, summit) {
    const F = BIOME_VIEW.flakes;
    const amount = Math.min(1, snow + summit);
    this.lines.visible = amount > F.minAmount;
    if (!this.lines.visible) return;
    const s = amount > 0 ? summit / amount : 0; // how summit-like
    this.material.opacity = F.opacity * amount;
    const drift = F.driftSnow + (F.driftSummit - F.driftSnow) * s;
    const vx = wind.x * drift;
    const vz = wind.z * drift;
    const vy = -(F.fallSnow + (F.fallSummit - F.fallSnow) * s);
    const speed = Math.hypot(vx, vy, vz) || 1;
    const len = Math.max(F.minLength, F.length * speed) / speed;
    const [bx, by, bz] = F.box;
    const o = this.offsets;
    const p = this.positions;
    for (let i = 0; i < this.active; i++) {
      o[i * 3] = wrap(o[i * 3] + vx * dt, bx);
      o[i * 3 + 1] = wrap(o[i * 3 + 1] + vy * dt, by);
      o[i * 3 + 2] = wrap(o[i * 3 + 2] + vz * dt, bz);
      const x = cx + o[i * 3];
      const y = cy + o[i * 3 + 1];
      const z = cz + o[i * 3 + 2];
      p[i * 6] = x;
      p[i * 6 + 1] = y;
      p[i * 6 + 2] = z;
      p[i * 6 + 3] = x - vx * len;
      p[i * 6 + 4] = y - vy * len;
      p[i * 6 + 5] = z - vz * len;
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
  }
}
