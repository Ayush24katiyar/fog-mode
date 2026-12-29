// Shared types for the Fog Mode web client. Shapes mirror the live API
// contract (POST /api/assess and the engine Decision JSON v1).

export type RiskState = "SAFE" | "WATCH" | "AT_RISK" | "MISSED" | "UNKNOWN";
export type Basis = "measured" | "inferred" | "guessed";
export type ProvenanceLabel = "LIVE" | "REPLAY" | "SIMULATED";
export type AlternativeStatus = "catchable" | "cant_make_it";

/* ---------- Decision JSON ---------- */

export interface DecisionParts {
  arrEst: number;
  depEst: number;
  walk: number;
  sigmaArr: number;
  sigmaWalk: number;
  sigmaDep: number;
  staleSec: number;
  fog: number;
}

export interface Reason {
  ruleId: string;
  text: string;
  severity?: string;
}

export interface ExplainItem {
  ruleId: string;
  margin: string | number;
  sentence: string;
}

/** The earliest service you could still catch, or null when there is none. */
export interface NextService {
  trainNo: string;
  dep: string | number;
  pMake: number;
  bufferMin: number;
  platform?: string | number;
  platformTentative?: boolean;
}

/** A later candidate shown in the Next trains card (up to 3). */
export interface Alternative {
  trainNo: string;
  dep: string | number;
  pMake: number;
  status: AlternativeStatus;
  bufferMin: number;
  platform?: string | number;
  platformTentative?: boolean;
  name?: string;
}

export interface ProvenanceSource {
  name: string;
  /** ISO-8601 UTC timestamp string, epoch seconds, or null when unknown. */
  at?: string | number | null;
  ageSec?: number;
  basis: Basis;
  note?: string;
}

export interface Provenance {
  label: ProvenanceLabel;
  sources: ProvenanceSource[];
}

export interface TripLeg {
  trainNo: string;
  name?: string;
  from: string;
  to: string;
  departureDate?: string;
  departureTime?: string;
  arrivalDate?: string;
  arrivalTime?: string;
  platform?: string;
  platformTentative?: boolean;
  delayMin?: number;
}

export interface WinterDelayPrior {
  category: string;
  p90Min: number;
  p50Min?: number;
  season?: string;
  source?: string;
}

export interface PlatformChangePrior {
  minutes: number;
  basis?: Basis;
  fromPlatform?: string;
  toPlatform?: string;
}

export interface FogPrior {
  risk?: number;
  label?: string;
}

export interface TripPriors {
  winterDelay?: WinterDelayPrior;
  platformChange?: PlatformChangePrior;
  fog?: FogPrior;
}

/** Optional trip metadata used by formatting helpers. */
export interface TripInfo {
  id?: string;
  title?: string;
  changeStation?: string;
  changeStationName?: string;
  changePlatform?: string | null;
  changePlatformTentative?: boolean;
  walkSec?: number;
  lastService?: boolean;
  legs?: TripLeg[];
  priors?: TripPriors;
}

export interface Decision {
  v: number;
  state: RiskState;
  pMake: number;
  pLow: number;
  slackSec: number;
  sigmaSec: number;
  parts: DecisionParts;
  reasons: Reason[];
  nextService: NextService | null;
  nextCheckAt: string | number;
  explain: ExplainItem[];
  provenance: Provenance;
  trip?: TripInfo;
  alternatives?: Alternative[];
  priors?: TripPriors;
}

/* ---------- POST /api/assess ---------- */

export interface AssessLegInput {
  trainNo: string;
  from: string;
  to: string;
  /** Boarding date at this leg's `from` station, YYYY-MM-DD. */
  date: string;
}

export interface AssessTripLeg {
  trainNo: string;
  name: string | null;
  from: string;
  fromName: string | null;
  to: string;
  toName: string | null;
  /** Epoch seconds. */
  schedDep: number | null;
  /** Epoch seconds. */
  schedArr: number | null;
  platform: number | null;
  delayMin: number | null;
}

export interface AssessTrip {
  title: string;
  changeStation: string;
  changeStationName: string | null;
  changePlatform: number | null;
  changePlatformTentative: boolean;
  walkSec: number | null;
  legs: [AssessTripLeg, AssessTripLeg];
}

export interface AssessResponse {
  ok: boolean;
  /** Epoch seconds. */
  assessedAt: number;
  /** Epoch seconds. */
  nextCheckAt: number;
  refreshed: boolean;
  trip: AssessTrip;
  decision: Decision;
}

export interface ApiErrorBody {
  field?: string;
  code: string;
  message: string;
}
