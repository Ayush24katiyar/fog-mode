import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import { BasisChip } from "@/components/demo/BasisChip";
import { INVARIANT_NOTES, LANDING_FAQS, LANDING_HONESTY_NEEDLES, honestyRowsFor } from "@/lib/content";
import { SCENARIO_SUMMARIES, scenarioPath } from "@/lib/scenarios";
import { faqJsonLd, pageMetadata, webApplicationJsonLd, websiteJsonLd } from "@/lib/seo";
import {
  SITE_DEFAULT_DESCRIPTION,
  SITE_DEFAULT_TITLE,
  SITE_POSITIONING,
  SITE_TAGLINE,
} from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: SITE_DEFAULT_TITLE,
  brandInTitle: true,
  description: SITE_DEFAULT_DESCRIPTION,
  path: "/",
});

const PROBLEM_CARDS = [
  {
    title: "Two trains, one junction",
    text: "A long first leg, a change at a big junction, and a connecting train that will not wait. Miss it and the next service might be hours away — or tomorrow.",
  },
  {
    title: "Winter fog",
    text: "Fog delays the first train and makes the platform change slower and harder to predict. At Delhi's airport proxy, 33.7% of December hours had visibility under 1 km.",
  },
  {
    title: "Platform changes",
    text: "A same-island change can be 3 minutes; a cross-footbridge change at a 16-platform junction can be 12. The display can flip while you are still on the train.",
  },
  {
    title: "Patchy updates",
    text: "Live feeds go quiet, flap or contradict themselves. A warning built on ten-minute-old data is how 'at risk' turns into a false alarm.",
  },
] as const;

const TRUST_CARDS = [
  {
    title: "Stale data never raises AT_RISK",
    text: "After 10 minutes without a fresh update, a raw AT_RISK is capped at WATCH (STALE_CAP_WATCH). The only exception is a plan the timetable itself makes infeasible, like a last service already gone.",
  },
  {
    title: "AT_RISK clears only on fresh evidence",
    text: "Once AT_RISK is set, stale silence holds it (STALE_HOLD_AT_RISK). It steps down to WATCH only when a fresh evaluation lifts pLow above 0.50.",
  },
  {
    title: "Code-decided, number-checked wording",
    text: "Rules produce the alert; sentences are generated from engine outputs. The audit strip shows rule id → margin → sentence, and a test asserts every number in the wording equals an engine fact.",
  },
  {
    title: "Labelled REPLAY, SIMULATED or LIVE",
    text: "Every decision carries a provenance badge — LIVE ●, REPLAY ◐ or SIMULATED ○ — and every source shows measured / inferred / guessed with its age. The public demo runs labelled synthetic fixtures, never pretending to be live.",
  },
  {
    title: "Wired fog prior, labelled delay context",
    text: "The fog prior is wired into the decision: fogRisk stretches the platform-change walk and σ_walk and can recommend booking one earlier service. The winter delay prior (pjay-in, CC BY 4.0, 28.5M rows, only 3 winter days sampled) is measured context only — not an input to pMake or σ; it shows how severe winter delays get by train class.",
  },
] as const;

const HOW_STEPS = [
  {
    title: "Enter both legs",
    text: "Two trains, the change station, date and time. No account, no sign-in.",
  },
  {
    title: "We watch patchy updates",
    text: "Delay and platform updates, a station-specific platform-change estimate, a winter-fog stretch and a staleness-aware uncertainty.",
  },
  {
    title: "Get a heads-up and your next service",
    text: "Probability you make it, 90% worst case, the counterfactual 'be on platform P by HH:MM', and the next trains you could still catch.",
  },
] as const;

