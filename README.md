# wet-napkin-theme-changer

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-B84A27?style=for-the-badge)](https://mehmttth.github.io/wet-napkin-theme-changer/)
[![License: MIT](https://img.shields.io/badge/License-MIT-161513?style=for-the-badge)](LICENSE)

> **Live Demo:** [https://mehmttth.github.io/wet-napkin-theme-changer/](https://mehmttth.github.io/wet-napkin-theme-changer/)

A tactile, capillary ink-wicking dark-theme transition for the web — powered by **Three.js WebGL GLSL shaders** synchronized with the **View Transitions API**.

Instead of a smooth circular wipe, clicking any theme toggle button launches an organic, fibrous wet frontier directly from that button's exact viewport coordinates: ink feathers along individual cellulose fibers while a translucent water front runs ahead of the pigment (just like real ink in tissue paper) when soaking to dark mode, and the wet film retreats leaving a faint coffee-ring tide mark when drying back to light mode. The dark theme itself is styled as ink-soaked tissue: uneven pigment saturation, wet fibers showing through and a faint glossy sheen.

## Preview

| Dry Cotton (Light) | Mid-Transition (Capillary Wicking) | Wet Ink (Dark) |
| --- | --- | --- |
| ![Dry Cotton Light Theme](docs/preview-light.png) | ![Capillary Wet-Napkin Mid-Transition](docs/preview-transition.png) | ![Wet Ink Dark Theme](docs/preview-dark.png) |

## Features

- **Origin-Aware Spread**: Reads any clicked trigger element's `getBoundingClientRect()` center (or explicit `{ x, y }` coordinates) so the transition always radiates from the exact button pressed.
- **True Capillary Branching**: Shared JavaScript & GLSL angular contour combining cross-grain weave anisotropy, seeded asymmetric porosity lobes, and ridged dendritic tendrils.
- **Live Top-Layer WebGL Damp Halo**: Promotes a transparent Three.js WebGL shader canvas into its own `view-transition-name` top-layer group (`z-index: 10000`) so real-time domain-warped fBM veins and a damp leading edge render seamlessly above both old and new DOM snapshots at 60 FPS.
- **Two-Front Wet Paper Physics**: Separate water and pigment fronts (paper chromatography), fiber-aligned ink feathering, a thin tide line and a directional meniscus glint when soaking (`light -> dark`); a thinning wet film and coffee-ring residue when drying (`dark -> light`).
- **Zero-Boilerplate API + Full Control**: Drop in with `createNapkinThemeChanger()` in 6 lines, or drive custom integrations with `NapkinThemeTransition`.
- **Graceful Fallbacks**: Automatically falls back to a full-screen Three.js WebGL capillary wipe when `document.startViewTransition` is unavailable, and respects `prefers-reduced-motion: reduce`.

## How Capillary Wicking Works

1. **Pre-warmed WebGL Overlay**: On initialization, a lightweight transparent Three.js plane compiles its GLSL fragment shader upfront so the first click has zero shader-compile stutter.
2. **Synchronized Contour**: Each `requestAnimationFrame` evaluates a 192-vertex organic capillary polygon from the clicked button's normalized viewport coordinates and updates `--napkin-clip` on `::view-transition-new(root)`.
3. **Top-Layer Fiber Shader**: Using identical harmonic lobe seeds and easing curves, the WebGL fragment shader renders fine anisotropic warp/weft paper fibers, domain-warped fBM capillary veins, and a translucent damp rim hugging the exact DOM reveal boundary.

## Quick Start

```ts
import { createNapkinThemeChanger } from './src/lib';

const changer = createNapkinThemeChanger({
  initialTheme: 'light',
  params: { duration: 800 },
});

document.querySelector('#theme-toggle')?.addEventListener('click', (e) => {
  changer.toggle(e.currentTarget as HTMLElement);
});
```

### Advanced / Direct Engine Usage

```ts
import { NapkinThemeTransition } from './src/lib';

const transition = new NapkinThemeTransition({
  duration: 800,
  fiberScale: 1.25,
  branching: 0.6,
  wetEdgeWidth: 0.085,
});

await transition.triggerFromElement(buttonEl, 'dark', () => {
  document.documentElement.dataset.theme = 'dark';
});
```

## Options (`NapkinTransitionParams`)

| Option | Type | Default | Range | Description |
| --- | --- | --- | --- | --- |
| `duration` | `number` | `800` | `250 – 4000` (ms) | Total capillary soak / dry animation duration. |
| `fiberScale` | `number` | `1.25` | `0.5 – 2.5` | Spatial frequency of cellulose weave & fBM fibers. |
| `branching` | `number` | `0.6` | `0.2 – 1.5` | Amplitude of dendritic capillary tendrils along the frontier. |
| `wetEdgeWidth` | `number` | `0.085` | `0.02 – 0.16` | Normalized thickness of the translucent damp absorption rim. |
| `grainStrength` | `number` | `0.5` | `0.0 – 1.0` | Micro-grain paper texture intensity inside the wet band. |

## Local Development

```bash
git clone https://github.com/mehmttth/wet-napkin-theme-changer.git
cd wet-napkin-theme-changer
npm install
npm run dev
```

Build for production:

```bash
npm run build
npm run preview
```

## License

[MIT](LICENSE)
