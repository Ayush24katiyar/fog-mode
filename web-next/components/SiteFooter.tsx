import Link from "next/link";
import { SITE_AFFILIATION, SITE_DISCLAIMER } from "@/lib/site";

const SOURCES = [
  ["RailRadar API", "— live running status, delay, platforms"],
  ["Open-Meteo", "— visibility, temperature, dew point via nearest airport proxy"],
  ["DataMeet", "— 8,958 station codes and names"],
  ["Measured fixture", "— 15 stations + labelled fallbacks"],
] as const;

/**
 * Global colophon footer (server component): brand, data-source ledger and
 * the disclaimer, credits and crawlable internal links.
 */
export function SiteFooter() {
  return (
    <footer className="colophon">
      <div className="shell colophon__grid">
        <div className="colophon__brand">
          <p className="colophon__wordmark">Fog Mode</p>
          <p className="colophon__pos">
            One verdict, the 90% worst case and the next trains you can catch — for a two-train connection in winter
            fog.
          </p>
          <p className="colophon__affil">{SITE_AFFILIATION}</p>
          <nav className="colophon__nav" aria-label="Footer">
            <Link href="/">Home</Link>
            <Link href="/how-it-works/">How it works</Link>
            <Link href="/#check">Check a connection</Link>
            <Link href="/#signals">Signals</Link>
          </nav>
        </div>

        <div className="colophon__sources">
          <h2 className="colophon__h2">Data sources</h2>
          <ul className="colophon__ledger">
            {SOURCES.map(([name, detail]) => (
              <li key={name}>
                <span className="colophon__src">{name}</span>
                <span className="colophon__detail">{detail}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="colophon__legal">
          <p className="colophon__credits">
            Live data by RailRadar API · Weather data by Open-Meteo · Station data from DataMeet railways · Platform
            layout from a measured station fixture ·{" "}
            <Link className="colophon__link" href="/how-it-works/">
              Sources &amp; method
            </Link>
          </p>
          <p className="colophon__disclaimer">{SITE_DISCLAIMER}</p>
        </div>
      </div>
    </footer>
  );
}
