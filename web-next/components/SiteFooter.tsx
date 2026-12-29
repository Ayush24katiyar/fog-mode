import Link from "next/link";
import { BrandMark } from "@/components/BrandMark";
import { SITE_AFFILIATION, SITE_DISCLAIMER } from "@/lib/site";

const SOURCES = [
  ["RailRadar API", "— live running status, delay, platforms"],
  ["Open-Meteo", "— visibility, temperature, dew point via nearest airport proxy"],
  ["DataMeet", "— 8,958 station codes and names"],
  ["Measured fixture", "— 15 stations + labelled fallbacks"],
] as const;

const FOOTER_LINKS = [
  ["01", "Check a connection", "/#check"],
  ["02", "Signals", "/#signals"],
  ["03", "How it works", "/how-it-works/"],
  ["04", "FAQ", "/#faq"],
] as const;

/**
 * Global station footer (server component): announcement strip, brand,
 * departure-board links, paper station notice, data-source ledger, legal
 * row and the closing sign-off.
 */
export function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="station-foot">
      <div className="station-foot__ticker">
        <div className="shell">
          <div className="station-foot__ticker-row">
            <span className="station-foot__ticker-label">ANNOUNCEMENT</span>
            <p className="station-foot__ticker-msg">
              Attention passengers: doors will close automatically. Your connection might not.
            </p>
          </div>
        </div>
      </div>

      <div className="shell station-foot__grid">
        <div className="station-foot__brand">
          <p className="station-foot__wordmark">
            <span className="station-foot__mark">
              <BrandMark />
            </span>
            Fog Mode
          </p>
          <p className="station-foot__eyebrow">YOU ARE HERE: BETWEEN TWO TRAINS.</p>
          <p className="station-foot__pos">
            One verdict, the 90% worst case and the next trains you can catch — for a two-train connection in winter
            fog.
          </p>
          <p className="station-foot__affil">{SITE_AFFILIATION}</p>
        </div>

        <nav className="station-foot__nav" aria-label="Footer">
          <p className="station-foot__navhead" aria-hidden="true">
            <span>PF</span>
            <span>Service</span>
            <span />
          </p>
          {FOOTER_LINKS.map(([num, label, href]) => (
            <Link key={href} className="station-foot__row" href={href}>
              <span className="station-foot__row-num">{num}</span>
              <span className="station-foot__row-label">{label}</span>
              <span className="station-foot__row-arrow" aria-hidden="true">
                →
              </span>
            </Link>
          ))}
        </nav>

        <aside className="station-foot__notice" aria-label="Station notice">
          <div className="station-foot__notice-head">
            <span className="station-foot__stamp">NOTICE</span>
            <span className="station-foot__notice-meta">STATION NOTICE / FOG MODE</span>
          </div>
          <ul className="station-foot__notice-list">
            <li>
              Mind the gap — between the train and the platform, and between your arrival and your connection.
            </li>
            <li>
              <span lang="hi-Latn">Kripya dhyan dein: platform badal sakta hai.</span>{" "}
              <span className="station-foot__notice-hi">(Please note: the platform may change.)</span>
            </li>
            <li>Beware of unauthorised vendors. Especially the ones selling certainty.</li>
          </ul>
          <p className="station-foot__notice-sign">By order — Station Master, Fog Mode</p>
        </aside>

        <section className="station-foot__sources" aria-labelledby="footer-data-sources">
          <h2 id="footer-data-sources" className="station-foot__h2">
            Data sources
          </h2>
          <ul className="station-foot__ledger">
            {SOURCES.map(([name, detail]) => (
              <li key={name}>
                <span className="station-foot__src">{name}</span>
                <span className="station-foot__detail">{detail}</span>
              </li>
            ))}
          </ul>
        </section>

        <div className="station-foot__legal">
          <p className="station-foot__credits">
            Live data by RailRadar API · Weather data by Open-Meteo · Station data from DataMeet railways · Platform
            layout from a measured station fixture ·{" "}
            <Link className="station-foot__link" href="/how-it-works/">
              Sources &amp; method
            </Link>
          </p>
          <p className="station-foot__disclaimer">{SITE_DISCLAIMER}</p>
        </div>

        <div className="station-foot__end">
          <div className="station-foot__end-left">
            <span className="station-foot__signal" aria-hidden="true">
              <span className="station-foot__signal-dot station-foot__signal-dot--green" />
              <span className="station-foot__signal-dot station-foot__signal-dot--amber" />
              <span className="station-foot__signal-dot station-foot__signal-dot--red" />
            </span>
            <p className="station-foot__end-text">
              End of the line. Please mind the gap between the estimate and the announcement.
            </p>
          </div>
          <p className="station-foot__copy">© {year} Fog Mode</p>
        </div>
      </div>
    </footer>
  );
}
