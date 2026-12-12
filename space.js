import {
  BackSide, Color, DirectionalLight, EquirectangularReflectionMapping, Mesh, MeshBasicNodeMaterial,
  MeshStandardNodeMaterial, RepeatWrapping, SphereGeometry, Vector3,
} from 'three';
import { abs, asin, atan, dFdx, dFdy, fract, positionGeometry, select, texture, vec2 } from 'three/tsl';
import { makeCanvasTexture } from './materials.js';

// Sky texture
function drawStars(context, width, height) {
  let seed = 405;
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const haze = context.createLinearGradient(0, 0, 0, height);
  haze.addColorStop(0, '#02040e');
  haze.addColorStop(0.34, '#070c20');
  haze.addColorStop(0.54, '#18223c');
  haze.addColorStop(0.70, '#060a19');
  haze.addColorStop(1, '#02040e');
  context.fillStyle = haze;
  context.fillRect(0, 0, width, height);

  for (let i = 0; i < 6500; i++) {
    const x = random() * width;
    const y = (Math.asin(2 * random() - 1) / Math.PI + 0.5) * height;
    const brightness = random();
    const radius = brightness > 0.97 ? 1.6 : 0.4 + 0.6 * brightness;
    context.globalAlpha = 0.25 + 0.75 * brightness;
    context.fillStyle = random() < 0.25 ? '#b1ceff' : '#fff8e8';

    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
    if (x < radius || x > width - radius) {
      const wrappedX = x < radius ? x + width : x - width;
      context.beginPath();
      context.arc(wrappedX, y, radius, 0, Math.PI * 2);
      context.fill();
    }
  }
}

// Equirectangular planet texture
function drawPlanet(context, width, height) {
  const image = context.createImageData(width, height);

  for (let row = 0; row < height; row++) {
    const latitude = (0.5 - (row + 0.5) / height) * Math.PI;
    const y = Math.sin(latitude);
    const ring = Math.cos(latitude);

    for (let column = 0; column < width; column++) {
      const longitude = ((column + 0.5) / width - 0.5) * 2 * Math.PI;
      const x = ring * Math.cos(longitude);
      const z = ring * Math.sin(longitude);

      // Evaluate the terrain on the sphere so the texture joins at both ends.
      const terrain = Math.sin(6 * x + 3 * y) * Math.cos(5 * z - 2 * y)
        + 0.55 * Math.sin(11 * z - 7 * y + 4 * x)
        + 0.18 * Math.sin(26 * x + 17 * y) * Math.cos(23 * z + 11 * y);
      const detail = Math.sin(66 * x + 15 * z) * Math.cos(52 * y - 21 * z);
      const land = Math.max(0, Math.min(1, (terrain - 0.23) * 6));
      const ice = Math.max(0, Math.min(1, (Math.abs(y) + 0.035 * detail - 0.83) * 10));
      const elevation = Math.max(0, terrain - 0.3);
      const red = 14 + land * (34 + 55 * elevation) + 4 * detail;
      const green = 56 + land * (49 + 29 * elevation) + 7 * detail;
      const blue = 115 - land * 38 + 9 * detail;

      const index = (row * width + column) * 4;
      image.data[index] = red + (216 - red) * ice;
      image.data[index + 1] = green + (233 - green) * ice;
      image.data[index + 2] = blue + (245 - blue) * ice;
      image.data[index + 3] = 255;
    }
  }

  context.putImageData(image, 0, 0);
}

// Environment map
function makeEnvironment(starMap, sunDirection) {
  return makeCanvasTexture(1024, 512, (context, width, height) => {
    context.drawImage(starMap.image, 0, 0, width, height);
    const sunX = (Math.atan2(sunDirection.z, sunDirection.x) / (2 * Math.PI) + 0.5) * width;
    const sunY = (0.5 - Math.asin(sunDirection.y) / Math.PI) * height;
    const highlights = [
      [sunX, sunY, 95, '#fff4d8', '#d37e49', '#d37e4900'],
      [0.69 * width, 0.37 * height, 120, '#d1f7ff', '#3d83cf', '#3d83cf00'],
      [0.47 * width, 0.67 * height, 98, '#deb6ff', '#7747b6', '#7747b600'],
    ];
    for (const [x, y, radius, core, halo, edge] of highlights) {
      const glow = context.createRadialGradient(x, y, 0, x, y, radius);
      glow.addColorStop(0, core);
      glow.addColorStop(0.33, halo);
      glow.addColorStop(1, edge);
      context.fillStyle = glow;
      context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
  });
}

// Adapted from CS405 Week 9, step 5: object-space spherical UVs and seam-safe mip gradients.
function sphericalColor(map) {
  const direction = positionGeometry.normalize();
  const uv = vec2(
    atan(direction.z, direction.x).div(2 * Math.PI).add(0.5),
    asin(direction.y.clamp(-1, 1)).div(Math.PI).add(0.5),
  );
  const shifted = vec2(fract(uv.x.add(0.5)), uv.y);
  // Seam fix: choose the smaller derivative
  const gradient = (derivative) => {
    const original = derivative(uv);
    const continuous = derivative(shifted);
    return select(abs(original.x).lessThan(abs(continuous.x)), original, continuous);
  };
  return texture(map, uv).grad(gradient(dFdx), gradient(dFdy));
}

export function makeSpace(scene) {
  // Sun direction, also used for the environment map
  const sunDirection = new Vector3(-1, 0.3, -0.2).normalize();
  const starMap = makeCanvasTexture(2048, 1024, drawStars);
  starMap.wrapS = RepeatWrapping;
  // As in Week 9 step 7, Three.js prefilters the equirectangular sky for material reflections.
  const environment = makeEnvironment(starMap, sunDirection);
  environment.mapping = EquirectangularReflectionMapping;
  scene.environment = environment;
  scene.environmentIntensity = 1.6;

  // Sky sphere without depth writes
  const sky = new Mesh(
    new SphereGeometry(1000, 64, 32),
    new MeshBasicNodeMaterial({
      side: BackSide,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
    }),
  );
  sky.material.colorNode = sphericalColor(starMap);
  sky.renderOrder = -1;

  const planetRadius = 160;
  const planetMaterial = new MeshStandardNodeMaterial({ roughness: 0.86 });
  const planetMap = makeCanvasTexture(1024, 512, drawPlanet);
  planetMap.wrapS = RepeatWrapping;
  planetMaterial.colorNode = sphericalColor(planetMap);
  // Weak environment light keeps the night side dark
  planetMaterial.envMap = environment;
  planetMaterial.envMapIntensity = 0.2;
  const planet = new Mesh(new SphereGeometry(planetRadius, 96, 48), planetMaterial);
  planet.position.set(0, 0, -3120);

  // Star as the light source
  const sun = new DirectionalLight(0xffedda, 2.6);
  sun.position.copy(sunDirection);
  const sunDisk = new Mesh(
    new SphereGeometry(15, 24, 16),
    new MeshBasicNodeMaterial({ color: new Color(0xffdfad).multiplyScalar(5), depthTest: false, depthWrite: false }),
  );
  sunDisk.name = 'Sun';
  sunDisk.renderOrder = -0.5;
  scene.add(sky, planet, sun, sunDisk);

  // Sky stays centred on the camera
  function updateBackdrop(cameraPosition) {
    sky.position.copy(cameraPosition);
    sunDisk.position.copy(cameraPosition).addScaledVector(sunDirection, 900);
  }

  return { planet, planetMap, goalRadius: planetRadius * 1.5, updateBackdrop };
}
