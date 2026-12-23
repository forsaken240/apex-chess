import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  applyAbility,
  applyDrop,
  applyMove,
  createInitialGameState,
  enemyOf,
  nextId,
  parseCustomFEN,
} from '../shared/chessEngine';
import { annotateLastMove } from '../shared/moveJudgments';
import { mirrorSquareForBlack } from '../shared/starterPieces';
import type {
  ActiveAbilityRequest,
  ChessMode,
  CustomPieceDef,
  CustomSlotAssignment,
  GameState,
  PieceColor,
  RoomSnapshot,
  RoomSummary,
  SquareCoord,
  StandardPieceType,
  TimeControl,
} from '../shared/types';
import { db, handleFirestoreError, OperationType } from './firebase';

export interface FirestoreRoomSnapshot extends RoomSnapshot {
  lastTickAt: number;
  seq: number;
  customFen?: string;
}

interface RoomDocPayload {
  code: string;
  mode: ChessMode;
  status: GameState['status'];
  whiteUid: string;
  whiteName: string;
  blackUid: string | null;
  blackName: string | null;
  timeControlLabel: string;
  customCount: number;
  snapshotJson: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

interface RoomPiecesMetaPayload {
  piecesJson: string;
  updatedAt?: unknown;
}

// In-memory cache of static custom piece definitions per room so moves never re-upload base64 images.
const roomPiecesCache = new Map<string, Record<string, CustomPieceDef>>();

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

/**
 * Only packs custom pieces referenced by the loadout/FEN into the room metadata doc
 * so documents stay compact and well under Firestore's 1MB limit.
 */
function pickUsedCustomPieces(
  allPieces: CustomPieceDef[],
  loadout: CustomSlotAssignment[],
  customFen?: string,
): Record<string, CustomPieceDef> {
  const map: Record<string, CustomPieceDef> = {};
  const neededIds = new Set<string>();
  for (const s of loadout) neededIds.add(s.customId);
  if (customFen) {
    const matches = customFen.match(/\[[WB]:([^\]]+)\]/g) ?? [];
    for (const m of matches) {
      const id = m.slice(3, -1);
      if (id) neededIds.add(id);
    }
  }
  for (const p of allPieces) {
    if (neededIds.has(p.id)) {
      map[p.id] = p;
    }
  }
  return map;
}

/**
 * Serializes ONLY the lightweight live game state without custom piece artwork blobs.
 * Static piece definitions live in `rooms/{code}/meta/pieces` and are fetched once.
 */
function serializeSlimSnapshot(snap: FirestoreRoomSnapshot): string {
  const hasSeparateMeta = roomPiecesCache.has(snap.code);
  const slim: FirestoreRoomSnapshot = {
    ...snap,
    chat: snap.chat.slice(-40),
    game: {
      ...snap.game,
      customPieces: hasSeparateMeta ? {} : snap.game.customPieces,
    },
  };
  return JSON.stringify(slim);
}

function hydrateSnapshot(
  code: string,
  json: string,
  fallbackPieces?: Record<string, CustomPieceDef>,
): FirestoreRoomSnapshot {
  const parsed = JSON.parse(json) as FirestoreRoomSnapshot;
  parsed.seq = typeof parsed.seq === 'number' ? parsed.seq : 0;
  const cached = roomPiecesCache.get(code);
  const embedded = parsed.game.customPieces;
  if (cached && Object.keys(cached).length > 0) {
    parsed.game.customPieces = cached;
  } else if (embedded && Object.keys(embedded).length > 0) {
    roomPiecesCache.set(code, embedded);
  } else if (fallbackPieces && Object.keys(fallbackPieces).length > 0) {
    parsed.game.customPieces = fallbackPieces;
  }
  return parsed;
}

