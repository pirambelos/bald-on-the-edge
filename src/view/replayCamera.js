// Camera for the fall replay: circles the place of the mistake (one full turn
// over the replay, following its progress so scrubbing is consistent), keeps
// the climber in the middle of the frame and never lets rock hide him.
// While playing it moves smoothly, but whenever the smoothed position would
// lose sight of him it jumps to a spot that sees him.

import * as THREE from 'three';
import { replayCameraSpot, lineOfSight, visiblePoint } from '../core/replay.js';
import { insideCylinder, liftOutOfRock } from '../core/cameraMath.js';
import { REPLAY as R } from '../viewConfig.js';

export class ReplayCamera {
  constructor(camera) {
    this.camera = camera;
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.spot = { x: 0, y: 0, z: 0, clear: true };
    this.target = { x: 0, y: 0, z: 0 };
    this.ready = false;
  }

  reset() {
    this.ready = false;
  }

  /**
   * @param {number} animDt   game seconds animated this frame (0 = paused or scrubbing: snap, no smoothing)
   * @param {{x,y,z}} center  the mistake point the camera circles
   * @param {{x,y,z}} climber his feet at this moment
   * @param {number} angle    orbit angle (replayOrbitAngle)
   * @param {Array} rock      WorldView.rockCylinders()
   */
  update(animDt, center, climber, angle, rock) {
    const spot = replayCameraSpot(center, climber, angle, rock, R, this.spot);
    const t = visiblePoint(climber, rock, R, this.target);
    if (!this.ready || animDt <= 0) {
      this.pos.set(spot.x, spot.y, spot.z);
    } else {
      const k = 1 - Math.exp((-animDt / R.slowMotion) * R.smoothing); // smooth in real time
      this.pos.x += (spot.x - this.pos.x) * k;
      this.pos.y += (spot.y - this.pos.y) * k;
      this.pos.z += (spot.z - this.pos.z) * k;
      const blocked = !lineOfSight(this.pos, t, rock) || rock.some((c) => insideCylinder(this.pos, c));
      if (blocked) this.pos.set(spot.x, spot.y, spot.z); // never trade visibility for smoothness
    }
    liftOutOfRock(this.pos, rock, R.liftMargin);
    this.ready = true;
    this.camera.position.copy(this.pos);
    const b = R.lookBlend;
    this.look.set(center.x + (t.x - center.x) * b, center.y + (t.y - center.y) * b, center.z + (t.z - center.z) * b);
    this.camera.lookAt(this.look);
  }
}
