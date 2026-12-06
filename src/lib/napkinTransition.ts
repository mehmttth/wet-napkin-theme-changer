import * as THREE from 'three';
import {
  DEFAULT_NAPKIN_PARAMS,
  type NapkinDebugHandle,
  type NapkinDebugState,
  type NapkinOriginCoordinates,
  type NapkinThemeChanger,
  type NapkinThemeChangerConfig,
  type NapkinTransitionOptions,
  type NapkinTransitionParams,
  type NapkinTriggerExtra,
  type NapkinTriggerOrigin,
  type ThemeMode,
} from './types';
import {
  NAPKIN_FRAGMENT_SHADER,
  NAPKIN_VERTEX_SHADER,
  capillaryEase,
  computeTargetMaxRadius,
  createCapillaryWaveConfig,
  generateCapillaryClipPolygon,
  type CapillaryWaveConfig,
} from './napkinShaders';

export type {
  NapkinDebugHandle,
  NapkinDebugState,
  NapkinOriginCoordinates,
  NapkinThemeChanger,
  NapkinThemeChangerConfig,
  NapkinTransitionOptions,
  NapkinTransitionParams,
  NapkinTriggerExtra,
  NapkinTriggerOrigin,
  ThemeMode,
};
export { DEFAULT_NAPKIN_PARAMS };

interface ViewTransitionLike {
  ready: Promise<void>;
  finished: Promise<void>;
  updateCallbackDone: Promise<void>;
  skipTransition?: () => void;
}

type DocumentWithVT = Document & {
  startViewTransition?: (updateCallback: () => void | Promise<void>) => ViewTransitionLike;
};

declare global {
  interface Window {
    __napkinDebug?: NapkinDebugHandle;
  }
}

const STYLE_ELEMENT_ID = 'napkin-view-transition-styles';
const CANVAS_ELEMENT_ID = 'napkin-transition-canvas';
const TRANSITION_CLASS = 'napkin-transitioning';

const VIEW_TRANSITION_CSS = `
@keyframes napkin-vt-hold {
  from { opacity: 1; }
  to { opacity: 1; }
}

:root.${TRANSITION_CLASS}::view-transition-group(root),
:root.${TRANSITION_CLASS}::view-transition-image-pair(root) {
  animation: none !important;
  mix-blend-mode: normal !important;
}

:root.${TRANSITION_CLASS}::view-transition-group(root) {
  z-index: 1;
}

:root.${TRANSITION_CLASS}::view-transition-old(root) {
  z-index: 1;
  animation: napkin-vt-hold 600s linear both !important;
  mix-blend-mode: normal !important;
}

:root.${TRANSITION_CLASS}::view-transition-new(root) {
  z-index: 2;
  animation: napkin-vt-hold 600s linear both !important;
  mix-blend-mode: normal !important;
  clip-path: var(--napkin-clip, polygon(50% 50%, 50% 50%, 50% 50%));
}

:root.${TRANSITION_CLASS}::view-transition-group(napkin-shader) {
  z-index: 10000;
  animation: none !important;
  pointer-events: none !important;
}

:root.${TRANSITION_CLASS}::view-transition-image-pair(napkin-shader) {
  isolation: auto;
  animation: none !important;
}

:root.${TRANSITION_CLASS}::view-transition-old(napkin-shader) {
  display: none !important;
  animation: none !important;
}

:root.${TRANSITION_CLASS}::view-transition-new(napkin-shader),
:root.${TRANSITION_CLASS}::view-transition-new(napkin-shader):only-child {
  animation: napkin-vt-hold 600s linear both !important;
  mix-blend-mode: normal !important;
  width: 100%;
  height: 100%;
}
`;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function sanitizeParams(
  base: NapkinTransitionParams,
  patch?: Partial<NapkinTransitionParams>
): NapkinTransitionParams {
  if (!patch) return { ...base };
  return {
    duration: clamp(patch.duration ?? base.duration, 250, 4000),
    fiberScale: clamp(patch.fiberScale ?? base.fiberScale, 0.5, 2.5),
    branching: clamp(patch.branching ?? base.branching, 0.2, 1.5),
    wetEdgeWidth: clamp(patch.wetEdgeWidth ?? base.wetEdgeWidth, 0.02, 0.16),
    grainStrength: clamp(patch.grainStrength ?? base.grainStrength, 0.0, 1.0),
  };
}

