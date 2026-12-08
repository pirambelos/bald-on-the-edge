// Mountain wildlife drawn from the rules in core/wildlife.js: goats (a simple
// low-poly goat and the rock outcrop it waits on beside its ledge) placed from
// goatAt(time), and flocks of birds, resting on their ledge until a flight
// record exists for them, then from birdAt(flight, time since takeoff). Both
// pure functions of the course, the run time and the run's flights, so the
// fall replay shows them exactly as they were. Models are pooled per ledge.

import * as THREE from 'three';
import { goatAt, birdAt, restingBird, flockCenter } from '../core/wildlife.js';
import { COLORS } from '../theme.js';
import { LEDGE_VIEW, WILDLIFE_VIEW as V, A11Y_VIEW } from '../viewConfig.js';
import { A11Y } from './accessibility.js';

const mat = (color) => new THREE.MeshStandardMaterial({ color, roughness: V.goat.roughness, flatShading: true });
const goatMats = {
  coat: mat(COLORS.wildlife.goatCoat),
  face: mat(COLORS.wildlife.goatFace),
  horn: mat(COLORS.wildlife.goatHorn),
  hoof: mat(COLORS.wildlife.goatHoof),
};
const outcropMat = mat(COLORS.wildlife.outcrop);
const birdMat = new THREE.MeshStandardMaterial({ color: COLORS.wildlife.bird, roughness: V.bird.roughness });
const wingMat = new THREE.MeshStandardMaterial({ color: COLORS.wildlife.birdWing, roughness: V.bird.roughness, side: THREE.DoubleSide });

function box(size, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function buildGoat() {
  const G = V.goat;
  const root = new THREE.Group();
  root.add(box(G.body, goatMats.coat, 0, G.bodyY, 0));
  const legs = [];
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * G.legX, G.bodyY - G.body[1] / 2 + 0.02, sz * G.legZ);
    pivot.add(box(G.leg, goatMats.hoof, 0, -G.leg[1] / 2, 0));
    root.add(pivot);
    legs.push({ pivot, phase: sx * sz > 0 ? 0 : Math.PI });
  }
  root.add(box(G.neck, goatMats.coat, 0, G.neckY, G.neckZ));
  root.add(box(G.head, goatMats.face, 0, G.headY, G.headZ));
  root.add(box(G.beard, goatMats.coat, 0, G.headY - G.head[1] / 2 - G.beard[1] / 2 + 0.02, G.headZ + G.head[2] / 3));
  for (const sx of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(G.horn.radius, G.horn.length, G.horn.segments), goatMats.horn);
    horn.position.set(sx * G.horn.x, G.headY + G.head[1] / 2 + G.horn.length / 3, G.headZ - G.head[2] / 4);
    horn.rotation.x = -G.horn.tilt;
    root.add(horn);
  }
  return { root, legs };
}

function buildBird() {
  const B = V.bird;
  const root = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, ...B.segments), birdMat);
  body.scale.set(...B.body);
  root.add(body);
  const wings = [-1, 1].map((side) => {
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, B.wingDepth / 2, 0, 0, -B.wingDepth / 2, side * B.wingSpan, 0, 0], 3));
    shape.computeVertexNormals();
    const wing = new THREE.Mesh(shape, wingMat);
    root.add(wing);
    return { wing, side };
  });
  return { root, wings };
}

/** High contrast: the goat glows in a strong colour so it stands out on the ledge. */
export function setGoatContrast(on) {
  goatMats.coat.emissive.set(on ? COLORS.contrast.goat : COLORS.climber.noGlow);
  goatMats.coat.emissiveIntensity = on ? A11Y_VIEW.contrastHazardEmissive : 0;
}

export class WildlifeView {
  constructor(scene) {
    this.scene = scene;
    this.goats = new Map(); // ledge index -> { model, outcrop }
    this.flocks = new Map(); // ledge index -> { group, birds }
    this.g = {}; // goatAt scratch
    this.b = {}; // birdAt scratch
    this.c = {}; // flockCenter scratch
  }

  reset() {
    for (const k of [...this.goats.keys()]) this.#dropGoat(k);
    for (const k of [...this.flocks.keys()]) this.#dropFlock(k);
  }

