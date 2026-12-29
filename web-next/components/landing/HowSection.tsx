"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

const STEPS = [
  {
    title: "Live first",
    text: "RailRadar supplies both schedules and the first train's live running status: delay, observed position and platform. Expected arrival (arrEst) starts from the live figure, not the timetable.",
  },
  {
    title: "Fog matters",
    text: "Open-Meteo hourly visibility, temperature and dew point at the nearest mapped airport proxy stretch the platform-walk estimate — up to half again, plus a fog buffer of round(25 × fogRisk) minutes. Airports are proxies, not line-side sensors; only four stations have a published winter prior, December to February.",
  },
  {
    title: "Say it honestly",
    text: "slack = depEst − arrEst − walk, and pMake = Φ(slack / σ). pLow = Φ(slack / σ − 1.28) is the 90% worst case. Live data older than 600 seconds is stale: arrival uncertainty widens and a raw AT_RISK is capped at WATCH. Every source is labelled measured, inferred or guessed.",
  },
] as const;

/* ---------- CDF chart geometry (pMake = Φ(z) across -3σ..+3σ) ---------- */

const CDF_X0 = 64;
const CDF_X1 = 560;
const CDF_Y0 = 600;
const CDF_Y1 = 400;
const Z_MIN = -3;
const Z_MAX = 3;
const Z_MARK = 0.9;
const Z_LOW = Z_MARK - 1.28; // slack / σ − 1.28

/** Standard normal CDF via the Abramowitz–Stegun 7.1.26 erf approximation. */
function normCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - p : p;
}

const xForZ = (z: number): number => CDF_X0 + ((z - Z_MIN) / (Z_MAX - Z_MIN)) * (CDF_X1 - CDF_X0);
const yForP = (p: number): number => CDF_Y0 - p * (CDF_Y0 - CDF_Y1);

const CDF_POINTS = Array.from({ length: 41 }, (_, index) => {
  const z = Z_MIN + (index * (Z_MAX - Z_MIN)) / 40;
  return { z, x: xForZ(z), y: yForP(normCdf(z)) };
});