/**
 * Resolves an element, pointer/mouse event, or explicit `{ x, y }` coordinates
 * into viewport pixel coordinates. Keyboard-activated click events `(0, 0)`
 * gracefully fall back to the event target element's bounding-box center.
 */
export function resolveOriginCoordinates(
  triggerElOrCoords?: NapkinTriggerOrigin
): NapkinOriginCoordinates {
  if (typeof window === 'undefined') {
    return { x: 0, y: 0 };
  }

  const fallbackCenter = (): NapkinOriginCoordinates => ({
    x: (document.documentElement.clientWidth || window.innerWidth) * 0.5,
    y: (document.documentElement.clientHeight || window.innerHeight) * 0.5,
  });

  if (!triggerElOrCoords) {
    return fallbackCenter();
  }

  if (typeof HTMLElement !== 'undefined' && triggerElOrCoords instanceof HTMLElement) {
    const rect = triggerElOrCoords.getBoundingClientRect();
    return {
      x: rect.left + rect.width * 0.5,
      y: rect.top + rect.height * 0.5,
    };
  }

  if ('clientX' in triggerElOrCoords && 'clientY' in triggerElOrCoords) {
    const { clientX, clientY } = triggerElOrCoords;
    if (clientX === 0 && clientY === 0) {
      const targetEl =
        triggerElOrCoords.currentTarget instanceof HTMLElement
          ? triggerElOrCoords.currentTarget
          : triggerElOrCoords.target instanceof HTMLElement
            ? triggerElOrCoords.target
            : null;
      if (targetEl) {
        const rect = targetEl.getBoundingClientRect();
        return {
          x: rect.left + rect.width * 0.5,
          y: rect.top + rect.height * 0.5,
        };
      }
      return fallbackCenter();
    }
    return { x: clientX, y: clientY };
  }

  if ('x' in triggerElOrCoords && 'y' in triggerElOrCoords) {
    return { x: triggerElOrCoords.x, y: triggerElOrCoords.y };
  }

  return fallbackCenter();
}

interface UniformMap {
  [uniform: string]: THREE.IUniform<unknown>;
  uResolution: THREE.IUniform<THREE.Vector2>;
  uOrigin: THREE.IUniform<THREE.Vector2>;
  uBaseRadius: THREE.IUniform<number>;
  uProgress: THREE.IUniform<number>;
  uEased: THREE.IUniform<number>;
  uToDark: THREE.IUniform<number>;
  uFiberScale: THREE.IUniform<number>;
  uBranching: THREE.IUniform<number>;
  uWetEdgeWidth: THREE.IUniform<number>;
  uGrainStrength: THREE.IUniform<number>;
  uSeed: THREE.IUniform<number>;
  uPaperAngle: THREE.IUniform<number>;
  uPhaseA: THREE.IUniform<THREE.Vector4>;
  uPhaseB: THREE.IUniform<THREE.Vector4>;
  uPhaseC: THREE.IUniform<THREE.Vector4>;
  uRenderMode: THREE.IUniform<number>;
}

/**
 * Wet-Napkin Capillary Wicking Theme Transition engine.
 *
 * Combines the CSS View Transitions API (`::view-transition-new(root)` driven by
 * an aspect-corrected 192-vertex dendritic capillary `clip-path`) with a live
 * top-layer Three.js WebGL fragment shader (`view-transition-name: napkin-shader`)
 * that paints domain-warped fBM capillary veins, woven cellulose fibers, and a
 * translucent damp absorption/evaporation rim directly over both themes at 60 FPS.
 */
