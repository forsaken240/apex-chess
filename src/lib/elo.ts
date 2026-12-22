import type { ChessMode, ModeEloMap } from '../shared/types';
import { CHESS_MODES } from '../shared/types';

export const DEFAULT_ELO = 1200;
export const MIN_ELO = 100;
export const MAX_ELO = 4000;
export const MAX_ELO_DELTA = 64;

export const ALL_CHESS_MODES: ChessMode[] = CHESS_MODES.map((m) => m.id);

export function createDefaultModeElos(base = DEFAULT_ELO): ModeEloMap {
  return {
    standard: base,
    chess960: base,
    koth: base,
    threeCheck: base,
    atomic: base,
    antichess: base,
    horde: base,
    crazyhouse: base,
    racingKings: base,
    custom: base,
  };
}

/**
 * Hydrates a complete 10-mode Elo map from a Firestore profile document,
 * seamlessly carrying over legacy `eloStandard` / `eloCustom` ratings.
 */
export function normalizeModeElos(
  raw: unknown,
  legacyStandard = DEFAULT_ELO,
  legacyCustom = DEFAULT_ELO,
): ModeEloMap {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
  const out = createDefaultModeElos(DEFAULT_ELO);
  for (const mode of ALL_CHESS_MODES) {
    const fallback = mode === 'custom' ? legacyCustom : legacyStandard;
    const val = obj[mode];
    out[mode] = typeof val === 'number' && Number.isFinite(val) ? clampElo(val) : clampElo(fallback);
  }
  return out;
}

export function getModeElo(
  profile: {
    elo?: number;
    eloStandard?: number;
    eloCustom?: number;
    modeElos?: Partial<Record<ChessMode, number>>;
  } | null | undefined,
  mode: ChessMode,
): number {
  if (!profile) return DEFAULT_ELO;
  const fromMap = profile.modeElos?.[mode];
  if (typeof fromMap === 'number' && Number.isFinite(fromMap)) return clampElo(fromMap);
  if (mode === 'custom') return clampElo(profile.eloCustom ?? profile.elo ?? DEFAULT_ELO);
  return clampElo(profile.eloStandard ?? profile.elo ?? DEFAULT_ELO);
}

export function approxStockfishElo(level: number): number {
  return Math.round(700 + Math.max(1, Math.min(20, level)) * 125);
}

/**
 * Computes standard Elo rating change clamped strictly to [-64, +64]
 * to match Firestore security rule anti-tamper invariants.
 */
export function calcEloDelta(
  playerElo: number,
  opponentElo: number,
  result: 'win' | 'loss' | 'draw',
  kFactor = 32,
): number {
  const score = result === 'win' ? 1 : result === 'draw' ? 0.5 : 0;
  const expected = 1 / (1 + Math.pow(10, (opponentElo - playerElo) / 400));
  const raw = Math.round(kFactor * (score - expected));
  let adjusted = raw;
  if (result === 'win' && adjusted < 1 && playerElo < MAX_ELO) adjusted = 1;
  if (result === 'loss' && adjusted > -1 && playerElo > MIN_ELO) adjusted = -1;
  return Math.max(-MAX_ELO_DELTA, Math.min(MAX_ELO_DELTA, adjusted));
}

export function clampElo(elo: number): number {
  return Math.max(MIN_ELO, Math.min(MAX_ELO, Math.round(elo)));
}

export interface MatchEloResult {
  /** Mode-specific rating change shown in match summary & match history */
  eloBefore: number;
  eloAfter: number;
  eloDelta: number;
  /** Overall aggregate rating */
  overallBefore: number;
  overallAfter: number;
  overallDelta: number;
  nextOverall: number;
  nextStandard: number;
  nextCustom: number;
  nextModeElos: ModeEloMap;
}

export function computeMatchEloUpdate(
  current: {
    elo: number;
    eloStandard: number;
    eloCustom: number;
    modeElos?: Partial<Record<ChessMode, number>>;
  },
  opponentElo: number,
  mode: ChessMode,
  result: 'win' | 'loss' | 'draw',
): MatchEloResult {
  const isCustom = mode === 'custom';
  const currentModeElos = normalizeModeElos(
    current.modeElos,
    current.eloStandard,
    current.eloCustom,
  );
  const modeBefore = currentModeElos[mode];
  const modeDelta = calcEloDelta(modeBefore, opponentElo, result, 32);
  const nextModeElo = clampElo(modeBefore + modeDelta);
  const actualModeDelta = nextModeElo - modeBefore;

  const nextModeElos: ModeEloMap = {
    ...currentModeElos,
    [mode]: nextModeElo,
  };

  // Update overall Elo independently so every mode contributes while remaining bounded to ±64
  const overallDelta = calcEloDelta(current.elo, opponentElo, result, 24);
  const nextOverall = clampElo(current.elo + overallDelta);
  const actualOverallDelta = nextOverall - current.elo;

  const bucketBefore = isCustom ? current.eloCustom : current.eloStandard;
  const bucketDelta = calcEloDelta(bucketBefore, opponentElo, result, 32);
  const nextStandard = isCustom
    ? current.eloStandard
    : clampElo(current.eloStandard + bucketDelta);
  const nextCustom = isCustom
    ? clampElo(current.eloCustom + bucketDelta)
    : current.eloCustom;

  return {
    eloBefore: modeBefore,
    eloAfter: nextModeElo,
    eloDelta: actualModeDelta,
    overallBefore: current.elo,
    overallAfter: nextOverall,
    overallDelta: actualOverallDelta,
    nextOverall,
    nextStandard,
    nextCustom,
    nextModeElos,
  };
}
