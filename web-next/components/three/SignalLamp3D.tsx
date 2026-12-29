"use client";

import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import type * as Three from "three";

const SIGNAL_HEX: Record<string, string> = {
  SAFE: "#45e0a4",
  WATCH: "#ffc95c",
  AT_RISK: "#ff8a5c",
  MISSED: "#ff5a70",
  UNKNOWN: "#a3b5cc",
};

function signalHex(state: string): string {
  return SIGNAL_HEX[state] ?? SIGNAL_HEX.UNKNOWN;
}

/* ---------- GLSL ---------- */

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
    float a = disc * (0.4 + 0.6 * core) * uIntensity;
    gl_FragColor = vec4(col * uIntensity, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const DUST_VERTEX = /* glsl */ `
  attribute float aScale;
  attribute float aPhase;
  uniform float uTime;
  uniform float uPixelRatio;
  varying float vAlpha;

  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.16 + aPhase) * 0.5;
    p.y += cos(uTime * 0.12 + aPhase * 1.31) * 0.42;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = aScale * 4.0 * uPixelRatio / max(1.0, -mv.z);
    gl_PointSize = clamp(size, 1.0, 5.5);
    vAlpha = 0.22 + 0.2 * sin(uTime * 0.5 + aPhase);
  }
`;

const DUST_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;

  void main() {
    vec2 c = gl_PointCoord - vec2(0.5);
    float d = length(c);
    float a = smoothstep(0.5, 0.04, d);
    gl_FragColor = vec4(uColor, a * vAlpha * uOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const DUST_COUNT = 110;
const TAU = Math.PI * 2;

/**
 * Close-up railway signal lamp for the verdict card. The lens colour follows
 * the verdict state (`--signal` on the wrapper also drives the CSS glow
 * fallback). `three` is imported lazily at runtime; WebGL failure hides the
 * canvas and leaves the radial-gradient fallback visible.
 */
export function SignalLamp3D({ state }: { state: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const repaintRef = useRef<(() => void) | null>(null);

  // Reduced-motion renders a single frame; repaint it when the verdict changes.
  useEffect(() => {
    repaintRef.current?.();
  }, [state]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let disposed = false;
    let cleanup = () => {};

    const hideCanvas = () => {
      canvas.classList.remove("trip-lamp3d__canvas--ready");
      canvas.classList.add("trip-lamp3d__canvas--failed");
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
          alpha: true,
          powerPreference: "high-performance",
        });
      } catch {
        hideCanvas();
        return;
      }

      try {
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.1;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.setClearColor(0x000000, 0);

        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const canParallax =
          !reducedMotion && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 40);
        camera.position.set(0, 0.05, 6.2);
        camera.lookAt(0, 0, 0);

        const stateColors: Record<string, Three.Color> = {};
        for (const [key, hex] of Object.entries(SIGNAL_HEX)) stateColors[key] = new THREE.Color(hex);
        const currentColor = (stateColors[stateRef.current] ?? stateColors.UNKNOWN).clone();
        const targetColor = (stateColors[stateRef.current] ?? stateColors.UNKNOWN).clone();

        /* ---------- glow texture ---------- */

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
          gradient.addColorStop(0.2, "rgba(255,255,255,0.65)");
          gradient.addColorStop(0.5, "rgba(255,255,255,0.18)");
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

        /* ---------- materials ---------- */

        const metal = new THREE.MeshStandardMaterial({
          color: 0x0c1420,
          roughness: 0.42,
          metalness: 0.78,
          side: THREE.DoubleSide,
        });
        const metalEdge = new THREE.MeshStandardMaterial({
          color: 0x1a2536,
          roughness: 0.34,
          metalness: 0.85,
        });
        const lensGlass = new THREE.MeshBasicMaterial({
          color: currentColor.clone(),
          toneMapped: false,
        });
        const lensGlowMaterial = new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          uniforms: {
            uColor: { value: currentColor.clone() },
            uTime: { value: 0 },
            uIntensity: { value: 1 },
          },
          vertexShader: LENS_VERTEX,
          fragmentShader: LENS_FRAGMENT,
        });

        const rig = new THREE.Group();
        scene.add(rig);

        /* ---------- housing ---------- */

        // Dark cylindrical hood pointing at the viewer (cylinder axis -> z).
        const hood = new THREE.Mesh(
          new THREE.CylinderGeometry(1.16, 1.32, 1.5, 48, 1, true),
          metal
        );
        hood.rotation.x = Math.PI / 2;
        hood.position.z = -0.05;
        rig.add(hood);

        // Inner sleeve gives the hood visible depth.
        const sleeve = new THREE.Mesh(
          new THREE.CylinderGeometry(1.14, 1.2, 1.3, 48, 1, true),
          metal
        );
        sleeve.rotation.x = Math.PI / 2;
        sleeve.position.z = 0.02;
        rig.add(sleeve);

        // Front rim ring.
        const rim = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.16, 12, 56), metalEdge);
        rim.position.z = 0.72;
        rig.add(rim);

        // Back plate sealing the housing.
        const backPlate = new THREE.Mesh(new THREE.CircleGeometry(1.3, 48), metal);
        backPlate.position.z = -0.8;
        rig.add(backPlate);

        // Lens dome: slightly proud of the housing, lit by the signal colour.
        const lens = new THREE.Mesh(new THREE.SphereGeometry(0.98, 40, 24), lensGlass);
        lens.scale.set(1, 1, 0.42);
        lens.position.z = 0.34;
        rig.add(lens);

        // Concentric lens rings stepped over the dome face.
        const lensRings: readonly { radius: number; z: number }[] = [
          { radius: 0.38, z: 0.76 },
          { radius: 0.64, z: 0.67 },
          { radius: 0.88, z: 0.54 },
        ];
        for (const ring of lensRings) {
          const mesh = new THREE.Mesh(
            new THREE.TorusGeometry(ring.radius, 0.028, 8, 48),
            metalEdge
          );
          mesh.position.z = ring.z;
          rig.add(mesh);
        }

        // Additive fresnel glow disc sitting just inside the rim.
        const lensGlow = new THREE.Mesh(new THREE.CircleGeometry(1.04, 48), lensGlowMaterial);
        lensGlow.position.z = 0.8;
        rig.add(lensGlow);

        // Bracket above the hood so it reads as a mounted railway signal.
        const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.62, 0.34), metal);
        bracket.position.set(0, 1.34, -0.1);
        rig.add(bracket);
        const bracketCap = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.12, 0.46), metalEdge);
        bracketCap.position.set(0, 1.66, -0.1);
        rig.add(bracketCap);

        // Additive halo sprite around the lens.
        const haloMaterial = new THREE.SpriteMaterial({
          map: glowTexture,
          color: currentColor.clone(),
          transparent: true,
          opacity: 0.6,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
        });
        const halo = new THREE.Sprite(haloMaterial);
        halo.position.z = 0.98;
        halo.scale.set(3.6, 3.6, 1);
        rig.add(halo);

        /* ---------- lighting ---------- */

        scene.add(new THREE.HemisphereLight(0x8fb2de, 0x05080f, 0.55));
        const keyLight = new THREE.DirectionalLight(0xbcd7ff, 1.25);
        keyLight.position.set(-3.2, 3.4, 4.2);
        scene.add(keyLight);
        const signalLight = new THREE.PointLight(currentColor.clone(), 9, 9, 1.8);
        signalLight.position.set(0, 0, 1.6);
        scene.add(signalLight);

        /* ---------- slow fog wisps ---------- */

        const mist = [
          {
            material: new THREE.SpriteMaterial({
              map: glowTexture,
              color: new THREE.Color("#9db8d8"),
              transparent: true,
              opacity: 0.13,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
              toneMapped: false,
            }),
            scale: 3.1,
            x: -0.72,
            y: -0.55,
            z: 1.02,
            phase: 0.4,
            speed: 0.16,
            rangeX: 0.95,
            rangeY: 0.28,
          },
          {
            material: new THREE.SpriteMaterial({
              map: glowTexture,
              color: new THREE.Color("#7fa6cf"),
              transparent: true,
              opacity: 0.1,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
              toneMapped: false,
            }),
            scale: 2.5,
            x: 0.85,
            y: 0.6,
            z: 0.94,
            phase: 2.7,
            speed: 0.11,
            rangeX: 0.8,
            rangeY: 0.34,
          },
        ].map((spec) => {
          const sprite = new THREE.Sprite(spec.material);
          sprite.position.set(spec.x, spec.y, spec.z);
          sprite.scale.set(spec.scale, spec.scale, 1);
          rig.add(sprite);
          return { ...spec, sprite };
        });

        /* ---------- floating dust ---------- */

        const dustPositions = new Float32Array(DUST_COUNT * 3);
        const dustScales = new Float32Array(DUST_COUNT);
        const dustPhases = new Float32Array(DUST_COUNT);
        for (let i = 0; i < DUST_COUNT; i += 1) {
          dustPositions[i * 3] = (Math.random() - 0.5) * 4.6;
          dustPositions[i * 3 + 1] = (Math.random() - 0.5) * 3.6;
          dustPositions[i * 3 + 2] = -0.9 + Math.random() * 2.2;
          dustScales[i] = 2.5 + Math.random() * 3.5;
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
          uniforms: {
            uTime: { value: 0 },
            uPixelRatio: { value: 1 },
            uColor: { value: new THREE.Color("#d6e6fb") },
            uOpacity: { value: 0.65 },
          },
          vertexShader: DUST_VERTEX,
          fragmentShader: DUST_FRAGMENT,
        });
        const dust = new THREE.Points(dustGeometry, dustMaterial);
        dust.renderOrder = 5;
        scene.add(dust);

        /* ---------- state + motion ---------- */

        const pointer = { x: 0, y: 0, smoothX: 0, smoothY: 0 };
        let elapsed = 0;
        let ready = false;
        const staticTime = 0.8;

        const renderFrame = (time: number, dt: number, snapColor: boolean) => {
          targetColor.copy(stateColors[stateRef.current] ?? stateColors.UNKNOWN);
          if (snapColor) currentColor.copy(targetColor);
          else currentColor.lerp(targetColor, 1 - Math.exp(-dt * 4.5));

          lensGlass.color.copy(currentColor);
          lensGlowMaterial.uniforms.uColor.value.copy(currentColor);
          lensGlowMaterial.uniforms.uTime.value = time;
          signalLight.color.copy(currentColor);
          haloMaterial.color.copy(currentColor);
          dustMaterial.uniforms.uTime.value = time;

          const breathe = 0.5 + 0.5 * Math.sin(time * 1.15);
          lensGlowMaterial.uniforms.uIntensity.value = 0.92 + 0.12 * breathe;
          haloMaterial.opacity = 0.52 + 0.14 * breathe;
          halo.scale.set(3.5 + 0.22 * breathe, 3.5 + 0.22 * breathe, 1);
          signalLight.intensity = 8.5 + 1.6 * breathe;

          if (!reducedMotion) {
            pointer.smoothX += (pointer.x - pointer.smoothX) * 0.08;
            pointer.smoothY += (pointer.y - pointer.smoothY) * 0.08;
          }
          const px = canParallax ? pointer.smoothX : 0;
          const py = canParallax ? pointer.smoothY : 0;
          const idleY = reducedMotion ? 0 : Math.sin(time * 0.24) * 0.12;
          const idleX = reducedMotion ? 0 : Math.cos(time * 0.19) * 0.06;
          rig.rotation.y = idleY + px * 0.32;
          rig.rotation.x = idleX + py * 0.18;
          rig.position.y = reducedMotion ? 0 : Math.sin(time * 0.5) * 0.03;

          const drift = reducedMotion ? 0 : time;
          for (const item of mist) {
            item.sprite.position.x = item.x + Math.sin(drift * item.speed + item.phase) * item.rangeX;
            item.sprite.position.y =
              item.y + Math.cos(drift * item.speed * 0.8 + item.phase) * item.rangeY;
            item.sprite.position.z = item.z;
            item.sprite.scale.set(item.scale, item.scale, 1);
          }

          renderer.render(scene, camera);
          if (!ready) {
            ready = true;
            canvas.classList.add("trip-lamp3d__canvas--ready");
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
          const dpr = Math.min(window.devicePixelRatio || 1, coarsePointer ? 1 : 1.5);
          if (width === lastWidth && height === lastHeight && dpr === lastDpr) return;
          lastWidth = width;
          lastHeight = height;
          lastDpr = dpr;
          renderer.setPixelRatio(dpr);
          renderer.setSize(width, height, false);
          camera.aspect = width / height;
          camera.updateProjectionMatrix();
          dustMaterial.uniforms.uPixelRatio.value = dpr;
          renderFrame(reducedMotion ? staticTime : elapsed, reducedMotion ? 0 : 0.016, reducedMotion);
        };

        if (reducedMotion) {
          repaintRef.current = () => renderFrame(staticTime, 0, true);
        }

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
          const delta = lastNow ? Math.min(0.05, (now - lastNow) / 1000) : 0.016;
          lastFrame = now;
          lastNow = now;
          elapsed += delta;
          renderFrame(elapsed, delta, false);
        };

        const start = () => {
          if (reducedMotion) {
            renderFrame(staticTime, 0, true);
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
          pointer.x = Math.max(
            -1,
            Math.min(1, (event.clientX / Math.max(1, window.innerWidth) - 0.5) * 2)
          );
          pointer.y = Math.max(
            -1,
            Math.min(1, (event.clientY / Math.max(1, window.innerHeight) - 0.5) * 2)
          );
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
            { threshold: 0.01 }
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
        start();

        cleanup = () => {
          stop();
          repaintRef.current = null;
          intersectionObserver?.disconnect();
          resizeObserver?.disconnect();
          window.removeEventListener("resize", resize);
          window.removeEventListener("pointermove", onPointerMove);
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

  return (
    <div
      className="trip-lamp3d"
      data-state={state}
      style={{ "--signal": signalHex(state) } as CSSProperties}
    >
      <span className="trip-lamp3d__fallback" aria-hidden="true" />
      <canvas ref={canvasRef} className="trip-lamp3d__canvas" aria-hidden="true" />
    </div>
  );
}
