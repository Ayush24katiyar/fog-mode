"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AssessLegInput, AssessResponse, RiskState } from "@/lib/types";
import { STATE_META, formatCompactDuration, formatSlack, platformChipInfo } from "@/lib/format";
import { ApiError, UnavailableError } from "@/lib/api/errors";
import { assessTrip } from "@/lib/api/client";
import { ConnectionStage3D } from "@/components/three/ConnectionStage3D";
import type { StageInput } from "@/components/three/stageModel";
import { RouteHero } from "./RouteHero";
import { VerdictCard } from "./VerdictCard";
import { ChangeCard, HistoryList, NextTrainsCard, SourcesPanel, WhyDetails } from "./TripPanels";
import type { HistoryEntry } from "./TripPanels";

const POLL_MS = 30000;
const STORAGE_KEY = "fogmode:trips";
const MAX_TRIPS = 6;

const TRAIN_RE = /^\d{1,5}$/;
const CODE_RE = /^[A-Za-z]{2,5}$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const STATE_RANK: Record<RiskState, number> = {
  UNKNOWN: 0,
  SAFE: 1,
  WATCH: 2,
  AT_RISK: 3,
  MISSED: 4,
};

interface ParsedTrip {
  l1: string;
  f1: string;
  t1: string;
  d1: string;
  l2: string;
  t2: string;
  d2: string;
  canonical: string;
}

interface StoredTrip {
  q: string;
  title: string;
  savedAt: string;
  state?: string;
}

interface AlertInfo {
  from: RiskState;
  to: RiskState;
}

type AppErrorKind = "unavailable" | "not_configured" | "budget" | "rejected";

interface AppErrorInfo {
  kind: AppErrorKind;
  message: string;
  code?: string;
}

/* ---------- query parsing ---------- */

function isValidDate(value: string): boolean {
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function parseTripParams(params: URLSearchParams): ParsedTrip | null {
  const l1 = (params.get("l1") ?? "").trim();
  const f1 = (params.get("f1") ?? "").trim().toUpperCase();
  const t1 = (params.get("t1") ?? "").trim().toUpperCase();
  const d1 = (params.get("d1") ?? "").trim();
  const l2 = (params.get("l2") ?? "").trim();
  const t2 = (params.get("t2") ?? "").trim().toUpperCase();
  const d2 = (params.get("d2") ?? "").trim();

  if (!TRAIN_RE.test(l1) || !TRAIN_RE.test(l2)) return null;
  if (!CODE_RE.test(f1) || !CODE_RE.test(t1) || !CODE_RE.test(t2)) return null;
  if (!isValidDate(d1) || !isValidDate(d2)) return null;

  const canonical = new URLSearchParams({ l1, f1, t1, d1, l2, t2, d2 }).toString();
  return { l1, f1, t1, d1, l2, t2, d2, canonical };
}

function legsFor(trip: ParsedTrip): [AssessLegInput, AssessLegInput] {
  return [
    { trainNo: trip.l1, from: trip.f1, to: trip.t1, date: trip.d1 },
    { trainNo: trip.l2, from: trip.t1, to: trip.t2, date: trip.d2 },
  ];
}

/* ---------- localStorage (shared contract with components/landing/RecentTrips) ---------- */

function readStoredTrips(): StoredTrip[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const trips: StoredTrip[] = [];
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) continue;
      const record = item as Record<string, unknown>;
      const q = typeof record.q === "string" ? record.q.replace(/^\?/, "").trim() : "";
      const title = typeof record.title === "string" ? record.title.trim() : "";
      const savedAt = typeof record.savedAt === "string" ? record.savedAt : "";
      if (!q || !title) continue;
      const state = typeof record.state === "string" ? record.state : undefined;
      trips.push({ q, title, savedAt, ...(state ? { state } : {}) });
    }
    return trips;
  } catch {
    return [];
  }
}

function writeStoredTrips(trips: StoredTrip[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trips.slice(0, MAX_TRIPS)));
  } catch {
    // Storage can be blocked (private mode / quota); recent trips are best-effort.
  }
}

function saveTripToStorage(trip: ParsedTrip, title: string, state: string): void {
  const existing = readStoredTrips().filter((item) => item.q !== trip.canonical);
  const entry: StoredTrip = {
    q: trip.canonical,
    title,
    savedAt: new Date().toISOString(),
    state,
  };
  writeStoredTrips([entry, ...existing].slice(0, MAX_TRIPS));
}

function forgetTripInStorage(q: string): void {
  writeStoredTrips(readStoredTrips().filter((item) => item.q !== q));
}

/* ---------- errors ---------- */

