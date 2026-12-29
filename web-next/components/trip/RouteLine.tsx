"use client";

import { useEffect, useRef, useState } from "react";

interface RouteLineProps {
  from: string;
  via: string;
  to: string;
  leg1No: string;
  leg2No: string;
}

/** Slim route line; draws once on first reveal. Fully drawn without JS / reduced motion. */
export function RouteLine({ from, via, to, leg1No, leg2No }: RouteLineProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<"static" | "pending" | "draw">("static");

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (typeof window === "undefined") return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || typeof IntersectionObserver === "undefined") return;

    setMode("pending");
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setMode("draw");
          observer.disconnect();
        }
      },
      { threshold: 0.2 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className={`route-line route-line--${mode}`}>
      <svg
        viewBox="0 0 1200 72"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`Route from ${from} via ${via} to ${to}`}
      >
        <path
          pathLength={1}
          className="route-line__path route-line__path--a"
          d="M24 44 H600"
        />
        <path
          pathLength={1}
          className="route-line__path route-line__path--b"
          d="M600 44 H1176"
        />

        <circle cx="24" cy="44" r="4.5" className="route-line__node" />
        <rect
          x="593"
          y="37"
          width="14"
          height="14"
          className="route-line__diamond"
          transform="rotate(45 600 44)"
        />
        <circle cx="1176" cy="44" r="4.5" className="route-line__node" />

        <text x="312" y="22" textAnchor="middle" className="route-line__seg">
          {leg1No}
        </text>
        <text x="888" y="22" textAnchor="middle" className="route-line__seg">
          {leg2No}
        </text>

        <text x="24" y="64" textAnchor="start" className="route-line__code">
          {from}
        </text>
        <text x="600" y="64" textAnchor="middle" className="route-line__code route-line__code--via">
          {via}
        </text>
        <text x="1176" y="64" textAnchor="end" className="route-line__code">
          {to}
        </text>
      </svg>
    </div>
  );
}
