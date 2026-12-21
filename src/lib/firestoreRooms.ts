import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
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
 * Only packs custom pieces referenced by the loadout/FEN into the Firestore
 * room document so documents stay well under the 1MB Firestore limit.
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

function parseSnapshot(json: string): FirestoreRoomSnapshot {
  const parsed = JSON.parse(json) as FirestoreRoomSnapshot;
  return parsed;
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

export async function listOpenFirestoreRooms(): Promise<RoomSummary[]> {
  const path = 'rooms';
  try {
    const q = query(collection(db, 'rooms'), limit(25));
    const snap = await getDocs(q);
    const list: RoomSummary[] = snap.docs.map((d) => {
      const data = d.data() as RoomDocPayload;
      return {
        code: String(data.code || d.id),
        mode: (data.mode as ChessMode) || 'standard',
        timeControl: { label: data.timeControlLabel || 'Rapid 5+3', initialSeconds: 0, incrementSeconds: 0 },
        whiteName: String(data.whiteName || 'Open Seat'),
        blackName: data.blackName ? String(data.blackName) : null,
        spectatorCount: 0,
        status: data.status || 'waiting',
        customCount: Number(data.customCount ?? 0),
        createdAt: toMillis(data.createdAt),
      };
    });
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
    customFen: opts.customFen,
  };

  const snapshotJson = JSON.stringify(snapshot);
  if (snapshotJson.length > 780000) {
    throw new Error('Custom pieces in this room are too large to sync. Try smaller piece artwork.');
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
      snapshotJson,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { code, snapshot };
  } catch (err) {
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

  try {
    return await runTransaction(db, async (tx) => {
      const docSnap = await tx.get(roomRef);
      if (!docSnap.exists()) {
        throw new Error(`Room "${code}" not found.`);
      }
      const data = docSnap.data() as RoomDocPayload;
      const snapshot = parseSnapshot(data.snapshotJson);

      if (data.whiteUid === opts.uid) {
        if (snapshot.players.w) {
          snapshot.players.w.connected = true;
          snapshot.players.w.name = cleanName;
          if (opts.playerElo !== undefined) snapshot.players.w.elo = opts.playerElo;
        }
        return { snapshot, role: 'w' as const };
      }

      if (data.blackUid === opts.uid) {
        if (snapshot.players.b) {
          snapshot.players.b.connected = true;
          snapshot.players.b.name = cleanName;
          if (opts.playerElo !== undefined) snapshot.players.b.elo = opts.playerElo;
        }
        return { snapshot, role: 'b' as const };
      }

      if (data.blackUid === null) {
        const now = Date.now();
        snapshot.players.b = {
          id: opts.uid,
          name: cleanName,
          connected: true,
          elo: opts.playerElo,
        };

        const registry: Record<string, CustomPieceDef> = { ...(snapshot.game.customPieces || {}) };
        if (snapshot.customFen) {
          const used = pickUsedCustomPieces(opts.customPieces, [], snapshot.customFen);
          for (const [id, def] of Object.entries(used)) {
            if (!registry[id]) registry[id] = def;
          }
          snapshot.game.customPieces = registry;
          snapshot.game.status = 'active';
        } else if (snapshot.mode === 'custom') {
          const used = pickUsedCustomPieces(opts.customPieces, opts.loadout);
          for (const [id, def] of Object.entries(used)) {
            registry[id] = def;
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

        const snapshotJson = JSON.stringify(snapshot);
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

        return { snapshot, role: 'b' as const };
      }

      return { snapshot, role: 'spectator' as const };
    });
  } catch (err) {
    if (err instanceof Error && (err.message.includes('not found') || err.message.includes('Invalid room code') || err.message.includes('size limit'))) {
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
  return onSnapshot(
    roomRef,
    (docSnap) => {
      if (!docSnap.exists()) {
        onClosed();
        return;
      }
      try {
        const data = docSnap.data() as RoomDocPayload;
        const snapshot = parseSnapshot(data.snapshotJson);
        const role: PieceColor | 'spectator' =
          data.whiteUid === uid ? 'w' : data.blackUid === uid ? 'b' : 'spectator';
        onState(snapshot, role);
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Failed to parse room state.');
      }
    },
    (err) => {
      onError(err.message);
    },
  );
}

async function mutateRoom(
  code: string,
  uid: string,
  mutator: (data: RoomDocPayload, snap: FirestoreRoomSnapshot, role: PieceColor) => {
    nextSnap: FirestoreRoomSnapshot;
    swapSeats?: boolean;
  } | null,
): Promise<void> {
  const path = `rooms/${code}`;
  const roomRef = doc(db, 'rooms', code);
  try {
    await runTransaction(db, async (tx) => {
      const docSnap = await tx.get(roomRef);
      if (!docSnap.exists()) throw new Error('Room closed.');
      const data = docSnap.data() as RoomDocPayload;
      const role: PieceColor | null =
        data.whiteUid === uid ? 'w' : data.blackUid === uid ? 'b' : null;
      if (!role) return;

      const snap = parseSnapshot(data.snapshotJson);
      const outcome = mutator(data, snap, role);
      if (!outcome) return;

      const { nextSnap, swapSeats } = outcome;
      const snapshotJson = JSON.stringify(nextSnap);
      if (snapshotJson.length > 780000) {
        throw new Error('Room payload limit reached.');
      }

      const updateFields: Record<string, unknown> = {
        status: nextSnap.game.status,
        customCount: Object.keys(nextSnap.game.customPieces || {}).length,
        snapshotJson,
        updatedAt: serverTimestamp(),
      };
      if (swapSeats && data.blackUid) {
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

export function sendFirestoreMove(
  code: string,
  uid: string,
  from: SquareCoord,
  to: SquareCoord,
  promotion?: StandardPieceType,
): Promise<void> {
  return mutateRoom(code, uid, (_data, snap, role) => {
    if (snap.game.status !== 'active' || snap.game.turn !== role) return null;
    const now = Date.now();
    deductClock(snap, role, now);
    const res = applyMove(snap.game, from, to, promotion);
    if (!res.ok) throw new Error(res.error || 'Illegal move.');
    applyIncrement(snap, role);
    snap.game = res.state;
    snap.drawOfferBy = null;
    snap.lastTickAt = now;
    return { nextSnap: snap };
  });
}

export function sendFirestoreDrop(
  code: string,
  uid: string,
  pieceType: StandardPieceType,
  to: SquareCoord,
): Promise<void> {
  return mutateRoom(code, uid, (_data, snap, role) => {
    if (snap.game.status !== 'active' || snap.game.turn !== role) return null;
    const now = Date.now();
    deductClock(snap, role, now);
    const res = applyDrop(snap.game, pieceType, to);
    if (!res.ok) throw new Error(res.error || 'Illegal drop.');
    applyIncrement(snap, role);
    snap.game = res.state;
    snap.drawOfferBy = null;
    snap.lastTickAt = now;
    return { nextSnap: snap };
  });
}

export function sendFirestoreAbility(
  code: string,
  uid: string,
  req: ActiveAbilityRequest,
): Promise<void> {
  return mutateRoom(code, uid, (_data, snap, role) => {
    if (snap.game.status !== 'active' || snap.game.turn !== role) return null;
    const now = Date.now();
    deductClock(snap, role, now);
    const res = applyAbility(snap.game, req);
    if (!res.ok) throw new Error(res.error || 'Invalid ability.');
    applyIncrement(snap, role);
    snap.game = res.state;
    snap.drawOfferBy = null;
    snap.lastTickAt = now;
    return { nextSnap: snap };
  });
}

export function sendFirestoreResign(code: string, uid: string): Promise<void> {
  return mutateRoom(code, uid, (_data, snap, role) => {
    if (snap.game.status !== 'active') return null;
    snap.game.status = 'victory';
    snap.game.winner = enemyOf(role);
    snap.game.endReason = `${role === 'w' ? 'White' : 'Black'} resigned.`;
    snap.lastTickAt = Date.now();
    return { nextSnap: snap };
  });
}

export function sendFirestoreDrawOffer(code: string, uid: string): Promise<void> {
  return mutateRoom(code, uid, (_data, snap, role) => {
    if (snap.game.status !== 'active') return null;
    snap.drawOfferBy = role;
    return { nextSnap: snap };
  });
}

export function sendFirestoreDrawAccept(code: string, uid: string): Promise<void> {
  return mutateRoom(code, uid, (_data, snap, role) => {
    if (snap.game.status !== 'active' || !snap.drawOfferBy || snap.drawOfferBy === role) return null;
    snap.game.status = 'draw';
    snap.game.winner = 'draw';
    snap.game.endReason = 'Draw by agreement.';
    snap.drawOfferBy = null;
    snap.lastTickAt = Date.now();
    return { nextSnap: snap };
  });
}

export function sendFirestoreRematch(code: string, uid: string): Promise<void> {
  return mutateRoom(code, uid, (_data, snap) => {
    if (snap.game.status === 'active' || snap.game.status === 'waiting') return null;
    const prevW = snap.players.w;
    const prevB = snap.players.b;
    snap.players.w = prevB;
    snap.players.b = prevW;

    const prevWL = snap.customLoadouts.w;
    const prevBL = snap.customLoadouts.b;
    const nextWL = prevBL.map((s) => ({ square: mirrorSquareForBlack(s.square), customId: s.customId }));
    const nextBL = prevWL.map((s) => ({ square: mirrorSquareForBlack(s.square), customId: s.customId }));
    snap.customLoadouts = { w: nextWL, b: nextBL };

    const registry = snap.game.customPieces || {};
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
    return { nextSnap: snap, swapSeats: true };
  });
}

export function sendFirestoreChat(
  code: string,
  uid: string,
  senderName: string,
  text: string,
): Promise<void> {
  const clean = text.trim().slice(0, 240);
  if (!clean) return Promise.resolve();
  return mutateRoom(code, uid, (_data, snap, role) => {
    snap.chat = [
      ...snap.chat.slice(-40),
      {
        id: nextId('chat'),
        sender: (senderName.trim() || 'Player').slice(0, 40),
        color: role,
        text: clean,
        timestamp: Date.now(),
      },
    ];
    return { nextSnap: snap };
  });
}

export function sendFirestoreTimeout(
  code: string,
  uid: string,
  flaggedColor: PieceColor,
): Promise<void> {
  return mutateRoom(code, uid, (_data, snap) => {
    if (snap.game.status !== 'active' || snap.game.turn !== flaggedColor) return null;
    snap.clocks[flaggedColor] = 0;
    snap.game.status = 'victory';
    snap.game.winner = enemyOf(flaggedColor);
    snap.game.endReason = `${flaggedColor === 'w' ? 'White' : 'Black'} ran out of time.`;
    snap.lastTickAt = Date.now();
    return { nextSnap: snap };
  });
}

export async function leaveFirestoreWaitingRoom(code: string, uid: string): Promise<void> {
  const roomRef = doc(db, 'rooms', code);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const data = snap.data() as RoomDocPayload;
      if (data.whiteUid === uid && data.status === 'waiting') {
        tx.delete(roomRef);
      }
    });
  } catch {
    // Non-fatal cleanup
    try {
      await deleteDoc(roomRef);
    } catch {
      // ignore if already started or deleted
    }
  }
}