async function saveRoomPiecesMeta(
  code: string,
  registry: Record<string, CustomPieceDef>,
): Promise<boolean> {
  const count = Object.keys(registry).length;
  roomPiecesCache.set(code, registry);
  if (count === 0) return true;
  const piecesJson = JSON.stringify(registry);
  if (piecesJson.length > 780000) {
    throw new Error('Custom pieces in this room are too large to sync. Use smaller piece artwork.');
  }
  try {
    await setDoc(doc(db, 'rooms', code, 'meta', 'pieces'), {
      piecesJson,
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch {
    // Graceful fallback if meta subcollection isn't deployed yet
    return false;
  }
}

async function loadRoomPiecesMeta(code: string): Promise<Record<string, CustomPieceDef>> {
  try {
    const snap = await getDoc(doc(db, 'rooms', code, 'meta', 'pieces'));
    if (!snap.exists()) return roomPiecesCache.get(code) ?? {};
    const data = snap.data() as RoomPiecesMetaPayload;
    const parsed = JSON.parse(data.piecesJson) as Record<string, CustomPieceDef>;
    roomPiecesCache.set(code, parsed);
    return parsed;
  } catch {
    return roomPiecesCache.get(code) ?? {};
  }
}

export function clearRoomCache(code?: string): void {
  if (code) roomPiecesCache.delete(code);
  else roomPiecesCache.clear();
}

function deductClock(snap: FirestoreRoomSnapshot, color: PieceColor, now: number): void {
  if (snap.timeControl.initialSeconds <= 0) return;
  const elapsed = Math.max(0, (now - (snap.lastTickAt || now)) / 1000);
  snap.clocks[color] = Math.max(0, snap.clocks[color] - elapsed);
}

function applyIncrement(snap: FirestoreRoomSnapshot, color: PieceColor): void {
  if (snap.timeControl.initialSeconds > 0 && snap.timeControl.incrementSeconds > 0) {
    snap.clocks[color] += snap.timeControl.incrementSeconds;
  }
}

function cloneSnapMeta(snap: FirestoreRoomSnapshot): FirestoreRoomSnapshot {
  return {
    ...snap,
    clocks: { ...snap.clocks },
    players: { w: snap.players.w, b: snap.players.b },
    chat: [...snap.chat],
    customLoadouts: {
      w: [...snap.customLoadouts.w],
      b: [...snap.customLoadouts.b],
    },
  };
}

// ---------------------------------------------------------------------------
// Instant synchronous optimistic state builders (0ms client latency!)
// ---------------------------------------------------------------------------

export function buildOptimisticMove(
  snap: FirestoreRoomSnapshot,
  role: PieceColor,
  from: SquareCoord,
  to: SquareCoord,
  promotion?: StandardPieceType,
): { ok: true; next: FirestoreRoomSnapshot } | { ok: false; error: string } {
  if (snap.game.status !== 'active' || snap.game.turn !== role) {
    return { ok: false, error: 'Not your turn.' };
  }
  const res = applyMove(snap.game, from, to, promotion);
  if (!res.ok) return { ok: false, error: res.error || 'Illegal move.' };
  const next = cloneSnapMeta(snap);
  const now = Date.now();
  deductClock(next, role, now);
  applyIncrement(next, role);
  next.game = annotateLastMove(snap.game, res.state, role, to);
  next.drawOfferBy = null;
  next.lastTickAt = now;
  next.seq = (snap.seq || 0) + 1;
  return { ok: true, next };
}

export function buildOptimisticDrop(
  snap: FirestoreRoomSnapshot,
  role: PieceColor,
  pieceType: StandardPieceType,
  to: SquareCoord,
): { ok: true; next: FirestoreRoomSnapshot } | { ok: false; error: string } {
  if (snap.game.status !== 'active' || snap.game.turn !== role) {
    return { ok: false, error: 'Not your turn.' };
  }
  const res = applyDrop(snap.game, pieceType, to);
  if (!res.ok) return { ok: false, error: res.error || 'Illegal drop.' };
  const next = cloneSnapMeta(snap);
  const now = Date.now();
  deductClock(next, role, now);
  applyIncrement(next, role);
  next.game = annotateLastMove(snap.game, res.state, role, to);
  next.drawOfferBy = null;
  next.lastTickAt = now;
  next.seq = (snap.seq || 0) + 1;
  return { ok: true, next };
}

export function buildOptimisticAbility(
  snap: FirestoreRoomSnapshot,
  role: PieceColor,
  req: ActiveAbilityRequest,
): { ok: true; next: FirestoreRoomSnapshot } | { ok: false; error: string } {
  if (snap.game.status !== 'active' || snap.game.turn !== role) {
    return { ok: false, error: 'Not your turn.' };
  }
  const res = applyAbility(snap.game, req);
  if (!res.ok) return { ok: false, error: res.error || 'Invalid ability.' };
  const next = cloneSnapMeta(snap);
  const now = Date.now();
  deductClock(next, role, now);
  applyIncrement(next, role);
  next.game = annotateLastMove(snap.game, res.state, role, req.target ?? req.piecePos);
  next.drawOfferBy = null;
  next.lastTickAt = now;
  next.seq = (snap.seq || 0) + 1;
  return { ok: true, next };
}

export function buildOptimisticResign(
  snap: FirestoreRoomSnapshot,
  role: PieceColor,
): FirestoreRoomSnapshot | null {
  if (snap.game.status !== 'active') return null;
  const next = cloneSnapMeta(snap);
  next.game = {
    ...snap.game,
    status: 'victory',
    winner: enemyOf(role),
    endReason: `${role === 'w' ? 'White' : 'Black'} resigned.`,
    effects: [],
  };
  next.lastTickAt = Date.now();
  next.seq = (snap.seq || 0) + 1;
  return next;
}

export function buildOptimisticDrawOffer(
  snap: FirestoreRoomSnapshot,
  role: PieceColor,
): FirestoreRoomSnapshot | null {
  if (snap.game.status !== 'active') return null;
  const next = cloneSnapMeta(snap);
  next.drawOfferBy = role;
  next.seq = (snap.seq || 0) + 1;
  return next;
}

export function buildOptimisticDrawAccept(
  snap: FirestoreRoomSnapshot,
  role: PieceColor,
): FirestoreRoomSnapshot | null {
  if (snap.game.status !== 'active' || !snap.drawOfferBy || snap.drawOfferBy === role) return null;
  const next = cloneSnapMeta(snap);
  next.game = {
    ...snap.game,
    status: 'draw',
    winner: 'draw',
    endReason: 'Draw by agreement.',
    effects: [],
  };
  next.drawOfferBy = null;
  next.lastTickAt = Date.now();
  next.seq = (snap.seq || 0) + 1;
  return next;
}

export function buildOptimisticChat(
  snap: FirestoreRoomSnapshot,
  role: PieceColor,
  senderName: string,
  text: string,
): FirestoreRoomSnapshot | null {
  const clean = text.trim().slice(0, 240);
  if (!clean) return null;
  const next = cloneSnapMeta(snap);
  next.chat = [
    ...snap.chat.slice(-40),
    {
      id: nextId('chat'),
      sender: (senderName.trim() || 'Player').slice(0, 40),
      color: role,
      text: clean,
      timestamp: Date.now(),
    },
  ];
  next.seq = (snap.seq || 0) + 1;
  return next;
}

// ---------------------------------------------------------------------------
// Fast Firestore room operations
// ---------------------------------------------------------------------------

export async function listOpenFirestoreRooms(): Promise<RoomSummary[]> {
  const path = 'rooms';
  try {
    const q = query(
      collection(db, 'rooms'),
      where('status', 'in', ['waiting', 'active']),
      limit(25),
    );
    const snap = await getDocs(q);
    const now = Date.now();
    const maxWaitingAgeMs = 30 * 60 * 1000;
    const maxInactiveActiveMs = 60 * 60 * 1000;
    const list: RoomSummary[] = [];
    for (const d of snap.docs) {
      const data = d.data() as RoomDocPayload;
      if (data.status !== 'waiting' && data.status !== 'active') continue;
      const createdAt = toMillis(data.createdAt);
      const updatedAt = toMillis(data.updatedAt ?? data.createdAt);
      if (data.status === 'waiting' && now - updatedAt > maxWaitingAgeMs) continue;
      if (data.status === 'active' && now - updatedAt > maxInactiveActiveMs) continue;
      list.push({
        code: String(data.code || d.id),
        mode: (data.mode as ChessMode) || 'standard',
        timeControl: { label: data.timeControlLabel || 'Rapid 5+3', initialSeconds: 0, incrementSeconds: 0 },
        whiteName: String(data.whiteName || 'Open Seat'),
        blackName: data.blackName ? String(data.blackName) : null,
        spectatorCount: 0,
        status: data.status,
        customCount: Number(data.customCount ?? 0),
        createdAt,
      });
    }
    return list.sort((a, b) => b.createdAt - a.createdAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createFirestoreRoom(opts: {
  uid: string;
  playerName: string;
  playerElo?: number;
  mode: ChessMode;
  timeControl: TimeControl;
  customPieces: CustomPieceDef[];
  loadout: CustomSlotAssignment[];
  customFen?: string;
}): Promise<{ code: string; snapshot: FirestoreRoomSnapshot }> {
  const code = generateRoomCode();
  const path = `rooms/${code}`;
  const cleanName = (opts.playerName.trim() || 'Player').slice(0, 40);
  const registry = pickUsedCustomPieces(opts.customPieces, opts.loadout, opts.customFen);

  let game: GameState;
  if (opts.customFen) {
    const parsed = parseCustomFEN(opts.customFen, opts.mode, registry);
    if (!parsed.ok) throw new Error(parsed.error);
    game = parsed.state;
  } else {
    game = createInitialGameState(opts.mode, {
      customPieces: registry,
      whiteLoadout: opts.mode === 'custom' ? opts.loadout : [],
      blackLoadout: [],
    });
  }
  game.status = 'waiting';
  game.effects = [];

  const now = Date.now();
  const snapshot: FirestoreRoomSnapshot = {
    code,
    mode: game.mode,
    timeControl: opts.timeControl,
    clocks: { w: opts.timeControl.initialSeconds, b: opts.timeControl.initialSeconds },
    players: {
      w: { id: opts.uid, name: cleanName, connected: true, elo: opts.playerElo },
      b: null,
    },
    spectatorCount: 0,
    game,
    drawOfferBy: null,
    chat: [],
    customLoadouts: { w: opts.mode === 'custom' ? opts.loadout : [], b: [] },
    lastTickAt: now,
    seq: 1,
    customFen: opts.customFen,
  };

  // Cache static custom piece artwork locally so the room doc itself stays tiny (< 4 KB)
  const hasCustomPieces = Object.keys(registry).length > 0;
  roomPiecesCache.set(code, registry);
  const slimPayload = serializeSlimSnapshot(snapshot);
  if (slimPayload.length > 780000) {
    clearRoomCache(code);
    throw new Error('Room state exceeds size limit. Try smaller piece artwork.');
  }

  try {
    await setDoc(doc(db, 'rooms', code), {
      code,
      mode: game.mode,
      status: 'waiting',
      whiteUid: opts.uid,
      whiteName: cleanName,
      blackUid: null,
      blackName: null,
      timeControlLabel: opts.timeControl.label.slice(0, 40),
      customCount: Object.keys(registry).length,
      snapshotJson: slimPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (hasCustomPieces) {
      const metaSaved = await saveRoomPiecesMeta(code, registry);
      if (!metaSaved) {
        // Fallback: embed pieces into room snapshot if meta subdoc write failed
        roomPiecesCache.delete(code);
        await updateDoc(doc(db, 'rooms', code), {
          snapshotJson: JSON.stringify(snapshot),
          updatedAt: serverTimestamp(),
        });
      }
    }
    return { code, snapshot };
  } catch (err) {
    clearRoomCache(code);
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function joinFirestoreRoom(opts: {
  code: string;
  uid: string;
  playerName: string;
  playerElo?: number;
  customPieces: CustomPieceDef[];
  loadout: CustomSlotAssignment[];
}): Promise<{ snapshot: FirestoreRoomSnapshot; role: PieceColor | 'spectator' }> {
  const code = opts.code.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) {
    throw new Error(`Invalid room code "${code}". Room codes are 6 letters/numbers.`);
  }
  const path = `rooms/${code}`;
  const cleanName = (opts.playerName.trim() || 'Player').slice(0, 40);
  const roomRef = doc(db, 'rooms', code);

  // Preload static custom piece artwork once before transaction
  const preloadedPieces = await loadRoomPiecesMeta(code);

  try {
    const result = await runTransaction(db, async (tx) => {
      const docSnap = await tx.get(roomRef);
      if (!docSnap.exists()) {
        throw new Error(`Room "${code}" not found.`);
      }
      const data = docSnap.data() as RoomDocPayload;
      const snapshot = hydrateSnapshot(code, data.snapshotJson, preloadedPieces);

      const isDocJoinable = data.status === 'waiting' || data.status === 'active';
      const isGameJoinable =
        snapshot.game.status === 'waiting' || snapshot.game.status === 'active';
      if (!isDocJoinable || !isGameJoinable) {
        throw new Error(`Room "${code}" has already ended.`);
      }

      if (data.whiteUid === opts.uid) {
        if (snapshot.players.w) {
          snapshot.players.w.connected = true;
          snapshot.players.w.name = cleanName;
          if (opts.playerElo !== undefined) snapshot.players.w.elo = opts.playerElo;
        }
        return { snapshot, role: 'w' as const, updatedRegistry: null as Record<string, CustomPieceDef> | null };
      }

      if (data.blackUid === opts.uid) {
        if (snapshot.players.b) {
          snapshot.players.b.connected = true;
          snapshot.players.b.name = cleanName;
          if (opts.playerElo !== undefined) snapshot.players.b.elo = opts.playerElo;
        }
        return { snapshot, role: 'b' as const, updatedRegistry: null as Record<string, CustomPieceDef> | null };
      }

      if (data.blackUid === null) {
        if (data.status !== 'waiting' || snapshot.game.status !== 'waiting') {
          throw new Error(`Room "${code}" is no longer accepting players.`);
        }
        const now = Date.now();
        snapshot.players.b = {
          id: opts.uid,
          name: cleanName,
          connected: true,
          elo: opts.playerElo,
        };

        const registry: Record<string, CustomPieceDef> = {
          ...preloadedPieces,
          ...(snapshot.game.customPieces || {}),
        };
        let registryDirty = false;

        if (snapshot.customFen) {
          const used = pickUsedCustomPieces(opts.customPieces, [], snapshot.customFen);
          for (const [id, def] of Object.entries(used)) {
            if (!registry[id]) {
              registry[id] = def;
              registryDirty = true;
            }
          }
          snapshot.game.customPieces = registry;
          snapshot.game.status = 'active';
        } else if (snapshot.mode === 'custom') {
          const used = pickUsedCustomPieces(opts.customPieces, opts.loadout);
          for (const [id, def] of Object.entries(used)) {
            registry[id] = def;
            registryDirty = true;
          }
          const mirrored = opts.loadout.map((s) => ({
            square: mirrorSquareForBlack(s.square),
            customId: s.customId,
          }));
          snapshot.customLoadouts.b = mirrored;
          snapshot.game = createInitialGameState('custom', {
            customPieces: registry,
            whiteLoadout: snapshot.customLoadouts.w,
            blackLoadout: mirrored,
          });
        } else {
          snapshot.game.status = 'active';
        }

        snapshot.game.effects = [];
        snapshot.lastTickAt = now;
        snapshot.seq = (snapshot.seq || 0) + 1;
        snapshot.chat = [
          ...snapshot.chat.slice(-40),
          {
            id: nextId('chat'),
            sender: 'Match',
            color: 'spectator' as const,
            text: `${cleanName} joined as Black. Match started!`,
            timestamp: now,
          },
        ];

        const snapshotJson = serializeSlimSnapshot(snapshot);
        if (snapshotJson.length > 780000) {
          throw new Error('Combined custom piece images exceed room size limit. Use smaller artwork.');
        }

        tx.update(roomRef, {
          blackUid: opts.uid,
          blackName: cleanName,
          status: 'active',
          customCount: Object.keys(registry).length,
          snapshotJson,
          updatedAt: serverTimestamp(),
        });

        return {
          snapshot,
          role: 'b' as const,
          updatedRegistry: registryDirty ? registry : null,
        };
      }

      return { snapshot, role: 'spectator' as const, updatedRegistry: null as Record<string, CustomPieceDef> | null };
    });

    if (result.updatedRegistry) {
      await saveRoomPiecesMeta(code, result.updatedRegistry);
    } else if (Object.keys(preloadedPieces).length > 0) {
      roomPiecesCache.set(code, preloadedPieces);
    }

    return { snapshot: result.snapshot, role: result.role };
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('not found') ||
        err.message.includes('Invalid room code') ||
        err.message.includes('already ended') ||
        err.message.includes('no longer accepting') ||
        err.message.includes('size limit'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function subscribeFirestoreRoom(
  code: string,
  uid: string,
  onState: (snapshot: FirestoreRoomSnapshot, role: PieceColor | 'spectator') => void,
  onClosed: () => void,
  onError: (msg: string) => void,
): Unsubscribe {
  const roomRef = doc(db, 'rooms', code);
  const metaRef = doc(db, 'rooms', code, 'meta', 'pieces');
  let lastCustomCount = -1;

  // Listen to static piece meta once (and only re-hydrate when Black adds new custom pieces on join)
  const unsubMeta = onSnapshot(
    metaRef,
    (metaSnap) => {
      if (!metaSnap.exists()) return;
      try {
        const data = metaSnap.data() as RoomPiecesMetaPayload;
        const parsed = JSON.parse(data.piecesJson) as Record<string, CustomPieceDef>;
        roomPiecesCache.set(code, parsed);
      } catch {
        // non-fatal
      }
    },
    () => {
      // non-fatal fallback to embedded pieces
    },
  );

  const unsubRoom = onSnapshot(
    roomRef,
    { includeMetadataChanges: false },
    (docSnap) => {
      if (!docSnap.exists()) {
        onClosed();
        return;
      }
      try {
        const data = docSnap.data() as RoomDocPayload;
        const role: PieceColor | 'spectator' =
          data.whiteUid === uid ? 'w' : data.blackUid === uid ? 'b' : 'spectator';
        const snapshot = hydrateSnapshot(code, data.snapshotJson);

        // If customCount grew and cache doesn't match yet, fetch meta cleanly once
        if (data.customCount > 0 && data.customCount !== lastCustomCount) {
          lastCustomCount = data.customCount;
          const cachedCount = Object.keys(roomPiecesCache.get(code) ?? {}).length;
          if (cachedCount < data.customCount) {
            void loadRoomPiecesMeta(code).then((pieces) => {
              if (Object.keys(pieces).length > 0) {
                onState({ ...snapshot, game: { ...snapshot.game, customPieces: pieces } }, role);
              }
            });
          }
        }

        onState(snapshot, role);
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Failed to parse room state.');
      }
    },
    (err) => {
      onError(err.message);
    },
  );

  return () => {
    unsubRoom();
    unsubMeta();
  };
}

/**
 * Fast direct `updateDoc` commit (single network round-trip — NO extra transaction read!).
 * Used for moves, drops, abilities, draw offers, resign, chat, and timeout.
 */
export async function commitFirestoreSnapshot(
  code: string,
  nextSnap: FirestoreRoomSnapshot,
): Promise<void> {
  const path = `rooms/${code}`;
  const snapshotJson = serializeSlimSnapshot(nextSnap);
  if (snapshotJson.length > 780000) {
    throw new Error('Room payload limit reached.');
  }
  const cachedPieces = roomPiecesCache.get(code);
  const customCount = cachedPieces
    ? Object.keys(cachedPieces).length
    : Object.keys(nextSnap.game.customPieces || {}).length;

  try {
    await updateDoc(doc(db, 'rooms', code), {
      status: nextSnap.game.status,
      customCount,
      snapshotJson,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function sendFirestoreRematch(code: string, uid: string): Promise<void> {
  const path = `rooms/${code}`;
  const roomRef = doc(db, 'rooms', code);
  const preloadedPieces = await loadRoomPiecesMeta(code);

  try {
    await runTransaction(db, async (tx) => {
      const docSnap = await tx.get(roomRef);
      if (!docSnap.exists()) throw new Error('Room closed.');
      const data = docSnap.data() as RoomDocPayload;
      if (data.whiteUid !== uid && data.blackUid !== uid) return;

      const snap = hydrateSnapshot(code, data.snapshotJson, preloadedPieces);
      if (snap.game.status === 'active' || snap.game.status === 'waiting') return;

      const prevW = snap.players.w;
      const prevB = snap.players.b;
      snap.players.w = prevB;
      snap.players.b = prevW;

      const prevWL = snap.customLoadouts.w;
      const prevBL = snap.customLoadouts.b;
      const nextWL = prevBL.map((s) => ({ square: mirrorSquareForBlack(s.square), customId: s.customId }));
      const nextBL = prevWL.map((s) => ({ square: mirrorSquareForBlack(s.square), customId: s.customId }));
      snap.customLoadouts = { w: nextWL, b: nextBL };

      const registry = { ...preloadedPieces, ...(snap.game.customPieces || {}) };
      if (snap.customFen) {
        const parsed = parseCustomFEN(snap.customFen, snap.mode, registry);
        snap.game = parsed.ok
          ? parsed.state
          : createInitialGameState(snap.mode, { customPieces: registry });
      } else {
        snap.game = createInitialGameState(snap.mode, {
          customPieces: registry,
          whiteLoadout: nextWL,
          blackLoadout: nextBL,
        });
      }
      snap.game.effects = [];
      snap.clocks = { w: snap.timeControl.initialSeconds, b: snap.timeControl.initialSeconds };
      snap.drawOfferBy = null;
      snap.lastTickAt = Date.now();
      snap.seq = (snap.seq || 0) + 1;

      const snapshotJson = serializeSlimSnapshot(snap);
      const updateFields: Record<string, unknown> = {
        status: snap.game.status,
        customCount: Object.keys(registry).length,
        snapshotJson,
        updatedAt: serverTimestamp(),
      };
      if (data.blackUid) {
        updateFields.whiteUid = data.blackUid;
        updateFields.blackUid = data.whiteUid;
        updateFields.whiteName = data.blackName || 'White';
        updateFields.blackName = data.whiteName || 'Black';
      }
      tx.update(roomRef, updateFields);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function sendFirestoreTimeout(
  code: string,
  snap: FirestoreRoomSnapshot,
  flaggedColor: PieceColor,
): Promise<void> {
  if (snap.game.status !== 'active' || snap.game.turn !== flaggedColor) return;
  const next = cloneSnapMeta(snap);
  next.clocks[flaggedColor] = 0;
  next.game = {
    ...snap.game,
    status: 'victory',
    winner: enemyOf(flaggedColor),
    endReason: `${flaggedColor === 'w' ? 'White' : 'Black'} ran out of time.`,
    effects: [],
  };
  next.lastTickAt = Date.now();
  next.seq = (snap.seq || 0) + 1;
  await commitFirestoreSnapshot(code, next);
}

export async function leaveFirestoreWaitingRoom(code: string, uid: string): Promise<void> {
  const roomRef = doc(db, 'rooms', code);
  clearRoomCache(code);
  try {
    // Delete meta/pieces first while parent room doc still exists for participant rule check
    try {
      await deleteDoc(doc(db, 'rooms', code, 'meta', 'pieces'));
    } catch {
      // ignore if meta doc wasn't created or already gone
    }
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const data = snap.data() as RoomDocPayload;
      if (data.whiteUid === uid && data.status === 'waiting') {
        tx.delete(roomRef);
      }
    });
  } catch {
    try {
      await deleteDoc(roomRef);
    } catch {
      // ignore if already started or deleted
    }
  }
}

/**
 * Deletes waiting rooms hosted by `uid` and closes active rooms where `uid` is a participant.
 * Never touches rooms belonging exclusively to other players.
 */
export async function clearMyOpenFirestoreRooms(uid: string): Promise<{ deleted: number; closed: number }> {
  const path = 'rooms';
  let deleted = 0;
  let closed = 0;
  try {
    const q = query(
      collection(db, 'rooms'),
      where('status', 'in', ['waiting', 'active']),
      limit(25),
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      const data = d.data() as RoomDocPayload;
      const code = String(data.code || d.id);
      if (data.status === 'waiting' && data.whiteUid === uid) {
        try {
          await deleteDoc(doc(db, 'rooms', code, 'meta', 'pieces'));
        } catch {
          // ignore if meta doc doesn't exist
        }
        try {
          await deleteDoc(doc(db, 'rooms', code));
          clearRoomCache(code);
          deleted++;
        } catch {
          // skip if room changed concurrently
        }
      } else if (
        data.status === 'active' &&
        (data.whiteUid === uid || data.blackUid === uid)
      ) {
        try {
          const hydrated = hydrateSnapshot(code, data.snapshotJson);
          hydrated.game = {
            ...hydrated.game,
            status: 'draw',
            winner: 'draw',
            endReason: 'Room closed.',
            effects: [],
          };
          hydrated.drawOfferBy = null;
          hydrated.lastTickAt = Date.now();
          hydrated.seq = (hydrated.seq || 0) + 1;
          await commitFirestoreSnapshot(code, hydrated);
          clearRoomCache(code);
          closed++;
        } catch {
          // skip if room changed concurrently
        }
      }
    }
    return { deleted, closed };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}