function errorFrom(err: unknown): AppErrorInfo {
  if (err instanceof ApiError) {
    if (err.code === "LIVE_DATA_NOT_CONFIGURED") {
      return { kind: "not_configured", message: err.message, code: err.code };
    }
    if (err.code === "BUDGET_EXHAUSTED") {
      return { kind: "budget", message: err.message, code: err.code };
    }
    if (
      err.status === 422 ||
      err.code === "VALIDATION_ERROR" ||
      err.code === "TRAIN_NOT_FOUND" ||
      err.code === "STATION_NOT_ON_ROUTE" ||
      err.code === "IMPOSSIBLE_CONNECTION"
    ) {
      return { kind: "rejected", message: err.message, code: err.code };
    }
    return { kind: "unavailable", message: err.message, code: err.code };
  }
  if (err instanceof UnavailableError) {
    return { kind: "unavailable", message: err.message, code: err.reason.toUpperCase() };
  }
  return { kind: "unavailable", message: "Something went wrong while checking this connection." };
}

function isTransientError(info: AppErrorInfo): boolean {
  return info.kind === "unavailable";
}

function isEscalation(prev: RiskState, next: RiskState): boolean {
  return STATE_RANK[next] > STATE_RANK[prev] && STATE_RANK[next] >= STATE_RANK.WATCH;
}

function errorCopy(info: AppErrorInfo | null, invalid: boolean) {
  if (invalid) {
    return {
      title: "This trip link is incomplete",
      message:
        "The address is missing a train number, station code or date. Enter both trains and the change station again and we'll build a fresh link.",
      retry: false,
      editLabel: "Check a connection",
    };
  }
  switch (info?.kind) {
    case "not_configured":
      return {
        title: "Live data isn't connected yet",
        message:
          "The server has no RailRadar API key configured, so live running status can't be fetched. Set RAILRADAR_KEY on the server to turn live checks on.",
        retry: false,
        editLabel: "Edit trip",
      };
    case "budget":
      return {
        title: "Monthly live-data budget reached",
        message:
          "The monthly budget for live train data has run out, so this connection can't be refreshed right now. Try again later.",
        retry: false,
        editLabel: "Edit trip",
      };
    case "rejected":
      return {
        title: "We couldn't check this connection",
        message: info.message || "The server rejected this trip.",
        retry: false,
        editLabel: "Edit trip",
      };
    default:
      return {
        title: "Live data is temporarily unavailable — retrying",
        message:
          "We couldn't reach the live feed. This page retries automatically every 30 seconds — you can also try again now.",
        retry: true,
        editLabel: "Edit trip",
      };
  }
}

/* ---------- stage input (3D diorama props) ---------- */

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function buildStageInput(data: AssessResponse): StageInput {
  const { decision, trip } = data;
  const slackSec = finiteOrNull(decision.slackSec);
  const sigmaSec = finiteOrNull(decision.sigmaSec);
  const walkSec = finiteOrNull(trip.walkSec);
  const leg1Platform = trip.legs[0]?.platform != null ? String(trip.legs[0].platform) : null;
  const leg2Platform = trip.legs[1]?.platform != null ? String(trip.legs[1].platform) : null;
  const changePlatform = trip.changePlatform != null ? String(trip.changePlatform) : leg2Platform;
  const slackText = slackSec == null ? null : `${slackSec < 0 ? "−" : "+"}${formatSlack(slackSec)}`;
  const walkText = walkSec == null ? null : `~${formatCompactDuration(walkSec)} walk`;
  const platformChip =
    platformChipInfo(changePlatform, trip.changePlatformTentative)?.label ?? null;

  return {
    state: decision.state,
    loading: false,
    slackSec,
    sigmaSec,
    walkSec,
    fog: finiteOrNull(decision.parts?.fog),
    leg1TrainNo: trip.legs[0]?.trainNo ?? "",
    leg2TrainNo: trip.legs[1]?.trainNo ?? "",
    leg1Platform,
    changePlatform,
    changePlatformTentative: Boolean(trip.changePlatformTentative),
    stationCode: trip.changeStation,
    slackText,
    walkText,
    platformChip,
    transitionKey: `${decision.state}:${data.assessedAt}`,
  };
}

function loadingStageInput(parsed: ParsedTrip): StageInput {
  return {
    state: "UNKNOWN",
    loading: true,
    slackSec: null,
    sigmaSec: null,
    walkSec: null,
    fog: null,
    leg1TrainNo: parsed.l1,
    leg2TrainNo: parsed.l2,
    leg1Platform: null,
    changePlatform: null,
    changePlatformTentative: false,
    stationCode: parsed.t1,
    slackText: null,
    walkText: null,
    platformChip: null,
    transitionKey: "loading",
  };
}

/* ---------- component ---------- */

