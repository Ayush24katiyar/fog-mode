import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import { NightRailScene } from "@/components/three/NightRailScene";
import { CheckConnectionForm } from "@/components/landing/CheckConnectionForm";
import { RecentTrips } from "@/components/landing/RecentTrips";
import { StationBoard } from "@/components/landing/StationBoard";
import { HowSection } from "@/components/landing/HowSection";
import { SectionRail } from "@/components/landing/SectionRail";
import { HeroClock } from "@/components/landing/HeroClock";
import { HeroCopyMotion } from "@/components/landing/HeroCopyMotion";
import { LANDING_FAQS } from "@/lib/content";
import { faqJsonLd, pageMetadata, webApplicationJsonLd, websiteJsonLd } from "@/lib/seo";
import { SITE_DEFAULT_DESCRIPTION, SITE_DEFAULT_TITLE } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: SITE_DEFAULT_TITLE,
  brandInTitle: true,
  description: SITE_DEFAULT_DESCRIPTION,
  path: "/",
});

const SIGNALS = [
  {
    kind: "safe",
    state: "SAFE",
    colour: "Green lamp",
    title: "You should make it",
    action: "Walk to the change platform at a normal pace and keep half an eye on the live board.",
    threshold: "pLow above 0.60, or held.",
  },
  {
    kind: "watch",
    state: "WATCH",
    colour: "Amber lamp",
    title: "Close — keep an eye on it",
    action: "Head for the change platform now and re-check before you settle in.",
    threshold: "pLow 0.40–0.50; SAFE only once pLow > 0.60.",
  },
  {
    kind: "at-risk",
    state: "AT_RISK",
    colour: "Orange lamp",
    title: "Plan for the next train",
    action: "Note the next service and its platform before you reach the barrier.",
    threshold: "pLow below 0.40; stays until pLow > 0.50 for WATCH. Stale data caps raw AT_RISK at WATCH.",
  },
  {
    kind: "missed",
    state: "MISSED",
    colour: "Red lamp",
    title: "This one's gone — here's what's next",
    action: "See the trains you can still catch and the platform you need to reach.",
    threshold: "now ≥ depEst and arrEst > depEst.",
  },
] as const;

const HERO_ROUTE = [
  ["01", "Check", "#check"],
  ["02", "Signals", "#signals"],
  ["03", "How it works", "#how"],
  ["04", "FAQ", "#faq"],
] as const;

