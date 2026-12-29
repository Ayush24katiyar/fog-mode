import Link from "next/link";
import { SITE_AFFILIATION, SITE_DISCLAIMER } from "@/lib/site";

/**
 * Global footer (server component): the non-affiliation disclaimer, decision-aid
 * note, data credits and crawlable internal links.
 */
export function SiteFooter() {
  return (
    <footer className="night-footer">
      <div className="night-footer__inner">
        <p className="night-footer__disclaimer">{SITE_AFFILIATION}</p>
        <p className="night-footer__credits">{SITE_DISCLAIMER}</p>
        <p className="night-footer__credits">
          Live data by RailRadar API · Weather data by Open-Meteo · Station data from DataMeet railways · Platform
          layout from a measured station fixture ·{" "}
          <Link className="night-footer__link" href="/how-it-works/">
            Sources &amp; method
          </Link>
        </p>
        <nav className="night-footer__nav" aria-label="Footer">
          <Link href="/">Home</Link>
          <Link href="/how-it-works/">How it works</Link>
          <Link href="/#check">Check a connection</Link>
        </nav>
      </div>
    </footer>
  );
}
