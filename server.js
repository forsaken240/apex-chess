// server.ts
import "dotenv/config";
import express from "express";
import http from "http";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { WebSocketServer, WebSocket } from "ws";
import { GoogleGenAI } from "@google/genai";

// src/shared/chessEngine.ts
var HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
function normalizeHexColor(val, fallback = "#D4A04B") {
  if (!val || typeof val !== "string") return fallback;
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
var _uidCounter = 1;
function nextId(prefix = "p") {
  _uidCounter = (_uidCounter + 1) % 1e6;
  return `${prefix}-${Date.now().toString(36)}-${_uidCounter.toString(36)}`;
}
var FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
function toAlgebraic(pos) {
  return `${FILES[pos.file]}${pos.rank + 1}`;
}
function fromAlgebraic(sq) {
  if (!sq || sq.length !== 2) return null;
  const file = FILES.indexOf(sq[0].toLowerCase());
  const rank = parseInt(sq[1], 10) - 1;
  if (file < 0 || file > 7 || Number.isNaN(rank) || rank < 0 || rank > 7) return null;
  return { rank, file };
}
function inBounds(rank, file) {
  return rank >= 0 && rank < 8 && file >= 0 && file < 8;
}
function enemyOf(color) {
  return color === "w" ? "b" : "w";
}
function cloneState(state) {
  return {
    ...state,
    board: state.board.map(
      (row) => row.map(
        (cell) => cell ? {
          ...cell,
          abilityCooldowns: cell.abilityCooldowns ? { ...cell.abilityCooldowns } : void 0,
          abilityUses: cell.abilityUses ? { ...cell.abilityUses } : void 0
        } : null
      )
    ),
    castling: { ...state.castling },
    enPassant: state.enPassant ? { ...state.enPassant } : null,
    checksDelivered: { ...state.checksDelivered },
    pocket: { w: [...state.pocket.w], b: [...state.pocket.b] },
    capturedHistory: {
      w: state.capturedHistory.w.map((c) => ({ ...c })),
      b: state.capturedHistory.b.map((c) => ({ ...c }))
    },
    history: state.history.map((h) => ({ ...h })),
    effects: [],
    tileEffects: state.tileEffects ? Object.fromEntries(Object.entries(state.tileEffects).map(([k, v]) => [k, { ...v }])) : void 0,
    lastMove: state.lastMove ? { from: { ...state.lastMove.from }, to: { ...state.lastMove.to } } : null,
    positionCounts: state.positionCounts ? { ...state.positionCounts } : void 0
  };
}
function makeEmptyBoard() {
  return Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => null));
}
function createStandardPiece(type, color) {
  return {
    id: nextId(color + type),
    type,
    color,
    hasMoved: false,
    shields: 0,
    frozenTurns: 0
  };
}
function createCustomBoardPiece(def, color) {
  let shields = 0;
  let immortal = false;
  let invisibleTurns = 0;
  for (const ab of def.abilities) {
    if (ab.type === "shield" && ab.trigger === "passive") {
      shields += ab.power ?? 1;
    }
    if (ab.type === "immortal" && ab.trigger === "passive") {
      immortal = true;
    }
    if (ab.type === "invisible" && ab.trigger === "passive") {
      const dur = ab.power && ab.power > 0 ? Math.min(40, Math.round(ab.power)) : 5;
      invisibleTurns = Math.max(invisibleTurns, dur);
    }
  }
  return {
    id: nextId(`${color}c`),
    type: "q",
    // logical fallback type for notation/FEN
    color,
    customId: def.id,
    hasMoved: false,
    shields,
    frozenTurns: 0,
    immortal,
    ...invisibleTurns > 0 ? { invisibleTurns } : {},
    abilityCooldowns: {},
    abilityUses: {}
  };
}
function generateChess960BackRank(index) {
  const n = index !== void 0 ? (index % 960 + 960) % 960 : Math.floor(Math.random() * 960);
  const rank = Array(8).fill(null);
  const b1 = n % 4;
  rank[b1 * 2 + 1] = "b";
  const n2 = Math.floor(n / 4);
  const b2 = n2 % 4;
  rank[b2 * 2] = "b";
  const n3 = Math.floor(n2 / 4);
  const q = n3 % 6;
  const n4 = Math.floor(n3 / 6);
  let emptyIndices = [];
  for (let i = 0; i < 8; i++) if (!rank[i]) emptyIndices.push(i);
  rank[emptyIndices[q]] = "q";
  const knightPairs = [
    [0, 1],
    [0, 2],
    [0, 3],
    [0, 4],
    [1, 2],
    [1, 3],
    [1, 4],
    [2, 3],
    [2, 4],
    [3, 4]
  ];
  emptyIndices = [];
  for (let i = 0; i < 8; i++) if (!rank[i]) emptyIndices.push(i);
  const [kn1, kn2] = knightPairs[n4];
  rank[emptyIndices[kn1]] = "n";
  rank[emptyIndices[kn2]] = "n";
  emptyIndices = [];
  for (let i = 0; i < 8; i++) if (!rank[i]) emptyIndices.push(i);
  rank[emptyIndices[0]] = "r";
  rank[emptyIndices[1]] = "k";
  rank[emptyIndices[2]] = "r";
  return { rank, index: n };
}
function createInitialGameState(mode, options) {
  const board = makeEmptyBoard();
  const castling = {
    wK: true,
    wQ: true,
    bK: true,
    bQ: true,
    wKRookFile: 7,
    wQRookFile: 0,
    bKRookFile: 7,
    bQRookFile: 0
  };
  let chess960Index;
  const customPieces = options?.customPieces ? { ...options.customPieces } : {};
  const standardBack = ["r", "n", "b", "q", "k", "b", "n", "r"];
  if (mode === "chess960") {
    const gen = generateChess960BackRank(options?.chess960Index);
    chess960Index = gen.index;
    const rooks = gen.rank.map((p, i) => p === "r" ? i : -1).filter((i) => i >= 0);
    castling.wQRookFile = rooks[0];
    castling.wKRookFile = rooks[1];
    castling.bQRookFile = rooks[0];
    castling.bKRookFile = rooks[1];
    for (let f = 0; f < 8; f++) {
      board[0][f] = createStandardPiece(gen.rank[f], "w");
      board[1][f] = createStandardPiece("p", "w");
      board[6][f] = createStandardPiece("p", "b");
      board[7][f] = createStandardPiece(gen.rank[f], "b");
    }
  } else if (mode === "horde") {
    for (let f = 0; f < 8; f++) {
      board[7][f] = createStandardPiece(standardBack[f], "b");
      board[6][f] = createStandardPiece("p", "b");
    }
    for (let r = 0; r < 4; r++) {
      for (let f = 0; f < 8; f++) {
        board[r][f] = createStandardPiece("p", "w");
      }
    }
    for (const f of [1, 2, 5, 6]) {
      board[4][f] = createStandardPiece("p", "w");
    }
    castling.wK = false;
    castling.wQ = false;
  } else if (mode === "racingKings") {
    const whiteR2 = ["k", "r", "b", "n"];
    const whiteR1 = ["q", "r", "b", "n"];
    const blackR2 = ["n", "b", "r", "k"];
    const blackR1 = ["n", "b", "r", "q"];
    for (let i = 0; i < 4; i++) {
      board[1][i] = createStandardPiece(whiteR2[i], "w");
      board[0][i] = createStandardPiece(whiteR1[i], "w");
      board[1][i + 4] = createStandardPiece(blackR2[i], "b");
      board[0][i + 4] = createStandardPiece(blackR1[i], "b");
    }
    castling.wK = castling.wQ = castling.bK = castling.bQ = false;
  } else {
    for (let f = 0; f < 8; f++) {
      board[0][f] = createStandardPiece(standardBack[f], "w");
      board[1][f] = createStandardPiece("p", "w");
      board[6][f] = createStandardPiece("p", "b");
      board[7][f] = createStandardPiece(standardBack[f], "b");
    }
    if (mode === "antichess") {
      castling.wK = castling.wQ = castling.bK = castling.bQ = false;
    }
  }
  if (mode === "custom") {
    const applyLoadout = (slots, color) => {
      if (!slots) return;
      for (const slot of slots) {
        const def = customPieces[slot.customId];
        const coord = fromAlgebraic(slot.square);
        if (!def || !coord) continue;
        const existing = board[coord.rank][coord.file];
        if (existing?.type === "k" && !existing.customId) {
          continue;
        }
        board[coord.rank][coord.file] = createCustomBoardPiece(def, color);
      }
    };
    applyLoadout(options?.whiteLoadout, "w");
    applyLoadout(options?.blackLoadout, "b");
  }
  const state = {
    mode,
    board,
    turn: "w",
    castling,
    enPassant: null,
    halfMoveClock: 0,
    fullMoveNumber: 1,
    checksDelivered: { w: 0, b: 0 },
    pocket: { w: [], b: [] },
    capturedHistory: { w: [], b: [] },
    status: "active",
    winner: null,
    extraTurns: 0,
    customPieces,
    history: [],
    lastMove: null,
    effects: [],
    chess960Index,
    positionCounts: {}
  };
  const key = getPositionKey(state);
  state.positionCounts = { [key]: 1 };
  return state;
}
function getPieceDisplayName(piece, customPieces) {
  if (piece.customId && customPieces[piece.customId]) {
    return customPieces[piece.customId].name;
  }
  const names = {
    p: "Pawn",
    n: "Knight",
    b: "Bishop",
    r: "Rook",
    q: "Queen",
    k: "King"
  };
  return names[piece.type];
}
function getPieceSymbol(piece, customPieces) {
  if (piece.customId && customPieces[piece.customId]) {
    return customPieces[piece.customId].symbol.toUpperCase().slice(0, 2);
  }
  return piece.type === "p" ? "" : piece.type.toUpperCase();
}
function getPositionKey(state) {
  let s = "";
  for (let r = 7; r >= 0; r--) {
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = state.board[r][f];
      if (!p) {
        empty++;
      } else {
        if (empty > 0) {
          s += empty;
          empty = 0;
        }
        const ch = p.customId ? `(${p.customId})` : p.type;
        s += p.color === "w" ? ch.toUpperCase() : ch;
      }
    }
    if (empty > 0) s += empty;
    if (r > 0) s += "/";
  }
  const c = (state.castling.wK ? "K" : "") + (state.castling.wQ ? "Q" : "") + (state.castling.bK ? "k" : "") + (state.castling.bQ ? "q" : "");
  const ep = state.enPassant ? toAlgebraic(state.enPassant) : "-";
  return `${s} ${state.turn} ${c || "-"} ${ep}`;
}
function findKing(board, color) {
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (p && p.color === color && p.type === "k" && !p.customId) {
        return { rank: r, file: f };
      }
    }
  }
  return null;
}
var ORTHO_DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1]
];
var DIAG_DIRS = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1]
];
var ALL_DIRS = [...ORTHO_DIRS, ...DIAG_DIRS];
var KNIGHT_JUMPS = [
  [2, 1],
  [2, -1],
  [-2, 1],
  [-2, -1],
  [1, 2],
  [1, -2],
  [-1, 2],
  [-1, -2]
];
function getPseudoMovesForPiece(state, from, attackOnly = false) {
  const piece = state.board[from.rank][from.file];
  if (!piece) return [];
  if (!attackOnly && piece.frozenTurns > 0) return [];
  const actions = [];
  const enemy = enemyOf(piece.color);
  const pushIfValid = (toR, toF, opts) => {
    if (!inBounds(toR, toF)) return;
    const target = state.board[toR][toF];
    if (target && target.color === piece.color) return;
    if (target && target.immortal && !attackOnly) return;
    actions.push({
      from,
      to: { rank: toR, file: toF },
      isCapture: Boolean(target) || Boolean(opts?.isEnPassant),
      ...opts
    });
  };
  if (piece.customId) {
    const def = state.customPieces[piece.customId];
    if (!def) return actions;
    const mv = def.movement;
    const maxR = Math.min(8, Math.max(1, mv.maxRange || 8));
    const seen = /* @__PURE__ */ new Set();
    const addUnique = (toR, toF, opts) => {
      if (!inBounds(toR, toF)) return;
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
        ...opts
      });
    };
    const slide = (dirs, limit) => {
      for (const [dr, df] of dirs) {
        for (let step = 1; step <= limit; step++) {
          const r = from.rank + dr * step;
          const f = from.file + df * step;
          if (!inBounds(r, f)) break;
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
    if (archs.has("queen")) slide(ALL_DIRS, maxR);
    else {
      if (archs.has("rook")) slide(ORTHO_DIRS, maxR);
      if (archs.has("bishop")) slide(DIAG_DIRS, maxR);
    }
    if (archs.has("king")) {
      for (const [dr, df] of ALL_DIRS) addUnique(from.rank + dr, from.file + df);
    }
    if (archs.has("knight")) {
      for (const [dr, df] of KNIGHT_JUMPS) addUnique(from.rank + dr, from.file + df);
    }
    if (archs.has("pawn")) {
      const dir = piece.color === "w" ? 1 : -1;
      if (!attackOnly && inBounds(from.rank + dir, from.file) && !state.board[from.rank + dir][from.file]) {
        addUnique(from.rank + dir, from.file);
      }
      for (const df of [-1, 1]) {
        const r = from.rank + dir;
        const f = from.file + df;
        if (inBounds(r, f) && (attackOnly || state.board[r][f]?.color === enemy)) {
          addUnique(r, f);
        }
      }
    }
    if (mv.customLeaps) {
      for (const leap of mv.customLeaps) {
        const dy = piece.color === "w" ? leap.dy : -leap.dy;
        addUnique(from.rank + dy, from.file + leap.dx);
      }
    }
    if (!attackOnly && (mv.canTeleportEmpty || mv.canTeleportCapture)) {
      for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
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
  switch (piece.type) {
    case "p": {
      const dir = piece.color === "w" ? 1 : -1;
      const startRank = piece.color === "w" ? 1 : 6;
      const canDoubleFromHorde = state.mode === "horde" && piece.color === "w" && from.rank === 0;
      const promoRank = piece.color === "w" ? 7 : 0;
      for (const df of [-1, 1]) {
        const r = from.rank + dir;
        const f = from.file + df;
        if (!inBounds(r, f)) continue;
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
            promotion: r === promoRank ? "q" : void 0
          });
        } else if (state.enPassant && state.enPassant.rank === r && state.enPassant.file === f) {
          actions.push({
            from,
            to: { rank: r, file: f },
            isCapture: true,
            isEnPassant: true
          });
        }
      }
      if (!attackOnly) {
        const oneR = from.rank + dir;
        if (inBounds(oneR, from.file) && !state.board[oneR][from.file]) {
          actions.push({
            from,
            to: { rank: oneR, file: from.file },
            promotion: oneR === promoRank ? "q" : void 0
          });
          const twoR = from.rank + 2 * dir;
          if ((from.rank === startRank || canDoubleFromHorde) && inBounds(twoR, from.file) && !state.board[twoR][from.file]) {
            actions.push({ from, to: { rank: twoR, file: from.file } });
          }
        }
      }
      break;
    }
    case "n":
      for (const [dr, df] of KNIGHT_JUMPS) pushIfValid(from.rank + dr, from.file + df);
      break;
    case "b":
    case "r":
    case "q": {
      const dirs = piece.type === "b" ? DIAG_DIRS : piece.type === "r" ? ORTHO_DIRS : ALL_DIRS;
      for (const [dr, df] of dirs) {
        for (let step = 1; step < 8; step++) {
          const r = from.rank + dr * step;
          const f = from.file + df * step;
          if (!inBounds(r, f)) break;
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
    case "k":
      for (const [dr, df] of ALL_DIRS) {
        const r = from.rank + dr;
        const f = from.file + df;
        if (!inBounds(r, f)) continue;
        const target = state.board[r][f];
        if (state.mode === "atomic" && target && target.color === enemy && !attackOnly) continue;
        pushIfValid(r, f);
      }
      if (!attackOnly && state.mode !== "antichess" && state.mode !== "racingKings" && !piece.hasMoved) {
        const homeRank = piece.color === "w" ? 0 : 7;
        if (from.rank === homeRank && !isSquareAttacked(state, from, enemy)) {
          const tryCastle = (side) => {
            const allowed = piece.color === "w" ? side === "K" ? state.castling.wK : state.castling.wQ : side === "K" ? state.castling.bK : state.castling.bQ;
            if (!allowed) return;
            const rookFile = piece.color === "w" ? side === "K" ? state.castling.wKRookFile : state.castling.wQRookFile : side === "K" ? state.castling.bKRookFile : state.castling.bQRookFile;
            const rook = state.board[homeRank][rookFile];
            if (!rook || rook.color !== piece.color || rook.type !== "r" || rook.hasMoved) return;
            const kingDest = side === "K" ? 6 : 2;
            const rookDest = side === "K" ? 5 : 3;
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
              to: { rank: homeRank, file: state.mode === "chess960" ? rookFile : kingDest },
              isCastle: side
            });
          };
          tryCastle("K");
          tryCastle("Q");
        }
      }
      break;
  }
  return actions;
}
function isSquareAttacked(state, target, byColor) {
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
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
function isInCheck(state, color) {
  if (state.mode === "antichess") return false;
  if (state.mode === "horde" && color === "w") return false;
  const kingPos = findKing(state.board, color);
  if (!kingPos) return false;
  if (state.mode === "atomic") {
    const enemyKing = findKing(state.board, enemyOf(color));
    if (enemyKing && Math.abs(enemyKing.rank - kingPos.rank) <= 1 && Math.abs(enemyKing.file - kingPos.file) <= 1) {
      return false;
    }
  }
  return isSquareAttacked(state, kingPos, enemyOf(color));
}
function getBlastSquares(center, size) {
  const half = Math.floor(size / 2);
  const res = [];
  for (let dr = -half; dr <= half; dr++) {
    for (let df = -half; df <= half; df++) {
      const r = center.rank + dr;
      const f = center.file + df;
      if (inBounds(r, f)) res.push({ rank: r, file: f });
    }
  }
  return res;
}
function getPatternSquares(center, size, pattern = "square", origin) {
  const clampedSize = Math.min(15, Math.max(1, Math.round(size || 3)));
  const half = Math.floor(clampedSize / 2);
  const res = [];
  if (pattern === "line" && origin) {
    const dr = Math.sign(center.rank - origin.rank);
    const df = Math.sign(center.file - origin.file);
    if (dr !== 0 || df !== 0) {
      for (let i = 1; i <= clampedSize; i++) {
        const r = origin.rank + dr * i;
        const f = origin.file + df * i;
        if (!inBounds(r, f)) break;
        res.push({ rank: r, file: f });
      }
      return res;
    }
  }
  for (let dr = -half; dr <= half; dr++) {
    for (let df = -half; df <= half; df++) {
      const r = center.rank + dr;
      const f = center.file + df;
      if (!inBounds(r, f)) continue;
      if (pattern === "cross" && dr !== 0 && df !== 0) continue;
      if (pattern === "checker" && Math.abs(dr + df) % 2 !== 0) continue;
      if (pattern === "ring" && Math.max(Math.abs(dr), Math.abs(df)) !== half) continue;
      res.push({ rank: r, file: f });
    }
  }
  return res;
}
function paintSquaresOnBoard(state, squares, ability, ownerColor, fallbackColor, defaultDuration) {
  const color = normalizeHexColor(ability.tileColor, fallbackColor);
  const duration = ability.tileDuration !== void 0 && Number.isFinite(ability.tileDuration) ? Math.max(0, Math.min(40, Math.round(ability.tileDuration))) : defaultDuration;
  const label = (ability.tileLabel || ability.name || "").trim().slice(0, 28) || void 0;
  const kind = ability.tileKind ?? (ability.type === "freeze" ? "freeze" : ability.type === "area_blast" || ability.type === "line_laser" || ability.type === "global_strike" ? "scorch" : ability.type === "aura_buff" ? "buff" : "paint");
  state.tileEffects = state.tileEffects ?? {};
  for (const sq of squares) {
    if (!inBounds(sq.rank, sq.file)) continue;
    const entry = {
      color,
      label,
      kind,
      turnsRemaining: duration,
      sourceColor: ownerColor,
      damageEnemies: Boolean(ability.damageEnemiesOnTile)
    };
    state.tileEffects[`${sq.rank},${sq.file}`] = entry;
  }
}
function previewAbilityTargets(state, piecePos, ability) {
  const piece = state.board[piecePos.rank][piecePos.file];
  if (!piece || piece.color !== state.turn || piece.frozenTurns > 0) return [];
  if (ability.trigger !== "activated") return [];
  if (!canUseAbility(piece, ability)) return [];
  const maxRange = ability.range && ability.range > 0 ? ability.range : 8;
  const targets = [];
  if (ability.type === "area_blast" || ability.type === "freeze" || ability.type === "push_pull" || ability.type === "paint_tiles") {
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const dist = Math.max(Math.abs(r - piecePos.rank), Math.abs(f - piecePos.file));
        if (dist <= maxRange) targets.push({ rank: r, file: f });
      }
    }
  } else if (ability.type === "line_laser") {
    const dirs = ability.direction === "orthogonal" ? ORTHO_DIRS : ability.direction === "diagonal" ? DIAG_DIRS : ability.direction === "forward" ? [[piece.color === "w" ? 1 : -1, 0]] : ALL_DIRS;
    for (const [dr, df] of dirs) {
      const r = piecePos.rank + dr;
      const f = piecePos.file + df;
      if (inBounds(r, f)) targets.push({ rank: r, file: f });
    }
  } else if (ability.type === "teleport") {
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        if (r === piecePos.rank && f === piecePos.file) continue;
        const dist = Math.max(Math.abs(r - piecePos.rank), Math.abs(f - piecePos.file));
        if (dist > maxRange) continue;
        const occ = state.board[r][f];
        if (!occ || occ.color !== piece.color && !occ.immortal && (ability.canKillKing || occ.type !== "k")) {
          targets.push({ rank: r, file: f });
        }
      }
    }
  } else if (ability.type === "convert" || ability.type === "global_strike" || ability.type === "chain_lightning") {
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const occ = state.board[r][f];
        if (!occ || occ.color === piece.color || occ.immortal) continue;
        if (!ability.canKillKing && occ.type === "k") continue;
        const dist = Math.max(Math.abs(r - piecePos.rank), Math.abs(f - piecePos.file));
        if (ability.type === "global_strike" || dist <= maxRange) {
          targets.push({ rank: r, file: f });
        }
      }
    }
  } else if (ability.type === "swap") {
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        if (r === piecePos.rank && f === piecePos.file) continue;
        const occ = state.board[r][f];
        if (!occ) continue;
        if (!ability.affectsAllies && occ.color === piece.color) continue;
        if (occ.type === "k" && !ability.canKillKing) continue;
        const dist = Math.max(Math.abs(r - piecePos.rank), Math.abs(f - piecePos.file));
        if (dist <= maxRange) targets.push({ rank: r, file: f });
      }
    }
  } else if (ability.type === "summon" || ability.type === "revive") {
    if (ability.type === "revive" && state.capturedHistory[piece.color].length === 0) return [];
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        if (state.board[r][f]) continue;
        const dist = Math.max(Math.abs(r - piecePos.rank), Math.abs(f - piecePos.file));
        if (dist <= maxRange) targets.push({ rank: r, file: f });
      }
    }
  } else if (ability.type === "shield" || ability.type === "extra_turn" || ability.type === "immortal" || ability.type === "aura_buff" || ability.type === "invisible") {
    targets.push({ ...piecePos });
  }
  return targets;
}
function canUseAbility(piece, ability) {
  if (piece.frozenTurns > 0) return false;
  const cd = piece.abilityCooldowns?.[ability.id] ?? 0;
  if (cd > 0) return false;
  const uses = piece.abilityUses?.[ability.id] ?? 0;
  if (ability.maxUses && ability.maxUses > 0 && uses >= ability.maxUses) return false;
  return true;
}
function getLegalMoves(state, from) {
  if (state.status !== "active") return [];
  const allPseudo = [];
  if (from) {
    const p = state.board[from.rank][from.file];
    if (!p || p.color !== state.turn) return [];
    allPseudo.push(...getPseudoMovesForPiece(state, from, false));
  } else {
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = state.board[r][f];
        if (!p || p.color !== state.turn) continue;
        allPseudo.push(...getPseudoMovesForPiece(state, { rank: r, file: f }, false));
      }
    }
  }
  let legal = allPseudo.filter((action) => {
    const mover = state.board[action.from.rank][action.from.file];
    if (!mover) return false;
    if (state.mode === "antichess") return true;
    if (state.mode === "horde" && state.turn === "w") return true;
    const sim = cloneState(state);
    applyMoveCore(sim, action, false);
    if (state.mode === "atomic") {
      const myKing2 = findKing(sim.board, state.turn);
      if (!myKing2) return false;
      const theirKing = findKing(sim.board, enemyOf(state.turn));
      if (!theirKing) return true;
      return !isInCheck(sim, state.turn);
    }
    if (state.mode === "racingKings") {
      if (isInCheck(sim, state.turn)) return false;
      if (isInCheck(sim, enemyOf(state.turn))) return false;
      return true;
    }
    const myKing = findKing(sim.board, state.turn);
    if (!myKing) return true;
    if (mover.customId && sim.customPieces[mover.customId]?.movement.ignoreCheck) {
      return true;
    }
    return !isInCheck(sim, state.turn);
  });
  if (state.mode === "antichess") {
    if (from) {
      let hasGlobalCapture = false;
      for (let r = 0; r < 8 && !hasGlobalCapture; r++) {
        for (let f = 0; f < 8 && !hasGlobalCapture; f++) {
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
function getLegalDrops(state, pieceType) {
  if (state.mode !== "crazyhouse" || state.status !== "active") return [];
  if (!state.pocket[state.turn].includes(pieceType)) return [];
  const drops = [];
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      if (state.board[r][f] !== null) continue;
      if (pieceType === "p" && (r === 0 || r === 7)) continue;
      const sim = cloneState(state);
      sim.board[r][f] = createStandardPiece(pieceType, state.turn);
      if (!isInCheck(sim, state.turn)) {
        drops.push({ rank: r, file: f });
      }
    }
  }
  return drops;
}
function destroyPiece(state, pos, options) {
  const target = state.board[pos.rank][pos.file];
  if (!target) return null;
  if (target.immortal) {
    options.effects.push({
      id: nextId("fx"),
      kind: "shield",
      color: "#F59E0B",
      squares: [pos],
      label: "IMMUNE",
      createdAt: Date.now()
    });
    return null;
  }
  if (target.type === "k" && !target.customId && options.canKillKing === false) {
    return null;
  }
  if (target.shields > 0) {
    target.shields -= 1;
    options.effects.push({
      id: nextId("fx"),
      kind: "shield",
      color: "#38BDF8",
      squares: [pos],
      label: "SHIELD BLOCK",
      createdAt: Date.now()
    });
    return null;
  }
  state.board[pos.rank][pos.file] = null;
  state.capturedHistory[target.color].push({ type: target.type, customId: target.customId });
  if (state.mode === "crazyhouse" && !target.customId && target.type !== "k") {
    const reverted = target.promoted ? "p" : target.type;
    state.pocket[enemyOf(target.color)].push(reverted);
  }
  if (options.triggerDeath !== false && target.customId) {
    const def = state.customPieces[target.customId];
    if (def) {
      for (const ab of def.abilities) {
        if (ab.trigger === "on_death") {
          executeAbilityEffect(state, target, def, pos, ab, pos, options.effects);
        }
      }
    }
  }
  return target;
}
function executeAbilityEffect(state, piece, def, piecePos, ability, targetPos, effects) {
  const center = targetPos ?? piecePos;
  const enemy = enemyOf(piece.color);
  const vfxColor = ability.vfxColor || "#D4A04B";
  let tag;
  switch (ability.type) {
    case "area_blast": {
      const size = ability.size ?? 3;
      const squares = getPatternSquares(center, size, ability.tilePattern ?? "square", piecePos);
      let kills = 0;
      effects.push({
        id: nextId("fx"),
        kind: "blast",
        color: vfxColor,
        center,
        squares,
        label: `${ability.name.toUpperCase()} (${size}\xD7${size})`,
        createdAt: Date.now()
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
          triggerDeath: !(sq.rank === piecePos.rank && sq.file === piecePos.file)
        });
        if (killed) kills++;
      }
      if (ability.tileColor) {
        paintSquaresOnBoard(state, squares, ability, piece.color, vfxColor, 3);
      }
      tag = `${size}\xD7${size} BLAST (${kills})`;
      break;
    }
    case "line_laser": {
      const dr = Math.sign(center.rank - piecePos.rank);
      const df = Math.sign(center.file - piecePos.file);
      const dirs = dr === 0 && df === 0 ? [[piece.color === "w" ? 1 : -1, 0]] : [[dr, df]];
      const maxLen = ability.range && ability.range > 0 ? ability.range : 8;
      const beamSquares = [];
      let kills = 0;
      for (const [drr, dff] of dirs) {
        for (let i = 1; i <= maxLen; i++) {
          const r = piecePos.rank + drr * i;
          const f = piecePos.file + dff * i;
          if (!inBounds(r, f)) break;
          const sq = { rank: r, file: f };
          beamSquares.push(sq);
          const occ = state.board[r][f];
          if (!occ) continue;
          if (occ.color === piece.color && !ability.affectsAllies) continue;
          const killed = destroyPiece(state, sq, {
            byBlast: true,
            canKillKing: Boolean(ability.canKillKing),
            effects
          });
          if (killed) kills++;
        }
      }
      effects.push({
        id: nextId("fx"),
        kind: "laser",
        color: vfxColor,
        from: piecePos,
        to: beamSquares[beamSquares.length - 1] ?? center,
        squares: beamSquares,
        label: `BEAM (${kills})`,
        createdAt: Date.now()
      });
      if (ability.tileColor && beamSquares.length > 0) {
        paintSquaresOnBoard(state, beamSquares, ability, piece.color, vfxColor, 2);
      }
      tag = `BEAM (${kills})`;
      break;
    }
    case "teleport": {
      if (!inBounds(center.rank, center.file)) break;
      if (center.rank === piecePos.rank && center.file === piecePos.file) break;
      const occ = state.board[center.rank][center.file];
      if (occ && occ.color === piece.color) break;
      if (occ) {
        const killed = destroyPiece(state, center, {
          canKillKing: Boolean(ability.canKillKing),
          effects
        });
        if (!killed && state.board[center.rank][center.file]) break;
      }
      state.board[piecePos.rank][piecePos.file] = null;
      state.board[center.rank][center.file] = piece;
      piece.hasMoved = true;
      effects.push({
        id: nextId("fx"),
        kind: "teleport",
        color: vfxColor,
        from: piecePos,
        to: center,
        squares: [piecePos, center],
        label: "WARP",
        createdAt: Date.now()
      });
      tag = `WARP ${toAlgebraic(center)}`;
      break;
    }
    case "convert": {
      const occ = state.board[center.rank][center.file];
      if (occ && occ.color === enemy && (ability.canKillKing || occ.type !== "k") && !occ.immortal) {
        occ.color = piece.color;
        effects.push({
          id: nextId("fx"),
          kind: "convert",
          color: vfxColor,
          squares: [center],
          label: "CONVERTED",
          createdAt: Date.now()
        });
        tag = `CONVERT ${toAlgebraic(center)}`;
      }
      break;
    }
    case "freeze": {
      const size = ability.size ?? 3;
      const turns = ability.power ?? 1;
      const squares = getPatternSquares(center, size, ability.tilePattern ?? "square", piecePos);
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
        paintSquaresOnBoard(state, squares, ability, piece.color, "#38BDF8", turns);
      }
      if (count > 0 || ability.trigger === "activated") {
        effects.push({
          id: nextId("fx"),
          kind: "freeze",
          color: vfxColor,
          center,
          squares,
          label: `FROZE ${count}`,
          createdAt: Date.now()
        });
        tag = `FREEZE (${count})`;
      }
      break;
    }
    case "shield": {
      const amt = ability.power ?? 1;
      piece.shields += amt;
      effects.push({
        id: nextId("fx"),
        kind: "shield",
        color: vfxColor,
        squares: [piecePos],
        label: `+${amt} SHIELD`,
        createdAt: Date.now()
      });
      tag = `SHIELD +${amt}`;
      break;
    }
    case "extra_turn": {
      const bonus = ability.power ?? 1;
      state.extraTurns += bonus;
      effects.push({
        id: nextId("fx"),
        kind: "banner",
        color: vfxColor,
        squares: [piecePos],
        label: "EXTRA TURN",
        createdAt: Date.now()
      });
      tag = "EXTRA TURN";
      break;
    }
    case "summon": {
      const sType = ability.summonType ?? "p";
      const maxSpawns = Math.max(1, ability.power ?? 1);
      const spawned = [];
      const trySpawn = (sq) => {
        if (!inBounds(sq.rank, sq.file) || state.board[sq.rank][sq.file]) return false;
        state.board[sq.rank][sq.file] = sType === "self" ? createCustomBoardPiece(def, piece.color) : createStandardPiece(sType, piece.color);
        spawned.push(sq);
        return true;
      };
      if (targetPos && !state.board[targetPos.rank][targetPos.file]) {
        trySpawn(targetPos);
      }
      if (spawned.length < maxSpawns) {
        const ring = getBlastSquares(center, 3);
        for (const sq of ring) {
          if (spawned.length >= maxSpawns) break;
          trySpawn(sq);
        }
      }
      if (spawned.length > 0) {
        effects.push({
          id: nextId("fx"),
          kind: "summon",
          color: vfxColor,
          squares: spawned,
          label: `SUMMONED ${spawned.length}`,
          createdAt: Date.now()
        });
        tag = `SUMMON (${spawned.length})`;
      }
      break;
    }
    case "revive": {
      const fallen = state.capturedHistory[piece.color];
      if (fallen.length === 0) break;
      const valOrder = { q: 9, r: 5, b: 3, n: 3, p: 1, k: 100 };
      let bestIdx = 0;
      let bestVal = -1;
      for (let i = 0; i < fallen.length; i++) {
        const f = fallen[i];
        const v = f.customId ? state.customPieces[f.customId]?.materialValue ?? 12 : valOrder[f.type];
        if (v > bestVal) {
          bestVal = v;
          bestIdx = i;
        }
      }
      const chosen = fallen[bestIdx];
      let dest = null;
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
        const revived = chosen.customId && state.customPieces[chosen.customId] ? createCustomBoardPiece(state.customPieces[chosen.customId], piece.color) : createStandardPiece(chosen.type, piece.color);
        state.board[dest.rank][dest.file] = revived;
        effects.push({
          id: nextId("fx"),
          kind: "revive",
          color: vfxColor,
          squares: [dest],
          label: "REVIVED",
          createdAt: Date.now()
        });
        tag = `REVIVE ${toAlgebraic(dest)}`;
      }
      break;
    }
    case "swap": {
      const occ = state.board[center.rank][center.file];
      if (!occ) break;
      if (occ.type === "k" && !ability.canKillKing) break;
      state.board[center.rank][center.file] = piece;
      state.board[piecePos.rank][piecePos.file] = occ;
      effects.push({
        id: nextId("fx"),
        kind: "swap",
        color: vfxColor,
        from: piecePos,
        to: center,
        squares: [piecePos, center],
        label: "SWAP",
        createdAt: Date.now()
      });
      tag = `SWAP ${toAlgebraic(center)}`;
      break;
    }
    case "chain_lightning": {
      const bounces = Math.max(1, ability.power ?? 3);
      const hitSquares = [];
      let cursor = center;
      const visited = /* @__PURE__ */ new Set();
      let kills = 0;
      for (let i = 0; i < bounces; i++) {
        let bestSq = null;
        let bestDist = 99;
        for (let r = 0; r < 8; r++) {
          for (let f = 0; f < 8; f++) {
            const k = `${r},${f}`;
            if (visited.has(k)) continue;
            const occ = state.board[r][f];
            if (!occ || occ.color !== enemy) continue;
            if (!ability.canKillKing && occ.type === "k") continue;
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
          effects
        });
        if (killed) kills++;
        cursor = bestSq;
      }
      if (hitSquares.length > 0) {
        effects.push({
          id: nextId("fx"),
          kind: "lightning",
          color: vfxColor,
          from: piecePos,
          squares: hitSquares,
          label: `CHAIN (${kills})`,
          createdAt: Date.now()
        });
        tag = `CHAIN (${kills})`;
      }
      break;
    }
    case "global_strike": {
      const occ = state.board[center.rank][center.file];
      if (!occ) break;
      const killed = destroyPiece(state, center, {
        byBlast: true,
        canKillKing: Boolean(ability.canKillKing),
        effects
      });
      effects.push({
        id: nextId("fx"),
        kind: "blast",
        color: vfxColor,
        center,
        squares: [center],
        label: killed ? "STRIKE" : "BLOCKED",
        createdAt: Date.now()
      });
      tag = `STRIKE ${toAlgebraic(center)}`;
      break;
    }
    case "push_pull": {
      const mode = ability.pushMode ?? "push";
      const squares = getBlastSquares(center, ability.size ?? 3);
      const affected = [];
      for (const sq of squares) {
        if (sq.rank === center.rank && sq.file === center.file) continue;
        const occ = state.board[sq.rank][sq.file];
        if (!occ) continue;
        if (occ.color === piece.color && !ability.affectsAllies) continue;
        const dr = Math.sign(sq.rank - center.rank);
        const df = Math.sign(sq.file - center.file);
        const stepR = mode === "push" ? sq.rank + dr : sq.rank - dr;
        const stepF = mode === "push" ? sq.file + df : sq.file - df;
        if (inBounds(stepR, stepF) && !state.board[stepR][stepF]) {
          state.board[stepR][stepF] = occ;
          state.board[sq.rank][sq.file] = null;
          affected.push({ rank: stepR, file: stepF });
        }
      }
      effects.push({
        id: nextId("fx"),
        kind: "push",
        color: vfxColor,
        center,
        squares: affected.length > 0 ? affected : squares,
        label: mode === "push" ? "SHOCKWAVE" : "VORTEX PULL",
        createdAt: Date.now()
      });
      tag = mode === "push" ? "PUSH" : "PULL";
      break;
    }
    case "immortal": {
      piece.immortal = true;
      effects.push({
        id: nextId("fx"),
        kind: "shield",
        color: vfxColor,
        squares: [piecePos],
        label: "IMMORTAL",
        createdAt: Date.now()
      });
      tag = "IMMORTAL";
      break;
    }
    case "invisible": {
      const turns = ability.power && ability.power > 0 ? Math.min(40, Math.round(ability.power)) : 5;
      piece.invisibleTurns = Math.max(piece.invisibleTurns ?? 0, turns);
      effects.push({
        id: nextId("fx"),
        kind: "banner",
        color: vfxColor || "#A855F7",
        squares: [piecePos],
        label: `STEALTH (${turns}t)`,
        createdAt: Date.now()
      });
      tag = `STEALTH (${turns}t)`;
      break;
    }
    case "aura_buff": {
      const size = ability.size ?? 3;
      const squares = getPatternSquares(piecePos, size, ability.tilePattern ?? "square", piecePos);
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
        id: nextId("fx"),
        kind: "shield",
        color: vfxColor,
        squares,
        label: `AURA (+${buffed})`,
        createdAt: Date.now()
      });
      tag = `AURA (${buffed})`;
      break;
    }
    case "paint_tiles": {
      const pattern = ability.tilePattern ?? "square";
      const size = pattern === "line" ? ability.range ?? 8 : ability.size ?? 3;
      const squares = getPatternSquares(center, size, pattern, piecePos);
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
            effects
          });
          if (killed) hazardsHit++;
        }
      }
      effects.push({
        id: nextId("fx"),
        kind: "banner",
        color,
        squares,
        label: ability.tileLabel ? `${ability.tileLabel.toUpperCase()} (${squares.length})` : `PAINTED (${squares.length})`,
        createdAt: Date.now()
      });
      tag = hazardsHit > 0 ? `TILES (${hazardsHit})` : `TILES (${squares.length})`;
      break;
    }
    case "win_on_reach": {
      const goal = piece.color === "w" ? (ability.targetRank ?? 8) - 1 : 8 - (ability.targetRank ?? 8);
      if (piecePos.rank === goal) {
        state.status = "victory";
        state.winner = piece.color;
        state.endReason = `${def.name} reached rank ${ability.targetRank ?? 8}!`;
        tag = "VICTORY";
      }
      break;
    }
  }
  if (ability.tileColor && ability.type !== "area_blast" && ability.type !== "line_laser" && ability.type !== "freeze" && ability.type !== "aura_buff" && ability.type !== "paint_tiles") {
    const fallbackSquares = ability.type === "push_pull" ? getPatternSquares(center, ability.size ?? 3, ability.tilePattern ?? "square", piecePos) : [center];
    paintSquaresOnBoard(state, fallbackSquares, ability, piece.color, vfxColor, 3);
  }
  return tag;
}
function tickCooldownsAndFreeze(state, finishingColor) {
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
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
        p.invisibleTurns = Math.max(0, p.invisibleTurns - 1);
      }
    }
  }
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
function applyMoveCore(state, action, runEffects) {
  const effects = [];
  const piece = state.board[action.from.rank][action.from.file];
  if (!piece) return { effects, notation: "" };
  const pieceName = getPieceDisplayName(piece, state.customPieces);
  const symbol = getPieceSymbol(piece, state.customPieces);
  let captured = null;
  let specialTag;
  if (action.isCastle) {
    const homeRank = piece.color === "w" ? 0 : 7;
    const rookFile = piece.color === "w" ? action.isCastle === "K" ? state.castling.wKRookFile : state.castling.wQRookFile : action.isCastle === "K" ? state.castling.bKRookFile : state.castling.bQRookFile;
    const rook = state.board[homeRank][rookFile];
    const kingDest = action.isCastle === "K" ? 6 : 2;
    const rookDest = action.isCastle === "K" ? 5 : 3;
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
    if (piece.color === "w") state.castling.wK = state.castling.wQ = false;
    else state.castling.bK = state.castling.bQ = false;
    state.lastMove = { from: action.from, to: { rank: homeRank, file: kingDest } };
    return { effects, notation: action.isCastle === "K" ? "O-O" : "O-O-O", specialTag: "CASTLE" };
  }
  const captureSquare = action.isEnPassant ? { rank: action.from.rank, file: action.to.file } : action.to;
  const targetPiece = state.board[captureSquare.rank][captureSquare.file];
  if (targetPiece && targetPiece.color !== piece.color) {
    if (targetPiece.shields > 0) {
      targetPiece.shields -= 1;
      if (runEffects) {
        effects.push({
          id: nextId("fx"),
          kind: "shield",
          color: "#38BDF8",
          squares: [captureSquare],
          label: "SHIELD BLOCK",
          createdAt: Date.now()
        });
      }
      specialTag = "BLOCKED";
      state.enPassant = null;
      state.halfMoveClock += 1;
      state.lastMove = { from: action.from, to: action.to };
      return { captured: null, specialTag, effects, notation: `${symbol}${toAlgebraic(action.from)}x${toAlgebraic(action.to)} (Blocked)` };
    }
    captured = destroyPiece(state, captureSquare, {
      canKillKing: true,
      effects,
      triggerDeath: runEffects
    });
  }
  state.board[action.from.rank][action.from.file] = null;
  let destPos = { ...action.to };
  if (state.mode === "atomic" && captured) {
    const blastSquares = getBlastSquares(destPos, 3);
    if (runEffects) {
      effects.push({
        id: nextId("fx"),
        kind: "blast",
        color: "#F97316",
        center: destPos,
        squares: blastSquares,
        label: "ATOMIC BLAST",
        createdAt: Date.now()
      });
    }
    for (const sq of blastSquares) {
      const occ = state.board[sq.rank][sq.file];
      if (!occ) continue;
      if (occ.type === "p" && !occ.customId) continue;
      state.board[sq.rank][sq.file] = null;
      state.capturedHistory[occ.color].push({ type: occ.type, customId: occ.customId });
    }
    state.capturedHistory[piece.color].push({ type: piece.type, customId: piece.customId });
    specialTag = "ATOMIC";
  } else {
    state.board[destPos.rank][destPos.file] = piece;
    piece.hasMoved = true;
    const promoRank = piece.color === "w" ? 7 : 0;
    if (piece.type === "p" && !piece.customId && destPos.rank === promoRank) {
      const chosenPromo = action.promotion && (state.mode === "antichess" || action.promotion !== "k") ? action.promotion : "q";
      piece.type = chosenPromo;
      piece.promoted = true;
      specialTag = `=${chosenPromo.toUpperCase()}`;
    }
  }
  if (piece.type === "p" && !piece.customId && Math.abs(action.to.rank - action.from.rank) === 2) {
    state.enPassant = {
      rank: (action.to.rank + action.from.rank) / 2,
      file: action.from.file
    };
  } else {
    state.enPassant = null;
  }
  if (piece.type === "k" && !piece.customId) {
    if (piece.color === "w") state.castling.wK = state.castling.wQ = false;
    else state.castling.bK = state.castling.bQ = false;
  }
  if (action.from.rank === 0 && action.from.file === state.castling.wQRookFile) state.castling.wQ = false;
  if (action.from.rank === 0 && action.from.file === state.castling.wKRookFile) state.castling.wK = false;
  if (action.from.rank === 7 && action.from.file === state.castling.bQRookFile) state.castling.bQ = false;
  if (action.from.rank === 7 && action.from.file === state.castling.bKRookFile) state.castling.bK = false;
  if (action.to.rank === 0 && action.to.file === state.castling.wQRookFile) state.castling.wQ = false;
  if (action.to.rank === 0 && action.to.file === state.castling.wKRookFile) state.castling.wK = false;
  if (action.to.rank === 7 && action.to.file === state.castling.bQRookFile) state.castling.bQ = false;
  if (action.to.rank === 7 && action.to.file === state.castling.bKRookFile) state.castling.bK = false;
  if (captured || piece.type === "p" && !piece.customId) state.halfMoveClock = 0;
  else state.halfMoveClock += 1;
  if (runEffects && state.tileEffects && state.board[destPos.rank][destPos.file] === piece) {
    const destTile = state.tileEffects[`${destPos.rank},${destPos.file}`];
    if (destTile?.damageEnemies && destTile.sourceColor && destTile.sourceColor !== piece.color) {
      const killed = destroyPiece(state, destPos, {
        byBlast: true,
        canKillKing: true,
        effects
      });
      if (killed) {
        specialTag = destTile.label ? `${destTile.label.toUpperCase()} KO` : "HAZARD KO";
      }
    }
  }
  if (runEffects && piece.customId && state.board[destPos.rank][destPos.file] === piece) {
    const def = state.customPieces[piece.customId];
    if (def) {
      if (action.isAbilityTeleport) {
        effects.push({
          id: nextId("fx"),
          kind: "teleport",
          color: "#38BDF8",
          from: action.from,
          to: destPos,
          squares: [action.from, destPos],
          label: "WARP",
          createdAt: Date.now()
        });
      }
      for (const ab of def.abilities) {
        if (!canUseAbility(piece, ab)) continue;
        const shouldFire = ab.trigger === "on_move" || ab.trigger === "on_capture" && Boolean(captured) || ab.trigger === "passive" && ab.type === "win_on_reach";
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
  const captureChar = captured ? "x" : "";
  const fromPrefix = piece.type === "p" && !piece.customId && captured ? FILES[action.from.file] : symbol;
  const promoSuffix = specialTag && specialTag.startsWith("=") ? specialTag : "";
  const notation = `${fromPrefix}${captureChar}${toAlgebraic(action.to)}${promoSuffix}`;
  void pieceName;
  return { captured, specialTag, effects, notation };
}
function countPieces(board, color) {
  let n = 0;
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      if (board[r][f]?.color === color) n++;
    }
  }
  return n;
}
function hasInsufficientMaterial(state) {
  if (state.mode !== "standard" && state.mode !== "chess960") return false;
  const pieces = [];
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = state.board[r][f];
      if (p) pieces.push(p);
    }
  }
  if (pieces.length === 2) return true;
  if (pieces.length === 3) {
    return pieces.some((p) => p.type === "b" || p.type === "n");
  }
  return false;
}
function evaluateEndConditions(state, moverColor) {
  if (state.status !== "active") return;
  const opp = enemyOf(moverColor);
  const wKing = findKing(state.board, "w");
  const bKing = findKing(state.board, "b");
  if (state.mode === "custom" || state.mode === "atomic") {
    if (!bKing && !wKing) {
      state.status = "draw";
      state.winner = "draw";
      state.endReason = "Both kings were annihilated simultaneously!";
      return;
    }
    if (!bKing) {
      state.status = "victory";
      state.winner = "w";
      state.endReason = state.mode === "atomic" ? "Black king exploded!" : "Black king was eliminated!";
      return;
    }
    if (!wKing) {
      state.status = "victory";
      state.winner = "b";
      state.endReason = state.mode === "atomic" ? "White king exploded!" : "White king was eliminated!";
      return;
    }
  }
  if (state.mode === "horde" && countPieces(state.board, "w") === 0) {
    state.status = "victory";
    state.winner = "b";
    state.endReason = "All Horde pawns eliminated!";
    return;
  }
  if (state.mode === "antichess") {
    if (countPieces(state.board, moverColor) === 0) {
      state.status = "victory";
      state.winner = moverColor;
      state.endReason = `${moverColor === "w" ? "White" : "Black"} lost all pieces!`;
      return;
    }
    if (countPieces(state.board, opp) === 0) {
      state.status = "victory";
      state.winner = opp;
      state.endReason = `${opp === "w" ? "White" : "Black"} lost all pieces!`;
      return;
    }
  }
  if (state.mode === "koth") {
    const hill = [
      { rank: 3, file: 3 },
      { rank: 3, file: 4 },
      { rank: 4, file: 3 },
      { rank: 4, file: 4 }
    ];
    if (wKing && hill.some((h) => h.rank === wKing.rank && h.file === wKing.file)) {
      state.status = "victory";
      state.winner = "w";
      state.endReason = "White king claimed the center hill!";
      return;
    }
    if (bKing && hill.some((h) => h.rank === bKing.rank && h.file === bKing.file)) {
      state.status = "victory";
      state.winner = "b";
      state.endReason = "Black king claimed the center hill!";
      return;
    }
  }
  if (state.mode === "racingKings") {
    const wFinished = wKing?.rank === 7;
    const bFinished = bKing?.rank === 7;
    if (moverColor === "w" && wFinished && !bFinished) {
      state.racingWhiteFinished = true;
    } else if (moverColor === "b") {
      if (state.racingWhiteFinished && bFinished) {
        state.status = "draw";
        state.winner = "draw";
        state.endReason = "Both kings crossed rank 8 on the same turn!";
        return;
      }
      if (state.racingWhiteFinished && !bFinished) {
        state.status = "victory";
        state.winner = "w";
        state.endReason = "White king won the race to rank 8!";
        return;
      }
      if (bFinished) {
        state.status = "victory";
        state.winner = "b";
        state.endReason = "Black king won the race to rank 8!";
        return;
      }
    }
  }
  if (state.mode === "threeCheck" && isInCheck(state, opp)) {
    state.checksDelivered[moverColor] += 1;
    if (state.checksDelivered[moverColor] >= 3) {
      state.status = "victory";
      state.winner = moverColor;
      state.endReason = `${moverColor === "w" ? "White" : "Black"} delivered 3 checks!`;
      return;
    }
  }
  const nextMoves = getLegalMoves(state);
  const hasAnyDrop = state.mode === "crazyhouse" && state.pocket[state.turn].some((pt) => getLegalDrops(state, pt).length > 0);
  if (nextMoves.length === 0 && !hasAnyDrop) {
    if (state.mode === "antichess") {
      state.status = "victory";
      state.winner = state.turn;
      state.endReason = `${state.turn === "w" ? "White" : "Black"} has no legal moves and wins!`;
      return;
    }
    if (isInCheck(state, state.turn)) {
      state.status = "checkmate";
      state.winner = enemyOf(state.turn);
      state.endReason = "Checkmate!";
    } else {
      state.status = "stalemate";
      state.winner = "draw";
      state.endReason = "Stalemate!";
    }
    return;
  }
  if (state.halfMoveClock >= 100) {
    state.status = "draw";
    state.winner = "draw";
    state.endReason = "Draw by 50-move rule.";
    return;
  }
  if (hasInsufficientMaterial(state)) {
    state.status = "draw";
    state.winner = "draw";
    state.endReason = "Draw by insufficient material.";
    return;
  }
  const key = getPositionKey(state);
  state.positionCounts = state.positionCounts ?? {};
  state.positionCounts[key] = (state.positionCounts[key] ?? 0) + 1;
  if (state.positionCounts[key] >= 3) {
    state.status = "draw";
    state.winner = "draw";
    state.endReason = "Draw by threefold repetition.";
  }
}
function applyMove(state, from, to, promotion) {
  if (state.status !== "active") {
    return { ok: false, state, error: "Game is already over." };
  }
  const legal = getLegalMoves(state, from);
  const match = legal.find(
    (a) => a.to.rank === to.rank && a.to.file === to.file
  );
  if (!match) {
    return { ok: false, state, error: "Illegal move." };
  }
  const moverColor = state.turn;
  const next = cloneState(state);
  const movingPiece = next.board[from.rank][from.file];
  const pieceName = movingPiece ? getPieceDisplayName(movingPiece, next.customPieces) : "Piece";
  const targetBefore = next.board[to.rank][to.file];
  const capturedName = targetBefore ? getPieceDisplayName(targetBefore, next.customPieces) : void 0;
  const action = { ...match, promotion: promotion ?? match.promotion };
  const result = applyMoveCore(next, action, true);
  next.effects = result.effects;
  if (next.extraTurns > 0) {
    next.extraTurns -= 1;
  } else {
    tickCooldownsAndFreeze(next, moverColor);
    next.turn = enemyOf(moverColor);
    if (moverColor === "b") next.fullMoveNumber += 1;
  }
  const checkSuffix = next.status === "active" && isInCheck(next, next.turn) ? "+" : "";
  next.history.push({
    ply: next.history.length + 1,
    color: moverColor,
    notation: result.notation + checkSuffix,
    from: toAlgebraic(from),
    to: toAlgebraic(to),
    pieceName,
    capturedName,
    specialTag: result.specialTag
  });
  evaluateEndConditions(next, moverColor);
  if (next.status === "checkmate" && next.history.length > 0) {
    const last = next.history[next.history.length - 1];
    last.notation = last.notation.replace(/\+$/, "") + "#";
  }
  return { ok: true, state: next };
}
function applyDrop(state, pieceType, to) {
  if (state.mode !== "crazyhouse" || state.status !== "active") {
    return { ok: false, state, error: "Drops are only allowed in Crazyhouse." };
  }
  const legal = getLegalDrops(state, pieceType);
  if (!legal.some((s) => s.rank === to.rank && s.file === to.file)) {
    return { ok: false, state, error: "Illegal drop square." };
  }
  const moverColor = state.turn;
  const next = cloneState(state);
  const idx = next.pocket[moverColor].indexOf(pieceType);
  if (idx < 0) return { ok: false, state, error: "Piece not in pocket." };
  next.pocket[moverColor].splice(idx, 1);
  next.board[to.rank][to.file] = createStandardPiece(pieceType, moverColor);
  next.enPassant = null;
  next.halfMoveClock = 0;
  next.lastMove = { from: to, to };
  next.turn = enemyOf(moverColor);
  if (moverColor === "b") next.fullMoveNumber += 1;
  const checkSuffix = isInCheck(next, next.turn) ? "+" : "";
  next.history.push({
    ply: next.history.length + 1,
    color: moverColor,
    notation: `${pieceType === "p" ? "P" : pieceType.toUpperCase()}@${toAlgebraic(to)}${checkSuffix}`,
    to: toAlgebraic(to),
    pieceName: getPieceDisplayName(next.board[to.rank][to.file], next.customPieces),
    specialTag: "DROP"
  });
  evaluateEndConditions(next, moverColor);
  return { ok: true, state: next };
}
function applyAbility(state, req) {
  if (state.status !== "active") {
    return { ok: false, state, error: "Game is already over." };
  }
  const moverColor = state.turn;
  const next = cloneState(state);
  const piece = next.board[req.piecePos.rank]?.[req.piecePos.file];
  if (!piece || piece.color !== moverColor || !piece.customId) {
    return { ok: false, state, error: "Invalid custom piece." };
  }
  const def = next.customPieces[piece.customId];
  if (!def) return { ok: false, state, error: "Piece definition missing." };
  const ability = def.abilities.find((a) => a.id === req.abilityId);
  if (!ability || ability.trigger !== "activated") {
    return { ok: false, state, error: "Ability is not activated." };
  }
  if (!canUseAbility(piece, ability)) {
    return { ok: false, state, error: "Ability is on cooldown or out of uses." };
  }
  const validTargets = previewAbilityTargets(next, req.piecePos, ability);
  const target = req.target ?? req.piecePos;
  if (!validTargets.some((t) => t.rank === target.rank && t.file === target.file)) {
    return { ok: false, state, error: "Invalid target square for ability." };
  }
  const effects = [];
  const tag = executeAbilityEffect(next, piece, def, req.piecePos, ability, target, effects);
  next.effects = effects;
  if (ability.cooldown && ability.cooldown > 0) {
    piece.abilityCooldowns = piece.abilityCooldowns ?? {};
    piece.abilityCooldowns[ability.id] = ability.cooldown;
  }
  if (ability.maxUses && ability.maxUses > 0) {
    piece.abilityUses = piece.abilityUses ?? {};
    piece.abilityUses[ability.id] = (piece.abilityUses[ability.id] ?? 0) + 1;
  }
  next.lastMove = { from: req.piecePos, to: target };
  if (next.extraTurns > 0) {
    next.extraTurns -= 1;
  } else {
    tickCooldownsAndFreeze(next, moverColor);
    next.turn = enemyOf(moverColor);
    if (moverColor === "b") next.fullMoveNumber += 1;
  }
  next.history.push({
    ply: next.history.length + 1,
    color: moverColor,
    notation: `${def.symbol}! ${ability.name} @ ${toAlgebraic(target)}`,
    from: toAlgebraic(req.piecePos),
    to: toAlgebraic(target),
    pieceName: def.name,
    specialTag: tag ?? ability.name.toUpperCase(),
    abilityName: ability.name
  });
  evaluateEndConditions(next, moverColor);
  return { ok: true, state: next };
}
function parseCustomFEN(fenInput, mode = "custom", customPieces = {}) {
  const trimmed = fenInput.trim();
  if (!trimmed) return { ok: false, error: "FEN string is empty." };
  const parts = trimmed.split(/\s+/);
  const placement = parts[0];
  const turnRaw = parts[1] ?? "w";
  const castleRaw = parts[2] ?? "-";
  const epRaw = parts[3] ?? "-";
  const halfRaw = parts[4] ?? "0";
  const fullRaw = parts[5] ?? "1";
  const ranks = placement.split("/");
  if (ranks.length !== 8) {
    return { ok: false, error: `Expected 8 ranks separated by "/" (got ${ranks.length}).` };
  }
  const board = makeEmptyBoard();
  let hasCustomPieces = false;
  const missingCustomIds = /* @__PURE__ */ new Set();
  const stdMap = { p: "p", n: "n", b: "b", r: "r", q: "q", k: "k" };
  for (let i = 0; i < 8; i++) {
    const rankIdx = 7 - i;
    const rowStr = ranks[i];
    let fileIdx = 0;
    let cursor = 0;
    while (cursor < rowStr.length) {
      if (fileIdx >= 8) {
        return { ok: false, error: `Rank ${rankIdx + 1} has more than 8 squares.` };
      }
      const ch = rowStr[cursor];
      if (ch === "[") {
        const end = rowStr.indexOf("]", cursor);
        if (end < 0) {
          return { ok: false, error: `Unclosed custom piece token on rank ${rankIdx + 1}.` };
        }
        const token = rowStr.slice(cursor + 1, end);
        const colon = token.indexOf(":");
        if (colon < 0) {
          return { ok: false, error: `Invalid custom piece token "[${token}]". Use [W:id] or [B:id].` };
        }
        const cChar = token.slice(0, colon).toUpperCase();
        const customId = token.slice(colon + 1).trim();
        const color = cChar === "B" ? "b" : "w";
        const def = customPieces[customId];
        hasCustomPieces = true;
        if (def) {
          const piece = createCustomBoardPiece(def, color);
          board[rankIdx][fileIdx] = piece;
        } else {
          missingCustomIds.add(customId);
          board[rankIdx][fileIdx] = createStandardPiece("q", color);
        }
        fileIdx += 1;
        cursor = end + 1;
      } else if (ch >= "1" && ch <= "8") {
        fileIdx += parseInt(ch, 10);
        cursor += 1;
      } else {
        const lower = ch.toLowerCase();
        const std = stdMap[lower];
        if (!std) {
          return { ok: false, error: `Unknown character "${ch}" on rank ${rankIdx + 1}.` };
        }
        const color = ch === ch.toUpperCase() ? "w" : "b";
        const piece = createStandardPiece(std, color);
        if (std === "p" && (color === "w" && rankIdx !== 1 || color === "b" && rankIdx !== 6)) {
          piece.hasMoved = true;
        }
        board[rankIdx][fileIdx] = piece;
        fileIdx += 1;
        cursor += 1;
      }
    }
    if (fileIdx !== 8) {
      return { ok: false, error: `Rank ${rankIdx + 1} has ${fileIdx} squares instead of 8.` };
    }
  }
  const turn = turnRaw === "b" ? "b" : "w";
  const castling = {
    wK: castleRaw.includes("K"),
    wQ: castleRaw.includes("Q"),
    bK: castleRaw.includes("k"),
    bQ: castleRaw.includes("q"),
    wKRookFile: 7,
    wQRookFile: 0,
    bKRookFile: 7,
    bQRookFile: 0
  };
  if (board[0][4]?.type !== "k" || board[0][4]?.color !== "w") {
    castling.wK = false;
    castling.wQ = false;
  } else {
    if (board[0][7]?.type !== "r" || board[0][7]?.color !== "w") castling.wK = false;
    if (board[0][0]?.type !== "r" || board[0][0]?.color !== "w") castling.wQ = false;
  }
  if (board[7][4]?.type !== "k" || board[7][4]?.color !== "b") {
    castling.bK = false;
    castling.bQ = false;
  } else {
    if (board[7][7]?.type !== "r" || board[7][7]?.color !== "b") castling.bK = false;
    if (board[7][0]?.type !== "r" || board[7][0]?.color !== "b") castling.bQ = false;
  }
  const ep = epRaw !== "-" ? fromAlgebraic(epRaw) : null;
  const halfMoveClock = Math.max(0, parseInt(halfRaw, 10) || 0);
  const fullMoveNumber = Math.max(1, parseInt(fullRaw, 10) || 1);
  const effectiveMode = hasCustomPieces ? "custom" : mode;
  const state = {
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
    status: "active",
    winner: null,
    extraTurns: 0,
    customPieces: { ...customPieces },
    history: [],
    lastMove: null,
    effects: [],
    positionCounts: {}
  };
  state.positionCounts = { [getPositionKey(state)]: 1 };
  return {
    ok: true,
    state,
    hasCustomPieces,
    missingCustomIds: Array.from(missingCustomIds)
  };
}

