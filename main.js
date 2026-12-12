import { MathUtils, PerspectiveCamera, RenderPipeline, Scene, Vector3, WebGPURenderer } from 'three';
import { pass, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { makeSpace } from './space.js';
import { makeCombat } from './combat.js';
import { makeCameraRig } from './camera-rig.js';
import { makeShip } from './ship.js';

const scene = new Scene();
// Near and far planes
const camera = new PerspectiveCamera(60, 1, 0.3, 4000);
const renderer = new WebGPURenderer({ antialias: true });
const pressedKeys = new Set();
const minSpeed = 17;
const maxSpeed = 44;
const initialSpeed = 28;
const acceleration = 30;
const slowFov = 52;
const fastFov = 78;
const steeringSpeed = 12;
const flightLimitX = 60;
const flightLimitY = 42;
let speed = initialSpeed;
let flightTime = 0;
let state = 'loading';
let pausedFrom = 'playing';
let godFrom = 'playing';
const { planet, planetMap, goalRadius, updateBackdrop } = makeSpace(scene);
const { ship, model: shipModel, animateEngines } = makeShip(scene);
const rig = makeCameraRig(camera, ship);
const previousShipPosition = ship.position.clone();
const shipVelocity = new Vector3();
const combat = makeCombat(scene, ship, shipModel, -planet.position.z - goalRadius);

// Adapted from Week 9 step 9: render the linear scene, blur the bright pixels, and add the glow.
const pipeline = new RenderPipeline(renderer);
const frameColor = pass(scene, camera).getTextureNode('output');
pipeline.outputNode = vec4(frameColor.rgb.add(bloom(frameColor, 0.7, 0.38, 1.35).rgb), 1);

const ui = Object.fromEntries([
  'lives', 'score', 'speed', 'distance', 'overlay', 'screen-title', 'screen-description', 'controls', 'primary-action', 'flight-note',
].map((id) => [id, document.getElementById(id)]));
const distanceFormatter = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });

// HUD
function updateHud() {
  const distance = Math.max(0, ship.position.distanceTo(planet.position) - goalRadius);
  const labels = { lives: String(combat.lives), score: String(combat.score), speed: `${distanceFormatter.format(speed)} m/s`, distance: `${distanceFormatter.format(distance)} m` };
  for (const [id, value] of Object.entries(labels)) {
    if (ui[id].textContent !== value) ui[id].textContent = value;
  }
}

// Game states
function showState(nextState) {
  state = nextState;
  const screens = {
    ready: ['Space Racer', 'Fly to the planet through the asteroid field.', 'Start flight'],
    paused: ['Paused', 'Press P to resume or R to restart.', 'Resume flight'],
    won: ['Planet reached', `Final score: ${combat.score}`, 'Fly again'],
    lost: ['Ship lost', `Final score: ${combat.score}`, 'Try again'],
    unavailable: ['Rendering unavailable', 'The graphics renderer could not start. See the browser console for details.', 'Start flight'],
  };
  const screen = screens[state];
  ui.overlay.hidden = !screen;
  if (screen) {
    ui['screen-title'].textContent = screen[0];
    ui['screen-description'].textContent = screen[1];
    ui['primary-action'].textContent = screen[2];
    ui['primary-action'].disabled = state === 'unavailable';
    ui.controls.hidden = state !== 'ready';
  }
  const note = state === 'god' ? 'God mode  ·  Drag to look  ·  WASD to fly  ·  Q/E down/up  ·  Shift faster  ·  G to return'
    : state === 'returning' ? 'Returning to the ship' : '';
  ui['flight-note'].textContent = note;
  ui['flight-note'].hidden = !note;
}

// Widen the view with speed so that speeding up and slowing down are visible.
function updateSpeedView() {
  camera.fov = MathUtils.mapLinear(speed, minSpeed, maxSpeed, slowFov, fastFov);
  camera.updateProjectionMatrix();
}

function startFlight() {
  rig.startIntro();
  showState('intro');
}

function endDrag() {
  if (dragPointer !== null && canvas.hasPointerCapture(dragPointer)) canvas.releasePointerCapture(dragPointer);
  dragPointer = null;
}

// Restart without reloading the page
function resetFlight() {
  endDrag();
  pressedKeys.clear();
  ship.position.set(0, 0, 0);
  previousShipPosition.copy(ship.position);
  shipVelocity.set(0, 0, 0);
  shipModel.rotation.set(0, 0, 0);
  planet.rotation.y = 0;
  speed = initialSpeed;
  updateSpeedView();
  flightTime = 0;
  animateEngines(flightTime, 0);
  combat.reset();
  rig.reset();
  updateHud();
  showState('ready');
}

ui['primary-action'].addEventListener('click', () => {
  if (state === 'ready') startFlight();
  else if (state === 'paused') showState(pausedFrom);
  else if (state === 'lost' || state === 'won') resetFlight();
});

