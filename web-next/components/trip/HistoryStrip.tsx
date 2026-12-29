import type { RiskState } from "@/lib/types";
import { formatISTTime } from "@/lib/format";

export interface HistoryEntry {
  state: RiskState;
  prev: RiskState | null;
  at: number;
}

/** State-change strip: rendered only after at least one change this visit. */
export function HistoryStrip({ history }: { history: HistoryEntry[] }) {
  if (history.length <= 1) return null;

  return (
    <section className="sheet-section trip-history" aria-labelledby="trip-history-title">
      <h2 id="trip-history-title" className="trip-history__title">
        State changes this visit
      </h2>
      <ul className="trip-history__list">
        {history.slice(1).map((entry, index) => {
          const clock = formatISTTime(entry.at);
          return (
            <li key={`${entry.at}-${index}`} className="trip-history__item">
              <span className="trip-history__states">
                {entry.prev ?? "UNKNOWN"} → {entry.state}
              </span>
              <span className="trip-history__time">{clock ? ` · ${clock} IST` : ""}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
