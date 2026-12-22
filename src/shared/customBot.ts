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
  PieceColor,
  SquareCoord,
  StandardPieceType,
} from './types';

const BASE_VALUE: Record<StandardPieceType, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

const CENTER_BONUS = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 5, 10, 10, 10, 10, 5, 0],
  [0, 10, 20, 25, 25, 20, 10, 0],
  [0, 10, 25, 40, 40, 25, 10, 0],
  [0, 10, 25, 40, 40, 25, 10, 0],
  [0, 10, 20, 25, 25, 20, 10, 0],
  [0, 5, 10, 10, 10, 10, 5, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

function pieceValue(piece: BoardPiece, state: GameState): number {
  if (piece.customId && state.customPieces[piece.customId]) {
    const def = state.customPieces[piece.customId];
    return Math.min(8000, Math.max(200, def.materialValue * 100));
  }
  return BASE_VALUE[piece.type];
}

export function evaluatePosition(state: GameState, perspective: PieceColor): number {
  if (state.status !== 'active') {
    if (state.winner === 'draw') return 0;
    return state.winner === perspective ? 100000 : -100000;
  }

  let score = 0;
  const signOf = (c: PieceColor) => (c === perspective ? 1 : -1);

  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = state.board[r][f];
      if (!p) continue;
      let val = pieceValue(p, state);
      if (state.mode !== 'antichess') {
        val += CENTER_BONUS[r][f];
        if (p.type === 'p' && !p.customId) {
          const adv = p.color === 'w' ? r : 7 - r;
          val += adv * (state.mode === 'horde' ? 18 : 10);
        }
        if (p.shields > 0) val += p.shields * 150;
        if (p.frozenTurns > 0) val -= 80;
        if (p.immortal) val += 1200;
      } else {
        // Antichess wants LESS material
        val = -val;
      }
      score += signOf(p.color) * val;
    }
  }

  if (state.mode === 'koth') {
    const myK = findKing(state.board, perspective);
    const opK = findKing(state.board, perspective === 'w' ? 'b' : 'w');
    if (myK) {
      const dist = Math.abs(myK.rank - 3.5) + Math.abs(myK.file - 3.5);
      score += (6 - dist) * 140;
    }
    if (opK) {
      const dist = Math.abs(opK.rank - 3.5) + Math.abs(opK.file - 3.5);
      score -= (6 - dist) * 140;
    }
  }

  if (state.mode === 'racingKings') {
    const myK = findKing(state.board, perspective);
    const opK = findKing(state.board, perspective === 'w' ? 'b' : 'w');
    if (myK) score += myK.rank * 350;
    if (opK) score -= opK.rank * 350;
  }

  if (state.mode === 'threeCheck') {
    const opp = perspective === 'w' ? 'b' : 'w';
    score += state.checksDelivered[perspective] * 900;
    score -= state.checksDelivered[opp] * 900;
    if (isInCheck(state, opp)) score += 350;
    if (isInCheck(state, perspective)) score -= 350;
  }

  if (state.mode === 'crazyhouse') {
    const opp = perspective === 'w' ? 'b' : 'w';
    for (const pt of state.pocket[perspective]) score += BASE_VALUE[pt] * 0.85;
    for (const pt of state.pocket[opp]) score -= BASE_VALUE[pt] * 0.85;
  }

  if (state.tileEffects) {
    for (const tile of Object.values(state.tileEffects)) {
      if (!tile.sourceColor) continue;
      const bonus = tile.damageEnemies ? 65 : 20;
      score += tile.sourceColor === perspective ? bonus : -bonus;
    }
  }

  return score;
}

export type BotDecision =
  | { kind: 'move'; from: SquareCoord; to: SquareCoord; promotion?: StandardPieceType }
  | { kind: 'drop'; pieceType: StandardPieceType; to: SquareCoord }
  | { kind: 'ability'; req: ActiveAbilityRequest };

interface ScoredDecision {
  decision: BotDecision;
  score: number;
}

