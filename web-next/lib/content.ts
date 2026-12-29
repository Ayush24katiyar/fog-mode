// Static copy for the landing page and the method page. Numbers here mirror
// the engine constants in app/engine (risk.py, fog.py, platform.py) and the
// measured fixtures in fixtures/.

import type { FaqEntry } from "./seo";

/* ---------- Landing FAQ (rendered visibly and mirrored as FAQPage JSON-LD) ---------- */

export const LANDING_FAQS: readonly FaqEntry[] = [
  {
    question: "Is Fog Mode free?",
    answer:
      "Yes. Checking a connection is free, there is no sign-in and no payment. Enter both trains, the change station and the dates, and Fog Mode returns one live verdict with the trains you can still catch.",
  },
  {
    question: "Do I need an account?",
    answer:
      "No. There are no accounts, no passwords and no database of users. Your trip details travel in the page URL, and the optional recent-trips list is stored only in your own browser.",
  },
  {
    question: "Where does the live data come from?",
    answer:
      "RailRadar supplies train schedules and live running status. Open-Meteo supplies the weather used for the winter-fog estimate through the nearest mapped airport weather station. Station lookup uses the DataMeet railways station list. Platform-change times come from a measured station fixture with a labelled fallback elsewhere.",
  },
  {
    question: "What does the probability mean?",
    answer:
      "Fog Mode computes slack (connecting departure minus expected arrival minus the platform-change walk) and turns it into pMake = Φ(slack / σ), the probability you make the connection. It also shows pLow = Φ(slack / σ − 1.28), the 90% worst case. Both are estimates from uncertain live data, never a guarantee.",
  },
  {
    question: "What if the data is old or missing?",
    answer:
      "A live update older than 600 seconds (10 minutes) is stale: uncertainty widens and stale data never raises AT_RISK. A raw AT_RISK is capped at WATCH (STALE_CAP_WATCH), while an existing AT_RISK is held until fresh evidence arrives (STALE_HOLD_AT_RISK). Missing or insufficient data becomes UNKNOWN. A plan the timetable itself makes infeasible, such as a last service already gone, is the one exception.",
  },
  {
    question: "Is my trip stored?",
    answer:
      "Not on a server. The trip you enter lives in the URL so you can refresh or share it. If you save trips, the list is kept in this browser only, under localStorage key fogmode:trips. There are no accounts and no database.",
  },
  {
    question: "Is Fog Mode affiliated with Indian Railways?",
    answer:
      "No. Fog Mode is an independent project. It is not affiliated with Indian Railways, CRIS, IRCTC or NTES, and it does not scrape NTES. Always check station displays and official announcements before you travel.",
  },
  {
    question: "How accurate is it?",
    answer:
      "It is a decision aid, not a guarantee. Fog constants are uncalibrated estimates based on airport visibility rather than line-side visibility. Platform-change times are modelled from a 15-station fixture and fall back to a labelled estimate for other stations. Live feeds can be delayed, patchy or briefly contradictory.",
  },
];

/* ---------- Platform-change fixture summary (fixtures/platform-change.json) ---------- */

export interface PlatformStationRow {
  code: string;
  name: string;
  platforms: number;
  chg: number;
}

export const PLATFORM_STATIONS: readonly PlatformStationRow[] = [
  { code: "NDLS", name: "New Delhi", platforms: 16, chg: 12 },
  { code: "GZB", name: "Ghaziabad", platforms: 6, chg: 9 },
  { code: "ALJN", name: "Aligarh", platforms: 7, chg: 9 },
  { code: "TDL", name: "Tundla", platforms: 7, chg: 10 },
  { code: "CNB", name: "Kanpur Central", platforms: 10, chg: 11 },
  { code: "PRYJ", name: "Prayagraj Jn", platforms: 10, chg: 12 },
  { code: "BSB", name: "Varanasi", platforms: 12, chg: 11 },
  { code: "DDU", name: "Pt. Deen Dayal Upadhyaya Jn", platforms: 8, chg: 10 },
  { code: "PNBE", name: "Patna Jn", platforms: 10, chg: 11 },
  { code: "BJU", name: "Barauni Jn", platforms: 9, chg: 11 },
  { code: "MTJ", name: "Mathura Jn", platforms: 10, chg: 13 },
  { code: "AGC", name: "Agra Cantt", platforms: 6, chg: 10 },
  { code: "VGLJ", name: "Virangana Lakshmibai Jhansi Jn", platforms: 8, chg: 9 },
  { code: "UMB", name: "Ambala Cantt", platforms: 7, chg: 10 },
  { code: "LDH", name: "Ludhiana Jn", platforms: 7, chg: 10 },
];

export const PLATFORM_ALTERNATES = ["KOTA", "SWM", "BPL", "ET", "NGP", "FZR"] as const;

/* ---------- Fog prior map (fixtures/fog-prior.json) ---------- */

export const FOG_AIRPORT_PAIRS = [
  { station: "NDLS", stationName: "New Delhi", airport: "VIDP", airportName: "Delhi" },
  { station: "LKO", stationName: "Lucknow", airport: "VILK", airportName: "Lucknow" },
  { station: "PNBE", stationName: "Patna Jn", airport: "VEPT", airportName: "Patna" },
  { station: "ASR", stationName: "Amritsar", airport: "VIAR", airportName: "Amritsar" },
] as const;

/* ---------- State transition table (/how-it-works/) ---------- */

export interface ThresholdRow {
  from: string;
  to: string;
  condition: string;
}

export const STATE_THRESHOLDS: readonly ThresholdRow[] = [
  { from: "SAFE", to: "AT_RISK", condition: "pLow < 0.40" },
  { from: "SAFE", to: "WATCH", condition: "pLow < 0.50 and pLow ≥ 0.40" },
  { from: "WATCH", to: "AT_RISK", condition: "pLow < 0.40" },
  { from: "WATCH", to: "SAFE", condition: "pLow > 0.60" },
  { from: "AT_RISK", to: "WATCH", condition: "pLow > 0.50" },
  { from: "AT_RISK", to: "AT_RISK", condition: "otherwise it stays AT_RISK" },
  { from: "MISSED", to: "MISSED", condition: "now ≥ depEst and arrEst > depEst" },
  { from: "UNKNOWN", to: "UNKNOWN", condition: "missing or insufficient data only — never staleness alone" },
];