const CURVE_D = CDF_POINTS.map(
  (point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`
).join(" ");

const X_LOW = xForZ(Z_LOW);
const Y_LOW = yForP(normCdf(Z_LOW));
const TAIL_D = [
  `M ${CDF_X0} ${CDF_Y0}`,
  ...CDF_POINTS.filter((point) => point.z < Z_LOW).map(
    (point) => `L ${point.x.toFixed(1)} ${point.y.toFixed(1)}`
  ),
  `L ${X_LOW.toFixed(1)} ${Y_LOW.toFixed(1)}`,
  `L ${X_LOW.toFixed(1)} ${CDF_Y0}`,
  "Z",
].join(" ");

const X_MARK = xForZ(Z_MARK);
const Y_MARK = yForP(normCdf(Z_MARK));

const GRID_Z = [-3, -2, -1, 0, 1, 2, 3] as const;

export function HowSection() {
  const [active, setActive] = useState<number | null>(null);
  const entryRefs = useRef<Array<HTMLElement | null>>([]);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const step = Number(entry.target.getAttribute("data-step"));
          if (!Number.isNaN(step)) setActive(step);
        }
      },
      { rootMargin: "-35% 0px -50% 0px", threshold: 0 }
    );

    entryRefs.current.forEach((entry) => {
      if (entry) observer.observe(entry);
    });
    return () => observer.disconnect();
  }, []);

  const groupClass = (step: number) =>
    `fig-group${active !== null && active !== step ? " is-dim" : ""}`;

  return (
    <section className="how-section" id="how" aria-labelledby="how-title">
      <div className="shell how-section__grid">
        <div className="how-figure-col">
          <figure className="how-figure">
            <svg
              className="how-figure__svg"
              viewBox="0 0 600 700"
              role="img"
              aria-labelledby="how-figure-title how-figure-desc"
            >
              <title id="how-figure-title">Slack and the connection probability</title>
              <desc id="how-figure-desc">
                Side elevation: Train 01 arrives at the change station, the fog-adjusted platform walk is added, then
                Train 02 departs. Slack equals departure minus arrival minus walk. Below, a normal curve of pMake with
                the shaded left tail from slack over sigma minus 1.28 marked pLow, the 90% worst case.
              </desc>
              <defs>
                <marker
                  id="fig-arrow"
                  viewBox="0 0 8 8"
                  refX="7"
                  refY="4"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M0 0 L8 4 L0 8 Z" fill="#16130e" />
                </marker>
                <marker
                  id="fig-arrow-amber"
                  viewBox="0 0 8 8"
                  refX="7"
                  refY="4"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M0 0 L8 4 L0 8 Z" fill="#8a4b00" />
                </marker>
              </defs>

              <g className="fig-base">
                <text x="32" y="26" className="fig-label fig-label--muted">
                  FIG. 1 · CONNECTION WINDOW
                </text>

                <line x1="32" y1="220" x2="568" y2="220" className="fig-rail" />
                <line x1="32" y1="226" x2="568" y2="226" className="fig-rail" />

                <line x1={CDF_X0} y1={CDF_Y1} x2={CDF_X0} y2={CDF_Y0} className="fig-axis" />
                <line x1={CDF_X0} y1={CDF_Y0} x2={CDF_X1} y2={CDF_Y0} className="fig-axis" />
                <line x1={CDF_X0} y1={yForP(0.5)} x2={CDF_X1} y2={yForP(0.5)} className="fig-grid" />
                <line x1={CDF_X0} y1={CDF_Y1} x2={CDF_X1} y2={CDF_Y1} className="fig-grid" />

                <text x={CDF_X0 - 10} y={CDF_Y0 + 4} textAnchor="end" className="fig-label">
                  0
                </text>
                <text x={CDF_X0 - 10} y={yForP(0.5) + 4} textAnchor="end" className="fig-label">
                  0.5
                </text>
                <text x={CDF_X0 - 10} y={CDF_Y1 + 4} textAnchor="end" className="fig-label">
                  1
                </text>

                {GRID_Z.map((z) => (
                  <line
                    key={z}
                    x1={xForZ(z)}
                    y1={CDF_Y0}
                    x2={xForZ(z)}
                    y2={CDF_Y0 + 5}
                    className="fig-axis"
                  />
                ))}

                <text x={CDF_X0} y={CDF_Y0 + 22} textAnchor="start" className="fig-label">
                  −3<tspan className="fig-greek">σ</tspan>
                </text>
                <text x={xForZ(0)} y={CDF_Y0 + 22} textAnchor="middle" className="fig-label">
                  0
                </text>
                <text x={CDF_X1} y={CDF_Y0 + 22} textAnchor="end" className="fig-label">
                  +3<tspan className="fig-greek">σ</tspan>
                </text>
                <text x={(CDF_X0 + CDF_X1) / 2} y={CDF_Y0 + 44} textAnchor="middle" className="fig-label fig-label--muted">
                  slack / <tspan className="fig-greek">σ</tspan>
                </text>
              </g>

              <g className={groupClass(0)} data-step="0">
                <text x="48" y="164" className="fig-label fig-label--strong">
                  TRAIN 01
                </text>
                <rect x="48" y="176" width="184" height="42" className="fig-car" />
                {[60, 82, 104, 126, 148, 170, 192].map((x) => (
                  <rect key={x} x={x} y="189" width="12" height="12" className="fig-window" />
                ))}
                <line x1="300" y1="250" x2="300" y2="292" className="fig-dim-tick" />
                <text x="300" y="310" textAnchor="middle" className="fig-label fig-label--strong">
                  arrEst
                </text>
              </g>

              <g className={groupClass(1)} data-step="1">
                <line x1="300" y1="62" x2="300" y2="240" className="fig-station" />
                <text x="300" y="52" textAnchor="middle" className="fig-label fig-label--strong">
                  CHANGE STATION
                </text>
                <line x1="236" y1="197" x2="368" y2="197" className="fig-flow" markerEnd="url(#fig-arrow-amber)" />
                <line x1="300" y1="264" x2="378" y2="264" className="fig-dim" markerEnd="url(#fig-arrow)" />
                <line x1="378" y1="256" x2="378" y2="272" className="fig-dim-tick" />
                <text x="339" y="254" textAnchor="middle" className="fig-label">
                  walk
                </text>
                <text x="339" y="286" textAnchor="middle" className="fig-label fig-label--muted">
                  walk + fog
                </text>
              </g>

              <g className={groupClass(2)} data-step="2">
                <text x="376" y="164" className="fig-label fig-label--strong">
                  TRAIN 02
                </text>
                <rect x="376" y="176" width="176" height="42" className="fig-car" />
                {[388, 410, 432, 454, 476, 498, 520].map((x) => (
                  <rect key={x} x={x} y="189" width="12" height="12" className="fig-window" />
                ))}
                <line x1="446" y1="250" x2="446" y2="292" className="fig-dim-tick" />
                <text x="446" y="310" textAnchor="middle" className="fig-label fig-label--strong">
                  depEst
                </text>
                <line x1="378" y1="264" x2="446" y2="264" className="fig-dim" markerEnd="url(#fig-arrow)" />
                <line x1="378" y1="256" x2="378" y2="272" className="fig-dim-tick" />
                <text x="412" y="254" textAnchor="middle" className="fig-label">
                  slack
                </text>

                <text x="64" y="352" className="fig-formula">
                  pMake = Φ(slack / σ)
                </text>
                <path d={CURVE_D} className="fig-curve" />
                <path d={TAIL_D} className="fig-tail" />
                <line x1={X_LOW} y1={Y_LOW} x2={X_LOW} y2={CDF_Y0} className="fig-lowline" />
                <line x1={X_MARK} y1={CDF_Y0} x2={X_MARK} y2={Y_MARK} className="fig-markline" />
                <circle cx={X_MARK} cy={Y_MARK} r="4.5" className="fig-dot" />
                <text x={X_MARK - 10} y={Y_MARK - 12} textAnchor="end" className="fig-label">
                  slack / <tspan className="fig-greek">σ</tspan>
                </text>
                <text x="64" y="426" className="fig-formula fig-formula--red">
                  pLow = Φ(slack / σ − 1.28)
                </text>
                <text x="64" y="444" className="fig-label fig-label--red">
                  90% worst case
                </text>
                <path d={`M 258 440 L ${(X_LOW - 2).toFixed(1)} ${(Y_LOW + 8).toFixed(1)}`} className="fig-leader" />
              </g>
            </svg>
          </figure>
        </div>

        <div className="how-entries">
          <p className="kicker">HOW IT WORKS</p>
          <h2 id="how-title" className="section-title how-title">
            Live rails, winter fog, <span className="how-title__em">honest</span> maths.
          </h2>
          <p className="section-sub how-sub">
            A late first train, a fogged-in platform walk and a live feed become one probability and a 90% worst
            case. Here is the arithmetic, in the open.
          </p>

          <div className="how-log">
            {STEPS.map((step, index) => (
              <article
                key={step.title}
                className={`log-entry${active === index ? " is-active" : ""}`}
                data-step={index}
                ref={(node) => {
                  entryRefs.current[index] = node;
                }}
              >
                <span className="log-entry__num" aria-hidden="true">
                  0{index + 1}
                </span>
                <div className="log-entry__body">
                  <h3 className="log-entry__title">{step.title}</h3>
                  <p className="log-entry__text">{step.text}</p>
                </div>
              </article>
            ))}
          </div>

          <Link className="text-link how-link" href="/how-it-works/">
            Full method and sources <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
