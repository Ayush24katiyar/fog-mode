import Link from "next/link";
import { BrandMark } from "@/components/BrandMark";
import { SITE_AFFILIATION, SITE_DISCLAIMER } from "@/lib/site";
import { NightFooterStage } from "@/components/footer/NightFooterStage";

export function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="night-foot">
      <NightFooterStage line="Signals change. So do platforms." />
      <div className="shell night-foot__grid">
        <div className="night-foot__brand">
          <p className="night-foot__wordmark">
            <span className="night-foot__mark">
              <BrandMark />
            </span>
            Fog Mode
          </p>
          <p className="night-foot__pos">One verdict, the 90% worst case and the next trains you can still catch.</p>
        </div>
        <nav className="night-foot__nav" aria-label="Footer">
          <Link className="night-foot__navlink" href="/#check">
            Check a connection
          </Link>
          <Link className="night-foot__navlink" href="/#signals">
            Signals
          </Link>
          <Link className="night-foot__navlink" href="/how-it-works/">
            How it works
          </Link>
          <Link className="night-foot__navlink" href="/#faq">
            FAQ
          </Link>
        </nav>
        <section className="night-foot__sources" aria-labelledby="footer-data-sources">
          <h2 id="footer-data-sources" className="night-foot__h2">
            Data sources
          </h2>
          <ul className="night-foot__ledger">
            <li>
              <span className="night-foot__src">RailRadar API</span>
              <span className="night-foot__detail">— live running status, delay, platforms</span>
            </li>
            <li>
              <span className="night-foot__src">Open-Meteo</span>
              <span className="night-foot__detail">— visibility, temperature, dew point via nearest airport proxy</span>
            </li>
            <li>
              <span className="night-foot__src">DataMeet</span>
              <span className="night-foot__detail">— 8,958 station codes and names</span>
            </li>
            <li>
              <span className="night-foot__src">Measured fixture</span>
              <span className="night-foot__detail">— 15 stations + labelled fallbacks</span>
            </li>
          </ul>
        </section>
        <div className="night-foot__legal">
          <p className="night-foot__credits">
            Live data by RailRadar API · Weather data by Open-Meteo · Station data from DataMeet railways · Platform
            layout from a measured station fixture ·{" "}
            <Link className="night-foot__link" href="/how-it-works/">
              Sources &amp; method
            </Link>
          </p>
          <p className="night-foot__disclaimer">{SITE_DISCLAIMER}</p>
        </div>
        <div className="night-foot__base">
          <p className="night-foot__copy">© {year} Fog Mode</p>
          <p className="night-foot__affil">{SITE_AFFILIATION}</p>
        </div>
      </div>
    </footer>
  );
}
