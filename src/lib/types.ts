/** Supported visual theme modes for the wet-napkin transition. */
export type ThemeMode = 'light' | 'dark';

/** Tunable physical parameters controlling capillary wicking appearance and speed. */
export interface NapkinTransitionParams {
  /** Total transition duration in milliseconds (250–4000, default 800). */
  duration: number;
  /** Spatial frequency of cellulose paper fibers and fBM tendrils (0.5–2.5, default 1.25). */
  fiberScale: number;
  /** Intensity of dendritic capillary branching lobes and tendrils (0.2–1.5, default 0.6). */
  branching: number;
  /** Width of the damp translucent leading moisture rim (0.02–0.16, default 0.085). */
  wetEdgeWidth: number;
  /** Surface cellulose pulp micro-grain contrast along the wet frontier (0.0–1.0, default 0.5). */
  grainStrength: number;
}

/** Default physical tuning calibrated for a crisp 0.8s capillary soak/dry sweep. */
export const DEFAULT_NAPKIN_PARAMS: Readonly<NapkinTransitionParams> = {
  duration: 800,
  fiberScale: 1.25,
  branching: 0.6,
  wetEdgeWidth: 0.085,
  grainStrength: 0.5,
};

/** Viewport pixel coordinates for a capillary soak/dry origin point. */
export interface NapkinOriginCoordinates {
  x: number;
  y: number;
}

/** Accepted origin inputs for convenience trigger helpers. */
export type NapkinTriggerOrigin =
  | HTMLElement
  | NapkinOriginCoordinates
  | MouseEvent
  | PointerEvent;

/** Per-transition options passed to `NapkinThemeTransition.trigger()`. */
export interface NapkinTransitionOptions {
  /** Viewport X coordinate in CSS pixels where moisture first contacts the paper. */
  originX: number;
  /** Viewport Y coordinate in CSS pixels where moisture first contacts the paper. */
  originY: number;
  /** Target theme being revealed (`'dark'` = ink soaking, `'light'` = sunlit drying). */
  toTheme: ThemeMode;
  /** Callback that applies the new theme to the DOM (e.g. updates `data-theme`). */
  onApplyTheme: () => void;
  /** Optional per-frame hook receiving capillary-eased progress `[0..1]`, normalized origin `[0..1, 0..1]`, and target theme. */
  onProgress?: (progress: number, originNorm: [number, number], toTheme: ThemeMode) => void;
  /** Optional parameter overrides for this transition only. */
  params?: Partial<NapkinTransitionParams>;
}

/** Optional extra hooks/overrides for `triggerFromElement()`, `toggle()`, and `setTheme()`. */
export interface NapkinTriggerExtra {
  onProgress?: NapkinTransitionOptions['onProgress'];
  params?: Partial<NapkinTransitionParams>;
}

/** Configuration for the zero-boilerplate `createNapkinThemeChanger()` factory. */
export interface NapkinThemeChangerConfig {
  /** Initial theme mode. Defaults to the target element's existing attribute value or `'light'`. */
  initialTheme?: ThemeMode;
  /** DOM attribute name toggled between `'light'` and `'dark'` (default `'data-theme'`). */
  attribute?: string;
  /** Target DOM element that receives the theme attribute (default `document.documentElement`). */
  target?: HTMLElement;
  /** Initial capillary shader & timing parameters. */
  params?: Partial<NapkinTransitionParams>;
  /** Invoked whenever the active theme changes (inside the View Transition DOM update). */
  onThemeChange?: (theme: ThemeMode) => void;
  /** Optional default per-frame progress callback for all transitions. */
  onProgress?: NapkinTransitionOptions['onProgress'];
}

/** High-level controller returned by `createNapkinThemeChanger()`. */
export interface NapkinThemeChanger {
  /** Returns the currently active theme mode. */
  getTheme: () => ThemeMode;
  /** Flips between `'light'` and `'dark'`, originating from the provided element, pointer event, or coordinates. */
  toggle: (triggerElOrCoords?: NapkinTriggerOrigin, extra?: NapkinTriggerExtra) => Promise<ThemeMode>;
  /** Transitions to a specific theme mode if not already active. */
  setTheme: (
    theme: ThemeMode,
    triggerElOrCoords?: NapkinTriggerOrigin,
    extra?: NapkinTriggerExtra
  ) => Promise<ThemeMode>;
  /** Updates persistent capillary transition parameters. */
  setParams: (params: Partial<NapkinTransitionParams>) => void;
  /** Returns a snapshot of the current capillary transition parameters. */
  getParams: () => NapkinTransitionParams;
  /** Returns `true` while a capillary transition is currently animating. */
  isTransitioning: () => boolean;
  /** Releases WebGL resources, DOM nodes, stylesheets, and listeners. */
  dispose: () => void;
}

/** Live runtime telemetry exposed via `window.__napkinDebug.getState()`. */
export interface NapkinDebugState {
  isTransitioning: boolean;
  progress: number;
  eased: number;
  toTheme: ThemeMode | null;
  originNorm: [number, number];
  params: NapkinTransitionParams;
  webglAvailable: boolean;
  mode: 'view-transition' | 'webgl-fallback' | 'idle';
  heldProgress: number | null;
}

/** Deterministic inspection handle attached to `window.__napkinDebug`. */
export interface NapkinDebugHandle {
  getState: () => NapkinDebugState;
  holdAt: (progress: number | null) => void;
  release: () => void;
}
