import type {
  GameState,
  MoveJudgmentKind,
  MoveRecord,
  PieceColor,
  SquareCoord,
  StandardPieceType,
  StockfishEval,
} from './types';
import { getLegalMoves } from './chessEngine';
import { evaluatePosition } from './customBot';

export interface MoveJudgmentMeta {
  kind: MoveJudgmentKind;
  label: string;
  symbol: string;
  color: string;
  bg: string;
  description: string;
}

export const MOVE_JUDGMENT_META: Record<MoveJudgmentKind, MoveJudgmentMeta> = {
  brilliant: {
    kind: 'brilliant',
    label: 'Brilliant',
    symbol: '!!',
    color: '#1BADA6',
    bg: '#1BADA6',
    description: 'A daring material sacrifice that wins or cements a strong advantage.',
  },
  great: {
    kind: 'great',
    label: 'Great',
    symbol: '!',
    color: '#5C8BB0',
    bg: '#5C8BB0',
    description: 'A pivotal move that swung or rescued the position.',
  },
  best: {
    kind: 'best',
    label: 'Best',
    symbol: '★',
    color: '#81B64C',
    bg: '#81B64C',
    description: 'The strongest move in the position.',
  },
  excellent: {
    kind: 'excellent',
    label: 'Excellent',
    symbol: '✓',
    color: '#96BC4B',
    bg: '#96BC4B',
    description: 'Nearly as strong as the best move.',
  },
  good: {
    kind: 'good',
    label: 'Good',
    symbol: '○',
    color: '#96AF8B',
    bg: '#96AF8B',
    description: 'A solid, playable move.',
  },
  book: {
    kind: 'book',
    label: 'Book',
    symbol: 'B',
    color: '#D4A04B',
    bg: '#A87D36',
    description: 'Established opening theory.',
  },
  inaccuracy: {
    kind: 'inaccuracy',
    label: 'Inaccuracy',
    symbol: '?!',
    color: '#F7C631',
    bg: '#D4A519',
    description: 'A slightly weak move that gives away part of your edge.',
  },
  mistake: {
    kind: 'mistake',
    label: 'Mistake',
    symbol: '?',
    color: '#E6912C',
    bg: '#C8731B',
    description: 'A clear error that worsens your position.',
  },
  miss: {
    kind: 'miss',
    label: 'Miss',
    symbol: '×',
    color: '#E85A4F',
    bg: '#C9443B',
    description: 'Missed a big tactical chance or winning advantage.',
  },
  blunder: {
    kind: 'blunder',
    label: 'Blunder',
    symbol: '??',
    color: '#E04843',
    bg: '#BA2E2A',
    description: 'A serious mistake that drops decisive material or allows checkmate.',
  },
};

/**
 * Curated opening book lines (SAN prefix lists without +/-/# markers) for Standard chess.
 * Fast zero-latency O(N) lookup completely compatible with Vercel & offline play.
 */
