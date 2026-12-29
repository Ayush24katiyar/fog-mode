import type { RiskState } from "@/lib/types";

/**
 * Pure data model for the "Change Station" 3D diorama. No three.js import:
 * the scene reads these world-space targets and eases toward them.
 */
export interface StageInput {
  state: RiskState;
  loading: boolean;
  slackSec: number | null;
  sigmaSec: number | null;
  walkSec: number | null;
  fog: number | null;
  leg1TrainNo: string;
  leg2TrainNo: string;
  leg1Platform: string | null;
  changePlatform: string | null;
  changePlatformTentative: boolean;
  stationCode: string;
  /** Optional human-readable station name for diegetic station boards. */
  stationName?: string | null;
  slackText: string | null;
  walkText: string | null;
  platformChip: string | null;
  transitionKey: string;
}

/** World layout constants (units ~ metres, y up, x along the tracks). */
export const STAGE = {
  M: 0.6,
  aStop: -3.4,
  bStop: 3.8,
  trainLen: 12.7,
  bufferHalfMax: 3.45,
  approachScale: 0.4,
  missMin: 2.0,
  missMax: 12.0,
  slackRefSec: 900,
} as const;

export const STAGE_COLORS: Record<RiskState, string> = {
  SAFE: "#45e0a4",
  WATCH: "#ffc95c",
  AT_RISK: "#ff8a5c",
  MISSED: "#ff5a70",
  UNKNOWN: "#a3b5cc",
};

export const STAGE_BAR_PULSE = {
  SAFE: "steady",
  WATCH: "watch",
  AT_RISK: "alert",
  MISSED: "slow",
  UNKNOWN: "none",
} as const;

export const STAGE_BREATHE = {
  SAFE: "safe",
  WATCH: "watch",
  AT_RISK: "at-risk",
  MISSED: "missed",
  UNKNOWN: "none",
} as const;

export type StageWalkMode = "flat" | "arch";
export type StageBarPulse = (typeof STAGE_BAR_PULSE)[RiskState];
export type StageBreathe = (typeof STAGE_BREATHE)[RiskState];

export interface StageTargets {
  state: RiskState;
  color: string;
  /** Train A nose x (leg 1 arriving at the platform). */
  aNose: number;
  /** Train B nose x (leg 2 waiting / pulling away). */
  bNose: number;
  approach: number;
  offset: number;
  /** Slack bar: -1 surplus (left of M), +1 deficit (right of M). */
  slackDir: number;
  slackLen: number;
  slackVisible: boolean;
  slackColor: string;
  /** Normalised uncertainty derived from sigma (0..1). */
  fogUnc: number;
  fogOpacity: number;
  mistOpacity: number;
  walkPeriod: number;
  walkVisible: boolean;
  walkMode: StageWalkMode;
  walkOpacity: number;
  /** 0 = top lens, 1 = middle, 2 = bottom, -1 = none lit. */
  litLamp: number;
  unknownBlink: boolean;
  beacon: boolean;
  tailLights: boolean;
  barPulse: StageBarPulse;
  breathe: StageBreathe;
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function deriveStageTargets(input: StageInput): StageTargets {
  const { state, loading } = input;
  const held = loading || state === "UNKNOWN";
  const slack = finiteOrNull(input.slackSec);
  const sigma = finiteOrNull(input.sigmaSec);
  const walkSec = finiteOrNull(input.walkSec);

  // How far short of the stop mark train A sits: more slack keeps it further
  // back (left, away from M); low or negative slack pulls it forward toward M.
  const approach = held || slack == null
    ? 0.3
    : STAGE.approachScale * clamp(1.2 - clamp(slack, -6000, 1200) / 600, 0, 10);

  // In MISSED the connecting train has already pulled away to the right.
  const offset =
    !loading && state === "MISSED"
      ? clamp(STAGE.missMin + Math.max(0, -(slack ?? 0)) / 180, STAGE.missMin, STAGE.missMax)
      : 0;

  const aNose = STAGE.aStop + approach;
  const bNose = STAGE.bStop + offset;

  const slackDir = (slack ?? 0) >= 0 ? -1 : 1;
  const slackVisible = !held && slack != null;
  const slackLen = !slackVisible
    ? 0
    : clamp(
        0.25 + (Math.min(Math.abs(slack as number), STAGE.slackRefSec) / STAGE.slackRefSec) * 3.2,
        0.25,
        STAGE.bufferHalfMax
      );

  const uncRaw = sigma == null ? 0.5 : clamp((sigma - 60) / 540, 0, 1);
  const fogUnc = held ? 0.8 : uncRaw;

  const samePlatform =
    input.leg1Platform != null && input.leg1Platform === input.changePlatform;
  const walkVisible = !loading && walkSec != null && walkSec >= 0;
  const walkPeriod = clamp(1.6 + (walkSec ?? 0) / 120, 2.4, 5.6);
  const walkOpacity = state === "MISSED" && !loading ? 0.35 : 1;

  const litLamp = loading || state === "UNKNOWN" ? -1 : state === "SAFE" ? 2 : state === "WATCH" ? 1 : 0;

  return {
    state,
    color: STAGE_COLORS[state],
    aNose,
    bNose,
    approach,
    offset,
    slackDir,
    slackLen,
    slackVisible,
    slackColor: STAGE_COLORS[state],
    fogUnc,
    fogOpacity: 0.26 + 0.22 * fogUnc,
    mistOpacity: 0.10 + 0.10 * fogUnc,
    walkPeriod,
    walkVisible,
    walkMode: samePlatform ? "flat" : "arch",
    walkOpacity,
    litLamp,
    unknownBlink: !loading && state === "UNKNOWN",
    beacon: !loading && state === "AT_RISK",
    tailLights: !loading && state === "MISSED",
    barPulse: STAGE_BAR_PULSE[state],
    breathe: STAGE_BREATHE[state],
  };
}
