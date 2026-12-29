"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

const STORAGE_KEY = "fogmode:trips";
const KNOWN_STATES = new Set(["SAFE", "WATCH", "AT_RISK", "MISSED", "UNKNOWN"]);

interface SavedTrip {
  q: string;
  title: string;
  savedAt: string;
  state?: string;
}

function readTrips(): SavedTrip[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const trips: SavedTrip[] = [];
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) continue;
      const record = item as Record<string, unknown>;
      const q = typeof record.q === "string" ? record.q.replace(/^\?/, "").trim() : "";
      const title = typeof record.title === "string" ? record.title.trim() : "";
      const savedAt = typeof record.savedAt === "string" ? record.savedAt : "";
      const state =
        typeof record.state === "string" && KNOWN_STATES.has(record.state) ? record.state : undefined;
      if (!q || !title) continue;
      trips.push({ q, title, savedAt, ...(state ? { state } : {}) });
    }
    return trips.slice(0, 6);
  } catch {
    return [];
  }
}

function stateClass(state: string): string {
  return state.toLowerCase().replace(/_/g, "-");
}

/** Recent trips saved by the trip page in this browser only; hidden when empty. */
export function RecentTrips() {
  const [trips, setTrips] = useState<SavedTrip[]>([]);

  useEffect(() => {
    setTrips(readTrips());
  }, []);

  if (trips.length === 0) return null;

  return (
    <section className="recent-trips" aria-labelledby="recent-trips-title">
      <div className="recent-trips__head">
        <h2 id="recent-trips-title" className="recent-trips__title">
          Recent trips
        </h2>
        <span className="recent-trips__meta">Saved in this browser only</span>
      </div>
      <ul className="recent-trips__list">
        {trips.map((trip) => (
          <li key={trip.q}>
            <Link className="recent-trip" href={`/trip/?${trip.q}`}>
              {trip.state && (
                <span
                  className={`recent-trip__dot recent-trip__dot--${stateClass(trip.state)}`}
                  aria-hidden="true"
                />
              )}
              <span className="recent-trip__title">{trip.title}</span>
              {trip.state && <span className="recent-trip__state">{trip.state}</span>}
              <span className="recent-trip__arrow" aria-hidden="true">
                →
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
