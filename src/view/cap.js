// The woolly cap model, used on the climber's head and as a free object when
// it is knocked off (flying or lying on a ledge). Origin at the bottom centre.

import * as THREE from 'three';
import { COLORS } from '../theme.js';
import { CAP_VIEW as V } from '../viewConfig.js';

const wool = (color) => new THREE.MeshStandardMaterial({ color, roughness: V.roughness });

/** @param {object} [palette]  colour overrides for COLORS.climber (the second race player) */
export function buildCapModel(palette = null) {
  const C = palette ? { ...COLORS.climber, ...palette } : COLORS.climber;
  const group = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(V.domeRadius, ...V.domeSegments, 0, Math.PI * 2, 0, Math.PI / 2), wool(C.capWool));
  dome.scale.y = V.domeStretchY;
  const brim = new THREE.Mesh(new THREE.TorusGeometry(V.brimRadius, V.brimTube, ...V.brimSegments), wool(C.capBrim));
  brim.rotation.x = Math.PI / 2;
  const pompom = new THREE.Mesh(new THREE.SphereGeometry(V.pompomRadius, ...V.pompomSegments), wool(C.capPompom));
  pompom.position.y = V.pompomY;
  for (const m of [dome, brim, pompom]) {
    m.castShadow = true;
    group.add(m);
  }
  return group;
}

/** A knocked-off cap in the world, following a session's cap record. */
export class CapView {
  /** @param {(root: THREE.Object3D) => void} [restyle]  e.g. the ghost look; palette: colour overrides */
  constructor(restyle = null, palette = null) {
    this.root = buildCapModel(palette);
    this.root.visible = false;
    if (restyle) restyle(this.root);
  }

  update(cap) {
    const free = cap && (cap.state === 'flying' || cap.state === 'resting');
    this.root.visible = Boolean(free);
    if (!free) return;
    this.root.position.set(cap.pos.x, cap.pos.y, cap.pos.z);
    this.root.rotation.set(cap.rot.x, 0, cap.rot.z);
  }
}
