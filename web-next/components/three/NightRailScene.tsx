"use client";

import { useEffect, useRef } from "react";
import type * as Three from "three";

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

    // Warm sodium haze sitting on the horizon, strongest down the track (-z).
    float band = exp(-abs(dir.y) * 13.0);
    float downTrack = smoothstep(0.1, 1.0, -dir.z) * 0.65 + 0.35;
    col += vec3(0.34, 0.19, 0.08) * band * downTrack * 0.55;

    // Moon: m^320 and m^36 approximated around m = 1 with two cheap exponentials.
    float m = max(dot(dir, normalize(uMoonDir)), 0.0);
    float d = 1.0 - m;
    col += uMoonColor * (exp(-320.0 * d) * 1.8 + exp(-34.0 * d) * 0.31);

    // Sparse stars, only above the haze.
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
    p.x += sin(uTime * 0.07 + aPhase) * 1.4;
    p.y += cos(uTime * 0.05 + aPhase * 1.3) * 0.55;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = uSize * aScale * uPixelRatio * (42.0 / max(1.0, -mv.z));
    gl_PointSize = clamp(size, 1.0, 14.0);
    vAlpha = 0.3 + 0.24 * sin(uTime * 0.22 + aPhase);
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

const BEAM_VERTEX = /* glsl */ `
  uniform float uHalf;
  varying float vAlong;
  void main() {
    vAlong = clamp((position.y + uHalf) / (uHalf * 2.0), 0.0, 1.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BEAM_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlong;

  void main() {
    // Bright at the lamp (vAlong 1) and fading away down the beam (vAlong 0).
    float a = pow(vAlong, 1.8) * uOpacity;
    gl_FragColor = vec4(uColor, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/* ---------- spec ---------- */

const FOG_LAYERS = [
  { z: -18, y: 3.6, x: 0, w: 94, h: 34, color: "#9cb9d8", opacity: 0.47, seed: 1.7, scale: 3.2, tilt: -0.02 },
  { z: -62, y: 5.8, x: 7, w: 132, h: 50, color: "#8aabcf", opacity: 0.48, seed: 8.3, scale: 4.8, tilt: -0.015 },
] as const;

const LAMP_Z = [8, -6, -22, -42, -66] as const;
const PLATFORM_COLUMN_Z = [12, 2, -8, -18] as const;
const DUST_COUNT = 460;
const TAU = Math.PI * 2;
const SIGNAL_COLORS = ["#ff5a70", "#ffc95c", "#45e0a4"] as const; // red, amber, green
const SIGNAL_PERIOD = 21;
const TRAIN_CYCLE = 34;
const DWELL_Z = -16;
const STILL_TIME = 16; // reduced-motion frame: train at the platform, signal red
const BEAM_BASE_OPACITY = 0.21;
const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/**
 * Full-bleed Three.js night railway for the landing hero: receding rails and
 * sleepers, a lamp-lit platform, a signal gantry, two box-stylised trains and
 * drifting shader fog. `three` is imported at runtime so the static export and
 * SSR never touch WebGL; failures leave the CSS fallback gradient visible.
 */
export function NightRailScene() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let disposed = false;
    let cleanup = () => {};

    const hideCanvas = () => {
      canvas.classList.remove("night-rail__canvas--ready");
      canvas.classList.add("night-rail__canvas--failed");
    };

    const startInit = () => {
      if (disposed) return;
      void (async () => {
      let THREE: typeof import("three");
      try {
        THREE = await import("three");
      } catch {
        hideCanvas();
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
        hideCanvas();
        return;
      }

      try {
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.12;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.setClearColor(0x070d18, 1);

        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const canParallax =
          !reducedMotion && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0x070d18);
        scene.fog = new THREE.FogExp2(0x0b1728, 0.0165);

        const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 800);
        const baseCam = { x: -1.3, y: 2.05, z: 10.8 };
        const baseTarget = { x: -2.0, y: 2.0, z: -36 };

        const shared = {
          box: new THREE.BoxGeometry(1, 1, 1),
          bulb: new THREE.SphereGeometry(1, 10, 8),
          pole: new THREE.CylinderGeometry(1, 1, 1, 8),
          signalDisc: new THREE.CircleGeometry(1, 20),
          glowPlane: new THREE.PlaneGeometry(1, 1),
        };

        const textures: Three.Texture[] = [];

        /* ---------- runtime glow texture ---------- */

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

        const addGlowSprite = (
          parent: Three.Object3D,
          color: string,
          scale: number,
          x: number,
          y: number,
          z: number,
          opacity = 0.8
        ) => {
          const material = new THREE.SpriteMaterial({
            map: glowTexture,
            color: new THREE.Color(color),
            transparent: true,
            opacity,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
          });
          const sprite = new THREE.Sprite(material);
          sprite.position.set(x, y, z);
          sprite.scale.set(scale, scale, 1);
          parent.add(sprite);
          return sprite;
        };

        const addBox = (
          parent: Three.Object3D,
          material: Three.Material,
          w: number,
          h: number,
          d: number,
          x: number,
          y: number,
          z: number
        ) => {
          const mesh = new THREE.Mesh(shared.box, material);
          mesh.scale.set(w, h, d);
          mesh.position.set(x, y, z);
          parent.add(mesh);
          return mesh;
        };

        /* ---------- sky ---------- */

        const skyMaterial = new THREE.ShaderMaterial({
          side: THREE.BackSide,
          depthWrite: false,
          fog: false,
          toneMapped: false,
          uniforms: {
            uTop: { value: new THREE.Color("#040912") },
            uHorizon: { value: new THREE.Color("#132a44") },
            uMoonDir: { value: new THREE.Vector3(0.42, 0.34, -0.84).normalize() },
            uMoonColor: { value: new THREE.Color("#cfe3ff") },
          },
          vertexShader: SKY_VERTEX,
          fragmentShader: SKY_FRAGMENT,
        });
        const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 20), skyMaterial);
        sky.renderOrder = -10;
        scene.add(sky);

        /* ---------- lighting ---------- */

        scene.add(new THREE.HemisphereLight(0x7da2d4, 0x0a1018, 0.62));
        const moonLight = new THREE.DirectionalLight(0x9dbbe6, 0.65);
        moonLight.position.set(-26, 40, -20);
        scene.add(moonLight);

        /* ---------- ground, rails, sleepers ---------- */

        const ballast = new THREE.Mesh(
          new THREE.PlaneGeometry(90, 520),
          new THREE.MeshLambertMaterial({ color: 0x0e1622 })
        );
        ballast.rotation.x = -Math.PI / 2;
        ballast.position.set(0, -0.02, -190);
        scene.add(ballast);

        const trackBed = new THREE.Mesh(
          new THREE.PlaneGeometry(8.4, 500),
          new THREE.MeshLambertMaterial({ color: 0x131d2b })
        );
        trackBed.rotation.x = -Math.PI / 2;
        trackBed.position.set(2.2, -0.005, -185);
        scene.add(trackBed);

        const railMaterial = new THREE.MeshStandardMaterial({
          color: 0x9db1c6,
          metalness: 0.92,
          roughness: 0.24,
          emissive: 0xffb45e,
          emissiveIntensity: 0.18,
        });
        const TRACK_X = [0, 4.7] as const;
        for (const trackX of TRACK_X) {
          for (const offset of [-0.72, 0.72]) {
            addBox(scene, railMaterial, 0.09, 0.14, 480, trackX + offset, 0.17, -180);
          }
        }

        const sleeperMaterial = new THREE.MeshLambertMaterial({ color: 0x1c2635 });
        const SLEEPER_COUNT = 500;
        const sleepers = new THREE.InstancedMesh(shared.box, sleeperMaterial, SLEEPER_COUNT);
        const dummy = new THREE.Object3D();
        for (let i = 0; i < SLEEPER_COUNT; i += 1) {
          const trackIndex = i % 2;
          const row = Math.floor(i / 2);
          const z = 22 - row * 0.86;
          dummy.position.set(trackIndex === 0 ? 0 : 4.7, 0.06, z);
          dummy.scale.set(2.4, 0.12, 0.24);
          dummy.updateMatrix();
          sleepers.setMatrixAt(i, dummy.matrix);
        }
        sleepers.instanceMatrix.needsUpdate = true;
        scene.add(sleepers);

        /* ---------- platform, canopy, lamps ---------- */

        const platformMaterial = new THREE.MeshLambertMaterial({ color: 0x223246 });
        const darkMetal = new THREE.MeshLambertMaterial({ color: 0x0a121e });
        const canopyMaterial = new THREE.MeshLambertMaterial({ color: 0x0c1522 });

        addBox(scene, platformMaterial, 5.0, 1.0, 150, -4.85, 0.5, -50);
        const edgeLine = new THREE.MeshLambertMaterial({
          color: 0x8f6c34,
          emissive: 0xd9a54a,
          emissiveIntensity: 0.5,
        });
        addBox(scene, edgeLine, 0.14, 0.03, 150, -2.42, 1.01, -50);

        // Canopy roof + silhouette columns.
        addBox(scene, canopyMaterial, 5.7, 0.26, 44, -4.9, 4.95, -4);
        addBox(scene, canopyMaterial, 0.16, 0.2, 44, -2.42, 4.78, -4);
        for (const z of PLATFORM_COLUMN_Z) {
          addBox(scene, darkMetal, 0.28, 3.84, 0.28, -6.95, 2.92, z);
          addBox(scene, darkMetal, 0.22, 3.84, 0.22, -3.15, 2.92, z);
          addBox(scene, darkMetal, 4.0, 0.14, 0.14, -5.05, 4.7, z);
        }
        // A small bench / crate silhouette on the platform for scale.
        addBox(scene, darkMetal, 0.7, 0.52, 2.2, -6.3, 1.27, -3);

        const lampBulbMaterial = new THREE.MeshBasicMaterial({ color: 0xffe0ad, toneMapped: false });
        const lampGlowSprites: Three.Sprite[] = [];
        LAMP_Z.forEach((z, index) => {
          addBox(scene, darkMetal, 0.08, 3.35, 0.08, -3.45, 2.68, z);
          addBox(scene, darkMetal, 0.95, 0.07, 0.07, -3.0, 4.3, z);
          const bulb = new THREE.Mesh(shared.bulb, lampBulbMaterial);
          bulb.scale.setScalar(0.2);
          bulb.position.set(-2.5, 4.12, z);
          scene.add(bulb);
          const halo = addGlowSprite(scene, "#ffb45e", index < 2 ? 5.8 : 6.6, -2.5, 4.12, z + 0.16, 0.86);
          lampGlowSprites.push(halo);
          const core = addGlowSprite(scene, "#fff0cc", 1.5, -2.5, 4.12, z + 0.2, 0.92);
          lampGlowSprites.push(core);
        });

        // Soft additive pool of light under the canopy and one on the ballast.
        const poolMaterial = new THREE.MeshBasicMaterial({
          map: glowTexture,
          color: new THREE.Color("#ffb45e"),
          transparent: true,
          opacity: 0.36,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
        });
        const addPool = (x: number, y: number, z: number, sx: number, sz: number, opacity = 1) => {
          const mat = opacity === 1 ? poolMaterial : poolMaterial.clone();
          if (opacity !== 1) mat.opacity = opacity;
          const pool = new THREE.Mesh(shared.glowPlane, mat);
          pool.rotation.x = -Math.PI / 2;
          pool.position.set(x, y, z);
          pool.scale.set(sx, sz, 1);
          scene.add(pool);
        };
        addPool(-4.1, 1.02, 1, 8.5, 8.5, 0.5);
        addPool(-4.1, 1.02, 9, 12, 12, 0.62);
        addPool(-1.5, 0.04, 7, 9, 9, 0.3);
        addPool(-2.6, 0.04, -7, 8, 8, 0.22);
        addGlowSprite(scene, "#ffb45e", 16, -4.4, 3.7, -6, 0.12);
        addGlowSprite(scene, "#ffb45e", 16, -4.4, 3.7, 6, 0.13);

        /* ---------- signal gantry ---------- */

        const signalPost = new THREE.Mesh(shared.pole, darkMetal);
        signalPost.scale.set(0.13, 6.4, 0.13);
        signalPost.position.set(6.75, 3.2, -9);
        scene.add(signalPost);
        addBox(scene, darkMetal, 0.24, 0.4, 0.5, 6.75, 0.2, -9);
        addBox(scene, darkMetal, 4.2, 0.12, 0.12, 4.68, 6.06, -9);
        addBox(scene, darkMetal, 0.66, 1.86, 0.36, 3.2, 5.18, -9);
        addBox(scene, darkMetal, 0.78, 0.08, 0.5, 3.2, 6.16, -8.86);

        const signalMats: Three.MeshBasicMaterial[] = [];
        const signalBase = SIGNAL_COLORS.map((hex) => new THREE.Color(hex));
        const signalGlowColors = SIGNAL_COLORS.map((hex) => new THREE.Color(hex));
        const signalDim = signalBase.map((color) => color.clone().multiplyScalar(0.14));
        const signalY = [5.66, 5.18, 4.7];
        signalY.forEach((y, index) => {
          const material = new THREE.MeshBasicMaterial({
            color: signalDim[index],
            toneMapped: false,
          });
          signalMats.push(material);
          const disc = new THREE.Mesh(shared.signalDisc, material);
          disc.scale.set(0.17, 0.17, 1);
          disc.position.set(3.2, y, -8.8);
          scene.add(disc);
          addBox(scene, darkMetal, 0.46, 0.05, 0.24, 3.2, y + 0.21, -8.66);
        });
        const signalGlow = addGlowSprite(scene, SIGNAL_COLORS[2], 2.7, 3.2, signalY[2], -8.62, 0.85);

        // Additive ground wash beside the signal so the aspect colour spills onto the ballast.
        const signalWashMaterial = new THREE.MeshBasicMaterial({
          map: glowTexture,
          color: new THREE.Color(SIGNAL_COLORS[2]),
          transparent: true,
          opacity: 0.2,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
        });
        const signalWash = new THREE.Mesh(shared.glowPlane, signalWashMaterial);
        signalWash.rotation.x = -Math.PI / 2;
        signalWash.position.set(4.6, 0.06, -9);
        signalWash.scale.set(10, 10, 1);
        scene.add(signalWash);

        /* ---------- trains ---------- */

        const windowMatNear = new THREE.MeshBasicMaterial({ color: 0xffd090, toneMapped: false });
        const windowMatWaiting = new THREE.MeshBasicMaterial({ color: 0xc2935a, toneMapped: false });
        const bodyMatNear = new THREE.MeshLambertMaterial({ color: 0x2b405d });
        const bodyMatWaiting = new THREE.MeshLambertMaterial({ color: 0x18263a });
        const trainRoofMat = new THREE.MeshLambertMaterial({ color: 0x0c1420 });
        const trainUnderMat = new THREE.MeshLambertMaterial({ color: 0x070d16 });
        const stripeMat = new THREE.MeshBasicMaterial({ color: 0x6b5330, toneMapped: false });

        const buildTrain = (options: {
          body: Three.Material;
          window: Three.Material;
          coaches: number;
          stripe: boolean;
        }) => {
          const group = new THREE.Group();
          const halfW = 1.42;
          // Locomotive.
          addBox(group, options.body, 2.8, 2.5, 11.4, 0, 1.95, 0);
          addBox(group, trainRoofMat, 2.5, 0.44, 10.8, 0, 3.4, 0);
          addBox(group, trainUnderMat, 2.62, 0.7, 11.7, 0, 0.55, 0);
          addBox(group, options.body, 2.46, 1.5, 1.4, 0, 2.18, 6.1);
          addBox(group, trainUnderMat, 2.66, 1.16, 0.42, 0, 2.0, 6.9);
          addBox(group, options.window, 2.0, 0.62, 0.07, 0, 2.78, 6.83);
          for (let i = 0; i < 4; i += 1) {
            const z = 3.7 - i * 2.65;
            addBox(group, options.window, 0.07, 0.52, 1.42, halfW + 0.025, 2.42, z);
            addBox(group, options.window, 0.07, 0.52, 1.42, -halfW - 0.025, 2.42, z);
          }
          for (const bogieZ of [-3.3, 3.3]) {
            addBox(group, trainUnderMat, 2.5, 0.52, 2.4, 0, 0.42, bogieZ);
          }
          if (options.stripe) {
            for (const side of [-1, 1]) {
              addBox(group, stripeMat, 0.05, 0.16, 11.0, side * 1.44, 1.46, 0);
            }
          }
          // Coaches.
          for (let coach = 1; coach <= options.coaches; coach += 1) {
            const cz = -13.4 * coach;
            addBox(group, options.body, 2.8, 2.34, 12, 0, 1.92, cz);
            addBox(group, trainRoofMat, 2.46, 0.36, 11.5, 0, 3.3, cz);
            addBox(group, trainUnderMat, 2.56, 0.54, 12, 0, 0.52, cz);
            for (let w = 0; w < 5; w += 1) {
              const wz = cz + (w - 2) * 2.05;
              addBox(group, options.window, 0.07, 0.48, 1.18, halfW + 0.025, 2.35, wz);
              addBox(group, options.window, 0.07, 0.48, 1.18, -halfW - 0.025, 2.35, wz);
            }
            for (const bogieZ of [-3.5, 3.5]) {
              addBox(group, trainUnderMat, 2.46, 0.5, 2.3, 0, 0.4, cz + bogieZ);
            }
            if (options.stripe) {
              for (const side of [-1, 1]) {
                addBox(group, stripeMat, 0.05, 0.13, 11.6, side * 1.44, 1.46, cz);
              }
            }
          }
          return group;
        };

        const nearTrain = buildTrain({
          body: bodyMatNear,
          window: windowMatNear,
          coaches: 2,
          stripe: true,
        });
        nearTrain.position.set(0, 0, -42);
        scene.add(nearTrain);

        // Headlight: emissive ball, additive halo and visible beam cone.
        const headBulb = new THREE.Mesh(
          shared.bulb,
          new THREE.MeshBasicMaterial({ color: 0xfff2d4, toneMapped: false })
        );
        headBulb.scale.setScalar(0.17);
        headBulb.position.set(0, 1.95, 7.05);
        nearTrain.add(headBulb);
        const headlightSprites: Array<{ material: Three.SpriteMaterial; base: number }> = [
          {
            material: addGlowSprite(nearTrain, "#ffe7c0", 5.8, 0, 1.95, 7.2, 0.96).material as Three.SpriteMaterial,
            base: 0.96,
          },
          {
            material: addGlowSprite(nearTrain, "#ffb45e", 13, 0, 1.9, 7.4, 0.34).material as Three.SpriteMaterial,
            base: 0.34,
          },
        ];

        const beamLength = 26;
        const beamGeometry = new THREE.ConeGeometry(3.1, beamLength, 24, 1, true);
        const beamMaterial = new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
          uniforms: {
            uColor: { value: new THREE.Color("#ffe2b4") },
            uOpacity: { value: BEAM_BASE_OPACITY },
            uHalf: { value: beamLength / 2 },
          },
          vertexShader: BEAM_VERTEX,
          fragmentShader: BEAM_FRAGMENT,
        });
        const beam = new THREE.Mesh(beamGeometry, beamMaterial);
        beam.rotation.x = -Math.PI / 2;
        beam.position.set(0, 1.95, 7.1 + beamLength / 2);
        nearTrain.add(beam);

        const waitingTrain = buildTrain({
          body: bodyMatWaiting,
          window: windowMatWaiting,
          coaches: 3,
          stripe: false,
        });
        waitingTrain.position.set(4.7, 0, -31);
        scene.add(waitingTrain);

        /* ---------- fog layers, dust, stars ---------- */

        const fogMaterials: Three.ShaderMaterial[] = [];
        FOG_LAYERS.forEach((spec) => {
          const material = new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            toneMapped: false,
            uniforms: {
              uTime: { value: 0 },
              uColor: { value: new THREE.Color(spec.color) },
              uOpacity: { value: spec.opacity },
              uSeed: { value: spec.seed },
              uScale: { value: spec.scale },
            },
            vertexShader: FOG_VERTEX,
            fragmentShader: FOG_FRAGMENT,
          });
          fogMaterials.push(material);
          const plane = new THREE.Mesh(new THREE.PlaneGeometry(spec.w, spec.h), material);
          plane.position.set(spec.x, spec.y, spec.z);
          plane.rotation.x = spec.tilt;
          plane.renderOrder = 2;
          scene.add(plane);
        });

        const dustPositions = new Float32Array(DUST_COUNT * 3);
        const dustScales = new Float32Array(DUST_COUNT);
        const dustPhases = new Float32Array(DUST_COUNT);
        for (let i = 0; i < DUST_COUNT; i += 1) {
          dustPositions[i * 3] = -13 + Math.random() * 26;
          dustPositions[i * 3 + 1] = 0.2 + Math.random() * 11;
          dustPositions[i * 3 + 2] = -72 + Math.random() * 82;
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
            uSize: { value: 1.8 },
            uColor: { value: new THREE.Color("#cfe2f7") },
          },
          vertexShader: DUST_VERTEX,
          fragmentShader: DUST_FRAGMENT,
        });
        const dust = new THREE.Points(dustGeometry, dustMaterial);
        dust.renderOrder = 4;
        scene.add(dust);

        /* ---------- state + motion ---------- */

        const view = {
          pointerX: 0,
          pointerY: 0,
          smoothX: 0,
          smoothY: 0,
          targetScroll: 0,
          scroll: 0,
          portrait: false,
        };

        let elapsed = 0;
        let ready = false;
        const lookTarget = new THREE.Vector3(baseTarget.x, baseTarget.y, baseTarget.z);
        const signalGlowColor = new THREE.Color(SIGNAL_COLORS[2]);
        const signalWashColor = new THREE.Color(SIGNAL_COLORS[2]);
        let lastLitIndex = -1;
        let lastRenderTime = -1;

        const renderFrame = (time: number) => {
          for (let i = 0; i < fogMaterials.length; i += 1) {
            const material = fogMaterials[i];
            material.uniforms.uTime.value = time;
            // The fog bank thickens and thins slowly; each layer breathes on its own phase.
            const breath =
              i === 0 ? 0.94 + 0.08 * Math.sin(time * 0.13 + 1.2) : 0.95 + 0.07 * Math.sin(time * 0.085 + 4.1);
            material.uniforms.uOpacity.value = FOG_LAYERS[i].opacity * breath;
          }
          dustMaterial.uniforms.uTime.value = time;

          // Sodium lamps breathe very slightly; lamp 2 also flickers once every 13s.
          const flickerCycle = ((time % 13) + 13) % 13;
          const flickerEnvelope = flickerCycle < 0.55 ? Math.sin((flickerCycle / 0.55) * Math.PI) : 0;
          lampGlowSprites.forEach((sprite, index) => {
            const material = sprite.material as Three.SpriteMaterial;
            const baseOpacity = index % 2 === 0 ? 0.9 : 0.96;
            let opacity = baseOpacity * (0.88 + 0.12 * Math.sin(time * 1.9 + index * 1.31));
            if (index === 4 || index === 5) {
              opacity *= 1 - 0.35 * (0.5 + 0.5 * Math.sin(time * 55)) * flickerEnvelope;
            }
            material.opacity = opacity;
          });

          // Signal cycles slowly green -> amber -> red; colour and glow ease to each aspect.
          const phase = ((time % SIGNAL_PERIOD) + SIGNAL_PERIOD) % SIGNAL_PERIOD;
          const litIndex = phase < 11 ? 2 : phase < 15 ? 1 : 0;
          if (litIndex !== lastLitIndex) {
            lastLitIndex = litIndex;
            canvas.closest(".hero-stage")?.setAttribute("data-signal", ["red", "amber", "green"][litIndex]);
          }
          const dt = reducedMotion || lastRenderTime < 0 ? 1 : Math.min(0.1, Math.max(0, time - lastRenderTime));
          lastRenderTime = time;
          const signalBlend = reducedMotion ? 1 : 1 - Math.exp(-dt * 12);
          for (let i = 0; i < signalMats.length; i += 1) {
            signalMats[i].color.lerp(i === litIndex ? signalBase[i] : signalDim[i], signalBlend);
          }
          const pulse = 0.72 + 0.28 * Math.sin(time * 1.7);
          signalGlow.position.y += (signalY[litIndex] - signalGlow.position.y) * signalBlend;
          signalGlow.scale.setScalar(2.3 + 0.5 * pulse);
          const signalMat = signalGlow.material as Three.SpriteMaterial;
          signalGlowColor.lerp(signalGlowColors[litIndex], signalBlend);
          signalMat.color.copy(signalGlowColor);
          signalMat.opacity += (0.5 + 0.45 * pulse - signalMat.opacity) * signalBlend;
          signalWashColor.lerp(signalGlowColors[litIndex], signalBlend);
          signalWashMaterial.color.copy(signalWashColor);

          // One train per 34s loop: approach, dwell at the platform, depart past the
          // camera, then sit off-stage until the next loop starts.
          const cycle = ((time % TRAIN_CYCLE) + TRAIN_CYCLE) % TRAIN_CYCLE;
          let trainZ = DWELL_Z;
          let trainVisible = true;
          if (cycle < 12) {
            const u = cycle / 12;
            trainZ = DWELL_Z - 70 * Math.pow(1 - u, 3);
          } else if (cycle < 21) {
            trainZ = DWELL_Z + Math.sin(time * 1.4) * 0.04;
          } else if (cycle < 27) {
            const u = (cycle - 21) / 6;
            trainZ = DWELL_Z + 58 * Math.pow(u, 2.4);
          } else {
            trainVisible = false;
          }
          nearTrain.visible = trainVisible;
          nearTrain.position.z = trainZ;
          // Headlight glare fades out as the train closes on the camera.
          const headlightFade = trainVisible ? 1 - smoothstep(-2, 6, trainZ) : 0;
          for (const item of headlightSprites) item.material.opacity = item.base * headlightFade;
          beamMaterial.uniforms.uOpacity.value = BEAM_BASE_OPACITY * headlightFade;
          beam.visible = trainVisible && headlightFade > 0.01;

          if (!reducedMotion) {
            view.scroll += (view.targetScroll - view.scroll) * 0.055;
            view.smoothX += (view.pointerX - view.smoothX) * 0.045;
            view.smoothY += (view.pointerY - view.smoothY) * 0.045;
          }

          const parallaxX = canParallax ? view.smoothX : 0;
          const parallaxY = canParallax ? view.smoothY : 0;
          const idleX = reducedMotion ? 0 : Math.sin(time * 0.07) * 0.12;
          const idleY = reducedMotion ? 0 : Math.cos(time * 0.09) * 0.07;
          const idleZ = reducedMotion ? 0 : Math.sin(time * 0.11) * 0.36;
          const portraitOffset = view.portrait ? 3.2 : 0;
          // On wide screens the announcement takes the left side, so frame the
          // railway right of centre; portrait keeps the scene centred under it.
          const composeShift = view.portrait ? 0 : -1.7;

          const camX = baseCam.x + composeShift + idleX + parallaxX * 1.05;

          // The camera settles low over the track as the hero scrolls away.
          const camY = baseCam.y - view.scroll * 0.55 + idleY - parallaxY * 0.4;
          const camZ = baseCam.z + portraitOffset - view.scroll * 7.2 + idleZ;
          camera.position.set(camX, camY, camZ);
          lookTarget.set(
            baseTarget.x + composeShift + parallaxX * 0.85,
            baseTarget.y - parallaxY * 0.55 - view.scroll * 0.25,
            baseTarget.z
          );
          camera.lookAt(lookTarget);

          renderer.render(scene, camera);
          if (!ready) {
            ready = true;
            canvas.classList.add("night-rail__canvas--ready");
          }
        };

        const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
        let lastWidth = 0;
        let lastHeight = 0;
        let lastDpr = 0;
        const resize = () => {
          const rect = canvas.getBoundingClientRect();
          const width = Math.max(1, Math.round(rect.width));
          const height = Math.max(1, Math.round(rect.height));
          const dprCap = coarsePointer ? 1 : window.innerWidth > 2200 ? 1.25 : 1.5;
          const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
          if (width === lastWidth && height === lastHeight && dpr === lastDpr) return;
          lastWidth = width;
          lastHeight = height;
          lastDpr = dpr;
          renderer.setPixelRatio(dpr);
          renderer.setSize(width, height, false);
          camera.aspect = width / height;
          const wasPortrait = view.portrait;
          view.portrait = window.matchMedia("(max-width: 900px)").matches || camera.aspect < 0.86;
          if (wasPortrait !== view.portrait) {
            camera.fov = view.portrait ? 56 : 50;
          }
          camera.updateProjectionMatrix();
          dustMaterial.uniforms.uPixelRatio.value = dpr;
          renderFrame(reducedMotion ? STILL_TIME : elapsed);
        };

        let resizeRaf = 0;
        const scheduleResize = () => {
          if (resizeRaf) return;
          resizeRaf = requestAnimationFrame(() => {
            resizeRaf = 0;
            resize();
          });
        };

        let raf = 0;
        let lastFrame = 0;
        let lastNow = 0;
        let inView = true;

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
          const delta = lastNow ? Math.min(0.05, (now - lastNow) / 1000) : 0;
          lastFrame = now;
          lastNow = now;
          elapsed += delta;
          renderFrame(elapsed);
        };

        const start = () => {
          if (reducedMotion) {
            renderFrame(STILL_TIME);
            return;
          }
          if (!raf && canRun()) {
            lastFrame = 0;
            lastNow = performance.now();
            raf = requestAnimationFrame(tick);
          }
        };

        const onVisibilityChange = () => {
          if (document.hidden) stop();
          else start();
        };

        const onPointerMove = (event: PointerEvent) => {
          view.pointerX = Math.max(-1, Math.min(1, (event.clientX / Math.max(1, window.innerWidth) - 0.5) * 2));
          view.pointerY = Math.max(-1, Math.min(1, (event.clientY / Math.max(1, window.innerHeight) - 0.5) * 2));
        };

        const onScroll = () => {
          const vh = Math.max(1, window.innerHeight);
          view.targetScroll = Math.max(0, Math.min(1, window.scrollY / vh));
        };

        const onContextLost = (event: Event) => {
          event.preventDefault();
          stop();
          hideCanvas();
        };

        let intersectionObserver: IntersectionObserver | null = null;
        if (typeof IntersectionObserver !== "undefined") {
          intersectionObserver = new IntersectionObserver(
            (entries) => {
              inView = entries[0]?.isIntersecting ?? true;
              if (inView) start();
              else stop();
            },
            { threshold: 0 }
          );
          intersectionObserver.observe(canvas);
        }

        const resizeObserver =
          typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => scheduleResize()) : null;
        resizeObserver?.observe(canvas);
        window.addEventListener("resize", scheduleResize);
        document.addEventListener("visibilitychange", onVisibilityChange);
        if (canParallax) window.addEventListener("pointermove", onPointerMove, { passive: true });
        if (!reducedMotion) {
          window.addEventListener("scroll", onScroll, { passive: true });
          onScroll();
        }
        canvas.addEventListener("webglcontextlost", onContextLost, false);

        resize();
        start();

        cleanup = () => {
          stop();
          if (resizeRaf) cancelAnimationFrame(resizeRaf);
          intersectionObserver?.disconnect();
          resizeObserver?.disconnect();
          window.removeEventListener("resize", scheduleResize);
          window.removeEventListener("pointermove", onPointerMove);
          window.removeEventListener("scroll", onScroll);
          document.removeEventListener("visibilitychange", onVisibilityChange);
          canvas.removeEventListener("webglcontextlost", onContextLost);
          scene.traverse((object) => {
            const withGeometry = object as Three.Mesh;
            if (withGeometry.geometry) withGeometry.geometry.dispose();
            const material = withGeometry.material as Three.Material | Three.Material[] | undefined;
            if (Array.isArray(material)) material.forEach((item) => item.dispose());
            else material?.dispose();
          });
          textures.forEach((texture) => texture.dispose());
          (Object.values(shared) as Three.BufferGeometry[]).forEach((geometry) => geometry.dispose());
          renderer.dispose();
        };
      } catch {
        hideCanvas();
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
      const idleId = window.requestIdleCallback(startInit, { timeout: 1500 });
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

  return <canvas ref={canvasRef} className="night-rail__canvas" aria-hidden="true" />;
}
