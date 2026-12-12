import {
  CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace,
} from 'three';

export function makeCanvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const map = new CanvasTexture(canvas);
  // sRGB for colour textures
  map.colorSpace = SRGBColorSpace;
  return map;
}

// Ship colour texture
export function makeHullMap() {
  return makeCanvasTexture(256, 256, (context) => {
    context.fillStyle = '#5b899c';
    context.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 64) {
      context.fillStyle = '#223945';
      context.fillRect(0, y, 256, 3);
      context.fillStyle = '#a2c1c9';
      context.fillRect(0, y + 6, 256, 2);
      context.fillStyle = '#709ba8';
      context.fillRect(8, y + 13, 88, 39);
      context.fillRect(160, y + 13, 88, 39);
      context.fillStyle = '#e1b66e';
      context.fillRect(117, y + 3, 22, 61);
      context.fillStyle = '#394a54';
      context.fillRect(12, y + 45, 4, 4);
      context.fillRect(240, y + 45, 4, 4);
    }
  });
}

// Engine glow texture
export function makeEngineMap() {
  return makeCanvasTexture(64, 64, (context) => {
    context.fillStyle = '#243d45';
    context.fillRect(0, 0, 64, 64);
    context.fillStyle = '#b3fbff';
    for (let x = 0; x < 64; x += 8) context.fillRect(x, 8, 5, 48);
    context.fillStyle = '#ffffff';
    context.fillRect(0, 28, 64, 8);
  });
}

// Asteroid colour and normal maps
export function makeAsteroidMaps() {
  const size = 256;
  const heights = new Float32Array(size * size);
  const craters = [[0.12, 0.28, 0.1], [0.43, 0.28, 0.14], [0.66, 0.51, 0.09],
    [0.83, 0.17, 0.12], [0.3, 0.7, 0.17], [0.68, 0.83, 0.13], [0.98, 0.64, 0.11]];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      let height = 0.06 * Math.sin(2 * Math.PI * (10 * u + 7 * v))
        * Math.cos(2 * Math.PI * (5 * u - 12 * v));
      for (const [cx, cy, radius] of craters) {
        const dx = Math.abs(u - cx);
        const dy = Math.abs(v - cy);
        const distance = Math.hypot(Math.min(dx, 1 - dx), Math.min(dy, 1 - dy)) / radius;
        height -= 0.65 * Math.max(0, 1 - distance * distance) ** 2;
        height += 0.16 * Math.exp(-70 * (distance - 0.94) ** 2);
      }
      heights[y * size + x] = height;
    }
  }

  const colorPixels = new Uint8Array(size * size * 4);
  const normalPixels = new Uint8Array(size * size * 4);
  const heightAt = (x, y) => heights[((y + size) % size) * size + (x + size) % size];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = (y * size + x) * 4;
      const tone = 194 + 72 * heightAt(x, y);
      colorPixels.set([tone, tone - 7, tone - 12, 255], index);
      // Normal from the height differences
      const nx = 9 * (heightAt(x - 1, y) - heightAt(x + 1, y));
      const ny = 9 * (heightAt(x, y - 1) - heightAt(x, y + 1));
      const length = Math.hypot(nx, ny, 1);
      normalPixels.set([128 + 127 * nx / length, 128 + 127 * ny / length, 128 + 127 / length, 255], index);
    }
  }

  const map = new DataTexture(colorPixels, size, size);
  const normalMap = new DataTexture(normalPixels, size, size);
  // Colour map is sRGB, normal map stays linear
  map.colorSpace = SRGBColorSpace;
  for (const texture of [map, normalMap]) {
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    texture.repeat.set(2, 1);
    texture.magFilter = LinearFilter;
    // Mipmaps with trilinear filtering
    texture.minFilter = LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
  }
  return { map, normalMap };
}
