import Link from "next/link";
import type { Basis, Decision } from "@/lib/types";
import { BASIS_HINT, BASIS_LABEL, formatAge, formatISTTime } from "@/lib/format";

function safeBasis(basis: Basis): Basis {
  return basis === "measured" || basis === "inferred" || basis === "guessed" ? basis : "guessed";
}

/** Sources table + disclaimer, same rows as the API (duplicates retained). */
export function Provenance({ decision }: { decision: Decision }) {
  const provenance = decision.provenance;
  const sources = Array.isArray(provenance?.sources) ? provenance.sources : [];

  return (
    <section className="sheet-section provenance" aria-labelledby="provenance-title">
      <header className="sheet-head">
        <span className="sheet-head__idx" aria-hidden="true">
          04
        </span>
        <h2 id="provenance-title" className="sheet-head__title">
          Sources
        </h2>
      </header>

      {sources.length === 0 ? (
        <p className="sources__empty">No sources were attached to this decision.</p>
      ) : (
        <table className="sources__table">
          <thead>
            <tr>
              <th scope="col">Source</th>
              <th scope="col">Basis</th>
              <th scope="col">Age</th>
              <th scope="col">Observed</th>
            </tr>
          </thead>
          <tbody>
            {sources.map((source, index) => {
              const basis = safeBasis(source.basis);
              const age =
                typeof source.ageSec === "number" && Number.isFinite(source.ageSec)
                  ? formatAge(source.ageSec)
                  : "age unknown";
              const observed = formatISTTime(source.at) ?? "—";
              return (
                <tr key={`${source.name}-${index}`}>
                  <td data-col="source" data-label="Source">
                    <span className="sources__name">{source.name}</span>
                    {source.note && <span className="sources__note">{source.note}</span>}
                  </td>
                  <td data-col="basis" data-label="Basis">
                    <span className="sources__basis" title={BASIS_HINT[basis]}>
                      <span
                        className={`sources__dot sources__dot--${basis}`}
                        aria-hidden="true"
                      />
                      {BASIS_LABEL[basis]}
                    </span>
                  </td>
                  <td data-col="age" data-label="Age">
                    <span className="sources__age">{age}</span>
                  </td>
                  <td data-col="observed" data-label="Observed">
                    <span className="sources__observed">{observed}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <p className="sources__disclaimer">
        Decision aid, not a guarantee. Data can be late or missing; platforms change. Always check
        station displays.{" "}
        <Link href="/how-it-works/">How the method works →</Link>
      </p>
    </section>
  );
}
