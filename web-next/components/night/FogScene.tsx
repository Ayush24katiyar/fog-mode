"use client";

import { useEffect, useRef } from "react";
import type * as Three from "three";

const TAU = Math.PI * 2;

const PLANE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uBottom;
  varying vec2 vUv;
  void main() {
    vec3 c = mix(uBottom, uHorizon, smoothstep(0.16, 0.5, vUv.y));
    c = mix(c, uTop, smoothstep(0.5, 0.96, vUv.y));
    gl_FragColor = vec4(c, 1.0);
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
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.03 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 p = vec2(vUv.x * uScale + uTime * 0.05 + uSeed, vUv.y * 1.7 - uTime * 0.012);
    float n = fbm(p + fbm(p * 0.6) * 0.35);
    float band = smoothstep(0.02, 0.34, vUv.y) * smoothstep(1.0, 0.5, vUv.y);
    float edge = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
    float a = smoothstep(0.32, 0.82, n) * band * edge * uOpacity;
    gl_FragColor = vec4(uColor, a);
  }
`;

const PARTICLE_VERTEX = /* glsl */ `
  attribute float aScale;
  attribute float aPhase;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uSize;
  varying float vAlpha;

  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.05 + aPhase) * 3.5;
    p.y += cos(uTime * 0.035 + aPhase * 1.3) * 1.6;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = uSize * aScale * uPixelRatio * (70.0 / max(1.0, -mv.z));
    gl_PointSize = clamp(size, 1.0, 22.0);
    vAlpha = 0.28 + 0.22 * sin(uTime * 0.25 + aPhase);
  }
`;

const PARTICLE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;

  void main() {
    vec2 c = gl_PointCoord - vec2(0.5);
    float d = length(c);
    float a = smoothstep(0.5, 0.05, d);
    gl_FragColor = vec4(uColor, a * vAlpha);
  }
`;

const GLOW_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uPulse;
  varying vec2 vUv;

  void main() {
    vec2 c = (vUv - vec2(0.5)) * 2.0;
    float d = length(c);
    float core = smoothstep(0.16, 0.0, d);
    float halo = pow(max(0.0, 1.0 - d), 2.4);
    float a = (halo * 0.72 + core * 0.6) * uPulse;
    gl_FragColor = vec4(uColor, min(a, 1.0));
  }
