import { BoxGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, MeshPhysicalNodeMaterial, SphereGeometry } from 'three';
import { makeEngineMap, makeHullMap } from './materials.js';

export function makeShip(scene) {
  // Scene graph: ship, model, engine mount, exhaust
  const ship = new Group();
  const model = new Group();
  const paint = new MeshPhysicalNodeMaterial({
    map: makeHullMap(), metalness: 0.48, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.24,
    emissive: 0x152735, emissiveIntensity: 0.24,
  });
  const hull = new Mesh(new BoxGeometry(0.95, 0.55, 2.6), paint);
  const nose = new Mesh(new ConeGeometry(0.48, 1.3, 4), paint);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -1.55;
  const wings = new Mesh(new BoxGeometry(3.4, 0.16, 0.72), paint);
  wings.position.z = 0.5;
  // Cockpit glass with reflections
  const canopy = new Mesh(
    new SphereGeometry(0.34, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    new MeshPhysicalNodeMaterial({ color: 0xadc9db, metalness: 0.95, roughness: 0.08, clearcoat: 1 }),
  );
  canopy.name = 'Canopy';
  canopy.scale.set(1, 0.7, 1.9);
  canopy.position.set(0, 0.27, -0.32);
  model.add(hull, nose, wings, canopy);

  // Emissive map
  const exhaustMaterial = new MeshPhysicalNodeMaterial({
    color: 0x123c45, emissive: 0x56dbff, emissiveMap: makeEngineMap(), emissiveIntensity: 4.5,
  });
  const housingGeometry = new CylinderGeometry(0.25, 0.31, 0.85, 10).rotateX(Math.PI / 2);
  const exhaustGeometry = new CylinderGeometry(0.17, 0.23, 0.32, 12).rotateX(Math.PI / 2);
  const exhausts = [];
  for (const side of [-1, 1]) {
    const mount = new Group();
    mount.position.set(side * 0.93, 0.04, 0.98);
    const exhaust = new Mesh(exhaustGeometry, exhaustMaterial);
    exhaust.position.z = 0.48;
    mount.add(new Mesh(housingGeometry, paint), exhaust);
    model.add(mount);
    exhausts.push(exhaust);
  }

  ship.add(model);
  scene.add(ship);

  // Animated engine flames
  function animateEngines(time, throttle) {
    for (let i = 0; i < exhausts.length; i++) {
      const flicker = Math.sin(32 * time + i * 1.7);
      exhausts[i].scale.z = 1 + 0.21 * flicker + 1.15 * throttle;
    }
    exhaustMaterial.emissiveIntensity = 4.2 + 0.35 * Math.sin(24 * time) + 1.8 * throttle;
  }

  return { ship, model, animateEngines };
}
