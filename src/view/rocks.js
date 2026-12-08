// Falling rocks and the shadows announcing them, for the rock lines of the
// ledges in view. Purely a function of run time (core/rocks.js), so the fall
// replay can show any moment.

import * as THREE from 'three';
import { rockAt, rockWarning } from '../core/rocks.js';
import { COLORS } from '../theme.js';
import { ROCK_VIEW as V, LEDGE_VIEW, NIGHT_VIEW as NV, A11Y_VIEW } from '../viewConfig.js';

const stoneMat = new THREE.MeshStandardMaterial({
  color: COLORS.rocks.stone,
  roughness: V.roughness,
  flatShading: true,
  emissive: COLORS.night.rockGlow, // a faint glow at night
  emissiveIntensity: 0,
});
// at night a shadow can't be seen: a glowing ring around it announces the rock instead
const ringMat = new THREE.MeshBasicMaterial({ color: COLORS.night.rockGlow, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
const ringGeo = new THREE.RingGeometry(NV.rockRing.inner, 1, NV.rockRing.segments);
const shadowMat = new THREE.MeshBasicMaterial({ color: COLORS.rocks.shadow, transparent: true, opacity: 0, depthWrite: false });
const shadowGeo = new THREE.CircleGeometry(1, V.shadowSegments);

export class RocksView {
  constructor(scene) {
    this.scene = scene;
    this.items = new Map(); // rock line -> { rock, shadow }
    this.state = {}; // rockAt scratch
    this.seen = new Set(); // lines in view this frame (reused)
    this.night = 0;
  }

  /** 0 day .. 1 night: rocks glow faintly and their warnings get a glowing ring. */
  setNight(night) {
    this.night = night;
    stoneMat.emissiveIntensity = NV.rockGlow * night;
  }

  /** High contrast: the warning rings show by day too, in their own strong colour. */
  setHighContrast(on) {
    this.contrast = on;
    for (const item of this.items.values()) item.ring.material.color.set(on ? COLORS.contrast.rockRing : COLORS.night.rockGlow);
  }

  reset() {
    for (const item of this.items.values()) this.#remove(item);
    this.items.clear();
  }

  #remove(item) {
    this.scene.remove(item.rock, item.shadow, item.ring);
    item.rock.geometry.dispose();
    item.shadow.material.dispose();
    item.ring.material.dispose();
  }

  /** Show the rocks of the ledges around `index` as they are at run time `time`. */
  update(course, index, time, spanTo = index) {
    const seen = this.seen;
    seen.clear();
    const to = Math.min(course.length - 1, Math.max(index, spanTo) + LEDGE_VIEW.ahead);
    for (let i = Math.max(0, Math.min(index, spanTo) - LEDGE_VIEW.behind); i <= to; i++) {
      const line = course.ledges[i].rocks;
      if (!line) continue;
      seen.add(line);
      let item = this.items.get(line);
      if (!item) {
        item = {
          rock: new THREE.Mesh(new THREE.DodecahedronGeometry(line.radius, V.detail), stoneMat),
          shadow: new THREE.Mesh(shadowGeo, shadowMat.clone()),
          ring: new THREE.Mesh(ringGeo, ringMat.clone()),
        };
        item.rock.castShadow = true;
        if (this.contrast) item.ring.material.color.set(COLORS.contrast.rockRing);
        item.shadow.rotation.x = -Math.PI / 2;
        item.shadow.position.set(line.x, line.refY + V.shadowLift, line.z);
        item.shadow.renderOrder = 1;
        item.ring.rotation.x = -Math.PI / 2;
        item.ring.position.copy(item.shadow.position);
        item.ring.renderOrder = 2;
        this.scene.add(item.rock, item.shadow, item.ring);
        this.items.set(line, item);
      }
      const under = line.overIndex === null ? null : course.ledges[line.overIndex];
      const r = rockAt(line, time, this.state, under);
      item.rock.visible = r.active;
      if (r.active) {
        item.rock.position.set(r.x, r.y, r.z);
        const tumble = (line.y0 - r.y) * V.spinPerMetre;
        item.rock.rotation.set(tumble, tumble * 0.7, 0);
      }
      const w = rockWarning(line, time, under);
      item.shadow.visible = w > 0;
      item.ring.visible = w > 0 && this.night > 0.01;
      if (w > 0) {
        const size = line.radius * (V.shadowMinScale + (V.shadowMaxScale - V.shadowMinScale) * w);
        item.shadow.scale.setScalar(size);
        item.shadow.material.opacity = V.shadowOpacity * w;
        item.ring.scale.setScalar(size);
        item.ring.material.opacity = this.contrast ? A11Y_VIEW.contrastRingOpacity * w : NV.rockRing.opacity * w * this.night;
      }
    }
    for (const [line, item] of this.items) {
      if (!seen.has(line)) {
        this.#remove(item);
        this.items.delete(line);
      }
    }
  }
}
