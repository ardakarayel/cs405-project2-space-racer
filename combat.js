import {
  Color, CylinderGeometry, DynamicDrawUsage, Euler, IcosahedronGeometry, InstancedMesh, Matrix4,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3,
} from 'three';
import { makeAsteroidMaps } from './materials.js';

const asteroidCount = 48;
const shipRadius = 1.85;
const damageProtection = 2;
const flashDuration = 0.35;
const debrisDuration = 0.65;
const fragmentsPerRock = 24;
const laserSpeed = 175;
const laserRange = 350;
const shotInterval = 0.2;
const flashColor = new Color(0xff893a).multiplyScalar(4);

// Asteroid shape: displaced sphere
function makeAsteroidGeometry() {
  
  // SphereGeometry splits the UV seam and gives each pole triangle its own UVs.
  const geometry = new SphereGeometry(1, 24, 16);
  const positions = geometry.attributes.position;
  const normals = geometry.attributes.normal;
  const direction = new Vector3();
  const gradient = new Vector3();
  const normal = new Vector3();
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    const a = 9 * x + 5 * y;
    const b = 7 * z - 3 * y;
    const displacement = 1 + 0.15 * Math.sin(a) * Math.cos(b);
    positions.setXYZ(i, x * displacement, y * displacement, z * displacement);
    // Gradient of the displacement along the surface, shared across the UV seam.
    const da = 0.15 * Math.cos(a) * Math.cos(b);
    const db = -0.15 * Math.sin(a) * Math.sin(b);
    direction.set(x, y, z);
    gradient.set(9 * da, 5 * da - 3 * db, 7 * db);
    gradient.addScaledVector(direction, -gradient.dot(direction));
    normal.copy(direction).multiplyScalar(displacement).sub(gradient).normalize();
    normals.setXYZ(i, normal.x, normal.y, normal.z);
  }
  return geometry;
}

// Bounding sphere radius
function scaledRadius(positions, scale) {
  let radiusSquared = 0;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i) * scale.x;
    const y = positions.getY(i) * scale.y;
    const z = positions.getZ(i) * scale.z;
    radiusSquared = Math.max(radiusSquared, x * x + y * y + z * z);
  }
  return Math.sqrt(radiusSquared);
}

