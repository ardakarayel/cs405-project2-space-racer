import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

const chaseEye = new Vector3(0, 3.2, 8);
const chaseTarget = new Vector3(0, 0, -13);
const cockpitEye = new Vector3(0, 0.86, -0.43);
const cockpitTarget = new Vector3(0, 0.65, -31);
const introEye = new Vector3(-8, 6, 19);
const introTarget = new Vector3(0, 0, -19);
const zero = new Vector3();

// Cubic Bezier curve
class CubicMotion {
  position = new Vector3();
  velocity = new Vector3();
  points = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  duration = 1;
  elapsed = 1;

  reset(position) {
    this.position.copy(position);
    this.velocity.set(0, 0, 0);
    this.elapsed = this.duration;
  }

  start(first, second, end, duration) {
    const [p0, p1, p2, p3] = this.points;
    p0.copy(this.position);
    p1.copy(first);
    p2.copy(second);
    p3.copy(end);
    this.duration = duration;
    this.elapsed = 0;
  }

  // Rebuild the curve without a jerk: P1 = P0 + v * T / 3
  aim(end, endVelocity, duration) {
    const [p0, p1, p2, p3] = this.points;
    p0.copy(this.position);
    p1.copy(this.position).addScaledVector(this.velocity, duration / 3);
    p2.copy(end).addScaledVector(endVelocity, -duration / 3);
    p3.copy(end);
    this.duration = duration;
    this.elapsed = 0;
  }

  // Bernstein form and its derivative
  sample(deltaTime, ease = false) {
    if (this.elapsed >= this.duration) return true;
    this.elapsed = Math.min(this.duration, this.elapsed + deltaTime);
    const progress = this.elapsed / this.duration;
    const t = ease ? progress * progress * (3 - 2 * progress) : progress;
    const q = 1 - t;
    const [p0, p1, p2, p3] = this.points;
    this.position.copy(p0).multiplyScalar(q ** 3)
      .addScaledVector(p1, 3 * q * q * t).addScaledVector(p2, 3 * q * t * t).addScaledVector(p3, t ** 3);
    this.velocity.copy(p0).multiplyScalar(-3 * q * q)
      .addScaledVector(p1, 3 * q * q - 6 * q * t)
      .addScaledVector(p2, 6 * q * t - 3 * t * t).addScaledVector(p3, 3 * t * t)
      .multiplyScalar((ease ? 6 * progress * (1 - progress) : 1) / this.duration);
    return this.elapsed >= this.duration;
  }
}