export function chooseBotDecision(state: GameState, skillLevel = 12): BotDecision | null {
  if (state.status !== 'active') return null;
  const color = state.turn;
  const candidates: ScoredDecision[] = [];

  // 1. Standard / custom moves
  const moves = getLegalMoves(state);
  for (const m of moves) {
    const res = applyMove(state, m.from, m.to, m.promotion);
    if (!res.ok) continue;
    const sc = evaluatePosition(res.state, color);
    candidates.push({
      decision: { kind: 'move', from: m.from, to: m.to, promotion: m.promotion },
      score: sc,
    });
  }

  // 2. Crazyhouse drops
  if (state.mode === 'crazyhouse') {
    const uniquePocket = Array.from(new Set(state.pocket[color]));
    for (const pt of uniquePocket) {
      const drops = getLegalDrops(state, pt).slice(0, 12);
      for (const to of drops) {
        const res = applyDrop(state, pt, to);
        if (!res.ok) continue;
        candidates.push({
          decision: { kind: 'drop', pieceType: pt, to },
          score: evaluatePosition(res.state, color),
        });
      }
    }
  }

  // 3. Custom activated abilities (evaluate a smart subset so bot stays instant!)
  if (state.mode === 'custom') {
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = state.board[r][f];
        if (!p || p.color !== color || !p.customId) continue;
        const def = state.customPieces[p.customId];
        if (!def) continue;
        for (const ab of def.abilities) {
          if (ab.trigger !== 'activated' || !canUseAbility(p, ab)) continue;
          const targets = previewAbilityTargets(state, { rank: r, file: f }, ab);
          if (targets.length === 0) continue;
          // Sample top targets (prefer enemy-occupied or center for blasts)
          const prioritized = targets
            .slice()
            .sort((a, b) => {
              const ea = state.board[a.rank][a.file]?.color && state.board[a.rank][a.file]?.color !== color ? 10 : 0;
              const eb = state.board[b.rank][b.file]?.color && state.board[b.rank][b.file]?.color !== color ? 10 : 0;
              return eb - ea;
            })
            .slice(0, 6);
          for (const target of prioritized) {
            const req: ActiveAbilityRequest = { piecePos: { rank: r, file: f }, abilityId: ab.id, target };
            const res = applyAbility(state, req);
            if (!res.ok) continue;
            // Don't let the bot suicide-nuke its own king unnecessarily unless winning
            const score = evaluatePosition(res.state, color);
            candidates.push({ decision: { kind: 'ability', req }, score });
          }
        }
      }
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => b.score - a.score);

  // Instant winning move always taken at mid+ skill
  if (candidates[0].score >= 90000 && skillLevel >= 4) {
    return candidates[0].decision;
  }

  // Add shallow 2-ply lookahead on top candidates when skill is higher
  const topWidth = skillLevel >= 14 ? 8 : skillLevel >= 8 ? 5 : 3;
  const refined: ScoredDecision[] = [];

  for (const cand of candidates.slice(0, topWidth)) {
    let nextState: GameState | null = null;
    if (cand.decision.kind === 'move') {
      const r = applyMove(state, cand.decision.from, cand.decision.to, cand.decision.promotion);
      if (r.ok) nextState = r.state;
    } else if (cand.decision.kind === 'drop') {
      const r = applyDrop(state, cand.decision.pieceType, cand.decision.to);
      if (r.ok) nextState = r.state;
    } else {
      const r = applyAbility(state, cand.decision.req);
      if (r.ok) nextState = r.state;
    }
    if (!nextState) continue;

    if (nextState.status !== 'active' || nextState.turn === color) {
      refined.push({ decision: cand.decision, score: evaluatePosition(nextState, color) });
      continue;
    }

    // Opponent best reply (1-ply)
    const oppMoves = getLegalMoves(nextState).slice(0, 20);
    let worstForMe = evaluatePosition(nextState, color);
    if (oppMoves.length > 0 && skillLevel >= 6) {
      worstForMe = Infinity;
      for (const om of oppMoves) {
        const rr = applyMove(nextState, om.from, om.to, om.promotion);
        if (!rr.ok) continue;
        const val = evaluatePosition(rr.state, color);
        if (val < worstForMe) worstForMe = val;
      }
      if (worstForMe === Infinity) worstForMe = evaluatePosition(nextState, color);
    }
    refined.push({ decision: cand.decision, score: worstForMe });
  }

  refined.sort((a, b) => b.score - a.score);

  // Inject controlled randomness based on skill level (1 = casual, 20 = ruthless)
  const noisePool = skillLevel >= 17 ? 1 : skillLevel >= 12 ? 2 : skillLevel >= 7 ? 3 : 5;
  const pickIdx = Math.floor(Math.random() * Math.min(noisePool, refined.length));
  return refined[pickIdx]?.decision ?? candidates[0].decision;
}
