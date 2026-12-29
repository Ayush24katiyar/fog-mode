"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { Decision } from "@/lib/types";
import {
  STATE_META,
  clamp01,
  formatCompactDuration,
  formatSlack,
} from "@/lib/format";
import { StateGlyph } from "./StateGlyph";

function wholePct(value: number): string {
  return `${Math.round(clamp01(value) * 100)}%`;
}

/**
 * Counts a 0..1 probability from 0 (mount) or from the previous value (later
 * updates) with easeOutCubic. Reduced motion jumps straight to the value.
 */
function useCountUp(value: number | null): number | null {
  const [display, setDisplay] = useState<number | null>(() => {
    if (value == null) return null;
    if (typeof window === "undefined") return value;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? value : 0;
  });
  const prevRef = useRef<number | null>(null);

  useEffect(() => {
    if (value == null) {
      prevRef.current = null;
      setDisplay(null);
      return;
    }
    const from = prevRef.current;
    prevRef.current = value;
    if (typeof window === "undefined") {
      setDisplay(value);
      return;
    }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || (from != null && from === value)) {
      setDisplay(value);
      return;
    }
    const start = from == null ? 0 : from;
    const duration = from == null ? 900 : 700;
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const progress = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(start + (value - start) * eased);
      if (progress < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return display;
}

/** Verdict broadside: state word, headline, probability lead, ruler gauge and ledger. */
export function ResultSheet({ decision }: { decision: Decision }) {
  const meta = STATE_META[decision.state] ?? STATE_META.UNKNOWN;
  const pMake =
    typeof decision.pMake === "number" && Number.isFinite(decision.pMake)
      ? clamp01(decision.pMake)
      : null;
  const pLowRaw =
    typeof decision.pLow === "number" && Number.isFinite(decision.pLow)
      ? clamp01(decision.pLow)
      : null;
  const pMakeText = pMake == null ? "—" : wholePct(pMake);
  const pLowText = pLowRaw == null ? "—" : wholePct(pLowRaw);
  const counted = useCountUp(pMake);
  const pMakeCountText = counted == null ? "—" : `${Math.round(clamp01(counted) * 100)}%`;

  const prevStateRef = useRef(decision.state);
  const [flashKey, setFlashKey] = useState(0);
  useEffect(() => {
    if (prevStateRef.current !== decision.state) {
      prevStateRef.current = decision.state;
      setFlashKey((key) => key + 1);
    }
  }, [decision.state]);

  const bandLow = pMake != null && pLowRaw != null ? Math.min(pLowRaw, pMake) : null;
  const bandLeft = bandLow == null ? 0 : bandLow * 100;
  const rawBandWidth = pMake != null && bandLow != null ? Math.max(0, (pMake - bandLow) * 100) : 0;
  const bandWidth = Math.max(rawBandWidth, 0.25);
  const visibleBandLeft = Math.min(bandLeft, 100 - bandWidth);
  const markerLeft = pMake == null ? null : pMake * 100;

  const slackSec =
    typeof decision.slackSec === "number" && Number.isFinite(decision.slackSec)
      ? decision.slackSec
      : null;
  const slackText =
    slackSec == null
      ? "—"
      : `${slackSec < 0 ? "−" : "+"}${formatSlack(slackSec).replace(/ (?:short )?of slack$/, "")}`;
  const sigmaText =
    typeof decision.sigmaSec === "number" && Number.isFinite(decision.sigmaSec)
      ? `±${formatCompactDuration(decision.sigmaSec)}`
      : "—";

  const gaugeLabel =
    `Probability you make it ${pMakeText}; 90% worst case ${pLowText}. ` +
    `Shaded band ${
      bandLow == null || pMake == null ? "unavailable" : `from ${wholePct(bandLow)} to ${pMakeText}`
    }. ` +
    "State thresholds at 40%, 50% and 60%.";

  return (
    <section className="result" aria-labelledby="result-title" data-state={decision.state}>
      {flashKey > 0 && <span key={flashKey} className="sheetsweep" aria-hidden="true" />}

      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {`State ${meta.word}: ${meta.headline}. Chance you make it ${pMakeText}; 90% worst case ${pLowText}.`}
      </p>

      <div className="result__grid">
        <div className="result__left">
          <p className="result__state">
            <span className="result__lamp" aria-hidden="true" />
            <span className="result__glyph" aria-hidden="true">
              <StateGlyph state={decision.state} size={22} />
            </span>
            <span className="result__word">{meta.word}</span>
          </p>
          <h2 id="result-title" className="result__headline">
            {meta.headline}
          </h2>
          <p className="result__hint">{meta.hint}</p>
        </div>

        <div className="result__right">
          <p className="result__pct" aria-hidden="true">
            {pMakeCountText}
          </p>
          <p className="result__caption">chance you make it</p>

          <div className="ruler" role="img" aria-label={gaugeLabel}>
            <div className="ruler__plot" aria-hidden="true">
              <span className="ruler__base" />
              <span className="ruler__zones">
                <span className="ruler__zone ruler__zone--risk" style={{ left: "0%", width: "40%" }} />
                <span className="ruler__zone ruler__zone--watch" style={{ left: "40%", width: "10%" }} />
                <span className="ruler__zone ruler__zone--hold" style={{ left: "50%", width: "10%" }} />
                <span className="ruler__zone ruler__zone--safe" style={{ left: "60%", width: "40%" }} />
              </span>
              {pMake != null && bandLow != null && (
                <span
                  className="ruler__band"
                  style={{ left: `${visibleBandLeft}%`, width: `${bandWidth}%` }}
                />
              )}
              {pLowRaw != null && (
                <span className="ruler__p-low" style={{ left: `${pLowRaw * 100}%` }} />
              )}
              {markerLeft != null && (
                <span
                  className="ruler__marker"
                  style={{ left: `${markerLeft}%` } as CSSProperties}
                />
              )}
              <span className="ruler__tick" style={{ left: "40%" }} />
              <span className="ruler__tick" style={{ left: "50%" }} />
              <span className="ruler__tick" style={{ left: "60%" }} />
            </div>
            <div className="ruler__ticks" aria-hidden="true">
              <span className="ruler__end ruler__end--start">0</span>
              <span className="ruler__ticklabel" style={{ left: "40%" }}>
                40
              </span>
              <span className="ruler__ticklabel" style={{ left: "50%" }}>
                50
              </span>
              <span className="ruler__ticklabel" style={{ left: "60%" }}>
                60
              </span>
              <span className="ruler__end ruler__end--end">100</span>
            </div>
          </div>
          <p className="result__note">Verdict steps on the 90% worst case at 40 · 50 · 60.</p>
        </div>
      </div>

      <dl className="result__ledger">
        <div className="result__ledger-item">
          <dt>90% worst case</dt>
          <dd>{pLowText}</dd>
        </div>
        <div className="result__ledger-item">
          <dt>Slack</dt>
          <dd className={slackSec != null && slackSec < 0 ? "is-short" : undefined}>{slackText}</dd>
        </div>
        <div className="result__ledger-item">
          <dt>Uncertainty</dt>
          <dd>{sigmaText}</dd>
        </div>
      </dl>
    </section>
  );
}