export function makeCameraRig(camera, ship) {
  const eye = new CubicMotion();
  const target = new CubicMotion();
  const eyeOffset = new CubicMotion();
  const targetOffset = new CubicMotion();
  const position = new Vector3();
  const velocity = new Vector3();
  const freeOrientation = new Euler(0, 0, 0, 'YXZ');
  const freeDirection = new Vector3();
  const freeRight = new Vector3();
  const freeStep = new Vector3();
  const up = new Vector3(0, 1, 0);
  const returnStart = new Quaternion();
  const returnEnd = new Quaternion();
  const returnBasis = new Matrix4();
  const introSegmentTime = 1.15;
  const introJoint = new Vector3(-5, 4.4, 11.3);
  const firstEndControl = new Vector3(-8, 5.2, 14);
  const introTargetJoint = new Vector3(0, 0, -16);
  const targetEndControl = new Vector3(0, 0, -17.2);
  let introSegment = 0;
  let cockpit = false;

  function apply() {
    camera.position.copy(eye.position);
    camera.lookAt(target.position);
  }

  // Ship local frame to world space
  function toWorld(offset) {
    return position.copy(offset).applyQuaternion(ship.quaternion).add(ship.position);
  }

  function reset() {
    cockpit = false;
    eyeOffset.reset(chaseEye);
    targetOffset.reset(chaseTarget);
    eye.reset(toWorld(introEye));
    target.reset(toWorld(introTarget));
    apply();
  }

  function startIntro() {
    introSegment = 0;
    startIntroCurve(eye, introEye, firstEndControl, introJoint);
    startIntroCurve(target, introTarget, targetEndControl, introTargetJoint);
  }

  function startIntroCurve(motion, first, second, end) {
    motion.start(toWorld(first).clone(), toWorld(second).clone(), toWorld(end), introSegmentTime);
  }

  // Intro path, C1 at the joint
  function updateIntro(deltaTime) {
    const remaining = eye.duration - eye.elapsed;
    const segmentDone = eye.sample(deltaTime);
    target.sample(deltaTime);
    if (segmentDone && introSegment === 0) {
      introSegment = 1;
      const nextEyeControl = introJoint.clone().multiplyScalar(2).sub(firstEndControl);
      const nextTargetControl = introTargetJoint.clone().multiplyScalar(2).sub(targetEndControl);
      startIntroCurve(eye, nextEyeControl, chaseEye, chaseEye);
      startIntroCurve(target, nextTargetControl, chaseTarget, chaseTarget);
      eye.sample(Math.max(0, deltaTime - remaining));
      target.sample(Math.max(0, deltaTime - remaining));
    }
    apply();
    return introSegment === 1 && eye.elapsed >= eye.duration;
  }

  // Chase and cockpit view transition
  function switchView() {
    cockpit = !cockpit;
    const nextEye = cockpit ? cockpitEye : chaseEye;
    const nextTarget = cockpit ? cockpitTarget : chaseTarget;
    eyeOffset.aim(nextEye, zero, 0.85);
    targetOffset.aim(nextTarget, zero, 0.85);
  }

  // Chase camera
  function follow(motion, offset, shipVelocity, deltaTime) {
    const horizon = 0.24;
    offset.sample(deltaTime);
    velocity.copy(offset.velocity).applyQuaternion(ship.quaternion).add(shipVelocity);
    const destination = toWorld(offset.position).addScaledVector(velocity, horizon - deltaTime);
    motion.aim(destination, velocity, horizon);
    motion.sample(deltaTime);
  }

  function updateFollow(deltaTime, shipVelocity) {
    follow(eye, eyeOffset, shipVelocity, deltaTime);
    follow(target, targetOffset, shipVelocity, deltaTime);
    apply();
  }

  function startFree() {
    freeOrientation.setFromQuaternion(camera.quaternion, 'YXZ');
  }

  // God mode: mouse look
  function turnFree(dx, dy) {
    const pitchLimit = Math.PI / 2 - 0.02;
    freeOrientation.y -= dx * 0.003;
    freeOrientation.x = Math.max(-pitchLimit, Math.min(pitchLimit, freeOrientation.x - dy * 0.003));
    freeOrientation.z = 0;
  }

  // God mode: free movement
  function updateFree(deltaTime, keys) {
    camera.quaternion.setFromEuler(freeOrientation);
    camera.getWorldDirection(freeDirection);
    freeRight.crossVectors(freeDirection, up).normalize();
    const forward = Number(keys.has('KeyW') || keys.has('ArrowUp'))
      - Number(keys.has('KeyS') || keys.has('ArrowDown'));
    const sideways = Number(keys.has('KeyD') || keys.has('ArrowRight'))
      - Number(keys.has('KeyA') || keys.has('ArrowLeft'));
    const vertical = Number(keys.has('KeyE')) - Number(keys.has('KeyQ'));
    const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 100 : 28;
    freeStep.copy(freeDirection).multiplyScalar(forward).addScaledVector(freeRight, sideways);
    freeStep.y += vertical;
    freeStep.divideScalar(Math.max(1, freeStep.length()));
    camera.position.addScaledVector(freeStep, speed * deltaTime);
  }

  // God mode: Bezier return to the ship
  function startReturn() {
    eye.reset(camera.position);
    returnStart.copy(camera.quaternion);
    const destination = toWorld(eyeOffset.position).clone();
    target.reset(toWorld(targetOffset.position));
    returnEnd.setFromRotationMatrix(returnBasis.lookAt(destination, target.position, up));
    const lift = Math.min(14, camera.position.distanceTo(destination) * 0.17);
    const first = camera.position.clone().lerp(destination, 0.28).addScaledVector(up, lift);
    const second = camera.position.clone().lerp(destination, 0.72).addScaledVector(up, lift);
    eye.start(first, second, destination, 1.1);
  }

  function updateReturn(deltaTime) {
    const done = eye.sample(deltaTime, true);
    const t = eye.elapsed / eye.duration;
    camera.position.copy(eye.position);
    camera.quaternion.slerpQuaternions(returnStart, returnEnd, t * t * (3 - 2 * t));
    return done;
  }

  reset();
  return { reset, startIntro, updateIntro, switchView, updateFollow, startFree, turnFree, updateFree, startReturn, updateReturn };
}