export class NapkinThemeTransition {
  private params: NapkinTransitionParams;
  private transitioning = false;
  private disposed = false;

  private canvas: HTMLCanvasElement | null = null;
  private styleEl: HTMLStyleElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.OrthographicCamera | null = null;
  private geometry: THREE.PlaneGeometry | null = null;
  private material: THREE.ShaderMaterial | null = null;
  private uniforms: UniformMap | null = null;
  private webglFailed = false;

  private rafId: number | null = null;
  private prewarmTimerId: number | null = null;
  private activeViewTransition: ViewTransitionLike | null = null;
  private webglWarmedUp = false;

  private currentProgress = 0;
  private currentEased = 0;
  private currentToTheme: ThemeMode | null = null;
  private currentOriginNorm: [number, number] = [0.5, 0.5];
  private currentMode: 'view-transition' | 'webgl-fallback' | 'idle' = 'idle';
  private heldProgress: number | null = null;
  private resumeHeldRender: (() => void) | null = null;
  private rerenderHeldFrame: (() => void) | null = null;

  private readonly handleResizeBound: () => void;

  /** Creates a new transition engine and pre-warms its WebGL shader pipeline on startup. */
  constructor(initialParams?: Partial<NapkinTransitionParams>) {
    this.params = sanitizeParams(DEFAULT_NAPKIN_PARAMS, initialParams);
    this.handleResizeBound = this.handleResize.bind(this);

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.handleResizeBound, { passive: true });
      this.installDebugHandle();
      this.schedulePrewarm();
    }
  }

  /** Merges and clamps new persistent physical parameters for future transitions. */
  public setParams(params: Partial<NapkinTransitionParams>): void {
    this.params = sanitizeParams(this.params, params);
  }

  /** Returns a copy of the currently configured transition parameters. */
  public getParams(): NapkinTransitionParams {
    return { ...this.params };
  }

  /** Returns `true` while a capillary theme transition is currently in flight. */
  public isTransitioning(): boolean {
    return this.transitioning;
  }

  /**
   * Convenience helper that computes the center coordinates of `element` via
   * `getBoundingClientRect()` and triggers the capillary wave from that exact point.
   */
  public triggerFromElement(
    element: HTMLElement,
    toTheme: ThemeMode,
    onApplyTheme: () => void,
    extra?: NapkinTriggerExtra
  ): Promise<void> {
    const rect = element.getBoundingClientRect();
    return this.trigger({
      originX: rect.left + rect.width * 0.5,
      originY: rect.top + rect.height * 0.5,
      toTheme,
      onApplyTheme,
      onProgress: extra?.onProgress,
      params: extra?.params,
    });
  }

  /**
   * Triggers a wet-napkin capillary wicking transition originating from
   * `(options.originX, options.originY)` in viewport pixel coordinates.
   */
  public async trigger(options: NapkinTransitionOptions): Promise<void> {
    if (this.disposed || this.transitioning) {
      return;
    }

    const activeParams = sanitizeParams(this.params, options.params);
    const [viewportW, viewportH] = this.getViewportSize();
    const originNormX = clamp(options.originX / viewportW, 0, 1);
    const originNormY = clamp(options.originY / viewportH, 0, 1);
    const originNorm: [number, number] = [originNormX, originNormY];

    this.currentOriginNorm = originNorm;
    this.currentToTheme = options.toTheme;
    this.currentProgress = 0;
    this.currentEased = 0;

    // Respect prefers-reduced-motion cleanly
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      options.onApplyTheme();
      options.onProgress?.(1, originNorm, options.toTheme);
      this.currentProgress = 1;
      this.currentEased = 1;
      return;
    }

    this.transitioning = true;
    this.ensureStyles();
    const hasWebGL = this.ensureWebGL();
    if (hasWebGL) {
      this.syncCanvasSize();
    }

    const waveConfig = createCapillaryWaveConfig();
    const docWithVT = document as DocumentWithVT;
    const supportsVT = typeof docWithVT.startViewTransition === 'function';

    try {
      if (supportsVT && docWithVT.startViewTransition) {
        this.currentMode = 'view-transition';
        await this.runViewTransition(
          docWithVT.startViewTransition.bind(docWithVT),
          options,
          activeParams,
          originNorm,
          waveConfig,
          hasWebGL
        );
      } else if (hasWebGL) {
        this.currentMode = 'webgl-fallback';
        await this.runWebGLFallback(options, activeParams, originNorm, waveConfig);
      } else {
        options.onApplyTheme();
        options.onProgress?.(1, originNorm, options.toTheme);
      }
    } finally {
      this.cleanupAfterTransition();
      this.transitioning = false;
      this.currentMode = 'idle';
    }
  }

  /** Disposes Three.js resources, removes injected DOM nodes, and detaches listeners. */
  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.prewarmTimerId !== null) {
      window.clearTimeout(this.prewarmTimerId);
      this.prewarmTimerId = null;
    }

    this.cancelRunningAnimations();
    this.cleanupAfterTransition();

    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.handleResizeBound);
      if (window.__napkinDebug) {
        delete window.__napkinDebug;
      }
    }

    this.geometry?.dispose();
    this.material?.dispose();
    this.renderer?.dispose();

    if (this.canvas && this.canvas.parentNode) {
      this.canvas.parentNode.removeChild(this.canvas);
    }
    if (this.styleEl && this.styleEl.parentNode) {
      this.styleEl.parentNode.removeChild(this.styleEl);
    }

    this.geometry = null;
    this.material = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.uniforms = null;
    this.canvas = null;
    this.styleEl = null;
  }

  // -------------------------------------------------------------------------
  // Primary Engine: View Transitions API + Live Top-Layer Three.js Shader
  // -------------------------------------------------------------------------
  private async runViewTransition(
    startViewTransition: (cb: () => void | Promise<void>) => ViewTransitionLike,
    options: NapkinTransitionOptions,
    params: NapkinTransitionParams,
    originNorm: [number, number],
    waveConfig: CapillaryWaveConfig,
    hasWebGL: boolean
  ): Promise<void> {
    const root = document.documentElement;
    const [initW, initH] = this.getViewportSize();
    const aspect = initW / initH;
    const maxRadius = computeTargetMaxRadius(originNorm[0], originNorm[1], aspect, params);

    // Prepare collapsed initial clip-path before DOM theme flips so frame 0 has zero flash
    const initialClip = generateCapillaryClipPolygon(
      originNorm[0],
      originNorm[1],
      aspect,
      0,
      params.branching,
      params.fiberScale,
      waveConfig,
      192
    );
    root.style.setProperty('--napkin-clip', initialClip);
    root.classList.add(TRANSITION_CLASS);

    // Keep WebGL canvas hidden during old-state capture so ::view-transition-old(root)
    // is spotless and no redundant ::view-transition-old(napkin-shader) snapshot is taken.
    if (hasWebGL && this.canvas) {
      this.clearWebGL();
      this.canvas.style.viewTransitionName = '';
      this.canvas.style.opacity = '0';
      this.canvas.style.visibility = 'hidden';
    }

    let themeApplied = false;
    const applyOnce = () => {
      if (!themeApplied) {
        themeApplied = true;
        options.onApplyTheme();
      }
    };

    let vt: ViewTransitionLike;
    try {
      vt = startViewTransition(() => {
        applyOnce();
        if (hasWebGL && this.canvas) {
          this.configureUniformsForWave(originNorm, options.toTheme, params, waveConfig, 0.0);
          this.canvas.style.visibility = 'visible';
          this.canvas.style.opacity = '1';
          this.canvas.style.viewTransitionName = 'napkin-shader';
          this.renderWebGLFrame(0, 0, 0);
        }
      });
      this.activeViewTransition = vt;
    } catch {
      applyOnce();
      options.onProgress?.(1, originNorm, options.toTheme);
      return;
    }

    try {
      await vt.ready;
    } catch {
      // ViewTransition may abort (e.g. tab hidden or rapid resize); ensure theme is applied
      applyOnce();
      options.onProgress?.(1, originNorm, options.toTheme);
      return;
    }

    await this.animateCapillaryLoop(params.duration, (rawProgress, eased) => {
      const [curW, curH] = this.getViewportSize();
      const currentAspect = curW / curH;
      const currentMaxRadius =
        currentAspect === aspect
          ? maxRadius
          : computeTargetMaxRadius(originNorm[0], originNorm[1], currentAspect, params);
      const baseRadius = eased * currentMaxRadius;

      const clip = generateCapillaryClipPolygon(
        originNorm[0],
        originNorm[1],
        currentAspect,
        baseRadius,
        params.branching,
        params.fiberScale,
        waveConfig,
        192
      );
      root.style.setProperty('--napkin-clip', clip);

      if (hasWebGL) {
        this.renderWebGLFrame(rawProgress, eased, baseRadius);
      }

      options.onProgress?.(eased, originNorm, options.toTheme);
    });

    // Ensure 100% full reveal at completion before releasing View Transition
    root.style.setProperty('--napkin-clip', 'none');
    if (hasWebGL) {
      this.clearWebGL();
    }

    try {
      vt.skipTransition?.();
    } catch {
      // Ignore if already finished
    }
    root.classList.remove(TRANSITION_CLASS);

    try {
      await vt.finished;
    } catch {
      // Ignore abort errors on completion
    }
    this.activeViewTransition = null;
  }

  // -------------------------------------------------------------------------
  // Fallback Engine: Pure Full-Screen Three.js WebGL Capillary Wipe
  // -------------------------------------------------------------------------
  private async runWebGLFallback(
    options: NapkinTransitionOptions,
    params: NapkinTransitionParams,
    originNorm: [number, number],
    waveConfig: CapillaryWaveConfig
  ): Promise<void> {
    if (!this.canvas) {
      options.onApplyTheme();
      options.onProgress?.(1, originNorm, options.toTheme);
      return;
    }

    const [vw, vh] = this.getViewportSize();
    const aspect = vw / vh;
    const maxRadius = computeTargetMaxRadius(originNorm[0], originNorm[1], aspect, params);

    this.canvas.style.visibility = 'visible';
    this.canvas.style.opacity = '1';
    this.canvas.style.viewTransitionName = '';

    this.configureUniformsForWave(originNorm, options.toTheme, params, waveConfig, 1.0);

    let themeSwapped = false;

    await this.animateCapillaryLoop(params.duration, (rawProgress, eased) => {
      const baseRadius = eased * maxRadius;
      this.renderWebGLFrame(rawProgress, eased, baseRadius);

      if (!themeSwapped && rawProgress >= 0.78) {
        themeSwapped = true;
        options.onApplyTheme();
      }

      options.onProgress?.(eased, originNorm, options.toTheme);
    });

    if (!themeSwapped) {
      options.onApplyTheme();
    }
    this.clearWebGL();
  }

  // -------------------------------------------------------------------------
  // Shared rAF Timeline with Optional QA Freeze-Point Support
  // -------------------------------------------------------------------------
  private animateCapillaryLoop(
    durationMs: number,
    onFrame: (rawProgress: number, eased: number) => void
  ): Promise<void> {
    return new Promise((resolve) => {
      let startTime = performance.now();
      let pauseOffsetMs = 0;

      const finish = () => {
        this.rafId = null;
        this.resumeHeldRender = null;
        this.rerenderHeldFrame = null;
        this.currentProgress = 1;
        this.currentEased = 1;
        onFrame(1, 1);
        resolve();
      };

      const renderHold = () => {
        if (this.heldProgress === null || this.disposed) return;
        const hp = clamp(this.heldProgress, 0, 1);
        const eased = capillaryEase(hp);
        this.currentProgress = hp;
        this.currentEased = eased;
        onFrame(hp, eased);
        pauseOffsetMs = hp * durationMs;
      };

      const step = (now: number) => {
        if (this.disposed) {
          resolve();
          return;
        }

        if (this.heldProgress !== null) {
          renderHold();
          this.rerenderHeldFrame = renderHold;
          this.resumeHeldRender = () => {
            this.rerenderHeldFrame = null;
            startTime = performance.now() - pauseOffsetMs;
            this.rafId = requestAnimationFrame(step);
          };
          this.rafId = null;
          return;
        }

        const elapsed = now - startTime;
        const rawProgress = clamp(elapsed / durationMs, 0, 1);
        const eased = capillaryEase(rawProgress);

        this.currentProgress = rawProgress;
        this.currentEased = eased;
        onFrame(rawProgress, eased);

        if (rawProgress >= 1) {
          finish();
          return;
        }

        this.rafId = requestAnimationFrame(step);
      };

      // Paint frame 0 immediately so there is no blank 1-frame delay
      if (this.heldProgress !== null) {
        step(startTime);
      } else {
        onFrame(0, 0);
        this.rafId = requestAnimationFrame(step);
      }
    });
  }

  // -------------------------------------------------------------------------
  // Three.js WebGL Overlay Management & Startup Pre-Warm
  // -------------------------------------------------------------------------
  private schedulePrewarm(): void {
    const runPrewarm = () => {
      this.prewarmTimerId = null;
      if (this.disposed || this.webglWarmedUp) return;
      this.ensureStyles();
      if (this.ensureWebGL()) {
        // Trigger GLSL shader program compile + link upfront so first click is instant
        this.renderWebGLFrame(0, 0, 0);
        this.clearWebGL();
        this.webglWarmedUp = true;
      }
    };

    if (typeof document === 'undefined') return;
    if (document.body) {
      this.prewarmTimerId = window.setTimeout(runPrewarm, 0);
    } else {
      window.addEventListener('DOMContentLoaded', runPrewarm, { once: true });
    }
  }

  private ensureWebGL(): boolean {
    if (this.renderer && this.scene && this.camera && this.uniforms) {
      return true;
    }
    if (this.webglFailed || typeof document === 'undefined' || !document.body) {
      return false;
    }

    try {
      let canvas = document.getElementById(CANVAS_ELEMENT_ID) as HTMLCanvasElement | null;
      if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.id = CANVAS_ELEMENT_ID;
        canvas.setAttribute('aria-hidden', 'true');
        canvas.style.position = 'fixed';
        canvas.style.inset = '0';
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        canvas.style.pointerEvents = 'none';
        canvas.style.zIndex = '9999';
        canvas.style.visibility = 'hidden';
        canvas.style.opacity = '0';
        document.body.appendChild(canvas);
      }
      this.canvas = canvas;

      const renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance',
        premultipliedAlpha: true,
        preserveDrawingBuffer: true,
      });
      renderer.setClearColor(0x000000, 0);
      renderer.autoClear = true;

      const scene = new THREE.Scene();
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const geometry = new THREE.PlaneGeometry(2, 2);

      const uniforms: UniformMap = {
        uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
        uOrigin: { value: new THREE.Vector2(0.5, 0.5) },
        uBaseRadius: { value: 0 },
        uProgress: { value: 0 },
        uEased: { value: 0 },
        uToDark: { value: 1 },
        uFiberScale: { value: this.params.fiberScale },
        uBranching: { value: this.params.branching },
        uWetEdgeWidth: { value: this.params.wetEdgeWidth },
        uGrainStrength: { value: this.params.grainStrength },
        uSeed: { value: 42 },
        uPaperAngle: { value: 0 },
        uPhaseA: { value: new THREE.Vector4() },
        uPhaseB: { value: new THREE.Vector4() },
        uPhaseC: { value: new THREE.Vector4() },
        uRenderMode: { value: 0 },
      };

      const material = new THREE.ShaderMaterial({
        vertexShader: NAPKIN_VERTEX_SHADER,
        fragmentShader: NAPKIN_FRAGMENT_SHADER,
        uniforms,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.NormalBlending,
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      scene.add(mesh);

      this.renderer = renderer;
      this.scene = scene;
      this.camera = camera;
      this.geometry = geometry;
      this.material = material;
      this.uniforms = uniforms;

      this.syncCanvasSize();
      return true;
    } catch {
      this.webglFailed = true;
      return false;
    }
  }

  private configureUniformsForWave(
    originNorm: [number, number],
    toTheme: ThemeMode,
    params: NapkinTransitionParams,
    waveConfig: CapillaryWaveConfig,
    renderMode: number
  ): void {
    if (!this.uniforms) return;

    const u = this.uniforms;
    u.uOrigin.value.set(originNorm[0], originNorm[1]);
    u.uToDark.value = toTheme === 'dark' ? 1.0 : 0.0;
    u.uFiberScale.value = params.fiberScale;
    u.uBranching.value = params.branching;
    u.uWetEdgeWidth.value = params.wetEdgeWidth;
    u.uGrainStrength.value = params.grainStrength;
    u.uSeed.value = waveConfig.seed;
    u.uPaperAngle.value = waveConfig.paperAngle;
    u.uPhaseA.value.set(...waveConfig.phaseA);
    u.uPhaseB.value.set(...waveConfig.phaseB);
    u.uPhaseC.value.set(...waveConfig.phaseC);
    u.uRenderMode.value = renderMode;
  }

  private renderWebGLFrame(rawProgress: number, eased: number, baseRadius: number): void {
    if (!this.renderer || !this.scene || !this.camera || !this.uniforms) return;

    this.uniforms.uProgress.value = rawProgress;
    this.uniforms.uEased.value = eased;
    this.uniforms.uBaseRadius.value = baseRadius;

    this.renderer.render(this.scene, this.camera);
  }

  private clearWebGL(): void {
    if (!this.renderer) return;
    this.renderer.clear(true, false, false);
  }

  private getViewportSize(): [number, number] {
    const w = Math.max(1, document.documentElement.clientWidth || window.innerWidth);
    const h = Math.max(1, document.documentElement.clientHeight || window.innerHeight);
    return [w, h];
  }

  private syncCanvasSize(): void {
    if (!this.renderer || !this.uniforms) return;
    const [width, height] = this.getViewportSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.uniforms.uResolution.value.set(width, height);
  }

  private handleResize(): void {
    this.syncCanvasSize();
  }

  // -------------------------------------------------------------------------
  // View Transition Styles & Teardown Helpers
  // -------------------------------------------------------------------------
  private ensureStyles(): void {
    if (typeof document === 'undefined') return;
    if (this.styleEl && document.head.contains(this.styleEl)) return;

    let el = document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement('style');
      el.id = STYLE_ELEMENT_ID;
      el.textContent = VIEW_TRANSITION_CSS;
      document.head.appendChild(el);
    }
    this.styleEl = el;
  }

  private cancelRunningAnimations(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resumeHeldRender = null;
    this.rerenderHeldFrame = null;
    if (this.activeViewTransition) {
      try {
        this.activeViewTransition.skipTransition?.();
      } catch {
        // Ignore
      }
      this.activeViewTransition = null;
    }
  }

  private cleanupAfterTransition(): void {
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      root.classList.remove(TRANSITION_CLASS);
      root.style.removeProperty('--napkin-clip');
    }
    if (this.canvas) {
      this.canvas.style.viewTransitionName = '';
      this.canvas.style.opacity = '0';
      this.canvas.style.visibility = 'hidden';
    }
  }

  // -------------------------------------------------------------------------
  // QA / Inspection Debug Hook (window.__napkinDebug)
  // -------------------------------------------------------------------------
  private installDebugHandle(): void {
    window.__napkinDebug = {
      getState: () => ({
        isTransitioning: this.transitioning,
        progress: this.currentProgress,
        eased: this.currentEased,
        toTheme: this.currentToTheme,
        originNorm: [...this.currentOriginNorm] as [number, number],
        params: this.getParams(),
        webglAvailable: !this.webglFailed,
        mode: this.currentMode,
        heldProgress: this.heldProgress,
      }),
      holdAt: (progress: number | null) => {
        this.heldProgress = progress === null ? null : clamp(progress, 0, 1);
        if (this.heldProgress !== null) {
          if (this.rerenderHeldFrame) {
            this.rerenderHeldFrame();
          }
        } else if (this.resumeHeldRender) {
          const resume = this.resumeHeldRender;
          this.resumeHeldRender = null;
          resume();
        }
      },
      release: () => {
        this.heldProgress = null;
        if (this.resumeHeldRender) {
          const resume = this.resumeHeldRender;
          this.resumeHeldRender = null;
          resume();
        }
      },
    };
  }
}

