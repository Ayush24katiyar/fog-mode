"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Wraps the hero shell and feeds the pointer position into the `.hero-copy`
 * CSS custom properties so the type drifts a few pixels over the 3D scene.
 * Writes styles directly (no React state) and stays off on touch and reduced
 * motion.
 */
export function HeroCopyMotion({ children }: { children: ReactNode }) {
  const shellRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const shell = shellRef.current;
    const stage = shell?.closest<HTMLElement>(".hero-stage");
    const copy = shell?.querySelector<HTMLElement>(".hero-copy");
    if (!shell || !stage || !copy) return;
    if (!window.matchMedia("(pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let raf = 0;
    let px = 0;
    let py = 0;

    const apply = () => {
      raf = 0;
      copy.style.setProperty("--hero-px", px.toFixed(3));
      copy.style.setProperty("--hero-py", py.toFixed(3));
    };

    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };

    const onPointerMove = (event: PointerEvent) => {
      const rect = stage.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      px = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width - 0.5) * 2));
      py = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height - 0.5) * 2));
      schedule();
    };

    const onPointerLeave = () => {
      px = 0;
      py = 0;
      schedule();
    };

    stage.addEventListener("pointermove", onPointerMove, { passive: true });
    stage.addEventListener("pointerleave", onPointerLeave, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      stage.removeEventListener("pointermove", onPointerMove);
      stage.removeEventListener("pointerleave", onPointerLeave);
    };
  }, []);

  return (
    <div ref={shellRef} className="shell hero-stage__shell">
      {children}
    </div>
  );
}
