import {
  applyAbility,
  applyDrop,
  applyMove,
  canUseAbility,
  findKing,
  getLegalDrops,
  getLegalMoves,
  isInCheck,
  previewAbilityTargets,
} from './chessEngine';
import type {
  ActiveAbilityRequest,
  BoardPiece,
  GameState,
  LegalAction,
  PieceColor,
  SquareCoord,
  StandardPieceType,
} from './types';

const BASE_VALUE: Record<StandardPieceType, number> = {
  p: 100,
  n: 325,
  b: 340,
  r: 500,
  q: 920,
  k: 20000,
};

// Piece-square tables from White's perspective (rank 0 = White back rank, rank 7 = Black back rank).
const PAWN_PST = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [5, 10, 10, -18, -18, 10, 10, 5],
  [6, -2, -6, 4, 4, -6, -2, 6],
  [2, 4, 10, 26, 26, 10, 4, 2],
  [8, 10, 16, 30, 30, 16, 10, 8],
  [18, 22, 26, 34, 34, 26, 22, 18],
  [48, 52, 52, 56, 56, 52, 52, 48],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

const KNIGHT_PST = [
  [-45, -35, -28, -28, -28, -28, -35, -45],
  [-32, -16, 0, 4, 4, 0, -16, -32],
  [-24, 6, 16, 20, 20, 16, 6, -24],
  [-24, 8, 20, 28, 28, 20, 8, -24],
  [-24, 6, 20, 28, 28, 20, 6, -24],
  [-24, 8, 18, 22, 22, 18, 8, -24],
  [-32, -16, 2, 6, 6, 2, -16, -32],
  [-45, -35, -28, -28, -28, -28, -35, -45],
];

const BISHOP_PST = [
  [-20, -10, -10, -10, -10, -10, -10, -20],
  [-10, 6, 0, 0, 0, 0, 6, -10],
  [-10, 8, 10, 14, 14, 10, 8, -10],
  [-10, 2, 14, 18, 18, 14, 2, -10],
  [-10, 6, 10, 18, 18, 10, 6, -10],
  [-10, 10, 12, 14, 14, 12, 10, -10],
  [-10, 4, 0, 0, 0, 0, 4, -10],
  [-20, -10, -10, -10, -10, -10, -10, -20],
];

const ROOK_PST = [
  [0, 0, 4, 8, 8, 4, 0, 0],
  [-4, 0, 0, 0, 0, 0, 0, -4],
  [-4, 0, 0, 0, 0, 0, 0, -4],
  [-4, 0, 0, 0, 0, 0, 0, -4],
  [-4, 0, 0, 0, 0, 0, 0, -4],
  [-4, 0, 0, 0, 0, 0, 0, -4],
  [8, 14, 14, 14, 14, 14, 14, 8],
  [0, 0, 2, 6, 6, 2, 0, 0],
];

const QUEEN_PST = [
  [-18, -10, -10, -4, -4, -10, -10, -18],
  [-10, 0, 0, 0, 0, 0, 0, -10],
  [-10, 0, 6, 6, 6, 6, 0, -10],
  [-4, 0, 6, 8, 8, 6, 0, -4],
  [-4, 0, 6, 8, 8, 6, 0, -4],
  [-10, 0, 6, 6, 6, 6, 0, -10],
  [-10, 0, 2, 0, 0, 2, 0, -10],
  [-18, -10, -10, -4, -4, -10, -10, -18],
];

const KING_MID_PST = [
  [20, 30, 10, -6, -6, 10, 30, 20],
  [18, 18, -2, -12, -12, -2, 18, 18],
  [-10, -20, -24, -28, -28, -24, -20, -10],
  [-24, -32, -36, -44, -44, -36, -32, -24],
  [-30, -40, -42, -50, -50, -42, -40, -30],
  [-30, -40, -42, -50, -50, -42, -40, -30],
  [-30, -40, -42, -50, -50, -42, -40, -30],
  [-30, -40, -42, -50, -50, -42, -40, -30],
];