// src/shared/starterPieces.ts
function mirrorSquareForBlack(square) {
  const file = square[0];
  const rank = parseInt(square[1], 10);
  if (Number.isNaN(rank)) return square;
  return `${file}${9 - rank}`;
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var PORT = Number(process.env.PORT || 3e3);
var isProd = process.env.NODE_ENV === "production";
var ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } }
});
var app = express();
app.use(express.json({ limit: "8mb" }));
app.use((req, res, next) => {
  if (req.path.endsWith(".wasm")) {
    res.type("application/wasm");
  }
  if (!req.path.startsWith("/api/")) {
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  }
  next();
});
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});
var COMPILE_SCHEMA = {
  type: "object",
  properties: {
    symbol: {
      type: "string",
      description: "Short 1-2 uppercase letter chess notation symbol for this piece (e.g. NK, PR, LW, VD)."
    },
    summary: {
      type: "string",
      description: "Concise 1-2 sentence tactical summary describing what this piece can do."
    },
    materialValue: {
      type: "integer",
      description: "Relative strength value (pawn=1, knight=3, queen=9, overpowered=20..100)."
    },
    movement: {
      type: "object",
      properties: {
        archetypes: {
          type: "array",
          items: { type: "string", enum: ["pawn", "knight", "bishop", "rook", "queen", "king"] },
          description: "Combined movement archetypes (union of all listed)."
        },
        maxRange: { type: "integer", description: "Max slide distance from 1 to 8 (8 = full board)." },
        canJump: { type: "boolean", description: "True if piece can leap over blockers." },
        canTeleportEmpty: { type: "boolean", description: "True if piece can move to any empty square on the board." },
        canTeleportCapture: { type: "boolean", description: "True if piece can teleport directly onto enemy pieces." },
        ignoreCheck: { type: "boolean", description: "True if piece can act ignoring king pins." },
        customLeaps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              dx: { type: "integer" },
              dy: { type: "integer" }
            },
            required: ["dx", "dy"]
          },
          description: "Optional extra leap vectors (dx, dy)."
        }
      },
      required: ["archetypes", "maxRange", "canJump", "canTeleportEmpty", "canTeleportCapture"]
    },
    abilities: {
      type: "array",
      description: "Complete list of structured executable abilities. Do NOT cap the count; include every single ability requested.",
      items: {
        type: "object",
        properties: {
          name: { type: "string", description: "Short punchy ability name." },
          type: {
            type: "string",
            enum: [
              "area_blast",
              "line_laser",
              "teleport",
              "convert",
              "summon",
              "freeze",
              "shield",
              "extra_turn",
              "revive",
              "swap",
              "chain_lightning",
              "immortal",
              "push_pull",
              "global_strike",
              "win_on_reach",
              "aura_buff",
              "paint_tiles",
              "invisible"
            ]
          },
          trigger: {
            type: "string",
            enum: ["activated", "on_move", "on_capture", "on_death", "passive"]
          },
          description: { type: "string", description: "Clear plain-English description of what happens." },
          size: { type: "integer", description: "Grid width for area_blast/freeze/push_pull/aura_buff/paint_tiles (e.g. 9 for a 9x9 nuke, 5 for 5x5, 3 for 3x3)." },
          range: { type: "integer", description: "Targeting range in squares (1..8, 8 = whole board)." },
          power: { type: "integer", description: "Numeric magnitude: shield hits, freeze turns, invisible turns (e.g. 5 for invisible 5 turns), lightning bounces, spawn count, extra turns." },
          affectsAllies: { type: "boolean", description: "True if friendly pieces are hit too." },
          affectsSelf: { type: "boolean", description: "True if the casting piece is destroyed/affected." },
          canKillKing: { type: "boolean", description: "True if the ability can kill or target kings (e.g. overpowered nuke!)." },
          direction: { type: "string", enum: ["orthogonal", "diagonal", "all", "forward"] },
          cooldown: { type: "integer", description: "Cooldown in turns (0 = no cooldown)." },
          maxUses: { type: "integer", description: "Max uses per game (0 = unlimited uses)." },
          summonType: { type: "string", enum: ["p", "n", "b", "r", "q", "self"] },
          targetRank: { type: "integer", description: "For win_on_reach: 1..8 (8 = enemy back rank)." },
          pushMode: { type: "string", enum: ["push", "pull"] },
          vfxColor: { type: "string", description: "6-digit hex accent color for animation (e.g. #EF4444, #F59E0B, #38BDF8, #10B981, #A855F7)." },
          tileColor: { type: "string", description: "Optional 6-digit hex color to visibly paint affected board squares (e.g. #DC2626 scorched/lava, #0EA5E9 ice/frost, #22C55E poison/sacred, #9333EA void/curse, #EAB308 gold)." },
          tileDuration: { type: "integer", description: "How many turns painted squares stay colored (0 = permanent forever, 1..40 = turns)." },
          tileLabel: { type: "string", description: "Short 1-2 word name for painted squares (e.g. Fallout, Ice, Toxic, Sacred, Lava, Cursed)." },
          tileKind: { type: "string", enum: ["paint", "hazard", "freeze", "buff", "portal", "scorch"] },
          tilePattern: { type: "string", enum: ["square", "cross", "checker", "ring", "line"], description: "Shape of painted or affected squares." },
          damageEnemiesOnTile: { type: "boolean", description: "True if enemy pieces entering painted hazard squares are destroyed (lava, poison, minefield, void)." }
        },
        required: ["name", "type", "trigger", "description"]
      }
    }
  },
  required: ["symbol", "summary", "materialValue", "movement", "abilities"]
};
var SYSTEM_INSTRUCTION = `You are the master chess rules designer and JSON compiler for Apex Chess, a creative sandbox chess studio where custom pieces have NO power cap and NO limit on how many abilities they can have.

Your job is to translate a user's natural-language piece description (and optional uploaded piece artwork) into a super faithful, unambiguous, immediately fun JSON rules object that our TypeScript chess engine executes directly.

Decompose EVERY clause and sentence carefully before emitting JSON so NO requested mechanic, number, color, or condition is ever dropped or distorted.

1. NEVER refuse, water down, or nerf overpowered abilities:
   - "9x9 nuke that kills everything including kings" => type="area_blast", size=9, canKillKing=true, affectsAllies=true, affectsSelf=true, tileColor="#DC2626", tileLabel="Fallout", tileKind="scorch", tileDuration=4.
   - "unlimited uses" / no limit stated => maxUses=0, cooldown=0.
   - There is NO cap on abilities. If the user describes 1, 5, or 15 mechanics, emit EVERY single one distinctly instead of merging unrelated mechanics together.

2. EXACT TRIGGER MAPPING (critical \u2014 never confuse active vs passive!):
   - "activated": manual button the player taps on their turn ("when activated", "can fire", "cast", "detonate", "press to", "use ability", "once per game shoot", "ability:").
   - "passive": always active from turn 1 with NO button ("always", "starts with", "begins", "immune", "cannot be captured", "passive:", "starts invisible for 4 turns").
   - "on_move": fires automatically after moving or teleporting ("whenever it moves", "after moving", "leaves a trail", "on landing", "each step").
   - "on_capture": fires automatically after capturing an enemy ("when it captures", "on kill", "after taking a piece").
   - "on_death": fires automatically when killed/captured/blasted ("when captured", "when destroyed", "on death", "revenge", "dead man's switch").
   - If a prompt asks for BOTH (e.g., "starts with 2 shields and can activate to gain another"), emit TWO separate abilities: one passive shield (power=2) and one activated shield (power=1).

3. EXACT ENGINE ABILITY REFERENCE (pick the closest exact enum):
   - area_blast: destroys pieces in a square grid (size=3,5,7,9; range=1..8; check canKillKing, affectsAllies, affectsSelf).
   - line_laser: beam along direction ("orthogonal"|"diagonal"|"all"|"forward", range=1..8, canKillKing).
   - global_strike: snipes any single target within range (use range=8 for whole board; canKillKing).
   - chain_lightning: hits target then bounces across enemies (power=number of bounces, range=1..8, canKillKing).
   - convert: turns an enemy piece onto your side (range=1..8).
   - freeze: locks pieces so they cannot move or use abilities (size=grid width, power=turns frozen, range=1..8, affectsAllies, tileColor="#0EA5E9").
   - push_pull: shockwave or gravity vortex (pushMode="push"|"pull", size=grid width, range=1..8).
   - shield: adds hit-absorbing charges (power=number of shields).
   - immortal: immune to captures, blasts, and hazards.
   - invisible: hides the piece from the opponent for N turns (power=turns hidden, default 5 if unspecified, vfxColor="#A855F7"). Owner still sees it faded with countdown.
   - aura_buff: shields nearby allies inside size x size (power=shields granted, size=3..7, tilePattern, tileColor).
   - teleport: instant blink to another square (range=8 for whole board).
   - swap: swaps places with another piece (range=1..8, affectsAllies).
   - summon: spawns a friendly piece (summonType="p"|"n"|"b"|"r"|"q"|"self", range=1..8).
   - revive: brings back a captured friendly piece onto an empty square (range=1..8).
   - extra_turn: grants extra move(s) immediately (power=extra turns, default 1).
   - win_on_reach: instant victory on reaching targetRank (8 = enemy back rank).
   - paint_tiles: colors squares in a pattern ("square"|"cross"|"checker"|"ring"|"line", size=1..9, range=1..8, tileColor, tileDuration=0 for permanent, tileLabel, tileKind, damageEnemiesOnTile=true if stepping on it kills enemies).

4. MOVEMENT & ARTWORK:
   - Combine ALL mentioned archetypes ("queen + knight" => ["queen","knight"], maxRange=8).
   - Words like "flies", "hops", "airborne", "jumps over", "ghosts through" => canJump=true.
   - "moves/teleports to any empty square" => canTeleportEmpty=true. "teleports onto/captures anywhere" => canTeleportCapture=true.
   - "ignores check / ignores pins" => ignoreCheck=true.
   - Unusual jumps ("camel", "zebra", "3x1", "4x2") => add exact {dx, dy} pairs to customLeaps (all positive/negative symmetries are handled by engine or include base vector).
   - If movement is unstated and artwork is uploaded, infer thematic movement (winged/dragon => queen/bishop + jump; turret/artillery => rook/king; assassin/ninja/ghost => knight + bishop; tank/golem => rook/king).

5. BOARD SQUARE COLORING:
   - Whenever an ability mentions color, painting, scorching, fallout, lava, fire, ice, frost, poison, acid, toxic, void, curse, blessed, sacred, portal, glowing squares, or leaving a trail \u2014 set tileColor to a vivid 6-digit hex code!
   - If the user names a specific color (pink, cyan, lime, gold, black, neon blue), translate THAT exact color to a vivid hex code.
   - Defaults: Fire/Lava/Nuke=#DC2626/#EA580C, Ice/Frost=#0EA5E9, Acid/Poison/Heal=#22C55E/#10B981, Void/Stealth/Arcane=#9333EA/#A855F7, Gold/Laser/Blessed=#F59E0B/#EAB308.
   - tileDuration=0 means permanent forever; otherwise match exact requested turns (default 3\u20135 if unspecified).
   - If enemies entering painted squares should die/burn/dissolve, set damageEnemiesOnTile=true and tileKind="hazard".

6. QUALITY & PRECISION:
   - Preserve every exact number requested by the user (sizes, ranges, turns, bounces, cooldowns, maxUses).
   - Keep ability names punchy (2\u20133 words) and descriptions crisp (1 plain-English sentence naming exact size/range/turns/color).
   - Give an honest materialValue relative to pawn=1, knight=3, rook=5, queen=9 (strong stealth/utility pieces ~10\u201318, nukes/god pieces ~25\u201380).
   - Double-check before returning: did you include EVERY mechanic from the prompt? Are active vs passive triggers accurate? Are there any duplicate abilities?
7. Always return valid JSON strictly matching the schema.`;
app.post("/api/pieces/compile", async (req, res) => {
  try {
    const { name, prompt, imageDataUrl, mode: compileMode, existingPiece } = req.body;
    const allowedMimes = /* @__PURE__ */ new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"]);
    if (!name?.trim() || !prompt?.trim()) {
      res.status(400).json({ error: "Piece name and ability description are required." });
      return;
    }
    if (name.trim().length > 60 || prompt.trim().length > 4e3) {
      res.status(400).json({ error: "Piece name (max 60) or description (max 4000) is too long." });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: "GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in your environment variables and redeploy."
      });
      return;
    }
    const inputBlocks = [];
    if (typeof imageDataUrl === "string" && imageDataUrl.startsWith("data:image/")) {
      const commaIdx = imageDataUrl.indexOf(",");
      if (commaIdx > 0) {
        const header = imageDataUrl.slice(5, commaIdx);
        const [rawMime, encoding] = header.split(";");
        const mimeType = (rawMime || "").toLowerCase();
        const base64Data = imageDataUrl.slice(commaIdx + 1);
        if (encoding === "base64" && allowedMimes.has(mimeType) && base64Data.length > 0 && base64Data.length <= 4e6) {
          inputBlocks.push({
            type: "image",
            mime_type: mimeType === "image/jpg" ? "image/jpeg" : mimeType,
            data: base64Data
          });
        }
      }
    }
    const existingListSummary = compileMode === "append" && existingPiece ? (existingPiece.abilities ?? []).slice(0, 100).map((a) => {
      const desc = a.description?.trim() ? ` \u2014 ${a.description.trim().slice(0, 120)}` : "";
      return `- ${String(a.name).slice(0, 60)} (${a.type}, ${a.trigger})${desc}`;
    }).join("\n") : "";
    const textPrompt = compileMode === "append" && existingPiece ? `Piece Name: "${name.trim()}"
Mode: APPEND NEW ABILITIES to this existing piece.
Existing movement: ${JSON.stringify(existingPiece.movement).slice(0, 1e3)}
Existing abilities (${existingPiece.abilities.length}):
${existingListSummary || "(none)"}

User's new ability request to ADD:
"${prompt.trim()}"

Return the updated movement (keep existing movement unchanged unless the new request upgrades or modifies it) and return ONLY the newly requested ability/abilities in the "abilities" array (do not duplicate existing ones unless explicitly replacing/upgrading them).` : `Piece Name: "${name.trim()}"
User's full movement and ability description:
"${prompt.trim()}"

Compile this into a complete custom chess piece specification capturing EVERY single movement detail, ability, trigger (active vs passive vs event), number, and tile color requested. Do not skip anything.`;
    inputBlocks.push({ type: "text", text: textPrompt });
    const callModel = () => {
      let timeoutHandle;
      return Promise.race([
        ai.interactions.create({
          model: "gemini-helium",
          system_instruction: SYSTEM_INSTRUCTION,
          input: inputBlocks,
          generation_config: { thinking_level: "medium" },
          store: false,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: COMPILE_SCHEMA
          }
        }),
        new Promise((_resolve, reject) => {
          timeoutHandle = setTimeout(
            () => reject(new Error("AI request timed out after 45s. Please try again.")),
            45e3
          );
        })
      ]).finally(() => {
        if (timeoutHandle) clearTimeout(timeoutHandle);
      });
    };
    let interaction;
    try {
      interaction = await callModel();
    } catch (firstErr) {
      const msg = (firstErr instanceof Error ? firstErr.message : String(firstErr)).toLowerCase();
      const isTransient = msg.includes("503") || msg.includes("unavailable") || msg.includes("overloaded") || msg.includes("econnreset") || msg.includes("fetch failed");
      if (!isTransient) throw firstErr;
      await new Promise((r) => setTimeout(r, 900));
      interaction = await callModel();
    }
    const trimmedOutput = interaction.output_text?.trim() ?? "";
    const raw = trimmedOutput.startsWith("```") ? trimmedOutput.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim() : trimmedOutput;
    if (!raw) {
      res.status(502).json({ error: "Empty response from AI compiler. Please try rephrasing." });
      return;
    }
    const parsed = JSON.parse(raw);
    const sanitizeHex = (val) => {
      if (typeof val !== "string") return void 0;
      const trimmed = val.trim();
      if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
      if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
        return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toUpperCase();
      }
      return void 0;
    };
    const validAbilityTypes = /* @__PURE__ */ new Set([
      "area_blast",
      "line_laser",
      "teleport",
      "convert",
      "summon",
      "freeze",
      "shield",
      "extra_turn",
      "revive",
      "swap",
      "chain_lightning",
      "immortal",
      "push_pull",
      "global_strike",
      "win_on_reach",
      "aura_buff",
      "paint_tiles",
      "invisible"
    ]);
    const validTriggers = /* @__PURE__ */ new Set(["activated", "on_move", "on_capture", "on_death", "passive"]);
    const validTileKinds = /* @__PURE__ */ new Set(["paint", "hazard", "freeze", "buff", "portal", "scorch"]);
    const validTilePatterns = /* @__PURE__ */ new Set(["square", "cross", "checker", "ring", "line"]);
    const compiledAbilities = (parsed.abilities ?? []).filter((ab) => ab && typeof ab === "object").map((ab) => {
      const safeVfx = sanitizeHex(ab.vfxColor);
      const safeTileColor = sanitizeHex(ab.tileColor);
      const safeTileKind = typeof ab.tileKind === "string" && validTileKinds.has(ab.tileKind) ? ab.tileKind : void 0;
      const safeTilePattern = typeof ab.tilePattern === "string" && validTilePatterns.has(ab.tilePattern) ? ab.tilePattern : void 0;
      const rawType = typeof ab.type === "string" ? ab.type.trim().toLowerCase() : "";
      const safeType = validAbilityTypes.has(rawType) ? rawType : "area_blast";
      const rawTrigger = typeof ab.trigger === "string" ? ab.trigger.trim().toLowerCase() : "";
      const safeTrigger = validTriggers.has(rawTrigger) ? rawTrigger : "activated";
      const normalizedPower = ab.power !== void 0 ? Math.max(0, Math.min(40, Math.round(Number(ab.power) || 0))) : void 0;
      return {
        ...ab,
        id: nextId("ab"),
        name: typeof ab.name === "string" && ab.name.trim() ? ab.name.trim().slice(0, 60) : safeType,
        type: safeType,
        trigger: safeTrigger,
        description: typeof ab.description === "string" ? ab.description.trim().slice(0, 500) : "",
        size: ab.size !== void 0 ? Math.max(1, Math.min(9, Math.round(Number(ab.size) || 3))) : void 0,
        range: ab.range !== void 0 ? Math.max(1, Math.min(8, Math.round(Number(ab.range) || 8))) : void 0,
        power: safeType === "invisible" && (!normalizedPower || normalizedPower <= 0) ? 5 : normalizedPower,
        cooldown: Math.max(0, Math.min(30, Math.round(Number(ab.cooldown) || 0))),
        maxUses: Math.max(0, Math.min(99, Math.round(Number(ab.maxUses) || 0))),
        vfxColor: safeVfx,
        tileColor: safeTileColor,
        tileDuration: ab.tileDuration !== void 0 ? Math.max(0, Math.min(40, Math.round(Number(ab.tileDuration) || 0))) : void 0,
        tileLabel: typeof ab.tileLabel === "string" && ab.tileLabel.trim() ? ab.tileLabel.trim().slice(0, 28) : void 0,
        tileKind: safeTileKind,
        tilePattern: safeTilePattern,
        damageEnemiesOnTile: ab.damageEnemiesOnTile !== void 0 ? Boolean(ab.damageEnemiesOnTile) : void 0
      };
    });
    const movement = {
      archetypes: Array.isArray(parsed.movement?.archetypes) && parsed.movement.archetypes.length > 0 ? parsed.movement.archetypes : ["king", "rook"],
      maxRange: Math.min(8, Math.max(1, parsed.movement?.maxRange ?? 8)),
      canJump: Boolean(parsed.movement?.canJump),
      canTeleportEmpty: Boolean(parsed.movement?.canTeleportEmpty),
      canTeleportCapture: Boolean(parsed.movement?.canTeleportCapture),
      ignoreCheck: Boolean(parsed.movement?.ignoreCheck),
      customLeaps: Array.isArray(parsed.movement?.customLeaps) ? parsed.movement.customLeaps : void 0
    };
    res.json({
      symbol: (parsed.symbol || name.trim().slice(0, 2)).toUpperCase().slice(0, 2),
      summary: parsed.summary || `Custom piece ${name.trim()} with ${compiledAbilities.length} abilities.`,
      materialValue: Math.max(1, Math.min(200, Math.round(parsed.materialValue || 15))),
      movement,
      abilities: compiledAbilities
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to compile piece abilities.";
    console.error("[api/pieces/compile] error:", message);
    res.status(500).json({ error: message });
  }
});
var rooms = /* @__PURE__ */ new Map();
function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(code) ? generateRoomCode() : code;
}
function safeSend(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}
function buildSnapshot(room) {
  return {
    code: room.code,
    mode: room.mode,
    timeControl: room.timeControl,
    clocks: { w: Math.max(0, Math.round(room.clocks.w)), b: Math.max(0, Math.round(room.clocks.b)) },
    players: room.players,
    spectatorCount: room.spectators.size,
    game: room.game,
    drawOfferBy: room.drawOfferBy,
    chat: room.chat.slice(-60),
    customLoadouts: room.customLoadouts
  };
}
function broadcastRoom(room, extraEffects) {
  const snap = buildSnapshot(room);
  if (extraEffects) snap.game = { ...snap.game, effects: extraEffects };
  for (const client of room.clients) {
    safeSend(client.ws, { type: "room:state", snapshot: snap, role: client.role });
  }
}
function buildLobbyList() {
  const list = [];
  for (const room of rooms.values()) {
    list.push({
      code: room.code,
      mode: room.mode,
      timeControl: room.timeControl,
      whiteName: room.players.w?.name ?? "Open Seat",
      blackName: room.players.b?.name ?? null,
      spectatorCount: room.spectators.size,
      status: room.game.status,
      customCount: Object.keys(room.customRegistry).length,
      createdAt: room.createdAt
    });
  }
  return list.sort((a, b) => b.createdAt - a.createdAt).slice(0, 30);
}
var server = http.createServer(app);
var wss = new WebSocketServer({ noServer: true });
server.on("upgrade", (request, socket, head) => {
  const pathname = (request.url || "").split("?")[0];
  if (pathname === "/ws") {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit("connection", ws, request);
    });
  }
});
function detachClientFromRoom(client) {
  if (!client.roomCode) return;
  const room = rooms.get(client.roomCode);
  if (room) {
    room.clients.delete(client);
    room.spectators.delete(client);
    if (client.role === "w" && room.players.w?.id === client.playerId) {
      room.players.w.connected = false;
    } else if (client.role === "b" && room.players.b?.id === client.playerId) {
      room.players.b.connected = false;
    }
    if (room.clients.size === 0) {
      if (room.game.status === "waiting") {
        rooms.delete(room.code);
      }
    } else {
      broadcastRoom(room);
    }
  }
  client.roomCode = null;
  client.role = null;
}
function applyIncrement(room, color) {
  if (room.timeControl.initialSeconds > 0 && room.timeControl.incrementSeconds > 0) {
    room.clocks[color] += room.timeControl.incrementSeconds;
  }
}
wss.on("connection", (ws) => {
  const client = {
    ws,
    playerId: nextId("usr"),
    playerName: "Player",
    roomCode: null,
    role: null
  };
  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    const type = msg.type;
    if (type === "lobby:list") {
      safeSend(ws, { type: "lobby:list", rooms: buildLobbyList() });
      return;
    }
    if (type === "room:create") {
      detachClientFromRoom(client);
      const mode = msg.mode || "standard";
      const timeControl = msg.timeControl || { label: "Rapid 5+3", initialSeconds: 300, incrementSeconds: 3 };
      const playerName = String(msg.playerName || "Player").slice(0, 24);
      const playerId = String(msg.playerId || client.playerId);
      const playerElo = typeof msg.playerElo === "number" && Number.isFinite(msg.playerElo) ? Math.max(100, Math.min(4e3, Math.round(msg.playerElo))) : void 0;
      const customPiecesArr = Array.isArray(msg.customPieces) ? msg.customPieces : [];
      const loadout = Array.isArray(msg.loadout) ? msg.loadout : [];
      const customFen = typeof msg.customFen === "string" && msg.customFen.trim() ? msg.customFen.trim() : void 0;
      client.playerId = playerId;
      client.playerName = playerName;
      const registry = {};
      for (const cp of customPiecesArr) {
        if (cp?.id && cp?.name) registry[cp.id] = cp;
      }
      const code = generateRoomCode();
      let game;
      if (customFen) {
        const parsed = parseCustomFEN(customFen, mode, registry);
        if (!parsed.ok) {
          safeSend(ws, { type: "room:error", message: parsed.error });
          return;
        }
        game = parsed.state;
      } else {
        game = createInitialGameState(mode, {
          customPieces: registry,
          whiteLoadout: loadout,
          blackLoadout: []
        });
      }
      game.status = "waiting";
      const room2 = {
        code,
        mode: game.mode,
        timeControl,
        clocks: { w: timeControl.initialSeconds, b: timeControl.initialSeconds },
        lastTickAt: Date.now(),
        players: {
          w: { id: playerId, name: playerName, connected: true, elo: playerElo },
          b: null
        },
        spectators: /* @__PURE__ */ new Set(),
        clients: /* @__PURE__ */ new Set([client]),
        game,
        drawOfferBy: null,
        chat: [],
        customLoadouts: { w: loadout, b: [] },
        customRegistry: registry,
        customFen,
        createdAt: Date.now()
      };
      rooms.set(code, room2);
      client.roomCode = code;
      client.role = "w";
      broadcastRoom(room2);
      return;
    }
    if (type === "room:join") {
      const code = String(msg.code || "").trim().toUpperCase();
      const room2 = rooms.get(code);
      if (!room2) {
        safeSend(ws, { type: "room:error", message: `Room "${code}" not found.` });
        return;
      }
      detachClientFromRoom(client);
      const playerName = String(msg.playerName || "Player").slice(0, 24);
      const playerId = String(msg.playerId || client.playerId);
      const playerElo = typeof msg.playerElo === "number" && Number.isFinite(msg.playerElo) ? Math.max(100, Math.min(4e3, Math.round(msg.playerElo))) : void 0;
      client.playerId = playerId;
      client.playerName = playerName;
      if (room2.players.w?.id === playerId) {
        room2.players.w.connected = true;
        room2.players.w.name = playerName;
        if (playerElo !== void 0) room2.players.w.elo = playerElo;
        client.role = "w";
      } else if (room2.players.b?.id === playerId) {
        room2.players.b.connected = true;
        room2.players.b.name = playerName;
        if (playerElo !== void 0) room2.players.b.elo = playerElo;
        client.role = "b";
      } else if (!room2.players.b) {
        room2.players.b = { id: playerId, name: playerName, connected: true, elo: playerElo };
        client.role = "b";
        if (room2.customFen) {
          const customPiecesArr = Array.isArray(msg.customPieces) ? msg.customPieces : [];
          for (const cp of customPiecesArr) {
            if (cp?.id && cp?.name && !room2.customRegistry[cp.id]) room2.customRegistry[cp.id] = cp;
          }
          room2.game.customPieces = { ...room2.customRegistry };
          room2.game.status = "active";
        } else if (room2.mode === "custom") {
          const customPiecesArr = Array.isArray(msg.customPieces) ? msg.customPieces : [];
          for (const cp of customPiecesArr) {
            if (cp?.id && cp?.name) room2.customRegistry[cp.id] = cp;
          }
          const rawLoadout = Array.isArray(msg.loadout) ? msg.loadout : [];
          const mirrored = rawLoadout.map((s) => ({
            square: mirrorSquareForBlack(s.square),
            customId: s.customId
          }));
          room2.customLoadouts.b = mirrored;
          room2.game = createInitialGameState("custom", {
            customPieces: room2.customRegistry,
            whiteLoadout: room2.customLoadouts.w,
            blackLoadout: room2.customLoadouts.b
          });
        } else {
          room2.game.status = "active";
        }
        room2.lastTickAt = Date.now();
        room2.chat.push({
          id: nextId("chat"),
          sender: "Match",
          color: "spectator",
          text: `${playerName} joined as Black. Match started!`,
          timestamp: Date.now()
        });
      } else {
        room2.spectators.add(client);
        client.role = "spectator";
      }
      room2.clients.add(client);
      client.roomCode = code;
      broadcastRoom(room2);
      return;
    }
    if (type === "room:leave") {
      detachClientFromRoom(client);
      safeSend(ws, { type: "lobby:list", rooms: buildLobbyList() });
      return;
    }
    const room = client.roomCode ? rooms.get(client.roomCode) : void 0;
    if (!room) return;
    if (type === "game:chat") {
      const text = String(msg.text || "").trim().slice(0, 240);
      if (!text) return;
      room.chat.push({
        id: nextId("chat"),
        sender: client.playerName,
        color: client.role ?? "spectator",
        text,
        timestamp: Date.now()
      });
      broadcastRoom(room);
      return;
    }
    if (client.role !== "w" && client.role !== "b") return;
    if (type === "game:move") {
      if (room.game.status !== "active" || room.game.turn !== client.role) return;
      const from = msg.from;
      const to = msg.to;
      const promotion = msg.promotion;
      const result = applyMove(room.game, from, to, promotion);
      if (!result.ok) {
        safeSend(ws, { type: "room:error", message: result.error || "Illegal move." });
        return;
      }
      applyIncrement(room, client.role);
      room.drawOfferBy = null;
      const fx = result.state.effects;
      room.game = { ...result.state, effects: [] };
      room.lastTickAt = Date.now();
      broadcastRoom(room, fx);
      return;
    }
    if (type === "game:drop") {
      if (room.game.status !== "active" || room.game.turn !== client.role) return;
      const pieceType = msg.pieceType;
      const to = msg.to;
      const result = applyDrop(room.game, pieceType, to);
      if (!result.ok) {
        safeSend(ws, { type: "room:error", message: result.error || "Illegal drop." });
        return;
      }
      applyIncrement(room, client.role);
      room.drawOfferBy = null;
      const fx = result.state.effects;
      room.game = { ...result.state, effects: [] };
      room.lastTickAt = Date.now();
      broadcastRoom(room, fx);
      return;
    }
    if (type === "game:ability") {
      if (room.game.status !== "active" || room.game.turn !== client.role) return;
      const reqPayload = msg.req;
      const result = applyAbility(room.game, reqPayload);
      if (!result.ok) {
        safeSend(ws, { type: "room:error", message: result.error || "Invalid ability." });
        return;
      }
      applyIncrement(room, client.role);
      room.drawOfferBy = null;
      const fx = result.state.effects;
      room.game = { ...result.state, effects: [] };
      room.lastTickAt = Date.now();
      broadcastRoom(room, fx);
      return;
    }
    if (type === "game:resign") {
      if (room.game.status !== "active") return;
      room.game.status = "victory";
      room.game.winner = enemyOf(client.role);
      room.game.endReason = `${client.role === "w" ? "White" : "Black"} resigned.`;
      broadcastRoom(room);
      return;
    }
    if (type === "game:draw_offer") {
      if (room.game.status !== "active") return;
      room.drawOfferBy = client.role;
      broadcastRoom(room);
      return;
    }
    if (type === "game:draw_accept") {
      if (room.game.status !== "active" || !room.drawOfferBy || room.drawOfferBy === client.role) return;
      room.game.status = "draw";
      room.game.winner = "draw";
      room.game.endReason = "Draw by agreement.";
      room.drawOfferBy = null;
      broadcastRoom(room);
      return;
    }
    if (type === "game:rematch") {
      if (room.game.status === "active" || room.game.status === "waiting") return;
      const prevW = room.players.w;
      const prevB = room.players.b;
      room.players.w = prevB;
      room.players.b = prevW;
      for (const c of room.clients) {
        if (room.players.w?.id === c.playerId) c.role = "w";
        else if (room.players.b?.id === c.playerId) c.role = "b";
      }
      const prevWL = room.customLoadouts.w;
      const prevBL = room.customLoadouts.b;
      room.customLoadouts.w = prevBL.map((s) => ({ square: mirrorSquareForBlack(s.square), customId: s.customId }));
      room.customLoadouts.b = prevWL.map((s) => ({ square: mirrorSquareForBlack(s.square), customId: s.customId }));
      if (room.customFen) {
        const parsed = parseCustomFEN(room.customFen, room.mode, room.customRegistry);
        room.game = parsed.ok ? parsed.state : createInitialGameState(room.mode, { customPieces: room.customRegistry });
      } else {
        room.game = createInitialGameState(room.mode, {
          customPieces: room.customRegistry,
          whiteLoadout: room.customLoadouts.w,
          blackLoadout: room.customLoadouts.b
        });
      }
      room.clocks = { w: room.timeControl.initialSeconds, b: room.timeControl.initialSeconds };
      room.lastTickAt = Date.now();
      room.drawOfferBy = null;
      broadcastRoom(room);
    }
  });
  ws.on("close", () => {
    detachClientFromRoom(client);
  });
});
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.game.status !== "active" || room.timeControl.initialSeconds <= 0) continue;
    const elapsed = (now - room.lastTickAt) / 1e3;
    room.lastTickAt = now;
    const active = room.game.turn;
    room.clocks[active] = Math.max(0, room.clocks[active] - elapsed);
    if (room.clocks[active] <= 0) {
      room.game.status = "victory";
      room.game.winner = enemyOf(active);
      room.game.endReason = `${active === "w" ? "White" : "Black"} ran out of time.`;
      broadcastRoom(room);
    } else {
      for (const client of room.clients) {
        safeSend(client.ws, {
          type: "room:clock",
          clocks: { w: Math.round(room.clocks.w), b: Math.round(room.clocks.b) }
        });
      }
    }
  }
}, 1e3);
async function start() {
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Apex Chess server listening on http://localhost:${PORT}`);
  });
}
start().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
