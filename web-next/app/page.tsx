import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import { FogScene } from "@/components/night/FogScene";
import { CheckConnectionForm } from "@/components/landing/CheckConnectionForm";
import { RecentTrips } from "@/components/landing/RecentTrips";
import { LANDING_FAQS } from "@/lib/content";
import { faqJsonLd, pageMetadata, webApplicationJsonLd, websiteJsonLd } from "@/lib/seo";
import { SITE_DEFAULT_DESCRIPTION, SITE_DEFAULT_TITLE } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: SITE_DEFAULT_TITLE,
  brandInTitle: true,
  description: SITE_DEFAULT_DESCRIPTION,
  path: "/",
});

const HOW_STEPS = [
  {
    title: "Enter both legs",
    text: "Your two trains, the station where you change, and the dates. No account, no sign-in.",
  },
  {
    title: "Fog Mode watches the first train",
    text: "Live running status and platform from RailRadar, plus the winter-fog estimate for the change station.",
  },
  {
    title: "Get a live verdict and the next way out",
    text: "The probability you make it, a 90% worst case, and the later trains you can still catch.",
  },
] as const;

type SignalKind = "safe" | "watch" | "at-risk" | "missed";

const SIGNALS: readonly {
  kind: SignalKind;
  state: string;
  title: string;
  action: string;
}[] = [
  {
    kind: "safe",
    state: "SAFE",
    title: "You should make it",
    action: "Head to the change platform at a normal pace and keep half an eye on the live board.",
  },
  {
    kind: "watch",
    state: "WATCH",
    title: "Close — keep an eye on it",
    action: "Move towards the change platform now and re-check before you settle in.",
  },
  {
    kind: "at-risk",
    state: "AT_RISK",
    title: "Plan for the next train",
    action: "Note the next service and its platform so you are not deciding at the barrier.",
  },
  {
    kind: "missed",
    state: "MISSED",
    title: "This one's gone — here's what's next",
    action: "Check the trains you can still catch and the platform you need to reach.",
  },
];

const HONEST_POINTS = [
  {
    title: "A probability, not a promise",
    text: "Every verdict shows the probability you make it (pMake) alongside the 90% worst case (pLow), so you can see how much the answer depends on uncertainty.",
  },
  {
    title: "Old data never raises an alarm",
    text: "After 10 minutes without a fresh update, stale data cannot push a connection into AT_RISK — it is capped at WATCH. An existing AT_RISK is held until fresh evidence arrives.",
  },
  {
    title: "Every number shows its source and age",
    text: "Each input is labelled measured, inferred or guessed, with the time it was last updated. No hidden confidence figure.",
  },
  {
    title: "No account. No tracking.",
    text: "Nothing is stored on our servers. Your trip travels in the URL, and any saved trips stay in this browser only.",
  },
] as const;

function SignalGlyph({ kind }: { kind: SignalKind }) {
  if (kind === "safe") {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M7.5 12.4l3 3 6-6.4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (kind === "watch") {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M12 4a8 8 0 010 16z" fill="currentColor" />
      </svg>
    );
  }
  if (kind === "at-risk") {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
        <path d="M12 4l9 16H3z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M12 10v4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <circle cx="12" cy="17" r="1.1" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8.5 8.5l7 7M15.5 8.5l-7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export default function HomePage() {
  return (
    <main className="landing" id="main">
      <JsonLd data={websiteJsonLd(SITE_DEFAULT_DESCRIPTION)} />
      <JsonLd
        data={webApplicationJsonLd({
          name: "Fog Mode — connection check",
          description:
            "Check whether you will make a two-train connection: live probability, 90% worst case, and the trains you can still catch.",
          path: "/",
        })}
      />
      <JsonLd data={faqJsonLd(LANDING_FAQS)} />

      <section className="landing-hero" aria-labelledby="hero-title">
        <FogScene />
        <div className="landing-hero__inner">
          <div className="hero-copy">
            <p className="eyebrow">TWO TRAINS. ONE CONNECTION.</p>
            <h1 id="hero-title" className="landing-hero__title">
              Will you make your connecting train?
            </h1>
            <p className="landing-hero__lead">
              Enter both legs of your journey. Fog Mode watches your first train, works out whether you&rsquo;ll make
              the change, and shows the trains you can still catch.
            </p>
            <ul className="hero-ticks" aria-label="What you get">
              <li>Free</li>
              <li>No sign-in</li>
              <li>Sources shown</li>
            </ul>
          </div>
          <CheckConnectionForm />
        </div>
      </section>

      <div className="landing__body">
        <RecentTrips />

        <section aria-labelledby="how-title" className="landing-section">
          <div className="section__head">
            <p className="section-kicker">Method</p>
            <h2 id="how-title" className="section__title">
              How it works
            </h2>
            <p className="section__sub">Three steps from your ticket to one live connection verdict.</p>
          </div>
          <ol className="big-steps">
            {HOW_STEPS.map((step, index) => (
              <li key={step.title} className="big-step">
                <span className="big-step__num" aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <h3 className="big-step__title">{step.title}</h3>
                <p className="big-step__text">{step.text}</p>
              </li>
            ))}
          </ol>
          <p className="section-foot">
            <Link className="text-link" href="/how-it-works/">
              Read the method, formulas and limits →
            </Link>
          </p>
        </section>

        <section aria-labelledby="signals-title" className="landing-section">
          <div className="section__head">
            <p className="section-kicker">Verdicts</p>
            <h2 id="signals-title" className="section__title">
              Signals you can act on
            </h2>
            <p className="section__sub">
              Each verdict is a lamp with a word and an icon — never colour alone — and one thing to do next.
            </p>
          </div>
          <div className="signal-grid">
            {SIGNALS.map((signal) => (
              <article key={signal.state} className={`signal-card signal-card--${signal.kind}`}>
                <div className="signal-card__lamp">
                  <span className="signal-card__bulb" aria-hidden="true" />
                  <span className="signal-card__icon">
                    <SignalGlyph kind={signal.kind} />
                  </span>
                  <span className="signal-card__state">{signal.state}</span>
                </div>
                <h3 className="signal-card__title">{signal.title}</h3>
                <p className="signal-card__action">{signal.action}</p>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="honest-title" className="landing-section">
          <div className="honest-layout">
            <div className="section__head">
              <p className="section-kicker">Trust</p>
              <h2 id="honest-title" className="section__title">
                Honest by design
              </h2>
              <p className="section__sub">
                The hard part is not showing a number. It is saying what the data can and cannot support.
              </p>
            </div>
            <ul className="honest-list">
              {HONEST_POINTS.map((point) => (
                <li key={point.title} className="honest-item">
                  <h3 className="honest-item__title">{point.title}</h3>
                  <p className="honest-item__text">{point.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-labelledby="faq-title" className="landing-section">
          <div className="section__head">
            <p className="section-kicker">Questions</p>
            <h2 id="faq-title" className="section__title">
              Frequently asked questions
            </h2>
            <p className="section__sub">Short, truthful answers — the same text is in this page&rsquo;s structured data.</p>
          </div>
          <div className="faq-details-list">
            {LANDING_FAQS.map((faq) => (
              <details key={faq.question} className="faq-details">
                <summary>{faq.question}</summary>
                <p>{faq.answer}</p>
              </details>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
