# Space Racer

A browser-based space game I built for CS405 Computer Graphics at Sabancı University in Fall 2026. The project was a chance to experiment with real-time 3D graphics and build a playable scene rather than just a static rendering demo.

## What’s inside

- A spaceship, planet and asteroid field rendered with Three.js and WebGPU.
- Flight controls, camera movement and combat mechanics.
- Custom materials and visual effects using Three.js Shading Language (TSL).
- Separate modules for the ship, space environment, camera, materials and combat.

I also worked on fixing rendering problems during development, including the planet texture seam and distorted asteroid geometry.

## Run locally

Use a browser that supports WebGPU and serve the repository from a local HTTP server. For example, if Python is installed:

```bash
python -m http.server 8000
```

Open `http://localhost:8000` in the browser.

Built with JavaScript, Three.js r187, WebGPURenderer and TSL.
