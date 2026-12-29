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

    float band = exp(-abs(dir.y) * 13.0);
    float downTrack = smoothstep(0.1, 1.0, -dir.z) * 0.65 + 0.35;
    col += vec3(0.34, 0.19, 0.08) * band * downTrack * 0.55;

    float m = max(dot(dir, normalize(uMoonDir)), 0.0);
    float d = 1.0 - m;
    col += uMoonColor * (exp(-320.0 * d) * 1.8 + exp(-34.0 * d) * 0.31);

    vec3 cell = floor(dir * 300.0);
    float star = step(0.9962, hash(cell));
    col += vec3(0.74, 0.84, 1.0) * star * 0.78 * smoothstep(0.04, 0.22, dir.y) * smoothstep(0.5, 0.2, length(fract(dir * 300.0) - 0.5)) * 0.55;

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const FOG_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FOG_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uSeed;
  uniform float uScale;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * noise(p);
      p = p * 2.03 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 p = vec2(vUv.x * uScale + uTime * 0.016 + uSeed, vUv.y * 2.1 - uTime * 0.004);
    float n = fbm(p);
    float band = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.58, 1.0, vUv.y));
    float edge = smoothstep(0.0, 0.2, vUv.x) * (1.0 - smoothstep(0.8, 1.0, vUv.x));
    float a = smoothstep(0.33, 0.79, n) * band * edge * uOpacity;
    gl_FragColor = vec4(uColor, a);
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

/* ---------- layout constants ---------- */

const TAU = Math.PI * 2;
const STATIC_T = 2.0;
const BURST_LIFE = 1.1;
const LENS_Y = [5.86, 5.2, 4.54] as const;
const LAMP_X = [-6.5, -1.0, 4.0] as const;
const LAMP_SCALE = [4.8, 5.1, 5.4] as const;
// Tracks sit wide of the island platform so the platform, walk path and slack
// bar stay readable from the +z camera between the two trains.
const TRACK_A_Z = -4.8;
const TRACK_B_Z = 4.8;
const PLATFORM_HALF_Z = 1.9;
const SIGNAL_X = 7.0;
const SIGNAL_Z = 2.65;
const SIGNAL_LENS_Z = 2.882;
const BASE_AZIMUTH = 0.38;
const BASE_ELEVATION = 0.6;
const WALK_DASHES = 28;
const DUST_COUNT = 150;
const BURST_COUNT = 26;
const X_AXIS = { x: 1, y: 0, z: 0 };

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

interface BoxSpec {
  w: number;
  h: number;
  d: number;
  x: number;
  y: number;
  z: number;
  color: number;
}

/**
 * "Change Station" 3D diorama for the trip page: a small architectural model
 * of the change station (island platform, two tracks, leg 1 arriving, leg 2
 * waiting or pulling away, the walk between them, the slack bar and the signal
 * gantry that carries the verdict). `three` is imported lazily at runtime; the
 * inline SVG fallback stays visible underneath and when WebGL is unavailable.
 */
