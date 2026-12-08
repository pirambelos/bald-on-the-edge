# Assets

Every visual in Bald on the Edge is generated in code at runtime from Three.js
primitives and shaders written for this project (the climber, the pillars, the
sky gradient, mountains, mist, wind streaks, aim arrow). The repository holds no
image, model, audio or font files. The HUD uses the system's own fonts
(`'Trebuchet MS', 'Segoe UI', system-ui, sans-serif`); none are bundled.

## Third-party code bundled into the game

| What | Where it comes from | License |
| --- | --- | --- |
| three.js (incl. `examples/jsm/environments/RoomEnvironment.js`, used to build the env map procedurally) | https://www.npmjs.com/package/three | MIT, https://github.com/mrdoob/three.js/blob/dev/LICENSE |

Build and test tools (Vite, Vitest) are development dependencies only and are
not shipped in `dist/`.

When adding any asset not made for this project, list its source and license here.
