import type { AssessTrip, AssessTripLeg } from "@/lib/types";
import { formatDelayWords, formatISTTime } from "@/lib/format";
import { RouteLine } from "./RouteLine";

function delayLabel(delayMin: number | null): string | null {
  if (delayMin == null || !Number.isFinite(delayMin)) return null;
  if (Math.abs(delayMin) < 0.5) return "On time";
  return delayMin > 0 ? `${formatDelayWords(delayMin)} late` : `${formatDelayWords(delayMin)} early`;
}

function delayTone(delayMin: number | null): "late" | "ok" | "none" {
  if (delayMin == null || !Number.isFinite(delayMin)) return "none";
  if (Math.abs(delayMin) < 0.5) return "ok";
  return delayMin > 0 ? "late" : "ok";
}

function ManifestRow({
  leg,
  role,
  platform,
  tentative,
  platformNote,
}: {
  leg: AssessTripLeg;
  role: string;
  platform: number | null;
  tentative: boolean;
  platformNote: "arr" | "dep";
}) {
  const dep = formatISTTime(leg.schedDep) ?? "—";
  const arr = formatISTTime(leg.schedArr) ?? "—";
  const names = [leg.fromName, leg.toName].filter(Boolean).join(" → ");
  const delay = delayLabel(leg.delayMin);
  const tone = delayTone(leg.delayMin);

  return (
    <tr>
      <td data-col="train" data-label="Train">
        <span className="manifest__role">{role}</span>
        <span className="manifest__train">{leg.trainNo}</span>
      </td>
      <td data-col="service" data-label="Service">
        <p className="manifest__name">{leg.name ?? "—"}</p>
      </td>
      <td data-col="route" data-label="Route">
        <p className="manifest__codes">
          {leg.from} → {leg.to}
        </p>
        {names && <p className="manifest__names">{names}</p>}
      </td>
      <td data-col="dep" data-label="Dep">
        <span className="manifest__time">{dep}</span>
      </td>
      <td data-col="arr" data-label="Arr">
        <span className="manifest__time">{arr}</span>
      </td>
      <td data-col="pf" data-label="PF">
        <span className="manifest__pf-wrap">
          <span className="manifest__pf">{platform != null ? platform : "—"}</span>
          <span className="manifest__pf-note">{platformNote}</span>
          {platform != null && tentative && <span className="manifest__pf-tent">tentative</span>}
        </span>
      </td>
      <td data-col="running" data-label="Running">
        <span className={`manifest__run is-${tone}`}>
          <span className="manifest__run-dot" aria-hidden="true" />
          {delay ?? "—"}
        </span>
      </td>
    </tr>
  );
}

/** Itinerary: route line + manifest table for both legs. */
export function Itinerary({ trip }: { trip: AssessTrip }) {
  const [leg1, leg2] = trip.legs;
  const change = trip.changeStation || leg2.from || leg1.to;
  const changePlatform = trip.changePlatform ?? leg2.platform ?? null;

  return (
    <section className="sheet-section itinerary" aria-labelledby="itinerary-title">
      <header className="sheet-head">
        <span className="sheet-head__idx" aria-hidden="true">
          01
        </span>
        <h2 id="itinerary-title" className="sheet-head__title">
          Your trains
        </h2>
        <span className="sheet-head__meta">All times IST</span>
      </header>

      <RouteLine
        from={leg1.from}
        via={change}
        to={leg2.to}
        leg1No={leg1.trainNo}
        leg2No={leg2.trainNo}
      />

      <table className="manifest">
        <thead>
          <tr>
            <th scope="col">Train</th>
            <th scope="col">Service</th>
            <th scope="col">Route</th>
            <th scope="col">Dep</th>
            <th scope="col">Arr</th>
            <th scope="col">PF</th>
            <th scope="col">Running</th>
          </tr>
        </thead>
        <tbody>
          <ManifestRow
            leg={leg1}
            role="Arrives"
            platform={leg1.platform}
            tentative={false}
            platformNote="arr"
          />
          <ManifestRow
            leg={leg2}
            role="Connects"
            platform={changePlatform}
            tentative={trip.changePlatformTentative}
            platformNote="dep"
          />
        </tbody>
      </table>
    </section>
  );
}
