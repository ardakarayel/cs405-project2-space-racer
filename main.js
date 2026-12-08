import { PerspectiveCamera, RenderPipeline, Scene, Vector3, WebGPURenderer } from 'three';
import { pass, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { makeSpace } from './space.js';
import { makeCombat } from './combat.js';
import { makeCameraRig } from './camera-rig.js';
import { makeShip } from './ship.js';

const scene = new Scene();
const camera = new PerspectiveCamera(60, 1, 0.1, 4000);
const renderer = new WebGPURenderer({ antialias: true });
const pressedKeys = new Set();
const minSpeed = 16;
const maxSpeed = 48;
const initialSpeed = 28;
const acceleration = 18;
const steeringSpeed = 12;
let speed = initialSpeed;
let flightTime = 0;
let state = 'loading';
let pausedFrom = 'playing';
let godFrom = 'playing';
const { sky, planet, goalRadius } = makeSpace(scene);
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
  'lives', 'score', 'distance', 'overlay', 'screen-title', 'screen-description', 'controls', 'primary-action', 'flight-note',
].map((id) => [id, document.getElementById(id)]));
const distanceFormatter = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });

function updateHud() {
  const distance = Math.max(0, ship.position.distanceTo(planet.position) - goalRadius);
  const labels = { lives: String(combat.lives), score: String(combat.score), distance: `${distanceFormatter.format(distance)} m` };
  for (const [id, value] of Object.entries(labels)) {
    if (ui[id].textContent !== value) ui[id].textContent = value;
  }
}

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

function startFlight() {
  rig.startIntro();
  showState('intro');
}

function endDrag() {
  if (dragPointer !== null && canvas.hasPointerCapture(dragPointer)) canvas.releasePointerCapture(dragPointer);
  dragPointer = null;
}

function resetFlight() {
  endDrag();
  pressedKeys.clear();
  ship.position.set(0, 0, 0);
  previousShipPosition.copy(ship.position);
  shipVelocity.set(0, 0, 0);
  shipModel.rotation.set(0, 0, 0);
  speed = initialSpeed;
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

function updateFlight(deltaTime, keys) {
  const horizontal = Number(keys.has('ArrowRight') || keys.has('KeyD'))
    - Number(keys.has('ArrowLeft') || keys.has('KeyA'));
  const vertical = Number(keys.has('ArrowUp') || keys.has('KeyW'))
    - Number(keys.has('ArrowDown') || keys.has('KeyS'));
  const throttle = Number(keys.has('KeyE')) - Number(keys.has('KeyQ'));

  previousShipPosition.copy(ship.position);
  speed = Math.max(minSpeed, Math.min(maxSpeed, speed + throttle * acceleration * deltaTime));
  const steer = steeringSpeed / Math.max(1, Math.hypot(horizontal, vertical));
  shipVelocity.set(horizontal * steer, vertical * steer, -speed);
  ship.position.addScaledVector(shipVelocity, deltaTime);

  const tiltBlend = 1 - Math.exp(-10 * deltaTime);
  shipModel.rotation.z += (-horizontal * 0.38 - shipModel.rotation.z) * tiltBlend;
  shipModel.rotation.x += (vertical * 0.22 - shipModel.rotation.x) * tiltBlend;
  flightTime += deltaTime;
  animateEngines(flightTime, (speed - minSpeed) / (maxSpeed - minSpeed));
  rig.updateFollow(deltaTime, shipVelocity);
  combat.update(deltaTime, previousShipPosition, keys.has('Space'));

  if (combat.lives === 0) showState('lost');
  else if (ship.position.distanceToSquared(planet.position) <= goalRadius ** 2) {
    shipModel.visible = true;
    console.info('Kazandın!');
    showState('won');
  }
}

document.body.prepend(canvas);
window.addEventListener('resize', resize);
resize();

try {
  await renderer.init();
  resetFlight();
  let previousTime = performance.now();
  await renderer.setAnimationLoop((now) => {
    const deltaTime = Math.min(0.05, Math.max(0, (now - previousTime) / 1000));
    previousTime = now;
    if (state === 'intro' && rig.updateIntro(deltaTime)) showState('playing');
    else if (state === 'playing') updateFlight(deltaTime, pressedKeys);
    else if (state === 'god') rig.updateFree(deltaTime, pressedKeys);
    else if (state === 'returning' && rig.updateReturn(deltaTime)) showState(godFrom);

    if (state === 'playing' || state === 'won' || state === 'lost') combat.draw(deltaTime);
    sky.position.copy(camera.position);
    updateHud();
    pipeline.render();
  });
} catch (error) {
  console.error(error);
  showState('unavailable');
}
