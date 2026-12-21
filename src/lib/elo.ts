import type { ChessMode } from '../shared/types';

export const DEFAULT_ELO = 1200;
export const MIN_ELO = 100;
export const MAX_ELO = 4000;
export const MAX_ELO_DELTA = 64;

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
  // Ensure wins against weaker opponents always feel rewarding (+1 min) and losses cost at least -1
  let adjusted = raw;
  if (result === 'win' && adjusted < 1 && playerElo < MAX_ELO) adjusted = 1;
  if (result === 'loss' && adjusted > -1 && playerElo > MIN_ELO) adjusted = -1;
  return Math.max(-MAX_ELO_DELTA, Math.min(MAX_ELO_DELTA, adjusted));
}

export function clampElo(elo: number): number {
  return Math.max(MIN_ELO, Math.min(MAX_ELO, Math.round(elo)));
}

export interface MatchEloResult {
  eloBefore: number;
  eloAfter: number;
  eloDelta: number;
  nextOverall: number;
  nextStandard: number;
  nextCustom: number;
}

export function computeMatchEloUpdate(
  current: { elo: number; eloStandard: number; eloCustom: number },
  opponentElo: number,
  mode: ChessMode,
  result: 'win' | 'loss' | 'draw',
): MatchEloResult {
  const isCustom = mode === 'custom';
  const bucketBefore = isCustom ? current.eloCustom : current.eloStandard;
  const overallDelta = calcEloDelta(current.elo, opponentElo, result, 32);
  const bucketDelta = calcEloDelta(bucketBefore, opponentElo, result, 32);

  const nextOverall = clampElo(current.elo + overallDelta);
  const actualOverallDelta = nextOverall - current.elo;

  const nextStandard = isCustom
    ? current.eloStandard
    : clampElo(current.eloStandard + bucketDelta);
  const nextCustom = isCustom
    ? clampElo(current.eloCustom + bucketDelta)
    : current.eloCustom;

  return {
    eloBefore: current.elo,
    eloAfter: nextOverall,
    eloDelta: actualOverallDelta,
    nextOverall,
    nextStandard,
    nextCustom,
  };
}
