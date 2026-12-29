import type { Decision } from "@/lib/types";
import { formatMarginDisplay } from "@/lib/format";

function safeToken(value: string): string | null {
  const token = value.trim().toLowerCase().replace(/[^a-z_-]/g, "");
  return token ? token : null;
}

/** Always-open reasoning ledger: arithmetic trace + triggered rules. */
export function ReasoningLedger({ decision }: { decision: Decision }) {
  const explain = Array.isArray(decision.explain) ? decision.explain : [];
  const reasons = Array.isArray(decision.reasons) ? decision.reasons : [];
  const total = explain.length + reasons.length;

  return (
    <section className="sheet-section reasoning-ledger" aria-labelledby="ledger-title">
      <header className="sheet-head">
        <span className="sheet-head__idx" aria-hidden="true">
          03
        </span>
        <h2 id="ledger-title" className="sheet-head__title">
          Why this call
        </h2>
        <span className="sheet-head__meta">
          {total} {total === 1 ? "entry" : "entries"}
        </span>
      </header>

      <div className="ledger__group">
        <h3 className="ledger__subhead">Arithmetic trace</h3>
        {explain.length > 0 ? (
          <ol className="ledger__list">
            {explain.map((item, index) => (
              <li key={`${item.ruleId}-${index}`} className="ledger__row">
                <span className="ledger__idx" aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <code className="ledger__rule">{item.ruleId}</code>
                <span className="ledger__margin" title={String(item.margin)}>
                  {formatMarginDisplay(item.margin)}
                </span>
                <p className="ledger__sentence">{item.sentence}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="ledger__empty">No arithmetic trace was attached to this decision.</p>
        )}
      </div>

      {reasons.length > 0 && (
        <div className="ledger__group ledger__group--reasons">
          <h3 className="ledger__subhead">Rules triggered</h3>
          <ul className="ledger__list">
            {reasons.map((reason, index) => {
              const severity = reason.severity ? safeToken(reason.severity) : null;
              return (
                <li key={`${reason.ruleId}-${index}`} className="ledger__row">
                  <span className="ledger__idx" aria-hidden="true">
                    {String(explain.length + index + 1).padStart(2, "0")}
                  </span>
                  <code className="ledger__rule">{reason.ruleId}</code>
                  <span className="ledger__margin">
                    {severity ? (
                      <span className={`ledger__severity ledger__severity--${severity}`}>
                        {reason.severity}
                      </span>
                    ) : null}
                  </span>
                  <p className="ledger__sentence">{reason.text}</p>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
