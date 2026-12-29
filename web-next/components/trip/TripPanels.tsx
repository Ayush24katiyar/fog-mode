"use client";

import { useEffect, useState } from "react";
import type { AlternativeStatus, AssessTrip, Basis, Decision, RiskState } from "@/lib/types";
import {
  BASIS_HINT,
  BASIS_LABEL,
  BOARDING_BUFFER_SEC,
  IST_TIME_ZONE,
  formatAge,
  formatCompactDuration,
  formatPercent,
  formatISTTime,
  platformChipInfo,
  toMs,
} from "@/lib/format";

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

function safeBasis(basis: Basis): Basis {
  return basis === "measured" || basis === "inferred" || basis === "guessed" ? basis : "guessed";
}

/* ---------- Your change ---------- */

export function ChangeCard({ trip, decision }: { trip: AssessTrip; decision: Decision }) {
  const leg2 = trip.legs[1];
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

  return (
    <section className="trip-card trip-change" aria-labelledby="trip-change-title">
      <div className="trip-card__head">
        <div className="trip-card__heading">
          <p className="trip-kicker">CHANGE</p>
          <h2 id="trip-change-title" className="trip-card__title">
            Your change
          </h2>
        </div>
        <p className="trip-change__station">
          <span className="trip-change__station-name">
            {trip.changeStationName ?? trip.changeStation}
          </span>
          {trip.changeStationName && (
            <span className="trip-change__station-code">{trip.changeStation}</span>
          )}
        </p>
      </div>

      <div className="trip-change__platformbox">
        {platform != null ? (
          <p className="trip-change__platform">
            <span className="trip-change__plabel">PLATFORM</span>
            <span className="trip-change__pnum">{platform}</span>
          </p>
        ) : (
          <p className="trip-change__platform trip-change__platform--none">
            <span className="trip-change__plabel">PLATFORM</span>
            <span>Not announced yet</span>
          </p>
        )}
        {platform != null && tentative && (
          <span
            className="trip-tag trip-tag--tentative"
            title="Platform from the feed — may change; check station displays"
          >
            tentative
          </span>
        )}
      </div>

      <dl className="trip-change__rows">
        {walkSec != null && (
          <div className="trip-change__row">
            <dt>WALK</dt>
            <dd>~{formatCompactDuration(walkSec)} on foot</dd>
          </div>
        )}
        {reachText && (
          <div className="trip-change__row">
            <dt>BE ON PLATFORM BY</dt>
            <dd>
              <strong>{reachText} IST</strong>
            </dd>
          </div>
        )}
        <div className="trip-change__row">
          <dt>CONNECTING TRAIN</dt>
          <dd>
            <strong className="trip-change__train">{leg2.trainNo}</strong>
            {leg2.name ? ` · ${leg2.name}` : ""}
          </dd>
        </div>
      </dl>
    </section>
  );
}

/* ---------- Next trains you can catch ---------- */

interface NextRow {
  key: string;
  trainNo: string;
  name?: string;
  dep: string | number;
  pMake: number;
  status: AlternativeStatus;
  bufferMin: number;
  platform?: string | number;
  platformTentative?: boolean;
  isNextService: boolean;
  highlight: boolean;
}

