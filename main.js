import {
  BoxGeometry, ConeGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, WebGPURenderer,
} from 'three';
import { makeSpace } from './space.js';
import { makeCombat } from './combat.js';

const scene = new Scene();
const camera = new PerspectiveCamera(60, 1, 0.1, 4000);
const renderer = new WebGPURenderer();
const pressedKeys = new Set();
const minSpeed = 16;
const maxSpeed = 48;
const acceleration = 18;
const steeringSpeed = 12;
let speed = 28;
let reachedPlanet = false;
const { sky, planet, goalRadius } = makeSpace(scene);

const ship = new Group();
const shipModel = new Group();
const hull = new Mesh(new BoxGeometry(0.95, 0.55, 2.6), new MeshBasicMaterial({ color: 0x9dbed4 }));
const nose = new Mesh(new ConeGeometry(0.48, 1.3, 4), new MeshBasicMaterial({ color: 0xd4e8f3 }));
nose.rotation.x = -Math.PI / 2;
nose.position.z = -1.55;
const wings = new Mesh(new BoxGeometry(3.4, 0.16, 0.72), new MeshBasicMaterial({ color: 0x3978a8 }));
wings.position.z = 0.5;
shipModel.add(hull, nose, wings);
ship.add(shipModel);
scene.add(ship);
const previousShipPosition = ship.position.clone();
const combat = makeCombat(scene, ship, shipModel, -planet.position.z - goalRadius);

window.addEventListener('keydown', (event) => {
  if (event.code === 'Space') event.preventDefault();
  pressedKeys.add(event.code);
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

function updateCamera() {
  const { x, y, z } = ship.position;
  camera.position.set(x, y + 3.2, z + 8);
  camera.lookAt(x, y, z - 2);
  sky.position.copy(camera.position);
}

function update(deltaTime, keys) {
  if (reachedPlanet || combat.lives === 0) return;

  const horizontal = Number(keys.has('ArrowRight') || keys.has('KeyD'))
    - Number(keys.has('ArrowLeft') || keys.has('KeyA'));
  const vertical = Number(keys.has('ArrowUp') || keys.has('KeyW'))
    - Number(keys.has('ArrowDown') || keys.has('KeyS'));
  const throttle = Number(keys.has('KeyE')) - Number(keys.has('KeyQ'));

  previousShipPosition.copy(ship.position);
  speed = Math.max(minSpeed, Math.min(maxSpeed, speed + throttle * acceleration * deltaTime));
  ship.position.z -= speed * deltaTime;

  const steeringStep = steeringSpeed * deltaTime / Math.max(1, Math.hypot(horizontal, vertical));
  ship.position.x += horizontal * steeringStep;
  ship.position.y += vertical * steeringStep;

  const tiltBlend = 1 - Math.exp(-10 * deltaTime);
  shipModel.rotation.z += (-horizontal * 0.38 - shipModel.rotation.z) * tiltBlend;
  shipModel.rotation.x += (vertical * 0.22 - shipModel.rotation.x) * tiltBlend;
  updateCamera();
  combat.update(deltaTime, previousShipPosition, keys.has('Space'));

  if (combat.lives > 0 && ship.position.distanceToSquared(planet.position) <= goalRadius ** 2) {
    reachedPlanet = true;
    shipModel.visible = true;
    console.info('Kazandın!');
  }
}

document.body.appendChild(renderer.domElement);
window.addEventListener('resize', resize);
resize();
updateCamera();

await renderer.init();
let previousTime = performance.now();

renderer.setAnimationLoop((now) => {
  const deltaTime = Math.min(0.05, Math.max(0, (now - previousTime) / 1000));
  previousTime = now;
  update(deltaTime, pressedKeys);
  combat.draw(deltaTime);
  renderer.render(scene, camera);
});
