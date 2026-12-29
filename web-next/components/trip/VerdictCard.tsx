import type { AssessTrip, Decision, TripInfo } from "@/lib/types";
import {
  STATE_META,
  clamp01,
  deriveCounterfactual,
  formatCompactDuration,
  formatSlack,
} from "@/lib/format";
import { SignalLamp3D } from "@/components/three/SignalLamp3D";
import { StateGlyph } from "./StateGlyph";

function wholePct(value: number): string {
  return `${Math.round(clamp01(value) * 100)}%`;
}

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

/** Hero verdict card: 3D signal lamp, state word, serif headline, probability lead, gauge band, slack and counterfactual. */
export function VerdictCard({ decision, trip }: { decision: Decision; trip: AssessTrip }) {
  const meta = STATE_META[decision.state] ?? STATE_META.UNKNOWN;
  const pMake = typeof decision.pMake === "number" && Number.isFinite(decision.pMake) ? clamp01(decision.pMake) : null;
  const pLowRaw =
    typeof decision.pLow === "number" && Number.isFinite(decision.pLow) ? clamp01(decision.pLow) : null;
  const pMakeText = pMake == null ? "—" : wholePct(pMake);
  const pLowText = pLowRaw == null ? "—" : wholePct(pLowRaw);
  const bandLow = pMake != null && pLowRaw != null ? Math.min(pLowRaw, pMake) : null;
  const bandLeft = bandLow == null ? 0 : bandLow * 100;
  const bandWidth = pMake != null && bandLow != null ? Math.max(0, (pMake - bandLow) * 100) : 0;
  const markerLeft = pMake == null ? null : pMake * 100;

  const slackSec =
    typeof decision.slackSec === "number" && Number.isFinite(decision.slackSec) ? decision.slackSec : null;
  const slackText = slackSec == null ? "—" : `${slackSec < 0 ? "−" : "+"}${formatSlack(slackSec)}`;
  const sigmaText =
    typeof decision.sigmaSec === "number" && Number.isFinite(decision.sigmaSec)
      ? `±${formatCompactDuration(decision.sigmaSec)}`
      : "—";

  const counterfactual = deriveCounterfactual(decision, tripInfoFrom(trip));
  const gaugeLabel =
    `Probability you make it ${pMakeText}; 90% worst case ${pLowText}. ` +
    `Shaded band ${bandLow == null || pMake == null ? "unavailable" : `from ${wholePct(bandLow)} to ${pMakeText}`}. ` +
    "State thresholds at 40%, 50% and 60%.";

  return (
    <section
      className={`trip-card trip-verdict trip-tone--${meta.tone}`}
      aria-labelledby="trip-verdict-heading"
      data-state={decision.state}
    >
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {`State ${meta.word}: ${meta.headline}. Chance you make it ${pMakeText}; 90% worst case ${pLowText}.`}
      </p>

      <div className="trip-verdict__top">
        <div className="trip-verdict__head">
          <p className="trip-verdict__signal">
            <span className="trip-lamp" aria-hidden="true" />
            <span className="trip-verdict__icon" aria-hidden="true">
              <StateGlyph state={decision.state} size={18} />
            </span>
            <span className="trip-verdict__word">{meta.word}</span>
          </p>
          <h2 id="trip-verdict-heading" className="trip-verdict__headline">
            {meta.headline}
          </h2>
          <p className="trip-verdict__hint">{meta.hint}</p>
        </div>

        <div className="trip-verdict__lamp">
          <SignalLamp3D state={decision.state} />
        </div>
      </div>

      <div className="trip-verdict__main">
        <div className="trip-prob">
          <p className="trip-prob__value" aria-hidden="true">
            {pMakeText}
          </p>
          <p className="trip-prob__label">CHANCE YOU MAKE IT</p>
          <p className="trip-prob__low">
            <strong>{pLowText}</strong> <span>90% worst case</span>
          </p>
        </div>

        <div className="trip-gauge" role="img" aria-label={gaugeLabel}>
          <div className="trip-gauge__track" aria-hidden="true">
            {bandLow != null && pMake != null && (
              <span
                className="trip-gauge__band"
                style={{ left: `${bandLeft}%`, width: `${bandWidth}%` }}
              />
            )}
            <span className="trip-gauge__tick" style={{ left: "40%" }} />
            <span className="trip-gauge__tick" style={{ left: "50%" }} />
            <span className="trip-gauge__tick" style={{ left: "60%" }} />
            {markerLeft != null && (
              <span className="trip-gauge__marker" style={{ left: `${markerLeft}%` }} />
            )}
          </div>
          <div className="trip-gauge__scale" aria-hidden="true">
            <span className="trip-gauge__zero">0%</span>
            <span className="trip-gauge__threshold" style={{ left: "40%" }}>
              40
            </span>
            <span className="trip-gauge__threshold" style={{ left: "50%" }}>
              50
            </span>
            <span className="trip-gauge__threshold" style={{ left: "60%" }}>
              60
            </span>
            <span className="trip-gauge__hundred">100%</span>
          </div>
          <p className="trip-gauge__caption">
            Shaded band: 90% worst case {pLowText} to probability {pMakeText}. Threshold ticks at 40, 50 and 60.
          </p>
        </div>
      </div>

      <div className="trip-verdict__stats">
        <div className="trip-stat">
          <span className="trip-stat__label">SLACK</span>
          <strong className={`trip-stat__value${slackSec != null && slackSec < 0 ? " is-short" : ""}`}>
            {slackText}
          </strong>
        </div>
        <div className="trip-stat">
          <span className="trip-stat__label">UNCERTAINTY</span>
          <strong className="trip-stat__value">{sigmaText}</strong>
        </div>
      </div>

      {counterfactual && (
        <div className={`trip-counterfactual trip-counterfactual--${counterfactual.tone}`}>
          <p className="trip-counterfactual__headline">
            <span className="trip-counterfactual__mark" aria-hidden="true">
              {counterfactual.tone === "needed" ? "✕" : "✓"}
            </span>
            <span>{counterfactual.headline}</span>
          </p>
          {counterfactual.detail && <p className="trip-counterfactual__detail">{counterfactual.detail}</p>}
        </div>
      )}
    </section>
  );
}
