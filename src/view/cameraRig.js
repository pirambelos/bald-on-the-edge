// Third-person follow camera. Smoothly chases a point behind the climber
// along the aim direction, then clips the result against the rock volumes so
// it can never sit inside (or look through) a pillar. When the run is being
// lost (slip, collapse, deep fall, game over) it switches to a fall view:
// parked above and beside the spot he fell from, looking down at him, lifted
// out of any rock (including a collapsing pillar). Allocation-free per frame.

import * as THREE from 'three';
import { chasePosition, clipCamera, fallCameraGoal, liftOutOfRock } from '../core/cameraMath.js';
import { wrapAngle } from '../core/math.js';
import { CAMERA as C } from '../viewConfig.js';

const damp = (rate, dt) => 1 - Math.exp(-dt * rate);

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.yaw = 0;
    this.ready = false;
    this.falling = false; // in the fall view
    // scratch objects reused every frame
    this.target = { x: 0, y: 0, z: 0 };
    this.desired = { x: 0, y: 0, z: 0 };
    this.safe = { x: 0, y: 0, z: 0 };
    this.fallGoal = { x: 0, y: 0, z: 0 };
    this.lookGoal = new THREE.Vector3();
  }

  /** Jump straight to the ideal framing (on run start). */
  snap(focus, yaw) {
    this.ready = false;
    this.falling = false;
    this.update(0, focus, yaw, -Infinity, [], null);
  }

  /**
   * @param {{x,y,z}} focus       the climber's feet
   * @param {number} yaw          direction to look along
   * @param {number} anchorY      top of the last ledge he stood on
   * @param {Array} cylinders     rock volumes from WorldView.cameraCylinders() (collapsing ones move down)
   * @param {{x,z}|null} fall     the centre of the ledge he is falling from, when the run is being lost; null otherwise
   */
  update(dt, focus, yaw, anchorY, cylinders, fall) {
    if (fall) this.#fallView(dt, focus, anchorY, cylinders, fall);
    else this.#chase(dt, focus, yaw, anchorY - C.fall.followFloor, cylinders);
    this.ready = true;
  }

  #chase(dt, focus, yaw, minTargetY, cylinders) {
    this.falling = false;
    const target = this.target;
    target.x = focus.x;
    target.y = Math.max(focus.y + C.targetHeight, minTargetY);
    target.z = focus.z;

    this.yaw += wrapAngle(yaw - this.yaw) * (this.ready ? damp(C.yawDamping, dt) : 1);

    const desired = chasePosition(target, this.yaw, C.distance, C.height, this.desired);
    // camera right vector for yaw: (-cos, 0, sin)
    const rx = -Math.cos(this.yaw);
    const rz = Math.sin(this.yaw);
    desired.x += rx * C.shoulder;
    desired.z += rz * C.shoulder;
    if (this.ready) {
      const k = damp(C.posDamping, dt);
      this.pos.x += (desired.x - this.pos.x) * k;
      this.pos.y += (desired.y - this.pos.y) * k;
      this.pos.z += (desired.z - this.pos.z) * k;
    } else {
      this.pos.set(desired.x, desired.y, desired.z);
    }

    const safe = clipCamera(target, this.pos, cylinders, C.clipMargin, this.safe);
    liftOutOfRock(safe, cylinders, C.fall.liftMargin); // in case the look target itself is in rock
    this.camera.position.set(safe.x, safe.y, safe.z);

    // Below the follow floor (a jump down to a lower ledge), look down at him.
    const below = focus.y + C.targetHeight < minTargetY;
    if (below) {
      this.lookGoal.set(focus.x, focus.y, focus.z);
    } else {
      this.lookGoal.set(
        target.x + Math.sin(this.yaw) * C.lookAhead + rx * C.shoulder * 0.5,
        target.y - C.lookDrop,
        target.z + Math.cos(this.yaw) * C.lookAhead + rz * C.shoulder * 0.5,
      );
    }
    if (this.ready) this.look.lerp(this.lookGoal, damp(below ? C.fallLookDamping : C.lookDamping, dt));
    else this.look.copy(this.lookGoal);
    this.camera.lookAt(this.look);
  }

  #fallView(dt, focus, anchorY, cylinders, from) {
    const F = C.fall;
    if (!this.falling) {
      // pick the parking spot once, when the fall starts
      fallCameraGoal(focus, from, this.yaw, anchorY, F, this.fallGoal);
      this.falling = true;
    }
    const goal = this.fallGoal;
    goal.y = Math.max(goal.y, focus.y + F.minAbove);
    liftOutOfRock(goal, cylinders, F.liftMargin);

    if (this.ready) {
      const k = damp(F.damping, dt);
      this.pos.x += (goal.x - this.pos.x) * k;
      this.pos.y += (goal.y - this.pos.y) * k;
      this.pos.z += (goal.z - this.pos.z) * k;
    } else {
      this.pos.set(goal.x, goal.y, goal.z);
    }
    // never below him, never inside rock (also while moving between the two views)
    this.pos.y = Math.max(this.pos.y, focus.y + F.minAbove);
    liftOutOfRock(this.pos, cylinders, F.liftMargin);
    this.camera.position.copy(this.pos);

    this.lookGoal.set(focus.x, focus.y, focus.z);
    if (this.ready) this.look.lerp(this.lookGoal, damp(C.fallLookDamping, dt));
    else this.look.copy(this.lookGoal);
    this.camera.lookAt(this.look);
  }
}
