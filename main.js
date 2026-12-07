import { PerspectiveCamera, Scene, WebGPURenderer } from 'three';

const scene = new Scene();
const camera = new PerspectiveCamera(60, 1, 0.1, 4000);
const renderer = new WebGPURenderer();
const pressedKeys = new Set();

window.addEventListener('keydown', (event) => pressedKeys.add(event.code));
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

function update(_deltaTime, _keys) {
  // Ship movement will be added in the next milestone.
}

document.body.appendChild(renderer.domElement);
window.addEventListener('resize', resize);
resize();

await renderer.init();
let previousTime = performance.now();

renderer.setAnimationLoop((now) => {
  const deltaTime = Math.min(0.05, Math.max(0, (now - previousTime) / 1000));
  previousTime = now;
  update(deltaTime, pressedKeys);
  renderer.render(scene, camera);
});
