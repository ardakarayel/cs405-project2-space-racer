import {
  Color, CylinderGeometry, DynamicDrawUsage, Euler, IcosahedronGeometry, InstancedMesh, Matrix4,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector3,
} from 'three';
import { makeAsteroidMaps } from './materials.js';

const asteroidCount = 48;
const shipRadius = 1.85;
const damageProtection = 2;
const flashDuration = 0.22;
const laserSpeed = 175;
const laserRange = 350;
const shotInterval = 0.2;
const flashColor = new Color(0xff893a);

function makeAsteroidGeometry() {
  const geometry = new IcosahedronGeometry(1, 1);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    const displacement = 1 + 0.15 * Math.sin(9 * x + 5 * y) * Math.cos(7 * z - 3 * y);
    positions.setXYZ(i, x * displacement, y * displacement, z * displacement);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function makeAsteroids(mesh, routeLength, unitRadius) {
  let seed = 32334;
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const centerHazards = [0, 5, 11];

  return Array.from({ length: asteroidCount }, (_, index) => {
    const onRoute = centerHazards.includes(index);
    const position = new Vector3(
      onRoute ? 0 : (random() - 0.5) * 132,
      onRoute ? 0 : (random() - 0.5) * 94,
      -(105 + index * (routeLength - 225) / (asteroidCount - 1)),
    );
    const size = 3.4 + random() * 6.2;
    const scale = new Vector3(size, size * (0.66 + random() * 0.47), size * (0.78 + random() * 0.45));
    const color = new Color().setHSL(0.045 + random() * 0.12, 0.12 + random() * 0.2, 0.38 + random() * 0.24);
    mesh.setColorAt(index, color);

    return {
      origin: position.clone(),
      previousPosition: position.clone(),
      position,
      scale,
      radius: unitRadius * Math.max(scale.x, scale.y, scale.z),
      color,
      rotation: new Euler(random() * Math.PI, random() * Math.PI, random() * Math.PI),
      spin: new Vector3(0.2 + random() * 0.5, -0.5 - random() * 0.5, 0.1 + random() * 0.4),
      drift: index % 3 === 1 ? new Vector3(2 + random() * 4, random() * 3, random() * 2) : new Vector3(),
      phase: random() * Math.PI * 2,
      active: true,
      flash: 0,
    };
  });
}

// Test the segment relative to the moving sphere. Return its first impact in [0, 1].
function sphereHitFraction(start, end, sphereStart, sphereEnd, radius) {
  const x = start.x - sphereStart.x;
  const y = start.y - sphereStart.y;
  const z = start.z - sphereStart.z;
  const c = x * x + y * y + z * z - radius * radius;
  if (c <= 0) return 0;

  const dx = end.x - sphereEnd.x - x;
  const dy = end.y - sphereEnd.y - y;
  const dz = end.z - sphereEnd.z - z;
  const a = dx * dx + dy * dy + dz * dz;
  const halfB = x * dx + y * dy + z * dz;
  if (a === 0 || halfB >= 0) return Infinity;

  const discriminant = halfB * halfB - a * c;
  if (discriminant < 0) return Infinity;
  const fraction = (-halfB - Math.sqrt(discriminant)) / a;
  return fraction <= 1 ? fraction : Infinity;
}

export function makeCombat(scene, ship, shipModel, routeLength) {
  const rockGeometry = makeAsteroidGeometry();
  const { center, radius } = rockGeometry.boundingSphere;
  const unitRadius = radius + center.length();
  const rockMaterial = new MeshStandardMaterial({
    ...makeAsteroidMaps(),
    roughness: 0.92, flatShading: true, emissive: 0x504358, emissiveIntensity: 0.32,
  });
  const rocks = new InstancedMesh(rockGeometry, rockMaterial, asteroidCount);
  rocks.name = 'Asteroid field';
  rocks.instanceMatrix.setUsage(DynamicDrawUsage);
  rocks.frustumCulled = false;
  let asteroids = makeAsteroids(rocks, routeLength, unitRadius);
  rocks.instanceColor.setUsage(DynamicDrawUsage);
  scene.add(rocks);

  const laserLength = 3.8;
  const laserGeometry = new CylinderGeometry(0.075, 0.075, laserLength, 8);
  laserGeometry.rotateX(Math.PI / 2);
  const laserMaterial = new MeshBasicMaterial({ color: new Color(0x6efff1).multiplyScalar(3) });
  const lasers = [];
  const laserEnd = new Vector3();
  const matrix = new Matrix4();
  const orientation = new Quaternion();
  const visibleScale = new Vector3();
  const visibleColor = new Color();
  let elapsed = 0;
  let cooldown = 0;
  let invulnerable = 0;
  let lives = 3;
  let score = 0;

  function updateAsteroids(deltaTime) {
    elapsed += deltaTime;
    for (const rock of asteroids) {
      if (!rock.active) continue;
      rock.previousPosition.copy(rock.position);
      const offset = Math.sin(0.37 * elapsed + rock.phase) - Math.sin(rock.phase);
      rock.position.copy(rock.origin).addScaledVector(rock.drift, offset);
      rock.rotation.x += rock.spin.x * deltaTime;
      rock.rotation.y += rock.spin.y * deltaTime;
      rock.rotation.z += rock.spin.z * deltaTime;
    }
  }

  function firstImpact(start, end, padding, maxFraction = 1) {
    let closest;
    let closestFraction = Infinity;
    for (const rock of asteroids) {
      if (!rock.active) continue;
      const hit = sphereHitFraction(start, end, rock.previousPosition, rock.position, rock.radius + padding);
      if (hit <= maxFraction && hit < closestFraction) {
        closest = rock;
        closestFraction = hit;
      }
    }
    return closest;
  }

  function destroyRock(rock) {
    rock.active = false;
    rock.flash = flashDuration;
  }

  function fireLaser() {
    const tip = ship.position.clone();
    tip.y += 0.1;
    tip.z -= 2.3;
    const beam = new Mesh(laserGeometry, laserMaterial);
    beam.name = 'Laser';
    beam.position.copy(tip);
    beam.position.z += laserLength / 2;
    scene.add(beam);
    lasers.push({ tip, beam, remaining: laserRange });
    cooldown = shotInterval;
  }

  function updateLasers(deltaTime) {
    const step = laserSpeed * deltaTime;
    if (step === 0) return;

    for (let i = lasers.length - 1; i >= 0; i--) {
      const laser = lasers[i];
      laserEnd.copy(laser.tip);
      laserEnd.z -= step;
      const hit = firstImpact(laser.tip, laserEnd, 0, Math.min(1, laser.remaining / step));
      if (hit) {
        destroyRock(hit);
        score += 1;
        console.info(`Skor: ${score}`);
      }

      laser.remaining -= step;
      if (hit || laser.remaining <= 0) {
        scene.remove(laser.beam);
        lasers.splice(i, 1);
      } else {
        laser.tip.copy(laserEnd);
        laser.beam.position.z = laser.tip.z + laserLength / 2;
      }
    }
  }

  function update(deltaTime, previousShipPosition, firing) {
    updateAsteroids(deltaTime);
    updateLasers(deltaTime);
    cooldown = Math.max(0, cooldown - deltaTime);
    invulnerable = Math.max(0, invulnerable - deltaTime);

    if (invulnerable === 0) {
      const hit = firstImpact(previousShipPosition, ship.position, shipRadius);
      if (hit) {
        destroyRock(hit);
        lives -= 1;
        invulnerable = damageProtection;
        console.info(lives > 0 ? `Can: ${lives}` : `Oyun bitti. Skor: ${score}`);
      }
    }

    shipModel.visible = lives > 0 && (invulnerable === 0 || Math.ceil(invulnerable * 10) % 2 === 0);
    if (firing && cooldown <= 1e-8 && lives > 0) fireLaser();
  }

  function draw(deltaTime) {
    let visibleCount = 0;
    for (const rock of asteroids) {
      rock.flash = Math.max(0, rock.flash - deltaTime);
      if (!rock.active && rock.flash === 0) continue;

      orientation.setFromEuler(rock.rotation);
      visibleScale.copy(rock.scale);
      visibleColor.copy(rock.color);

      if (!rock.active) {
        const remaining = rock.flash / flashDuration;
        visibleScale.multiplyScalar(remaining * (2 - remaining) * 1.35);
        visibleColor.lerp(flashColor, Math.min(1, remaining * 2));
      }

      matrix.compose(rock.position, orientation, visibleScale);
      rocks.setMatrixAt(visibleCount, matrix);
      rocks.setColorAt(visibleCount, visibleColor);
      visibleCount += 1;
    }

    rocks.count = visibleCount;
    rocks.instanceMatrix.needsUpdate = true;
    rocks.instanceColor.needsUpdate = true;
  }

  draw(0);

  function reset() {
    for (const { beam } of lasers) scene.remove(beam);
    lasers.length = 0;
    asteroids = makeAsteroids(rocks, routeLength, unitRadius);
    elapsed = 0;
    cooldown = 0;
    invulnerable = 0;
    lives = 3;
    score = 0;
    shipModel.visible = true;
    draw(0);
  }

  return { update, draw, reset, get lives() { return lives; }, get score() { return score; } };
}