export function NextTrainsCard({ decision, changeStation }: { decision: Decision; changeStation: string }) {
  const alternatives = Array.isArray(decision.alternatives) ? decision.alternatives : [];
  const next = decision.nextService;
  const rows: NextRow[] = [];
  let skipTrainNo: string | null = null;
  let markedCatchable = false;

  if (next) {
    rows.push({
      key: `next-${next.trainNo}`,
      trainNo: next.trainNo,
      dep: next.dep,
      pMake: next.pMake,
      status: "catchable",
      bufferMin: next.bufferMin,
      platform: next.platform,
      platformTentative: next.platformTentative,
      isNextService: true,
      highlight: true,
    });
    skipTrainNo = next.trainNo;
    markedCatchable = true;
  }

  for (const alt of alternatives) {
    if (skipTrainNo && alt.trainNo === skipTrainNo) continue;
    const catchable = alt.status === "catchable";
    const highlight = !markedCatchable && catchable;
    if (highlight) markedCatchable = true;
    rows.push({
      key: `${alt.trainNo}-${String(alt.dep)}-${rows.length}`,
      trainNo: alt.trainNo,
      name: alt.name,
      dep: alt.dep,
      pMake: alt.pMake,
      status: alt.status,
      bufferMin: alt.bufferMin,
      platform: alt.platform,
      platformTentative: alt.platformTentative,
      isNextService: false,
      highlight,
    });
  }

  return (
    <section className="trip-card trip-next" aria-labelledby="trip-next-title">
      <div className="trip-card__head">
        <div className="trip-card__heading">
          <p className="trip-kicker">NEXT TRAINS</p>
          <h2 id="trip-next-title" className="trip-card__title">
            Next trains you can catch
          </h2>
        </div>
        <span className="trip-card__sub">
          {rows.length > 0 ? `${rows.length} later ${rows.length === 1 ? "train" : "trains"}` : "None found"}
        </span>
      </div>

      {rows.length === 0 ? (
        <div className="trip-next-empty">
          <p className="trip-next-empty__title">No later trains found between these stations</p>
          <p className="trip-next-empty__body">
            Check station displays or ask staff for the next departure from {changeStation || "this station"}.
          </p>
        </div>
      ) : (
        <ul className="trip-next__list">
          {rows.map((row) => {
            const depClock = formatISTTime(row.dep) ?? String(row.dep);
            const chip = platformChipInfo(row.platform, row.platformTentative);
            const catchable = row.status === "catchable";
            const spare = typeof row.bufferMin === "number" && row.bufferMin > 0;
            return (
              <li
                key={row.key}
                className={`trip-next__row${row.isNextService ? " trip-next__row--next" : ""}${
                  row.highlight ? " trip-next__row--best" : ""
                }`}
              >
                <div className="trip-next__time">
                  <span className="trip-next__dep">{depClock}</span>
                  <span className="trip-next__ist">IST</span>
                </div>

                <div className="trip-next__main">
                  <p className="trip-next__train">
                    <strong>{row.trainNo}</strong>
                    {row.name ? ` · ${row.name}` : ""}
                  </p>
                  <div className="trip-next__meta">
                    {row.isNextService && <span className="trip-next__tag">Next service</span>}
                    {!row.isNextService && row.highlight && (
                      <span className="trip-next__tag">Earliest catchable</span>
                    )}
                    {chip && (
                      <span
                        className="trip-next__pf"
                        title={
                          chip.tentative
                            ? "Tentative platform from the feed — may change; check station displays"
                            : "Platform reported by the feed — always check station displays"
                        }
                      >
                        {chip.label}
                        {chip.tentative ? " tentative" : ""}
                      </span>
                    )}
                    {spare && <span>{Math.round(row.bufferMin)} min spare</span>}
                  </div>
                </div>

                <div className="trip-next__odds">
                  <span className="trip-next__pct">{formatPercent(row.pMake)}</span>
                  <span className={`trip-pill trip-pill--${catchable ? "catchable" : "cant"}`}>
                    <span aria-hidden="true">{catchable ? "✓" : "✕"}</span>{" "}
                    {catchable ? "Catchable" : "Can't make it"}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/* ---------- Sources + freshness ---------- */

interface SourcesPanelProps {
  decision: Decision;
  lastFetchedAt: number | null;
  nextPollAt: number;
  refreshing: boolean;
  onRefresh: () => void;
}

export function SourcesPanel({
  decision,
  lastFetchedAt,
  nextPollAt,
  refreshing,
  onRefresh,
}: SourcesPanelProps) {
  const provenance = decision.provenance;
  const sources = Array.isArray(provenance?.sources) ? provenance.sources : [];
  const label = provenance?.label ?? "LIVE";
  const lastChecked = formatISTTimeSeconds(lastFetchedAt);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setNow(Date.now());
    const ticker = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(ticker);
  }, [nextPollAt]);

  const countdown = nextPollAt > 0 ? Math.max(0, Math.ceil((nextPollAt - now) / 1000)) : 0;

  return (
    <section className="trip-card trip-sources" aria-labelledby="trip-sources-title">
      <div className="trip-card__head">
        <div className="trip-card__heading">
          <p className="trip-kicker">SOURCES</p>
          <h2 id="trip-sources-title" className="trip-card__title">
            Where the numbers come from
          </h2>
        </div>
        <span className="trip-live-pill" title="Live feed from the Fog Mode API">
          <span className="trip-live-pill__dot" aria-hidden="true" />
          {label}
        </span>
      </div>

      {sources.length === 0 ? (
        <p className="trip-muted">No sources were attached to this decision.</p>
      ) : (
        <ul className="trip-sources__list">
          {sources.map((source, index) => {
            const basis = safeBasis(source.basis);
            const age =
              typeof source.ageSec === "number" && Number.isFinite(source.ageSec)
                ? formatAge(source.ageSec)
                : "age unknown";
            const observedAt = source.at != null ? formatISTTime(source.at) : null;
            return (
              <li key={`${source.name}-${index}`} className="trip-source">
                <div className="trip-source__main">
                  <span className="trip-source__name">{source.name}</span>
                  <span className="trip-source__age" title={observedAt ? `Observed ${observedAt} IST` : undefined}>
                    {age}
                    {observedAt ? ` · observed ${observedAt} IST` : ""}
                  </span>
                  {source.note && <span className="trip-source__note">{source.note}</span>}
                </div>
                <span className={`basis-chip basis-chip--${basis}`} title={BASIS_HINT[basis]}>
                  {BASIS_LABEL[basis]}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <div className="trip-fresh">
        <div className="trip-fresh__meta">
          <span>
            Last checked{" "}
            <strong className="trip-fresh__time">{lastChecked ? `${lastChecked} IST` : "—"}</strong>
          </span>
          <span className="trip-fresh__count">auto-refresh in {countdown}s</span>
        </div>
        <button
          type="button"
          className="trip-btn trip-btn--refresh"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label="Refresh live data"
        >
          <span className={`trip-refresh__icon${refreshing ? " is-spinning" : ""}`} aria-hidden="true">
            ↻
          </span>
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </div>
    </section>
  );
}

/* ---------- Why this call ---------- */

function formatMargin(margin: string | number): string {
  if (typeof margin === "number") {
    if (!Number.isFinite(margin)) return String(margin);
    return `${margin > 0 ? "+" : ""}${margin}`;
  }
  return String(margin);
}

function safeToken(value: string): string | null {
  const token = value.trim().toLowerCase().replace(/[^a-z_-]/g, "");
  return token ? token : null;
}

export function WhyDetails({ decision }: { decision: Decision }) {
  const explain = Array.isArray(decision.explain) ? decision.explain : [];
  const reasons = Array.isArray(decision.reasons) ? decision.reasons : [];

  return (
    <details className="trip-card trip-why">
      <summary className="trip-why__summary">
        <span className="trip-why__title">Why this call</span>
        <span className="trip-why__hint">
          {explain.length + reasons.length > 0
            ? `${explain.length + reasons.length} rule${explain.length + reasons.length === 1 ? "" : "s"}`
            : "no trace"}
        </span>
      </summary>

      <div className="trip-why__body">
        {explain.length > 0 ? (
          <ol className="trip-why__list">
            {explain.map((item, index) => (
              <li key={`${item.ruleId}-${index}`} className="trip-why__item">
                <div className="trip-why__strip">
                  <code className="trip-why__rule">{item.ruleId}</code>
                  <span className="trip-why__margin">{formatMargin(item.margin)}</span>
                </div>
                <p className="trip-why__sentence">{item.sentence}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="trip-muted">No arithmetic trace was attached to this decision.</p>
        )}

        {reasons.length > 0 && (
          <div className="trip-why__reasons">
            <h3 className="trip-why__subhead">Triggered rules</h3>
            <ul className="trip-why__list">
              {reasons.map((reason, index) => {
                const severity = reason.severity ? safeToken(reason.severity) : null;
                return (
                  <li key={`${reason.ruleId}-${index}`} className="trip-why__item">
                    <div className="trip-why__strip">
                      <code className="trip-why__rule">{reason.ruleId}</code>
                      {severity && (
                        <span className={`trip-why__severity trip-why__severity--${severity}`}>
                          {reason.severity}
                        </span>
                      )}
                    </div>
                    <p className="trip-why__sentence">{reason.text}</p>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </details>
  );
}

/* ---------- Session state history ---------- */

export interface HistoryEntry {
  state: RiskState;
  prev: RiskState | null;
  at: number;
}

export function HistoryList({ history }: { history: HistoryEntry[] }) {
  if (history.length <= 1) return null;

  return (
    <section className="trip-card trip-history" aria-labelledby="trip-history-title">
      <h2 id="trip-history-title" className="trip-card__title">
        State changes this visit
      </h2>
      <ul className="trip-history__list">
        {history.slice(1).map((entry, index) => {
          const clock = formatISTTime(entry.at);
          return (
            <li key={`${entry.at}-${index}`} className="trip-history__item">
              <span className="trip-history__states">
                <span>{entry.prev ?? "UNKNOWN"}</span>
                <span aria-hidden="true">→</span>
                <span>{entry.state}</span>
              </span>
              <span className="trip-history__time">{clock ? `${clock} IST` : ""}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
