"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { IST_TIME_ZONE } from "@/lib/format";

const secondsFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: IST_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function formatISTTimeSeconds(value: number | null): string | null {
  if (value == null || !Number.isFinite(value)) return null;
  return secondsFmt.format(new Date(value));
}

/** Single 1s ticker for the trip page (countdown + progress rule). */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const ticker = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(ticker);
  }, [active]);

  return now;
}

interface TripToolbarProps {
  variant: "ready" | "loading" | "error";
  routeLabel?: string;
  tone?: string;
  provenanceLabel?: string;
  lastFetchedAt?: number | null;
  nextPollAt?: number;
  pollMs?: number;
  refreshing?: boolean;
  onRefresh?: () => void;
  copied?: "idle" | "ok" | "fail";
  onCopy?: () => void;
}

export function TripToolbar({
  variant,
  routeLabel,
  tone,
  provenanceLabel,
  lastFetchedAt = null,
  nextPollAt = 0,
  pollMs = 30000,
  refreshing = false,
  onRefresh,
  copied = "idle",
  onCopy,
}: TripToolbarProps) {
  const now = useNow(variant === "ready");
  const remainingMs = nextPollAt > 0 ? nextPollAt - now : 0;
  const countdown = nextPollAt > 0 ? Math.max(0, Math.ceil(remainingMs / 1000)) : 0;
  const progress = pollMs > 0 ? Math.min(1, Math.max(0, remainingMs / pollMs)) : 0;
  const updated = formatISTTimeSeconds(lastFetchedAt);

  return (
    <header
      className={`trip-toolbar${tone ? ` trip-tone--${tone}` : ""}`}
      aria-label="Connection controls"
    >
      <Link className="trip-toolbar__back" href="/">
        <span className="trip-toolbar__back-full">← New connection</span>
        <span className="trip-toolbar__back-short">← New</span>
      </Link>

      {variant !== "error" && routeLabel && (
        <span className="trip-toolbar__route">{routeLabel}</span>
      )}

      {variant === "loading" && (
        <span className="trip-toolbar__loading">Checking live status…</span>
      )}

      {variant === "ready" && (
        <div className="trip-toolbar__right">
          <span className="trip-toolbar__live" title="Live feed from the Fog Mode API">
            <span className="trip-toolbar__dot" aria-hidden="true" />
            {provenanceLabel ?? "LIVE"}
          </span>
          <span
            className="trip-toolbar__updated"
            aria-label={updated ? `Updated ${updated} IST` : "Updated time unavailable"}
          >
            {updated ? `Updated ${updated} IST` : "—"}
          </span>
          <span
            className="trip-toolbar__count"
            aria-label={`Next refresh in ${countdown} seconds`}
          >
            {countdown}s
          </span>
          <button
            type="button"
            className="trip-toolbar__icon"
            onClick={onRefresh}
            disabled={refreshing}
            aria-label="Refresh live data"
          >
            <span
              className={`trip-toolbar__spin${refreshing ? " is-spinning" : ""}`}
              aria-hidden="true"
            >
              ↻
            </span>
          </button>
          <button type="button" className="trip-toolbar__copy" onClick={onCopy}>
            {copied === "ok" ? "Copied ✓" : copied === "fail" ? "Copy failed" : "Copy link"}
          </button>
          <span className="sr-only" role="status">
            {copied === "ok" ? "Link copied" : copied === "fail" ? "Copy failed" : ""}
          </span>
        </div>
      )}

      {variant === "ready" && (
        <span
          className="trip-toolbar__progress"
          style={{ transform: `scaleX(${progress})` }}
          aria-hidden="true"
        />
      )}
    </header>
  );
}
