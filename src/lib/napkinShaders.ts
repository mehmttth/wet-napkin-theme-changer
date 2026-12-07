import type { NapkinTransitionParams } from './types';

/** Deterministic harmonic & weave orientation seed shared between JS clip-path and GLSL shader. */
export interface CapillaryWaveConfig {
  seed: number;
  paperAngle: number;
  phaseA: [number, number, number, number];
  phaseB: [number, number, number, number];
  phaseC: [number, number, number, number];
}

function seededUnit(seed: number, offset: number): number {
  const x = Math.sin(seed * 127.1 + offset * 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Generates a unique organic capillary wave configuration for a single transition.
 * Pass an explicit `seed` for deterministic replays.
 */
export function createCapillaryWaveConfig(seed?: number): CapillaryWaveConfig {
  const s = seed ?? Math.random() * 997.0 + 13.0;
  const tau = Math.PI * 2;
  return {
    seed: s,
    paperAngle: (seededUnit(s, 0.7) - 0.5) * 0.42, // subtle natural cellulose weave orientation
    phaseA: [
      seededUnit(s, 1.1) * tau,
      seededUnit(s, 2.3) * tau,
      seededUnit(s, 3.7) * tau,
      seededUnit(s, 4.9) * tau,
    ],
    phaseB: [
      seededUnit(s, 5.5) * tau,
      seededUnit(s, 6.8) * tau,
      seededUnit(s, 7.4) * tau,
      seededUnit(s, 8.9) * tau,
    ],
    phaseC: [
      seededUnit(s, 9.2) * tau,
      seededUnit(s, 10.6) * tau,
      seededUnit(s, 11.8) * tau,
      seededUnit(s, 12.4) * tau,
    ],
  };
}

/**
 * Washburn-inspired capillary easing:
 * Fast initial droplet absorption burst, stately readable mid-sweep across
 * the viewport (centering the frontier around `t = 0.45–0.55`), and smooth
 * asymptotic finish past the far corners.
 */
export function capillaryEase(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  const easeOut = 1 - Math.pow(1 - c, 1.45);
  const smooth = c * c * (3 - 2 * c);
  return 0.30 * easeOut + 0.70 * smooth;
}

/**
 * Computes the furthest viewport corner distance in aspect-corrected space
 * (matching GLSL where X is scaled by `aspect = W / H` and Y spans `[0..1]`).
 */
export function computeMaxCornerDist(
  originNormX: number,
  originNormY: number,
  aspect: number
): number {
  const maxDx = Math.max(originNormX, 1 - originNormX) * aspect;
  const maxDy = Math.max(originNormY, 1 - originNormY);
  return Math.hypot(maxDx, maxDy);
}

/**
 * Computes the target maximum base radius so even the deepest concave valley
 * clears the furthest viewport corner completely around `t = 0.92–1.0` without
 * overshooting the viewport before halfway.
 */
export function computeTargetMaxRadius(
  originNormX: number,
  originNormY: number,
  aspect: number,
  params: NapkinTransitionParams
): number {
  const cornerDist = computeMaxCornerDist(originNormX, originNormY, aspect);
  // Inward valley dip is bounded in evaluateCapillaryRadius so tight compensation
  // guarantees 100% corner coverage while keeping mid-transition centered.
  const valleyCompensation = 1.06 + 0.14 * params.branching;
  return cornerDist * valleyCompensation + params.wetEdgeWidth * 0.9 + 0.03;
}

/**
 * Shared angular capillary radius function (mirror-matched bit-for-bit in GLSL).
 * Combines cross-grain cellulose weave anisotropy, asymmetric paper-porosity lobes,
 * and sharp protruding dendritic capillary fingers that evolve as the front advances.
 */
export function evaluateCapillaryRadius(
  theta: number,
  baseRadius: number,
  branching: number,
  fiberScale: number,
  config: CapillaryWaveConfig
): number {
  const { paperAngle, phaseA, phaseB, phaseC } = config;
  const grow = Math.min(1, baseRadius * 3.4);
  const drift = baseRadius * (0.95 + 0.35 * fiberScale);

  // 1. Paper weave directional anisotropy (warp & weft cellulose alignment)
  const relAngle = theta - paperAngle;
  const weave = Math.cos(4.0 * relAngle) * 0.068 + Math.cos(2.0 * relAngle) * 0.045;

  // 2. Macro asymmetric porosity lobes (non-commensurate harmonics)
  const macro =
    Math.sin(3.0 * theta + phaseA[0] + drift * 0.35) * 0.095 +
    Math.sin(5.0 * theta + phaseA[1] - drift * 0.45) * 0.072 +
    Math.sin(7.0 * theta + phaseA[2] + drift * 0.6) * 0.052 +
    Math.sin(11.0 * theta + phaseA[3] - drift * 0.75) * 0.036;

  // 3. Sharp protruding dendritic capillary tendrils (ridged positive spikes)
  const s1 = 0.5 + 0.5 * Math.sin(9.0 * theta + phaseB[0] + drift * 0.9);
  const s2 = 0.5 + 0.5 * Math.sin(14.0 * theta + phaseB[1] - drift * 1.15);
  const s3 = 0.5 + 0.5 * Math.sin(19.0 * theta + phaseB[2] + drift * 1.35);
  const s4 = 0.5 + 0.5 * Math.sin(25.0 * theta + phaseB[3] - drift * 1.55);

  const tendrils =
    Math.pow(s1, 2.3) * 0.115 +
    Math.pow(s2, 2.5) * 0.085 +
    Math.pow(s3, 2.7) * 0.062 +
    Math.pow(s4, 2.9) * 0.044;

  // 4. Fine fibrous serrations along the capillary perimeter
  const fine =
    Math.sin(33.0 * theta + phaseC[0] + drift * 1.7) * 0.018 +
    Math.sin(47.0 * theta + phaseC[1] - drift * 2.1) * 0.013 +
    Math.sin(61.0 * theta + phaseC[2] + drift * 2.4) * 0.009 +
    Math.sin(79.0 * theta + phaseC[3] - drift * 2.7) * 0.006;

  // Scale relative modulation with baseRadius + slight additive dendritic reach;
  // softly bound inward valley depth so far corners always clear cleanly at t = 1.
  const rawRelative = (weave + macro + (tendrils - 0.078) + fine) * branching * grow;
  const relativeMod = Math.max(-0.14 * Math.min(1.3, branching), rawRelative);
  const additiveTendrils = (tendrils * 0.16 + Math.max(0, macro) * 0.06) * branching * grow;

  const r = baseRadius * (1.0 + relativeMod) + additiveTendrils;
  return Math.max(0.0, r);
}

/**
 * Generates an aspect-corrected CSS `polygon(...)` string in viewport percentage
 * coordinates for `::view-transition-new(root)` clip-path, locked identically
 * to the GLSL fragment shader's capillary contour.
 */
export function generateCapillaryClipPolygon(
  originNormX: number,
  originNormY: number,
  aspect: number,
  baseRadius: number,
  branching: number,
  fiberScale: number,
  config: CapillaryWaveConfig,
  segments = 192
): string {
  if (baseRadius <= 0.0001) {
    const px = (originNormX * 100).toFixed(3);
    const py = (originNormY * 100).toFixed(3);
    return `polygon(${px}% ${py}%, ${px}% ${py}%, ${px}% ${py}%)`;
  }

  const invAspect = 1 / Math.max(0.001, aspect);
  const step = (Math.PI * 2) / segments;
  const points: string[] = new Array(segments);

  for (let i = 0; i < segments; i++) {
    const theta = -Math.PI + i * step;
    const r = evaluateCapillaryRadius(theta, baseRadius, branching, fiberScale, config);
    const xPct = (originNormX + Math.cos(theta) * r * invAspect) * 100;
    const yPct = (originNormY + Math.sin(theta) * r) * 100;
    points[i] = `${xPct.toFixed(2)}% ${yPct.toFixed(2)}%`;
  }

  return `polygon(${points.join(',')})`;
}

/** Minimal fullscreen clip-space vertex shader for the Three.js wet-napkin overlay quad. */
export const NAPKIN_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * Procedural capillary wicking GLSL fragment shader.
 * Renders domain-warped fBM dendritic veins, woven cellulose warp/weft paper fibers,
 * a seam-bridging saturated wet frontier, and a translucent damp absorption rim
 * (ink soaking for Light->Dark and warm sunlit evaporation for Dark->Light).
 */
export const NAPKIN_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform vec2 uResolution;
uniform vec2 uOrigin;         // top-left normalized [0..1]
uniform float uBaseRadius;    // current base capillary radius in aspect-corrected space
uniform float uProgress;      // raw normalized time [0..1]
uniform float uEased;         // capillary eased progress [0..1]
uniform float uToDark;        // 1.0 = Light -> Dark (soaking), 0.0 = Dark -> Light (drying)
uniform float uFiberScale;    // 0.5 - 2.5
uniform float uBranching;     // 0.2 - 1.5
uniform float uWetEdgeWidth;  // 0.02 - 0.16
uniform float uGrainStrength; // 0.0 - 1.0
uniform float uSeed;
uniform float uPaperAngle;
uniform vec4 uPhaseA;
uniform vec4 uPhaseB;
uniform vec4 uPhaseC;
uniform float uRenderMode;    // 0.0 = ViewTransition top-layer wet overlay, 1.0 = Fallback full wipe

// ---------------------------------------------------------------------------
// Procedural noise & paper cellulose fiber functions
// ---------------------------------------------------------------------------
float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345) + uSeed * 0.0137);
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);

  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));

  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

