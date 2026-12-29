import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import { NightRailScene } from "@/components/three/NightRailScene";
import { CheckConnectionForm } from "@/components/landing/CheckConnectionForm";
import { RecentTrips } from "@/components/landing/RecentTrips";
import { StationMarquee } from "@/components/landing/StationMarquee";
import { Reveal } from "@/components/motion/Reveal";
import { LANDING_FAQS } from "@/lib/content";
import { faqJsonLd, pageMetadata, webApplicationJsonLd, websiteJsonLd } from "@/lib/seo";
import { SITE_DEFAULT_DESCRIPTION, SITE_DEFAULT_TITLE } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: SITE_DEFAULT_TITLE,
  brandInTitle: true,
  description: SITE_DEFAULT_DESCRIPTION,
  path: "/",
});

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
    action: "Walk to the change platform at a normal pace and keep half an eye on the live board.",
  },
  {
    kind: "watch",
    state: "WATCH",
    title: "Close — keep an eye on it",
    action: "Head for the change platform now and re-check before you settle in.",
  },
  {
    kind: "at-risk",
    state: "AT_RISK",
    title: "Plan for the next train",
    action: "Note the next service and its platform before you reach the barrier.",
  },
  {
    kind: "missed",
    state: "MISSED",
    title: "This one's gone — here's what's next",
    action: "See the trains you can still catch and the platform you need to reach.",
  },
];