/**
 * Zero-boilerplate factory for dropping the wet-napkin capillary theme transition
 * into any web app in a few lines of code.
 *
 * @example
 * ```ts
 * import { createNapkinThemeChanger } from './lib';
 *
 * const theme = createNapkinThemeChanger({ initialTheme: 'light' });
 * button.addEventListener('click', () => theme.toggle(button));
 * ```
 */
export function createNapkinThemeChanger(
  config: NapkinThemeChangerConfig = {}
): NapkinThemeChanger {
  const attribute = config.attribute ?? 'data-theme';
  const target =
    config.target ?? (typeof document !== 'undefined' ? document.documentElement : null);

  const readExistingTheme = (): ThemeMode => {
    const raw = target?.getAttribute(attribute);
    return raw === 'dark' ? 'dark' : 'light';
  };

  let currentTheme: ThemeMode = config.initialTheme ?? readExistingTheme();
  if (target) {
    target.setAttribute(attribute, currentTheme);
  }

  const engine = new NapkinThemeTransition(config.params);

  const setTheme = async (
    theme: ThemeMode,
    triggerElOrCoords?: NapkinTriggerOrigin,
    extra?: NapkinTriggerExtra
  ): Promise<ThemeMode> => {
    if (theme === currentTheme || engine.isTransitioning()) {
      return currentTheme;
    }

    const { x, y } = resolveOriginCoordinates(triggerElOrCoords);

    await engine.trigger({
      originX: x,
      originY: y,
      toTheme: theme,
      onApplyTheme: () => {
        currentTheme = theme;
        target?.setAttribute(attribute, theme);
        config.onThemeChange?.(theme);
      },
      onProgress: extra?.onProgress ?? config.onProgress,
      params: extra?.params,
    });

    return currentTheme;
  };

  const toggle = (
    triggerElOrCoords?: NapkinTriggerOrigin,
    extra?: NapkinTriggerExtra
  ): Promise<ThemeMode> => {
    const nextTheme: ThemeMode = currentTheme === 'light' ? 'dark' : 'light';
    return setTheme(nextTheme, triggerElOrCoords, extra);
  };

  return {
    getTheme: () => currentTheme,
    toggle,
    setTheme,
    setParams: (params) => engine.setParams(params),
    getParams: () => engine.getParams(),
    isTransitioning: () => engine.isTransitioning(),
    dispose: () => engine.dispose(),
  };
}