export default function HomePage() {
  return (
    <main className="landing" id="main">
      <JsonLd data={websiteJsonLd(SITE_DEFAULT_DESCRIPTION)} />
      <JsonLd
        data={webApplicationJsonLd({
          name: "Fog Mode — connection check",
          description:
            "Check whether you'll make a two-train connection in winter fog: live probability, 90% worst case, and the trains you can still catch.",
          path: "/",
        })}
      />
      <JsonLd data={faqJsonLd(LANDING_FAQS)} />

      <section className="hero-stage" aria-labelledby="hero-title">
        <div className="hero-stage__scene">
          <NightRailScene />
        </div>
        <div className="hero-stage__vignette" aria-hidden="true" />
        <HeroCopyMotion>
          <div className="hero-copy">
            <p className="hero-copy__meta">
              <span className="hero-copy__lamp" aria-hidden="true" />
              <span>Fog Mode / Connection desk</span>
              <span className="hero-copy__meta-right">
                Notice 01 <span aria-hidden="true">·</span> IST <HeroClock />
              </span>
            </p>
            <h1 id="hero-title" className="hero-title">
              <span className="hero-title__line">
                <span>Will you make the</span>
              </span>
              <span className="hero-title__line">
                <span className="hero-title__accent">connection?</span>
              </span>
            </h1>
            <span className="hero-rule" aria-hidden="true" />
            <p className="hero-copy__sub">
              Live running status, winter fog and the platform walk become one verdict — and the trains you can still
              catch.
            </p>
            <div className="hero-copy__actions">
              <Link className="hero-copy__primary" href="#check">
                Check a connection <span aria-hidden="true">↓</span>
              </Link>
              <Link className="hero-copy__secondary u-grow" href="/how-it-works/">
                How it decides <span aria-hidden="true">→</span>
              </Link>
            </div>
            <p className="hero-copy__foot">Free · No sign-in · Reads the live RailRadar feed</p>
          </div>
        </HeroCopyMotion>
        <nav className="hero-route" aria-label="Sections on this page">
          {HERO_ROUTE.map(([n, label, href]) => (
            <a key={href} href={href}>
              <span className="hero-route__num">{n}</span> {label}
            </a>
          ))}
        </nav>
      </section>

      <StationBoard />

      <section className="check-section" id="check" aria-labelledby="check-title">
        <div className="shell check-section__grid">
          <header className="check-head">
            <h2 id="check-title" className="section-title">
              Check your connection.
            </h2>
            <p className="section-sub">
              Both trains, the change, and the date you board each. Live running status, winter fog and the platform
              walk become one verdict.
            </p>
          </header>
          <div className="check-panel">
            <CheckConnectionForm />
            <RecentTrips />
          </div>
        </div>
      </section>

      <section className="signals-section" id="signals" aria-labelledby="signals-title">
        <div className="shell signals-grid">
          <div className="signals-intro">
            <p className="kicker signals-kicker">FOUR SIGNALS</p>
            <h2 id="signals-title" className="section-title">
              The answer, before you sprint.
            </h2>
            <p className="section-sub">
              Four calls: SAFE, WATCH, AT_RISK, MISSED. Word first, lamp second, next move third — never colour alone.
            </p>

            <div className="plow">
              <div
                className="plow__bar"
                role="img"
                aria-label="pLow scale: AT_RISK below 0.40, WATCH 0.40 to 0.50, hold 0.50 to 0.60, SAFE above 0.60"
              >
                <span className="plow__seg plow__seg--risk" style={{ width: "40%" }} />
                <span className="plow__seg plow__seg--watch" style={{ width: "10%" }} />
                <span className="plow__seg plow__seg--hold" style={{ width: "10%" }} />
                <span className="plow__seg plow__seg--safe" style={{ width: "40%" }} />
              </div>
              <div className="plow__ticks" aria-hidden="true">
                <span className="plow__tick" style={{ left: "40%" }}>
                  .40
                </span>
                <span className="plow__tick" style={{ left: "50%" }}>
                  .50
                </span>
                <span className="plow__tick" style={{ left: "60%" }}>
                  .60
                </span>
              </div>
              <p className="plow__legend">
                <span>0–.40 AT_RISK</span>
                <span>.40–.50 WATCH</span>
                <span>.50–.60 hold</span>
                <span>.60–1 SAFE</span>
              </p>
              <p className="plow__caption">
                pLow is the 90% worst case. Thresholds are directional; the hold band is hysteresis, not a fifth
                verdict.
              </p>
              <Link className="text-link" href="/how-it-works/#model-title">
                See the threshold table <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>

          <div className="console">
            <input className="sr-only" type="radio" name="signal" id="sig-safe" defaultChecked />
            <input className="sr-only" type="radio" name="signal" id="sig-watch" />
            <input className="sr-only" type="radio" name="signal" id="sig-at-risk" />
            <input className="sr-only" type="radio" name="signal" id="sig-missed" />

            <div className="console__tabs" role="radiogroup" aria-label="Signal states">
              {SIGNALS.map((signal) => (
                <label key={signal.kind} className="console__tab" htmlFor={`sig-${signal.kind}`}>
                  {signal.state}
                </label>
              ))}
            </div>

            <div className="signal-stage">
              {SIGNALS.map((signal) => (
                <article
                  key={signal.kind}
                  id={`panel-${signal.kind}`}
                  className={`signal-panel signal-panel--${signal.kind}`}
                >
                  <div className="signal-panel__head">
                    <p className="signal-panel__word">{signal.state}</p>
                    <div className="signal-panel__lampwrap">
                      <span className="signal-lamp" aria-hidden="true" />
                      <span className="signal-panel__colour">{signal.colour}</span>
                    </div>
                  </div>
                  <h3 className="signal-panel__title">{signal.title}</h3>
                  <p className="signal-panel__action">{signal.action}</p>
                  <p className="signal-panel__threshold">{signal.threshold}</p>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>

      <HowSection />

      <section className="faq-section" id="faq" aria-labelledby="faq-title">
        <div className="shell faq-grid">
          <header className="faq-intro">
            <h2 id="faq-title" className="section-title">
              Questions, answered straight.
            </h2>
            <p className="faq-note">
              Six answers. Full method on the{" "}
              <Link className="faq-note__link" href="/how-it-works/">
                method page
              </Link>
              .
            </p>
          </header>
          <div className="faq-list">
            {LANDING_FAQS.map((faq, index) => (
              <section key={faq.question} className="qa">
                <span className="qa__num" aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div className="qa__content">
                  <h3 className="qa__q">{faq.question}</h3>
                  <p className="qa__a">{faq.answer}</p>
                </div>
              </section>
            ))}
          </div>
        </div>
      </section>

      <SectionRail />
    </main>
  );
}