function SignalGlyph({ kind }: { kind: SignalKind }) {
  if (kind === "safe") {
    return (
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path
          d="M7.5 12.4l3 3 6-6.4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === "watch") {
    return (
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M12 4a8 8 0 010 16z" fill="currentColor" />
      </svg>
    );
  }
  if (kind === "at-risk") {
    return (
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
        <path d="M12 4l9 16H3z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        <path d="M12 10v4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <circle cx="12" cy="17" r="1.1" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8.5 8.5l7 7M15.5 8.5l-7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function RailsDiagram() {
  return (
    <svg
      className="rail-diagram"
      viewBox="0 0 660 360"
      role="img"
      aria-label="Rail diagram: Train 01 arrives at the change station, the platform walk is added, then Train 02 departs. pMake equals Phi of slack over sigma; slack equals connection departure minus arrival minus platform walk."
    >
      <defs>
        <radialGradient id="rail-node-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffd08a" stopOpacity="0.95" />
          <stop offset="55%" stopColor="#ffb45e" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#ffb45e" stopOpacity="0" />
        </radialGradient>
      </defs>

      <text x="26" y="38" className="rail-diagram__formula">
        pMake = Φ(slack / σ)
      </text>
      <text x="26" y="64" className="rail-diagram__formula rail-diagram__formula--muted">
        slack = connection departure − arrival − platform walk
      </text>

      <path className="rail-diagram__rails" d="M26 252 C 158 252 210 226 330 209 S 520 171 634 152" />
      <path className="rail-diagram__rails" d="M26 268 C 158 268 210 242 330 225 S 520 187 634 168" />
      <path className="rail-diagram__flow" d="M26 260 C 158 260 210 234 330 217 S 520 179 634 160" />

      <g>
        <text x="52" y="192" className="rail-diagram__label">
          TRAIN 01
        </text>
        <text x="52" y="302" className="rail-diagram__sublabel">
          ARRIVES · RUNNING STATUS
        </text>
        <rect x="52" y="212" width="96" height="34" rx="9" className="rail-diagram__car" />
        <rect x="62" y="220" width="13" height="11" rx="2" className="rail-diagram__window" />
        <rect x="81" y="220" width="13" height="11" rx="2" className="rail-diagram__window" />
        <rect x="100" y="220" width="13" height="11" rx="2" className="rail-diagram__window" />
        <rect x="119" y="220" width="13" height="11" rx="2" className="rail-diagram__window" />
        <circle cx="74" cy="249" r="4" className="rail-diagram__wheel" />
        <circle cx="126" cy="249" r="4" className="rail-diagram__wheel" />
      </g>

      <g>
        <text x="500" y="126" className="rail-diagram__label">
          TRAIN 02
        </text>
        <text x="500" y="226" className="rail-diagram__sublabel">
          DEPARTS · SCHEDULE
        </text>
        <rect x="500" y="146" width="100" height="34" rx="9" className="rail-diagram__car" />
        <rect x="510" y="154" width="13" height="11" rx="2" className="rail-diagram__window" />
        <rect x="529" y="154" width="13" height="11" rx="2" className="rail-diagram__window" />
        <rect x="548" y="154" width="13" height="11" rx="2" className="rail-diagram__window" />
        <rect x="567" y="154" width="13" height="11" rx="2" className="rail-diagram__window" />
        <circle cx="524" cy="183" r="4" className="rail-diagram__wheel" />
        <circle cx="576" cy="183" r="4" className="rail-diagram__wheel" />
      </g>

      <g>
        <text x="345" y="156" textAnchor="middle" className="rail-diagram__label">
          CHANGE STATION
        </text>
        <line x1="345" y1="168" x2="345" y2="196" className="rail-diagram__tick" />
        <circle cx="345" cy="215" r="34" className="rail-diagram__pulse" />
        <circle cx="345" cy="215" r="23" fill="url(#rail-node-glow)" />
        <circle cx="345" cy="215" r="8" className="rail-diagram__node" />
        <text x="345" y="280" textAnchor="middle" className="rail-diagram__sublabel">
          WALK + FOG
        </text>
      </g>
    </svg>
  );
}

export default function HomePage() {
  return (
    <main className="landing" id="main">
      <div className="landing__grain" aria-hidden="true" />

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
        <div className="hero-stage__scrim" aria-hidden="true" />
        <div className="hero-stage__inner">
          <p className="eyebrow hero-stage__eyebrow">FOG MODE — LIVE CONNECTION CHECK</p>
          <h1 id="hero-title" className="hero-stage__title">
            Will you make the <em className="serif">connection</em>?
          </h1>
          <p className="hero-stage__sub">
            Your first train is running late. Fog Mode reads its live running status, the winter fog, and the walk
            between platforms — then tells you to relax, keep an eye out, or take the next one.
          </p>
          <div className="hero-stage__cta">
            <Link className="btn-amber" href="#check">
              Check your connection <span aria-hidden="true">↓</span>
            </Link>
            <Link className="link-ghost" href="/how-it-works/">
              How it decides <span aria-hidden="true">→</span>
            </Link>
          </div>
          <p className="hero-stage__trust">FREE · NO SIGN-IN · LIVE RAILRADAR DATA</p>
        </div>
        <div className="hero-stage__scroll" aria-hidden="true">
          <span>SCROLL</span>
          <span className="hero-stage__scroll-line" />
        </div>
      </section>

      <StationMarquee />

      <section className="check-section" id="check" aria-labelledby="check-title">
        <div className="section-glow section-glow--amber" aria-hidden="true" />
        <Reveal className="section-shell check-section__inner">
          <header className="section-head check-section__head">
            <p className="section-kicker">THE CHECK</p>
            <h2 id="check-title" className="section-title">
              Check your connection.
            </h2>
            <p className="section-sub">
              Two trains, one change, and the date you board each. Live data, no sign-in, the answer in seconds.
            </p>
            <p className="check-section__note">
              Built for winter fog, late first trains and the platform walk you have to make between them.
            </p>
          </header>
          <div className="check-section__panel">
            <CheckConnectionForm />
            <RecentTrips />
          </div>
        </Reveal>
      </section>

      <section className="signals-section" id="signals" aria-labelledby="signals-title">
        <Reveal className="section-shell">
          <header className="section-head section-head--split">
            <div>
              <p className="section-kicker">FOUR SIGNALS</p>
              <h2 id="signals-title" className="section-title">
                The answer, before you sprint.
              </h2>
            </div>
            <p className="section-sub">
              One lamp, one word, one next move — described for screen readers too, never colour alone.
            </p>
          </header>
          <div className="signal-grid">
            {SIGNALS.map((signal) => (
              <article key={signal.state} className={`signal-card signal-card--${signal.kind}`}>
                <div className="signal-card__lamp">
                  <span className="signal-card__bulb" aria-hidden="true" />
                  <span className="signal-card__icon" aria-hidden="true">
                    <SignalGlyph kind={signal.kind} />
                  </span>
                </div>
                <p className="signal-card__state">{signal.state}</p>
                <h3 className="signal-card__title">{signal.title}</h3>
                <p className="signal-card__action">{signal.action}</p>
              </article>
            ))}
          </div>
        </Reveal>
      </section>

      <section className="how-section" id="how" aria-labelledby="how-title">
        <div className="section-glow section-glow--ice" aria-hidden="true" />
        <Reveal className="section-shell">
          <header className="section-head">
            <p className="section-kicker">HOW IT WORKS</p>
            <h2 id="how-title" className="section-title">
              Live rails, winter fog, <em className="serif">honest</em> maths.
            </h2>
            <p className="section-sub">
              Fog Mode reads both trains and the platform change, then turns the uncertainty into one clear answer.
            </p>
          </header>
          <div className="bento">
            <article className="bento__cell bento__cell--diagram">
              <div className="bento__diagram-head">
                <p className="bento__tag">THE MODEL</p>
                <p className="bento__diagram-cap">Two trains, one change.</p>
              </div>
              <RailsDiagram />
            </article>
            <div className="bento__stack">
              <article className="bento__cell">
                <p className="bento__tag">01 / LIVE FIRST</p>
                <h3 className="bento__title">Live first</h3>
                <p className="bento__text">
                  RailRadar supplies running status, delay and platform for the first train — refreshed while you
                  wait.
                </p>
              </article>
              <article className="bento__cell">
                <p className="bento__tag">02 / FOG MATTERS</p>
                <h3 className="bento__title">Fog matters</h3>
                <p className="bento__text">
                  Open-Meteo visibility stretches the platform walk when winter fog settles over the change station.
                </p>
              </article>
              <article className="bento__cell">
                <p className="bento__tag">03 / SAY IT HONESTLY</p>
                <h3 className="bento__title">Say it honestly</h3>
                <p className="bento__text">
                  A probability and a 90% worst case. Stale data is capped at WATCH, and every source is labelled
                  measured, inferred or guessed.
                </p>
                <Link className="text-link" href="/how-it-works/">
                  Read the full method <span aria-hidden="true">→</span>
                </Link>
              </article>
            </div>
          </div>
        </Reveal>
      </section>

      <section className="sources-band" id="sources" aria-labelledby="sources-title">
        <Reveal className="section-shell sources-band__inner">
          <h2 id="sources-title" className="sr-only">
            Data sources
          </h2>
          <p className="sources-band__kicker">DATA SOURCES</p>
          <ul className="sources-band__list">
            <li className="sources-band__item">
              <span className="sources-band__name">RailRadar API</span>
              <span className="sources-band__note">live running status</span>
            </li>
            <li className="sources-band__item">
              <span className="sources-band__name">Open-Meteo</span>
              <span className="sources-band__note">fog &amp; visibility</span>
            </li>
            <li className="sources-band__item">
              <span className="sources-band__name">DataMeet</span>
              <span className="sources-band__note">8,958 stations</span>
            </li>
          </ul>
          <p className="sources-band__affil">Independent project. Not affiliated with Indian Railways.</p>
        </Reveal>
      </section>

      <section className="faq-section" id="faq" aria-labelledby="faq-title">
        <Reveal className="section-shell">
          <header className="section-head">
            <p className="section-kicker">FAQ</p>
            <h2 id="faq-title" className="section-title">
              Questions, answered straight.
            </h2>
          </header>
          <div className="faq-details-list">
            {LANDING_FAQS.map((faq) => (
              <details key={faq.question} className="faq-details">
                <summary>{faq.question}</summary>
                <p>{faq.answer}</p>
              </details>
            ))}
          </div>
        </Reveal>
      </section>
    </main>
  );
}
