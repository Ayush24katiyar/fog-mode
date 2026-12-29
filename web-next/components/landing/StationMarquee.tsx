const STATIONS = [
  ["NDLS", "New Delhi"],
  ["GZB", "Ghaziabad"],
  ["HWH", "Howrah Jn"],
  ["BPL", "Bhopal Jn"],
  ["CNB", "Kanpur Central"],
  ["PNBE", "Patna Jn"],
  ["LKO", "Lucknow"],
  ["ASR", "Amritsar Jn"],
  ["BSB", "Varanasi Jn"],
  ["MTJ", "Mathura Jn"],
  ["AGC", "Agra Cantt"],
  ["BJU", "Barauni Jn"],
  ["UMB", "Ambala Cant Jn"],
  ["LDH", "Ludhiana Jn"],
  ["KOTA", "Kota Jn"],
  ["SWM", "Sawai Madhopur"],
  ["ET", "Itarsi Jn"],
  ["NGP", "Nagpur"],
  ["FZR", "Firozpur Cant"],
  ["BCT", "Mumbai Central"],
  ["ST", "Surat"],
  ["PUNE", "Pune Jn"],
  ["MAS", "Chennai Central"],
  ["SBC", "Bangalore City Jn"],
] as const;

/** Decorative station-code ticker. Duplicate set is aria-hidden for the loop. */
export function StationMarquee() {
  return (
    <section className="marquee" aria-label="Stations across the Indian Railways network">
      <div className="marquee__clip">
        <div className="marquee__track">
          <ul className="marquee__set">
            {STATIONS.map(([code, name]) => (
              <li key={code} className="marquee__item">
                <span className="marquee__code">{code}</span>
                <span className="marquee__name">{name}</span>
              </li>
            ))}
          </ul>
          <ul className="marquee__set" aria-hidden="true">
            {STATIONS.map(([code, name]) => (
              <li key={`dup-${code}`} className="marquee__item">
                <span className="marquee__code">{code}</span>
                <span className="marquee__name">{name}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