const KING_END_PST = [
  [-36, -24, -16, -12, -12, -16, -24, -36],
  [-24, -10, 0, 6, 6, 0, -10, -24],
  [-16, 0, 14, 22, 22, 14, 0, -16],
  [-12, 6, 22, 32, 32, 22, 6, -12],
  [-12, 6, 22, 32, 32, 22, 6, -12],
  [-16, 0, 14, 22, 22, 14, 0, -16],
  [-24, -10, 0, 6, 6, 0, -10, -24],
  [-36, -24, -16, -12, -12, -16, -24, -36],
];

const CENTER_BONUS = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 5, 10, 12, 12, 10, 5, 0],
  [0, 10, 22, 28, 28, 22, 10, 0],
  [0, 12, 28, 42, 42, 28, 12, 0],
  [0, 12, 28, 42, 42, 28, 12, 0],
  [0, 10, 22, 28, 28, 22, 10, 0],
  [0, 5, 10, 12, 12, 10, 5, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

const MATE_SCORE = 100000;

function enemyOf(color: PieceColor): PieceColor {
  return color === 'w' ? 'b' : 'w';
}

function isHiddenFrom(piece: BoardPiece | null | undefined, viewer: PieceColor): boolean {
  return Boolean(piece && piece.color !== viewer && piece.invisibleTurns && piece.invisibleTurns > 0);
}

function pieceValue(piece: BoardPiece, state: GameState): number {
  if (piece.customId && state.customPieces[piece.customId]) {
    const def = state.customPieces[piece.customId];
    return Math.min(8000, Math.max(220, def.materialValue * 100));
  }
  return BASE_VALUE[piece.type];
}

function pstBonus(
  piece: BoardPiece,
  r: number,
  f: number,
  isEndgame: boolean,
  ranks: number,
  files: number,
): number {
  const rrRaw = piece.color === 'w' ? r : ranks - 1 - r;
  const rr = Math.min(7, Math.max(0, Math.round((rrRaw / Math.max(1, ranks - 1)) * 7)));
  const ff = Math.min(7, Math.max(0, Math.round((f / Math.max(1, files - 1)) * 7)));
  if (piece.customId) {
    return CENTER_BONUS[rr][ff];
  }
  switch (piece.type) {
    case 'p':
      return PAWN_PST[rr][ff];
    case 'n':
      return KNIGHT_PST[rr][ff];
    case 'b':
      return BISHOP_PST[rr][ff];
    case 'r':
      return ROOK_PST[rr][ff];
    case 'q':
      return QUEEN_PST[rr][ff];
    case 'k':
      return isEndgame ? KING_END_PST[rr][ff] : KING_MID_PST[rr][ff];
  }
}

export function evaluatePosition(
  state: GameState,
  perspective: PieceColor,
  respectFogOfWar = false,
): number {
  if (state.status !== 'active') {
    if (state.winner === 'draw') return 0;
    return state.winner === perspective ? MATE_SCORE : -MATE_SCORE;
  }

  let score = 0;
  let totalNonKingMaterial = 0;
  let myBishops = 0;
  let oppBishops = 0;
  const opp = enemyOf(perspective);
  const ranks = state.board.length || 8;
  const files = state.board[0]?.length || 8;

  for (let r = 0; r < ranks; r++) {
    for (let f = 0; f < files; f++) {
      const p = state.board[r][f];
      if (!p || p.type === 'k') continue;
      if (respectFogOfWar && isHiddenFrom(p, perspective)) continue;
      totalNonKingMaterial += pieceValue(p, state);
    }
  }
  const isEndgame = totalNonKingMaterial <= 2600;

  const signOf = (c: PieceColor) => (c === perspective ? 1 : -1);

  for (let r = 0; r < ranks; r++) {
    for (let f = 0; f < files; f++) {
      const p = state.board[r][f];
      if (!p) continue;
      // In fog-of-war evaluation, the bot genuinely cannot see enemy invisible pieces.
      if (respectFogOfWar && isHiddenFrom(p, perspective)) continue;

      let val = pieceValue(p, state);
      if (state.mode !== 'antichess') {
        val += pstBonus(p, r, f, isEndgame, ranks, files);
        if (p.type === 'p' && !p.customId && state.mode === 'horde') {
          const adv = p.color === 'w' ? r : ranks - 1 - r;
          val += adv * 16;
        }
        if (p.type === 'b' && !p.customId) {
          if (p.color === perspective) myBishops++;
          else oppBishops++;
        }
        if (p.shields > 0) val += p.shields * 180;
        if (p.frozenTurns > 0) val -= 95 * Math.min(3, p.frozenTurns);
        if (p.immortal) val += 1400;
        if (p.auraBuffed) val += 85;
        if (p.invisibleTurns && p.invisibleTurns > 0 && p.color === perspective) {
          // Stealth gives real tactical safety & surprise advantage.
          val += 140 + Math.min(5, p.invisibleTurns) * 28;
        }
      } else {
        // Antichess wants LESS material
        val = -val;
      }
      score += signOf(p.color) * val;
    }
  }

  if (state.mode !== 'antichess') {
    if (myBishops >= 2) score += 32;
    if (oppBishops >= 2) score -= 32;
  }

  // Slight check awareness across standard/custom modes
  if (state.mode !== 'antichess' && state.mode !== 'racingKings') {
    if (isInCheck(state, opp)) score += 45;
    if (isInCheck(state, perspective)) score -= 55;
  }

  if (state.mode === 'koth') {
    const myK = findKing(state.board, perspective);
    const opK = findKing(state.board, opp);
    if (myK) {
      const dist = Math.abs(myK.rank - 3.5) + Math.abs(myK.file - 3.5);
      score += (6 - dist) * 160;
    }
    if (opK) {
      const dist = Math.abs(opK.rank - 3.5) + Math.abs(opK.file - 3.5);
      score -= (6 - dist) * 160;
    }
  }

  if (state.mode === 'racingKings') {
    const myK = findKing(state.board, perspective);
    const opK = findKing(state.board, opp);
    if (myK) score += myK.rank * 360;
    if (opK) score -= opK.rank * 360;
  }

  if (state.mode === 'threeCheck') {
    score += state.checksDelivered[perspective] * 950;
    score -= state.checksDelivered[opp] * 950;
    if (isInCheck(state, opp)) score += 360;
    if (isInCheck(state, perspective)) score -= 360;
  }

  if (state.mode === 'crazyhouse') {
    for (const pt of state.pocket[perspective]) score += BASE_VALUE[pt] * 0.88;
    for (const pt of state.pocket[opp]) score -= BASE_VALUE[pt] * 0.88;
  }

  if (state.tileEffects) {
    for (const [key, tile] of Object.entries(state.tileEffects)) {
      if (!tile.sourceColor) continue;
      const [rs, fs] = key.split(',');
      const r = Number(rs);
      const f = Number(fs);
      const centerWeight = 1 + (CENTER_BONUS[r]?.[f] ?? 0) / 80;
      const bonus = (tile.damageEnemies ? 75 : 22) * centerWeight;
      score += tile.sourceColor === perspective ? bonus : -bonus;
    }
  }

  return score;
}

function orderMoves(state: GameState, moves: LegalAction[], observer: PieceColor): LegalAction[] {
  return moves
    .slice()
    .sort((a, b) => scoreMoveOrder(state, b, observer) - scoreMoveOrder(state, a, observer));
}

function scoreMoveOrder(state: GameState, m: LegalAction, observer: PieceColor): number {
  let s = 0;
  const attacker = state.board[m.from.rank][m.from.file];
  const victim = state.board[m.to.rank][m.to.file];

  // MVV-LVA capture ordering (skip invisible enemy pieces in fog-of-war ordering)
  if (victim && !isHiddenFrom(victim, observer)) {
    const victimVal = pieceValue(victim, state);
    const attackerVal = attacker ? pieceValue(attacker, state) : 100;
    s += 10000 + victimVal * 10 - attackerVal;
  }
  if (m.promotion) {
    s += 9000 + BASE_VALUE[m.promotion];
  }
  if (m.isCastle) {
    s += 600;
  }
  if (m.isAbilityTeleport) {
    s += 300;
  }
  s += CENTER_BONUS[m.to.rank][m.to.file];
  return s;
}

export type BotDecision =
  | { kind: 'move'; from: SquareCoord; to: SquareCoord; promotion?: StandardPieceType }
  | { kind: 'drop'; pieceType: StandardPieceType; to: SquareCoord }
  | { kind: 'ability'; req: ActiveAbilityRequest };

interface ScoredDecision {
  decision: BotDecision;
  score: number;
  nextState: GameState;
}

function alphaBeta(
  state: GameState,
  depth: number,
  alpha: number,
  beta: number,
  rootColor: PieceColor,
  deadline: number,
  respectFogOfWar: boolean,
): number {
  if (state.status !== 'active') {
    const evalScore = evaluatePosition(state, state.turn, respectFogOfWar);
    // Prefer faster checkmates & slower losses
    return evalScore > 0 ? evalScore + depth * 50 : evalScore < 0 ? evalScore - depth * 50 : 0;
  }
  if (depth <= 0 || Date.now() >= deadline) {
    return evaluatePosition(state, state.turn, respectFogOfWar);
  }

  const moves = orderMoves(state, getLegalMoves(state), rootColor);
  const branchCap = depth >= 2 ? 14 : 18;
  const subset = moves.slice(0, branchCap);

  if (subset.length === 0) {
    return evaluatePosition(state, state.turn, respectFogOfWar);
  }

  let best = -Infinity;
  for (const m of subset) {
    if (Date.now() >= deadline) break;
    const res = applyMove(state, m.from, m.to, m.promotion);
    if (!res.ok) continue;

    let score: number;
    if (res.state.turn === state.turn) {
      // Extra turn keeps maximizing from same side
      score = alphaBeta(res.state, depth - 1, alpha, beta, rootColor, deadline, respectFogOfWar);
    } else {
      score = -alphaBeta(res.state, depth - 1, -beta, -alpha, rootColor, deadline, respectFogOfWar);
    }

    if (score > best) best = score;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }

  return best === -Infinity ? evaluatePosition(state, state.turn, respectFogOfWar) : best;
}

export function chooseBotDecision(state: GameState, skillLevel = 12): BotDecision | null {
  if (state.status !== 'active') return null;
  const color = state.turn;
  const respectFog = state.mode === 'custom';
  const startTime = Date.now();
  const timeBudgetMs = skillLevel >= 16 ? 140 : skillLevel >= 11 ? 95 : 55;
  const deadline = startTime + timeBudgetMs;

  const candidates: ScoredDecision[] = [];

  // 1. Standard / custom moves (ordered with MVV-LVA first!)
  const orderedMoves = orderMoves(state, getLegalMoves(state), color);
  for (const m of orderedMoves) {
    const res = applyMove(state, m.from, m.to, m.promotion);
    if (!res.ok) continue;
    const sc = evaluatePosition(res.state, color, respectFog);
    candidates.push({
      decision: { kind: 'move', from: m.from, to: m.to, promotion: m.promotion },
      score: sc,
      nextState: res.state,
    });
  }

  // 2. Crazyhouse drops
  if (state.mode === 'crazyhouse') {
    const uniquePocket = Array.from(new Set(state.pocket[color]));
    for (const pt of uniquePocket) {
      const drops = getLegalDrops(state, pt)
        .slice()
        .sort((a, b) => CENTER_BONUS[b.rank][b.file] - CENTER_BONUS[a.rank][a.file])
        .slice(0, 14);
      for (const to of drops) {
        const res = applyDrop(state, pt, to);
        if (!res.ok) continue;
        candidates.push({
          decision: { kind: 'drop', pieceType: pt, to },
          score: evaluatePosition(res.state, color, false),
          nextState: res.state,
        });
      }
    }
  }

  // 3. Custom activated abilities with smart fog-of-war target scoring
  if (state.mode === 'custom') {
    const opp = enemyOf(color);
    const bRanks = state.board.length || 8;
    const bFiles = state.board[0]?.length || 8;
    for (let r = 0; r < bRanks; r++) {
      for (let f = 0; f < bFiles; f++) {
        const p = state.board[r][f];
        if (!p || p.color !== color || !p.customId) continue;
        const def = state.customPieces[p.customId];
        if (!def) continue;
        for (const ab of def.abilities) {
          if (ab.trigger !== 'activated' || !canUseAbility(p, ab)) continue;
          const targets = previewAbilityTargets(state, { rank: r, file: f }, ab);
          if (targets.length === 0) continue;

          // Score targets while genuinely ignoring invisible enemy pieces!
          const prioritized = targets
            .slice()
            .sort((a, b) => {
              const scoreTarget = (sq: SquareCoord) => {
                const occ = state.board[sq.rank][sq.file];
                let ts = CENTER_BONUS[sq.rank][sq.file] * 0.2;
                if (occ && !isHiddenFrom(occ, color)) {
                  if (occ.color === opp) ts += pieceValue(occ, state) * 0.05;
                  else if (ab.type === 'area_blast' || ab.type === 'line_laser') ts -= 25;
                }
                if (ab.type === 'invisible') {
                  ts += p.invisibleTurns && p.invisibleTurns > 1 ? -500 : 80;
                }
                if (ab.type === 'shield' && p.shields > 2) ts -= 40;
                if (ab.type === 'immortal' && p.immortal) ts -= 500;
                return ts;
              };
              return scoreTarget(b) - scoreTarget(a);
            })
            .slice(0, 8);

          for (const target of prioritized) {
            const req: ActiveAbilityRequest = { piecePos: { rank: r, file: f }, abilityId: ab.id, target };
            const res = applyAbility(state, req);
            if (!res.ok) continue;
            // Respect fog-of-war when evaluating what the ability did!
            const sc = evaluatePosition(res.state, color, respectFog);
            // Don't waste invisible when already cloaked for >= 2 turns
            const stealthPenalty =
              ab.type === 'invisible' && p.invisibleTurns && p.invisibleTurns >= 2 ? -600 : 0;
            candidates.push({
              decision: { kind: 'ability', req },
              score: sc + stealthPenalty,
              nextState: res.state,
            });
          }
        }
      }
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => b.score - a.score);

  // Instant winning move always taken at mid+ skill
  if (candidates[0].score >= MATE_SCORE - 5000 && skillLevel >= 4) {
    return candidates[0].decision;
  }

  // Alpha-beta lookahead on top ordered candidates
  const topWidth = skillLevel >= 15 ? 14 : skillLevel >= 10 ? 10 : skillLevel >= 6 ? 7 : 4;
  const searchDepth = skillLevel >= 14 ? 2 : skillLevel >= 7 ? 1 : 0;
  const refined: ScoredDecision[] = [];

  for (const cand of candidates.slice(0, topWidth)) {
    if (Date.now() >= deadline && refined.length >= 2) {
      refined.push(cand);
      continue;
    }

    if (cand.nextState.status !== 'active') {
      refined.push({ ...cand, score: evaluatePosition(cand.nextState, color, respectFog) });
      continue;
    }

    let score = cand.score;
    if (searchDepth >= 1) {
      if (cand.nextState.turn === color) {
        score = alphaBeta(
          cand.nextState,
          searchDepth - 1,
          -MATE_SCORE * 2,
          MATE_SCORE * 2,
          color,
          deadline,
          respectFog,
        );
      } else {
        score = -alphaBeta(
          cand.nextState,
          searchDepth,
          -MATE_SCORE * 2,
          MATE_SCORE * 2,
          color,
          deadline,
          respectFog,
        );
      }
    }
    refined.push({ ...cand, score });
  }

  refined.sort((a, b) => b.score - a.score);

  // Inject calibrated human-like noise only at lower skill levels
  const noisePool = skillLevel >= 16 ? 1 : skillLevel >= 11 ? 2 : skillLevel >= 6 ? 3 : 5;
  const bestScore = refined[0].score;
  const closePool = refined
    .slice(0, noisePool)
    .filter((c, i) => i === 0 || bestScore - c.score <= (skillLevel >= 12 ? 90 : 280));
  const pickIdx = Math.floor(Math.random() * Math.max(1, closePool.length));
  return closePool[pickIdx]?.decision ?? candidates[0].decision;
}