const OPENING_BOOK_LINES: Array<{ name: string; moves: string[] }> = [
  // Open Games (1.e4 e5)
  { name: 'Italian Game', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'c3', 'Nf6', 'd3', 'd6'] },
  { name: 'Giuoco Piano', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3', 'Nf6', 'Nc3', 'd6'] },
  { name: 'Two Knights Defense', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5', 'exd5', 'Na5'] },
  { name: 'Fried Liver Setup', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'd3', 'Be7', 'O-O', 'O-O'] },
  { name: 'Ruy Lopez', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5', 'Bb3'] },
  { name: 'Ruy Lopez Berlin', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6', 'O-O', 'Nxe4', 'd4', 'Nd6'] },
  { name: 'Scotch Game', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Nxd4', 'Bc5', 'Be3', 'Qf6'] },
  { name: 'Petrov Defense', moves: ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'd6', 'Nf3', 'Nxe4', 'd4', 'd5'] },
  { name: 'King’s Gambit', moves: ['e4', 'e5', 'f4', 'exf4', 'Nf3', 'g5', 'Bc4'] },
  { name: 'Vienna Game', moves: ['e4', 'e5', 'Nc3', 'Nf6', 'Bc4', 'Nc6', 'd3'] },
  { name: 'Four Knights Game', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6', 'Bb5', 'Bb4', 'O-O', 'O-O'] },
  { name: 'Philidor Defense', moves: ['e4', 'e5', 'Nf3', 'd6', 'd4', 'exd4', 'Nxd4', 'Nf6'] },

  // Sicilian Defenses (1.e4 c5)
  { name: 'Sicilian Najdorf', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6'] },
  { name: 'Sicilian Dragon', moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'g6'] },
  { name: 'Sicilian Classical', moves: ['e4', 'c5', 'Nf3', 'Nc6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'd6'] },
  { name: 'Sicilian Alapin', moves: ['e4', 'c5', 'c3', 'd5', 'exd5', 'Qxd5', 'd4', 'Nf6'] },
  { name: 'Closed Sicilian', moves: ['e4', 'c5', 'Nc3', 'Nc6', 'g3', 'g6', 'Bg2', 'Bg7', 'd3', 'd6'] },

  // French, Caro-Kann, Scandinavian, Pirc
  { name: 'French Advance', moves: ['e4', 'e6', 'd4', 'd5', 'e5', 'c5', 'c3', 'Nc6', 'Nf3'] },
  { name: 'French Winawer', moves: ['e4', 'e6', 'd4', 'd5', 'Nc3', 'Bb4', 'e5', 'c5', 'a3', 'Bxc3', 'bxc3'] },
  { name: 'French Exchange', moves: ['e4', 'e6', 'd4', 'd5', 'exd5', 'exd5', 'Nf3', 'Nf6', 'Bd3'] },
  { name: 'Caro-Kann Classical', moves: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Bf5', 'Ng3', 'Bg6'] },
  { name: 'Caro-Kann Advance', moves: ['e4', 'c6', 'd4', 'd5', 'e5', 'Bf5', 'Nf3', 'e6', 'Be2'] },
  { name: 'Scandinavian Defense', moves: ['e4', 'd5', 'exd5', 'Qxd5', 'Nc3', 'Qa5', 'd4', 'Nf6', 'Nf3'] },
  { name: 'Pirc Defense', moves: ['e4', 'd6', 'd4', 'Nf6', 'Nc3', 'g6', 'Nf3', 'Bg7', 'Be2', 'O-O'] },
  { name: 'Alekhine Defense', moves: ['e4', 'Nf6', 'e5', 'Nd5', 'd4', 'd6', 'Nf3'] },

  // 1.d4 Openings
  { name: 'Queen’s Gambit Declined', moves: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Be7', 'e3', 'O-O'] },
  { name: 'Queen’s Gambit Accepted', moves: ['d4', 'd5', 'c4', 'dxc4', 'Nf3', 'Nf6', 'e3', 'e6', 'Bxc4'] },
  { name: 'Slav Defense', moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'dxc4', 'a4', 'Bf5'] },
  { name: 'Semi-Slav Defense', moves: ['d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'e6', 'e3', 'Nbd7'] },
  { name: 'London System', moves: ['d4', 'd5', 'Bf4', 'Nf6', 'e3', 'c5', 'c3', 'Nc6', 'Nd2'] },
  { name: 'London System', moves: ['d4', 'Nf6', 'Bf4', 'd5', 'e3', 'e6', 'Nf3', 'c5', 'c3'] },
  { name: 'King’s Indian Defense', moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'Bg7', 'e4', 'd6', 'Nf3', 'O-O'] },
  { name: 'Nimzo-Indian Defense', moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4', 'e3', 'O-O', 'Bd3', 'd5'] },
  { name: 'Grünfeld Defense', moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5', 'cxd5', 'Nxd5', 'e4', 'Nxc3', 'bxc3'] },
  { name: 'Queen’s Indian Defense', moves: ['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'b6', 'g3', 'Bb7', 'Bg2'] },
  { name: 'Catalan Opening', moves: ['d4', 'Nf6', 'c4', 'e6', 'g3', 'd5', 'Bg2', 'Be7', 'Nf3', 'O-O'] },
  { name: 'Dutch Defense', moves: ['d4', 'f5', 'g3', 'Nf6', 'Bg2', 'e6', 'Nf3'] },

  // Flank Openings
  { name: 'English Opening', moves: ['c4', 'e5', 'Nc3', 'Nf6', 'g3', 'd5', 'cxd5', 'Nxd5', 'Bg2'] },
  { name: 'English Symmetrical', moves: ['c4', 'c5', 'Nc3', 'Nc6', 'g3', 'g6', 'Bg2', 'Bg7'] },
  { name: 'Réti Opening', moves: ['Nf3', 'd5', 'c4', 'e6', 'g3', 'Nf6', 'Bg2'] },
  { name: 'Bird’s Opening', moves: ['f4', 'd5', 'Nf3', 'Nf6', 'e3'] },
];

function stripSan(notation: string): string {
  return notation.replace(/[+#!?]/g, '').trim();
}

/**
 * Returns the opening name if the current history matches an established book line.
 */
export function matchOpeningBook(history: MoveRecord[], mode: string): string | null {
  if (mode !== 'standard' || history.length === 0 || history.length > 14) return null;
  const clean = history.map((m) => stripSan(m.notation));
  for (const line of OPENING_BOOK_LINES) {
    if (clean.length > line.moves.length) continue;
    let match = true;
    for (let i = 0; i < clean.length; i++) {
      if (clean[i] !== line.moves[i]) {
        match = false;
        break;
      }
    }
    if (match) return line.name;
  }
  return null;
}

const PIECE_MAT: Record<StandardPieceType, number> = {
  p: 1,
  n: 3,
  b: 3.1,
  r: 5,
  q: 9,
  k: 0,
};

function materialBalance(state: GameState, perspective: PieceColor): number {
  let score = 0;
  for (let r = 0; r < state.board.length; r++) {
    const row = state.board[r];
    for (let f = 0; f < row.length; f++) {
      const p = row[f];
      if (!p) continue;
      const val = p.customId
        ? state.customPieces[p.customId]?.materialValue ?? 10
        : PIECE_MAT[p.type];
      score += p.color === perspective ? val : -val;
    }
  }
  return score;
}

/**
 * Normalizes a Stockfish eval (which might be relative to side-to-move) or white-relative eval
 * into centipawns from the given mover's perspective.
 */
export function toCentipawns(ev: StockfishEval | number, perspective: PieceColor): number {
  let whiteCp: number;
  if (typeof ev === 'number') {
    whiteCp = ev;
  } else if (ev.type === 'mate') {
    whiteCp = ev.value > 0 ? 10000 - Math.min(900, ev.value * 50) : -10000 + Math.min(900, Math.abs(ev.value) * 50);
  } else {
    whiteCp = ev.value;
  }
  return perspective === 'w' ? whiteCp : -whiteCp;
}

/**
 * Detects whether a move left the moved piece hanging (en prise) to an opponent capture,
 * which is the classic hallmark of a Brilliant (`!!`) sacrifice when evaluation stays high.
 */
function isSacrificeMove(afterState: GameState, mover: PieceColor, to: SquareCoord): boolean {
  const movedPiece = afterState.board[to.rank]?.[to.file];
  if (!movedPiece || movedPiece.color !== mover) return false;
  const movedVal = movedPiece.customId
    ? afterState.customPieces[movedPiece.customId]?.materialValue ?? 10
    : PIECE_MAT[movedPiece.type];
  if (movedVal < 3) return false; // ignore pawn gambits unless huge tactic

  const enemy = afterState.turn;
  if (enemy === mover) return false;
  for (let r = 0; r < afterState.board.length; r++) {
    const row = afterState.board[r];
    for (let f = 0; f < row.length; f++) {
      const att = row[f];
      if (!att || att.color !== enemy) continue;
      const legal = getLegalMoves(afterState, { rank: r, file: f });
      if (legal.some((m) => m.to.rank === to.rank && m.to.file === to.file)) {
        const attVal = att.customId
          ? afterState.customPieces[att.customId]?.materialValue ?? 10
          : PIECE_MAT[att.type];
        // Either attacker is worth less, or target square piece is unprotected high-value piece
        if (attVal <= movedVal) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Classifies a completed move with a Chess.com-style judgment label (`brilliant`, `great`,
 * `best`, `excellent`, `good`, `book`, `inaccuracy`, `mistake`, `miss`, `blunder`).
 */
export function judgeMove(params: {
  beforeState: GameState;
  afterState: GameState;
  mover: PieceColor;
  to?: SquareCoord;
  evalBeforeWhiteCp: number;
  evalAfterWhiteCp: number;
  isTopEngineMove?: boolean;
}): { judgment: MoveJudgmentKind; note: string; evalAfterCp: number } {
  const { beforeState, afterState, mover, to, evalBeforeWhiteCp, evalAfterWhiteCp, isTopEngineMove } = params;

  // 1. Opening Book check (only Standard chess)
  const bookName = matchOpeningBook(afterState.history, afterState.mode);
  if (bookName) {
    return {
      judgment: 'book',
      note: `Book move · ${bookName}`,
      evalAfterCp: Math.round(evalAfterWhiteCp),
    };
  }

  // 2. Immediate checkmate / victory always earns Great/Brilliant!
  if (afterState.status === 'checkmate' || afterState.status === 'victory') {
    if (afterState.winner === mover) {
      const sac = to ? isSacrificeMove(afterState, mover, to) : false;
      return {
        judgment: sac ? 'brilliant' : 'best',
        note: afterState.status === 'checkmate' ? 'Checkmate!' : 'Winning finish!',
        evalAfterCp: mover === 'w' ? 9999 : -9999,
      };
    }
  }

  const beforeCp = toCentipawns(evalBeforeWhiteCp, mover);
  const afterCp = toCentipawns(evalAfterWhiteCp, mover);
  const cpLoss = beforeCp - afterCp; // positive = mover got worse; negative = mover found something better

  // Antichess flips objective slightly, evaluatePosition already handles variants
  const matBefore = materialBalance(beforeState, mover);
  const matAfter = materialBalance(afterState, mover);
  const droppedMaterial = matBefore - matAfter >= 2;
  const sacrificed = to ? isSacrificeMove(afterState, mover, to) : false;

  // 3. Brilliant (!!): sacrifices/drops material while keeping strong position or winning!
  if (
    (sacrificed || droppedMaterial) &&
    cpLoss <= 45 &&
    afterCp >= 120 &&
    afterState.history.length >= 6
  ) {
    return {
      judgment: 'brilliant',
      note: 'Brilliant sacrifice!',
      evalAfterCp: Math.round(evalAfterWhiteCp),
    };
  }

  // 4. Great (!): turned a close/losing spot strongly winning, or delivered decisive tactic
  if (
    (beforeCp <= 120 && afterCp >= 280) ||
    (beforeCp <= -200 && afterCp >= 20) ||
    (cpLoss <= -180 && afterCp >= 80)
  ) {
    return {
      judgment: 'great',
      note: 'Great tactical find!',
      evalAfterCp: Math.round(evalAfterWhiteCp),
    };
  }

  // 5. Blunder (??)
  if (cpLoss >= 320 || (beforeCp > -400 && afterCp <= -800)) {
    return {
      judgment: 'blunder',
      note: `Blunder (${(cpLoss / 100).toFixed(1)} swing)`,
      evalAfterCp: Math.round(evalAfterWhiteCp),
    };
  }

  // 6. Miss (×): had a big winning advantage (+3.0 or more) and threw it back to equal/small
  if (beforeCp >= 300 && afterCp <= 110 && cpLoss >= 200) {
    return {
      judgment: 'miss',
      note: 'Missed a winning chance',
      evalAfterCp: Math.round(evalAfterWhiteCp),
    };
  }

  // 7. Mistake (?)
  if (cpLoss >= 180) {
    return {
      judgment: 'mistake',
      note: `Mistake (${(cpLoss / 100).toFixed(1)} loss)`,
      evalAfterCp: Math.round(evalAfterWhiteCp),
    };
  }

  // 8. Inaccuracy (?!)
  if (cpLoss >= 95) {
    return {
      judgment: 'inaccuracy',
      note: 'Slight inaccuracy',
      evalAfterCp: Math.round(evalAfterWhiteCp),
    };
  }

  // 9. Best / Excellent / Good
  if (isTopEngineMove || cpLoss <= 18) {
    return {
      judgment: 'best',
      note: 'Best move',
      evalAfterCp: Math.round(evalAfterWhiteCp),
    };
  }
  if (cpLoss <= 48) {
    return {
      judgment: 'excellent',
      note: 'Excellent move',
      evalAfterCp: Math.round(evalAfterWhiteCp),
    };
  }
  return {
    judgment: 'good',
    note: 'Solid move',
    evalAfterCp: Math.round(evalAfterWhiteCp),
  };
}

/**
 * Convenience helper to evaluate and attach judgment to the latest move on `afterState`.
 */
export function annotateLastMove(
  beforeState: GameState,
  afterState: GameState,
  mover: PieceColor,
  to?: SquareCoord,
  opts?: {
    evalBeforeWhiteCp?: number;
    evalAfterWhiteCp?: number;
    isTopEngineMove?: boolean;
  },
): GameState {
  if (afterState.history.length === 0) return afterState;
  const evalBefore = opts?.evalBeforeWhiteCp ?? evaluatePosition(beforeState, 'w');
  const evalAfter = opts?.evalAfterWhiteCp ?? evaluatePosition(afterState, 'w');
  const res = judgeMove({
    beforeState,
    afterState,
    mover,
    to,
    evalBeforeWhiteCp: evalBefore,
    evalAfterWhiteCp: evalAfter,
    isTopEngineMove: opts?.isTopEngineMove,
  });
  const history = [...afterState.history];
  const lastIdx = history.length - 1;
  history[lastIdx] = {
    ...history[lastIdx],
    judgment: res.judgment,
    judgmentNote: res.note,
    evalAfterCp: res.evalAfterCp,
  };
  return { ...afterState, history };
}

/**
 * Computes Chess.com-style approximate accuracy % and counts by judgment category for a side.
 */
export function summarizeJudgments(history: MoveRecord[], color: PieceColor): {
  counts: Record<MoveJudgmentKind, number>;
  accuracy: number;
  totalMoves: number;
} {
  const counts: Record<MoveJudgmentKind, number> = {
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
  };
  const weights: Record<MoveJudgmentKind, number> = {
    brilliant: 100,
    great: 99,
    best: 98,
    excellent: 92,
    good: 82,
    book: 100,
    inaccuracy: 62,
    mistake: 35,
    miss: 30,
    blunder: 10,
  };

  let sum = 0;
  let totalMoves = 0;
  for (const m of history) {
    if (m.color !== color || !m.judgment) continue;
    counts[m.judgment] += 1;
    sum += weights[m.judgment];
    totalMoves += 1;
  }
  const accuracy = totalMoves > 0 ? Math.round(sum / totalMoves) : 0;
  return { counts, accuracy, totalMoves };
}