// Asteroid field: random scale, rotation and colour
function makeAsteroids(mesh, routeLength) {
  let seed = 32334;
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const centerHazards = [4, 12, 22];

  return Array.from({ length: asteroidCount }, (_, index) => {
    const onRoute = centerHazards.includes(index);
    let x = (random() - 0.5) * 132;
    const y = (random() - 0.5) * 94;
    if (index < 4 && Math.abs(x) < 24) x = x < 0 ? -24 : 24;
    const size = 3.4 + random() * 6.2;
    const position = new Vector3(
      onRoute ? 0 : x,
      onRoute ? -size * 0.67 : y,
      -(105 + index * (routeLength - 225) / (asteroidCount - 1)),
    );
    const scale = new Vector3(size, size * (0.84 + random() * 0.24), size * (0.88 + random() * 0.25));
    const color = new Color().setHSL(0.045 + random() * 0.12, 0.12 + random() * 0.2, 0.38 + random() * 0.24);
    mesh.setColorAt(index, color);

    return {
      origin: position.clone(),
      previousPosition: position.clone(),
      position,
      scale,
      radius: scaledRadius(mesh.geometry.attributes.position, scale),
      color,
      rotation: new Euler(random() * Math.PI, random() * Math.PI, random() * Math.PI),
      spin: new Vector3(0.2 + random() * 0.5, -0.5 - random() * 0.5, 0.1 + random() * 0.4),
      drift: !onRoute && index % 3 === 1 ? new Vector3(2 + random() * 4, random() * 3, random() * 2) : new Vector3(),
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
  const rockMaterial = new MeshStandardMaterial({
    ...makeAsteroidMaps(),
    roughness: 0.92, emissive: 0x504358, emissiveIntensity: 0.32,
  });
  // Instancing
  const rocks = new InstancedMesh(rockGeometry, rockMaterial, asteroidCount);
  rocks.name = 'Asteroid field';
  rocks.instanceMatrix.setUsage(DynamicDrawUsage);
  rocks.frustumCulled = false;
  let asteroids = makeAsteroids(rocks, routeLength);
  rocks.instanceColor.setUsage(DynamicDrawUsage);
  scene.add(rocks);

  // Explosion particles
  const debris = new InstancedMesh(new IcosahedronGeometry(1, 0), new MeshBasicMaterial(), asteroidCount * fragmentsPerRock);
  debris.name = 'Asteroid debris';
  debris.instanceMatrix.setUsage(DynamicDrawUsage);
  debris.setColorAt(0, new Color());
  debris.instanceColor.setUsage(DynamicDrawUsage);
  debris.frustumCulled = false;
  debris.count = 0;
  scene.add(debris);
  const fragments = [];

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

  // Tumbling and drifting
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

  // Closest hit along the segment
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

  // Flash and fragments
  function destroyRock(rock) {
    rock.active = false;
    rock.flash = flashDuration;
    for (let i = 0; i < fragmentsPerRock; i++) {
      const direction = new Vector3().randomDirection();
      const position = rock.position.clone().addScaledVector(direction, rock.radius * 0.54);
      fragments.push({
        position, velocity: direction.multiplyScalar(14 + Math.random() * 17),
        time: debrisDuration, size: 0.24 + Math.random() * 0.39,
        color: rock.color.clone().lerp(flashColor, 0.35 + Math.random() * 0.6),
      });
    }
  }

  // Laser with limited fire rate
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

  // Laser hit test and score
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
    if (deltaTime === 0) return;
    updateAsteroids(deltaTime);
    updateLasers(deltaTime);
    cooldown = Math.max(0, cooldown - deltaTime);
    invulnerable = Math.max(0, invulnerable - deltaTime);

    // Ship collision and lives
    if (invulnerable === 0) {
      const hit = firstImpact(previousShipPosition, ship.position, shipRadius);
      if (hit) {
        destroyRock(hit);
        lives -= 1;
        invulnerable = damageProtection;
      }
    }

    // Blinking while invulnerable
    shipModel.visible = lives > 0 && (invulnerable === 0 || Math.ceil(invulnerable * 10) % 2 === 0);
    if (firing && cooldown <= 1e-8 && lives > 0) fireLaser();
  }

  // Per-instance transform and colour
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

    for (let i = fragments.length - 1; i >= 0; i--) {
      const fragment = fragments[i];
      fragment.time -= deltaTime;
      if (fragment.time <= 0) {
        fragments[i] = fragments[fragments.length - 1];
        fragments.pop();
      } else {
        fragment.position.addScaledVector(fragment.velocity, deltaTime);
      }
    }
    fragments.forEach((fragment, index) => {
      const fade = fragment.time / debrisDuration;
      visibleScale.setScalar(fragment.size * fade);
      matrix.compose(fragment.position, orientation.identity(), visibleScale);
      debris.setMatrixAt(index, matrix);
      debris.setColorAt(index, visibleColor.copy(fragment.color).multiplyScalar(fade));
    });
    debris.count = fragments.length;
    if (debris.count > 0) {
      debris.instanceMatrix.needsUpdate = true;
      debris.instanceColor.needsUpdate = true;
    }
  }

  draw(0);

  function clearLasers() {
    for (const { beam } of lasers) scene.remove(beam);
    lasers.length = 0;
  }

  function setAnisotropy(anisotropy) {
    rockMaterial.map.anisotropy = anisotropy;
    rockMaterial.normalMap.anisotropy = anisotropy;
  }

  function reset() {
    clearLasers();
    fragments.length = 0;
    asteroids = makeAsteroids(rocks, routeLength);
    elapsed = 0;
    cooldown = 0;
    invulnerable = 0;
    lives = 3;
    score = 0;
    shipModel.visible = true;
    draw(0);
  }

  return { update, draw, reset, clearLasers, setAnisotropy, get lives() { return lives; }, get score() { return score; } };
}
