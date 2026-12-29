"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type * as Three from "three";
import {
  STAGE,
  STAGE_COLORS,
  deriveStageTargets,
  type StageInput,
  type StageWalkMode,
} from "./stageModel";

/* ---------- GLSL ---------- */

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform vec3 uMoonDir;
  uniform vec3 uMoonColor;
  varying vec3 vDir;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  void main() {
    vec3 dir = normalize(vDir);
    float up = clamp(dir.y, 0.0, 1.0);
    vec3 col = mix(uHorizon, uTop, sqrt(up));
    col = mix(col, uGround, smoothstep(0.0, -0.12, dir.y));

    // Warm sodium haze hugging the horizon in every azimuth, a little stronger
    // down the tracks (-z) so the default view keeps its vanishing glow.
    float band = exp(-abs(dir.y) * 11.0);
    float towardTracks = 0.55 + 0.45 * (0.5 - 0.5 * dir.z);
    col += vec3(0.30, 0.17, 0.075) * band * towardTracks * 0.6;

    // A secondary low city glow around the rest of the horizon.
    float cityGlow = exp(-abs(dir.y - 0.03) * 22.0) * (1.0 - 0.55 * towardTracks);
    col += vec3(0.12, 0.15, 0.22) * cityGlow * 0.5;

    float m = max(dot(dir, normalize(uMoonDir)), 0.0);
    float d = 1.0 - m;
    col += uMoonColor * (exp(-320.0 * d) * 1.7 + exp(-34.0 * d) * 0.28);

    vec3 cell = floor(dir * 300.0);
    float star = step(0.9962, hash(cell));
    col += vec3(0.74, 0.84, 1.0) * star * 0.78 * smoothstep(0.04, 0.22, dir.y) * smoothstep(0.5, 0.2, length(fract(dir * 300.0) - 0.5)) * 0.55;

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const DUST_VERTEX = /* glsl */ `
  attribute float aScale;
  attribute float aPhase;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uSize;
  varying float vAlpha;

  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.07 + aPhase) * 1.2;
    p.y += cos(uTime * 0.05 + aPhase * 1.3) * 0.45;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = uSize * aScale * uPixelRatio * (42.0 / max(1.0, -mv.z));
    gl_PointSize = clamp(size, 1.0, 9.0);
    vAlpha = 0.26 + 0.2 * sin(uTime * 0.22 + aPhase);
  }
`;

const DUST_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;

  void main() {
    vec2 c = gl_PointCoord - vec2(0.5);
    float d = length(c);
    float a = smoothstep(0.5, 0.05, d);
    gl_FragColor = vec4(uColor, a * vAlpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const LENS_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const LENS_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uIntensity;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    float disc = smoothstep(1.0, 0.94, r);
    float core = exp(-r * r * 3.2);
    float rim = smoothstep(0.78, 0.99, r) * smoothstep(1.0, 0.96, r);
    float rings = 0.5 + 0.5 * sin(r * 30.0 - uTime * 0.5);
    vec3 col = uColor * (0.5 + 1.6 * core);
    col += vec3(1.0) * pow(core, 4.0) * 0.55;
    col += uColor * rings * 0.16 * smoothstep(0.18, 0.92, r);
    col += uColor * rim * 0.9;
    float a = disc * (0.4 + 0.6 * core) * min(1.0, uIntensity + 0.2);
    gl_FragColor = vec4(col * uIntensity, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const BEAM_VERTEX = /* glsl */ `
  varying float vAlong;
  void main() {
    vAlong = clamp(position.z, 0.0, 1.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BEAM_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlong;

  void main() {
    float a = pow(1.0 - vAlong, 1.7) * uOpacity;
    gl_FragColor = vec4(uColor, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const BAR_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BAR_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    float fadeX = smoothstep(0.0, 0.07, vUv.x) * (1.0 - smoothstep(0.93, 1.0, vUv.x));
    float fadeY = smoothstep(0.0, 0.32, vUv.y) * (1.0 - smoothstep(0.68, 1.0, vUv.y));
    vec3 col = mix(uColor, vec3(1.0), 0.16 * fadeY);
    gl_FragColor = vec4(col, fadeX * fadeY * uOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const BURST_VERTEX = /* glsl */ `
  attribute vec3 aDir;
  attribute float aPhase;
  uniform float uAge;
  uniform float uPixelRatio;
  varying float vFade;

  void main() {
    float travel = (1.0 - pow(1.0 - uAge, 2.2)) * (1.1 + aPhase * 1.4);
    vec3 p = position + aDir * travel;
    p.y += 0.35 * uAge * (0.4 + aPhase);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = (1.0 - uAge * 0.6) * uPixelRatio * 30.0 / max(1.0, -mv.z);
    gl_PointSize = clamp(size, 1.0, 9.0);
    vFade = pow(1.0 - uAge, 1.6);
  }
`;

const BURST_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying float vFade;

  void main() {
    vec2 c = gl_PointCoord - vec2(0.5);
    float d = length(c);
    float a = smoothstep(0.5, 0.06, d) * vFade;
    gl_FragColor = vec4(uColor * 1.4, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// One draw call for every static warm halo (lamps, lit openings, bridge lights).
const HALO_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aPhase;
  uniform float uScale;
  uniform float uTime;
  varying vec3 vColor;
  varying float vFlicker;

  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float flicker = 0.86 + 0.14 * sin(uTime * 1.25 + aPhase);
    gl_PointSize = clamp(aSize * flicker * uScale / max(1.0, -mv.z), 1.0, 512.0);
    vColor = aColor;
    vFlicker = flicker;
  }
`;

const HALO_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  varying vec3 vColor;
  varying float vFlicker;

  void main() {
    float a = texture2D(uMap, gl_PointCoord).a;
    gl_FragColor = vec4(vColor, a * vFlicker);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/* ---------- layout constants (must match tools/blender/build_station.py) ---------- */

const TAU = Math.PI * 2;
const STATIC_T = 2.0;
const BURST_LIFE = 1.1;
const LENS_Y = [5.86, 5.2, 4.54] as const;
const TRACK_A_Z = -4.8;
const TRACK_B_Z = 4.8;
const SIGNAL_X = 7.0;
const SIGNAL_Z = 2.65;
const SIGNAL_LENS_Z = 2.882;
const WALK_DASHES = 28;
const DUST_COUNT = 150;
const BURST_COUNT = 26;
const X_AXIS = { x: 1, y: 0, z: 0 };

const ORBIT = {
  yaw: 0.52,
  elev: 0.56,
  radiusDesktop: 24.5,
  radiusPortrait: 29,
  targetDesktop: [0.4, 2.8, 0.2] as const,
  targetPortrait: [0.4, 3.2, 0.2] as const,
  fovDesktop: 32,
  fovPortrait: 40,
  elevMin: 0.12,
  elevMax: 1.25,
  radiusDesktopMin: 21.5,
  radiusDesktopMax: 31,
  radiusPortraitMin: 25,
  radiusPortraitMax: 35,
  near: 0.1,
  far: 140,
  dragYaw: 0.0065,
  dragElev: 0.0045,
  inertiaDamping: 4.2,
  resetMs: 500,
  keyYaw: 0.26,
  keyElev: 0.1,
  zoomStep: 2.2,
};

const MODEL_URL = "/models/change-station.glb";
// Dynamic plane sizes baked into the GLB (see tools/blender/build_station.py):
//   train destination boards 1.8 x 0.3375 m (512 x 96 canvas), both loco sides + coach 1
//   station boards 3.2 x 0.66 m (512 x 106), platform boards 1.8 x 0.5 m (360 x 100)
//   clock dials radius 0.86 m at y = 10.1 (256 x 256 canvas), tower faces +-z

/** Platform lamp bulbs baked into the GLB: [x, bulbY, z, glowSize]. */
const PLATFORM_LAMPS: ReadonlyArray<readonly [number, number, number, number]> = [
  [-6.5, 3.44, 0.36, 4.8],
  [-1.0, 3.44, 0.36, 5.1],
  [4.0, 3.44, 0.36, 5.4],
  [8.4, 3.44, 0.36, 4.6],
];

/** Static warm halo points: [x, y, z, sizeMetres, colourHex, intensity]. */
const HALO_POINTS: ReadonlyArray<readonly [number, number, number, number, string, number]> = [
  // platform lamp bulbs (positions baked into the GLB)
  ...PLATFORM_LAMPS.map(
    (lamp) => [lamp[0], lamp[1], lamp[2], lamp[3], "#ffb45e", 0.62] as const
  ),
  // canopy under-lights
  [-10.0, 4.3, 0.0, 2.6, "#ffbf78", 0.42],
  [-8.0, 4.3, 0.0, 2.6, "#ffbf78", 0.42],
  [-6.0, 4.3, 0.0, 2.6, "#ffbf78", 0.42],
  [-4.0, 4.3, 0.0, 2.6, "#ffbf78", 0.42],
  [-2.5, 4.3, 0.0, 2.6, "#ffbf78", 0.42],
  // tea kiosk
  [-8.0, 2.5, 1.85, 2.7, "#ffb968", 0.5],
  [-7.3, 2.8, 2.1, 1.5, "#ffd28c", 0.5],
  // station platform-side portal, tower boards and south entrance
  [-0.7, 3.2, 14.3, 3.0, "#ffc070", 0.45],
  [0.7, 3.2, 14.3, 3.0, "#ffc070", 0.45],
  [0.0, 2.75, 14.8, 2.4, "#ffbd70", 0.38],
  [0.0, 8.55, 14.85, 2.8, "#ffbe72", 0.3],
  [0.0, 8.55, 18.3, 2.8, "#ffbe72", 0.3],
  [0.0, 3.28, 18.05, 2.4, "#ffbd70", 0.42],
  [-0.35, 3.95, 19.0, 2.4, "#ffc47a", 0.42],
  [0.35, 3.95, 19.0, 2.4, "#ffc47a", 0.42],
  // forecourt lamps
  [-3.6, 3.55, 22.4, 3.4, "#ffbf74", 0.5],
  [3.6, 3.55, 22.4, 3.4, "#ffbf74", 0.5],
  [-10.6, 3.55, 25.2, 2.8, "#ffbf74", 0.42],
  [10.6, 3.55, 25.2, 2.8, "#ffbf74", 0.42],
  // footbridge lanterns + link corridor
  [14.5, 6.82, -7.6, 3.0, "#ffc47c", 0.36],
  [14.5, 6.82, -4.4, 3.0, "#ffc47c", 0.36],
  [14.5, 6.82, -1.2, 3.0, "#ffc47c", 0.36],
  [14.5, 6.82, 2.0, 3.0, "#ffc47c", 0.36],
  [14.5, 6.82, 5.2, 3.0, "#ffc47c", 0.36],
  [14.5, 6.82, 8.0, 3.0, "#ffc47c", 0.36],
  [11.2, 6.92, 10.1, 2.6, "#ffc47c", 0.34],
  [14.0, 6.92, 10.1, 2.6, "#ffc47c", 0.34],
  [9.75, 6.92, 12.4, 2.6, "#ffc47c", 0.34],
  [9.75, 6.92, 15.2, 2.6, "#ffc47c", 0.34],
  // far platform lamps
  [-14.5, 3.24, -10.0, 2.8, "#ffc47c", 0.4],
  [-10.5, 3.24, -10.0, 2.8, "#ffc47c", 0.4],
  [1.0, 3.24, -10.0, 2.8, "#ffc47c", 0.4],
  [5.2, 3.24, -10.0, 2.8, "#ffc47c", 0.4],
  [8.2, 3.24, -10.0, 2.8, "#ffc47c", 0.4],
  // goods shed dock, water tower, signal cabin
  [-17.6, 2.72, 10.85, 2.6, "#ffbe72", 0.42],
  [-21.0, 3.4, 11.35, 2.4, "#ffbe72", 0.36],
  [-11.8, 9.82, 13.85, 1.9, "#ffbe72", 0.42],
  [21.15, 1.95, 12.25, 2.3, "#ffbe72", 0.38],
];

/** Additive warm pools on the floor/deck: [x, y, z, size, colourHex, intensity]. */
const LIGHT_POOLS: ReadonlyArray<readonly [number, number, number, number, string, number]> = (() => {
  const list: Array<readonly [number, number, number, number, string, number]> = [];
  for (const [x, , z] of PLATFORM_LAMPS) list.push([x, 1.036, z, 5.0, "#ffab5c", 0.52]);
  for (const x of [-10.0, -8.0, -6.0, -4.0, -2.5]) list.push([x, 1.038, 0.0, 4.0, "#ffab5c", 0.34]);
  list.push([-8.0, 1.04, 2.1, 3.4, "#ffab5c", 0.34]);
  list.push([0.0, 0.07, 14.0, 4.6, "#ffab5c", 0.36]);
  list.push([0.0, 0.09, 19.1, 4.0, "#ffab5c", 0.3]);
  for (const [lx, lz] of [[-3.6, 22.4], [3.6, 22.4], [-10.6, 25.2], [10.6, 25.2]] as const) {
    list.push([lx, 0.09, lz, 4.2, "#ffab5c", 0.32]);
  }
  for (const lz of [-7.6, -4.4, -1.2, 2.0, 5.2, 8.0]) list.push([14.5, 5.24, lz, 2.8, "#ffb568", 0.3]);
  for (const lx of [-14.5, -10.5, 1.0, 5.2, 8.2]) list.push([lx, 0.93, -10.0, 3.6, "#ffab5c", 0.3]);
  for (const [lx, lz] of [[-0.3, 22.4], [0.3, 22.4], [-3.9, 22.4], [3.3, 22.4]] as const) {
    list.push([lx, 0.1, lz, 2.2, "#ffb060", 0.18]);
  }
  list.push([-17.6, 0.05, 10.9, 3.8, "#ffab5c", 0.28]);
  list.push([12.6, 5.23, 10.1, 2.6, "#ffb568", 0.24]);
  list.push([9.75, 5.23, 14.0, 2.6, "#ffb568", 0.24]);
  return list;
})();

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- diegetic canvas painting ---------- */

const FALLBACK_FONT = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

function fontString(weight: number, size: number, monoCss: string): string {
  return `${weight} ${Math.round(size)}px ${monoCss}, ${FALLBACK_FONT}`;
}

function paintTrainSign(canvas: HTMLCanvasElement, trainNo: string, monoCss: string): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#08111f";
  ctx.fillRect(0, 0, w, h);
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "rgba(255,196,122,0.16)");
  grad.addColorStop(0.5, "rgba(255,196,122,0.02)");
  grad.addColorStop(1, "rgba(0,0,0,0.28)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(217,160,90,0.65)";
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  const label = trainNo.trim() || "\u2014";
  let size = 62;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const maxW = w - 70;
  while (size > 18) {
    ctx.font = fontString(700, size, monoCss);
    if (ctx.measureText(label).width <= maxW) break;
    size -= 2;
  }
  ctx.fillStyle = "#ffe4b6";
  ctx.fillText(label, w / 2, h / 2 + 2);
}

function paintStationSign(
  canvas: HTMLCanvasElement,
  code: string,
  name: string | null | undefined,
  monoCss: string
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#07101e";
  ctx.fillRect(0, 0, w, h);
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "rgba(255,190,116,0.12)");
  grad.addColorStop(1, "rgba(0,0,0,0.3)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "rgba(217,160,90,0.7)";
  ctx.fillRect(0, 0, w, 4);
  ctx.fillRect(0, h - 4, w, 4);

  const cleanCode = code.trim().toUpperCase();
  const cleanName = (name ?? "").trim().toUpperCase();
  const codeText = cleanCode || (cleanName ? "" : "FOG MODE");
  const sep = codeText && cleanName ? " \u00b7 " : "";

  let size = 52;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const maxW = w - 56;
  while (size > 16) {
    ctx.font = fontString(700, size, monoCss);
    ctx.font = fontString(500, size * 0.88, monoCss);
    const cw = ctx.measureText(codeText).width;
    const sw = ctx.measureText(sep).width;
    const nw = ctx.measureText(cleanName).width;
    if (cw + sw + nw <= maxW) break;
    size -= 2;
  }
  ctx.font = fontString(700, size, monoCss);
  const cw = ctx.measureText(codeText).width;
  ctx.font = fontString(500, size * 0.88, monoCss);
  const sw = ctx.measureText(sep).width;
  const nw = ctx.measureText(cleanName).width;
  const startX = Math.max(28, (w - (cw + sw + nw)) / 2);
  const baseY = h / 2 + 3;
  ctx.fillStyle = "#ffd08a";
  ctx.font = fontString(700, size, monoCss);
  ctx.fillText(codeText, startX, baseY);
  if (sep) {
    ctx.fillStyle = "#c98d46";
    ctx.font = fontString(500, size * 0.88, monoCss);
    ctx.fillText(sep, startX + cw, baseY);
  }
  if (cleanName) {
    ctx.fillStyle = "#eaf0f8";
    ctx.font = fontString(500, size * 0.88, monoCss);
    ctx.fillText(cleanName, startX + cw + sw, baseY);
  }
}

function paintPlatformSign(
  canvas: HTMLCanvasElement,
  platform: string | null,
  tentative: boolean,
  monoCss: string
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#08111f";
  ctx.fillRect(0, 0, w, h);
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "rgba(255,196,122,0.14)");
  grad.addColorStop(1, "rgba(0,0,0,0.26)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(217,160,90,0.65)";
  ctx.lineWidth = 3;
  ctx.strokeRect(5, 5, w - 10, h - 10);

  const has = platform != null && String(platform).trim().length > 0;
  const text = has ? `PF ${String(platform).trim()}` : "PF \u2014";
  let size = tentative && has ? 46 : 58;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  while (size > 18) {
    ctx.font = fontString(700, size, monoCss);
    if (ctx.measureText(text).width <= w - 66) break;
    size -= 2;
  }
  ctx.fillStyle = "#ffe0ad";
  ctx.fillText(text, w / 2, tentative && has ? h * 0.42 : h / 2 + 2);
  if (tentative && has) {
    ctx.font = fontString(600, 17, monoCss);
    ctx.fillStyle = "#e7b36b";
    ctx.fillText("TENTATIVE", w / 2, h * 0.79);
  }
}

function paintClockFace(
  canvas: HTMLCanvasElement,
  hours: number,
  minutes: number,
  monoCss: string
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const s = canvas.width;
  const c = s / 2;
  const r = c - 6;
  ctx.clearRect(0, 0, s, s);
  const bg = ctx.createRadialGradient(c, c, r * 0.08, c, c, r);
  bg.addColorStop(0, "#1a2b44");
  bg.addColorStop(0.72, "#0e1a2c");
  bg.addColorStop(1, "#060d18");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, s, s);

  // warm brass rim
  ctx.strokeStyle = "#c79a5c";
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(c, c, r - 5, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255,214,150,0.35)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(c, c, r - 15, 0, TAU);
  ctx.stroke();

  // ticks
  for (let i = 0; i < 60; i += 1) {
    const major = i % 5 === 0;
    const a = (i / 60) * TAU;
    const r0 = major ? r * 0.76 : r * 0.84;
    const r1 = r * 0.9;
    ctx.strokeStyle = major ? "#f4e6cb" : "rgba(170,190,212,0.72)";
    ctx.lineWidth = major ? 6 : 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.sin(a) * r0, c - Math.cos(a) * r0);
    ctx.lineTo(c + Math.sin(a) * r1, c - Math.cos(a) * r1);
    ctx.stroke();
  }
  // numerals at cardinal points
  ctx.fillStyle = "#f0dfc0";
  ctx.font = fontString(600, 30, monoCss);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const numR = r * 0.62;
  ctx.fillText("12", c, c - numR);
  ctx.fillText("3", c + numR, c + 1);
  ctx.fillText("6", c, c + numR + 1);
  ctx.fillText("9", c - numR, c + 1);

  const hourAngle = (((hours % 12) + minutes / 60) / 12) * TAU;
  const minAngle = (minutes / 60) * TAU;

  const hand = (angle: number, length: number, width: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(c - Math.sin(angle) * length * 0.14, c + Math.cos(angle) * length * 0.14);
    ctx.lineTo(c + Math.sin(angle) * length, c - Math.cos(angle) * length);
    ctx.stroke();
  };
  hand(hourAngle, r * 0.44, 11, "#ffe9c4");
  hand(minAngle, r * 0.68, 7, "#ffd08a");
  // tail counterweights
  hand(hourAngle + Math.PI, r * 0.12, 8, "rgba(255,233,196,0.8)");
  hand(minAngle + Math.PI, r * 0.16, 5, "rgba(255,208,138,0.8)");

  ctx.fillStyle = "#d9a45a";
  ctx.beginPath();
  ctx.arc(c, c, 10, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "#0b1420";
  ctx.beginPath();
  ctx.arc(c, c, 4, 0, TAU);
  ctx.fill();
}

/* ---------- component ---------- */

/**
 * "Change Station" 3D night-railway diorama for the trip page. The world
 * (island platform, canopy, station building with clock tower, footbridge,
 * four tracks, catenary, parked rake, trees and skyline, plus both trains) is
 * authored in Blender (tools/blender/build_station.py) and loaded as a GLB;
 * three.js adds sky, fog, dust, signal lenses, slack bar, walk path and the
 * diegetic CanvasTexture signs/clock. Full 360 cursor/touch orbit with inertia.
 */
export function ConnectionStage3D(props: StageInput) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<{ zoomIn: () => void; zoomOut: () => void; reset: () => void } | null>(null);
  const inputRef = useRef<StageInput>(props);
  inputRef.current = props;
  const repaintRef = useRef<(() => void) | null>(null);

  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [interacted, setInteracted] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [coarse, setCoarse] = useState(false);
  const [zoomBounds, setZoomBounds] = useState({ canIn: true, canOut: true });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(pointer: coarse)");
    const sync = () => setCoarse(mq.matches);
    sync();
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", sync);
      return () => mq.removeEventListener("change", sync);
    }
  }, []);

  // Reduced motion renders a single frame; repaint it whenever the data changes.
  useEffect(() => {
    repaintRef.current?.();
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrapper = wrapRef.current;
    if (!canvas || !wrapper) return;

    let disposed = false;
    let cleanup = () => {};

    const fail = () => {
      if (disposed) return;
      setReady(false);
      setFailed(true);
    };

    const startInit = () => {
      if (disposed) return;
      void (async () => {
        let THREE: typeof import("three");
        let GLTFLoaderCtor: typeof import("three/examples/jsm/loaders/GLTFLoader.js").GLTFLoader;
        try {
          THREE = await import("three");
          const loaderModule = await import("three/examples/jsm/loaders/GLTFLoader.js");
          GLTFLoaderCtor = loaderModule.GLTFLoader;
        } catch {
          fail();
          return;
        }
        if (disposed) return;

        let renderer: Three.WebGLRenderer;
        try {
          renderer = new THREE.WebGLRenderer({
            canvas,
            antialias: false,
            stencil: false,
            alpha: false,
            powerPreference: "high-performance",
          });
        } catch {
          fail();
          return;
        }

        // ------------------------------------------------------------ state
        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
        const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
        const canParallax = !reducedMotion && finePointer && !coarsePointer;

        const textures: Three.Texture[] = [];
        const shared: Record<string, Three.BufferGeometry> = {};
        const listened: Array<{
          target: EventTarget;
          type: string;
          fn: EventListener;
          opts?: AddEventListenerOptions | boolean;
        }> = [];

        const listen = (
          target: EventTarget,
          type: string,
          fn: EventListener,
          opts?: AddEventListenerOptions | boolean
        ) => {
          target.addEventListener(type, fn, opts);
          listened.push({ target, type, fn, opts });
        };

        let cleanupScene: () => void = () => {};

        try {
          renderer.toneMapping = THREE.ACESFilmicToneMapping;
          renderer.toneMappingExposure = 1.22;
          renderer.outputColorSpace = THREE.SRGBColorSpace;
          renderer.setClearColor(0x070d18, 1);

          const scene = new THREE.Scene();
          scene.background = new THREE.Color(0x070d18);
          scene.fog = new THREE.FogExp2(0x0b1728, 0.0115);

          const camera = new THREE.PerspectiveCamera(ORBIT.fovDesktop, 1, ORBIT.near, ORBIT.far);

          /* ---------- shared geometries ---------- */

          const beamGeometry = new THREE.ConeGeometry(1, 1, 20, 1, true);
          beamGeometry.translate(0, -0.5, 0);
          beamGeometry.rotateX(-Math.PI / 2);

          shared.box = new THREE.BoxGeometry(1, 1, 1);
          shared.plane = new THREE.PlaneGeometry(1, 1);
          shared.bulb = new THREE.SphereGeometry(1, 12, 9);
          shared.disc = new THREE.CircleGeometry(1, 28);
          shared.beam = beamGeometry;

          /* ---------- runtime textures (each created once) ---------- */

          const makeGlowTexture = (): Three.Texture => {
            const size = 128;
            const holder = document.createElement("canvas");
            holder.width = size;
            holder.height = size;
            const ctx = holder.getContext("2d");
            if (!ctx) {
              const fallback = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
              fallback.needsUpdate = true;
              return fallback;
            }
            const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
            gradient.addColorStop(0, "rgba(255,255,255,1)");
            gradient.addColorStop(0.22, "rgba(255,255,255,0.62)");
            gradient.addColorStop(0.5, "rgba(255,255,255,0.2)");
            gradient.addColorStop(1, "rgba(255,255,255,0)");
            ctx.fillStyle = gradient;
            ctx.fillRect(0, 0, size, size);
            const texture = new THREE.CanvasTexture(holder);
            texture.colorSpace = THREE.SRGBColorSpace;
            texture.needsUpdate = true;
            return texture;
          };
          const glowTexture = makeGlowTexture();
          textures.push(glowTexture);

          const makeFogTexture = (): Three.Texture => {
            const size = 256;
            const holder = document.createElement("canvas");
            holder.width = size;
            holder.height = size;
            const ctx = holder.getContext("2d");
            if (ctx) {
              const img = ctx.createImageData(size, size);
              const rnd = mulberry32(99173);
              const grid = 16;
              const lattice: number[] = [];
              for (let i = 0; i < (grid + 1) * (grid + 1); i += 1) lattice.push(rnd());
              const edge = (v: number) => {
                const f = Math.floor(v);
                const t = v - f;
                const s = t * t * (3 - 2 * t);
                return s;
              };
              const sample = (x: number, y: number) => {
                const gx = (x % grid) / grid * grid;
                const gy = (y % grid) / grid * grid;
                const x0 = Math.floor(gx) % grid;
                const y0 = Math.floor(gy) % grid;
                const x1 = (x0 + 1) % grid;
                const y1 = (y0 + 1) % grid;
                const fx = edge(gx - Math.floor(gx));
                const fy = edge(gy - Math.floor(gy));
                const a = lattice[y0 * (grid + 1) + x0];
                const b = lattice[y0 * (grid + 1) + x1];
                const c = lattice[y1 * (grid + 1) + x0];
                const d = lattice[y1 * (grid + 1) + x1];
                return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
              };
              for (let py = 0; py < size; py += 1) {
                for (let px = 0; px < size; px += 1) {
                  const nx = (px / size) * grid;
                  const ny = (py / size) * grid;
                  const n =
                    sample(nx, ny) * 0.55 +
                    sample(nx * 2, ny * 2) * 0.28 +
                    sample(nx * 4, ny * 4) * 0.17;
                  const u = px / (size - 1);
                  const v = py / (size - 1);
                  const edgeFade =
                    smoothstep(0, 0.2, u) *
                    smoothstep(0, 0.2, 1 - u) *
                    smoothstep(0, 0.3, v) *
                    smoothstep(0, 0.3, 1 - v);
                  const alpha = smoothstep(0.32, 0.82, n) * edgeFade;
                  const idx = (py * size + px) * 4;
                  img.data[idx] = 255;
                  img.data[idx + 1] = 255;
                  img.data[idx + 2] = 255;
                  img.data[idx + 3] = Math.round(alpha * 255);
                }
              }
              ctx.putImageData(img, 0, 0);
            }
            const texture = new THREE.CanvasTexture(holder);
            texture.wrapS = THREE.RepeatWrapping;
            texture.wrapT = THREE.ClampToEdgeWrapping;
            texture.colorSpace = THREE.SRGBColorSpace;
            texture.needsUpdate = true;
            return texture;
          };
          const fogTexture = makeFogTexture();
          textures.push(fogTexture);

          const makeGroundTexture = (): Three.Texture => {
            const size = 512;
            const holder = document.createElement("canvas");
            holder.width = size;
            holder.height = size;
            const ctx = holder.getContext("2d");
            if (ctx) {
              ctx.fillStyle = "#1a2434";
              ctx.fillRect(0, 0, size, size);
              const rnd = mulberry32(4242);
              const blob = (
                x: number,
                y: number,
                r: number,
                color: string,
                alpha: number
              ) => {
                for (const ox of [-size, 0, size]) {
                  for (const oy of [-size, 0, size]) {
                    const cx = x + ox;
                    const cy = y + oy;
                    if (cx + r < 0 || cx - r > size || cy + r < 0 || cy - r > size) continue;
                    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
                    g.addColorStop(0, color);
                    g.addColorStop(1, "rgba(0,0,0,0)");
                    ctx.globalAlpha = alpha;
                    ctx.fillStyle = g;
                    ctx.beginPath();
                    ctx.arc(cx, cy, r, 0, TAU);
                    ctx.fill();
                  }
                }
                ctx.globalAlpha = 1;
              };
              for (let i = 0; i < 70; i += 1) {
                const warm = rnd() < 0.25;
                blob(
                  rnd() * size,
                  rnd() * size,
                  18 + rnd() * 70,
                  warm ? "rgba(84,68,48,0.55)" : rnd() < 0.5 ? "rgba(10,15,24,0.6)" : "rgba(44,58,78,0.45)",
                  0.16 + rnd() * 0.2
                );
              }
              // speckled ballast / grit
              for (let i = 0; i < 3600; i += 1) {
                const x = rnd() * size;
                const y = rnd() * size;
                const light = rnd();
                ctx.fillStyle =
                  light > 0.72
                    ? "rgba(120,138,160,0.32)"
                    : light > 0.4
                      ? "rgba(34,46,64,0.55)"
                      : "rgba(8,12,20,0.55)";
                const s = 1 + Math.floor(rnd() * 2);
                ctx.fillRect(x, y, s, s);
              }
              // wet patches with a faint highlight
              for (let i = 0; i < 9; i += 1) {
                const x = rnd() * size;
                const y = rnd() * size;
                const rx = 26 + rnd() * 48;
                const ry = 12 + rnd() * 26;
                blob(x, y, Math.max(rx, ry), "rgba(8,13,22,0.74)", 0.45);
                ctx.globalAlpha = 0.16;
                ctx.fillStyle = "#7fa0c8";
                ctx.beginPath();
                ctx.ellipse(x, y - ry * 0.25, rx * 0.55, ry * 0.2, 0, 0, TAU);
                ctx.fill();
                ctx.globalAlpha = 1;
              }
            }
            const texture = new THREE.CanvasTexture(holder);
            texture.wrapS = THREE.RepeatWrapping;
            texture.wrapT = THREE.RepeatWrapping;
            texture.repeat.set(18, 18);
            texture.colorSpace = THREE.SRGBColorSpace;
            texture.needsUpdate = true;
            return texture;
          };
          const groundTexture = makeGroundTexture();
          groundTexture.flipY = false;
          groundTexture.needsUpdate = true;
          textures.push(groundTexture);

          /* ---------- sign + clock canvases ---------- */

          const monoCss =
            getComputedStyle(wrapper).getPropertyValue("--font-mono").trim() || FALLBACK_FONT;
          const makeCanvas = (w: number, h: number) => {
            const c = document.createElement("canvas");
            c.width = w;
            c.height = h;
            return c;
          };
          const texFromCanvas = (c: HTMLCanvasElement) => {
            const t = new THREE.CanvasTexture(c);
            // GLB UVs follow glTF (top-left origin), so keep the canvas unflipped in V.
            t.flipY = false;
            t.colorSpace = THREE.SRGBColorSpace;
            t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
            t.needsUpdate = true;
            return t;
          };
          const stationCanvas = makeCanvas(512, 106);
          const platformCanvas = makeCanvas(360, 100);
          const trainACanvas = makeCanvas(512, 96);
          const trainBCanvas = makeCanvas(512, 96);
          const clockCanvas = makeCanvas(256, 256);

          const stationTex = texFromCanvas(stationCanvas);
          const platformTex = texFromCanvas(platformCanvas);
          const trainATex = texFromCanvas(trainACanvas);
          const trainBTex = texFromCanvas(trainBCanvas);
          const clockTex = texFromCanvas(clockCanvas);
          textures.push(stationTex, platformTex, trainATex, trainBTex, clockTex);

          const signMaterial = (map: Three.Texture) =>
            new THREE.MeshBasicMaterial({ map, toneMapped: false, fog: false });
          const stationMat = signMaterial(stationTex);
          const platformMat = signMaterial(platformTex);
          const trainAMat = signMaterial(trainATex);
          const trainBMat = signMaterial(trainBTex);
          const clockMat = signMaterial(clockTex);

          // IST clock + signage painters. Per frame this only compares a reference
          // (signs) and a minute bucket (clock); Intl/canvas work happens on change.
          const clockFormatter = new Intl.DateTimeFormat("en-IN", {
            timeZone: "Asia/Kolkata",
            hourCycle: "h23",
            hour: "2-digit",
            minute: "2-digit",
          });
          const readIst = (): { hour: number; minute: number; key: number } => {
            const parts = clockFormatter.formatToParts(new Date());
            let hour = 0;
            let minute = 0;
            for (const p of parts) {
              if (p.type === "hour") hour = Number(p.value) % 24;
              else if (p.type === "minute") minute = Number(p.value);
            }
            return { hour, minute, key: hour * 60 + minute };
          };
          let clockKey = -1;
          let lastMinuteBucket = -1;
          let signKey = "";
          let lastSignInput: StageInput | null = null;
          const refreshSigns = () => {
            const input = inputRef.current;
            if (input === lastSignInput) return;
            lastSignInput = input;
            const key = [
              input.stationCode,
              input.stationName ?? "",
              input.changePlatform ?? "",
              input.changePlatformTentative ? "1" : "0",
              input.loading ? "L" : "",
              input.leg1TrainNo,
              input.leg2TrainNo,
            ].join("|");
            if (key === signKey) return;
            signKey = key;
            paintStationSign(stationCanvas, input.loading ? "" : input.stationCode, input.stationName, monoCss);
            stationTex.needsUpdate = true;
            paintPlatformSign(
              platformCanvas,
              input.loading ? null : input.changePlatform,
              input.changePlatformTentative,
              monoCss
            );
            platformTex.needsUpdate = true;
            paintTrainSign(trainACanvas, input.leg1TrainNo, monoCss);
            trainATex.needsUpdate = true;
            paintTrainSign(trainBCanvas, input.leg2TrainNo, monoCss);
            trainBTex.needsUpdate = true;
          };
          const refreshClock = (): boolean => {
            // IST is UTC+5:30, so its minute flips on the same UTC minute bucket.
            const bucket = Math.floor(Date.now() / 60000);
            if (bucket === lastMinuteBucket) return false;
            lastMinuteBucket = bucket;
            const now = readIst();
            if (now.key === clockKey) return false;
            clockKey = now.key;
            paintClockFace(clockCanvas, now.hour, now.minute, monoCss);
            clockTex.needsUpdate = true;
            return true;
          };
          const redrawAllLabels = () => {
            signKey = "";
            lastSignInput = null;
            clockKey = -1;
            lastMinuteBucket = -1;
            refreshSigns();
            refreshClock();
          };
          refreshSigns();
          refreshClock();

          /* ---------- sky + fog + lights ---------- */

          const skyMaterial = new THREE.ShaderMaterial({
            side: THREE.BackSide,
            depthWrite: false,
            fog: false,
            toneMapped: false,
            uniforms: {
              uTop: { value: new THREE.Color("#040912") },
              uHorizon: { value: new THREE.Color("#132a44") },
              uGround: { value: new THREE.Color("#070f1b") },
              uMoonDir: { value: new THREE.Vector3(0.38, 0.42, -0.82).normalize() },
              uMoonColor: { value: new THREE.Color("#cfe3ff") },
            },
            vertexShader: SKY_VERTEX,
            fragmentShader: SKY_FRAGMENT,
          });
          const sky = new THREE.Mesh(new THREE.SphereGeometry(112, 32, 20), skyMaterial);
          sky.renderOrder = -10;
          scene.add(sky);

          scene.add(new THREE.HemisphereLight(0x8fb0dc, 0x0b1018, 1.0));
          const keyLight = new THREE.DirectionalLight(0xa9c4ea, 1.3);
          keyLight.position.set(-8, 12, 6);
          scene.add(keyLight);

          /* ---------- GLB world + trains ---------- */

          const gltf = await new GLTFLoaderCtor().loadAsync(MODEL_URL);
          if (disposed) {
            gltf.scene.traverse((object) => {
              const mesh = object as Three.Mesh;
              if (mesh.geometry) mesh.geometry.dispose();
              const mat = mesh.material as Three.Material | Three.Material[] | undefined;
              if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
              else mat?.dispose();
            });
            renderer.dispose();
            return;
          }
          const world = gltf.scene;
          scene.add(world);

          const replaceMaterial = (mesh: Three.Mesh, replacement: Three.Material) => {
            if (mesh.material === replacement) return;
            const old = mesh.material as Three.Material | Three.Material[];
            mesh.material = replacement;
            if (Array.isArray(old)) old.forEach((m) => m.dispose());
            else old?.dispose();
          };

          world.traverse((object) => {
            const mesh = object as Three.Mesh;
            if (!mesh.isMesh) return;
            mesh.frustumCulled = true;
            const material = mesh.material as Three.Material | undefined;
            const name = material?.name ?? "";
            const gname = mesh.geometry?.name ?? "";
            const meshName = mesh.name;
            if (name === "mat_ground" || gname === "mat_ground" || meshName === "Env_Ground") {
              const groundMat = material as Three.MeshStandardMaterial;
              if (groundMat) {
                groundMat.map = groundTexture;
                groundMat.color.set(0xffffff);
                groundMat.roughness = 0.72;
                groundMat.metalness = 0.12;
                groundMat.needsUpdate = true;
              }
            } else if (name === "dyn_sign_station") {
              replaceMaterial(mesh, stationMat);
              mesh.renderOrder = 2;
            } else if (name === "dyn_sign_platform") {
              replaceMaterial(mesh, platformMat);
              mesh.renderOrder = 2;
            } else if (name === "dyn_clock") {
              replaceMaterial(mesh, clockMat);
              mesh.renderOrder = 2;
            } else if (name === "dyn_sign_train_a") {
              replaceMaterial(mesh, trainAMat);
              mesh.renderOrder = 2;
            } else if (name === "dyn_sign_train_b") {
              replaceMaterial(mesh, trainBMat);
              mesh.renderOrder = 2;
            } else if (material && (material as Three.MeshStandardMaterial).isMeshStandardMaterial) {
              const std = material as Three.MeshStandardMaterial;
              // Slight warm lift on metals / rails so the night model stays readable.
              if (name === "mat_rail") {
                std.roughness = 0.3;
                std.metalness = 0.8;
              }
            }
          });

          const trainA = world.getObjectByName("Train_A");
          const trainB = world.getObjectByName("Train_B");
          if (!trainA || !trainB) {
            throw new Error("GLB missing Train_A / Train_B nodes");
          }
          const tailLampB = trainB.getObjectByName("TailLamp_B") as Three.Mesh | undefined;

          // static nodes never move: freeze their matrices after the first update
          world.updateMatrixWorld(true);
          world.traverse((object) => {
            if (object === world || object === trainA || object === trainB) return;
            if (object.parent === trainA || object.parent === trainB) {
              object.matrixAutoUpdate = false;
              object.updateMatrix();
            } else if (object.parent === world) {
              object.matrixAutoUpdate = false;
              object.updateMatrix();
            }
          });

          const initTargets = deriveStageTargets(inputRef.current);
          const TRAIN_Y = 0.24;
          trainA.position.set(initTargets.aNose, TRAIN_Y, TRACK_A_Z);
          trainB.position.set(initTargets.bNose, TRAIN_Y, TRACK_B_Z);

          /* ---------- static warm halos (one Points draw) ---------- */

          const haloPositions: number[] = [];
          const haloColors: number[] = [];
          const haloSizes: number[] = [];
          const haloPhases: number[] = [];
          const haloColor = new THREE.Color();
          const addHalo = (
            x: number,
            y: number,
            z: number,
            size: number,
            color: string,
            intensity: number
          ) => {
            haloPositions.push(x, y, z);
            haloColor.set(color).multiplyScalar(intensity);
            haloColors.push(haloColor.r, haloColor.g, haloColor.b);
            haloSizes.push(size);
            haloPhases.push((haloPositions.length / 3) * 1.7);
          };
          for (let i = 0; i < HALO_POINTS.length; i += 1) {
            const p = HALO_POINTS[i];
            addHalo(p[0], p[1], p[2], p[3], p[4], p[5]);
          }
          const haloGeometry = new THREE.BufferGeometry();
          haloGeometry.setAttribute("position", new THREE.Float32BufferAttribute(haloPositions, 3));
          haloGeometry.setAttribute("aColor", new THREE.Float32BufferAttribute(haloColors, 3));
          haloGeometry.setAttribute("aSize", new THREE.Float32BufferAttribute(haloSizes, 1));
          haloGeometry.setAttribute("aPhase", new THREE.Float32BufferAttribute(haloPhases, 1));
          const haloMaterial = new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
            uniforms: {
              uMap: { value: glowTexture },
              uScale: { value: 1 },
              uTime: { value: 0 },
            },
            vertexShader: HALO_VERTEX,
            fragmentShader: HALO_FRAGMENT,
          });
          const halos = new THREE.Points(haloGeometry, haloMaterial);
          halos.frustumCulled = false;
          halos.renderOrder = 2;
          scene.add(halos);

          /* ---------- additive light pools (one InstancedMesh draw) ---------- */

          const poolGeometry = new THREE.PlaneGeometry(1, 1);
          poolGeometry.rotateX(-Math.PI / 2);
          const poolMaterial = new THREE.MeshBasicMaterial({
            map: glowTexture,
            transparent: true,
            opacity: 0.62,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
          });
          const pools = new THREE.InstancedMesh(poolGeometry, poolMaterial, LIGHT_POOLS.length);
          pools.renderOrder = 1;
          const poolDummy = new THREE.Object3D();
          for (let i = 0; i < LIGHT_POOLS.length; i += 1) {
            const p = LIGHT_POOLS[i];
            poolDummy.position.set(p[0], p[1], p[2]);
            poolDummy.rotation.set(0, 0, 0);
            poolDummy.scale.set(p[3], 1, p[3]);
            poolDummy.updateMatrix();
            pools.setMatrixAt(i, poolDummy.matrix);
            haloColor.set(p[4]).multiplyScalar(p[5]);
            pools.setColorAt(i, haloColor);
          }
          pools.instanceMatrix.needsUpdate = true;
          if (pools.instanceColor) pools.instanceColor.needsUpdate = true;
          pools.frustumCulled = false;
          scene.add(pools);

          /* ---------- ring of mist planes (full 360, replaces the old 2 planes) ---------- */

          const FOG_SEGMENTS = 5;
          const fogRadius = 41;
          const fogMaterial = new THREE.MeshBasicMaterial({
            map: fogTexture,
            color: new THREE.Color("#93b2d6"),
            transparent: true,
            opacity: initTargets.fogOpacity,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            toneMapped: false,
            fog: false,
          });
          for (let i = 0; i < FOG_SEGMENTS; i += 1) {
            const angle = (i / FOG_SEGMENTS) * TAU;
            const width = 2 * fogRadius * Math.tan(Math.PI / FOG_SEGMENTS) + 3;
            const plane = new THREE.Mesh(shared.plane as Three.BufferGeometry, fogMaterial);
            plane.scale.set(width, 12, 1);
            plane.position.set(Math.sin(angle) * fogRadius, 6.2, Math.cos(angle) * fogRadius);
            plane.lookAt(0, 5.6, 0);
            plane.renderOrder = 1;
            scene.add(plane);
          }

          /* ---------- dust (cylinder around the orbit target, 360 degrees) ---------- */

          const dustPositions = new Float32Array(DUST_COUNT * 3);
          const dustScales = new Float32Array(DUST_COUNT);
          const dustPhases = new Float32Array(DUST_COUNT);
          for (let i = 0; i < DUST_COUNT; i += 1) {
            const angle = Math.random() * TAU;
            const radius = Math.sqrt(Math.random()) * 24;
            dustPositions[i * 3] = 0.4 + Math.cos(angle) * radius;
            dustPositions[i * 3 + 1] = 0.2 + Math.random() * 8.5;
            dustPositions[i * 3 + 2] = 0.2 + Math.sin(angle) * radius;
            dustScales[i] = 0.5 + Math.random() * 1.5;
            dustPhases[i] = Math.random() * TAU;
          }
          const dustGeometry = new THREE.BufferGeometry();
          dustGeometry.setAttribute("position", new THREE.BufferAttribute(dustPositions, 3));
          dustGeometry.setAttribute("aScale", new THREE.BufferAttribute(dustScales, 1));
          dustGeometry.setAttribute("aPhase", new THREE.BufferAttribute(dustPhases, 1));
          const dustMaterial = new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
            uniforms: {
              uTime: { value: 0 },
              uPixelRatio: { value: 1 },
              uSize: { value: 1.5 },
              uColor: { value: new THREE.Color("#cfe2f7") },
            },
            vertexShader: DUST_VERTEX,
            fragmentShader: DUST_FRAGMENT,
          });
          const dust = new THREE.Points(dustGeometry, dustMaterial);
          dust.renderOrder = 4;
          scene.add(dust);

          /* ---------- signal gantry lenses, halo, beacon, wash ---------- */

          const colorByState: Record<string, Three.Color> = {};
          for (const [key, hex] of Object.entries(STAGE_COLORS)) {
            colorByState[key] = new THREE.Color(hex);
          }
          // Top red, middle amber, bottom green.
          const lensNominal = [colorByState.MISSED, colorByState.WATCH, colorByState.SAFE];

          const lensMats: Three.ShaderMaterial[] = [];
          LENS_Y.forEach((ly, i) => {
            const material = new THREE.ShaderMaterial({
              transparent: true,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
              toneMapped: false,
              uniforms: {
                uColor: { value: lensNominal[i].clone() },
                uTime: { value: 0 },
                uIntensity: { value: 0.14 },
              },
              vertexShader: LENS_VERTEX,
              fragmentShader: LENS_FRAGMENT,
            });
            lensMats.push(material);
            const disc = new THREE.Mesh(shared.disc as Three.BufferGeometry, material);
            disc.scale.set(0.22, 0.22, 1);
            disc.position.set(SIGNAL_X, ly, SIGNAL_LENS_Z);
            disc.renderOrder = 3;
            scene.add(disc);
          });

          const makeGlowSprite = (color: string | number, opacity: number) => {
            const material = new THREE.SpriteMaterial({
              map: glowTexture,
              color: new THREE.Color(color),
              transparent: true,
              opacity,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
              toneMapped: false,
            });
            return new THREE.Sprite(material);
          };

          const halo = makeGlowSprite(initTargets.color, 0.8);
          halo.position.set(SIGNAL_X, LENS_Y[0], SIGNAL_LENS_Z + 0.08);
          halo.scale.set(2.4, 2.4, 1);
          halo.renderOrder = 4;
          scene.add(halo);

          const washMaterial = new THREE.MeshBasicMaterial({
            map: glowTexture,
            color: new THREE.Color(initTargets.color),
            transparent: true,
            opacity: 0.15,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
          });
          const wash = new THREE.Mesh(shared.plane as Three.BufferGeometry, washMaterial);
          wash.rotation.x = -Math.PI / 2;
          wash.position.set(SIGNAL_X, 0.09, SIGNAL_Z + 0.3);
          wash.scale.set(4.6, 4.6, 1);
          wash.renderOrder = 1;
          scene.add(wash);

          const beacon = new THREE.Group();
          beacon.position.set(SIGNAL_X, 6.32, SIGNAL_Z);
          const beaconMaterial = new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
            uniforms: {
              uColor: { value: new THREE.Color(STAGE_COLORS.AT_RISK) },
              uOpacity: { value: 0.2 },
            },
            vertexShader: BEAM_VERTEX,
            fragmentShader: BEAM_FRAGMENT,
          });
          const beaconBeam = new THREE.Mesh(shared.beam as Three.BufferGeometry, beaconMaterial);
          beaconBeam.scale.set(0.35, 0.35, 4.5);
          beacon.add(beaconBeam);
          beacon.visible = false;
          scene.add(beacon);

          const burstPositions = new Float32Array(BURST_COUNT * 3);
          const burstDirs = new Float32Array(BURST_COUNT * 3);
          const burstPhases = new Float32Array(BURST_COUNT);
          for (let i = 0; i < BURST_COUNT; i += 1) {
            const theta = Math.random() * TAU;
            const u = Math.random() * 2 - 1;
            const s = Math.sqrt(Math.max(0, 1 - u * u));
            burstDirs[i * 3] = Math.cos(theta) * s;
            burstDirs[i * 3 + 1] = u * 0.8 + 0.25;
            burstDirs[i * 3 + 2] = Math.sin(theta) * s * 0.7 + 0.35;
            burstPhases[i] = Math.random();
          }
          const burstGeometry = new THREE.BufferGeometry();
          burstGeometry.setAttribute("position", new THREE.BufferAttribute(burstPositions, 3));
          burstGeometry.setAttribute("aDir", new THREE.BufferAttribute(burstDirs, 3));
          burstGeometry.setAttribute("aPhase", new THREE.BufferAttribute(burstPhases, 1));
          const burstMaterial = new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
            uniforms: {
              uAge: { value: 0 },
              uPixelRatio: { value: 1 },
              uColor: { value: new THREE.Color(STAGE_COLORS.WATCH) },
            },
            vertexShader: BURST_VERTEX,
            fragmentShader: BURST_FRAGMENT,
          });
          const burstPoints = new THREE.Points(burstGeometry, burstMaterial);
          burstPoints.position.set(SIGNAL_X, 5.2, SIGNAL_LENS_Z + 0.16);
          burstPoints.frustumCulled = false;
          burstPoints.visible = false;
          burstPoints.renderOrder = 6;
          scene.add(burstPoints);

          /* ---------- slack bar ---------- */

          const barMaterial = new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
            uniforms: {
              uColor: { value: new THREE.Color(initTargets.color) },
              uOpacity: { value: 0 },
            },
            vertexShader: BAR_VERTEX,
            fragmentShader: BAR_FRAGMENT,
          });
          const slackBar = new THREE.Mesh(shared.plane as Three.BufferGeometry, barMaterial);
          slackBar.rotation.x = -Math.PI / 2;
          slackBar.position.set(STAGE.M, 1.03, 1.05);
          slackBar.scale.set(0.001, 0.16, 1);
          slackBar.visible = false;
          slackBar.renderOrder = 3;
          scene.add(slackBar);

          const slackGlowA = makeGlowSprite(initTargets.color, 0);
          slackGlowA.scale.set(0.8, 0.8, 1);
          slackGlowA.position.set(STAGE.M, 1.1, 1.05);
          slackGlowA.visible = false;
          scene.add(slackGlowA);
          const slackGlowB = makeGlowSprite(initTargets.color, 0);
          slackGlowB.scale.set(0.8, 0.8, 1);
          slackGlowB.position.set(STAGE.M, 1.1, 1.05);
          slackGlowB.visible = false;
          scene.add(slackGlowB);

          /* ---------- train sprites: headlight glow + beam + tail lamps ---------- */

          interface TrainFx {
            node: Three.Object3D;
            beamMaterial: Three.ShaderMaterial;
            tailSprites: Three.Sprite[];
            tailLamp: Three.Mesh | undefined;
          }
          const attachTrainFx = (node: Three.Object3D, beamOpacity: number, withTail: boolean): TrainFx => {
            const lampGlow = makeGlowSprite("#ffe9c4", 0.82);
            lampGlow.position.set(0.18, 1.36, 0);
            lampGlow.scale.set(2.5, 2.5, 1);
            node.add(lampGlow);

            const beamMaterial = new THREE.ShaderMaterial({
              transparent: true,
              depthWrite: false,
              side: THREE.DoubleSide,
              blending: THREE.AdditiveBlending,
              toneMapped: false,
              uniforms: {
                uColor: { value: new THREE.Color("#ffe2b4") },
                uOpacity: { value: beamOpacity },
              },
              vertexShader: BEAM_VERTEX,
              fragmentShader: BEAM_FRAGMENT,
            });
            const beam = new THREE.Mesh(shared.beam as Three.BufferGeometry, beamMaterial);
            beam.scale.set(1.2, 1.2, 6);
            beam.rotation.y = Math.PI / 2;
            beam.position.set(0.04, 1.36, 0);
            beam.renderOrder = 3;
            node.add(beam);

            const tailSprites: Three.Sprite[] = [];
            if (withTail) {
              for (const tz of [-1.32, 1.32]) {
                const tail = makeGlowSprite("#ff4f66", 0);
                tail.position.set(-12.72, 1.06, tz);
                tail.scale.set(1.7, 1.7, 1);
                tail.visible = false;
                node.add(tail);
                tailSprites.push(tail);
              }
            }
            return {
              node,
              beamMaterial,
              tailSprites,
              tailLamp: withTail ? tailLampB : undefined,
            };
          };
          const trainAFx = attachTrainFx(trainA, 0.15, false);
          const trainBFx = attachTrainFx(trainB, 0.12, true);

          /* ---------- walk path ---------- */

          const walkDashes = new THREE.InstancedMesh(
            shared.box as Three.BufferGeometry,
            new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
            WALK_DASHES
          );
          walkDashes.frustumCulled = false;
          walkDashes.visible = false;
          scene.add(walkDashes);

          const flatPts = [
            new THREE.Vector3(),
            new THREE.Vector3(),
            new THREE.Vector3(),
            new THREE.Vector3(),
          ];
          const archPts = [
            new THREE.Vector3(),
            new THREE.Vector3(),
            new THREE.Vector3(),
            new THREE.Vector3(),
            new THREE.Vector3(),
            new THREE.Vector3(),
          ];
          const flatCurve = new THREE.CatmullRomCurve3(flatPts, false, "catmullrom", 0.5);
          const archCurve = new THREE.CatmullRomCurve3(archPts, false, "catmullrom", 0.5);
          const updateWalkCurve = (aNose: number, mode: StageWalkMode): Three.CatmullRomCurve3 => {
            const x0 = aNose - 2.0;
            const x1 = STAGE.M - 0.55;
            if (mode === "flat") {
              flatPts[0].set(x0, 1.09, -0.95);
              flatPts[1].set(x0 + 1.0, 1.09, -0.4);
              flatPts[2].set(x1 - 1.05, 1.09, 0.4);
              flatPts[3].set(x1, 1.09, 0.95);
              flatCurve.updateArcLengths();
              return flatCurve;
            }
            const dx = x1 - x0;
            archPts[0].set(x0, 1.09, -0.95);
            archPts[1].set(x0 + dx * 0.15, 2.6, -0.88);
            archPts[2].set(x0 + dx * 0.36, 3.6, -0.45);
            archPts[3].set(x0 + dx * 0.64, 3.6, 0.45);
            archPts[4].set(x0 + dx * 0.85, 2.55, 0.88);
            archPts[5].set(x1, 1.09, 0.95);
            archCurve.updateArcLengths();
            return archCurve;
          };

          const dummy = new THREE.Object3D();
          const tmpColor = new THREE.Color();
          const xAxis = new THREE.Vector3(X_AXIS.x, X_AXIS.y, X_AXIS.z);
          const walkPoint = new THREE.Vector3();
          const walkTangent = new THREE.Vector3();
          const walkBright = new THREE.Color("#ffe0a8");
          const beadBase = new THREE.Color("#ffe7bc");

          const beadMaterial = new THREE.MeshBasicMaterial({ color: 0xffe7bc, toneMapped: false });
          const bead = new THREE.Mesh(shared.bulb as Three.BufferGeometry, beadMaterial);
          bead.scale.set(0.18, 0.18, 0.18);
          bead.visible = false;
          scene.add(bead);
          const beadGlow = makeGlowSprite("#ffd391", 0.7);
          beadGlow.scale.set(2.0, 2.0, 1);
          beadGlow.visible = false;
          scene.add(beadGlow);

          /* ---------- orbit state ---------- */

          interface ResetAnim {
            t0: number;
            fromYaw: number;
            dYaw: number;
            fromElev: number;
            toElev: number;
            fromRadius: number;
            toRadius: number;
          }
          const orbit = {
            yaw: ORBIT.yaw,
            elev: ORBIT.elev,
            radius: ORBIT.radiusDesktop,
            yawVel: 0,
            elevVel: 0,
          };
          let portrait = false;
          let userInteracted = false;
          let resetAnim: ResetAnim | null = null;
          let elapsed = 0;
          let lastFrame = 0;
          let lastNow = 0;
          let inView = true;
          let viewW = 1;
          let viewH = 1;
          let dprScale = 1;
          let baseDpr = 1;
          let dirty = true;
          let driftEnv = 0;
          let parallaxX = 0;
          let parallaxY = 0;
          let parallaxCurX = 0;
          let parallaxCurY = 0;
          let frameCostAvg = 16;
          let frameCostCount = 0;

          const radiusMin = () => (portrait ? ORBIT.radiusPortraitMin : ORBIT.radiusDesktopMin);
          const radiusMax = () => (portrait ? ORBIT.radiusPortraitMax : ORBIT.radiusDesktopMax);
          const clampRadius = (value: number) => clamp(value, radiusMin(), radiusMax());
          const defaultRadius = () => (portrait ? ORBIT.radiusPortrait : ORBIT.radiusDesktop);

          const lastBounds = { canIn: true, canOut: true };
          const pushBounds = () => {
            const canIn = orbit.radius > radiusMin() + 0.01;
            const canOut = orbit.radius < radiusMax() - 0.01;
            if (canIn === lastBounds.canIn && canOut === lastBounds.canOut) return;
            lastBounds.canIn = canIn;
            lastBounds.canOut = canOut;
            setZoomBounds({ canIn, canOut });
          };

          const markInteracted = () => {
            if (!userInteracted) {
              userInteracted = true;
              setInteracted(true);
            }
            resetAnim = null;
            parallaxX = 0;
            parallaxY = 0;
            parallaxCurX = 0;
            parallaxCurY = 0;
            driftEnv = 0;
          };

          /* ---------- animated state ---------- */

          let aNoseCur = initTargets.aNose;
          let bNoseCur = initTargets.bNose;
          let slackDirCur = initTargets.slackDir;
          let slackLenCur = initTargets.slackLen;
          let barMixCur = initTargets.slackVisible && initTargets.slackLen > 0 ? 1 : 0;
          let fogUncCur = initTargets.fogUnc;
          let walkFadeCur = initTargets.walkVisible ? initTargets.walkOpacity : 0;
          let atRiskMixCur = initTargets.beacon ? 1 : 0;
          let tailMixCur = initTargets.tailLights ? 1 : 0;
          let breatheCur = 1;
          let barPulseCur = 1;
          let haloOpacityCur = initTargets.litLamp >= 0 ? 0.8 : 0;
          let haloYCur: number = LENS_Y[initTargets.litLamp >= 0 ? initTargets.litLamp : 0];
          const stateColorCur = new THREE.Color(initTargets.color);
          const lensColorsCur = lensNominal.map((color, i) =>
            inputRef.current.state === "UNKNOWN" || inputRef.current.loading
              ? (colorByState[inputRef.current.state] ?? colorByState.UNKNOWN).clone()
              : color.clone()
          );
          const lensLevelsCur: number[] = [0, 1, 2].map((i) =>
            i === initTargets.litLamp ? 1 : inputRef.current.loading ? 0.1 : 0.14
          );

          let started = false;
          let lastKey = "";
          let lastState: string | null = null;
          let lastLoading = false;
          let transitionActive = false;
          let transT = 0;
          let burstActive = false;
          let burstAge = 0;
          let announcedReady = false;

          /* ---------- render ---------- */

          const renderFrame = (time: number, dt: number, snap: boolean) => {
            const input = inputRef.current;
            const targets = deriveStageTargets(input);

            // signage / clock refresh (cheap unless props or the minute changed)
            refreshSigns();
            refreshClock();

            // Transition detection: only a real state change after first load.
            if (!started) {
              started = true;
              lastKey = input.transitionKey;
              lastState = input.state;
              lastLoading = input.loading;
            } else if (input.transitionKey !== lastKey || input.loading !== lastLoading) {
              const stateChanged = !input.loading && !lastLoading && input.state !== lastState;
              if (stateChanged && !reducedMotion && input.state !== "UNKNOWN") {
                transitionActive = true;
                transT = 0;
                burstActive = true;
                burstAge = 0;
                burstMaterial.uniforms.uAge.value = 0;
                burstMaterial.uniforms.uColor.value.copy(
                  colorByState[input.state] ?? colorByState.UNKNOWN
                );
                burstPoints.visible = true;
              }
              lastKey = input.transitionKey;
              lastState = input.state;
              lastLoading = input.loading;
            }

            if (transitionActive) {
              transT += dt;
              if (transT > 1.7) transitionActive = false;
            }
            if (burstActive) {
              burstAge += dt;
              if (burstAge >= BURST_LIFE) {
                burstActive = false;
                burstPoints.visible = false;
              } else {
                burstMaterial.uniforms.uAge.value = burstAge / BURST_LIFE;
                burstPoints.visible = true;
              }
            }

            const k = (rate: number) => (snap ? 1 : 1 - Math.exp(-dt * rate));
            const damp = (cur: number, target: number, rate: number) =>
              snap ? target : cur + (target - cur) * (1 - Math.exp(-dt * rate));

            /* ---- transition envelopes ---- */
            let boost = 1;
            let haloBoost = 1;
            if (transitionActive && !reducedMotion) {
              const t = transT;
              if (t < 1.3) {
                const up = smoothstep(0.25, 0.6, t);
                const down = 1 - smoothstep(0.62, 1.24, t);
                boost = 1 + 0.6 * Math.min(up, down);
              }
              if (t < 0.9) haloBoost = 1 + 0.22 * Math.sin(Math.PI * Math.min(1, t / 0.9));
            }

            /* ---- positions + scalars ---- */
            aNoseCur = damp(aNoseCur, targets.aNose, 3);
            bNoseCur = damp(bNoseCur, targets.bNose, 3);
            slackDirCur = damp(slackDirCur, targets.slackDir, 3);
            slackLenCur = damp(slackLenCur, targets.slackLen, 3);
            const barMixTarget = targets.slackVisible && targets.slackLen > 0 ? 1 : 0;
            barMixCur = damp(barMixCur, barMixTarget, 3);
            fogUncCur = damp(fogUncCur, targets.fogUnc, 3);
            walkFadeCur = damp(walkFadeCur, targets.walkVisible ? targets.walkOpacity : 0, 3);
            atRiskMixCur = damp(atRiskMixCur, targets.beacon ? 1 : 0, 3);
            tailMixCur = damp(tailMixCur, targets.tailLights ? 1 : 0, 3);

            const stateCol = colorByState[input.state] ?? colorByState.UNKNOWN;
            stateColorCur.lerp(stateCol, k(4.5));

            /* ---- lamp lenses ---- */
            const lit = targets.litLamp;
            const silent = lit < 0;
            const dimLevel = input.loading ? 0.1 : 0.14;
            for (let i = 0; i < 3; i += 1) {
              const isLit = i === lit;
              const targetLevel = isLit ? 1 : dimLevel;
              let targetColor: Three.Color;
              if (isLit) targetColor = stateCol;
              else if (silent) targetColor = stateCol;
              else targetColor = lensNominal[i];
              lensColorsCur[i].lerp(targetColor, k(4.5));
              lensLevelsCur[i] = damp(lensLevelsCur[i], targetLevel, 5);
            }

            /* ---- breathing + bar pulse ---- */
            let breatheTarget = 1;
            if (!input.loading) {
              switch (input.state) {
                case "SAFE":
                  breatheTarget = 0.92 + 0.1 * Math.sin(1.1 * time);
                  break;
                case "WATCH":
                  breatheTarget = 0.92 + 0.1 * Math.sin(0.95 * time);
                  break;
                case "AT_RISK":
                  breatheTarget = 0.85 + 0.35 * Math.pow(0.5 + 0.5 * Math.sin(2.4 * time), 4);
                  break;
                case "MISSED":
                  breatheTarget = 0.95 + 0.05 * Math.sin(0.35 * time);
                  break;
                default:
                  breatheTarget = 1;
              }
            }
            breatheCur = damp(breatheCur, breatheTarget, 4);

            let barPulseTarget = 0;
            switch (input.state) {
              case "SAFE":
                barPulseTarget = 1;
                break;
              case "WATCH":
                barPulseTarget = 0.78 + 0.22 * (0.5 + 0.5 * Math.sin(TAU * 1.2 * time));
                break;
              case "AT_RISK":
                barPulseTarget = 0.55 + 0.25 * Math.sin(3.0 * time);
                break;
              case "MISSED":
                barPulseTarget = 0.72 + 0.2 * Math.sin(1.0 * time);
                break;
              default:
                barPulseTarget = 0;
            }
            barPulseCur = damp(barPulseCur, barPulseTarget, 4);

            /* ---- lenses + halo ---- */
            for (let i = 0; i < 3; i += 1) {
              let intensity = lensLevelsCur[i];
              if (i === lit) {
                intensity *= Math.max(0, breatheCur) * boost;
              } else if (targets.unknownBlink && i === 1) {
                intensity *= 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(TAU * 0.35 * time));
              }
              lensMats[i].uniforms.uColor.value.copy(lensColorsCur[i]);
              lensMats[i].uniforms.uIntensity.value = intensity;
              lensMats[i].uniforms.uTime.value = time;
            }

            const haloMaterialSp = halo.material as Three.SpriteMaterial;
            const haloOpacityTarget = lit >= 0 ? 0.9 * Math.max(0, breatheCur) : 0;
            haloOpacityCur = damp(haloOpacityCur, haloOpacityTarget, 4);
            if (lit >= 0) {
              haloYCur = damp(haloYCur, LENS_Y[lit], 4);
            }
            halo.position.y = haloYCur;
            halo.scale.setScalar(2.4 * haloBoost * (0.92 + 0.1 * breatheCur));
            halo.scale.z = 1;
            haloMaterialSp.opacity = haloOpacityCur;
            haloMaterialSp.color.copy(stateColorCur);

            washMaterial.color.copy(stateColorCur);
            washMaterial.opacity = 0.15 * (0.9 + 0.1 * breatheCur) * (silent ? 0.35 : 1);

            /* ---- beacon ---- */
            beaconMaterial.uniforms.uOpacity.value = 0.2 * atRiskMixCur;
            beacon.rotation.y = reducedMotion ? 0.85 : time * (TAU / 1.5);
            beacon.visible = atRiskMixCur > 0.4;

            /* ---- trains ---- */
            trainAFx.node.position.x = aNoseCur;
            trainBFx.node.position.x = bNoseCur;
            for (const sprite of trainBFx.tailSprites) {
              sprite.visible = tailMixCur > 0.01;
              (sprite.material as Three.SpriteMaterial).opacity = 0.95 * tailMixCur;
            }
            if (trainBFx.tailLamp) {
              const tm = trainBFx.tailLamp.material as Three.MeshStandardMaterial;
              trainBFx.tailLamp.visible = tailMixCur > 0.01;
              tm.emissiveIntensity = 0.4 + 2.6 * tailMixCur;
            }

            /* ---- walk path ---- */
            const walkShown = walkFadeCur > 0.01;
            let walkCurve: Three.CatmullRomCurve3 | null = null;
            if (walkShown) {
              walkCurve = updateWalkCurve(aNoseCur, targets.walkMode);
              const head = (((time / targets.walkPeriod) % 1) + 1) % 1;
              for (let i = 0; i < WALK_DASHES; i += 1) {
                const u = (i + 0.5) / WALK_DASHES;
                walkCurve.getPointAt(u, walkPoint);
                walkCurve.getTangentAt(u, walkTangent);
                dummy.position.copy(walkPoint);
                dummy.quaternion.setFromUnitVectors(xAxis, walkTangent.normalize());
                dummy.scale.set(0.46, 0.055, 0.16);
                dummy.updateMatrix();
                walkDashes.setMatrixAt(i, dummy.matrix);
                let phase = u - head;
                phase -= Math.floor(phase);
                const wave = Math.pow(Math.max(0, Math.cos(phase * TAU)), 5);
                tmpColor.setHex(0xd9a45a).lerp(walkBright, wave);
                tmpColor.multiplyScalar(walkFadeCur * (0.72 + 0.4 * wave));
                walkDashes.setColorAt(i, tmpColor);
              }
              walkDashes.instanceMatrix.needsUpdate = true;
              if (walkDashes.instanceColor) walkDashes.instanceColor.needsUpdate = true;

              walkCurve.getPointAt(head, walkPoint);
              bead.position.copy(walkPoint);
              beadGlow.position.copy(walkPoint);
              (beadGlow.material as Three.SpriteMaterial).opacity = 0.7 * walkFadeCur;
              beadMaterial.color.copy(beadBase).multiplyScalar(0.35 + 0.65 * walkFadeCur);
            }
            walkDashes.visible = walkShown;
            bead.visible = walkShown;
            beadGlow.visible = walkShown;

            /* ---- slack bar ---- */
            const barShown = barMixCur > 0.01 && slackLenCur > 0.02;
            slackBar.visible = barShown;
            slackGlowA.visible = barShown;
            slackGlowB.visible = barShown;
            if (barShown) {
              const inner = STAGE.M;
              const outer = STAGE.M + slackDirCur * slackLenCur;
              slackBar.position.x = (inner + outer) * 0.5;
              slackBar.scale.set(Math.max(0.001, slackLenCur), 0.16, 1);
              barMaterial.uniforms.uColor.value.copy(stateColorCur);
              barMaterial.uniforms.uOpacity.value =
                barMixCur * Math.max(0, Math.min(1, barPulseCur)) * 0.92;
              const glowOpacity = 0.85 * barMixCur * Math.max(0, Math.min(1, barPulseCur));
              slackGlowA.position.x = inner;
              slackGlowB.position.x = outer;
              (slackGlowA.material as Three.SpriteMaterial).opacity = glowOpacity;
              (slackGlowB.material as Three.SpriteMaterial).opacity = glowOpacity;
              (slackGlowA.material as Three.SpriteMaterial).color.copy(stateColorCur);
              (slackGlowB.material as Three.SpriteMaterial).color.copy(stateColorCur);
            }

            /* ---- fog + halos + dust ---- */
            const fogOpacityCur = 0.26 + 0.22 * fogUncCur;
            fogMaterial.opacity = fogOpacityCur * (0.92 + 0.08 * Math.sin(time * 0.11 + 1.2));
            if (fogMaterial.map) fogMaterial.map.offset.x = time * 0.0035;
            haloMaterial.uniforms.uTime.value = time;
            haloMaterial.uniforms.uScale.value = pointScale;
            dustMaterial.uniforms.uTime.value = time;

            /* ---- orbit integration ---- */
            if (resetAnim) {
              const nowT = performance.now();
              const t = reducedMotion ? 1 : clamp((nowT - resetAnim.t0) / ORBIT.resetMs, 0, 1);
              const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
              orbit.yaw = resetAnim.fromYaw + resetAnim.dYaw * e;
              orbit.elev = resetAnim.fromElev + (resetAnim.toElev - resetAnim.fromElev) * e;
              orbit.radius = resetAnim.fromRadius + (resetAnim.toRadius - resetAnim.fromRadius) * e;
              orbit.yawVel = 0;
              orbit.elevVel = 0;
              if (t >= 1) resetAnim = null;
            } else if (!reducedMotion) {
              if (!isDragging && (Math.abs(orbit.yawVel) > 0.0005 || Math.abs(orbit.elevVel) > 0.0005)) {
                orbit.yaw += orbit.yawVel * dt;
                const nextElev = orbit.elev + orbit.elevVel * dt;
                const clampedElev = clamp(nextElev, ORBIT.elevMin, ORBIT.elevMax);
                if (clampedElev !== nextElev) orbit.elevVel = 0;
                orbit.elev = clampedElev;
                const decay = Math.exp(-ORBIT.inertiaDamping * dt);
                orbit.yawVel *= decay;
                orbit.elevVel *= decay;
                if (Math.abs(orbit.yawVel) <= 0.0005) orbit.yawVel = 0;
                if (Math.abs(orbit.elevVel) <= 0.0005) orbit.elevVel = 0;
              }
            } else {
              orbit.yawVel = 0;
              orbit.elevVel = 0;
            }
            if (resetAnim) pushBounds();

            // idle drift + hover parallax (both stop permanently after first interaction)
            const driftTarget = !reducedMotion && !userInteracted ? 1 : 0;
            driftEnv = snap ? driftTarget : driftEnv + (driftTarget - driftEnv) * (1 - Math.exp(-dt * 2.4));
            if (driftEnv < 0.001) driftEnv = driftTarget === 0 ? 0 : driftEnv;
            const driftYaw = driftEnv * 0.035 * Math.sin(time * 0.18);
            const driftElev = driftEnv * 0.012 * Math.sin(time * 0.14);

            const parTargetX = canParallax && !userInteracted && !isDragging ? parallaxX : 0;
            const parTargetY = canParallax && !userInteracted && !isDragging ? parallaxY : 0;
            parallaxCurX = snap ? parTargetX : parallaxCurX + (parTargetX - parallaxCurX) * (1 - Math.exp(-dt * 2.5));
            parallaxCurY = snap ? parTargetY : parallaxCurY + (parTargetY - parallaxCurY) * (1 - Math.exp(-dt * 2.5));
            if (Math.abs(parallaxCurX) < 0.0005) parallaxCurX = 0;
            if (Math.abs(parallaxCurY) < 0.0005) parallaxCurY = 0;
            const parYaw = parallaxCurX * 0.075;
            const parElev = -parallaxCurY * 0.035;

            /* ---- camera ---- */
            const target = portrait ? ORBIT.targetPortrait : ORBIT.targetDesktop;
            const yaw = orbit.yaw + driftYaw + parYaw;
            const elev = clamp(orbit.elev + driftElev + parElev, ORBIT.elevMin, ORBIT.elevMax);
            const radius = orbit.radius;
            const cosEl = Math.cos(elev);
            camera.position.set(
              target[0] + radius * cosEl * Math.sin(yaw),
              target[1] + radius * Math.sin(elev),
              target[2] + radius * cosEl * Math.cos(yaw)
            );
            camera.lookAt(target[0], target[1], target[2]);

            const renderStart = performance.now();
            renderer.render(scene, camera);
            if (!snap) {
              const cost = performance.now() - renderStart;
              frameCostAvg = frameCostAvg * 0.92 + cost * 0.08;
              frameCostCount += 1;
            }

            if (!announcedReady) {
              announcedReady = true;
              setFailed(false);
              setReady(true);
            }
          };

          /* ---------- sizing / camera params ---------- */

          let pointScale = 1;
          const applySize = () => {
            const rect = canvas.getBoundingClientRect();
            const width = Math.max(1, Math.round(rect.width));
            const height = Math.max(1, Math.round(rect.height));
            const dprCap = coarsePointer ? 1 : window.innerWidth > 1800 ? 1.25 : 1.5;
            baseDpr = Math.min(window.devicePixelRatio || 1, dprCap);
            const dpr = Math.max(0.7, baseDpr * dprScale);
            viewW = width;
            viewH = height;
            renderer.setPixelRatio(dpr);
            renderer.setSize(width, height, false);
            camera.aspect = width / height;
            const nextPortrait = width / height <= 0.8 || window.innerWidth < 760;
            if (nextPortrait !== portrait) {
              portrait = nextPortrait;
              if (!userInteracted && !resetAnim) {
                orbit.radius = defaultRadius();
              } else {
                orbit.radius = clampRadius(orbit.radius);
              }
            }
            camera.fov = portrait ? ORBIT.fovPortrait : ORBIT.fovDesktop;
            camera.near = ORBIT.near;
            camera.far = ORBIT.far;
            camera.updateProjectionMatrix();
            dustMaterial.uniforms.uPixelRatio.value = dpr;
            burstMaterial.uniforms.uPixelRatio.value = dpr;
            pointScale = (viewH * dpr * 0.5) / Math.tan((camera.fov * Math.PI) / 360);
            pushBounds();
          };

          let lastWidth = 0;
          let lastHeight = 0;
          const resize = () => {
            const rect = canvas.getBoundingClientRect();
            const width = Math.max(1, Math.round(rect.width));
            const height = Math.max(1, Math.round(rect.height));
            const dprCap = coarsePointer ? 1 : window.innerWidth > 1800 ? 1.25 : 1.5;
            const wantDpr = Math.max(0.7, Math.min(window.devicePixelRatio || 1, dprCap) * dprScale);
            if (
              width === lastWidth &&
              height === lastHeight &&
              Math.abs(wantDpr - (renderer.getPixelRatio() || 0)) < 0.001
            ) {
              return;
            }
            lastWidth = width;
            lastHeight = height;
            applySize();
            if (reducedMotion) renderFrame(STATIC_T, 0, true);
            else {
              dirty = true;
              renderFrame(elapsed, 0, true);
            }
          };

          /* ---------- pointer / wheel / keyboard controls ---------- */

          const pointers = new Map<number, { x: number; y: number }>();
          let drag: { id: number; lastX: number; lastY: number; lastT: number } | null = null;
          let pinch: { d0: number; r0: number } | null = null;
          let isDragging = false;
          let lastTap = { t: 0, x: 0, y: 0 };

          const requestRender = () => {
            dirty = true;
            if (reducedMotion) renderFrame(STATIC_T, 0, true);
          };

          const pinchDistance = (): number => {
            const vals = Array.from(pointers.values());
            if (vals.length < 2) return 0;
            const dx = vals[0].x - vals[1].x;
            const dy = vals[0].y - vals[1].y;
            return Math.hypot(dx, dy);
          };

          const resetView = () => {
            markInteracted();
            orbit.yawVel = 0;
            orbit.elevVel = 0;
            const toYaw = ORBIT.yaw;
            const toElev = ORBIT.elev;
            const toRadius = defaultRadius();
            if (reducedMotion) {
              orbit.yaw = toYaw;
              orbit.elev = toElev;
              orbit.radius = toRadius;
              resetAnim = null;
              pushBounds();
              dirty = true;
              renderFrame(STATIC_T, 0, true);
              return;
            }
            let dYaw = (toYaw - orbit.yaw) % TAU;
            if (dYaw > Math.PI) dYaw -= TAU;
            if (dYaw < -Math.PI) dYaw += TAU;
            resetAnim = {
              t0: performance.now(),
              fromYaw: orbit.yaw,
              dYaw,
              fromElev: orbit.elev,
              toElev,
              fromRadius: orbit.radius,
              toRadius,
            };
            dirty = true;
          };

          const zoomBy = (delta: number) => {
            markInteracted();
            orbit.radius = clampRadius(orbit.radius + delta);
            pushBounds();
            requestRender();
          };

          apiRef.current = {
            zoomIn: () => zoomBy(-ORBIT.zoomStep),
            zoomOut: () => zoomBy(ORBIT.zoomStep),
            reset: resetView,
          };

          const onPointerDown = (event: PointerEvent) => {
            if (event.pointerType === "mouse" && event.button !== 0) return;
            markInteracted();
            orbit.yawVel = 0;
            orbit.elevVel = 0;
            pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
            if (pointers.size === 1) {
              drag = {
                id: event.pointerId,
                lastX: event.clientX,
                lastY: event.clientY,
                lastT: performance.now(),
              };
              isDragging = true;
              setDragging(true);
              try {
                canvas.setPointerCapture(event.pointerId);
              } catch {
                // pointer capture is best-effort (synthetic events can reject it)
              }
            } else if (pointers.size === 2) {
              drag = null;
              isDragging = false;
              setDragging(false);
              const d0 = pinchDistance();
              if (d0 > 4) pinch = { d0, r0: orbit.radius };
            }
          };

          const onPointerMove = (event: PointerEvent) => {
            const rec = pointers.get(event.pointerId);
            if (!rec) return;
            rec.x = event.clientX;
            rec.y = event.clientY;
            if (pinch && pointers.size >= 2) {
              if (event.cancelable) event.preventDefault();
              const d = pinchDistance();
              if (d > 4 && pinch.d0 > 4) {
                orbit.radius = clampRadius((pinch.r0 * pinch.d0) / d);
                pushBounds();
                requestRender();
              }
              return;
            }
            if (!drag || drag.id !== event.pointerId) return;
            const dx = event.clientX - drag.lastX;
            const dy = event.clientY - drag.lastY;
            drag.lastX = event.clientX;
            drag.lastY = event.clientY;
            const now = performance.now();
            const dtMs = now - drag.lastT;
            drag.lastT = now;
            const prevElev = orbit.elev;
            const dYaw = -dx * ORBIT.dragYaw;
            orbit.yaw -= dx * ORBIT.dragYaw;
            orbit.elev = clamp(orbit.elev + dy * ORBIT.dragElev, ORBIT.elevMin, ORBIT.elevMax);
            if (dtMs > 0.5 && dtMs < 200) {
              const dtSec = dtMs / 1000;
              const instYaw = dYaw / dtSec;
              const instElev = ((orbit.elev - prevElev) / dtSec);
              orbit.yawVel = clamp(orbit.yawVel * 0.6 + instYaw * 0.4, -8, 8);
              orbit.elevVel = clamp(orbit.elevVel * 0.65 + instElev * 0.35, -4, 4);
            }
            requestRender();
          };

          const endPointer = (event: PointerEvent, cancelled: boolean) => {
            if (!pointers.has(event.pointerId)) return;
            pointers.delete(event.pointerId);
            if (pinch) {
              if (pointers.size < 2) pinch = null;
              if (pointers.size === 1) {
                const remaining = Array.from(pointers.entries())[0];
                drag = {
                  id: remaining[0],
                  lastX: remaining[1].x,
                  lastY: remaining[1].y,
                  lastT: performance.now(),
                };
                isDragging = true;
                setDragging(true);
              }
              return;
            }
            if (drag && drag.id === event.pointerId) {
              const now = performance.now();
              const still = now - drag.lastT;
              drag = null;
              isDragging = false;
              setDragging(false);
              try {
                if (canvas.hasPointerCapture(event.pointerId)) {
                  canvas.releasePointerCapture(event.pointerId);
                }
              } catch {
                // ignore
              }
              if (cancelled || reducedMotion || still > 90) {
                orbit.yawVel = 0;
                orbit.elevVel = 0;
              }
              // double-tap reset (touch / pen only)
              if (!cancelled && event.pointerType !== "mouse") {
                const t = performance.now();
                const dist = Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y);
                if (t - lastTap.t < 320 && dist < 26 && pointers.size === 0) {
                  lastTap = { t: 0, x: 0, y: 0 };
                  resetView();
                } else {
                  lastTap = { t, x: event.clientX, y: event.clientY };
                }
              }
            }
          };

          const onPointerUp = (event: PointerEvent) => endPointer(event, false);
          const onPointerCancel = (event: PointerEvent) => endPointer(event, true);

          const onWheel = (event: WheelEvent) => {
            if (!(event.ctrlKey || event.metaKey)) return; // plain wheel always scrolls the page
            event.preventDefault();
            markInteracted();
            orbit.yawVel = 0;
            orbit.elevVel = 0;
            const delta = clamp(event.deltaY, -240, 240);
            orbit.radius = clampRadius(orbit.radius * Math.exp(delta * 0.001));
            pushBounds();
            requestRender();
          };

          const onDoubleClick = (event: MouseEvent) => {
            event.preventDefault();
            resetView();
          };

          const onKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented) return;
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            let handled = true;
            switch (event.key) {
              case "ArrowLeft":
                markInteracted();
                orbit.yaw -= ORBIT.keyYaw;
                break;
              case "ArrowRight":
                markInteracted();
                orbit.yaw += ORBIT.keyYaw;
                break;
              case "ArrowUp":
                markInteracted();
                orbit.elev = clamp(orbit.elev + ORBIT.keyElev, ORBIT.elevMin, ORBIT.elevMax);
                break;
              case "ArrowDown":
                markInteracted();
                orbit.elev = clamp(orbit.elev - ORBIT.keyElev, ORBIT.elevMin, ORBIT.elevMax);
                break;
              case "+":
              case "=":
                zoomBy(-ORBIT.zoomStep);
                break;
              case "-":
              case "_":
                zoomBy(ORBIT.zoomStep);
                break;
              case "Home":
              case "0":
                resetView();
                break;
              default:
                handled = false;
            }
            if (!handled) return;
            event.preventDefault();
            orbit.yawVel = 0;
            orbit.elevVel = 0;
            requestRender();
          };

          const onHoverMove = (event: PointerEvent) => {
            if (!canParallax || userInteracted || isDragging) return;
            const rect = canvas.getBoundingClientRect();
            if (rect.width < 1 || rect.height < 1) return;
            const inside =
              event.clientX >= rect.left &&
              event.clientX <= rect.right &&
              event.clientY >= rect.top &&
              event.clientY <= rect.bottom;
            if (!inside) {
              parallaxX = 0;
              parallaxY = 0;
              return;
            }
            parallaxX = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
            parallaxY = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
          };
          const onHoverLeave = () => {
            parallaxX = 0;
            parallaxY = 0;
          };

          /* ---------- observers + loop ---------- */

          const onContextLost = (event: Event) => {
            event.preventDefault();
            stop();
            fail();
          };

          listen(canvas, "pointerdown", onPointerDown as EventListener);
          listen(canvas, "pointermove", onPointerMove as EventListener, { passive: false });
          listen(canvas, "pointerup", onPointerUp as EventListener);
          listen(canvas, "pointercancel", onPointerCancel as EventListener);
          listen(canvas, "lostpointercapture", onPointerCancel as EventListener);
          listen(canvas, "wheel", onWheel as EventListener, { passive: false });
          listen(canvas, "dblclick", onDoubleClick as EventListener);
          listen(wrapper, "keydown", onKeyDown as EventListener);
          if (canParallax) {
            listen(window, "pointermove", onHoverMove as EventListener, { passive: true });
            listen(document.documentElement, "mouseleave", onHoverLeave as EventListener);
            listen(window, "blur", onHoverLeave as EventListener);
          }
          listen(canvas, "webglcontextlost", onContextLost as EventListener);

          let intersectionObserver: IntersectionObserver | null = null;
          if (typeof IntersectionObserver !== "undefined") {
            intersectionObserver = new IntersectionObserver(
              (entries) => {
                inView = entries[0]?.isIntersecting ?? true;
                if (inView) start();
                else stop();
              },
              { threshold: 0.01 }
            );
            intersectionObserver.observe(canvas);
          }

          let resizeRaf = 0;
          const scheduleResize = () => {
            if (resizeRaf) return;
            resizeRaf = requestAnimationFrame(() => {
              resizeRaf = 0;
              if (!disposed) resize();
            });
          };
          const resizeObserver =
            typeof ResizeObserver !== "undefined"
              ? new ResizeObserver(() => scheduleResize())
              : null;
          resizeObserver?.observe(canvas);
          listen(window, "resize", scheduleResize as EventListener);

          const onVisibilityChange = () => {
            if (document.hidden) stop();
            else start();
          };
          listen(document, "visibilitychange", onVisibilityChange as EventListener);

          // clock rollover once a minute (works even when the rAF loop is paused / reduced motion)
          const clockTimer = window.setInterval(() => {
            if (disposed || document.hidden || !inView) return;
            refreshSigns();
            if (refreshClock()) {
              if (reducedMotion) renderFrame(STATIC_T, 0, true);
              else dirty = true;
            }
          }, 12000);

          let raf = 0;
          const stop = () => {
            if (raf) {
              cancelAnimationFrame(raf);
              raf = 0;
            }
          };
          const canRun = () => inView && !document.hidden && !disposed;

          const tick = (now: number) => {
            raf = 0;
            if (!canRun()) return;
            raf = requestAnimationFrame(tick);
            if (now - lastFrame < 33.3) return;
            const delta = lastNow ? Math.min(0.12, (now - lastNow) / 1000) : 0.016;
            lastFrame = now;
            lastNow = now;
            elapsed += delta;

            // optional adaptive DPR step-down when frames are consistently heavy
            if (frameCostCount >= 45) {
              frameCostCount = 0;
              if (frameCostAvg > 28 && dprScale > 0.72) {
                dprScale = Math.max(0.7, dprScale * 0.84);
                frameCostAvg = 16;
                applySize();
              }
            }
            renderFrame(elapsed, delta, false);
            dirty = false;
          };

          const start = () => {
            if (disposed) return;
            if (reducedMotion) {
              if (dirty) renderFrame(STATIC_T, 0, true);
              dirty = false;
              return;
            }
            if (!raf && canRun()) {
              lastFrame = 0;
              lastNow = performance.now();
              raf = requestAnimationFrame(tick);
            }
          };

          repaintRef.current = () => {
            if (disposed) return;
            if (reducedMotion) {
              renderFrame(STATIC_T, 0, true);
            } else {
              dirty = true;
              if (!raf && canRun()) start();
            }
          };

          // Web fonts may not be ready on the first paint: redraw signs once they settle.
          if (typeof document !== "undefined" && document.fonts?.ready) {
            const timeout = new Promise<void>((resolve) => {
              window.setTimeout(resolve, 1200);
            });
            void Promise.race([document.fonts.ready, timeout]).then(() => {
              if (disposed) return;
              redrawAllLabels();
              if (reducedMotion) renderFrame(STATIC_T, 0, true);
              else dirty = true;
            });
          }

          applySize();
          if (reducedMotion) {
            renderFrame(STATIC_T, 0, true);
          } else {
            lastNow = performance.now();
            renderFrame(0, 0.016, true);
          }
          dirty = false;
          start();

          cleanupScene = () => {
            stop();
            if (clockTimer) window.clearInterval(clockTimer);
            if (resizeRaf) cancelAnimationFrame(resizeRaf);
            repaintRef.current = null;
            apiRef.current = null;
            intersectionObserver?.disconnect();
            resizeObserver?.disconnect();
            for (const item of listened) {
              item.target.removeEventListener(item.type, item.fn, item.opts);
            }
            listened.length = 0;
          };

          cleanup = () => {
            cleanupScene();
            scene.traverse((object) => {
              const withGeometry = object as Three.Mesh;
              if (withGeometry.geometry) withGeometry.geometry.dispose();
              const material = withGeometry.material as
                | Three.Material
                | Three.Material[]
                | undefined;
              if (Array.isArray(material)) material.forEach((item) => item.dispose());
              else material?.dispose();
            });
            textures.forEach((texture) => texture.dispose());
            Object.values(shared).forEach((geometry) => geometry.dispose());
            renderer.dispose();
          };
        } catch {
          cleanupScene();
          fail();
          try {
            renderer.dispose();
          } catch {
            // renderer was already broken
          }
          return;
        }
      })();
    };

    let cancelDeferred = () => {};
    if (typeof window.requestIdleCallback === "function") {
      const idleId = window.requestIdleCallback(startInit, { timeout: 600 });
      cancelDeferred = () => window.cancelIdleCallback(idleId);
    } else {
      const timerId = window.setTimeout(startInit, 350);
      cancelDeferred = () => window.clearTimeout(timerId);
    }

    return () => {
      disposed = true;
      cancelDeferred();
      cleanup();
    };
  }, []);

  const signalHex = STAGE_COLORS[props.state] ?? STAGE_COLORS.UNKNOWN;

  return (
    <div
      ref={wrapRef}
      className={`trip-stage${interacted ? " is-dragged" : ""}${dragging ? " is-dragging" : ""}${
        ready ? " is-ready" : ""
      }`}
      data-state={props.state}
      data-ready={ready ? "true" : "false"}
      data-failed={failed ? "true" : "false"}
      data-interacted={interacted ? "true" : "false"}
      style={{ "--signal": signalHex } as CSSProperties}
      role="application"
      aria-label="Change Station 3D view"
      tabIndex={0}
    >
      <div className="trip-stage__fallback" aria-hidden="true">
        <svg viewBox="0 0 800 360" preserveAspectRatio="xMidYMid slice" focusable="false">
          <defs>
            <linearGradient id="trip-stage-sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#040912" />
              <stop offset="55%" stopColor="#0a1729" />
              <stop offset="100%" stopColor="#10223a" />
            </linearGradient>
            <radialGradient id="trip-stage-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--signal)" stopOpacity="0.65" />
              <stop offset="100%" stopColor="var(--signal)" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="trip-stage-warm" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#ffb45e" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#ffb45e" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="trip-stage-horizon" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffb45e" stopOpacity="0" />
              <stop offset="100%" stopColor="#ffb45e" stopOpacity="0.14" />
            </linearGradient>
          </defs>
          <rect width="800" height="360" fill="url(#trip-stage-sky)" />
          <rect y="150" width="800" height="66" fill="url(#trip-stage-horizon)" />
          <g fill="#0c1626">
            <rect x="8" y="128" width="34" height="62" />
            <rect x="48" y="112" width="22" height="78" />
            <rect x="76" y="138" width="38" height="52" />
            <rect x="226" y="124" width="26" height="66" />
            <rect x="258" y="142" width="44" height="48" />
            <rect x="528" y="132" width="30" height="58" />
            <rect x="566" y="118" width="18" height="72" />
            <rect x="742" y="126" width="40" height="64" />
            <rect x="712" y="146" width="24" height="44" />
          </g>
          <g fill="#e7b46c" opacity="0.6">
            <rect x="16" y="140" width="4" height="6" />
            <rect x="26" y="154" width="4" height="6" />
            <rect x="54" y="124" width="4" height="6" />
            <rect x="84" y="148" width="4" height="6" />
            <rect x="98" y="162" width="4" height="6" />
            <rect x="268" y="152" width="4" height="6" />
            <rect x="282" y="164" width="4" height="6" />
            <rect x="538" y="144" width="4" height="6" />
            <rect x="572" y="132" width="4" height="6" />
            <rect x="752" y="140" width="4" height="6" />
          </g>
          <rect x="0" y="188" width="800" height="172" fill="#0a1220" />
          <ellipse cx="400" cy="190" rx="360" ry="26" fill="url(#trip-stage-warm)" opacity="0.5" />

          <g>
            <rect x="30" y="106" width="168" height="84" fill="#232b3a" />
            <rect x="24" y="184" width="180" height="8" fill="#3d516a" />
            <polygon points="24,106 204,106 186,84 42,84" fill="#0d1624" />
            <rect x="112" y="42" width="36" height="128" fill="#2c3444" />
            <rect x="108" y="36" width="44" height="8" fill="#3d516a" />
            <polygon points="112,36 148,36 138,22 122,22" fill="#0d1624" />
            <rect x="130" y="10" width="3" height="14" fill="#3d516a" />
            <circle cx="130" cy="62" r="13" fill="#0d1624" stroke="#c79a5c" strokeWidth="3" />
            <path d="M130 62 L130 53 M130 62 L137 65" stroke="#ffe4b6" strokeWidth="2.2" strokeLinecap="round" fill="none" />
            <rect x="104" y="82" width="52" height="9" fill="#3d516a" />
            <rect x="106" y="83" width="48" height="7" fill="#d9a45a" opacity="0.55" />
            <g fill="#ffbf72" opacity="0.9">
              <rect x="44" y="126" width="10" height="18" rx="5" />
              <rect x="66" y="126" width="10" height="18" rx="5" />
              <rect x="88" y="126" width="10" height="18" rx="5" />
              <rect x="166" y="126" width="10" height="18" rx="5" />
              <rect x="182" y="126" width="10" height="18" rx="5" />
              <rect x="46" y="94" width="9" height="13" rx="4" />
              <rect x="168" y="94" width="9" height="13" rx="4" />
            </g>
            <rect x="114" y="128" width="32" height="56" fill="#0a1420" />
            <rect x="118" y="132" width="24" height="10" fill="#ffbf72" opacity="0.74" />
          </g>

          <g>
            <rect x="198" y="120" width="330" height="10" fill="#2a3648" />
            <rect x="198" y="136" width="330" height="5" fill="#1a2536" />
            <g stroke="#2a3648" strokeWidth="3" fill="none">
              <path d="M200 120 L216 104 L232 120 L248 104 L264 120 L280 104 L296 120 L312 104 L328 120 L344 104 L360 120 L376 104 L392 120 L408 104 L424 120 L440 104 L456 120 L472 104 L488 120 L504 104 L520 120" />
            </g>
            <g fill="#2a3648">
              <rect x="206" y="136" width="6" height="112" />
              <rect x="330" y="136" width="6" height="112" />
              <rect x="452" y="136" width="6" height="112" />
              <rect x="514" y="136" width="6" height="112" />
            </g>
            <rect x="198" y="104" width="332" height="5" fill="#0d1624" />
            <g fill="#ffc47c" opacity="0.85">
              <rect x="220" y="125" width="20" height="7" />
              <rect x="252" y="125" width="20" height="7" />
              <rect x="284" y="125" width="20" height="7" />
              <rect x="316" y="125" width="20" height="7" />
              <rect x="348" y="125" width="20" height="7" />
              <rect x="380" y="125" width="20" height="7" />
              <rect x="412" y="125" width="20" height="7" />
              <rect x="444" y="125" width="20" height="7" />
              <rect x="476" y="125" width="20" height="7" />
            </g>
          </g>

          <g stroke="#2c3b50" strokeWidth="3" fill="none" strokeLinecap="round">
            <path d="M276 54 L276 262" />
            <path d="M276 68 L322 74" />
            <path d="M598 48 L598 268" />
            <path d="M598 62 L554 68" />
            <path d="M0 64 Q300 92 800 60" strokeWidth="1.4" />
            <path d="M0 80 Q300 104 800 76" strokeWidth="1.4" />
            <path d="M0 86 Q300 110 800 82" strokeWidth="2" stroke="#1f2c40" />
          </g>
          <g stroke="#1b2638" strokeWidth="2.2" fill="none">
            <path d="M0 190 L800 190" />
            <path d="M0 216 L800 208" />
            <path d="M0 262 L800 250" />
            <path d="M0 300 L800 286" />
          </g>

          <g>
            <polygon points="268,192 548,184 566,214 250,224" fill="#243449" />
            <polygon points="252,220 564,210 566,218 250,228" fill="#b88947" opacity="0.7" />
            <polygon points="272,184 548,177 548,184 268,192" fill="#3d516a" opacity="0.7" />
            <rect x="290" y="166" width="180" height="7" fill="#0d1624" />
            <path d="M292 166 L296 148 L464 146 L468 166 Z" fill="#131f30" />
            <path d="M292 166 L380 136 L468 166" fill="none" stroke="#3d516a" strokeWidth="2.5" />
            <rect x="300" y="166" width="5" height="26" fill="#2a3648" />
            <rect x="360" y="164" width="5" height="28" fill="#2a3648" />
            <rect x="440" y="162" width="5" height="30" fill="#3d516a" />
            <ellipse cx="330" cy="196" rx="40" ry="8" fill="url(#trip-stage-warm)" />
            <ellipse cx="430" cy="196" rx="40" ry="8" fill="url(#trip-stage-warm)" />
          </g>

          <g>
            <path d="M300 128 L530 122 Q548 122 554 136 L556 152 L300 156 Z" fill="#2c476b" />
            <path d="M300 128 L530 122 Q544 122 550 130 L300 136 Z" fill="#0c1420" />
            <rect x="310" y="139" width="16" height="10" fill="#ffd49a" opacity="0.92" />
            <rect x="334" y="139" width="16" height="10" fill="#ffd49a" opacity="0.92" />
            <rect x="358" y="139" width="16" height="10" fill="#b98a52" opacity="0.9" />
            <rect x="382" y="139" width="16" height="10" fill="#ffd49a" opacity="0.92" />
            <rect x="406" y="138" width="16" height="10" fill="#ffd49a" opacity="0.92" />
            <rect x="430" y="138" width="16" height="10" fill="#ffd49a" opacity="0.92" />
            <rect x="454" y="138" width="16" height="10" fill="#ffd49a" opacity="0.92" />
            <rect x="478" y="137" width="16" height="10" fill="#0a1220" />
            <rect x="502" y="137" width="16" height="10" fill="#ffd49a" opacity="0.92" />
            <rect x="300" y="151" width="256" height="3" fill="#9a7640" opacity="0.85" />
            <rect x="330" y="156" width="176" height="8" fill="#05090f" />
            <g fill="#05090f">
              <rect x="344" y="160" width="30" height="8" />
              <rect x="430" y="160" width="30" height="8" />
            </g>
            <circle cx="550" cy="144" r="12" fill="url(#trip-stage-warm)" />
            <rect x="548" y="139" width="7" height="9" rx="2" fill="#fff1d6" />
          </g>

          <g>
            <path d="M388 246 L644 236 Q662 236 668 250 L670 266 L388 276 Z" fill="#263a5e" />
            <path d="M388 246 L644 236 Q658 236 664 244 L388 254 Z" fill="#0c1420" />
            <rect x="400" y="255" width="16" height="10" fill="#f2c784" opacity="0.9" />
            <rect x="424" y="255" width="16" height="10" fill="#f2c784" opacity="0.9" />
            <rect x="448" y="254" width="16" height="10" fill="#d2a368" opacity="0.9" />
            <rect x="472" y="254" width="16" height="10" fill="#f2c784" opacity="0.9" />
            <rect x="496" y="253" width="16" height="10" fill="#0a1220" />
            <rect x="520" y="253" width="16" height="10" fill="#f2c784" opacity="0.9" />
            <rect x="544" y="252" width="16" height="10" fill="#f2c784" opacity="0.9" />
            <rect x="568" y="252" width="16" height="10" fill="#f2c784" opacity="0.9" />
            <rect x="592" y="251" width="16" height="10" fill="#f2c784" opacity="0.9" />
            <rect x="616" y="250" width="16" height="10" fill="#f2c784" opacity="0.9" />
            <rect x="388" y="268" width="282" height="3" fill="#9a7640" opacity="0.85" />
            <rect x="408" y="276" width="190" height="8" fill="#05090f" />
            <g fill="#05090f">
              <rect x="428" y="280" width="30" height="8" />
              <rect x="520" y="280" width="30" height="8" />
            </g>
            <circle cx="666" cy="256" r="13" fill="url(#trip-stage-warm)" />
            <rect x="663" y="251" width="7" height="9" rx="2" fill="#fff1d6" />
            <g fill="#ff5a70" opacity="0.74">
              <rect x="388" y="258" width="4" height="5" />
              <rect x="388" y="266" width="4" height="5" />
            </g>
          </g>

          <g>
            <rect x="686" y="110" width="7" height="160" fill="#0c1420" />
            <rect x="678" y="264" width="23" height="8" fill="#0a121e" />
            <rect x="640" y="74" width="88" height="5" fill="#0c1420" />
            <rect x="660" y="76" width="34" height="84" rx="5" fill="#05090f" stroke="#22344c" strokeWidth="1.5" />
            <rect x="657" y="98" width="40" height="5" fill="#05090f" />
            <rect x="657" y="131" width="40" height="5" fill="#05090f" />
            <rect x="657" y="163" width="40" height="5" fill="#05090f" />
            <circle cx="677" cy="92" r="20" fill="url(#trip-stage-glow)" />
            <circle cx="677" cy="92" r="7.5" fill="var(--signal)" />
            <circle cx="677" cy="124" r="6" fill="#ffc95c" opacity="0.22" />
            <circle cx="677" cy="156" r="6" fill="#45e0a4" opacity="0.22" />
            <ellipse cx="677" cy="300" rx="74" ry="15" fill="url(#trip-stage-glow)" opacity="0.55" />
          </g>

          <g fill="#ffb45e">
            <circle cx="360" cy="150" r="3.2" opacity="0.9" />
            <circle cx="470" cy="146" r="3.2" opacity="0.9" />
          </g>
          <ellipse cx="360" cy="154" rx="26" ry="14" fill="url(#trip-stage-warm)" opacity="0.7" />
          <ellipse cx="470" cy="150" rx="26" ry="14" fill="url(#trip-stage-warm)" opacity="0.7" />
        </svg>
      </div>

      <canvas
        ref={canvasRef}
        className={`trip-stage__canvas${ready ? " trip-stage__canvas--ready" : ""}${
          failed ? " trip-stage__canvas--failed" : ""
        }`}
        aria-hidden="true"
      />

      <div className="trip-stage__scrim" aria-hidden="true" />

      <p className="trip-stage__hint" aria-hidden="true">
        {coarse
          ? "Drag to orbit \u00b7 pinch or +/\u2212 to zoom"
          : "Drag to orbit \u00b7 Ctrl/\u2318 + scroll or +/\u2212 to zoom"}
      </p>

      <div className="trip-stage__controls" role="group" aria-label="3D view controls">
        <button
          type="button"
          className="trip-stage__btn"
          aria-label="Zoom out"
          disabled={!zoomBounds.canOut}
          onClick={() => apiRef.current?.zoomOut()}
        >
          {"\u2212"}
        </button>
        <button
          type="button"
          className="trip-stage__btn"
          aria-label="Zoom in"
          disabled={!zoomBounds.canIn}
          onClick={() => apiRef.current?.zoomIn()}
        >
          +
        </button>
        <button
          type="button"
          className="trip-stage__btn trip-stage__btn--reset"
          aria-label="Reset view"
          onClick={() => apiRef.current?.reset()}
        >
          Reset view
        </button>
      </div>
    </div>
  );
}
