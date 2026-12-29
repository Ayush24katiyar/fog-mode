import { ConnectionStage3D } from "@/components/three/ConnectionStage3D";
import type { StageInput } from "@/components/three/stageModel";
import { TripToolbar } from "./TripToolbar";

interface TripLoadingProps {
  stageInput: StageInput;
  l1: string;
  f1: string;
  t1: string;
  l2: string;
  t2: string;
}

/** Loading page: toolbar loading variant + warming 3D stage + flat skeleton sheet. */
export function TripLoading({ stageInput, l1, f1, t1, l2, t2 }: TripLoadingProps) {
  return (
    <div className="trip__page">
      <h1 className="sr-only">Your connection</h1>

      <TripToolbar variant="loading" routeLabel={`${l1} → ${l2} via ${t1}`} />

      <div className="trip-hero trip-hero--loading">
        <ConnectionStage3D {...stageInput} />
        <p className="trip-hero__status">
          <span className="trip-hero__dot" aria-hidden="true" />
          Checking live running status…
        </p>
      </div>

      <div className="trip-sheet trip-sheet--loading" aria-busy="true">
        <p className="sr-only" role="status">
          Checking live running status. Your two trains…
        </p>

        <p className="trip-loading__route">
          <span>
            <strong>{l1}</strong> {f1} → {t1}
          </span>
          <span aria-hidden="true"> · </span>
          <span>
            <strong>{l2}</strong> {t1} → {t2}
          </span>
        </p>

        <div className="trip-loading__grid" aria-hidden="true">
          <div className="trip-loading__left">
            <div className="skel skel--state" />
            <div className="skel skel--headline" />
          </div>
          <div className="trip-loading__right">
            <div className="skel skel--pct" />
            <div className="trip-loading__ruler">
              <span className="trip-loading__ruler-base" />
              <span className="trip-loading__scan" />
            </div>
          </div>
        </div>

        <div className="trip-loading__ledger" aria-hidden="true">
          <div className="skel skel--ledger" />
          <div className="skel skel--ledger" />
          <div className="skel skel--ledger" />
        </div>

        <div className="trip-loading__rows" aria-hidden="true">
          <div className="skel skel--row" />
          <div className="skel skel--row" />
        </div>
      </div>
    </div>
  );
}