export function ConnectionStage3D(props: StageInput) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tagRefs = useRef<Array<HTMLSpanElement | null>>([null, null, null, null, null]);
  const inputRef = useRef<StageInput>(props);
  inputRef.current = props;
  const repaintRef = useRef<(() => void) | null>(null);

  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [dragged, setDragged] = useState(false);
  const [dragging, setDragging] = useState(false);

  // Reduced motion renders a single frame; repaint it whenever the data changes.
  useEffect(() => {
    repaintRef.current?.();
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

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
        try {
          THREE = await import("three");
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

        try {
          renderer.toneMapping = THREE.ACESFilmicToneMapping;
          renderer.toneMappingExposure = 1.12;
          renderer.outputColorSpace = THREE.SRGBColorSpace;
          renderer.setClearColor(0x070d18, 1);

          const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
          const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
          const canParallax = !reducedMotion && finePointer && !coarsePointer;
          const canDrag = !reducedMotion && finePointer && !coarsePointer;

          const scene = new THREE.Scene();
          scene.background = new THREE.Color(0x070d18);
          scene.fog = new THREE.FogExp2(0x0b1728, 0.02);

          const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 120);

          /* ---------- shared geometries + runtime glow texture ---------- */

          const beamGeometry = new THREE.ConeGeometry(1, 1, 20, 1, true);
          beamGeometry.translate(0, -0.5, 0);
          beamGeometry.rotateX(-Math.PI / 2);

          const shared = {
            box: new THREE.BoxGeometry(1, 1, 1),
            plane: new THREE.PlaneGeometry(1, 1),
            bulb: new THREE.SphereGeometry(1, 12, 9),
            disc: new THREE.CircleGeometry(1, 28),
            beam: beamGeometry,
          };

          const textures: Three.Texture[] = [];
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

          const dummy = new THREE.Object3D();
          const tmpColor = new THREE.Color();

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

          const buildInstanced = (specs: BoxSpec[], material: Three.Material) => {
            const mesh = new THREE.InstancedMesh(shared.box, material, specs.length);
            for (let i = 0; i < specs.length; i += 1) {
              const s = specs[i];
              dummy.position.set(s.x, s.y, s.z);
              dummy.rotation.set(0, 0, 0);
              dummy.scale.set(s.w, s.h, s.d);
              dummy.updateMatrix();
              mesh.setMatrixAt(i, dummy.matrix);
              mesh.setColorAt(i, tmpColor.setHex(s.color));
            }
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
            return mesh;
          };

          /* ---------- sky + fog + lights ---------- */

          const skyMaterial = new THREE.ShaderMaterial({
            side: THREE.BackSide,
            depthWrite: false,
            fog: false,
            toneMapped: false,
            uniforms: {
              uTop: { value: new THREE.Color("#040912") },
              uHorizon: { value: new THREE.Color("#132a44") },
              uMoonDir: { value: new THREE.Vector3(0.38, 0.42, -0.82).normalize() },
              uMoonColor: { value: new THREE.Color("#cfe3ff") },
            },
            vertexShader: SKY_VERTEX,
            fragmentShader: SKY_FRAGMENT,
          });
          const sky = new THREE.Mesh(new THREE.SphereGeometry(80, 32, 20), skyMaterial);
          sky.renderOrder = -10;
          scene.add(sky);

          scene.add(new THREE.HemisphereLight(0x7da2d4, 0x0a1018, 0.7));
          const keyLight = new THREE.DirectionalLight(0x9dbbe6, 0.9);
          keyLight.position.set(-8, 12, 6);
          scene.add(keyLight);

          /* ---------- static architecture (one instanced draw) ---------- */

          const staticSpecs: BoxSpec[] = [];
          const addStatic = (
            w: number,
            h: number,
            d: number,
            x: number,
            y: number,
            z: number,
            color: number
          ) => {
            staticSpecs.push({ w, h, d, x, y, z, color });
          };

          // Base slab (top at y = 0), ballast inset, two track beds.
          addStatic(34, 0.7, 13.2, 0, -0.35, 0, 0x0b1422);
          addStatic(32.4, 0.1, 12.6, 0, -0.01, 0, 0x0e1622);
          addStatic(32.4, 0.06, 2.9, 0, 0.05, TRACK_A_Z, 0x131d2b);
          addStatic(32.4, 0.06, 2.9, 0, 0.05, TRACK_B_Z, 0x131d2b);

          // Island platform x in [-9, 8], top at y = 1.0.
          addStatic(17, 1.0, PLATFORM_HALF_Z * 2, -0.5, 0.5, 0, 0x223246);
          addStatic(16.6, 0.02, 0.24, -0.5, 1.01, 0, 0x3a5372);

          // Two benches.
          for (const bx of [-2.9, 2.1]) {
            const bz = -1.05;
            addStatic(1.3, 0.08, 0.4, bx, 1.44, bz, 0x1e2f45);
            addStatic(1.3, 0.38, 0.06, bx, 1.66, bz - 0.18, 0x1e2f45);
            addStatic(0.08, 0.42, 0.34, bx - 0.5, 1.21, bz, 0x0a121e);
            addStatic(0.08, 0.42, 0.34, bx + 0.5, 1.21, bz, 0x0a121e);
          }

          // Lamp posts (bulbs + glow sprites + light pools are added below).
          for (const lx of LAMP_X) {
            addStatic(0.08, 2.55, 0.08, lx, 2.275, 0, 0x0a121e);
            addStatic(0.07, 0.07, 0.42, lx, 3.58, 0.19, 0x0a121e);
          }

          // Station name-board totem.
          addStatic(0.07, 1.7, 0.07, -4.75, 1.85, 0.4, 0x0a121e);
          addStatic(0.07, 1.7, 0.07, -3.65, 1.85, 0.4, 0x0a121e);
          addStatic(1.36, 0.56, 0.09, -4.2, 2.38, 0.42, 0x16263a);

          // Signal gantry: post, base, top arm, head housing and visors.
          addStatic(0.28, 6.2, 0.28, SIGNAL_X, 3.1, SIGNAL_Z, 0x0c1420);
          addStatic(0.7, 0.25, 0.7, SIGNAL_X, 0.125, SIGNAL_Z, 0x0a121e);
          addStatic(2.2, 0.14, 0.16, 6.0, 6.27, SIGNAL_Z, 0x0c1420);
          addStatic(0.86, 2.0, 0.42, SIGNAL_X, 5.2, SIGNAL_Z, 0x05090f);
          for (const ly of LENS_Y) {
            addStatic(0.58, 0.06, 0.26, SIGNAL_X, ly + 0.27, SIGNAL_Z + 0.28, 0x05090f);
          }

          const architecture = buildInstanced(
            staticSpecs,
            new THREE.MeshLambertMaterial({ color: 0xffffff })
          );
          scene.add(architecture);

          /* ---------- sleepers, rails, platform edge strips ---------- */

          const SLEEPERS_PER_TRACK = 39;
          const sleeperMaterial = new THREE.MeshLambertMaterial({ color: 0x1c2635 });
          const sleepers = new THREE.InstancedMesh(
            shared.box,
            sleeperMaterial,
            SLEEPERS_PER_TRACK * 2
          );
          let sleeperIndex = 0;
          for (const trackZ of [TRACK_A_Z, TRACK_B_Z]) {
            for (let i = 0; i < SLEEPERS_PER_TRACK; i += 1) {
              dummy.position.set(-16.5 + i * 0.86, 0.09, trackZ);
              dummy.rotation.set(0, 0, 0);
              dummy.scale.set(0.24, 0.12, 2.4);
              dummy.updateMatrix();
              sleepers.setMatrixAt(sleeperIndex, dummy.matrix);
              sleeperIndex += 1;
            }
          }
          sleepers.instanceMatrix.needsUpdate = true;
          scene.add(sleepers);

          const railMaterial = new THREE.MeshStandardMaterial({
            color: 0x9db1c6,
            metalness: 0.92,
            roughness: 0.24,
            emissive: 0xffb45e,
            emissiveIntensity: 0.18,
          });
          const rails = new THREE.InstancedMesh(shared.box, railMaterial, 4);
          const railZ = [
            TRACK_A_Z - 0.72,
            TRACK_A_Z + 0.72,
            TRACK_B_Z - 0.72,
            TRACK_B_Z + 0.72,
          ];
          railZ.forEach((z, i) => {
            dummy.position.set(0, 0.17, z);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(32.9, 0.14, 0.09);
            dummy.updateMatrix();
            rails.setMatrixAt(i, dummy.matrix);
          });
          rails.instanceMatrix.needsUpdate = true;
          scene.add(rails);

          const edgeMaterial = new THREE.MeshLambertMaterial({
            color: 0xd9a54a,
            emissive: 0xd9a54a,
            emissiveIntensity: 0.55,
          });
          const edgeStrips = new THREE.InstancedMesh(shared.box, edgeMaterial, 2);
          [-(PLATFORM_HALF_Z - 0.08), PLATFORM_HALF_Z - 0.08].forEach((z, i) => {
            dummy.position.set(-0.5, 1.015, z);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(16.8, 0.03, 0.1);
            dummy.updateMatrix();
            edgeStrips.setMatrixAt(i, dummy.matrix);
          });
          edgeStrips.instanceMatrix.needsUpdate = true;
          scene.add(edgeStrips);

          /* ---------- platform lamps ---------- */

          const bulbs = new THREE.InstancedMesh(
            shared.bulb,
            new THREE.MeshBasicMaterial({ color: 0xffe0ad, toneMapped: false }),
            LAMP_X.length
          );
          LAMP_X.forEach((lx, i) => {
            dummy.position.set(lx, 3.45, 0.36);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(0.17, 0.17, 0.17);
            dummy.updateMatrix();
            bulbs.setMatrixAt(i, dummy.matrix);
          });
          bulbs.instanceMatrix.needsUpdate = true;
          scene.add(bulbs);

          const poolMaterial = new THREE.MeshBasicMaterial({
            map: glowTexture,
            color: new THREE.Color("#ffb45e"),
            transparent: true,
            opacity: 0.3,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
          });
          const lampSprites: Three.Sprite[] = [];
          LAMP_X.forEach((lx, i) => {
            const pool = new THREE.Mesh(shared.plane, poolMaterial);
            pool.rotation.x = -Math.PI / 2;
            pool.position.set(lx, 1.03, 0.36);
            pool.scale.set(4.4, 4.4, 1);
            pool.renderOrder = 1;
            scene.add(pool);

            const glow = makeGlowSprite("#ffb45e", 0.62);
            glow.position.set(lx, 3.45, 0.42);
            glow.scale.set(LAMP_SCALE[i], LAMP_SCALE[i], 1);
            scene.add(glow);
            lampSprites.push(glow);
          });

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
            const disc = new THREE.Mesh(shared.disc, material);
            disc.scale.set(0.22, 0.22, 1);
            disc.position.set(SIGNAL_X, ly, SIGNAL_LENS_Z);
            disc.renderOrder = 3;
            scene.add(disc);
          });

          const initialInput = inputRef.current;
          const initTargets = deriveStageTargets(initialInput);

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
          const wash = new THREE.Mesh(shared.plane, washMaterial);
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
          const beaconBeam = new THREE.Mesh(shared.beam, beaconMaterial);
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
          const slackBar = new THREE.Mesh(shared.plane, barMaterial);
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

          /* ---------- trains ---------- */

          interface TrainRig {
            group: Three.Group;
            headSprites: Three.SpriteMaterial[];
            beamMaterial: Three.ShaderMaterial;
            tailSprites: Three.Sprite[];
          }

          const makeTrain = (opts: {
            body: number;
            coach: number;
            glow: number;
            coachGlow: number;
            beamOpacity: number;
            withTail: boolean;
          }): TrainRig => {
            const lit: BoxSpec[] = [];
            const glow: BoxSpec[] = [];
            const roof = 0x0c1420;
            const under = 0x070d16;
            const bogie = 0x05090f;
            const stripe = 0x9a7640;
            const addLit = (
              w: number,
              h: number,
              d: number,
              x: number,
              y: number,
              z: number,
              color: number
            ) => {
              lit.push({ w, h, d, x, y, z, color });
            };
            const addGlow = (
              w: number,
              h: number,
              d: number,
              x: number,
              y: number,
              z: number,
              color: number
            ) => {
              glow.push({ w, h, d, x, y, z, color });
            };

            // Locomotive: nose at local x = 0, body extends toward -x.
            addLit(4.6, 0.3, 2.2, -2.2, 0.62, 0, under);
            addLit(2.0, 0.48, 2.1, -1.0, 0.24, 0, bogie);
            addLit(2.0, 0.48, 2.1, -3.5, 0.24, 0, bogie);
            addLit(3.8, 1.4, 2.8, -2.5, 1.47, 0, opts.body);
            addLit(0.6, 1.25, 2.56, -0.3, 1.395, 0, opts.body);
            addLit(4.2, 0.18, 2.5, -2.28, 2.26, 0, roof);
            addLit(3.6, 0.12, 0.05, -2.5, 0.98, 1.42, stripe);
            addLit(3.6, 0.12, 0.05, -2.5, 0.98, -1.42, stripe);

            addGlow(0.05, 0.42, 1.9, -0.03, 1.62, 0, opts.glow);
            for (const wx of [-0.95, -1.65, -2.35, -3.05]) {
              addGlow(0.62, 0.36, 0.05, wx, 1.52, 1.425, opts.glow);
              addGlow(0.62, 0.36, 0.05, wx, 1.52, -1.425, opts.glow);
            }
            addGlow(0.06, 0.14, 0.3, -0.02, 1.05, 0.8, 0xfff1d6);
            addGlow(0.06, 0.14, 0.3, -0.02, 1.05, -0.8, 0xfff1d6);

            // Two coaches with narrow gaps (total length 12.7).
            for (const c0 of [-4.55, -8.7]) {
              const cx = c0 - 2.0;
              addLit(4.0, 1.35, 2.8, cx, 1.445, 0, opts.coach);
              addLit(4.1, 0.28, 2.2, cx, 0.62, 0, under);
              addLit(3.9, 0.16, 2.45, cx, 2.2, 0, roof);
              addLit(1.8, 0.46, 2.1, cx - 1.3, 0.23, 0, bogie);
              addLit(1.8, 0.46, 2.1, cx + 1.3, 0.23, 0, bogie);
              addLit(3.8, 0.11, 0.05, cx, 0.98, 1.42, stripe);
              addLit(3.8, 0.11, 0.05, cx, 0.98, -1.42, stripe);
              for (const wx of [cx - 1.35, cx - 0.45, cx + 0.45, cx + 1.35]) {
                addGlow(0.56, 0.34, 0.05, wx, 1.48, 1.425, opts.coachGlow);
                addGlow(0.56, 0.34, 0.05, wx, 1.48, -1.425, opts.coachGlow);
              }
            }
            addLit(0.22, 0.55, 1.4, -4.475, 1.2, 0, under);
            addLit(0.22, 0.55, 1.4, -8.625, 1.2, 0, under);

            const group = new THREE.Group();
            group.add(
              buildInstanced(lit, new THREE.MeshLambertMaterial({ color: 0xffffff }))
            );
            group.add(
              buildInstanced(
                glow,
                new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })
              )
            );

            const headSprites: Three.SpriteMaterial[] = [];
            const core = makeGlowSprite("#fff0d0", 0.9);
            core.position.set(0.14, 1.05, 0);
            core.scale.set(1.4, 1.4, 1);
            group.add(core);
            headSprites.push(core.material as Three.SpriteMaterial);
            const haloLight = makeGlowSprite("#ffcf8a", 0.34);
            haloLight.position.set(0.2, 1.05, 0);
            haloLight.scale.set(2.8, 2.8, 1);
            group.add(haloLight);
            headSprites.push(haloLight.material as Three.SpriteMaterial);

            const beamMaterial = new THREE.ShaderMaterial({
              transparent: true,
              depthWrite: false,
              side: THREE.DoubleSide,
              blending: THREE.AdditiveBlending,
              toneMapped: false,
              uniforms: {
                uColor: { value: new THREE.Color("#ffe2b4") },
                uOpacity: { value: opts.beamOpacity },
              },
              vertexShader: BEAM_VERTEX,
              fragmentShader: BEAM_FRAGMENT,
            });
            const beam = new THREE.Mesh(shared.beam, beamMaterial);
            beam.scale.set(1.2, 1.2, 6);
            beam.rotation.y = Math.PI / 2;
            beam.position.set(0.02, 1.05, 0);
            beam.renderOrder = 3;
            group.add(beam);

            const tailSprites: Three.Sprite[] = [];
            if (opts.withTail) {
              // Rear-corner lamps, seated just outside the body sides so they
              // stay visible from the +x/+z camera.
              for (const tz of [-1.52, 1.52]) {
                const tail = makeGlowSprite("#ff4f66", 0);
                tail.position.set(-12.55, 1.15, tz);
                tail.scale.set(1.7, 1.7, 1);
                tail.visible = false;
                group.add(tail);
                tailSprites.push(tail);
              }
            }

            return { group, headSprites, beamMaterial, tailSprites };
          };

          const trainA = makeTrain({
            body: 0x2c476b,
            coach: 0x27405f,
            glow: 0xffd49a,
            coachGlow: 0xe8bd80,
            beamOpacity: 0.15,
            withTail: false,
          });
          trainA.group.position.set(initTargets.aNose, 0.24, TRACK_A_Z);
          scene.add(trainA.group);

          const trainB = makeTrain({
            body: 0x28405f,
            coach: 0x233954,
            glow: 0xf2c784,
            coachGlow: 0xd2a368,
            beamOpacity: 0.12,
            withTail: true,
          });
          trainB.group.position.set(initTargets.bNose, 0.24, TRACK_B_Z);
          scene.add(trainB.group);

          /* ---------- walk path ---------- */

          const walkDashes = new THREE.InstancedMesh(
            shared.box,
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
              flatPts[0].set(x0, 1.07, -0.95);
              flatPts[1].set(x0 + 1.0, 1.07, -0.4);
              flatPts[2].set(x1 - 1.05, 1.07, 0.4);
              flatPts[3].set(x1, 1.07, 0.95);
              flatCurve.updateArcLengths();
              return flatCurve;
            }
            const dx = x1 - x0;
            archPts[0].set(x0, 1.07, -0.95);
            archPts[1].set(x0 + dx * 0.15, 2.55, -0.88);
            archPts[2].set(x0 + dx * 0.36, 3.5, -0.45);
            archPts[3].set(x0 + dx * 0.64, 3.5, 0.45);
            archPts[4].set(x0 + dx * 0.85, 2.5, 0.88);
            archPts[5].set(x1, 1.07, 0.95);
            archCurve.updateArcLengths();
            return archCurve;
          };

          const xAxis = new THREE.Vector3(X_AXIS.x, X_AXIS.y, X_AXIS.z);
          const walkPoint = new THREE.Vector3();
          const walkTangent = new THREE.Vector3();
          const walkBright = new THREE.Color("#ffe0a8");
          const beadBase = new THREE.Color("#ffe7bc");

          const beadMaterial = new THREE.MeshBasicMaterial({ color: 0xffe7bc, toneMapped: false });
          const bead = new THREE.Mesh(shared.bulb, beadMaterial);
          bead.scale.set(0.18, 0.18, 0.18);
          bead.visible = false;
          scene.add(bead);
          const beadGlow = makeGlowSprite("#ffd391", 0.7);
          beadGlow.scale.set(2.0, 2.0, 1);
          beadGlow.visible = false;
          scene.add(beadGlow);

          /* ---------- fog layers, near mist, dust ---------- */

          const fogSpecs = [
            { z: -7, y: 5.5, w: 44, h: 16, color: "#9cb9d8", seed: 1.7, scale: 3.2, order: 2 },
            { z: -12, y: 7, w: 60, h: 22, color: "#8aabcf", seed: 8.3, scale: 4.8, order: 1 },
          ];
          const fogMats: Three.ShaderMaterial[] = fogSpecs.map((spec) => {
            const material = new THREE.ShaderMaterial({
              transparent: true,
              depthWrite: false,
              side: THREE.DoubleSide,
              toneMapped: false,
              uniforms: {
                uTime: { value: 0 },
                uColor: { value: new THREE.Color(spec.color) },
                uOpacity: { value: initTargets.fogOpacity },
                uSeed: { value: spec.seed },
                uScale: { value: spec.scale },
              },
              vertexShader: FOG_VERTEX,
              fragmentShader: FOG_FRAGMENT,
            });
            const plane = new THREE.Mesh(shared.plane, material);
            plane.scale.set(spec.w, spec.h, 1);
            plane.position.set(0, spec.y, spec.z);
            plane.renderOrder = spec.order;
            scene.add(plane);
            return material;
          });

          const mist = makeGlowSprite("#9db8d8", initTargets.mistOpacity);
          mist.position.set(0, 4.2, -5.5);
          mist.scale.set(26, 9, 1);
          mist.renderOrder = 2;
          scene.add(mist);
          const mistMaterial = mist.material as Three.SpriteMaterial;

          const dustPositions = new Float32Array(DUST_COUNT * 3);
          const dustScales = new Float32Array(DUST_COUNT);
          const dustPhases = new Float32Array(DUST_COUNT);
          for (let i = 0; i < DUST_COUNT; i += 1) {
            dustPositions[i * 3] = (Math.random() - 0.5) * 34;
            dustPositions[i * 3 + 1] = 0.2 + Math.random() * 6.8;
            dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 12;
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
            i === initTargets.litLamp ? 1 : initialInput.loading ? 0.1 : 0.14
          );

          const pointer = { x: 0, y: 0, az: 0, el: 0 };
          let dragYaw = 0;
          let dragPitch = 0;
          let dragYawCur = 0;
          let dragPitchCur = 0;
          let isDragging = false;
          let lastPointerX = 0;
          let lastPointerY = 0;

          let elapsed = 0;
          let lastFrame = 0;
          let lastNow = 0;
          let inView = true;
          let viewW = 1;
          let viewH = 1;
          let portrait = false;

          let started = false;
          let lastKey = "";
          let lastState: string | null = null;
          let lastLoading = false;
          let transitionActive = false;
          let transT = 0;
          let burstActive = false;
          let burstAge = 0;

          let announcedReady = false;
          const anchors = {
            a: new THREE.Vector3(),
            b: new THREE.Vector3(),
            station: new THREE.Vector3(-4.2, 3.9, 0.4),
            slack: new THREE.Vector3(),
            walk: new THREE.Vector3(STAGE.M - 0.55, 1.77, 0.95),
          };
          const projected = new THREE.Vector3();

          const placeTag = (
            el: HTMLSpanElement | null | undefined,
            anchor: Three.Vector3,
            visible: boolean
          ) => {
            if (!el) return;
            if (!visible) {
              if (el.style.opacity !== "0") el.style.opacity = "0";
              return;
            }
            projected.copy(anchor).project(camera);
            if (projected.z > 1 || projected.z < -1) {
              if (el.style.opacity !== "0") el.style.opacity = "0";
              return;
            }
            const px = Math.max(12, Math.min(viewW - 12, (projected.x * 0.5 + 0.5) * viewW));
            const rawY = (-projected.y * 0.5 + 0.5) * viewH;
            // Keep the pill fully inside the stage (the tag is offset -40/-30px).
            const py = Math.max(36, Math.min(viewH - 22, rawY));
            el.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
            el.style.opacity = "1";
          };

          const renderFrame = (time: number, dt: number, snap: boolean) => {
            const input = inputRef.current;
            const targets = deriveStageTargets(input);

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
            let radiusBump = 0;
            if (transitionActive && !reducedMotion) {
              const t = transT;
              if (t < 1.3) {
                const up = smoothstep(0.25, 0.6, t);
                const down = 1 - smoothstep(0.62, 1.24, t);
                boost = 1 + 0.6 * Math.min(up, down);
              }
              if (t < 0.9) haloBoost = 1 + 0.22 * Math.sin(Math.PI * Math.min(1, t / 0.9));
              if (t < 1.7) {
                const down =
                  t < 0.7
                    ? 1 - Math.pow(1 - t / 0.7, 3)
                    : 1 - smoothstep(0, 1, (t - 0.7) / 1.0);
                radiusBump = -0.9 * down;
              }
            }

            /* ---- positions + scalars ---- */
            aNoseCur = damp(aNoseCur, targets.aNose, 3);
            bNoseCur = damp(bNoseCur, targets.bNose, 3);
            slackDirCur = damp(slackDirCur, targets.slackDir, 3);
            slackLenCur = damp(slackLenCur, targets.slackLen, 3);
            const barMixTarget = targets.slackVisible && targets.slackLen > 0 ? 1 : 0;
            barMixCur = damp(barMixCur, barMixTarget, 3);
            fogUncCur = damp(fogUncCur, targets.fogUnc, 3);
            walkFadeCur = damp(
              walkFadeCur,
              targets.walkVisible ? targets.walkOpacity : 0,
              3
            );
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
                  breatheTarget =
                    0.85 + 0.35 * Math.pow(0.5 + 0.5 * Math.sin(2.4 * time), 4);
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

            const haloMaterial = halo.material as Three.SpriteMaterial;
            const haloOpacityTarget = lit >= 0 ? 0.9 * Math.max(0, breatheCur) : 0;
            haloOpacityCur = damp(haloOpacityCur, haloOpacityTarget, 4);
            if (lit >= 0) {
              haloYCur = damp(haloYCur, LENS_Y[lit], 4);
            }
            halo.position.y = haloYCur;
            halo.scale.setScalar(2.4 * haloBoost * (0.92 + 0.1 * breatheCur));
            halo.scale.z = 1;
            haloMaterial.opacity = haloOpacityCur;
            haloMaterial.color.copy(stateColorCur);

            washMaterial.color.copy(stateColorCur);
            washMaterial.opacity = 0.15 * (0.9 + 0.1 * breatheCur) * (silent ? 0.35 : 1);

            /* ---- beacon ---- */
            beaconMaterial.uniforms.uOpacity.value = 0.2 * atRiskMixCur;
            beacon.rotation.y = reducedMotion ? 0.85 : time * (TAU / 1.5);
            beacon.visible = atRiskMixCur > 0.4;

            /* ---- trains ---- */
            trainA.group.position.x = aNoseCur;
            trainB.group.position.x = bNoseCur;
            for (const sprite of trainB.tailSprites) {
              sprite.visible = tailMixCur > 0.01;
              (sprite.material as Three.SpriteMaterial).opacity = 0.95 * tailMixCur;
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
              walkCurve.getPointAt(0.5, anchors.walk);
              anchors.walk.y += 0.7;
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
              anchors.slack.set(outer, 1.5, 1.1);
            }

            /* ---- lamp breathing + fog + dust ---- */
            lampSprites.forEach((sprite, i) => {
              const material = sprite.material as Three.SpriteMaterial;
              const breath = 0.55 + 0.08 * Math.sin(time * 1.3 + i * 1.7);
              material.opacity = breath;
              const scale = LAMP_SCALE[i] * (0.96 + 0.05 * Math.sin(time * 1.1 + i * 2.1));
              sprite.scale.set(scale, scale, 1);
            });

            const fogOpacityCur = 0.26 + 0.22 * fogUncCur;
            const mistOpacityCur = 0.1 + 0.1 * fogUncCur;
            fogMats[0].uniforms.uTime.value = time;
            fogMats[1].uniforms.uTime.value = time;
            fogMats[0].uniforms.uOpacity.value =
              fogOpacityCur * (0.96 + 0.04 * Math.sin(time * 0.13 + 1.2));
            fogMats[1].uniforms.uOpacity.value =
              fogOpacityCur * (0.96 + 0.04 * Math.sin(time * 0.085 + 4.1));
            mistMaterial.opacity = mistOpacityCur;
            mist.position.x = reducedMotion ? 0 : Math.sin(time * 0.07) * 3.0;
            mist.position.y = 4.2 + (reducedMotion ? 0 : Math.cos(time * 0.05) * 0.4);
            dustMaterial.uniforms.uTime.value = time;

            /* ---- camera ---- */
            const drift = !reducedMotion;
            const idleAz = drift ? 0.09 * Math.sin(0.11 * time) : 0;
            const idleEl = drift ? 0.02 * Math.sin(0.083 * time) : 0;
            const idleRad = drift ? 0.5 * Math.sin(0.07 * time) : 0;
            const idleTy = drift ? 0.06 * Math.sin(0.09 * time) : 0;

            if (canParallax) {
              pointer.az = damp(pointer.az, pointer.x * 0.1, 3);
              pointer.el = damp(pointer.el, pointer.y * 0.035, 3);
            } else {
              pointer.az = 0;
              pointer.el = 0;
            }
            if (canDrag) {
              if (isDragging) {
                dragYawCur = dragYaw;
                dragPitchCur = dragPitch;
              } else {
                dragYawCur = damp(dragYawCur, 0, 1.2);
                dragPitchCur = damp(dragPitchCur, 0, 1.2);
                dragYaw = dragYawCur;
                dragPitch = dragPitchCur;
              }
            }

            const targetX = portrait ? 0.2 : STAGE.M;
            const targetY = 2.0 + idleTy;
            const targetZ = 0.2;
            const baseRadius = portrait ? 23 : 17.5;
            const azimuth = BASE_AZIMUTH + idleAz + pointer.az + dragYawCur;
            const elevation = BASE_ELEVATION + idleEl + pointer.el + dragPitchCur;
            const radius = baseRadius + idleRad + radiusBump;
            const cosEl = Math.cos(elevation);
            camera.position.set(
              targetX + radius * cosEl * Math.sin(azimuth),
              targetY + radius * Math.sin(elevation),
              targetZ + radius * cosEl * Math.cos(azimuth)
            );
            camera.lookAt(targetX, targetY, targetZ);

            /* ---- labels anchors ---- */
            anchors.a.set(aNoseCur - 2.2, 3.15, TRACK_A_Z);
            anchors.b.set(bNoseCur - 2.2, 3.15, TRACK_B_Z);
            anchors.station.set(-4.2, 3.15, 0.4);

            renderer.render(scene, camera);

            placeTag(tagRefs.current[0], anchors.a, true);
            placeTag(tagRefs.current[1], anchors.b, true);
            placeTag(tagRefs.current[2], anchors.station, true);
            placeTag(tagRefs.current[3], anchors.slack, targets.slackVisible);
            placeTag(
              tagRefs.current[4],
              anchors.walk,
              targets.walkVisible && walkCurve != null
            );

            if (!announcedReady) {
              announcedReady = true;
              setFailed(false);
              setReady(true);
            }
          };

          /* ---- resize ---- */

          let lastWidth = 0;
          let lastHeight = 0;
          let lastDpr = 0;
          const resize = () => {
            const rect = canvas.getBoundingClientRect();
            const width = Math.max(1, Math.round(rect.width));
            const height = Math.max(1, Math.round(rect.height));
            const dpr = Math.min(
              window.devicePixelRatio || 1,
              coarsePointer ? 1 : window.innerWidth > 1800 ? 1.25 : 1.5
            );
            if (width === lastWidth && height === lastHeight && dpr === lastDpr) return;
            lastWidth = width;
            lastHeight = height;
            lastDpr = dpr;
            viewW = width;
            viewH = height;
            renderer.setPixelRatio(dpr);
            renderer.setSize(width, height, false);
            camera.aspect = width / height;
            if (!portrait && camera.aspect < 0.8) portrait = true;
            else if (portrait && camera.aspect > 0.86) portrait = false;
            camera.fov = portrait ? 40 : 30;
            camera.updateProjectionMatrix();
            dustMaterial.uniforms.uPixelRatio.value = dpr;
            burstMaterial.uniforms.uPixelRatio.value = dpr;
            renderFrame(reducedMotion ? STATIC_T : elapsed, 0, reducedMotion);
          };

          if (reducedMotion) {
            repaintRef.current = () => renderFrame(STATIC_T, 0, true);
          }

          let resizeRaf = 0;
          const scheduleResize = () => {
            if (resizeRaf) return;
            resizeRaf = requestAnimationFrame(() => {
              resizeRaf = 0;
              resize();
            });
          };

          /* ---- loop ---- */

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
            const delta = lastNow ? Math.min(0.05, (now - lastNow) / 1000) : 0.016;
            lastFrame = now;
            lastNow = now;
            elapsed += delta;
            renderFrame(elapsed, delta, false);
          };

          const start = () => {
            if (reducedMotion) {
              renderFrame(STATIC_T, 0, true);
              return;
            }
            if (!raf && canRun()) {
              lastFrame = 0;
              lastNow = performance.now();
              raf = requestAnimationFrame(tick);
            }
          };

          /* ---- events ---- */

          const onVisibilityChange = () => {
            if (document.hidden) stop();
            else start();
          };

          const onPointerMove = (event: PointerEvent) => {
            pointer.x = Math.max(
              -1,
              Math.min(1, (event.clientX / Math.max(1, window.innerWidth) - 0.5) * 2)
            );
            pointer.y = Math.max(
              -1,
              Math.min(1, (event.clientY / Math.max(1, window.innerHeight) - 0.5) * 2)
            );
          };

          const onPointerDown = (event: PointerEvent) => {
            if (event.button !== 0) return;
            isDragging = true;
            lastPointerX = event.clientX;
            lastPointerY = event.clientY;
            dragYaw = dragYawCur;
            dragPitch = dragPitchCur;
            try {
              canvas.setPointerCapture(event.pointerId);
            } catch {
              // pointer capture is best-effort
            }
            setDragged(true);
            setDragging(true);
          };

          const onDragMove = (event: PointerEvent) => {
            if (!isDragging) return;
            const dx = event.clientX - lastPointerX;
            const dy = event.clientY - lastPointerY;
            lastPointerX = event.clientX;
            lastPointerY = event.clientY;
            dragYaw = Math.max(-0.32, Math.min(0.32, dragYaw - dx * 0.0035));
            dragPitch = Math.max(-0.1, Math.min(0.14, dragPitch + dy * 0.002));
          };

          const endDrag = (event: PointerEvent) => {
            if (!isDragging) return;
            isDragging = false;
            try {
              if (canvas.hasPointerCapture(event.pointerId)) {
                canvas.releasePointerCapture(event.pointerId);
              }
            } catch {
              // ignore
            }
            setDragging(false);
          };

          const onContextLost = (event: Event) => {
            event.preventDefault();
            stop();
            fail();
          };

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

          const resizeObserver =
            typeof ResizeObserver !== "undefined"
              ? new ResizeObserver(() => scheduleResize())
              : null;
          resizeObserver?.observe(canvas);
          window.addEventListener("resize", scheduleResize);
          document.addEventListener("visibilitychange", onVisibilityChange);
          if (canParallax) window.addEventListener("pointermove", onPointerMove, { passive: true });
          if (canDrag) {
            canvas.addEventListener("pointerdown", onPointerDown);
            canvas.addEventListener("pointermove", onDragMove);
            canvas.addEventListener("pointerup", endDrag);
            canvas.addEventListener("pointercancel", endDrag);
            canvas.addEventListener("lostpointercapture", endDrag);
          }
          canvas.addEventListener("webglcontextlost", onContextLost, false);

          resize();
          start();

          cleanup = () => {
            stop();
            repaintRef.current = null;
            if (resizeRaf) cancelAnimationFrame(resizeRaf);
            intersectionObserver?.disconnect();
            resizeObserver?.disconnect();
            window.removeEventListener("resize", scheduleResize);
            window.removeEventListener("pointermove", onPointerMove);
            document.removeEventListener("visibilitychange", onVisibilityChange);
            if (canDrag) {
              canvas.removeEventListener("pointerdown", onPointerDown);
              canvas.removeEventListener("pointermove", onDragMove);
              canvas.removeEventListener("pointerup", endDrag);
              canvas.removeEventListener("pointercancel", endDrag);
              canvas.removeEventListener("lostpointercapture", endDrag);
            }
            canvas.removeEventListener("webglcontextlost", onContextLost);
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
            (Object.values(shared) as Three.BufferGeometry[]).forEach((geometry) =>
              geometry.dispose()
            );
            renderer.dispose();
          };
        } catch {
          fail();
          try {
            renderer.dispose();
          } catch {
            // renderer was already broken
          }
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
      className={`trip-stage${dragged ? " is-dragged" : ""}${dragging ? " is-dragging" : ""}`}
      data-state={props.state}
      data-ready={ready ? "true" : "false"}
      data-failed={failed ? "true" : "false"}
      style={{ "--signal": signalHex } as CSSProperties}
      aria-hidden="true"
    >
      <div className="trip-stage__fallback" aria-hidden="true">
        <svg viewBox="0 0 800 360" preserveAspectRatio="xMidYMid slice" focusable="false">
          <defs>
            <linearGradient id="trip-stage-sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#050a13" />
              <stop offset="55%" stopColor="#0a1526" />
              <stop offset="100%" stopColor="#0d1b2f" />
            </linearGradient>
            <radialGradient id="trip-stage-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--signal)" stopOpacity="0.6" />
              <stop offset="100%" stopColor="var(--signal)" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="trip-stage-warm" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#ffb45e" stopOpacity="0.5" />
              <stop offset="100%" stopColor="#ffb45e" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="800" height="360" fill="url(#trip-stage-sky)" />
          <rect x="0" y="150" width="800" height="46" fill="#9cb9d8" opacity="0.07" />
          <g stroke="#3d5a7c" strokeWidth="2" fill="none" strokeLinecap="round">
            <path d="M0 142 L400 184 L800 142" />
            <path d="M0 156 L400 188 L800 156" />
          </g>
          <g stroke="#3d5a7c" strokeWidth="2.6" fill="none" strokeLinecap="round">
            <path d="M0 318 L400 198 L800 318" />
            <path d="M0 342 L400 202 L800 342" />
          </g>
          <path d="M250 196 L550 196 L720 258 L80 258 Z" fill="#223246" />
          <path d="M250 196 L550 196 L556 203 L244 203 Z" fill="#b88947" opacity="0.7" />
          <path d="M244 252 L712 252 L720 258 L80 258 Z" fill="#b88947" opacity="0.7" />
          <path d="M300 224 L500 224 L520 232 L280 232 Z" fill="#33485f" opacity="0.8" />
          <ellipse cx="210" cy="222" rx="52" ry="14" fill="url(#trip-stage-warm)" />
          <ellipse cx="480" cy="240" rx="64" ry="17" fill="url(#trip-stage-warm)" />
          <g>
            <rect x="252" y="152" width="124" height="30" rx="4" fill="#2c476b" />
            <rect x="364" y="158" width="24" height="22" rx="3" fill="#35547d" />
            <rect x="268" y="160" width="12" height="9" rx="1.5" fill="#ffd49a" opacity="0.85" />
            <rect x="286" y="160" width="12" height="9" rx="1.5" fill="#ffd49a" opacity="0.85" />
            <rect x="304" y="160" width="12" height="9" rx="1.5" fill="#ffd49a" opacity="0.85" />
            <rect x="322" y="160" width="12" height="9" rx="1.5" fill="#ffd49a" opacity="0.85" />
            <rect x="252" y="178" width="124" height="4" fill="#0a1220" />
          </g>
          <g>
            <rect x="436" y="232" width="150" height="36" rx="5" fill="#28405f" />
            <rect x="574" y="239" width="30" height="26" rx="3" fill="#2f4a6d" />
            <rect x="454" y="241" width="14" height="10" rx="1.5" fill="#f2c784" opacity="0.85" />
            <rect x="476" y="241" width="14" height="10" rx="1.5" fill="#f2c784" opacity="0.85" />
            <rect x="498" y="241" width="14" height="10" rx="1.5" fill="#f2c784" opacity="0.85" />
            <rect x="520" y="241" width="14" height="10" rx="1.5" fill="#f2c784" opacity="0.85" />
            <rect x="436" y="263" width="150" height="5" fill="#0a1220" />
          </g>
          <g>
            <rect x="676" y="128" width="7" height="176" fill="#0c1420" />
            <rect x="626" y="88" width="72" height="5" fill="#0c1420" />
            <rect x="650" y="90" width="34" height="80" rx="5" fill="#05090f" stroke="#22344c" strokeWidth="1.5" />
            <circle cx="667" cy="106" r="22" fill="url(#trip-stage-glow)" />
            <circle cx="667" cy="106" r="8" fill="var(--signal)" />
            <circle cx="667" cy="127" r="6" fill="#ffc95c" opacity="0.22" />
            <circle cx="667" cy="146" r="6" fill="#45e0a4" opacity="0.22" />
            <ellipse cx="667" cy="306" rx="70" ry="16" fill="url(#trip-stage-glow)" opacity="0.6" />
          </g>
        </svg>
      </div>

      <canvas
        ref={canvasRef}
        className={`trip-stage__canvas${ready ? " trip-stage__canvas--ready" : ""}${
          failed ? " trip-stage__canvas--failed" : ""
        }`}
        aria-hidden="true"
      />

      <div className="trip-stage__labels" aria-hidden="true">
        <span
          className="trip-stage__tag"
          ref={(el) => {
            tagRefs.current[0] = el;
          }}
        >
          {props.leg1TrainNo}
        </span>
        <span
          className="trip-stage__tag"
          ref={(el) => {
            tagRefs.current[1] = el;
          }}
        >
          {props.leg2TrainNo}
        </span>
        <span
          className="trip-stage__tag"
          ref={(el) => {
            tagRefs.current[2] = el;
          }}
        >
          {props.stationCode}
          {props.platformChip && (
            <span className="trip-stage__tag-chip"> {props.platformChip}</span>
          )}
        </span>
        {props.slackText && (
          <span
            className="trip-stage__tag trip-stage__tag--slack"
            ref={(el) => {
              tagRefs.current[3] = el;
            }}
          >
            {props.slackText}
          </span>
        )}
        {props.walkText && (
          <span
            className="trip-stage__tag trip-stage__tag--walk"
            ref={(el) => {
              tagRefs.current[4] = el;
            }}
          >
            {props.walkText}
          </span>
        )}
      </div>

      <div className="trip-stage__scrim" aria-hidden="true" />
      <p className="trip-stage__hint" aria-hidden="true">
        Drag to look around
      </p>
    </div>
  );
}
