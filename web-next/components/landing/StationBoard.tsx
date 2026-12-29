import Link from "next/link";
import { PLATFORM_STATIONS } from "@/lib/content";

const BOARD_CODES = ["NDLS", "CNB", "PRYJ", "BSB", "PNBE", "BJU"] as const;

const BOARD_ROWS = BOARD_CODES.map((code) => PLATFORM_STATIONS.find((station) => station.code === code)).filter(
  (station): station is (typeof PLATFORM_STATIONS)[number] => Boolean(station)
);

/** Station board: measured platform-change fixture rows replacing the old ticker. */
export function StationBoard() {
  return (
    <section className="board-band" aria-labelledby="board-title">
      <div className="shell board-band__grid">
        <div className="board-band__intro">
          <h2 id="board-title" className="board-band__kicker">
            MEASURED PLATFORM CHANGES
          </h2>
          <p className="board-band__text">
            Measured, not guessed: 15 stations with platform counts, footbridges and step-free access. The rest carry
            a labelled fallback.
          </p>
          <Link className="board-band__link" href="/how-it-works/#platform-title">
            How platform changes are measured <span aria-hidden="true">→</span>
          </Link>
        </div>

        <div className="board-band__tablewrap">
          <table className="board-table">
            <caption className="sr-only">Measured platform-change stations</caption>
            <thead>
              <tr>
                <th scope="col">CODE</th>
                <th scope="col">STATION</th>
                <th scope="col" className="board-table__num">
                  PLATFORMS
                </th>
                <th scope="col" className="board-table__num">
                  TYPICAL CHANGE
                </th>
              </tr>
            </thead>
            <tbody>
              {BOARD_ROWS.map((row) => (
                <tr key={row.code}>
                  <th scope="row" className="board-table__code">
                    {row.code}
                  </th>
                  <td className="board-table__name">{row.name}</td>
                  <td className="board-table__num">{row.platforms}</td>
                  <td className="board-table__num">{row.chg} min</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