let dragPointer = null;
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (event) => {
  if (state !== 'god' || event.button !== 0 || dragPointer !== null) return;
  dragPointer = event.pointerId;
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', (event) => {
  if (state === 'god' && event.pointerId === dragPointer) rig.turnFree(event.movementX, event.movementY);
});
canvas.addEventListener('lostpointercapture', (event) => {
  if (event.pointerId === dragPointer) dragPointer = null;
});

// Keyboard input
window.addEventListener('keydown', (event) => {
  const { code } = event;
  if (state === 'loading' || state === 'unavailable') return;
  if (code !== 'Space' || state === 'playing') pressedKeys.add(code);
  if (code === 'Space' && state === 'playing') event.preventDefault();
  if (event.repeat) return;
  if (code === 'KeyR') resetFlight();
  if (code === 'Enter' && state === 'ready') {
    event.preventDefault();
    startFlight();
  }
  if (code === 'KeyP' && (state === 'playing' || state === 'intro')) {
    pausedFrom = state;
    pressedKeys.delete('Space');
    showState('paused');
  } else if (code === 'KeyP' && state === 'paused') {
    showState(pausedFrom);
  }
  if (code === 'KeyC' && state === 'playing') rig.switchView();
  if (code === 'KeyG' && (state === 'playing' || state === 'paused' && pausedFrom === 'playing')) {
    godFrom = state;
    pressedKeys.clear();
    rig.startFree();
    showState('god');
  } else if (code === 'KeyG' && state === 'god') {
    endDrag();
    pressedKeys.clear();
    rig.startReturn();
    showState('returning');
  }
});
window.addEventListener('keyup', (event) => pressedKeys.delete(event.code));
window.addEventListener('blur', () => pressedKeys.clear());

function resize() {
  const width = window.innerWidth;
  const height = Math.max(1, window.innerHeight);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(width, height);
}

// Ship movement with speed x dt
function updateFlight(deltaTime, keys) {
  if (deltaTime === 0) return;

  const horizontal = Number(keys.has('ArrowRight') || keys.has('KeyD'))
    - Number(keys.has('ArrowLeft') || keys.has('KeyA'));
  const vertical = Number(keys.has('ArrowUp') || keys.has('KeyW'))
    - Number(keys.has('ArrowDown') || keys.has('KeyS'));
  const throttle = Number(keys.has('KeyE')) - Number(keys.has('KeyQ'));

  previousShipPosition.copy(ship.position);
  speed = Math.max(minSpeed, Math.min(maxSpeed, speed + throttle * acceleration * deltaTime));
  updateSpeedView();
  const steer = steeringSpeed / Math.max(1, Math.hypot(horizontal, vertical));
  shipVelocity.set(horizontal * steer, vertical * steer, -speed);
  ship.position.addScaledVector(shipVelocity, deltaTime);
  // Flight bounds
  ship.position.x = MathUtils.clamp(ship.position.x, -flightLimitX, flightLimitX);
  ship.position.y = MathUtils.clamp(ship.position.y, -flightLimitY, flightLimitY);
  shipVelocity.subVectors(ship.position, previousShipPosition).divideScalar(deltaTime);

  const tiltBlend = 1 - Math.exp(-10 * deltaTime);
  shipModel.rotation.z += (-horizontal * 0.38 - shipModel.rotation.z) * tiltBlend;
  shipModel.rotation.x += (vertical * 0.22 - shipModel.rotation.x) * tiltBlend;
  flightTime += deltaTime;
  planet.rotation.y = flightTime * 0.03;
  animateEngines(flightTime, (speed - minSpeed) / (maxSpeed - minSpeed));
  rig.updateFollow(deltaTime, shipVelocity);
  combat.update(deltaTime, previousShipPosition, keys.has('Space'));

  if (combat.lives === 0) {
    combat.clearLasers();
    showState('lost');
  } else if (ship.position.distanceToSquared(planet.position) <= goalRadius ** 2) {
    // Win test: sphere around the planet
    shipModel.visible = true;
    combat.clearLasers();
    showState('won');
  }
}

document.body.prepend(canvas);
window.addEventListener('resize', resize);
resize();

try {
  await renderer.init();
  const anisotropy = Math.max(1, renderer.getMaxAnisotropy());
  planetMap.anisotropy = anisotropy;
  combat.setAnisotropy(anisotropy);
  resetFlight();
  let previousTime = performance.now();
  // Game loop
  await renderer.setAnimationLoop((now) => {
    const realDt = Math.min(0.05, Math.max(0, (now - previousTime) / 1000));
    previousTime = now;
    // Pause: game clock stops, rendering continues
    const gameDt = state === 'playing' ? realDt : 0;
    updateFlight(gameDt, pressedKeys);
    if (state === 'intro' && rig.updateIntro(realDt)) showState('playing');
    else if (state === 'god') rig.updateFree(realDt, pressedKeys);
    else if (state === 'returning' && rig.updateReturn(realDt)) showState(godFrom);

    const effectDt = state === 'won' || state === 'lost' ? realDt : gameDt;
    if (effectDt > 0) combat.draw(effectDt);
    updateBackdrop(camera.position);
    updateHud();
    pipeline.render();
  });
} catch (error) {
  console.error(error);
  showState('unavailable');
}