const mat2 FBM_ROT = mat2(0.80, -0.60, 0.60, 0.80);

float fbm4(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * valueNoise(p);
    p = FBM_ROT * p * 2.04 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}

float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * valueNoise(p);
    p = FBM_ROT * p * 2.07 + vec2(9.3, 21.4);
    a *= 0.5;
  }
  return v;
}

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

// Woven cellulose paper micro-fibers (warp, weft, and diagonal pulp threads)
float paperFiberField(vec2 p) {
  vec2 rp = rot2(uPaperAngle) * p;
  float warp = fbm3(vec2(rp.x * 26.0, rp.y * 4.8));
  float weft = fbm3(vec2(rp.x * 4.8, rp.y * 26.0));
  vec2 diag = rot2(0.7854) * rp;
  float crossThreads = valueNoise(vec2(diag.x * 34.0, diag.y * 7.5));
  float pulp = valueNoise(rp * 64.0);
  return clamp(warp * 0.36 + weft * 0.36 + crossThreads * 0.18 + pulp * 0.10, 0.0, 1.0);
}

// ---------------------------------------------------------------------------
// EXACT mirror of evaluateCapillaryRadius() in napkinShaders.ts
// ---------------------------------------------------------------------------
float capillaryRadius(float theta, float baseRadius) {
  float grow = min(1.0, baseRadius * 3.4);
  float drift = baseRadius * (0.95 + 0.35 * uFiberScale);

  float relAngle = theta - uPaperAngle;
  float weave =
    cos(4.0 * relAngle) * 0.068 +
    cos(2.0 * relAngle) * 0.045;

  float macro =
    sin(3.0 * theta + uPhaseA.x + drift * 0.35) * 0.095 +
    sin(5.0 * theta + uPhaseA.y - drift * 0.45) * 0.072 +
    sin(7.0 * theta + uPhaseA.z + drift * 0.60) * 0.052 +
    sin(11.0 * theta + uPhaseA.w - drift * 0.75) * 0.036;

  float s1 = 0.5 + 0.5 * sin(9.0 * theta + uPhaseB.x + drift * 0.90);
  float s2 = 0.5 + 0.5 * sin(14.0 * theta + uPhaseB.y - drift * 1.15);
  float s3 = 0.5 + 0.5 * sin(19.0 * theta + uPhaseB.z + drift * 1.35);
  float s4 = 0.5 + 0.5 * sin(25.0 * theta + uPhaseB.w - drift * 1.55);

  float tendrils =
    pow(max(0.0001, s1), 2.3) * 0.115 +
    pow(max(0.0001, s2), 2.5) * 0.085 +
    pow(max(0.0001, s3), 2.7) * 0.062 +
    pow(max(0.0001, s4), 2.9) * 0.044;

  float fine =
    sin(33.0 * theta + uPhaseC.x + drift * 1.70) * 0.018 +
    sin(47.0 * theta + uPhaseC.y - drift * 2.10) * 0.013 +
    sin(61.0 * theta + uPhaseC.z + drift * 2.40) * 0.009 +
    sin(79.0 * theta + uPhaseC.w - drift * 2.70) * 0.006;

  float rawRelative = (weave + macro + (tendrils - 0.078) + fine) * uBranching * grow;
  float relativeMod = max(-0.14 * min(1.3, uBranching), rawRelative);
  float additiveTendrils = (tendrils * 0.16 + max(0.0, macro) * 0.06) * uBranching * grow;

  return max(0.0, baseRadius * (1.0 + relativeMod) + additiveTendrils);
}

