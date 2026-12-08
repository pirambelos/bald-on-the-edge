// The climber's headlamp: at night the main light. A spot light from his
// forehead along the aim (only for the player: one light keeps it cheap),
// and a faint visible beam cone (also drawn for the ghost, without light).
// The beam's strength and width come from core/night.js beamAt().

import * as THREE from 'three';
import { COLORS } from '../theme.js';
import { NIGHT_VIEW as NV } from '../viewConfig.js';
import { NIGHT } from '../config.js';

export class Headlamp {
  /** @param {{ light?: boolean, opacity?: number }} opts  light: cast real light (the player); opacity of the visible cone */
  constructor(scene, { light = true, opacity = NV.cone.opacity } = {}) {
    this.opacity = opacity;
    if (light) {
      this.light = new THREE.SpotLight(COLORS.night.lamp, 0, NV.lamp.distance, NIGHT.beamAngle, NV.lamp.penumbra, NV.lamp.decay);
      this.light.castShadow = false; // keeps the night cheap
      scene.add(this.light, this.light.target);
    }
    // a unit cone along -Y from its tip, scaled to the beam each frame
    const geo = new THREE.ConeGeometry(1, 1, NV.cone.segments, NV.cone.heightSegments, true);
    geo.translate(0, -0.5, 0);
    // fade from the lamp to the end of the beam (vertex alpha), so seen from behind it is a soft glow, not a disc
    const pos = geo.attributes.position;
    const rgba = new Float32Array(pos.count * 4);
    for (let i = 0; i < pos.count; i++) {
      const a = Math.pow(1 + pos.getY(i), NV.cone.fadePower); // tip y=0 -> 1, open end y=-1 -> 0
      rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = 1;
      rgba[i * 4 + 3] = a;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
    this.coneMat = new THREE.MeshBasicMaterial({
      color: COLORS.night.lamp,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.cone = new THREE.Mesh(geo, this.coneMat);
    this.cone.renderOrder = 2;
    this.cone.visible = false;
    scene.add(this.cone);
    this.dir = new THREE.Vector3();
    this.down = new THREE.Vector3();
  }

  /** The beam colour of the outfit (light and cone). */
  setColor(color) {
    if (this.light) this.light.color.set(color);
    this.coneMat.color.set(color);
  }

  /**
   * @param {{x,y,z}} feet   the climber's feet
   * @param {number} yaw     direction he aims / faces
   * @param {{ intensity, angle }} beam  from core/night.js beamAt
   * @param {number} night   0 day .. 1 night (the lamp is only on at night)
   */
  update(feet, yaw, beam, night, visible = true) {
    const on = visible && night > 0.01;
    const strength = on ? night * beam.intensity : 0;
    const d = this.dir.set(Math.sin(yaw) * Math.cos(NV.lamp.tilt), Math.sin(NV.lamp.tilt), Math.cos(yaw) * Math.cos(NV.lamp.tilt));
    const hx = feet.x;
    const hy = feet.y + NV.lamp.height;
    const hz = feet.z;
    if (this.light) {
      this.light.intensity = NV.lamp.intensity * strength;
      this.light.angle = beam.angle;
      this.light.position.set(hx, hy, hz);
      this.light.target.position.set(hx + d.x * NV.lamp.aimDistance, hy + d.y * NV.lamp.aimDistance, hz + d.z * NV.lamp.aimDistance);
    }
    this.cone.visible = strength > 0.01;
    if (!this.cone.visible) return;
    const len = NV.cone.length;
    const r = Math.tan(beam.angle) * len;
    this.cone.position.set(hx, hy, hz);
    this.cone.quaternion.setFromUnitVectors(this.down.set(0, -1, 0), d); // -Y of the cone along the beam
    this.cone.scale.set(r, len, r);
    this.coneMat.opacity = this.opacity * strength;
  }
}
