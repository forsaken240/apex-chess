import type {
  ActiveAbilityRequest,
  BoardPiece,
  BoardTileEffect,
  CastlingRights,
  ChessMode,
  CustomAbility,
  CustomPieceDef,
  CustomSlotAssignment,
  LegalAction,
  GameState,
  PieceColor,
  SquareCoord,
  StandardPieceType,
  TilePattern,
  VisualEffect,
} from './types';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function normalizeHexColor(val: string | undefined, fallback = '#D4A04B'): string {
  if (!val || typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (HEX_COLOR_RE.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

let _uidCounter = 1;
export function nextId(prefix = 'p'): string {
  _uidCounter = (_uidCounter + 1) % 1_000_000;
  return `${prefix}-${Date.now().toString(36)}-${_uidCounter.toString(36)}`;
}

export const FILES = [
  'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h',
  'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p',
];

export const MIN_BOARD_SIZE = 4;
export const MAX_BOARD_SIZE = 12;

export function getBoardDims(state: { board: Array<Array<BoardPiece | null>> }): {
  ranks: number;
  files: number;
} {
  const ranks = state.board.length || 8;
  const files = state.board[0]?.length || 8;
  return { ranks, files };
}

export function isStandardBoardSize(state: { board: Array<Array<BoardPiece | null>> }): boolean {
  const { ranks, files } = getBoardDims(state);
  return ranks === 8 && files === 8;
}

export function toAlgebraic(pos: SquareCoord): string {
  return `${FILES[pos.file] ?? '?'}${pos.rank + 1}`;
}

export function fromAlgebraic(
  sq: string,
  board?: Array<Array<BoardPiece | null>>,
): SquareCoord | null {
  if (!sq) return null;
  const m = sq.trim().match(/^([a-z])(\d{1,2})$/i);
  if (!m) return null;
  const file = FILES.indexOf(m[1].toLowerCase());
  const rank = parseInt(m[2], 10) - 1;
  const maxRanks = board ? board.length : 8;
  const maxFiles = board && board[0] ? board[0].length : 8;
  if (file < 0 || file >= maxFiles || Number.isNaN(rank) || rank < 0 || rank >= maxRanks) {
    return null;
  }
  return { rank, file };
}

export function inBounds(
  rank: number,
  file: number,
  board?: Array<Array<BoardPiece | null>>,
): boolean {
  const maxRanks = board ? board.length : 8;
  const maxFiles = board && board[0] ? board[0].length : 8;
  return rank >= 0 && rank < maxRanks && file >= 0 && file < maxFiles;
}

export function enemyOf(color: PieceColor): PieceColor {
  return color === 'w' ? 'b' : 'w';
}

export function cloneState(state: GameState): GameState {
  return {
    ...state,
    board: state.board.map((row) =>
      row.map((cell) =>
        cell
          ? {
              ...cell,
              abilityCooldowns: cell.abilityCooldowns ? { ...cell.abilityCooldowns } : undefined,
              abilityUses: cell.abilityUses ? { ...cell.abilityUses } : undefined,
            }
          : null,
      ),
    ),
    castling: { ...state.castling },
    enPassant: state.enPassant ? { ...state.enPassant } : null,
    checksDelivered: { ...state.checksDelivered },
    pocket: { w: [...state.pocket.w], b: [...state.pocket.b] },
    capturedHistory: {
      w: state.capturedHistory.w.map((c) => ({ ...c })),
      b: state.capturedHistory.b.map((c) => ({ ...c })),
    },
    history: state.history.map((h) => ({ ...h })),
    effects: [],
    tileEffects: state.tileEffects
      ? Object.fromEntries(Object.entries(state.tileEffects).map(([k, v]) => [k, { ...v }]))
      : undefined,
    lastMove: state.lastMove ? { from: { ...state.lastMove.from }, to: { ...state.lastMove.to } } : null,
    positionCounts: state.positionCounts ? { ...state.positionCounts } : undefined,
  };
}

function makeEmptyBoard(ranks = 8, files = 8): Array<Array<BoardPiece | null>> {
  return Array.from({ length: ranks }, () => Array.from({ length: files }, () => null));
}

function createStandardPiece(type: StandardPieceType, color: PieceColor): BoardPiece {
  return {
    id: nextId(color + type),
    type,
    color,
    hasMoved: false,
    shields: 0,
    frozenTurns: 0,
  };
}

export function createCustomBoardPiece(def: CustomPieceDef, color: PieceColor): BoardPiece {
  let shields = 0;
  let immortal = false;
  let invisibleTurns = 0;
  for (const ab of def.abilities) {
    if (ab.type === 'shield' && ab.trigger === 'passive') {
      shields += ab.power ?? 1;
    }
    if (ab.type === 'immortal' && ab.trigger === 'passive') {
      immortal = true;
    }
    if (ab.type === 'invisible' && ab.trigger === 'passive') {
      const dur = ab.power && ab.power > 0 ? Math.min(40, Math.round(ab.power)) : 5;
      invisibleTurns = Math.max(invisibleTurns, dur);
    }
  }
  return {
    id: nextId(`${color}c`),
    type: 'q', // logical fallback type for notation/FEN
    color,
    customId: def.id,
    hasMoved: false,
    shields,
    frozenTurns: 0,
    immortal,
    ...(invisibleTurns > 0 ? { invisibleTurns } : {}),
    abilityCooldowns: {},
    abilityUses: {},
  };
}

/** Generate valid Chess960 (Fischer Random) back rank from index 0..959 */
export function generateChess960BackRank(index?: number): { rank: StandardPieceType[]; index: number } {
  const n = index !== undefined ? ((index % 960) + 960) % 960 : Math.floor(Math.random() * 960);
  const rank: Array<StandardPieceType | null> = Array(8).fill(null);

  const b1 = n % 4;
  rank[b1 * 2 + 1] = 'b';
  const n2 = Math.floor(n / 4);
  const b2 = n2 % 4;
  rank[b2 * 2] = 'b';
  const n3 = Math.floor(n2 / 4);
  const q = n3 % 6;
  const n4 = Math.floor(n3 / 6);

  let emptyIndices: number[] = [];
  for (let i = 0; i < 8; i++) if (!rank[i]) emptyIndices.push(i);
  rank[emptyIndices[q]] = 'q';

  // Knight table for 10 combinations
  const knightPairs: Array<[number, number]> = [
    [0, 1], [0, 2], [0, 3], [0, 4],
    [1, 2], [1, 3], [1, 4],
    [2, 3], [2, 4],
    [3, 4],
  ];
  emptyIndices = [];
  for (let i = 0; i < 8; i++) if (!rank[i]) emptyIndices.push(i);
  const [kn1, kn2] = knightPairs[n4];
  rank[emptyIndices[kn1]] = 'n';
  rank[emptyIndices[kn2]] = 'n';

  // Remaining 3 empty squares: Rook, King, Rook
  emptyIndices = [];
  for (let i = 0; i < 8; i++) if (!rank[i]) emptyIndices.push(i);
  rank[emptyIndices[0]] = 'r';
  rank[emptyIndices[1]] = 'k';
  rank[emptyIndices[2]] = 'r';

  return { rank: rank as StandardPieceType[], index: n };
}

export function createInitialGameState(
  mode: ChessMode,
  options?: {
    customPieces?: Record<string, CustomPieceDef>;
    whiteLoadout?: CustomSlotAssignment[];
    blackLoadout?: CustomSlotAssignment[];
    chess960Index?: number;
  },
): GameState {
  const board = makeEmptyBoard();
  const castling: CastlingRights = {
    wK: true,
    wQ: true,
    bK: true,
    bQ: true,
    wKRookFile: 7,
    wQRookFile: 0,
    bKRookFile: 7,
    bQRookFile: 0,
  };
  let chess960Index: number | undefined;
  const customPieces: Record<string, CustomPieceDef> = options?.customPieces ? { ...options.customPieces } : {};

  const standardBack: StandardPieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];

  if (mode === 'chess960') {
    const gen = generateChess960BackRank(options?.chess960Index);
    chess960Index = gen.index;
    const rooks = gen.rank.map((p, i) => (p === 'r' ? i : -1)).filter((i) => i >= 0);
    castling.wQRookFile = rooks[0];
    castling.wKRookFile = rooks[1];
    castling.bQRookFile = rooks[0];
    castling.bKRookFile = rooks[1];
    for (let f = 0; f < 8; f++) {
      board[0][f] = createStandardPiece(gen.rank[f], 'w');
      board[1][f] = createStandardPiece('p', 'w');
      board[6][f] = createStandardPiece('p', 'b');
      board[7][f] = createStandardPiece(gen.rank[f], 'b');
    }
  } else if (mode === 'horde') {
    // Black gets standard army
    for (let f = 0; f < 8; f++) {
      board[7][f] = createStandardPiece(standardBack[f], 'b');
      board[6][f] = createStandardPiece('p', 'b');
    }
    // White gets 36 pawns
    for (let r = 0; r < 4; r++) {
      for (let f = 0; f < 8; f++) {
        board[r][f] = createStandardPiece('p', 'w');
      }
    }
    // Extra 4 pawns on rank 5: b5, c5, f5, g5
    for (const f of [1, 2, 5, 6]) {
      board[4][f] = createStandardPiece('p', 'w');
    }
    castling.wK = false;
    castling.wQ = false;
  } else if (mode === 'racingKings') {
    // Official Racing Kings starting position on ranks 1 and 2
    const whiteR2: StandardPieceType[] = ['k', 'r', 'b', 'n'];
    const whiteR1: StandardPieceType[] = ['q', 'r', 'b', 'n'];
    const blackR2: StandardPieceType[] = ['n', 'b', 'r', 'k'];
    const blackR1: StandardPieceType[] = ['n', 'b', 'r', 'q'];
    for (let i = 0; i < 4; i++) {
      board[1][i] = createStandardPiece(whiteR2[i], 'w');
      board[0][i] = createStandardPiece(whiteR1[i], 'w');
      board[1][i + 4] = createStandardPiece(blackR2[i], 'b');
      board[0][i + 4] = createStandardPiece(blackR1[i], 'b');
    }
    castling.wK = castling.wQ = castling.bK = castling.bQ = false;
  } else {
    // Standard, KOTH, Three-Check, Atomic, Antichess, Crazyhouse, Custom
    for (let f = 0; f < 8; f++) {
      board[0][f] = createStandardPiece(standardBack[f], 'w');
      board[1][f] = createStandardPiece('p', 'w');
      board[6][f] = createStandardPiece('p', 'b');
      board[7][f] = createStandardPiece(standardBack[f], 'b');
    }
    if (mode === 'antichess') {
      castling.wK = castling.wQ = castling.bK = castling.bQ = false;
    }
  }

  // Apply custom loadouts in Custom Mode
  if (mode === 'custom') {
    const applyLoadout = (slots: CustomSlotAssignment[] | undefined, color: PieceColor) => {
      if (!slots) return;
      for (const slot of slots) {
        const def = customPieces[slot.customId];
        const coord = fromAlgebraic(slot.square);
        if (!def || !coord) continue;
        // Preserve king if player accidentally picked e1/e8 unless there's another king? Let them override pawns/pieces,
        // and only warn/allow overriding non-king slots or if king exists elsewhere. Actually allow replacing any non-king,
        // or if overriding king, skip only if it leaves 0 kings.
        const existing = board[coord.rank][coord.file];
        if (existing?.type === 'k' && !existing.customId) {
          continue;
        }
        board[coord.rank][coord.file] = createCustomBoardPiece(def, color);
      }
    };
    applyLoadout(options?.whiteLoadout, 'w');
    applyLoadout(options?.blackLoadout, 'b');
  }

  const state: GameState = {
    mode,
    board,
    turn: 'w',
    castling,
    enPassant: null,
    halfMoveClock: 0,
    fullMoveNumber: 1,
    checksDelivered: { w: 0, b: 0 },
    pocket: { w: [], b: [] },
    capturedHistory: { w: [], b: [] },
    status: 'active',
    winner: null,
    extraTurns: 0,
    customPieces,
    history: [],
    lastMove: null,
    effects: [],
    chess960Index,
    positionCounts: {},
  };

  const key = getPositionKey(state);
  state.positionCounts = { [key]: 1 };
  return state;
}

export function getPieceDisplayName(piece: BoardPiece, customPieces: Record<string, CustomPieceDef>): string {
  if (piece.customId && customPieces[piece.customId]) {
    return customPieces[piece.customId].name;
  }
  const names: Record<StandardPieceType, string> = {
    p: 'Pawn',
    n: 'Knight',
    b: 'Bishop',
    r: 'Rook',
    q: 'Queen',
    k: 'King',
  };
  return names[piece.type];
}

export function getPieceSymbol(piece: BoardPiece, customPieces: Record<string, CustomPieceDef>): string {
  if (piece.customId && customPieces[piece.customId]) {
    return customPieces[piece.customId].symbol.toUpperCase().slice(0, 2);
  }
  return piece.type === 'p' ? '' : piece.type.toUpperCase();
}

export function getPositionKey(state: GameState): string {
  const { ranks, files } = getBoardDims(state);
  let s = '';
  for (let r = ranks - 1; r >= 0; r--) {
    let empty = 0;
    for (let f = 0; f < files; f++) {
      const p = state.board[r][f];
      if (!p) {
        empty++;
      } else {
        if (empty > 0) {
          s += empty;
          empty = 0;
        }
        const ch = p.customId ? `(${p.customId})` : p.type;
        s += p.color === 'w' ? ch.toUpperCase() : ch;
      }
    }
    if (empty > 0) s += empty;
    if (r > 0) s += '/';
  }
  const c =
    (state.castling.wK ? 'K' : '') +
    (state.castling.wQ ? 'Q' : '') +
    (state.castling.bK ? 'k' : '') +
    (state.castling.bQ ? 'q' : '');
  const ep = state.enPassant ? toAlgebraic(state.enPassant) : '-';
  return `${s} ${state.turn} ${c || '-'} ${ep}`;
}

/** Generate standard FEN string for Stockfish UCI (for standard & chess960 positions) */
export function toFEN(state: GameState): string {
  const { ranks, files } = getBoardDims(state);
  let placement = '';
  for (let r = ranks - 1; r >= 0; r--) {
    let empty = 0;
    for (let f = 0; f < files; f++) {
      const p = state.board[r][f];
      if (!p) {
        empty++;
      } else {
        if (empty > 0) {
          placement += empty;
          empty = 0;
        }
        const ch = p.customId ? 'q' : p.type;
        placement += p.color === 'w' ? ch.toUpperCase() : ch;
      }
    }
    if (empty > 0) placement += empty;
    if (r > 0) placement += '/';
  }

  let castlingStr = '';
  if (ranks === 8 && files === 8) {
    if (state.mode === 'chess960') {
      if (state.castling.wK) castlingStr += FILES[state.castling.wKRookFile].toUpperCase();
      if (state.castling.wQ) castlingStr += FILES[state.castling.wQRookFile].toUpperCase();
      if (state.castling.bK) castlingStr += FILES[state.castling.bKRookFile];
      if (state.castling.bQ) castlingStr += FILES[state.castling.bQRookFile];
    } else {
      if (state.castling.wK) castlingStr += 'K';
      if (state.castling.wQ) castlingStr += 'Q';
      if (state.castling.bK) castlingStr += 'k';
      if (state.castling.bQ) castlingStr += 'q';
    }
  }

  const ep = state.enPassant ? toAlgebraic(state.enPassant) : '-';
  return `${placement} ${state.turn} ${castlingStr || '-'} ${ep} ${state.halfMoveClock} ${state.fullMoveNumber}`;
}

export function findKing(board: Array<Array<BoardPiece | null>>, color: PieceColor): SquareCoord | null {
  const ranks = board.length;
  const files = board[0]?.length ?? 0;
  for (let r = 0; r < ranks; r++) {
    for (let f = 0; f < files; f++) {
      const p = board[r][f];
      if (p && p.color === color && p.type === 'k' && !p.customId) {
        return { rank: r, file: f };
      }
    }
  }
  return null;
}

const ORTHO_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const DIAG_DIRS = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const ALL_DIRS = [...ORTHO_DIRS, ...DIAG_DIRS];
const KNIGHT_JUMPS = [
  [2, 1],
  [2, -1],
  [-2, 1],
  [-2, -1],
  [1, 2],
  [1, -2],
  [-1, 2],
  [-1, -2],
];

function getPseudoMovesForPiece(
  state: GameState,
  from: SquareCoord,
  attackOnly = false,
): LegalAction[] {
  const piece = state.board[from.rank][from.file];
  if (!piece) return [];
  if (!attackOnly && piece.frozenTurns > 0) return [];

  const actions: LegalAction[] = [];
  const enemy = enemyOf(piece.color);
  const { ranks, files } = getBoardDims(state);
  const maxSpan = Math.max(ranks, files);

  const pushIfValid = (toR: number, toF: number, opts?: Partial<LegalAction>) => {
    if (!inBounds(toR, toF, state.board)) return;
    const target = state.board[toR][toF];
    if (target && target.color === piece.color) return;
    if (target && target.immortal && !attackOnly) return;
    actions.push({
      from,
      to: { rank: toR, file: toF },
      isCapture: Boolean(target) || Boolean(opts?.isEnPassant),
      ...opts,
    });
  };

  // CUSTOM PIECE MOVEMENT
  if (piece.customId) {
    const def = state.customPieces[piece.customId];
    if (!def) return actions;
    const mv = def.movement;
    const maxR = !mv.maxRange || mv.maxRange >= 8 ? maxSpan : Math.max(1, mv.maxRange);
    const seen = new Set<string>();
    const addUnique = (toR: number, toF: number, opts?: Partial<LegalAction>) => {
      if (!inBounds(toR, toF, state.board)) return;
      const key = `${toR},${toF}`;
      if (seen.has(key)) return;
      const target = state.board[toR][toF];
      if (target && target.color === piece.color) return;
      if (target && target.immortal && !attackOnly) return;
      seen.add(key);
      actions.push({
        from,
        to: { rank: toR, file: toF },
        isCapture: Boolean(target),
        ...opts,
      });
    };

    const slide = (dirs: number[][], limit: number) => {
      for (const [dr, df] of dirs) {
        for (let step = 1; step <= limit; step++) {
          const r = from.rank + dr * step;
          const f = from.file + df * step;
          if (!inBounds(r, f, state.board)) break;
          const target = state.board[r][f];
          if (!target) {
            addUnique(r, f);
          } else {
            if (target.color === enemy) {
              addUnique(r, f);
            }
            if (!mv.canJump) break;
          }
        }
      }
    };

    const archs = new Set(mv.archetypes);
    if (archs.has('queen')) slide(ALL_DIRS, maxR);
    else {
      if (archs.has('rook')) slide(ORTHO_DIRS, maxR);
      if (archs.has('bishop')) slide(DIAG_DIRS, maxR);
    }
    if (archs.has('king')) {
      for (const [dr, df] of ALL_DIRS) addUnique(from.rank + dr, from.file + df);
    }
    if (archs.has('knight')) {
      for (const [dr, df] of KNIGHT_JUMPS) addUnique(from.rank + dr, from.file + df);
    }
    if (archs.has('pawn')) {
      const dir = piece.color === 'w' ? 1 : -1;
      if (!attackOnly && inBounds(from.rank + dir, from.file, state.board) && !state.board[from.rank + dir][from.file]) {
        addUnique(from.rank + dir, from.file);
      }
      for (const df of [-1, 1]) {
        const r = from.rank + dir;
        const f = from.file + df;
        if (inBounds(r, f, state.board) && (attackOnly || state.board[r][f]?.color === enemy)) {
          addUnique(r, f);
        }
      }
    }
    if (mv.customLeaps) {
      for (const leap of mv.customLeaps) {
        const dy = piece.color === 'w' ? leap.dy : -leap.dy;
        addUnique(from.rank + dy, from.file + leap.dx);
      }
    }
    if (!attackOnly && (mv.canTeleportEmpty || mv.canTeleportCapture)) {
      for (let r = 0; r < ranks; r++) {
        for (let f = 0; f < files; f++) {
          if (r === from.rank && f === from.file) continue;
          const target = state.board[r][f];
          if (!target && mv.canTeleportEmpty) {
            addUnique(r, f, { isAbilityTeleport: true });
          } else if (target && target.color === enemy && mv.canTeleportCapture && !target.immortal) {
            addUnique(r, f, { isAbilityTeleport: true });
          }
        }
      }
    }
    return actions;
  }

  // STANDARD PIECE MOVEMENT
  switch (piece.type) {
    case 'p': {
      const dir = piece.color === 'w' ? 1 : -1;
      const startRank = piece.color === 'w' ? 1 : Math.max(0, ranks - 2);
      const canDoubleFromHorde = state.mode === 'horde' && piece.color === 'w' && from.rank === 0;
      const promoRank = piece.color === 'w' ? ranks - 1 : 0;

      // Diagonal captures
      for (const df of [-1, 1]) {
        const r = from.rank + dir;
        const f = from.file + df;
        if (!inBounds(r, f, state.board)) continue;
        const target = state.board[r][f];
        if (attackOnly) {
          actions.push({ from, to: { rank: r, file: f }, isCapture: true });
          continue;
        }
        if (target && target.color === enemy && !target.immortal) {
          actions.push({
            from,
            to: { rank: r, file: f },
            isCapture: true,
            promotion: r === promoRank ? 'q' : undefined,
          });
        } else if (state.enPassant && state.enPassant.rank === r && state.enPassant.file === f) {
          actions.push({
            from,
            to: { rank: r, file: f },
            isCapture: true,
            isEnPassant: true,
          });
        }
      }

      if (!attackOnly) {
        const oneR = from.rank + dir;
        if (inBounds(oneR, from.file, state.board) && !state.board[oneR][from.file]) {
          actions.push({
            from,
            to: { rank: oneR, file: from.file },
            promotion: oneR === promoRank ? 'q' : undefined,
          });
          const twoR = from.rank + 2 * dir;
          if (
            ranks >= 5 &&
            (from.rank === startRank || canDoubleFromHorde) &&
            inBounds(twoR, from.file, state.board) &&
            !state.board[twoR][from.file]
          ) {
            actions.push({ from, to: { rank: twoR, file: from.file } });
          }
        }
      }
      break;
    }

    case 'n':
      for (const [dr, df] of KNIGHT_JUMPS) pushIfValid(from.rank + dr, from.file + df);
      break;

    case 'b':
    case 'r':
    case 'q': {
      const dirs = piece.type === 'b' ? DIAG_DIRS : piece.type === 'r' ? ORTHO_DIRS : ALL_DIRS;
      for (const [dr, df] of dirs) {
        for (let step = 1; step < maxSpan; step++) {
          const r = from.rank + dr * step;
          const f = from.file + df * step;
          if (!inBounds(r, f, state.board)) break;
          const target = state.board[r][f];
          if (!target) {
            actions.push({ from, to: { rank: r, file: f } });
          } else {
            if (target.color === enemy && (!target.immortal || attackOnly)) {
              actions.push({ from, to: { rank: r, file: f }, isCapture: true });
            }
            break;
          }
        }
      }
      break;
    }

    case 'k':
      for (const [dr, df] of ALL_DIRS) {
        const r = from.rank + dr;
        const f = from.file + df;
        if (!inBounds(r, f, state.board)) continue;
        const target = state.board[r][f];
        // Atomic: Kings cannot capture
        if (state.mode === 'atomic' && target && target.color === enemy && !attackOnly) continue;
        pushIfValid(r, f);
      }

      // Castling (standard 8x8 boards only)
      if (
        ranks === 8 &&
        files === 8 &&
        !attackOnly &&
        state.mode !== 'antichess' &&
        state.mode !== 'racingKings' &&
        !piece.hasMoved
      ) {
        const homeRank = piece.color === 'w' ? 0 : ranks - 1;
        if (from.rank === homeRank && !isSquareAttacked(state, from, enemy)) {
          const tryCastle = (side: 'K' | 'Q') => {
            const allowed =
              piece.color === 'w'
                ? side === 'K'
                  ? state.castling.wK
                  : state.castling.wQ
                : side === 'K'
                ? state.castling.bK
                : state.castling.bQ;
            if (!allowed) return;
            const rookFile =
              piece.color === 'w'
                ? side === 'K'
                  ? state.castling.wKRookFile
                  : state.castling.wQRookFile
                : side === 'K'
                ? state.castling.bKRookFile
                : state.castling.bQRookFile;
            const rook = state.board[homeRank][rookFile];
            if (!rook || rook.color !== piece.color || rook.type !== 'r' || rook.hasMoved) return;
            const kingDest = side === 'K' ? 6 : 2;
            const rookDest = side === 'K' ? 5 : 3;

            const minF = Math.min(from.file, rookFile, kingDest, rookDest);
            const maxF = Math.max(from.file, rookFile, kingDest, rookDest);
            for (let f = minF; f <= maxF; f++) {
              if (f === from.file || f === rookFile) continue;
              if (state.board[homeRank][f] !== null) return;
            }
            const kMin = Math.min(from.file, kingDest);
            const kMax = Math.max(from.file, kingDest);
            for (let f = kMin; f <= kMax; f++) {
              if (isSquareAttacked(state, { rank: homeRank, file: f }, enemy)) return;
            }
            actions.push({
              from,
              to: { rank: homeRank, file: state.mode === 'chess960' ? rookFile : kingDest },
              isCastle: side,
            });
          };
          tryCastle('K');
          tryCastle('Q');
        }
      }
      break;
  }

  return actions;
}

export function isSquareAttacked(state: GameState, target: SquareCoord, byColor: PieceColor): boolean {
  const { ranks, files } = getBoardDims(state);
  for (let r = 0; r < ranks; r++) {
    for (let f = 0; f < files; f++) {
      const p = state.board[r][f];
      if (!p || p.color !== byColor) continue;
      const attacks = getPseudoMovesForPiece(state, { rank: r, file: f }, true);
      if (attacks.some((a) => a.to.rank === target.rank && a.to.file === target.file)) {
        return true;
      }
    }
  }
  return false;
}

export function isInCheck(state: GameState, color: PieceColor): boolean {
  if (state.mode === 'antichess') return false;
  if (state.mode === 'horde' && color === 'w') return false;
  const kingPos = findKing(state.board, color);
  if (!kingPos) return false;
  // In Atomic, if kings are adjacent, neither is in check
  if (state.mode === 'atomic') {
    const enemyKing = findKing(state.board, enemyOf(color));
    if (enemyKing && Math.abs(enemyKing.rank - kingPos.rank) <= 1 && Math.abs(enemyKing.file - kingPos.file) <= 1) {
      return false;
    }
  }
  return isSquareAttacked(state, kingPos, enemyOf(color));
}

function getBlastSquares(
  center: SquareCoord,
  size: number,
  board?: Array<Array<BoardPiece | null>>,
): SquareCoord[] {
  const half = Math.floor(size / 2);
  const res: SquareCoord[] = [];
  for (let dr = -half; dr <= half; dr++) {
    for (let df = -half; df <= half; df++) {
      const r = center.rank + dr;
      const f = center.file + df;
      if (inBounds(r, f, board)) res.push({ rank: r, file: f });
    }
  }
  return res;
}

function getPatternSquares(
  center: SquareCoord,
  size: number,
  pattern: TilePattern = 'square',
  origin?: SquareCoord,
  board?: Array<Array<BoardPiece | null>>,
): SquareCoord[] {
  const clampedSize = Math.min(15, Math.max(1, Math.round(size || 3)));
  const half = Math.floor(clampedSize / 2);
  const res: SquareCoord[] = [];

  if (pattern === 'line' && origin) {
    const dr = Math.sign(center.rank - origin.rank);
    const df = Math.sign(center.file - origin.file);
    if (dr !== 0 || df !== 0) {
      for (let i = 1; i <= clampedSize; i++) {
        const r = origin.rank + dr * i;
        const f = origin.file + df * i;
        if (!inBounds(r, f, board)) break;
        res.push({ rank: r, file: f });
      }
      return res;
    }
  }

  for (let dr = -half; dr <= half; dr++) {
    for (let df = -half; df <= half; df++) {
      const r = center.rank + dr;
      const f = center.file + df;
      if (!inBounds(r, f, board)) continue;
      if (pattern === 'cross' && dr !== 0 && df !== 0) continue;
      if (pattern === 'checker' && (Math.abs(dr + df) % 2 !== 0)) continue;
      if (pattern === 'ring' && Math.max(Math.abs(dr), Math.abs(df)) !== half) continue;
      res.push({ rank: r, file: f });
    }
  }
  return res;
}

function paintSquaresOnBoard(
  state: GameState,
  squares: SquareCoord[],
  ability: CustomAbility,
  ownerColor: PieceColor,
  fallbackColor: string,
  defaultDuration: number,
): void {
  const color = normalizeHexColor(ability.tileColor, fallbackColor);
  const duration =
    ability.tileDuration !== undefined && Number.isFinite(ability.tileDuration)
      ? Math.max(0, Math.min(40, Math.round(ability.tileDuration)))
      : defaultDuration;
  const label = (ability.tileLabel || ability.name || '').trim().slice(0, 28) || undefined;
  const kind =
    ability.tileKind ??
    (ability.type === 'freeze'
      ? 'freeze'
      : ability.type === 'area_blast' || ability.type === 'line_laser' || ability.type === 'global_strike'
      ? 'scorch'
      : ability.type === 'aura_buff'
      ? 'buff'
      : 'paint');

  state.tileEffects = state.tileEffects ?? {};
  for (const sq of squares) {
    if (!inBounds(sq.rank, sq.file, state.board)) continue;
    const entry: BoardTileEffect = {
      color,
      label,
      kind,
      turnsRemaining: duration,
      sourceColor: ownerColor,
      damageEnemies: Boolean(ability.damageEnemiesOnTile),
    };
    state.tileEffects[`${sq.rank},${sq.file}`] = entry;
  }
}

export function previewAbilityTargets(
  state: GameState,
  piecePos: SquareCoord,
  ability: CustomAbility,
): SquareCoord[] {
  const piece = state.board[piecePos.rank]?.[piecePos.file];
  if (!piece || piece.color !== state.turn || piece.frozenTurns > 0) return [];
  if (ability.trigger !== 'activated') return [];
  if (!canUseAbility(piece, ability)) return [];

  const { ranks, files } = getBoardDims(state);
  const maxSpan = Math.max(ranks, files);
  const maxRange = !ability.range || ability.range <= 0 || ability.range >= 8 ? maxSpan : ability.range;
  const targets: SquareCoord[] = [];

  if (
    ability.type === 'area_blast' ||
    ability.type === 'freeze' ||
    ability.type === 'push_pull' ||
    ability.type === 'paint_tiles'
  ) {
    // Can detonate / paint right on self OR any square within range
    for (let r = 0; r < ranks; r++) {
      for (let f = 0; f < files; f++) {
        const dist = Math.max(Math.abs(r - piecePos.rank), Math.abs(f - piecePos.file));
        if (dist <= maxRange) targets.push({ rank: r, file: f });
      }
    }
  } else if (ability.type === 'line_laser') {
    const dirs =
      ability.direction === 'orthogonal'
        ? ORTHO_DIRS
        : ability.direction === 'diagonal'
        ? DIAG_DIRS
        : ability.direction === 'forward'
        ? [[piece.color === 'w' ? 1 : -1, 0]]
        : ALL_DIRS;
    for (const [dr, df] of dirs) {
      const r = piecePos.rank + dr;
      const f = piecePos.file + df;
      if (inBounds(r, f, state.board)) targets.push({ rank: r, file: f });
    }
  } else if (ability.type === 'teleport') {
    for (let r = 0; r < ranks; r++) {
      for (let f = 0; f < files; f++) {
        if (r === piecePos.rank && f === piecePos.file) continue;
        const dist = Math.max(Math.abs(r - piecePos.rank), Math.abs(f - piecePos.file));
        if (dist > maxRange) continue;
        const occ = state.board[r][f];
        if (!occ || (occ.color !== piece.color && !occ.immortal && (ability.canKillKing || occ.type !== 'k'))) {
          targets.push({ rank: r, file: f });
        }
      }
    }
  } else if (ability.type === 'convert' || ability.type === 'global_strike' || ability.type === 'chain_lightning') {
    for (let r = 0; r < ranks; r++) {
      for (let f = 0; f < files; f++) {
        const occ = state.board[r][f];
        if (!occ || occ.color === piece.color || occ.immortal) continue;
        if (!ability.canKillKing && occ.type === 'k') continue;
        const dist = Math.max(Math.abs(r - piecePos.rank), Math.abs(f - piecePos.file));
        if (ability.type === 'global_strike' || dist <= maxRange) {
          targets.push({ rank: r, file: f });
        }
      }
    }
  } else if (ability.type === 'swap') {
    for (let r = 0; r < ranks; r++) {
      for (let f = 0; f < files; f++) {
        if (r === piecePos.rank && f === piecePos.file) continue;
        const occ = state.board[r][f];
        if (!occ) continue;
        if (!ability.affectsAllies && occ.color === piece.color) continue;
        if (occ.type === 'k' && !ability.canKillKing) continue;
        const dist = Math.max(Math.abs(r - piecePos.rank), Math.abs(f - piecePos.file));
        if (dist <= maxRange) targets.push({ rank: r, file: f });
      }
    }
  } else if (ability.type === 'summon' || ability.type === 'revive') {
    if (ability.type === 'revive' && state.capturedHistory[piece.color].length === 0) return [];
    for (let r = 0; r < ranks; r++) {
      for (let f = 0; f < files; f++) {
        if (state.board[r][f]) continue;
        const dist = Math.max(Math.abs(r - piecePos.rank), Math.abs(f - piecePos.file));
        if (dist <= maxRange) targets.push({ rank: r, file: f });
      }
    }
  } else if (
    ability.type === 'shield' ||
    ability.type === 'extra_turn' ||
    ability.type === 'immortal' ||
    ability.type === 'aura_buff' ||
    ability.type === 'invisible'
  ) {
    // Self-activate immediately
    targets.push({ ...piecePos });
  }

  return targets;
}

export function previewAbilityAffectedSquares(
  state: GameState,
  piecePos: SquareCoord,
  ability: CustomAbility,
  hoverTarget: SquareCoord,
): SquareCoord[] {
  const { ranks, files } = getBoardDims(state);
  const maxSpan = Math.max(ranks, files);
  if (ability.type === 'paint_tiles') {
    const size = ability.tilePattern === 'line' ? ability.range ?? maxSpan : ability.size ?? 3;
    return getPatternSquares(hoverTarget, size, ability.tilePattern ?? 'square', piecePos, state.board);
  }
  if (ability.type === 'area_blast' || ability.type === 'freeze' || ability.type === 'push_pull') {
    return getPatternSquares(hoverTarget, ability.size ?? 3, ability.tilePattern ?? 'square', piecePos, state.board);
  }
  if (ability.type === 'line_laser') {
    const dr = Math.sign(hoverTarget.rank - piecePos.rank);
    const df = Math.sign(hoverTarget.file - piecePos.file);
    if (dr === 0 && df === 0) return [];
    const maxLen = !ability.range || ability.range <= 0 || ability.range >= 8 ? maxSpan : ability.range;
    const squares: SquareCoord[] = [];
    for (let i = 1; i <= maxLen; i++) {
      const r = piecePos.rank + dr * i;
      const f = piecePos.file + df * i;
      if (!inBounds(r, f, state.board)) break;
      squares.push({ rank: r, file: f });
    }
    return squares;
  }
  return [hoverTarget];
}

export function canUseAbility(piece: BoardPiece, ability: CustomAbility): boolean {
  if (piece.frozenTurns > 0) return false;
  const cd = piece.abilityCooldowns?.[ability.id] ?? 0;
  if (cd > 0) return false;
  const uses = piece.abilityUses?.[ability.id] ?? 0;
  if (ability.maxUses && ability.maxUses > 0 && uses >= ability.maxUses) return false;
  return true;
}

export function getLegalMoves(state: GameState, from?: SquareCoord): LegalAction[] {
  if (state.status !== 'active') return [];
  const { ranks, files } = getBoardDims(state);
  const allPseudo: LegalAction[] = [];

  if (from) {
    const p = state.board[from.rank]?.[from.file];
    if (!p || p.color !== state.turn) return [];
    allPseudo.push(...getPseudoMovesForPiece(state, from, false));
  } else {
    for (let r = 0; r < ranks; r++) {
      for (let f = 0; f < files; f++) {
        const p = state.board[r][f];
        if (!p || p.color !== state.turn) continue;
        allPseudo.push(...getPseudoMovesForPiece(state, { rank: r, file: f }, false));
      }
    }
  }

  // Filter moves that leave king in check (or cause self-explosion in Atomic / give check in Racing Kings)
  let legal = allPseudo.filter((action) => {
    const mover = state.board[action.from.rank][action.from.file];
    if (!mover) return false;

    if (state.mode === 'antichess') return true;
    if (state.mode === 'horde' && state.turn === 'w') return true;

    const sim = cloneState(state);
    applyMoveCore(sim, action, false);

    if (state.mode === 'atomic') {
      // Cannot blow up your own king
      const myKing = findKing(sim.board, state.turn);
      if (!myKing) return false;
      // Blowing up enemy king is legal as long as own king survived
      const theirKing = findKing(sim.board, enemyOf(state.turn));
      if (!theirKing) return true;
      return !isInCheck(sim, state.turn);
    }

    if (state.mode === 'racingKings') {
      // Cannot leave own king in check OR put enemy king in check
      if (isInCheck(sim, state.turn)) return false;
      if (isInCheck(sim, enemyOf(state.turn))) return false;
      return true;
    }

    // In custom mode, if the piece has ignoreCheck or no king exists, allow it
    const myKing = findKing(sim.board, state.turn);
    if (!myKing) return true;
    if (mover.customId && sim.customPieces[mover.customId]?.movement.ignoreCheck) {
      return true;
    }
    return !isInCheck(sim, state.turn);
  });

  // Antichess: captures are forced across the whole board!
  if (state.mode === 'antichess') {
    if (from) {
      let hasGlobalCapture = false;
      for (let r = 0; r < ranks && !hasGlobalCapture; r++) {
        for (let f = 0; f < files && !hasGlobalCapture; f++) {
          const p = state.board[r][f];
          if (!p || p.color !== state.turn) continue;
          if (getPseudoMovesForPiece(state, { rank: r, file: f }, false).some((m) => m.isCapture)) {
            hasGlobalCapture = true;
          }
        }
      }
      if (hasGlobalCapture) legal = legal.filter((m) => m.isCapture);
    } else if (legal.some((m) => m.isCapture)) {
      legal = legal.filter((m) => m.isCapture);
    }
  }

  return legal;
}

export function getLegalDrops(state: GameState, pieceType: StandardPieceType): SquareCoord[] {
  if (state.mode !== 'crazyhouse' || state.status !== 'active') return [];
  if (!state.pocket[state.turn].includes(pieceType)) return [];
  const { ranks, files } = getBoardDims(state);
  const drops: SquareCoord[] = [];
  for (let r = 0; r < ranks; r++) {
    for (let f = 0; f < files; f++) {
      if (state.board[r][f] !== null) continue;
      if (pieceType === 'p' && (r === 0 || r === ranks - 1)) continue;
      const sim = cloneState(state);
      sim.board[r][f] = createStandardPiece(pieceType, state.turn);
      if (!isInCheck(sim, state.turn)) {
        drops.push({ rank: r, file: f });
      }
    }
  }
  return drops;
}

function destroyPiece(
  state: GameState,
  pos: SquareCoord,
  options: { byBlast?: boolean; canKillKing?: boolean; effects: VisualEffect[]; triggerDeath?: boolean },
): BoardPiece | null {
  const target = state.board[pos.rank][pos.file];
  if (!target) return null;
  if (target.immortal) {
    options.effects.push({
      id: nextId('fx'),
      kind: 'shield',
      color: '#F59E0B',
      squares: [pos],
      label: 'IMMUNE',
      createdAt: Date.now(),
    });
    return null;
  }
  if (target.type === 'k' && !target.customId && options.canKillKing === false) {
    return null;
  }
  if (target.shields > 0) {
    target.shields -= 1;
    options.effects.push({
      id: nextId('fx'),
      kind: 'shield',
      color: '#38BDF8',
      squares: [pos],
      label: 'SHIELD BLOCK',
      createdAt: Date.now(),
    });
    return null;
  }

  state.board[pos.rank][pos.file] = null;
  state.capturedHistory[target.color].push({ type: target.type, customId: target.customId });

  if (state.mode === 'crazyhouse' && !target.customId && target.type !== 'k') {
    const reverted: StandardPieceType = target.promoted ? 'p' : target.type;
    state.pocket[enemyOf(target.color)].push(reverted);
  }

  // Trigger on_death abilities (e.g. Tactical Nuke Dead-Man Fallout!)
  if (options.triggerDeath !== false && target.customId) {
    const def = state.customPieces[target.customId];
    if (def) {
      for (const ab of def.abilities) {
        if (ab.trigger === 'on_death') {
          executeAbilityEffect(state, target, def, pos, ab, pos, options.effects);
        }
      }
    }
  }

  return target;
}

function executeAbilityEffect(
  state: GameState,
  piece: BoardPiece,
  def: CustomPieceDef,
  piecePos: SquareCoord,
  ability: CustomAbility,
  targetPos: SquareCoord | undefined,
  effects: VisualEffect[],
): string | undefined {
  const center = targetPos ?? piecePos;
  const enemy = enemyOf(piece.color);
  const vfxColor = ability.vfxColor || '#D4A04B';
  let tag: string | undefined;

  switch (ability.type) {
    case 'area_blast': {
      const size = ability.size ?? 3;
      const squares = getPatternSquares(center, size, ability.tilePattern ?? 'square', piecePos);
      let kills = 0;
      // Record blast VFX first
      effects.push({
        id: nextId('fx'),
        kind: 'blast',
        color: vfxColor,
        center,
        squares,
        label: `${ability.name.toUpperCase()} (${size}×${size})`,
        createdAt: Date.now(),
      });
      for (const sq of squares) {
        const occ = state.board[sq.rank][sq.file];
        if (!occ) continue;
        if (sq.rank === piecePos.rank && sq.file === piecePos.file && !ability.affectsSelf) continue;
        if (occ.color === piece.color && !(sq.rank === piecePos.rank && sq.file === piecePos.file) && !ability.affectsAllies) {
          continue;
        }
        const killed = destroyPiece(state, sq, {
          byBlast: true,
          canKillKing: ability.canKillKing !== false,
          effects,
          triggerDeath: !(sq.rank === piecePos.rank && sq.file === piecePos.file),
        });
        if (killed) kills++;
      }
      if (ability.tileColor) {
        paintSquaresOnBoard(state, squares, ability, piece.color, vfxColor, 3);
      }
      tag = `${size}×${size} BLAST (${kills})`;
      break;
    }

    case 'line_laser': {
      const dr = Math.sign(center.rank - piecePos.rank);
      const df = Math.sign(center.file - piecePos.file);
      const dirs: number[][] =
        dr === 0 && df === 0
          ? [[piece.color === 'w' ? 1 : -1, 0]]
          : [[dr, df]];
      const maxSpan = Math.max(state.board.length, state.board[0]?.length ?? 8);
      const maxLen = !ability.range || ability.range <= 0 || ability.range >= 8 ? maxSpan : ability.range;
      const beamSquares: SquareCoord[] = [];
      let kills = 0;
      for (const [drr, dff] of dirs) {
        for (let i = 1; i <= maxLen; i++) {
          const r = piecePos.rank + drr * i;
          const f = piecePos.file + dff * i;
          if (!inBounds(r, f, state.board)) break;
          const sq = { rank: r, file: f };
          beamSquares.push(sq);
          const occ = state.board[r][f];
          if (!occ) continue;
          if (occ.color === piece.color && !ability.affectsAllies) continue;
          const killed = destroyPiece(state, sq, {
            byBlast: true,
            canKillKing: Boolean(ability.canKillKing),
            effects,
          });
          if (killed) kills++;
        }
      }
      effects.push({
        id: nextId('fx'),
        kind: 'laser',
        color: vfxColor,
        from: piecePos,
        to: beamSquares[beamSquares.length - 1] ?? center,
        squares: beamSquares,
        label: `BEAM (${kills})`,
        createdAt: Date.now(),
      });
      if (ability.tileColor && beamSquares.length > 0) {
        paintSquaresOnBoard(state, beamSquares, ability, piece.color, vfxColor, 2);
      }
      tag = `BEAM (${kills})`;
      break;
    }

    case 'teleport': {
      if (!inBounds(center.rank, center.file, state.board)) break;
      if (center.rank === piecePos.rank && center.file === piecePos.file) break;
      const occ = state.board[center.rank][center.file];
      if (occ && occ.color === piece.color) break;
      if (occ) {
        const killed = destroyPiece(state, center, {
          canKillKing: Boolean(ability.canKillKing),
          effects,
        });
        if (!killed && state.board[center.rank][center.file]) break;
      }
      state.board[piecePos.rank][piecePos.file] = null;
      state.board[center.rank][center.file] = piece;
      piece.hasMoved = true;
      effects.push({
        id: nextId('fx'),
        kind: 'teleport',
        color: vfxColor,
        from: piecePos,
        to: center,
        squares: [piecePos, center],
        label: 'WARP',
        createdAt: Date.now(),
      });
      tag = `WARP ${toAlgebraic(center)}`;
      break;
    }

    case 'convert': {
      const occ = state.board[center.rank][center.file];
      if (occ && occ.color === enemy && (ability.canKillKing || occ.type !== 'k') && !occ.immortal) {
        occ.color = piece.color;
        effects.push({
          id: nextId('fx'),
          kind: 'convert',
          color: vfxColor,
          squares: [center],
          label: 'CONVERTED',
          createdAt: Date.now(),
        });
        tag = `CONVERT ${toAlgebraic(center)}`;
      }
      break;
    }

    case 'freeze': {
      const size = ability.size ?? 3;
      const turns = ability.power ?? 1;
      const squares = getPatternSquares(center, size, ability.tilePattern ?? 'square', piecePos, state.board);
      let count = 0;
      for (const sq of squares) {
        const occ = state.board[sq.rank][sq.file];
        if (!occ) continue;
        if (sq.rank === piecePos.rank && sq.file === piecePos.file) continue;
        if (occ.color === piece.color && !ability.affectsAllies) continue;
        occ.frozenTurns = Math.max(occ.frozenTurns, turns);
        count++;
      }
      if (ability.tileColor) {
        paintSquaresOnBoard(state, squares, ability, piece.color, '#38BDF8', turns);
      }
      if (count > 0 || ability.trigger === 'activated') {
        effects.push({
          id: nextId('fx'),
          kind: 'freeze',
          color: vfxColor,
          center,
          squares,
          label: `FROZE ${count}`,
          createdAt: Date.now(),
        });
        tag = `FREEZE (${count})`;
      }
      break;
    }

    case 'shield': {
      const amt = ability.power ?? 1;
      piece.shields += amt;
      effects.push({
        id: nextId('fx'),
        kind: 'shield',
        color: vfxColor,
        squares: [piecePos],
        label: `+${amt} SHIELD`,
        createdAt: Date.now(),
      });
      tag = `SHIELD +${amt}`;
      break;
    }

    case 'extra_turn': {
      const bonus = ability.power ?? 1;
      state.extraTurns += bonus;
      effects.push({
        id: nextId('fx'),
        kind: 'banner',
        color: vfxColor,
        squares: [piecePos],
        label: 'EXTRA TURN',
        createdAt: Date.now(),
      });
      tag = 'EXTRA TURN';
      break;
    }

    case 'summon': {
      const sType = ability.summonType ?? 'p';
      const maxSpawns = Math.max(1, ability.power ?? 1);
      const spawned: SquareCoord[] = [];
      const trySpawn = (sq: SquareCoord) => {
        if (!inBounds(sq.rank, sq.file, state.board) || state.board[sq.rank][sq.file]) return false;
        state.board[sq.rank][sq.file] =
          sType === 'self'
            ? createCustomBoardPiece(def, piece.color)
            : createStandardPiece(sType, piece.color);
        spawned.push(sq);
        return true;
      };
      if (targetPos && !state.board[targetPos.rank][targetPos.file]) {
        trySpawn(targetPos);
      }
      if (spawned.length < maxSpawns) {
        const ring = getBlastSquares(center, 3, state.board);
        for (const sq of ring) {
          if (spawned.length >= maxSpawns) break;
          trySpawn(sq);
        }
      }
      if (spawned.length > 0) {
        effects.push({
          id: nextId('fx'),
          kind: 'summon',
          color: vfxColor,
          squares: spawned,
          label: `SUMMONED ${spawned.length}`,
          createdAt: Date.now(),
        });
        tag = `SUMMON (${spawned.length})`;
      }
      break;
    }

    case 'revive': {
      const fallen = state.capturedHistory[piece.color];
      if (fallen.length === 0) break;
      const valOrder: Record<StandardPieceType, number> = { q: 9, r: 5, b: 3, n: 3, p: 1, k: 100 };
      let bestIdx = 0;
      let bestVal = -1;
      for (let i = 0; i < fallen.length; i++) {
        const f = fallen[i];
        const v = f.customId ? (state.customPieces[f.customId]?.materialValue ?? 12) : valOrder[f.type];
        if (v > bestVal) {
          bestVal = v;
          bestIdx = i;
        }
      }
      const chosen = fallen[bestIdx];
      let dest: SquareCoord | null = null;
      if (targetPos && !state.board[targetPos.rank][targetPos.file]) {
        dest = targetPos;
      } else {
        for (const sq of getBlastSquares(piecePos, 3)) {
          if (!state.board[sq.rank][sq.file]) {
            dest = sq;
            break;
          }
        }
      }
      if (dest) {
        fallen.splice(bestIdx, 1);
        const revived =
          chosen.customId && state.customPieces[chosen.customId]
            ? createCustomBoardPiece(state.customPieces[chosen.customId], piece.color)
            : createStandardPiece(chosen.type, piece.color);
        state.board[dest.rank][dest.file] = revived;
        effects.push({
          id: nextId('fx'),
          kind: 'revive',
          color: vfxColor,
          squares: [dest],
          label: 'REVIVED',
          createdAt: Date.now(),
        });
        tag = `REVIVE ${toAlgebraic(dest)}`;
      }
      break;
    }

    case 'swap': {
      const occ = state.board[center.rank][center.file];
      if (!occ) break;
      if (occ.type === 'k' && !ability.canKillKing) break;
      state.board[center.rank][center.file] = piece;
      state.board[piecePos.rank][piecePos.file] = occ;
      effects.push({
        id: nextId('fx'),
        kind: 'swap',
        color: vfxColor,
        from: piecePos,
        to: center,
        squares: [piecePos, center],
        label: 'SWAP',
        createdAt: Date.now(),
      });
      tag = `SWAP ${toAlgebraic(center)}`;
      break;
    }

    case 'chain_lightning': {
      const bounces = Math.max(1, ability.power ?? 3);
      const hitSquares: SquareCoord[] = [];
      let cursor = center;
      const visited = new Set<string>();
      let kills = 0;

      for (let i = 0; i < bounces; i++) {
        // Find nearest unvisited enemy
        const { ranks: bRanks, files: bFiles } = getBoardDims(state);
        let bestSq: SquareCoord | null = null;
        let bestDist = 999;
        for (let r = 0; r < bRanks; r++) {
          for (let f = 0; f < bFiles; f++) {
            const k = `${r},${f}`;
            if (visited.has(k)) continue;
            const occ = state.board[r][f];
            if (!occ || occ.color !== enemy) continue;
            if (!ability.canKillKing && occ.type === 'k') continue;
            const d = Math.abs(r - cursor.rank) + Math.abs(f - cursor.file);
            if (d < bestDist) {
              bestDist = d;
              bestSq = { rank: r, file: f };
            }
          }
        }
        if (!bestSq) break;
        visited.add(`${bestSq.rank},${bestSq.file}`);
        hitSquares.push(bestSq);
        const killed = destroyPiece(state, bestSq, {
          byBlast: true,
          canKillKing: Boolean(ability.canKillKing),
          effects,
        });
        if (killed) kills++;
        cursor = bestSq;
      }
      if (hitSquares.length > 0) {
        effects.push({
          id: nextId('fx'),
          kind: 'lightning',
          color: vfxColor,
          from: piecePos,
          squares: hitSquares,
          label: `CHAIN (${kills})`,
          createdAt: Date.now(),
        });
        tag = `CHAIN (${kills})`;
      }
      break;
    }

    case 'global_strike': {
      const occ = state.board[center.rank][center.file];
      if (!occ) break;
      const killed = destroyPiece(state, center, {
        byBlast: true,
        canKillKing: Boolean(ability.canKillKing),
        effects,
      });
      effects.push({
        id: nextId('fx'),
        kind: 'blast',
        color: vfxColor,
        center,
        squares: [center],
        label: killed ? 'STRIKE' : 'BLOCKED',
        createdAt: Date.now(),
      });
      tag = `STRIKE ${toAlgebraic(center)}`;
      break;
    }

    case 'push_pull': {
      const mode = ability.pushMode ?? 'push';
      const squares = getBlastSquares(center, ability.size ?? 3, state.board);
      const affected: SquareCoord[] = [];
      for (const sq of squares) {
        if (sq.rank === center.rank && sq.file === center.file) continue;
        const occ = state.board[sq.rank][sq.file];
        if (!occ) continue;
        if (occ.color === piece.color && !ability.affectsAllies) continue;
        const dr = Math.sign(sq.rank - center.rank);
        const df = Math.sign(sq.file - center.file);
        const stepR = mode === 'push' ? sq.rank + dr : sq.rank - dr;
        const stepF = mode === 'push' ? sq.file + df : sq.file - df;
        if (inBounds(stepR, stepF, state.board) && !state.board[stepR][stepF]) {
          state.board[stepR][stepF] = occ;
          state.board[sq.rank][sq.file] = null;
          affected.push({ rank: stepR, file: stepF });
        }
      }
      effects.push({
        id: nextId('fx'),
        kind: 'push',
        color: vfxColor,
        center,
        squares: affected.length > 0 ? affected : squares,
        label: mode === 'push' ? 'SHOCKWAVE' : 'VORTEX PULL',
        createdAt: Date.now(),
      });
      tag = mode === 'push' ? 'PUSH' : 'PULL';
      break;
    }

    case 'immortal': {
      piece.immortal = true;
      effects.push({
        id: nextId('fx'),
        kind: 'shield',
        color: vfxColor,
        squares: [piecePos],
        label: 'IMMORTAL',
        createdAt: Date.now(),
      });
      tag = 'IMMORTAL';
      break;
    }

    case 'invisible': {
      const turns = ability.power && ability.power > 0 ? Math.min(40, Math.round(ability.power)) : 5;
      piece.invisibleTurns = Math.max(piece.invisibleTurns ?? 0, turns);
      effects.push({
        id: nextId('fx'),
        kind: 'banner',
        color: vfxColor || '#A855F7',
        squares: [piecePos],
        label: `STEALTH (${turns}t)`,
        createdAt: Date.now(),
      });
      tag = `STEALTH (${turns}t)`;
      break;
    }

    case 'aura_buff': {
      const size = ability.size ?? 3;
      const squares = getPatternSquares(piecePos, size, ability.tilePattern ?? 'square', piecePos, state.board);
      let buffed = 0;
      for (const sq of squares) {
        const occ = state.board[sq.rank][sq.file];
        if (occ && occ.color === piece.color) {
          occ.shields += ability.power ?? 1;
          occ.auraBuffed = true;
          buffed++;
        }
      }
      if (ability.tileColor) {
        paintSquaresOnBoard(state, squares, ability, piece.color, vfxColor, 4);
      }
      effects.push({
        id: nextId('fx'),
        kind: 'shield',
        color: vfxColor,
        squares,
        label: `AURA (+${buffed})`,
        createdAt: Date.now(),
      });
      tag = `AURA (${buffed})`;
      break;
    }

    case 'paint_tiles': {
      const pattern = ability.tilePattern ?? 'square';
      const maxSpan = Math.max(state.board.length, state.board[0]?.length ?? 8);
      const size = pattern === 'line' ? ability.range ?? maxSpan : ability.size ?? 3;
      const squares = getPatternSquares(center, size, pattern, piecePos, state.board);
      const color = normalizeHexColor(ability.tileColor, vfxColor);
      paintSquaresOnBoard(state, squares, ability, piece.color, color, 4);
      let hazardsHit = 0;
      if (ability.damageEnemiesOnTile) {
        for (const sq of squares) {
          const occ = state.board[sq.rank][sq.file];
          if (!occ || occ.color === piece.color) continue;
          if (sq.rank === piecePos.rank && sq.file === piecePos.file && !ability.affectsSelf) continue;
          const killed = destroyPiece(state, sq, {
            byBlast: true,
            canKillKing: Boolean(ability.canKillKing),
            effects,
          });
          if (killed) hazardsHit++;
        }
      }
      effects.push({
        id: nextId('fx'),
        kind: 'banner',
        color,
        squares,
        label: ability.tileLabel
          ? `${ability.tileLabel.toUpperCase()} (${squares.length})`
          : `PAINTED (${squares.length})`,
        createdAt: Date.now(),
      });
      tag = hazardsHit > 0 ? `TILES (${hazardsHit})` : `TILES (${squares.length})`;
      break;
    }

    case 'win_on_reach': {
      const bRanks = state.board.length || 8;
      const targetR = Math.min(bRanks, Math.max(1, ability.targetRank ?? bRanks));
      const goal = piece.color === 'w' ? targetR - 1 : bRanks - targetR;
      if (piecePos.rank === goal) {
        state.status = 'victory';
        state.winner = piece.color;
        state.endReason = `${def.name} reached rank ${targetR}!`;
        tag = 'VICTORY';
      }
      break;
    }
  }

  // Allow any other ability (teleport, convert, summon, revive, swap, push_pull, global_strike, chain_lightning)
  // to also tint its affected/target square when the AI specifies tileColor.
  if (
    ability.tileColor &&
    ability.type !== 'area_blast' &&
    ability.type !== 'line_laser' &&
    ability.type !== 'freeze' &&
    ability.type !== 'aura_buff' &&
    ability.type !== 'paint_tiles'
  ) {
    const fallbackSquares =
      ability.type === 'push_pull'
        ? getPatternSquares(center, ability.size ?? 3, ability.tilePattern ?? 'square', piecePos, state.board)
        : [center];
    paintSquaresOnBoard(state, fallbackSquares, ability, piece.color, vfxColor, 3);
  }

  return tag;
}

function tickCooldownsAndFreeze(state: GameState, finishingColor: PieceColor): void {
  const { ranks, files } = getBoardDims(state);
  for (let r = 0; r < ranks; r++) {
    for (let f = 0; f < files; f++) {
      const p = state.board[r][f];
      if (!p) continue;
      if (p.color === finishingColor) {
        if (p.frozenTurns > 0) p.frozenTurns -= 1;
        if (p.abilityCooldowns) {
          for (const key of Object.keys(p.abilityCooldowns)) {
            if (p.abilityCooldowns[key] > 0) p.abilityCooldowns[key] -= 1;
          }
        }
      } else if (p.invisibleTurns && p.invisibleTurns > 0) {
        // Tick down invisibility when the opponent finishes their turn so a
        // freshly cloaked piece stays hidden for the full number of enemy turns.
        p.invisibleTurns = Math.max(0, p.invisibleTurns - 1);
      }
    }
  }
  // Tick down timed painted board tiles when the opponent finishes their turn
  // so freshly placed tiles always remain visible for at least the full duration.
  if (state.tileEffects) {
    for (const [key, tile] of Object.entries(state.tileEffects)) {
      if (tile.turnsRemaining > 0 && tile.sourceColor && tile.sourceColor !== finishingColor) {
        if (tile.turnsRemaining <= 1) {
          delete state.tileEffects[key];
        } else {
          tile.turnsRemaining -= 1;
        }
      }
    }
  }
}

function applyMoveCore(
  state: GameState,
  action: LegalAction,
  runEffects: boolean,
): { captured?: BoardPiece | null; specialTag?: string; effects: VisualEffect[]; notation: string } {
  const effects: VisualEffect[] = [];
  const piece = state.board[action.from.rank][action.from.file];
  if (!piece) return { effects, notation: '' };

  const pieceName = getPieceDisplayName(piece, state.customPieces);
  const symbol = getPieceSymbol(piece, state.customPieces);
  let captured: BoardPiece | null = null;
  let specialTag: string | undefined;

  // Handle Castling
  if (action.isCastle) {
    const homeRank = piece.color === 'w' ? 0 : 7;
    const rookFile =
      piece.color === 'w'
        ? action.isCastle === 'K'
          ? state.castling.wKRookFile
          : state.castling.wQRookFile
        : action.isCastle === 'K'
        ? state.castling.bKRookFile
        : state.castling.bQRookFile;
    const rook = state.board[homeRank][rookFile];
    const kingDest = action.isCastle === 'K' ? 6 : 2;
    const rookDest = action.isCastle === 'K' ? 5 : 3;

    state.board[homeRank][action.from.file] = null;
    state.board[homeRank][rookFile] = null;
    state.board[homeRank][kingDest] = piece;
    if (rook) {
      state.board[homeRank][rookDest] = rook;
      rook.hasMoved = true;
    }
    piece.hasMoved = true;
    state.enPassant = null;
    state.halfMoveClock += 1;
    if (piece.color === 'w') state.castling.wK = state.castling.wQ = false;
    else state.castling.bK = state.castling.bQ = false;
    state.lastMove = { from: action.from, to: { rank: homeRank, file: kingDest } };
    return { effects, notation: action.isCastle === 'K' ? 'O-O' : 'O-O-O', specialTag: 'CASTLE' };
  }

  // En Passant capture
  const captureSquare = action.isEnPassant
    ? { rank: action.from.rank, file: action.to.file }
    : action.to;

  const targetPiece = state.board[captureSquare.rank][captureSquare.file];
  if (targetPiece && targetPiece.color !== piece.color) {
    // Check shield first!
    if (targetPiece.shields > 0) {
      targetPiece.shields -= 1;
      if (runEffects) {
        effects.push({
          id: nextId('fx'),
          kind: 'shield',
          color: '#38BDF8',
          squares: [captureSquare],
          label: 'SHIELD BLOCK',
          createdAt: Date.now(),
        });
      }
      specialTag = 'BLOCKED';
      state.enPassant = null;
      state.halfMoveClock += 1;
      state.lastMove = { from: action.from, to: action.to };
      return { captured: null, specialTag, effects, notation: `${symbol}${toAlgebraic(action.from)}x${toAlgebraic(action.to)} (Blocked)` };
    }
    captured = destroyPiece(state, captureSquare, {
      canKillKing: true,
      effects,
      triggerDeath: runEffects,
    });
  }

  // Move the piece
  state.board[action.from.rank][action.from.file] = null;
  let destPos = { ...action.to };

  // In Atomic chess, capturing explodes 3x3 destroying non-pawns + the mover!
  if (state.mode === 'atomic' && captured) {
    const blastSquares = getBlastSquares(destPos, 3);
    if (runEffects) {
      effects.push({
        id: nextId('fx'),
        kind: 'blast',
        color: '#F97316',
        center: destPos,
        squares: blastSquares,
        label: 'ATOMIC BLAST',
        createdAt: Date.now(),
      });
    }
    for (const sq of blastSquares) {
      const occ = state.board[sq.rank][sq.file];
      if (!occ) continue;
      if (occ.type === 'p' && !occ.customId) continue; // Pawns survive indirect atomic blasts
      state.board[sq.rank][sq.file] = null;
      state.capturedHistory[occ.color].push({ type: occ.type, customId: occ.customId });
    }
    // Mover is destroyed too
    state.capturedHistory[piece.color].push({ type: piece.type, customId: piece.customId });
    specialTag = 'ATOMIC';
  } else {
    state.board[destPos.rank][destPos.file] = piece;
    piece.hasMoved = true;

    // Pawn promotion
    const promoRank = piece.color === 'w' ? state.board.length - 1 : 0;
    if (piece.type === 'p' && !piece.customId && destPos.rank === promoRank) {
      const chosenPromo =
        action.promotion && (state.mode === 'antichess' || action.promotion !== 'k')
          ? action.promotion
          : 'q';
      piece.type = chosenPromo;
      piece.promoted = true;
      specialTag = `=${chosenPromo.toUpperCase()}`;
    }
  }

  // Update En Passant square
  if (piece.type === 'p' && !piece.customId && Math.abs(action.to.rank - action.from.rank) === 2) {
    state.enPassant = {
      rank: (action.to.rank + action.from.rank) / 2,
      file: action.from.file,
    };
  } else {
    state.enPassant = null;
  }

  // Update castling rights
  const topRank = state.board.length - 1;
  if (piece.type === 'k' && !piece.customId) {
    if (piece.color === 'w') state.castling.wK = state.castling.wQ = false;
    else state.castling.bK = state.castling.bQ = false;
  }
  if (action.from.rank === 0 && action.from.file === state.castling.wQRookFile) state.castling.wQ = false;
  if (action.from.rank === 0 && action.from.file === state.castling.wKRookFile) state.castling.wK = false;
  if (action.from.rank === topRank && action.from.file === state.castling.bQRookFile) state.castling.bQ = false;
  if (action.from.rank === topRank && action.from.file === state.castling.bKRookFile) state.castling.bK = false;
  if (action.to.rank === 0 && action.to.file === state.castling.wQRookFile) state.castling.wQ = false;
  if (action.to.rank === 0 && action.to.file === state.castling.wKRookFile) state.castling.wK = false;
  if (action.to.rank === topRank && action.to.file === state.castling.bQRookFile) state.castling.bQ = false;
  if (action.to.rank === topRank && action.to.file === state.castling.bKRookFile) state.castling.bK = false;

  // Half-move clock
  if (captured || (piece.type === 'p' && !piece.customId)) state.halfMoveClock = 0;
  else state.halfMoveClock += 1;

  // Hazard painted tile check when an enemy piece lands on a lethal square
  if (runEffects && state.tileEffects && state.board[destPos.rank][destPos.file] === piece) {
    const destTile = state.tileEffects[`${destPos.rank},${destPos.file}`];
    if (destTile?.damageEnemies && destTile.sourceColor && destTile.sourceColor !== piece.color) {
      const killed = destroyPiece(state, destPos, {
        byBlast: true,
        canKillKing: true,
        effects,
      });
      if (killed) {
        specialTag = destTile.label ? `${destTile.label.toUpperCase()} KO` : 'HAZARD KO';
      }
    }
  }

  // Trigger Custom Piece on_move / on_capture / passive reach abilities
  if (runEffects && piece.customId && state.board[destPos.rank][destPos.file] === piece) {
    const def = state.customPieces[piece.customId];
    if (def) {
      if (action.isAbilityTeleport) {
        effects.push({
          id: nextId('fx'),
          kind: 'teleport',
          color: '#38BDF8',
          from: action.from,
          to: destPos,
          squares: [action.from, destPos],
          label: 'WARP',
          createdAt: Date.now(),
        });
      }
      for (const ab of def.abilities) {
        if (!canUseAbility(piece, ab)) continue;
        const shouldFire =
          ab.trigger === 'on_move' ||
          (ab.trigger === 'on_capture' && Boolean(captured)) ||
          (ab.trigger === 'passive' && ab.type === 'win_on_reach');
        if (shouldFire) {
          const abTag = executeAbilityEffect(state, piece, def, destPos, ab, destPos, effects);
          if (abTag) specialTag = abTag;
          if (ab.cooldown && ab.cooldown > 0) {
            piece.abilityCooldowns = piece.abilityCooldowns ?? {};
            piece.abilityCooldowns[ab.id] = ab.cooldown;
          }
          if (ab.maxUses && ab.maxUses > 0) {
            piece.abilityUses = piece.abilityUses ?? {};
            piece.abilityUses[ab.id] = (piece.abilityUses[ab.id] ?? 0) + 1;
          }
        }
      }
    }
  }

  state.lastMove = { from: action.from, to: action.to };
  const captureChar = captured ? 'x' : '';
  const fromPrefix = piece.type === 'p' && !piece.customId && captured ? FILES[action.from.file] : symbol;
  const promoSuffix =
    specialTag && specialTag.startsWith('=') ? specialTag : '';
  const notation = `${fromPrefix}${captureChar}${toAlgebraic(action.to)}${promoSuffix}`;

  // Suppress unused variable lint
  void pieceName;

  return { captured, specialTag, effects, notation };
}

function countPieces(board: Array<Array<BoardPiece | null>>, color: PieceColor): number {
  let n = 0;
  for (let r = 0; r < board.length; r++) {
    for (let f = 0; f < (board[r]?.length ?? 0); f++) {
      if (board[r][f]?.color === color) n++;
    }
  }
  return n;
}

function hasInsufficientMaterial(state: GameState): boolean {
  if (state.mode !== 'standard' && state.mode !== 'chess960') return false;
  const { ranks, files } = getBoardDims(state);
  const pieces: BoardPiece[] = [];
  for (let r = 0; r < ranks; r++) {
    for (let f = 0; f < files; f++) {
      const p = state.board[r][f];
      if (p) pieces.push(p);
    }
  }
  if (pieces.length === 2) return true;
  if (pieces.length === 3) {
    return pieces.some((p) => p.type === 'b' || p.type === 'n');
  }
  return false;
}

function evaluateEndConditions(state: GameState, moverColor: PieceColor): void {
  if (state.status !== 'active') return;
  const opp = enemyOf(moverColor);

  // Check if either king vanished (Atomic blast or 9x9 Nuke!)
  const wKing = findKing(state.board, 'w');
  const bKing = findKing(state.board, 'b');

  if (state.mode === 'custom' || state.mode === 'atomic') {
    if (!bKing && !wKing) {
      state.status = 'draw';
      state.winner = 'draw';
      state.endReason = 'Both kings were annihilated simultaneously!';
      return;
    }
    if (!bKing) {
      state.status = 'victory';
      state.winner = 'w';
      state.endReason = state.mode === 'atomic' ? 'Black king exploded!' : 'Black king was eliminated!';
      return;
    }
    if (!wKing) {
      state.status = 'victory';
      state.winner = 'b';
      state.endReason = state.mode === 'atomic' ? 'White king exploded!' : 'White king was eliminated!';
      return;
    }
  }

  // Horde: Black wins by capturing every White piece
  if (state.mode === 'horde' && countPieces(state.board, 'w') === 0) {
    state.status = 'victory';
    state.winner = 'b';
    state.endReason = 'All Horde pawns eliminated!';
    return;
  }

  // Antichess: Losing all pieces wins!
  if (state.mode === 'antichess') {
    if (countPieces(state.board, moverColor) === 0) {
      state.status = 'victory';
      state.winner = moverColor;
      state.endReason = `${moverColor === 'w' ? 'White' : 'Black'} lost all pieces!`;
      return;
    }
    if (countPieces(state.board, opp) === 0) {
      state.status = 'victory';
      state.winner = opp;
      state.endReason = `${opp === 'w' ? 'White' : 'Black'} lost all pieces!`;
      return;
    }
  }

  // King of the Hill
  if (state.mode === 'koth') {
    const hill = [
      { rank: 3, file: 3 },
      { rank: 3, file: 4 },
      { rank: 4, file: 3 },
      { rank: 4, file: 4 },
    ];
    if (wKing && hill.some((h) => h.rank === wKing.rank && h.file === wKing.file)) {
      state.status = 'victory';
      state.winner = 'w';
      state.endReason = 'White king claimed the center hill!';
      return;
    }
    if (bKing && hill.some((h) => h.rank === bKing.rank && h.file === bKing.file)) {
      state.status = 'victory';
      state.winner = 'b';
      state.endReason = 'Black king claimed the center hill!';
      return;
    }
  }

  // Racing Kings
  if (state.mode === 'racingKings') {
    const topRank = state.board.length - 1;
    const wFinished = wKing?.rank === topRank;
    const bFinished = bKing?.rank === topRank;
    if (moverColor === 'w' && wFinished && !bFinished) {
      state.racingWhiteFinished = true;
    } else if (moverColor === 'b') {
      if (state.racingWhiteFinished && bFinished) {
        state.status = 'draw';
        state.winner = 'draw';
        state.endReason = 'Both kings crossed rank 8 on the same turn!';
        return;
      }
      if (state.racingWhiteFinished && !bFinished) {
        state.status = 'victory';
        state.winner = 'w';
        state.endReason = 'White king won the race to rank 8!';
        return;
      }
      if (bFinished) {
        state.status = 'victory';
        state.winner = 'b';
        state.endReason = 'Black king won the race to rank 8!';
        return;
      }
    }
  }

  // Three-Check
  if (state.mode === 'threeCheck' && isInCheck(state, opp)) {
    state.checksDelivered[moverColor] += 1;
    if (state.checksDelivered[moverColor] >= 3) {
      state.status = 'victory';
      state.winner = moverColor;
      state.endReason = `${moverColor === 'w' ? 'White' : 'Black'} delivered 3 checks!`;
      return;
    }
  }

  // Checkmate / Stalemate for the side now to move
  const nextMoves = getLegalMoves(state);
  const hasAnyDrop =
    state.mode === 'crazyhouse' &&
    state.pocket[state.turn].some((pt) => getLegalDrops(state, pt).length > 0);

  if (nextMoves.length === 0 && !hasAnyDrop) {
    if (state.mode === 'antichess') {
      state.status = 'victory';
      state.winner = state.turn;
      state.endReason = `${state.turn === 'w' ? 'White' : 'Black'} has no legal moves and wins!`;
      return;
    }
    if (isInCheck(state, state.turn)) {
      state.status = 'checkmate';
      state.winner = enemyOf(state.turn);
      state.endReason = 'Checkmate!';
    } else {
      state.status = 'stalemate';
      state.winner = 'draw';
      state.endReason = 'Stalemate!';
    }
    return;
  }

  if (state.halfMoveClock >= 100) {
    state.status = 'draw';
    state.winner = 'draw';
    state.endReason = 'Draw by 50-move rule.';
    return;
  }

  if (hasInsufficientMaterial(state)) {
    state.status = 'draw';
    state.winner = 'draw';
    state.endReason = 'Draw by insufficient material.';
    return;
  }

  const key = getPositionKey(state);
  state.positionCounts = state.positionCounts ?? {};
  state.positionCounts[key] = (state.positionCounts[key] ?? 0) + 1;
  if (state.positionCounts[key] >= 3) {
    state.status = 'draw';
    state.winner = 'draw';
    state.endReason = 'Draw by threefold repetition.';
  }
}

export function applyMove(
  state: GameState,
  from: SquareCoord,
  to: SquareCoord,
  promotion?: StandardPieceType,
): { ok: boolean; state: GameState; error?: string } {
  if (state.status !== 'active') {
    return { ok: false, state, error: 'Game is already over.' };
  }
  const legal = getLegalMoves(state, from);
  const match = legal.find(
    (a) => a.to.rank === to.rank && a.to.file === to.file,
  );
  if (!match) {
    return { ok: false, state, error: 'Illegal move.' };
  }

  const moverColor = state.turn;
  const next = cloneState(state);
  const movingPiece = next.board[from.rank][from.file];
  const pieceName = movingPiece ? getPieceDisplayName(movingPiece, next.customPieces) : 'Piece';
  const targetBefore = next.board[to.rank][to.file];
  const capturedName = targetBefore ? getPieceDisplayName(targetBefore, next.customPieces) : undefined;

  const action: LegalAction = { ...match, promotion: promotion ?? match.promotion };
  const result = applyMoveCore(next, action, true);
  next.effects = result.effects;

  // Advance turn unless an extra turn was granted
  if (next.extraTurns > 0) {
    next.extraTurns -= 1;
  } else {
    tickCooldownsAndFreeze(next, moverColor);
    next.turn = enemyOf(moverColor);
    if (moverColor === 'b') next.fullMoveNumber += 1;
  }

  const checkSuffix =
    next.status === 'active' && isInCheck(next, next.turn) ? '+' : '';

  next.history.push({
    ply: next.history.length + 1,
    color: moverColor,
    notation: result.notation + checkSuffix,
    from: toAlgebraic(from),
    to: toAlgebraic(to),
    pieceName,
    capturedName,
    specialTag: result.specialTag,
  });

  evaluateEndConditions(next, moverColor);

  if (next.status === 'checkmate' && next.history.length > 0) {
    const last = next.history[next.history.length - 1];
    last.notation = last.notation.replace(/\+$/, '') + '#';
  }

  return { ok: true, state: next };
}

export function applyDrop(
  state: GameState,
  pieceType: StandardPieceType,
  to: SquareCoord,
): { ok: boolean; state: GameState; error?: string } {
  if (state.mode !== 'crazyhouse' || state.status !== 'active') {
    return { ok: false, state, error: 'Drops are only allowed in Crazyhouse.' };
  }
  const legal = getLegalDrops(state, pieceType);
  if (!legal.some((s) => s.rank === to.rank && s.file === to.file)) {
    return { ok: false, state, error: 'Illegal drop square.' };
  }
  const moverColor = state.turn;
  const next = cloneState(state);
  const idx = next.pocket[moverColor].indexOf(pieceType);
  if (idx < 0) return { ok: false, state, error: 'Piece not in pocket.' };
  next.pocket[moverColor].splice(idx, 1);
  next.board[to.rank][to.file] = createStandardPiece(pieceType, moverColor);
  next.enPassant = null;
  next.halfMoveClock = 0;
  next.lastMove = { from: to, to };
  next.turn = enemyOf(moverColor);
  if (moverColor === 'b') next.fullMoveNumber += 1;

  const checkSuffix = isInCheck(next, next.turn) ? '+' : '';
  next.history.push({
    ply: next.history.length + 1,
    color: moverColor,
    notation: `${pieceType === 'p' ? 'P' : pieceType.toUpperCase()}@${toAlgebraic(to)}${checkSuffix}`,
    to: toAlgebraic(to),
    pieceName: getPieceDisplayName(next.board[to.rank][to.file]!, next.customPieces),
    specialTag: 'DROP',
  });

  evaluateEndConditions(next, moverColor);
  return { ok: true, state: next };
}

export function applyAbility(
  state: GameState,
  req: ActiveAbilityRequest,
): { ok: boolean; state: GameState; error?: string } {
  if (state.status !== 'active') {
    return { ok: false, state, error: 'Game is already over.' };
  }
  const moverColor = state.turn;
  const next = cloneState(state);
  const piece = next.board[req.piecePos.rank]?.[req.piecePos.file];
  if (!piece || piece.color !== moverColor || !piece.customId) {
    return { ok: false, state, error: 'Invalid custom piece.' };
  }
  const def = next.customPieces[piece.customId];
  if (!def) return { ok: false, state, error: 'Piece definition missing.' };
  const ability = def.abilities.find((a) => a.id === req.abilityId);
  if (!ability || ability.trigger !== 'activated') {
    return { ok: false, state, error: 'Ability is not activated.' };
  }
  if (!canUseAbility(piece, ability)) {
    return { ok: false, state, error: 'Ability is on cooldown or out of uses.' };
  }

  const validTargets = previewAbilityTargets(next, req.piecePos, ability);
  const target = req.target ?? req.piecePos;
  if (!validTargets.some((t) => t.rank === target.rank && t.file === target.file)) {
    return { ok: false, state, error: 'Invalid target square for ability.' };
  }

  const effects: VisualEffect[] = [];
  const tag = executeAbilityEffect(next, piece, def, req.piecePos, ability, target, effects);
  next.effects = effects;

  // Record cooldown & usage
  if (ability.cooldown && ability.cooldown > 0) {
    piece.abilityCooldowns = piece.abilityCooldowns ?? {};
    piece.abilityCooldowns[ability.id] = ability.cooldown;
  }
  if (ability.maxUses && ability.maxUses > 0) {
    piece.abilityUses = piece.abilityUses ?? {};
    piece.abilityUses[ability.id] = (piece.abilityUses[ability.id] ?? 0) + 1;
  }

  next.lastMove = { from: req.piecePos, to: target };

  // Advance turn unless extra turn was granted
  if (next.extraTurns > 0) {
    next.extraTurns -= 1;
  } else {
    tickCooldownsAndFreeze(next, moverColor);
    next.turn = enemyOf(moverColor);
    if (moverColor === 'b') next.fullMoveNumber += 1;
  }

  next.history.push({
    ply: next.history.length + 1,
    color: moverColor,
    notation: `${def.symbol}! ${ability.name} @ ${toAlgebraic(target)}`,
    from: toAlgebraic(req.piecePos),
    to: toAlgebraic(target),
    pieceName: def.name,
    specialTag: tag ?? ability.name.toUpperCase(),
    abilityName: ability.name,
  });

  evaluateEndConditions(next, moverColor);
  return { ok: true, state: next };
}

/** Export board state as extended Custom FEN (identical to standard FEN on 8x8 with no custom pieces) */
export function toCustomFEN(state: GameState): string {
  const { ranks, files } = getBoardDims(state);
  let placement = '';
  for (let r = ranks - 1; r >= 0; r--) {
    let empty = 0;
    for (let f = 0; f < files; f++) {
      const p = state.board[r][f];
      if (!p) {
        empty++;
      } else {
        if (empty > 0) {
          placement += empty;
          empty = 0;
        }
        if (p.customId) {
          placement += `[${p.color === 'w' ? 'W' : 'B'}:${p.customId}]`;
        } else {
          placement += p.color === 'w' ? p.type.toUpperCase() : p.type;
        }
      }
    }
    if (empty > 0) placement += empty;
    if (r > 0) placement += '/';
  }

  let castlingStr = '';
  if (ranks === 8 && files === 8) {
    if (state.castling.wK) castlingStr += 'K';
    if (state.castling.wQ) castlingStr += 'Q';
    if (state.castling.bK) castlingStr += 'k';
    if (state.castling.bQ) castlingStr += 'q';
  }

  const ep = state.enPassant ? toAlgebraic(state.enPassant) : '-';
  return `${placement} ${state.turn} ${castlingStr || '-'} ${ep} ${state.halfMoveClock} ${state.fullMoveNumber}`;
}

export function createEmptyBoardState(
  mode: ChessMode = 'custom',
  customPieces: Record<string, CustomPieceDef> = {},
  ranks = 8,
  files = 8,
): GameState {
  const safeRanks = Math.max(MIN_BOARD_SIZE, Math.min(MAX_BOARD_SIZE, Math.round(ranks)));
  const safeFiles = Math.max(MIN_BOARD_SIZE, Math.min(MAX_BOARD_SIZE, Math.round(files)));
  const state: GameState = {
    mode,
    board: makeEmptyBoard(safeRanks, safeFiles),
    turn: 'w',
    castling: {
      wK: false,
      wQ: false,
      bK: false,
      bQ: false,
      wKRookFile: safeFiles - 1,
      wQRookFile: 0,
      bKRookFile: safeFiles - 1,
      bQRookFile: 0,
    },
    enPassant: null,
    halfMoveClock: 0,
    fullMoveNumber: 1,
    checksDelivered: { w: 0, b: 0 },
    pocket: { w: [], b: [] },
    capturedHistory: { w: [], b: [] },
    status: 'active',
    winner: null,
    extraTurns: 0,
    customPieces: { ...customPieces },
    history: [],
    lastMove: null,
    effects: [],
    positionCounts: {},
  };
  return state;
}

/** Resize an existing board state while keeping all pieces that fit inside the new dimensions. */
export function resizeBoardState(prev: GameState, newRanks: number, newFiles: number): GameState {
  const safeRanks = Math.max(MIN_BOARD_SIZE, Math.min(MAX_BOARD_SIZE, Math.round(newRanks)));
  const safeFiles = Math.max(MIN_BOARD_SIZE, Math.min(MAX_BOARD_SIZE, Math.round(newFiles)));
  const next = createEmptyBoardState(prev.mode, prev.customPieces, safeRanks, safeFiles);
  const oldDims = getBoardDims(prev);
  const copyRanks = Math.min(oldDims.ranks, safeRanks);
  const copyFiles = Math.min(oldDims.files, safeFiles);
  for (let r = 0; r < copyRanks; r++) {
    for (let f = 0; f < copyFiles; f++) {
      const p = prev.board[r][f];
      if (p) next.board[r][f] = { ...p };
    }
  }
  next.turn = prev.turn;
  next.halfMoveClock = prev.halfMoveClock;
  next.fullMoveNumber = prev.fullMoveNumber;
  if (prev.enPassant && prev.enPassant.rank < safeRanks && prev.enPassant.file < safeFiles) {
    next.enPassant = { ...prev.enPassant };
  }
  if (safeRanks === 8 && safeFiles === 8) {
    next.castling = { ...prev.castling };
    if (next.board[0][4]?.type !== 'k' || next.board[0][4]?.color !== 'w') {
      next.castling.wK = false;
      next.castling.wQ = false;
    } else {
      if (next.board[0][7]?.type !== 'r' || next.board[0][7]?.color !== 'w') next.castling.wK = false;
      if (next.board[0][0]?.type !== 'r' || next.board[0][0]?.color !== 'w') next.castling.wQ = false;
    }
    if (next.board[7][4]?.type !== 'k' || next.board[7][4]?.color !== 'b') {
      next.castling.bK = false;
      next.castling.bQ = false;
    } else {
      if (next.board[7][7]?.type !== 'r' || next.board[7][7]?.color !== 'b') next.castling.bK = false;
      if (next.board[7][0]?.type !== 'r' || next.board[7][0]?.color !== 'b') next.castling.bQ = false;
    }
  }
  next.positionCounts = { [getPositionKey(next)]: 1 };
  return next;
}

/** Creates a balanced starting army scaled to any custom board size (standard FIDE on 8x8). */
export function createSizedStartingBoardState(
  mode: ChessMode = 'custom',
  customPieces: Record<string, CustomPieceDef> = {},
  ranks = 8,
  files = 8,
): GameState {
  const safeRanks = Math.max(MIN_BOARD_SIZE, Math.min(MAX_BOARD_SIZE, Math.round(ranks)));
  const safeFiles = Math.max(MIN_BOARD_SIZE, Math.min(MAX_BOARD_SIZE, Math.round(files)));
  if (safeRanks === 8 && safeFiles === 8) {
    return createInitialGameState(mode, { customPieces });
  }
  const state = createEmptyBoardState(mode, customPieces, safeRanks, safeFiles);
  const backRankByWidth: Record<number, StandardPieceType[]> = {
    4: ['r', 'q', 'k', 'r'],
    5: ['r', 'n', 'q', 'k', 'r'],
    6: ['r', 'n', 'q', 'k', 'n', 'r'],
    7: ['r', 'n', 'b', 'q', 'k', 'b', 'r'],
    8: ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'],
    9: ['r', 'n', 'b', 'q', 'k', 'q', 'b', 'n', 'r'],
    10: ['r', 'n', 'b', 'q', 'k', 'b', 'q', 'b', 'n', 'r'],
    11: ['r', 'n', 'b', 'q', 'q', 'k', 'q', 'b', 'b', 'n', 'r'],
    12: ['r', 'n', 'b', 'q', 'b', 'q', 'k', 'b', 'q', 'b', 'n', 'r'],
  };
  const line = backRankByWidth[safeFiles] ?? backRankByWidth[8];
  const topRank = safeRanks - 1;
  for (let f = 0; f < safeFiles; f++) {
    state.board[0][f] = createStandardPiece(line[f], 'w');
    state.board[topRank][f] = createStandardPiece(line[f], 'b');
    if (safeRanks >= 5) {
      state.board[1][f] = createStandardPiece('p', 'w');
      state.board[topRank - 1][f] = createStandardPiece('p', 'b');
    }
  }
  state.positionCounts = { [getPositionKey(state)]: 1 };
  return state;
}

/** Parse either a standard FEN or an extended Custom FEN (supports 4x4–16x16 & [W:id] / [B:id] tokens) */
export function parseCustomFEN(
  fenInput: string,
  mode: ChessMode = 'custom',
  customPieces: Record<string, CustomPieceDef> = {},
): { ok: true; state: GameState; hasCustomPieces: boolean; missingCustomIds: string[] } | { ok: false; error: string } {
  const trimmed = fenInput.trim();
  if (!trimmed) return { ok: false, error: 'FEN string is empty.' };

  const parts = trimmed.split(/\s+/);
  const placement = parts[0];
  const turnRaw = parts[1] ?? 'w';
  const castleRaw = parts[2] ?? '-';
  const epRaw = parts[3] ?? '-';
  const halfRaw = parts[4] ?? '0';
  const fullRaw = parts[5] ?? '1';

  const ranks = placement.split('/');
  const numRanks = ranks.length;
  if (numRanks < MIN_BOARD_SIZE || numRanks > 16) {
    return {
      ok: false,
      error: `Board height must be between ${MIN_BOARD_SIZE} and 16 ranks (got ${numRanks}).`,
    };
  }

  let hasCustomPieces = false;
  const missingCustomIds = new Set<string>();
  const stdMap: Record<string, StandardPieceType> = { p: 'p', n: 'n', b: 'b', r: 'r', q: 'q', k: 'k' };

  const parsedRows: Array<Array<BoardPiece | null>> = [];
  let expectedFiles = -1;

  for (let i = 0; i < numRanks; i++) {
    const rankIdx = numRanks - 1 - i; // FEN starts at top rank
    const rowStr = ranks[i];
    const rowCells: Array<BoardPiece | null> = [];
    let cursor = 0;

    while (cursor < rowStr.length) {
      const ch = rowStr[cursor];
      if (ch === '[') {
        const end = rowStr.indexOf(']', cursor);
        if (end < 0) {
          return { ok: false, error: `Unclosed custom piece token on rank ${rankIdx + 1}.` };
        }
        const token = rowStr.slice(cursor + 1, end);
        const colon = token.indexOf(':');
        if (colon < 0) {
          return { ok: false, error: `Invalid custom piece token "[${token}]". Use [W:id] or [B:id].` };
        }
        const cChar = token.slice(0, colon).toUpperCase();
        const customId = token.slice(colon + 1).trim();
        const color: PieceColor = cChar === 'B' ? 'b' : 'w';
        const def = customPieces[customId];
        hasCustomPieces = true;
        if (def) {
          rowCells.push(createCustomBoardPiece(def, color));
        } else {
          missingCustomIds.add(customId);
          rowCells.push(createStandardPiece('q', color));
        }
        cursor = end + 1;
      } else if (ch >= '0' && ch <= '9') {
        let numEnd = cursor;
        while (numEnd < rowStr.length && rowStr[numEnd] >= '0' && rowStr[numEnd] <= '9') {
          numEnd += 1;
        }
        const count = parseInt(rowStr.slice(cursor, numEnd), 10);
        if (!Number.isFinite(count) || count <= 0 || count > 16) {
          return { ok: false, error: `Invalid empty square count "${rowStr.slice(cursor, numEnd)}" on rank ${rankIdx + 1}.` };
        }
        for (let e = 0; e < count; e++) rowCells.push(null);
        cursor = numEnd;
      } else {
        const lower = ch.toLowerCase();
        const std = stdMap[lower];
        if (!std) {
          return { ok: false, error: `Unknown character "${ch}" on rank ${rankIdx + 1}.` };
        }
        const color: PieceColor = ch === ch.toUpperCase() ? 'w' : 'b';
        const piece = createStandardPiece(std, color);
        if (
          std === 'p' &&
          ((color === 'w' && rankIdx !== 1) || (color === 'b' && rankIdx !== numRanks - 2))
        ) {
          piece.hasMoved = true;
        }
        rowCells.push(piece);
        cursor += 1;
      }
      if (rowCells.length > 16) {
        return { ok: false, error: `Rank ${rankIdx + 1} has more than 16 squares.` };
      }
    }

    if (expectedFiles === -1) {
      expectedFiles = rowCells.length;
      if (expectedFiles < MIN_BOARD_SIZE || expectedFiles > 16) {
        return {
          ok: false,
          error: `Board width must be between ${MIN_BOARD_SIZE} and 16 files (got ${expectedFiles}).`,
        };
      }
    } else if (rowCells.length !== expectedFiles) {
      return {
        ok: false,
        error: `Rank ${rankIdx + 1} has ${rowCells.length} squares instead of ${expectedFiles}.`,
      };
    }

    parsedRows[rankIdx] = rowCells;
  }

  const numFiles = expectedFiles;
  const board = makeEmptyBoard(numRanks, numFiles);
  for (let r = 0; r < numRanks; r++) {
    for (let f = 0; f < numFiles; f++) {
      board[r][f] = parsedRows[r]?.[f] ?? null;
    }
  }

  const turn: PieceColor = turnRaw === 'b' ? 'b' : 'w';
  const isStd8x8 = numRanks === 8 && numFiles === 8;
  const castling: CastlingRights = {
    wK: isStd8x8 && castleRaw.includes('K'),
    wQ: isStd8x8 && castleRaw.includes('Q'),
    bK: isStd8x8 && castleRaw.includes('k'),
    bQ: isStd8x8 && castleRaw.includes('q'),
    wKRookFile: numFiles - 1,
    wQRookFile: 0,
    bKRookFile: numFiles - 1,
    bQRookFile: 0,
  };

  if (isStd8x8) {
    // Validate castling squares match actual king/rook presence
    if (board[0][4]?.type !== 'k' || board[0][4]?.color !== 'w') {
      castling.wK = false;
      castling.wQ = false;
    } else {
      if (board[0][7]?.type !== 'r' || board[0][7]?.color !== 'w') castling.wK = false;
      if (board[0][0]?.type !== 'r' || board[0][0]?.color !== 'w') castling.wQ = false;
    }
    if (board[7][4]?.type !== 'k' || board[7][4]?.color !== 'b') {
      castling.bK = false;
      castling.bQ = false;
    } else {
      if (board[7][7]?.type !== 'r' || board[7][7]?.color !== 'b') castling.bK = false;
      if (board[7][0]?.type !== 'r' || board[7][0]?.color !== 'b') castling.bQ = false;
    }
  }

  const ep = epRaw !== '-' ? fromAlgebraic(epRaw, board) : null;
  const halfMoveClock = Math.max(0, parseInt(halfRaw, 10) || 0);
  const fullMoveNumber = Math.max(1, parseInt(fullRaw, 10) || 1);

  const effectiveMode: ChessMode = hasCustomPieces || !isStd8x8 ? 'custom' : mode;
  const state: GameState = {
    mode: effectiveMode,
    board,
    turn,
    castling,
    enPassant: ep,
    halfMoveClock,
    fullMoveNumber,
    checksDelivered: { w: 0, b: 0 },
    pocket: { w: [], b: [] },
    capturedHistory: { w: [], b: [] },
    status: 'active',
    winner: null,
    extraTurns: 0,
    customPieces: { ...customPieces },
    history: [],
    lastMove: null,
    effects: [],
    positionCounts: {},
  };
  state.positionCounts = { [getPositionKey(state)]: 1 };

  return {
    ok: true,
    state,
    hasCustomPieces,
    missingCustomIds: Array.from(missingCustomIds),
  };
}