`;

const FOG_SPECS = [
  { x: -14, y: 2, z: -96, color: "#4f7ea8", opacity: 0.5, seed: 1.3, scale: 4.2, tilt: 0.03 },
  { x: 18, y: 10, z: -64, color: "#6a93b8", opacity: 0.38, seed: 4.1, scale: 5.4, tilt: -0.025 },
  { x: -8, y: -6, z: -30, color: "#8fb2d0", opacity: 0.24, seed: 7.7, scale: 3.6, tilt: 0.02 },
] as const;

const LAMP_SPECS = [
  { color: "#45e0a4", x: -46, y: 3, z: -78, core: 0.72, glow: 26 },
  { color: "#ffc95c", x: 12, y: 5, z: -104, core: 0.85, glow: 34 },
  { color: "#ff5a70", x: 44, y: 2, z: -64, core: 0.68, glow: 24 },
] as const;

const PARTICLE_COUNT = 900;

/**
 * Full-bleed Three.js scene for the landing hero: slow drifting fog layers, a
 * low-poly ice particle cloud and three distant signal lamps. `three` is
 * dynamically imported so it never blocks SSR or the static export; if WebGL
 * is unavailable the canvas hides and the CSS gradient beneath shows through.
 */
export function FogScene() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let disposed = false;
    let cleanup = () => {};

    const hideCanvas = () => {
      canvas.classList.remove("night-hero__canvas--ready");
      canvas.classList.add("night-hero__canvas--hidden");
    };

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
          alpha: true,
          powerPreference: "low-power",
        });
      } catch {
        hideCanvas();
        return;
      }
      renderer.setClearColor(0x000000, 0);

      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const canParallax =
        !reducedMotion && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 600);
      const base = new THREE.Vector3(0, 5, 68);
      camera.position.copy(base);
      camera.lookAt(0, 2.5, -70);

      // Faint winter gradient sky.
      const sky = new THREE.Mesh(
        new THREE.PlaneGeometry(640, 340),
        new THREE.ShaderMaterial({
          depthWrite: false,
          depthTest: false,
          uniforms: {
            uTop: { value: new THREE.Color("#060d19") },
            uHorizon: { value: new THREE.Color("#10203a") },
            uBottom: { value: new THREE.Color("#0a1220") },
          },
          vertexShader: PLANE_VERTEX,
          fragmentShader: SKY_FRAGMENT,
        })
      );
      sky.position.set(0, 14, -170);
      sky.renderOrder = -10;
      scene.add(sky);

      // Layered procedural fog planes.
      const fogGeometry = new THREE.PlaneGeometry(460, 130);
      const fogMaterials: Three.ShaderMaterial[] = [];
      FOG_SPECS.forEach((spec) => {
        const material = new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          depthTest: false,
          uniforms: {
            uTime: { value: 0 },
            uColor: { value: new THREE.Color(spec.color) },
            uOpacity: { value: spec.opacity },
            uSeed: { value: spec.seed },
            uScale: { value: spec.scale },
          },
          vertexShader: PLANE_VERTEX,
          fragmentShader: FOG_FRAGMENT,
        });
        fogMaterials.push(material);
        const layer = new THREE.Mesh(fogGeometry, material);
        layer.position.set(spec.x, spec.y, spec.z);
        layer.rotation.x = spec.tilt;
        layer.renderOrder = 0;
        scene.add(layer);
      });

      // Low-poly ice/fog particle cloud with additive blending and size attenuation.
      const positions = new Float32Array(PARTICLE_COUNT * 3);
      const scales = new Float32Array(PARTICLE_COUNT);
      const phases = new Float32Array(PARTICLE_COUNT);
      for (let i = 0; i < PARTICLE_COUNT; i += 1) {
        positions[i * 3] = (Math.random() - 0.5) * 260;
        positions[i * 3 + 1] = -30 + Math.random() * 85;
        positions[i * 3 + 2] = -130 + Math.random() * 140;
        scales[i] = 0.5 + Math.random() * 1.6;
        phases[i] = Math.random() * TAU;
      }
      const particleGeometry = new THREE.BufferGeometry();
      particleGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      particleGeometry.setAttribute("aScale", new THREE.BufferAttribute(scales, 1));
      particleGeometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
      const particleMaterial = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: 1 },
          uSize: { value: 2.2 },
          uColor: { value: new THREE.Color("#b7d8f2") },
        },
        vertexShader: PARTICLE_VERTEX,
        fragmentShader: PARTICLE_FRAGMENT,
      });
      const particles = new THREE.Points(particleGeometry, particleMaterial);
      particles.renderOrder = 3;
      scene.add(particles);

      // Distant glowing signal lamps: a small core plus a radial additive halo.
      const glowGeometry = new THREE.PlaneGeometry(1, 1);
      const glowMaterials: Three.ShaderMaterial[] = [];
      LAMP_SPECS.forEach((spec) => {
        const color = new THREE.Color(spec.color);
        const core = new THREE.Mesh(
          new THREE.SphereGeometry(spec.core, 12, 8),
          new THREE.MeshBasicMaterial({ color })
        );
        core.position.set(spec.x, spec.y, spec.z);
        core.renderOrder = 4;
        scene.add(core);

        const glowMaterial = new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          depthTest: false,
          blending: THREE.AdditiveBlending,
          uniforms: {
            uColor: { value: color },
            uPulse: { value: 1 },
          },
          vertexShader: PLANE_VERTEX,
          fragmentShader: GLOW_FRAGMENT,
        });
        glowMaterials.push(glowMaterial);
        const glow = new THREE.Mesh(glowGeometry, glowMaterial);
        glow.position.set(spec.x, spec.y, spec.z + 0.4);
        glow.scale.set(spec.glow, spec.glow, 1);
        glow.renderOrder = 5;
        scene.add(glow);
      });

      const pointer = { x: 0, y: 0 };
      const smooth = { x: 0, y: 0 };

      const renderScene = (time: number) => {
        const t = reducedMotion ? 0 : time;
        for (const material of fogMaterials) material.uniforms.uTime.value = t;
        particleMaterial.uniforms.uTime.value = t;
        glowMaterials.forEach((material, index) => {
          material.uniforms.uPulse.value = 0.82 + 0.18 * Math.sin(t * 0.6 + index * 1.7);
        });

        smooth.x += (pointer.x - smooth.x) * 0.035;
        smooth.y += (pointer.y - smooth.y) * 0.035;
        const driftX = reducedMotion ? 0 : Math.sin(t * 0.045) * 4.2;
        const driftY = reducedMotion ? 0 : Math.cos(t * 0.032) * 1.6;
        const parallaxX = canParallax ? smooth.x * 7 : 0;
        const parallaxY = canParallax ? smooth.y * 2.6 : 0;
        camera.position.set(base.x + driftX + parallaxX, base.y + driftY - parallaxY, base.z);
        camera.lookAt(0, 2.5, -70);
        renderer.render(scene, camera);
      };

      const resize = () => {
        const rect = canvas.getBoundingClientRect();
        const width = Math.max(1, Math.round(rect.width));
        const height = Math.max(1, Math.round(rect.height));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        renderer.setPixelRatio(dpr);
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        particleMaterial.uniforms.uPixelRatio.value = dpr;
        renderScene(elapsed);
      };

      let raf = 0;
      let lastFrame = 0;
      let lastNow = 0;
      let elapsed = 0;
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
        // Cap the scene at ~60fps on high-refresh displays.
        if (now - lastFrame < 15.8) return;
        const delta = lastNow ? Math.min(0.05, (now - lastNow) / 1000) : 0;
        lastFrame = now;
        lastNow = now;
        elapsed += delta;
        renderScene(elapsed);
      };

      const start = () => {
        if (reducedMotion) {
          renderScene(0);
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
        pointer.x = Math.max(-1, Math.min(1, (event.clientX / Math.max(1, window.innerWidth) - 0.5) * 2));
        pointer.y = Math.max(-1, Math.min(1, (event.clientY / Math.max(1, window.innerHeight) - 0.5) * 2));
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
        typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => resize()) : null;
      resizeObserver?.observe(canvas);
      window.addEventListener("resize", resize);
      document.addEventListener("visibilitychange", onVisibilityChange);
      if (canParallax) window.addEventListener("pointermove", onPointerMove, { passive: true });
      canvas.addEventListener("webglcontextlost", onContextLost, false);

      resize();
      canvas.classList.add("night-hero__canvas--ready");
      start();

      cleanup = () => {
        stop();
        intersectionObserver?.disconnect();
        resizeObserver?.disconnect();
        window.removeEventListener("resize", resize);
        window.removeEventListener("pointermove", onPointerMove);
        document.removeEventListener("visibilitychange", onVisibilityChange);
        canvas.removeEventListener("webglcontextlost", onContextLost);
        scene.traverse((object) => {
          const mesh = object as Three.Mesh;
          if (mesh.geometry) mesh.geometry.dispose();
          const material = mesh.material as Three.Material | Three.Material[] | undefined;
          if (Array.isArray(material)) material.forEach((item) => item.dispose());
          else material?.dispose();
        });
        renderer.dispose();
      };
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  return <canvas ref={canvasRef} className="night-hero__canvas" aria-hidden="true" />;
}
