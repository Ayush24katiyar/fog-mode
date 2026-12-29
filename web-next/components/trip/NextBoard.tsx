import type { AlternativeStatus, Decision } from "@/lib/types";
import { formatISTTime, formatPercent, platformChipInfo } from "@/lib/format";

interface NextRow {
  key: string;
  trainNo: string;
  name?: string;
  dep: string | number;
  pMake: number;
  status: AlternativeStatus;
  bufferMin: number;
  platform?: string | number;
  platformTentative?: boolean;
  isNextService: boolean;
  highlight: boolean;
}

/** Next departures board. Row construction matches the previous NextTrainsCard. */
export function NextBoard({
  decision,
  changeStation,
}: {
  decision: Decision;
  changeStation: string;
}) {
  const alternatives = Array.isArray(decision.alternatives) ? decision.alternatives : [];
  const next = decision.nextService;
  const rows: NextRow[] = [];
  let skipTrainNo: string | null = null;
  let markedCatchable = false;

  if (next) {
    rows.push({
      key: `next-${next.trainNo}`,
      trainNo: next.trainNo,
      dep: next.dep,
      pMake: next.pMake,
      status: "catchable",
      bufferMin: next.bufferMin,
      platform: next.platform,
      platformTentative: next.platformTentative,
      isNextService: true,
      highlight: true,
    });
    skipTrainNo = next.trainNo;
    markedCatchable = true;
  }

  for (const alt of alternatives) {
    if (skipTrainNo && alt.trainNo === skipTrainNo) continue;
    const catchable = alt.status === "catchable";
    const highlight = !markedCatchable && catchable;
    if (highlight) markedCatchable = true;
    rows.push({
      key: `${alt.trainNo}-${String(alt.dep)}-${rows.length}`,
      trainNo: alt.trainNo,
      name: alt.name,
      dep: alt.dep,
      pMake: alt.pMake,
      status: alt.status,
      bufferMin: alt.bufferMin,
      platform: alt.platform,
      platformTentative: alt.platformTentative,
      isNextService: false,
      highlight,
    });
  }

  const meta =
    rows.length > 0
      ? `${rows.length} later ${rows.length === 1 ? "train" : "trains"}`
      : `from ${changeStation || "this station"}`;

  return (
    <section className="sheet-section next-board" aria-labelledby="next-board-title">
      <header className="sheet-head">
        <span className="sheet-head__idx" aria-hidden="true">
          02
        </span>
        <h2 id="next-board-title" className="sheet-head__title">
          Next departures
        </h2>
        <span className="sheet-head__meta">{meta}</span>
      </header>

      {rows.length === 0 ? (
        <div className="next-empty">
          <span className="next-empty__label">NONE</span>
          <div>
            <p className="next-empty__title">No later trains between these stations.</p>
            <p className="next-empty__sub">
              Check station displays or ask staff at {changeStation || "this station"} for the next
              departure.
            </p>
          </div>
        </div>
      ) : (
        <table className="next-board__table">
          <thead>
            <tr>
              <th scope="col">Dep</th>
              <th scope="col">Train</th>
              <th scope="col">Service</th>
              <th scope="col">PF</th>
              <th scope="col">Chance</th>
              <th scope="col">Call</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const depClock = formatISTTime(row.dep) ?? String(row.dep);
              const chip = platformChipInfo(row.platform, row.platformTentative);
              const catchable = row.status === "catchable";
              const spare = typeof row.bufferMin === "number" && row.bufferMin > 0;
              return (
                <tr key={row.key} className={`board__row${row.highlight ? " board__row--best" : ""}`}>
                  <td data-col="dep" data-label="Dep">
                    <span className="board__dep">
                      <span className="board__dep-time">{depClock}</span>
                      <span className="board__ist">IST</span>
                    </span>
                  </td>
                  <td data-col="train" data-label="Train">
                    <span className="board__train-no">{row.trainNo}</span>
                    {row.isNextService ? (
                      <span className="board__note">Next service</span>
                    ) : row.highlight ? (
                      <span className="board__note">Earliest catchable</span>
                    ) : null}
                  </td>
                  <td data-col="service" data-label="Service">
                    <span className="board__service">{row.name ?? "—"}</span>
                  </td>
                  <td data-col="pf" data-label="PF">
                    {chip ? (
                      <span
                        className="board__pf"
                        title={
                          chip.tentative
                            ? "Tentative platform from the feed — may change; check station displays"
                            : "Platform reported by the feed — always check station displays"
                        }
                      >
                        {chip.platform}
                        {chip.tentative ? "*" : ""}
                      </span>
                    ) : (
                      <span className="board__pf">—</span>
                    )}
                  </td>
                  <td data-col="chance" data-label="Chance">
                    <span className="board__pct">{formatPercent(row.pMake)}</span>
                  </td>
                  <td data-col="call" data-label="Call">
                    <span className={`board__call ${catchable ? "is-ok" : "is-no"}`}>
                      <span aria-hidden="true">{catchable ? "✓" : "✕"}</span>{" "}
                      {catchable ? "Catchable" : "Can't make it"}
                    </span>
                    {spare && <span className="board__spare">{Math.round(row.bufferMin)} min spare</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
