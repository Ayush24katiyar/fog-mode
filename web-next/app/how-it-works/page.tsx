import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import {
  FOG_AIRPORT_PAIRS,
  PLATFORM_ALTERNATES,
  PLATFORM_STATIONS,
  STATE_THRESHOLDS,
} from "@/lib/content";
import { breadcrumbJsonLd, pageMetadata, techArticleJsonLd } from "@/lib/seo";
import { SITE_AFFILIATION } from "@/lib/site";

const PATH = "/how-it-works/";

const DESCRIPTION =
  "How Fog Mode turns two trains, live running status and a winter-fog estimate into one connection verdict: slack, sigma, pMake, the 90% worst case, state thresholds, the stale-data rule and data sources.";

export const metadata: Metadata = pageMetadata({
  title: "How it works",
  description: DESCRIPTION,
  path: PATH,
});

export default function HowItWorksPage() {
  return (
    <main className="method" id="main">
      <JsonLd
        data={techArticleJsonLd({
          headline: "How Fog Mode decides whether you'll make the connection",
          description: DESCRIPTION,
          path: PATH,
          datePublished: "2026-12-29",
          dateModified: "2026-12-29",
          keywords: ["slack", "pMake", "pLow", "hysteresis", "stale data", "winter fog", "platform change"],
        })}
      />
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "How it works", path: PATH },
        ])}
      />

      <div className="method__inner">
        <header className="method-head">
          <p className="eyebrow">METHOD &amp; HONESTY</p>
          <h1>How Fog Mode decides</h1>
          <p className="method-lead">
            Two trains, one change station, a first train running late in winter fog and a platform that can move.
            Fog Mode turns that into one verdict, the probability you make the connection, a 90% worst case and the
            trains you can still catch. This page is the method, the exact thresholds and the limits — no magic, no
            hidden confidence score.
          </p>
        </header>

        <article className="method-article">
          <section aria-labelledby="question-title">
            <h2 id="question-title">The question</h2>
            <p>
              You are on the first train. The connecting train leaves from the same station a short time later.
              Will you make it across the platform in time? The answer depends on three uncertain things: when the
              first train actually arrives, how long the platform change takes, and when the connecting train
              actually departs. Fog Mode estimates each one, combines their uncertainty, and reports the odds — not a
              promise.
            </p>
          </section>

          <section aria-labelledby="inputs-title">
            <h2 id="inputs-title">Inputs we use</h2>
            <ul className="method-list">
              <li>
                <strong>RailRadar schedule and live running status</strong> — train schedule, running days, delay and
                platform evidence for both legs, plus candidate later trains from the same change station. Live
                calls are made when you check a connection; nothing is pre-scraped.
              </li>
              <li>
                <strong>Open-Meteo weather, via an airport proxy</strong> — hourly visibility, temperature and
                dew point at the mapped airport weather station nearest the change station, used only for the
                winter-fog estimate.
              </li>
              <li>
                <strong>Station platform layout</strong> — a measured fixture of 15 major stations (platform counts,
                footbridges, step-free access) with a clearly labelled fallback for stations outside the fixture.
              </li>
            </ul>
          </section>

          <section aria-labelledby="model-title">
            <h2 id="model-title">The model</h2>
            <p>
              Everything is computed in seconds and rounded only for display. The core quantity is the slack left after
              the walk to the connecting platform:
            </p>
            <pre className="formula-block">{"slack = depEst − arrEst − walk"}</pre>
            <p>
              <code>arrEst</code> is the expected arrival of the first train. <code>depEst</code> is the expected
              departure of the connecting train, never earlier than now. <code>walk</code> is the platform-change walk
              and excludes the 120-second boarding buffer; the buffer is added only to next-service catchability and
              the reach-by time.
            </p>
            <p>
              Uncertainty from the three parts combines into one standard deviation, with a 60-second floor so a
              zero-variance input can never divide by zero:
            </p>
            <pre className="formula-block">
              {"σ = max(60 s, hypot(σ_arr_eff, σ_walk, σ_dep))\nσ_walk = (p90 − median) / 1.28"}
            </pre>
            <p>
              Base arrival uncertainty defaults to 90 s when the feed reports an observed train and 240 s when only a
              schedule is known; departure uncertainty defaults to 60 s observed and 180 s scheduled. σ_walk comes
              from the station&rsquo;s median-to-p90 change range. When the feed is stale, σ_arr is replaced by the
              stale uncertainty described below.
            </p>
            <p>
              Slack and σ become two probabilities. Φ is the standard normal CDF:
            </p>
            <pre className="formula-block">
              {"pMake = Φ(slack / σ)\npLow  = Φ(slack / σ − 1.28)"}
            </pre>
            <p>
              <strong>pMake</strong> is the probability you make the connection. <strong>pLow</strong> is the 90%
              worst case — a one-sided lower bound, not a subtraction from slack. There is no separate confidence
              figure anywhere.
            </p>

            <h3>Platform-change walk</h3>
            <p>
              A same-platform or same-island change is always 3 minutes. Otherwise the station&rsquo;s typical
              change time comes from its platform count, footbridges and step-free access:
            </p>
            <pre className="formula-block">
              {
                "change = clamp(ceil((4 + 0.40·d·D + V)·M), 6, 25) minutes\nd = (P − 1) / 3\nD = 1 + 0.25·max(0, 2 − F)\nV = 6 stairs-only · 4 step-free · 5 unknown\nM = 1.15 when P ≥ 10"
              }
            </pre>
            <p>
              <strong>P</strong> is the number of platforms and <strong>F</strong> the number of footbridges. Fog and
              unknown platforms widen or stretch the walk as described in the next sections. Platform numbers are
              never cached or invented: a tentative <code>*</code> platform is not used as a number.
            </p>

            <h3>State thresholds and hysteresis</h3>
            <p>
              The verdict is one of <strong>SAFE</strong>, <strong>WATCH</strong>, <strong>AT_RISK</strong>,{" "}
              <strong>MISSED</strong> or <strong>UNKNOWN</strong>. States are driven by pLow, with hysteresis so a
              trip cannot flap on noise:
            </p>
            <div className="method-table-wrap">
              <table className="method-table">
                <caption className="sr-only">Fog Mode state transitions in pLow</caption>
                <thead>
                  <tr>
                    <th scope="col">From</th>
                    <th scope="col">To</th>
                    <th scope="col">Condition</th>
                  </tr>
                </thead>
                <tbody>
                  {STATE_THRESHOLDS.map((row) => (
                    <tr key={`${row.from}-${row.to}-${row.condition}`}>
                      <td>
                        <strong>{row.from}</strong>
                      </td>
                      <td>
                        <strong>{row.to}</strong>
                      </td>
                      <td>{row.condition}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="method-callout">
              <strong>AT_RISK enters at pLow &lt; 0.40 and exits at pLow &gt; 0.50. WATCH exits to SAFE at pLow &gt; 0.60.</strong>{" "}
              The 0.10 gap in pLow on each boundary is the hysteresis band: inside pLow (0.40, 0.50) a previous
              AT_RISK stays AT_RISK and a previous WATCH stays WATCH.
            </p>
            <ul className="method-list">
              <li>
                <strong>MISSED</strong> when <code>now ≥ depEst</code> and <code>arrEst &gt; depEst</code> — the
                connecting train has left and the first train is expected after it.
              </li>
              <li>
                <strong>UNKNOWN</strong> only when data is missing or insufficient, never from staleness alone.
              </li>
              <li>
                <strong>Last service</strong> — when no later service can be caught and pMake is below 0.55, the
                last-service reason is added. It is a reason, not a replacement for the state thresholds.
              </li>
              <li>
                <strong>Next trains</strong> — a later service is catchable when it departs at or after{" "}
                <code>arrEst + walk + 120 s</code> and its pMake is at least 0.55. The reach-by close is{" "}
                <code>depEst − 120 s</code>.
              </li>
            </ul>
          </section>

          <section aria-labelledby="stale-title">
            <h2 id="stale-title">Staleness handling</h2>
            <pre className="formula-block">
              {
                "stalenessSec = now − observedAt\nstale  ⇔  stalenessSec > 600 s\nσ_stale = min(360 s, hypot(60 s, 0.5 × stalenessSec))\nσ_arr_eff = stale ? σ_stale : σ_arr"
              }
            </pre>
            <p>
              A live update older than 10 minutes is stale. Arrival uncertainty widens up to a 360-second cap, and
              the stale state rule constrains what old evidence is allowed to do:
            </p>
            <ul className="method-list">
              <li>
                <strong>STALE_CAP_WATCH</strong> — a raw AT_RISK is capped at WATCH. Stale feed data never raises
                AT_RISK; raw SAFE stays SAFE and raw WATCH stays WATCH.
              </li>
              <li>
                <strong>STALE_HOLD_AT_RISK</strong> — if the previous state was AT_RISK it stays AT_RISK. AT_RISK
                clears only on fresh evidence.
              </li>
              <li>
                <strong>Timetable-infeasible exception</strong> — a plan the timetable itself makes infeasible (for
                example a last service already gone) may still raise AT_RISK or MISSED while stale.
              </li>
              <li>
                <strong>UNKNOWN is never produced by staleness alone.</strong> While stale, the next check backs off
                from 2 minutes up to 10 minutes.
              </li>
            </ul>
          </section>

          <section aria-labelledby="fog-title">
            <h2 id="fog-title">The fog prior</h2>
            <p>
              Fog slows the platform change. Fog Mode estimates it from an <strong>airport weather proxy</strong> — an
              honest approximation, because airport visibility is not line-side visibility and is not a train-delay
              forecast. Only four station-to-airport pairs have a published prior:
            </p>
            <div className="method-table-wrap">
              <table className="method-table">
                <caption className="sr-only">Mapped rail stations and airport proxies</caption>
                <thead>
                  <tr>
                    <th scope="col">Station</th>
                    <th scope="col">Airport proxy</th>
                  </tr>
                </thead>
                <tbody>
                  {FOG_AIRPORT_PAIRS.map((pair) => (
                    <tr key={pair.station}>
                      <td>
                        <strong>{pair.station}</strong> — {pair.stationName}
                      </td>
                      <td>
                        {pair.airport} — {pair.airportName}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <pre className="formula-block">
              {
                "fogRisk = clamp01(P1k[airport][month][band(hour)] × V(vis) × D(T − Td))\nD = exp(−0.18 × max(0, (T − Td) − 1))"
              }
            </pre>
            <p>
              The prior is measured from Dec 2025–Feb 2026 hourly METARs at those four airports, split into month and
              IST hour band (00–03, 03–06, 06–09, 09–12, 12–24). It is zero outside December–February and for
              unmapped stations, where no fog estimate is shown. Visibility and dew-point factors are uncalibrated
              estimates.
            </p>
            <p>
              Fog risk is wired into the decision: it stretches the platform walk by up to half and adds a buffer of{" "}
              <code>round(25 × fogRisk)</code> minutes. At <code>fogRisk ≥ 0.30</code> Fog Mode recommends booking one
              earlier service. It never claims to predict a train delay.
            </p>
          </section>

          <section aria-labelledby="platform-title">
            <h2 id="platform-title">Platform-change data</h2>
            <p>
              Platform-change times come from a measured fixture for 15 major stations. Platform counts are measured
              from public Wikipedia infoboxes (corroborated with OpenStreetMap refs); footbridge counts, step-free
              flags and the resulting change minutes are inferred from the formula above, and p90 is inferred as
              change + 3 minutes.
            </p>
            <div className="method-table-wrap">
              <table className="method-table">
                <caption className="sr-only">Platform-change fixture stations</caption>
                <thead>
                  <tr>
                    <th scope="col">Code</th>
                    <th scope="col">Station</th>
                    <th scope="col">Platforms (measured)</th>
                    <th scope="col">Change (inferred)</th>
                  </tr>
                </thead>
                <tbody>
                  {PLATFORM_STATIONS.map((station) => (
                    <tr key={station.code}>
                      <td>
                        <strong>{station.code}</strong>
                      </td>
                      <td>{station.name}</td>
                      <td className="num">{station.platforms}</td>
                      <td className="num">{station.chg} min</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              Six alternate stations ({PLATFORM_ALTERNATES.join(", ")}) carry measured platform counts with guessed
              footbridges and step-free flags. For any other station Fog Mode falls back to a conservative 12-minute
              change — labelled guessed. When a platform is unknown or tentative, it adds 3 minutes and multiplies
              σ_walk by 1.5; a same-island change stays at 3 minutes with no fog buffer.
            </p>
          </section>

          <section aria-labelledby="limits-title">
            <h2 id="limits-title">What can go wrong</h2>
            <ul className="method-list">
              <li>
                <strong>It is an estimate, not a guarantee.</strong> Live feeds can be late, patchy, cancelled or
                briefly contradictory. Always check station displays and official announcements.
              </li>
              <li>
                <strong>Fog constants are uncalibrated.</strong> Airport visibility is a proxy for line-side fog, and
                the fog prior only exists for four stations in December–February.
              </li>
              <li>
                <strong>Platform change is a model.</strong> Real stations change platforms, footbridges close, and
                lifts break. Outside the fixture the fallback is a guess.
              </li>
              <li>
                <strong>No NTES.</strong> Fog Mode does not call or scrape NTES, and it is not an official railway
                service.
              </li>
            </ul>
          </section>

          <section aria-labelledby="sources-title">
            <h2 id="sources-title">Data sources and credits</h2>
            <ul className="method-list">
              <li>
                <strong>RailRadar</strong> — train schedule and live running status. Data by RailRadar.
              </li>
              <li>
                <strong>Open-Meteo</strong> — hourly weather and visibility. Weather data by Open-Meteo.com (CC BY 4.0).
              </li>
              <li>
                <strong>DataMeet railways</strong> — station code and name list for the station lookup.
              </li>
              <li>
                <strong>IEM ASOS hourly METARs</strong> — historical airport weather behind the winter-fog prior
                (Dec 2025–Feb 2026, Delhi, Lucknow, Patna and Amritsar).
              </li>
              <li>
                <strong>Wikipedia infoboxes and OpenStreetMap</strong> — platform counts and layout sanity checks
                (© OpenStreetMap contributors, ODbL).
              </li>
            </ul>
            <p className="method-disclaimer">
              {SITE_AFFILIATION} Fog Mode is not affiliated with Indian Railways, CRIS, IRCTC or NTES and does not
              represent any of them.
            </p>
          </section>

          <p className="method-back">
            <Link className="text-link" href="/#check">
              Check a connection →
            </Link>{" "}
            <span aria-hidden="true">·</span>{" "}
            <Link className="text-link" href="/">
              Back to home
            </Link>
          </p>
        </article>
      </div>
    </main>
  );
}
