"use client";

import { useEffect, useRef, useState } from "react";
import type { AssessTrip, Decision, TripInfo } from "@/lib/types";
import {
  BOARDING_BUFFER_SEC,
  deriveCounterfactual,
  formatCompactDuration,
  formatISTTime,
  toMs,
} from "@/lib/format";

function tripInfoFrom(trip: AssessTrip): TripInfo {
  return {
    title: trip.title,
    changeStation: trip.changeStation,
    changeStationName: trip.changeStationName ?? undefined,
    changePlatform: trip.changePlatform != null ? String(trip.changePlatform) : null,
    changePlatformTentative: trip.changePlatformTentative,
    walkSec: trip.walkSec ?? undefined,
    legs: trip.legs.map((leg) => ({
      trainNo: leg.trainNo,
      name: leg.name ?? undefined,
      from: leg.from,
      to: leg.to,
      platform: leg.platform != null ? String(leg.platform) : undefined,
      delayMin: leg.delayMin ?? undefined,
    })),
  };
}

/** Highlights a poll-changed value for 4 s and strikes the old value beneath it. */
function ChangedValue({
  value,
  className,
  counter,
}: {
  value: string;
  className?: string;
  counter?: boolean;
}) {
  const prevRef = useRef(value);
  const [prev, setPrev] = useState<string | null>(null);

  useEffect(() => {
    if (prevRef.current === value) return;
    const old = prevRef.current;
    prevRef.current = value;
    setPrev(old);
    const timer = window.setTimeout(() => setPrev(null), 4000);
    return () => window.clearTimeout(timer);
  }, [value]);

  return (
    <span
      className={`changed${prev != null ? " is-changed" : ""}${className ? ` ${className}` : ""}${
        counter ? " changed--counter" : ""
      }`}
    >
      <span className="changed__new">{value}</span>
      {prev != null && (
        <span className="changed__old" aria-hidden="true">
          {prev}
        </span>
      )}
    </span>
  );
}

/** Paper change slip: station, platform, be-on-platform time/counterfactual and stub facts. */
export function ChangeSlip({ trip, decision }: { trip: AssessTrip; decision: Decision }) {
  const leg2 = trip.legs[1];
  const change = trip.changeStation;
  const changeName = trip.changeStationName;
  const platform = trip.changePlatform ?? leg2.platform ?? null;
  const tentative = trip.changePlatformTentative;
  const walkSec =
    trip.walkSec != null && Number.isFinite(trip.walkSec)
      ? trip.walkSec
      : typeof decision.parts?.walk === "number" && Number.isFinite(decision.parts.walk)
        ? decision.parts.walk
        : null;
  const depMs = toMs(decision.parts?.depEst);
  const reachMs = depMs != null ? depMs - BOARDING_BUFFER_SEC * 1000 : null;
  const reachText = formatISTTime(reachMs);
  const counterfactual = deriveCounterfactual(decision, tripInfoFrom(trip));

  const platformText = platform != null ? String(platform) : "—";
  const platformSource = tentative
    ? "Tentative — confirm on displays"
    : platform != null
      ? "Feed-reported — confirm on displays"
      : "Not announced — check displays";

  let label: string;
  let cta: string;
  let detail: string | null = null;
  let ctaMode: "time" | "counter" | "none";

  if (decision.state === "MISSED" && counterfactual) {
    label = "What it needed";
    cta = counterfactual.headline;
    detail = counterfactual.detail ?? null;
    ctaMode = "counter";
  } else if (reachText) {
    label = platform != null ? `Be on platform ${platform} by` : "Be on platform by";
    cta = `${reachText} IST`;
    detail = counterfactual
      ? (counterfactual.detail ?? counterfactual.headline)
      : "2 min before expected departure.";
    ctaMode = "time";
  } else if (counterfactual) {
    label = counterfactual.tone === "needed" ? "What it needed" : "What you need";
    cta = counterfactual.headline;
    detail = counterfactual.detail ?? null;
    ctaMode = "counter";
  } else {
    label = platform != null ? `Be on platform ${platform} by` : "Be on platform by";
    cta = "—";
    detail = "Platform time not in feed";
    ctaMode = "none";
  }

  return (
    <section className="slip" aria-labelledby="change-slip-title">
      <div className="slip__main">
        <div className="slip__col slip__col--station">
          <p className="slip__label">Change at</p>
          <div className="slip__station">
            <h2 id="change-slip-title" className="slip__station-name">
              {changeName ?? change}
            </h2>
            {changeName && <span className="slip__station-code">{change}</span>}
          </div>
          <p className="slip__to">
            to train {leg2.trainNo}
            {leg2.name ? ` · ${leg2.name}` : ""}
          </p>
        </div>

        <div className="slip__col slip__col--platform">
          <p className="slip__label">Platform</p>
          <p className="slip__platform">
            <ChangedValue value={platformText} className="slip__platform-value" />
          </p>
          {platform != null && tentative && (
            <span
              className="slip__stamp"
              title="Platform from the feed — may change; check station displays"
            >
              tentative
            </span>
          )}
          {platform == null && <p className="slip__note">Not announced yet</p>}
        </div>

        <div className="slip__col slip__col--cta">
          <p className="slip__label">{label}</p>
          <p className={`slip__cta${ctaMode === "counter" ? " slip__cta--counter" : ""}`}>
            {ctaMode === "time" ? (
              <ChangedValue value={cta} />
            ) : (
              <span>{cta}</span>
            )}
          </p>
          {detail && <p className="slip__detail">{detail}</p>}
        </div>
      </div>

      <aside className="slip__stub" aria-label="Change details">
        <dl className="slip__stub-list">
          <div className="slip__stub-row">
            <dt>Walk</dt>
            <dd>{walkSec != null ? `~${formatCompactDuration(walkSec)} on foot` : "—"}</dd>
          </div>
          <div className="slip__stub-row">
            <dt>Boarding buffer</dt>
            <dd>{BOARDING_BUFFER_SEC / 60} min before departure</dd>
          </div>
          <div className="slip__stub-row">
            <dt>Platform source</dt>
            <dd>{platformSource}</dd>
          </div>
        </dl>
      </aside>
    </section>
  );
}