// Fiber-aligned "feathering": ink bleeds along individual cellulose fibers,
// producing sparse hair-like spikes instead of smooth smoke plumes.
float fiberFeather(vec2 p) {
  vec2 rp = rot2(uPaperAngle) * p;
  float a = valueNoise(vec2(rp.x * 230.0, rp.y * 26.0));
  float b = valueNoise(vec2(rp.x * 26.0, rp.y * 230.0));
  vec2 dp = rot2(0.9) * rp;
  float c = valueNoise(vec2(dp.x * 190.0, dp.y * 30.0));
  float f = max(max(a, b), c * 0.9);
  // soft pulp clumps modulate where fibers actually wick
  float clump = valueNoise(rp * 38.0);
  return pow(f, 5.0) * (0.35 + 0.65 * clump);
}

void main() {
  float aspect = uResolution.x / max(1.0, uResolution.y);

  // Convert GLSL bottom-left UV to top-left viewport coordinates matching DOM
  vec2 topUv = vec2(vUv.x, 1.0 - vUv.y);
  vec2 delta = vec2((topUv.x - uOrigin.x) * aspect, topUv.y - uOrigin.y);
  float dist = length(delta);
  float theta = dist > 0.00001 ? atan(delta.y, delta.x) : 0.0;
  vec2 outward = dist > 0.00001 ? delta / dist : vec2(0.0, -1.0);

  // Aspect-corrected paper world coordinates
  vec2 paperCoord = vec2(topUv.x * aspect, topUv.y) * uFiberScale;

  // Shared geometric contour radius matching ::view-transition-new(root) clip-path
  float rPoly = capillaryRadius(theta, uBaseRadius);

  // Domain-warped capillary fBM: uneven paper porosity / absorbency map
  vec2 warpQ = vec2(
    fbm4(paperCoord * 3.1 + vec2(uSeed * 0.03, 1.4)),
    fbm4(paperCoord * 3.1 + vec2(5.2, 1.3 + uSeed * 0.02))
  );
  float porosity = fbm4(paperCoord * 4.8 + warpQ * (1.8 + 0.9 * uBranching));

  // Woven cellulose fibers + per-fiber feathering + pulp micro-grain
  float fibers = paperFiberField(paperCoord);
  float feather = fiberFeather(paperCoord);
  float microGrain = hash21(floor(gl_FragCoord.xy * 0.75));
  float edgeWidth = max(0.018, uWetEdgeWidth);
  float growFactor = smoothstep(0.0, 0.10, uBaseRadius);

  // -------------------------------------------------------------------------
  // Two physical fronts, like real liquid in tissue paper:
  //  * the PIGMENT front (where the new theme becomes visible), which hugs the
  //    DOM clip seam and bleeds outward along fibers (feathering)
  //  * the WATER front, which always runs ahead of the pigment (paper
  //    chromatography) leaving a translucent damp, darkened zone
  // -------------------------------------------------------------------------
  float pigmentExtrude =
    edgeWidth * growFactor * (0.6 + 0.5 * uBranching) *
    (0.10 + 0.34 * porosity + 0.42 * feather * (0.4 + 0.6 * porosity));
  float sdSeam = dist - rPoly;                      // < 0 : inside DOM reveal
  float sdPig = dist - (rPoly + pigmentExtrude);    // < 0 : pigment present

  float waterReach = edgeWidth * growFactor * (0.75 + 0.85 * porosity + 0.35 * fibers) *
                     (0.8 + 0.3 * uBranching);
  float sdWater = dist - (rPoly + pigmentExtrude + waterReach); // < 0 : paper is wet

  // Smooth global envelope at very start and very end of animation
  float startFade = smoothstep(0.0, 0.035, uProgress);
  float endFade = 1.0 - smoothstep(0.92, 1.0, uProgress);
  float globalEnvelope = startFade * endFade;
  float isDark = step(0.5, uToDark);

  // -------------------------------------------------------------------------
  // Palettes — Light ("Dry Cotton"): #F7F4ED | Dark ("Wet Ink"): #0D1013
  // -------------------------------------------------------------------------
  // Soaking (Light -> Dark): blue-black ink, grey damp tissue
  vec3 soakCore    = vec3(0.051, 0.063, 0.075); // #0D1013 saturated ink
  vec3 soakDilute  = vec3(0.150, 0.185, 0.225); // thinned ink in the feathered fringe
  vec3 soakDamp    = vec3(0.600, 0.590, 0.565); // wet tissue (darkens dry paper)
  vec3 soakTide    = vec3(0.420, 0.410, 0.395); // water-line where the film thins
  vec3 soakPuddle  = vec3(0.115, 0.140, 0.165); // uneven, still-glossy fresh ink
  // Drying (Dark -> Light): evaporating film with a coffee-ring tide mark
  vec3 dryCore     = vec3(0.969, 0.957, 0.929); // #F7F4ED dry cotton
  vec3 dryDilute   = vec3(0.835, 0.800, 0.735); // half-dry fibers in the fringe
  vec3 dryDamp     = vec3(0.230, 0.220, 0.205); // thinning film lightens the ink
  vec3 dryTide     = vec3(0.640, 0.520, 0.380); // warm residue ring (coffee-ring effect)
  vec3 dryPuddle   = vec3(0.930, 0.910, 0.865); // last damp patches on fresh paper

  vec3 coreColor   = mix(dryCore,   soakCore,   uToDark);
  vec3 diluteColor = mix(dryDilute, soakDilute, uToDark);
  vec3 dampColor   = mix(dryDamp,   soakDamp,   uToDark);
  vec3 tideColor   = mix(dryTide,   soakTide,   uToDark);
  vec3 puddleColor = mix(dryPuddle, soakPuddle, uToDark);

  // 1. Pigment body: opaque over the DOM seam, thinning out along the fibers.
  //    Concentration falls off softly so the fringe reads as diluted ink.
  float fringeW = mix(0.004, 0.007, uToDark) + mix(0.008, 0.015, uToDark) * (1.0 - feather) + 0.006 * fibers;
  float concentration = 1.0 - smoothstep(-0.0015, fringeW, sdPig);
  float innerRelease = smoothstep(-0.012 - edgeWidth * 0.12 - 0.012 * porosity, -0.0015, sdSeam);
  float pigment = concentration * innerRelease;
  // diluted colour in the outer fringe, saturated near the seam
  float dilution = smoothstep(-fringeW * 0.8, fringeW * 0.7, sdPig);
  vec3 pigmentColor = mix(coreColor, diluteColor, dilution * 0.85);

  // 2. Damp zone ahead of the pigment: wet tissue turns darker & slightly
  //    translucent, showing the fiber network through it.
  float wet = (1.0 - smoothstep(-0.004, 0.006 + 0.006 * fibers, sdWater)) *
              smoothstep(-0.01, 0.002, sdPig);
  float wetMottle = 0.55 + 0.30 * porosity + 0.35 * (fibers - 0.5) + 0.12 * (microGrain - 0.5) * uGrainStrength;
  float dampAlpha = wet * clamp(wetMottle, 0.0, 1.0) * mix(0.30, 0.26, uToDark);

  // 3. Tide line right at the water front (thin, slightly darker water-line)
  float tideT = sdWater / (0.0025 + 0.0035 * fibers);
  float tideLine = exp(-tideT * tideT) * (0.5 + 0.5 * porosity) * growFactor;

  // 4. Fresh, still-wet surface just behind the seam: uneven pooling that
  //    settles quickly (on dry direction: coffee-ring residue + damp patches)
  float behind = smoothstep(0.004, -0.006, sdSeam);
  float trailW = edgeWidth * (1.6 + 0.8 * porosity);
  float trail = behind * (1.0 - smoothstep(0.0, trailW, -sdSeam));
  float pool = smoothstep(0.42, 0.78, porosity + 0.35 * (fibers - 0.5));
  float puddleAlpha = trail * pool * mix(0.28, 0.16, uToDark);
  // coffee-ring: residue concentrates just inside the drying boundary
  float ringT = (sdPig + 0.0035 + 0.003 * fibers) / (0.0022 + 0.0026 * porosity);
  float residueRing = exp(-ringT * ringT) * (1.0 - isDark) * (0.55 + 0.45 * fibers);

  // 5. Liquid meniscus glint: a thin specular highlight on the side of the
  //    wet front facing the (top-left) light, broken up by fibers.
  vec2 lightDir = normalize(vec2(-0.55, -0.83));
  float facing = clamp(dot(outward, lightDir) * 0.75 + 0.25, 0.0, 1.0);
  float menT = (sdWater + 0.002) / (0.0018 + 0.002 * fibers);
  float glintWater = exp(-menT * menT);
  float pigT = (sdPig + 0.0015) / 0.0026;
  float glintPig = exp(-pigT * pigT) * 0.6;
  float glint = (glintWater + glintPig) * facing * smoothstep(0.35, 0.8, fibers + 0.3 * porosity) * growFactor;
  vec3 glintColor = mix(vec3(1.0, 0.985, 0.95), vec3(0.93, 0.95, 0.98), uToDark);

  // Compose (premultiplied-style layering, back to front)
  vec3 col = dampColor;
  float alpha = dampAlpha;

  // tide line strengthens the damp layer at the water front (soaking only:
  // when drying there is no liquid running ahead of the boundary)
  float tideA = tideLine * 0.20 * uToDark;
  col = mix(col, tideColor, clamp(tideA / max(alpha + tideA, 0.0001), 0.0, 1.0));
  alpha = alpha + tideA * (1.0 - alpha);

  // fresh pooling behind the seam
  col = mix(col, puddleColor, clamp(puddleAlpha / max(alpha + puddleAlpha, 0.0001), 0.0, 1.0));
  alpha = alpha + puddleAlpha * (1.0 - alpha);

  // pigment body over everything ahead of it
  float pigA = pigment * 0.985;
  col = mix(col, pigmentColor, pigA);
  alpha = alpha + pigA * (1.0 - alpha);

  // coffee-ring residue (drying only)
  float ringA = residueRing * 0.42;
  col = mix(col, tideColor, ringA);
  alpha = alpha + ringA * (1.0 - alpha);

  // fiber micro-contrast inside the wet bands (wet fibers turn translucent)
  float fiberMod = (fibers - 0.5) * (0.20 + 0.35 * uGrainStrength) +
                   (microGrain - 0.5) * 0.08 * uGrainStrength;
  col += vec3(fiberMod * mix(0.07, 0.05, uToDark)) * clamp(alpha * 1.4, 0.0, 1.0);

  // specular glint on top
  float glintA = clamp(glint * mix(0.10, 0.34, uToDark), 0.0, 0.45);
  col = mix(col, glintColor, glintA);
  alpha = alpha + glintA * (1.0 - alpha);

  float overlayAlpha = alpha;

  // In fallback mode (no View Transitions API), fill the entire soaked interior
  // with the new theme paper color + subtle fiber texture so the sweep works everywhere.
  float fallbackInterior = 1.0 - smoothstep(-0.004, 0.010, sdPig);
  float finalAlpha = mix(overlayAlpha, max(overlayAlpha, fallbackInterior), uRenderMode);
  vec3 interiorColor = coreColor + vec3(fiberMod * 0.04);
  vec3 fallbackColor = mix(interiorColor, col, clamp(overlayAlpha * (1.0 - fallbackInterior * (1.0 - pigment)), 0.0, 1.0));
  vec3 finalColor = mix(col, fallbackColor, uRenderMode);

  // In fallback mode keep opacity solid until late fade-out after theme swap
  float env = mix(globalEnvelope, startFade * (1.0 - smoothstep(0.84, 1.0, uProgress)), uRenderMode);
  finalAlpha = clamp(finalAlpha * env, 0.0, 1.0);

  // Initial droplet contact: a small saturated spot that spreads into the paper
  float bloomT = dist / (0.03 + 0.06 * uEased);
  float dropletBloom =
    exp(-(bloomT * bloomT)) *
    (1.0 - smoothstep(0.05, 0.2, uProgress)) *
    startFade * 0.8;
  finalColor = mix(finalColor, coreColor, dropletBloom * (1.0 - finalAlpha));
  finalAlpha = clamp(max(finalAlpha, dropletBloom), 0.0, 1.0);

  if (finalAlpha < 0.002) {
    discard;
  }

  gl_FragColor = vec4(clamp(finalColor, 0.0, 1.0), finalAlpha);
}
`;
