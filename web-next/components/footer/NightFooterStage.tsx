"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { STATIC_TIME, buildSprites, drawScene, type FooterSprites } from "./nightFooterScene";

const IST_CLOCK = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

type MotionMode = "auto" | "paused" | "playing";

interface Controls {
  start: () => void;
  stop: () => void;
  staticFrame: () => void;
}

/**
 * Living night-platform band above the footer grid: one Canvas2D scene with
 * an IST clock and a motion toggle overlaid as real DOM text.
 */
export function NightFooterStage({ line }: { line: string }) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controlsRef = useRef<Controls | null>(null);
  const runningRef = useRef(true);

  const [mode, setMode] = useState<MotionMode>("auto");
  const [reduced, setReduced] = useState(false);
  const [ready, setReady] = useState(false);
  const [timeText, setTimeText] = useState("--:--");
  const [iso, setIso] = useState<string | null>(null);

  const running = reduced ? mode === "playing" : mode !== "paused";

  // Watch the OS reduced-motion preference.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduced(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  // IST clock: ticks only while motion is running.
  useEffect(() => {
    if (!running) return;
    const update = () => {
      const text = IST_CLOCK.format(new Date());
      setTimeText(text);
      setIso(text);
    };
    update();
    const timer = window.setInterval(update, 20000);
    return () => window.clearInterval(timer);
  }, [running]);

  // Canvas lifecycle: sprites, resize, visibility, rAF loop, pointer parallax.
  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;

    let ctx = canvas.getContext("2d");
    if (!ctx) return;

    let W = 0;
    let H = 0;
    let sprites: FooterSprites | null = null;
    let rafId = 0;
    let lastTick = 0;
    let t = 0;
    let started = false;
    let inView = false;
    let lastDrawnT = STATIC_TIME;
    let readySet = false;

    const coarse = window.matchMedia("(pointer: coarse)").matches;
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const target = { x: 0, y: 0 };
    const cur = { x: 0, y: 0 };

    const paint = (time: number) => {
      if (!ctx || !sprites) return;
      const fx = 0.15 * Math.sin(time * 0.07) + 0.08 * Math.sin(time * 0.023 + 1.2) + cur.x * 0.6;
      const fy = 0.1 * Math.sin(time * 0.05 + 0.7) + cur.y * 0.4;
      drawScene(ctx, W, H, time, fx, fy, sprites);
      lastDrawnT = time;
      if (!readySet) {
        readySet = true;
        setReady(true);
      }
    };

    const canRun = () => runningRef.current && inView && !document.hidden;

    const tick = (now: number) => {
      rafId = 0;
      if (!canRun()) return;
      rafId = window.requestAnimationFrame(tick);
      if (lastTick === 0) {
        lastTick = now;
        return;
      }
      const elapsed = now - lastTick;
      if (elapsed < 33.3) return;
      lastTick = now;
      const dt = Math.min(0.05, elapsed / 1000);
      t += dt;
      const k = 1 - Math.exp(-dt * 4);
      cur.x += (target.x - cur.x) * k;
      cur.y += (target.y - cur.y) * k;
      paint(t);
    };

    const stopLoop = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTick = 0;
    };

    const startLoop = () => {
      if (!canRun() || rafId !== 0) return;
      lastTick = 0;
      rafId = window.requestAnimationFrame(tick);
    };

    const resize = () => {
      const cw = stage.clientWidth;
      const ch = stage.clientHeight;
      if (cw <= 0 || ch <= 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
      ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      W = cw;
      H = ch;
      sprites = buildSprites(ctx, W, H);
      paint(started ? lastDrawnT : STATIC_TIME);
    };

    resize();

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            inView = true;
            if (!started) {
              started = true;
              t = 0;
            }
            startLoop();
          } else {
            inView = false;
            stopLoop();
          }
        }
      },
      { threshold: 0.15 }
    );
    io.observe(stage);

    const ro = new ResizeObserver(() => resize());
    ro.observe(stage);

    const onVisibility = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };
    document.addEventListener("visibilitychange", onVisibility);

    const onPointerMove = (e: PointerEvent) => {
      if (!finePointer || !runningRef.current) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      target.x = Math.max(-1, Math.min(1, nx));
      target.y = Math.max(-1, Math.min(1, ny));
    };
    const onPointerLeave = () => {
      if (!finePointer || !runningRef.current) return;
      target.x = 0;
      target.y = 0;
    };
    stage.addEventListener("pointermove", onPointerMove, { passive: true });
    stage.addEventListener("pointerleave", onPointerLeave, { passive: true });

    controlsRef.current = {
      start: () => startLoop(),
      stop: () => stopLoop(),
      staticFrame: () => paint(STATIC_TIME),
    };

    return () => {
      stopLoop();
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      stage.removeEventListener("pointermove", onPointerMove);
      stage.removeEventListener("pointerleave", onPointerLeave);
      controlsRef.current = null;
    };
  }, []);

  // React to running/reduced/mode changes: freeze, resume from same t, or show
  // the static frame for reduced-motion users who have not pressed Play.
  useEffect(() => {
    runningRef.current = running;
    const controls = controlsRef.current;
    if (!controls) return;
    if (running) {
      controls.start();
    } else {
      controls.stop();
      if (reduced && mode === "auto") controls.staticFrame();
    }
  }, [running, reduced, mode]);

  const toggleMotion = useCallback(() => {
    setMode((prev) => {
      const isRunning = reduced ? prev === "playing" : prev !== "paused";
      return isRunning ? "paused" : "playing";
    });
  }, [reduced]);

  return (
    <div
      className="night-foot__stage"
      ref={stageRef}
      data-motion={running ? "running" : "paused"}
      data-ready={ready ? "true" : "false"}
    >
      <canvas ref={canvasRef} className="night-foot__canvas" aria-hidden="true" />
      <div className="night-foot__overlay">
        <p className="night-foot__line">{line}</p>
        <div className="night-foot__meta">
          <span className="night-foot__clock">
            <span className="night-foot__clock-label">IST</span>{" "}
            <time className="night-foot__time" dateTime={iso ?? undefined}>
              {timeText}
            </time>
          </span>
          <button type="button" className="night-foot__motion" onClick={toggleMotion}>
            {running ? "Pause motion" : "Play motion"}
          </button>
        </div>
      </div>
    </div>
  );
}
