import type { AssessTrip, AssessTripLeg } from "@/lib/types";
import { formatCompactDuration, formatDelayWords, formatISTTime, platformChipInfo } from "@/lib/format";

function delayLabel(delayMin: number | null): string | null {
  if (delayMin == null || !Number.isFinite(delayMin)) return null;
  if (Math.abs(delayMin) < 0.5) return "On time";
  return delayMin > 0 ? `${formatDelayWords(delayMin)} late` : `${formatDelayWords(delayMin)} early`;
}

function delayTone(delayMin: number | null): string {
  if (delayMin == null || !Number.isFinite(delayMin)) return "";
  if (Math.abs(delayMin) < 0.5) return " is-ontime";
  return delayMin > 0 ? " is-late" : " is-early";
}

function LegMeta({
  leg,
  platform,
  tentative,
  platformLabel,
}: {
  leg: AssessTripLeg;
  platform: number | null;
  tentative: boolean;
  platformLabel: string;
}) {
  const dep = formatISTTime(leg.schedDep);
  const arr = formatISTTime(leg.schedArr);
  const chip = platformChipInfo(platform, tentative);
  const delay = delayLabel(leg.delayMin);

  return (
    <div className="trip-leg__meta">
      <span className="trip-leg__times">
        <span className="trip-leg__time">
          <span className="trip-leg__mlabel">DEP</span>
          <strong>{dep ?? "—"}</strong>
        </span>
        {leg.schedArr != null && (
          <span className="trip-leg__time">
            <span className="trip-leg__mlabel">ARR</span>
            <strong>{arr ?? "—"}</strong>
          </span>
        )}
        <span className="trip-leg__ist">IST</span>
      </span>
      {chip && (
        <span className="trip-leg__pf">
          <span className="trip-leg__mlabel">{platformLabel}</span> <strong>{chip.platform}</strong>
          {chip.tentative && <span className="trip-tag trip-tag--tentative">tentative</span>}
        </span>
      )}
      {delay && <span className={`trip-leg__delay${delayTone(leg.delayMin)}`}>{delay}</span>}
    </div>
  );
}

/** Route hero: both trains, scheduled times and the horizontal SVG route line. */
export function RouteHero({ trip }: { trip: AssessTrip }) {
  const [leg1, leg2] = trip.legs;
  const change = trip.changeStation || leg2.from || leg1.to;
  const changeName = trip.changeStationName;
  const changePlatform = trip.changePlatform ?? leg2.platform ?? null;
  const changeTentative = trip.changePlatformTentative;
  const walk = trip.walkSec != null ? formatCompactDuration(trip.walkSec) : null;

  return (
    <section className="trip-route" aria-labelledby="trip-route-title">
      <div className="trip-route__head">
        <p className="eyebrow">YOUR CONNECTION</p>
        <h2 id="trip-route-title" className="trip-route__title">
          <span className="trip-route__trains">
            {leg1.trainNo} <span className="trip-route__arrow" aria-hidden="true">→</span> {leg2.trainNo}
          </span>
          <span className="trip-route__via">
            via <em className="trip-route__via-code">{change}</em>
          </span>
        </h2>
      </div>

      <div className="trip-legs">
        <article className="trip-leg">
          <p className="trip-leg__label">FIRST TRAIN</p>
          <p className="trip-leg__no">{leg1.trainNo}</p>
          <p className="trip-leg__stations">
            {leg1.from} <span aria-hidden="true">→</span> {leg1.to}
          </p>
          {leg1.name && <p className="trip-leg__name">{leg1.name}</p>}
          <LegMeta
            leg={leg1}
            platform={leg1.platform}
            tentative={false}
            platformLabel="ARR PF"
          />
        </article>

        <article className="trip-leg trip-leg--second">
          <p className="trip-leg__label">CONNECTING TRAIN</p>
          <p className="trip-leg__no">{leg2.trainNo}</p>
          <p className="trip-leg__stations">
            {leg2.from} <span aria-hidden="true">→</span> {leg2.to}
          </p>
          {leg2.name && <p className="trip-leg__name">{leg2.name}</p>}
          <LegMeta
            leg={leg2}
            platform={changePlatform}
            tentative={changeTentative}
            platformLabel="DEP PF"
          />
        </article>
      </div>

      <div className="trip-railwrap">
        <svg
          className="trip-rail"
          viewBox="0 0 640 112"
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label={`Route from ${leg1.from} via ${change} to ${leg2.to}`}
        >
          <defs>
            <radialGradient id="trip-change-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#ffc978" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#ffb45e" stopOpacity="0" />
            </radialGradient>
          </defs>

          <line x1="48" y1="60" x2="592" y2="60" className="trip-rail__bed" />
          <line x1="48" y1="60" x2="592" y2="60" className="trip-rail__flow" />

          <circle cx="48" cy="60" r="7" className="trip-rail__node" />
          <circle cx="320" cy="60" r="24" fill="url(#trip-change-glow)" className="trip-rail__halo" />
          <circle cx="320" cy="60" r="9" className="trip-rail__ping" />
          <circle cx="320" cy="60" r="9" className="trip-rail__node trip-rail__node--change" />
          <circle cx="592" cy="60" r="7" className="trip-rail__node" />

          <g className="trip-rail__train-enter trip-rail__train-enter--a">
            <g className="trip-rail__train trip-rail__train--a">
              <rect x="148" y="48" width="34" height="16" rx="5" />
              <rect x="157" y="52" width="9" height="8" rx="2" className="trip-rail__train-window" />
            </g>
          </g>
          <g className="trip-rail__train-enter trip-rail__train-enter--b">
            <g className="trip-rail__train trip-rail__train--b">
              <rect x="458" y="48" width="34" height="16" rx="5" />
              <rect x="467" y="52" width="9" height="8" rx="2" className="trip-rail__train-window" />
            </g>
          </g>

          <text x="48" y="36" textAnchor="start" className="trip-rail__code">
            {leg1.from}
          </text>
          <text x="320" y="30" textAnchor="middle" className="trip-rail__code trip-rail__code--change">
            {change}
          </text>
          <text x="592" y="36" textAnchor="end" className="trip-rail__code">
            {leg2.to}
          </text>
          <text x="320" y="98" textAnchor="middle" className="trip-rail__change-label">
            change
          </text>
        </svg>
      </div>

      <p className="trip-route__change">
        Change at <strong>{changeName ?? change}</strong>
        {walk && (
          <>
            <span aria-hidden="true"> · </span>
            <span>~{walk} walk between platforms</span>
          </>
        )}
      </p>
    </section>
  );
}