export default function HomePage() {
  const snapshot = honestyRowsFor(LANDING_HONESTY_NEEDLES);

  return (
    <main className="page-main" id="main">
      <JsonLd data={websiteJsonLd(SITE_DEFAULT_DESCRIPTION)} />
      <JsonLd
        data={webApplicationJsonLd({
          name: "Fog Mode — interactive trip demo",
          description:
            "Public, no-sign-in demo of Fog Mode: replay five two-leg connection scenarios tick by tick, with probability you make it, 90% worst case, next services and provenance.",
          path: "/demo/",
        })}
      />
      <JsonLd data={faqJsonLd(LANDING_FAQS)} />

      <section className="card landing-hero" aria-labelledby="hero-title">
        <p className="eyebrow">Connection safety for two-leg winter journeys</p>
        <h1 id="hero-title" className="landing-hero__title">
          Know before the platform sprint.
        </h1>
        <p className="positioning">{SITE_POSITIONING}</p>
        <p className="landing-hero__tagline">{SITE_TAGLINE}</p>
        <p className="landing-hero__lead">
          Enter both trains. Fog Mode combines delay and platform updates with a station-specific platform-change
          estimate, then tells you the probability you make the connection, the 90% worst case, and the next trains you
          could catch. When the data goes stale, it says so instead of guessing.
        </p>
        <div className="cta-row">
          <Link className="primary-button" href="/demo/">
            Open the interactive demo →
          </Link>
          <Link className="secondary-button" href="/how-it-works/">
            How the maths works
          </Link>
        </div>
        <p className="landing-hero__note">
          Public, no sign-in. The demo replays labelled SIMULATED ○ fixtures through the same decision rules as the
          engine — nothing pretends to be a live feed.
        </p>
      </section>

      <section aria-labelledby="problem-title">
        <div className="section__head">
          <h2 id="problem-title" className="section__title">
            The problem
          </h2>
          <p className="section__sub">
            Everyone ships &ldquo;train late → you&rsquo;ll miss it&rdquo;. The hard part is deciding what to say when
            the updates are patchy and the platform change is uncertain.
          </p>
        </div>
        <div className="info-grid">
          {PROBLEM_CARDS.map((card) => (
            <article key={card.title} className="card info-card">
              <h3 className="info-card__title">{card.title}</h3>
              <p className="info-card__text">{card.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="card page-card" aria-labelledby="how-title">
        <div className="section__head">
          <h2 id="how-title" className="section__title">
            How it works
          </h2>
          <p className="section__sub">
            Three steps, one honest number: slack = departure − expected arrival − walk, turned into a probability with
            uncertainty that grows as the feed goes quiet.
          </p>
        </div>
        <ol className="step-cards">
          {HOW_STEPS.map((step, index) => (
            <li key={step.title} className="step-card">
              <span className="steps__num" aria-hidden="true">
                {index + 1}
              </span>
              <span className="step-card__title">{step.title}</span>
              <span className="step-card__text">{step.text}</span>
            </li>
          ))}
        </ol>
        <ul className="plain-list">
          <li>
            <strong>pMake = Φ(slack / σ)</strong> — probability you make it; <strong>pLow = Φ(slack / σ − 1.28)</strong>{" "}
            — the 90% worst case. There is no separate confidence figure.
          </li>
          <li>
            <strong>pLow-based hysteresis</strong> — AT_RISK enters at pLow &lt; 0.40 and exits to WATCH only at pLow
            &gt; 0.50; WATCH enters from SAFE at pLow &lt; 0.50 and returns to SAFE only at pLow &gt; 0.60. The 0.10 gap
            on each boundary makes flapping impossible in the band pLow between 0.40 and 0.50.
          </li>
          <li>
            <strong>Stale rule</strong> — a feed older than 600 s widens uncertainty; raw AT_RISK is capped at WATCH and
            an existing AT_RISK is held until fresh evidence arrives.
          </li>
        </ul>
        <p className="card__foot">
          <Link className="text-link" href="/how-it-works/">
            Read the full maths, thresholds, stale rule and worked example →
          </Link>
        </p>
      </section>

      <section aria-labelledby="scenarios-title">
        <div className="section__head">
          <h2 id="scenarios-title" className="section__title">
            Five scenarios, tick by tick
          </h2>
          <p className="section__sub">
            Each scenario is a static write-up of what happens and why, and opens the same replay in the interactive
            demo. No sign-in.
          </p>
        </div>
        <ul className="preset-list scenario-list">
          {SCENARIO_SUMMARIES.map((scenario) => (
            <li key={scenario.id}>
              <Link className="preset-card" href={scenarioPath(scenario.id)}>
                <span className="preset-card__top">
                  <span className="preset-card__title">{scenario.title}</span>
                  {scenario.tag && <span className="tag">{scenario.tag}</span>}
                </span>
                <span className="preset-card__blurb">{scenario.blurb}</span>
                <span className="preset-card__meta">
                  <span className="preset-card__hint">{scenario.dataAgeHint}</span>
                  <span className="preset-card__cta" aria-hidden="true">
                    Read the scenario →
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="section-foot">
          <Link className="text-link" href="/scenarios/">
            Browse all scenarios
          </Link>{" "}
          or{" "}
          <Link className="text-link" href="/demo/">
            open the interactive demo
          </Link>
          .
        </p>
      </section>

      <section aria-labelledby="trust-title">
        <div className="section__head">
          <h2 id="trust-title" className="section__title">
            Why you can trust it
          </h2>
          <p className="section__sub">
            The difference is not more data — it is saying what the data can and cannot support.
          </p>
        </div>
        <div className="info-grid">
          {TRUST_CARDS.map((card) => (
            <article key={card.title} className="card info-card">
              <h3 className="info-card__title">{card.title}</h3>
              <p className="info-card__text">{card.text}</p>
            </article>
          ))}
        </div>
        <ul className="invariant-list" aria-label="Engine invariants">
          {INVARIANT_NOTES.map((note) => (
            <li key={note.invariant}>
              <strong>{note.invariant}</strong> — {note.detail}
            </li>
          ))}
        </ul>
      </section>

      <section className="card page-card" aria-labelledby="honesty-title">
        <div className="section__head">
          <h2 id="honesty-title" className="section__title">
            Honesty snapshot
          </h2>
          <p className="section__sub">
            Every claim carries its basis: <strong>measured</strong>, <strong>inferred</strong> or{" "}
            <strong>guessed</strong>. Here is a sample from the full honesty table.
          </p>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Claim</th>
                <th scope="col">Basis</th>
                <th scope="col">Source</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.map((row) => (
                <tr key={row.claim}>
                  <td>{row.claim}</td>
                  <td>
                    <BasisChip basis={row.basis} />
                  </td>
                  <td>{row.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="legal-note">
          “Winter delay prior” rows are measured context only — not an input to pMake or σ (the fog prior is wired into
          the walk and σ_walk; the delay prior is not). They show how severe winter delays get by train class.
        </p>
        <p className="card__foot">
          <Link className="text-link" href="/honesty/">
            Full honesty table, data-source licences, limitations and invariants →
          </Link>
        </p>
      </section>

      <section aria-labelledby="faq-title">
        <div className="section__head">
          <h2 id="faq-title" className="section__title">
            Frequently asked questions
          </h2>
          <p className="section__sub">Short, truthful answers — the same text is in this page&rsquo;s FAQ structured data.</p>
        </div>
        <div className="faq-list">
          {LANDING_FAQS.map((faq) => (
            <article key={faq.question} className="card faq-item">
              <h3 className="faq-item__question">{faq.question}</h3>
              <p className="faq-item__answer">{faq.answer}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="card page-card cta-band" aria-labelledby="cta-title">
        <h2 id="cta-title" className="section__title">
          Watch a connection go from SAFE to MISSED — and see why
        </h2>
        <p className="page-lead">
          Five replays: a fog morning at NDLS, a platform flip at Howrah, the last train home crossing midnight, a
          stale feed that caps raw AT_RISK at WATCH and holds AT_RISK until fresh evidence, and both legs running late.
        </p>
        <div className="cta-row">
          <Link className="primary-button" href="/demo/">
            Open the interactive demo →
          </Link>
          <Link className="secondary-button" href="/demo/?preset=stale-feed">
            Jump to the stale-feed cap
          </Link>
        </div>
      </section>
    </main>
  );
}