export function TripApp() {
  const router = useRouter();
  const [parsed, setParsed] = useState<ParsedTrip | "invalid" | null>(null);
  const [data, setData] = useState<AssessResponse | null>(null);
  const [error, setError] = useState<AppErrorInfo | null>(null);
  const [pollError, setPollError] = useState<AppErrorInfo | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [alert, setAlert] = useState<AlertInfo | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [lastFetchedAt, setLastFetchedAt] = useState<number | null>(null);
  const [nextPollAt, setNextPollAt] = useState(0);
  const [copied, setCopied] = useState<"idle" | "ok" | "fail">("idle");

  const refreshRef = useRef<(force: boolean, manual?: boolean) => Promise<void>>(async () => {});
  const copyTimerRef = useRef<number | null>(null);

  const parsedValid = parsed && parsed !== "invalid" ? parsed : null;
  const stageInput = useMemo<StageInput | null>(
    () => (data ? buildStageInput(data) : null),
    [data]
  );

  useEffect(() => {
    const shell = document.getElementById("trip-shell");
    if (shell) shell.remove();
    const params = new URLSearchParams(window.location.search);
    setParsed(parseTripParams(params) ?? "invalid");
    return () => {
      if (copyTimerRef.current != null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!parsedValid) return;
    const trip = parsedValid;
    const legs = legsFor(trip);
    const controller = new AbortController();

    let cancelled = false;
    let inFlight = false;
    let hasData = false;
    let lastState: RiskState | null = null;
    let localError: AppErrorInfo | null = null;
    let localHistory: HistoryEntry[] = [];
    let nextPoll = Date.now() + POLL_MS;

    const titleFor = (state: RiskState) => `${state} · ${trip.l1} → ${trip.l2} · Fog Mode`;

    const fetchNow = async (force: boolean, manual = false): Promise<void> => {
      if (cancelled || inFlight) return;
      inFlight = true;
      if (manual) setRefreshing(true);
      try {
        const res = await assessTrip({ legs, force }, { signal: controller.signal });
        if (cancelled) return;

        hasData = true;
        localError = null;
        const nowMs = Date.now();
        setData(res);
        setError(null);
        setPollError(null);
        setLastFetchedAt(nowMs);
        nextPoll = nowMs + POLL_MS;
        setNextPollAt(nextPoll);

        const title = res.trip?.title || `${trip.l1} → ${trip.l2} via ${trip.t1}`;
        saveTripToStorage(trip, title, res.decision.state);

        const nextState = res.decision.state;
        if (lastState === null) {
          lastState = nextState;
          localHistory = [{ state: nextState, prev: null, at: nowMs }];
          setHistory(localHistory);
          document.title = titleFor(nextState);
        } else if (nextState !== lastState) {
          const prev = lastState;
          lastState = nextState;
          localHistory = [...localHistory, { state: nextState, prev, at: nowMs }];
          setHistory(localHistory);
          document.title = titleFor(nextState);
          if (isEscalation(prev, nextState)) {
            setAlert({ from: prev, to: nextState });
          }
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof UnavailableError && err.reason === "aborted") return;
        const info = errorFrom(err);
        localError = info;
        if (hasData) {
          setPollError(info);
        } else {
          setError(info);
        }
      } finally {
        inFlight = false;
        if (!cancelled) {
          nextPoll = Date.now() + POLL_MS;
          setNextPollAt(nextPoll);
          if (manual) setRefreshing(false);
        }
      }
    };

    refreshRef.current = (force, manual) => fetchNow(force, manual === true);

    void fetchNow(false);

    const ticker = window.setInterval(() => {
      const now = Date.now();
      if (document.hidden || inFlight) return;
      if (localError && !isTransientError(localError)) return;
      if (now >= nextPoll) void fetchNow(false);
    }, 1000);

    const onVisibility = () => {
      if (document.hidden) return;
      if (localError && !isTransientError(localError)) return;
      void fetchNow(false);
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(ticker);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [parsedValid]);

  const onManualRefresh = () => {
    void refreshRef.current(true, true);
  };

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
    if (copyTimerRef.current != null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied("idle"), 2000);
  };

  const onForget = () => {
    if (parsedValid) forgetTripInStorage(parsedValid.canonical);
    router.push("/#check");
  };

  if (parsed === null) return null;

  const renderError = (info: AppErrorInfo | null, invalid: boolean) => {
    const copy = errorCopy(info, invalid);
    return (
      <div className="trip__inner">
        <h1 className="sr-only">Your connection</h1>
        <header className="trip-top">
          <Link className="trip-top__back" href="/#check">
            ← New connection
          </Link>
        </header>
        <section className="trip-card trip-error" role="alert">
          <p className="eyebrow">YOUR CONNECTION</p>
          <h2 className="trip-error__title">{copy.title}</h2>
          <p className="trip-error__text">{copy.message}</p>
          <div className="trip-error__actions">
            {copy.retry && (
              <button
                type="button"
                className="trip-btn trip-btn--primary"
                onClick={() => void refreshRef.current(false, true)}
              >
                Try again
              </button>
            )}
            <Link className={`trip-btn${!copy.retry ? " trip-btn--primary" : ""}`} href="/#check">
              {copy.editLabel}
            </Link>
          </div>
        </section>
      </div>
    );
  };

  if (parsed === "invalid") {
    return renderError(null, true);
  }

  if (!data) {
    if (error) return renderError(error, false);

    return (
      <div className="trip__inner">
        <h1 className="sr-only">Your connection</h1>
        <header className="trip-top">
          <Link className="trip-top__back" href="/#check">
            ← New connection
          </Link>
          <span className="trip-top__loading">Live check</span>
        </header>
        <ConnectionStage3D {...loadingStageInput(parsed)} />
        <section className="trip-card trip-loading" aria-busy="true" aria-live="polite">
          <p className="eyebrow">YOUR CONNECTION</p>
          <p className="trip-loading__route">
            <span className="trip-loading__leg">
              <strong>{parsed.l1}</strong> {parsed.f1} → {parsed.t1}
            </span>
            <span className="trip-loading__sep" aria-hidden="true">
              ·
            </span>
            <span className="trip-loading__leg">
              <strong>{parsed.l2}</strong> {parsed.t1} → {parsed.t2}
            </span>
          </p>
          <p className="trip-loading__status">
            <span className="trip-loading__pulse" aria-hidden="true" /> Checking live running status…
          </p>
          <div className="trip-skel trip-skel--hero" aria-hidden="true" />
          <div className="trip-skel trip-skel--line" aria-hidden="true" />
          <div className="trip-skel trip-skel--line trip-skel--short" aria-hidden="true" />
          <div className="trip-skel trip-skel--card" aria-hidden="true" />
        </section>
      </div>
    );
  }

  const alertMeta = alert ? STATE_META[alert.to] ?? STATE_META.UNKNOWN : null;
  const provenanceLabel = data.decision.provenance?.label ?? "LIVE";

  return (
    <div className="trip__inner">
      <h1 className="sr-only">Your connection</h1>

      {alert && alertMeta && (
        <div className={`trip-alert trip-tone--${alertMeta.tone}`} role="alert">
          <span className="trip-alert__lamp" aria-hidden="true" />
          <div className="trip-alert__body">
            <p className="trip-alert__title">Heads-up — your connection is now {alertMeta.word}</p>
            <p className="trip-alert__sub">
              {alertMeta.headline}. Previously {STATE_META[alert.from]?.word ?? alert.from}.
            </p>
          </div>
          <button
            type="button"
            className="trip-alert__dismiss"
            onClick={() => setAlert(null)}
            aria-label="Dismiss alert"
          >
            ✕
          </button>
        </div>
      )}

      <header className="trip-top">
        <Link className="trip-top__back" href="/#check">
          ← New connection
        </Link>
        <div className="trip-top__actions">
          <span className="trip-live-pill" title="Live feed from the Fog Mode API">
            <span className="trip-live-pill__dot" aria-hidden="true" />
            {provenanceLabel}
          </span>
          <button type="button" className="trip-btn" onClick={() => void onCopy()}>
            {copied === "ok" ? "Copied ✓" : copied === "fail" ? "Copy failed" : "Copy link"}
          </button>
          <button type="button" className="trip-linkbtn" onClick={onForget}>
            Forget trip
          </button>
        </div>
        <span className="sr-only" role="status">
          {copied === "ok" ? "Link copied" : copied === "fail" ? "Copy failed" : ""}
        </span>
      </header>

      {pollError && (
        <p className="trip-notice" role="status">
          {isTransientError(pollError)
            ? "Couldn't refresh — retrying"
            : `Couldn't refresh — ${pollError.message}`}
        </p>
      )}

      {stageInput && <ConnectionStage3D {...stageInput} />}
      <VerdictCard decision={data.decision} trip={data.trip} />
      <RouteHero trip={data.trip} />
      <ChangeCard trip={data.trip} decision={data.decision} />
      <NextTrainsCard decision={data.decision} changeStation={data.trip.changeStation} />
      <SourcesPanel
        decision={data.decision}
        lastFetchedAt={lastFetchedAt}
        nextPollAt={nextPollAt}
        refreshing={refreshing}
        onRefresh={onManualRefresh}
      />
      <WhyDetails decision={data.decision} />
      <HistoryList history={history} />
    </div>
  );
}