  #dropGoat(k) {
    const item = this.goats.get(k);
    this.scene.remove(item.model.root, item.outcrop);
    this.goats.delete(k);
  }

  #dropFlock(k) {
    this.scene.remove(this.flocks.get(k).group);
    this.flocks.delete(k);
  }

  /**
   * @param {Course} course
   * @param {number} index    the climber's ledge (spanTo: a second climber's, split screen)
   * @param {number} time     run time
   * @param {Array<Array>} flightLists  the flight records of the run(s) shown (session.flights)
   */
  update(course, index, time, flightLists, spanTo = index) {
    const lo = Math.max(0, Math.min(index, spanTo) - LEDGE_VIEW.behind);
    const hi = Math.min(course.length - 1, Math.max(index, spanTo) + LEDGE_VIEW.ahead);
    for (const k of [...this.goats.keys()]) if (k < lo || k > hi) this.#dropGoat(k);
    for (const k of [...this.flocks.keys()]) if (k < lo || k > hi) this.#dropFlock(k);
    for (let i = lo; i <= hi; i++) {
      const l = course.ledges[i];
      if (l.goat) this.#goat(l, time);
      if (l.flock) this.#flock(l, time, flightLists);
    }
  }

  #goat(l, time) {
    let item = this.goats.get(l.index);
    if (!item) {
      const O = V.outcrop;
      const outcrop = new THREE.Mesh(new THREE.DodecahedronGeometry(O.radius, O.detail), outcropMat);
      outcrop.scale.y = O.squashY;
      outcrop.position.set(l.goat.awayX, l.goat.awayY - O.radius * O.squashY, l.goat.awayZ);
      outcrop.castShadow = outcrop.receiveShadow = true;
      item = { model: buildGoat(), outcrop };
      this.scene.add(item.model.root, outcrop);
      this.goats.set(l.index, item);
    }
    const g = goatAt(l.goat, l, time, this.g);
    const root = item.model.root;
    root.position.set(g.x, g.y, g.z);
    root.rotation.y = g.yaw;
    const swing = g.walking ? Math.sin(time * V.goat.stepRate) * V.goat.legSwing : g.state === 'hopIn' || g.state === 'hopOut' ? V.goat.legSwing : 0;
    for (const leg of item.model.legs) leg.pivot.rotation.x = g.walking ? Math.sin(time * V.goat.stepRate + leg.phase) * V.goat.legSwing : swing;
  }

  #flock(l, time, flightLists) {
    let item = this.flocks.get(l.index);
    if (!item) {
      const group = new THREE.Group();
      const birds = Array.from({ length: l.flock.count }, () => {
        const b = buildBird();
        group.add(b.root);
        return b;
      });
      item = { group, birds };
      this.scene.add(group);
      this.flocks.set(l.index, item);
    }
    let flight = null;
    for (const list of flightLists) {
      for (const f of list) {
        if (f.index === l.index && f.time <= time) {
          flight = f;
          break;
        }
      }
      if (flight) break;
    }
    const B = V.bird;
    const dt = flight ? time - flight.time : 0;
    item.group.visible = !flight || birdAt(flight, 0, dt, this.b) !== null; // gone once the flight is over
    if (!item.group.visible) return;
    const calm = A11Y.reducedMotion;
    item.birds.forEach((bird, i) => {
      let p;
      if (!flight) p = restingBird(l.flock, i, this.b);
      else if (!calm) p = birdAt(flight, i, dt, this.b);
      else {
        // reduced motion: a calm, tight flock gliding along the same path (the push is unchanged):
        // the swirl around the centre slowed and shrunk, the centre where it really is
        const slow = dt * A11Y_VIEW.reducedFlap;
        const c = flockCenter(flight, dt, this.c);
        const cs = c && flockCenter(flight, slow, {});
        p = c && cs ? birdAt(flight, i, slow, this.b) : null;
        if (p) {
          p.x = c.x + (p.x - cs.x) * A11Y_VIEW.reducedSwirl;
          p.y = c.y + (p.y - cs.y) * A11Y_VIEW.reducedSwirl;
          p.z = c.z + (p.z - cs.z) * A11Y_VIEW.reducedSwirl;
        }
      }
      bird.root.visible = Boolean(p);
      if (!p) return;
      bird.root.position.set(p.x, p.y + B.body[1], p.z);
      bird.root.rotation.y = p.yaw;
      const angle = flight ? p.flap * B.flapAngle : B.foldedAngle;
      for (const w of bird.wings) w.wing.rotation.z = w.side * angle;
    });
  }
}
