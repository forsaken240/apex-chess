import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import type { ChessMode, CustomPieceDef, ModeEloMap, OpponentType } from '../shared/types';
import {
  computeMatchEloUpdate,
  createDefaultModeElos,
  DEFAULT_ELO,
  normalizeModeElos,
} from './elo';
import { db, handleFirestoreError, OperationType } from './firebase';

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  elo: number;
  eloStandard: number;
  eloCustom: number;
  modeElos: ModeEloMap;
  wins: number;
  losses: number;
  draws: number;
  gamesPlayed: number;
  createdAt?: number;
  updatedAt?: number;
}

export interface SavedPosition {
  id: string;
  name: string;
  fen: string;
  createdAt: number;
}

export interface MatchHistoryRecord {
  id: string;
  mode: string;
  opponentName: string;
  opponentType: OpponentType;
  result: 'win' | 'loss' | 'draw';
  eloBefore: number;
  eloAfter: number;
  eloDelta: number;
  endReason?: string;
  plies: number;
  createdAt: number;
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
  return cleaned || `id-${Date.now().toString(36)}`;
}

function stripUndefinedDeep<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return val;
}

/**
 * Ensures the signed-in Google user has a public Elo profile (no PII)
 * and a private owner-only account document storing their email.
 */
export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const profilePath = `users/${user.uid}`;
  const privatePath = `users/${user.uid}/private/account`;
  const profileRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'users', user.uid, 'private', 'account');

  try {
    const snap = await getDoc(profileRef);
    const cleanEmail = (user.email || 'user@local').slice(0, 200);

    if (!snap.exists()) {
      const displayName = (user.displayName?.trim() || 'Player').slice(0, 40);
      const photoURL = (user.photoURL || '').slice(0, 500);
      const batch = writeBatch(db);
      const defaultModes = createDefaultModeElos(DEFAULT_ELO);
      const createPayload: Record<string, unknown> = {
        uid: user.uid,
        displayName,
        elo: DEFAULT_ELO,
        eloStandard: DEFAULT_ELO,
        eloCustom: DEFAULT_ELO,
        modeElos: defaultModes,
        wins: 0,
        losses: 0,
        draws: 0,
        gamesPlayed: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (photoURL) createPayload.photoURL = photoURL;

      batch.set(profileRef, createPayload);
      batch.set(privateRef, {
        uid: user.uid,
        email: cleanEmail,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      return {
        uid: user.uid,
        displayName,
        photoURL: photoURL || undefined,
        elo: DEFAULT_ELO,
        eloStandard: DEFAULT_ELO,
        eloCustom: DEFAULT_ELO,
        modeElos: defaultModes,
        wins: 0,
        losses: 0,
        draws: 0,
        gamesPlayed: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
    }

    const d = snap.data();
    // Ensure private doc exists cleanly without overwriting profile Elo
    try {
      const privSnap = await getDoc(privateRef);
      if (!privSnap.exists()) {
        await setDoc(privateRef, {
          uid: user.uid,
          email: cleanEmail,
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-fatal if private doc already synced
    }

    const eloStandard = Number(d.eloStandard ?? DEFAULT_ELO);
    const eloCustom = Number(d.eloCustom ?? DEFAULT_ELO);
    return {
      uid: String(d.uid || user.uid),
      displayName: String(d.displayName || user.displayName || 'Player'),
      photoURL: typeof d.photoURL === 'string' && d.photoURL ? d.photoURL : undefined,
      elo: Number(d.elo ?? DEFAULT_ELO),
      eloStandard,
      eloCustom,
      modeElos: normalizeModeElos(d.modeElos, eloStandard, eloCustom),
      wins: Number(d.wins ?? 0),
      losses: Number(d.losses ?? 0),
      draws: Number(d.draws ?? 0),
      gamesPlayed: Number(d.gamesPlayed ?? 0),
      createdAt: toMillis(d.createdAt),
      updatedAt: toMillis(d.updatedAt),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${profilePath} | ${privatePath}`);
  }
}

export async function updateUserDisplayName(
  uid: string,
  displayName: string,
  photoURL?: string,
): Promise<void> {
  const path = `users/${uid}`;
  const cleanName = displayName.trim().slice(0, 40) || 'Player';
  try {
    const payload: Record<string, unknown> = {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    };
    if (photoURL !== undefined) {
      payload.photoURL = photoURL.slice(0, 500);
    }
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Loads all cloud-saved custom chess pieces belonging to the authenticated user.
 */
export async function loadUserCustomPieces(uid: string): Promise<CustomPieceDef[]> {
  const path = `users/${uid}/customPieces`;
  try {
    const q = query(
      collection(db, 'users', uid, 'customPieces'),
      where('ownerId', '==', uid),
      limit(100),
    );
    const snap = await getDocs(q);
    const list: CustomPieceDef[] = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        name: String(d.name || 'Custom Piece'),
        symbol: String(d.symbol || 'CP'),
        imageUrl: String(d.imageUrl || ''),
        summary: String(d.summary || ''),
        materialValue: Number(d.materialValue ?? 10),
        movement: d.movement as CustomPieceDef['movement'],
        abilities: Array.isArray(d.abilities) ? (d.abilities as CustomPieceDef['abilities']) : [],
        promptHistory: Array.isArray(d.promptHistory) ? (d.promptHistory as string[]) : undefined,
        createdAt: toMillis(d.createdAt),
      };
    });
    return list.sort((a, b) => b.createdAt - a.createdAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

/**
 * Saves or updates a custom piece in Firestore adhering strictly to blueprint bounds.
 */
export async function saveCustomPieceToCloud(uid: string, piece: CustomPieceDef): Promise<void> {
  const safeId = sanitizeId(piece.id);
  const path = `users/${uid}/customPieces/${safeId}`;
  const docRef = doc(db, 'users', uid, 'customPieces', safeId);

  const safeImageUrl =
    piece.imageUrl.length <= 180000 ? piece.imageUrl : '';

  const baseFields: Record<string, unknown> = {
    name: (piece.name.trim() || 'Custom Piece').slice(0, 50),
    symbol: (piece.symbol.trim() || 'CP').slice(0, 3).toUpperCase(),
    imageUrl: safeImageUrl,
    summary: (piece.summary || '').slice(0, 600),
    materialValue: Math.max(1, Math.min(1000, Number(piece.materialValue) || 10)),
    movement: stripUndefinedDeep(piece.movement),
    abilities: stripUndefinedDeep((piece.abilities || []).slice(0, 100)),
    updatedAt: serverTimestamp(),
  };

  if (Array.isArray(piece.promptHistory) && piece.promptHistory.length > 0) {
    baseFields.promptHistory = piece.promptHistory
      .slice(0, 50)
      .map((s) => String(s).slice(0, 4000));
  }

  try {
    const existing = await getDoc(docRef);
    if (existing.exists()) {
      await updateDoc(docRef, baseFields);
    } else {
      await setDoc(docRef, {
        ...baseFields,
        id: safeId,
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCustomPieceFromCloud(uid: string, pieceId: string): Promise<void> {
  const safeId = sanitizeId(pieceId);
  const path = `users/${uid}/customPieces/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'customPieces', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

/**
 * Loads saved FEN positions for the user.
 */
export async function loadSavedPositionsFromCloud(uid: string): Promise<SavedPosition[]> {
  const path = `users/${uid}/savedPositions`;
  try {
    const q = query(
      collection(db, 'users', uid, 'savedPositions'),
      where('ownerId', '==', uid),
      limit(100),
    );
    const snap = await getDocs(q);
    const list: SavedPosition[] = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        name: String(d.name || 'Saved Position'),
        fen: String(d.fen || ''),
        createdAt: toMillis(d.createdAt),
      };
    });
    return list.sort((a, b) => b.createdAt - a.createdAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function savePositionToCloud(uid: string, pos: SavedPosition): Promise<void> {
  const safeId = sanitizeId(pos.id);
  const path = `users/${uid}/savedPositions/${safeId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'savedPositions', safeId), {
      id: safeId,
      ownerId: uid,
      name: (pos.name.trim() || 'Saved Position').slice(0, 60),
      fen: pos.fen.trim().slice(0, 600),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deletePositionFromCloud(uid: string, positionId: string): Promise<void> {
  const safeId = sanitizeId(positionId);
  const path = `users/${uid}/savedPositions/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'savedPositions', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export interface RecordMatchInput {
  mode: ChessMode;
  opponentName: string;
  opponentType: OpponentType;
  opponentElo: number;
  result: 'win' | 'loss' | 'draw';
  endReason?: string;
  plies: number;
}

/**
 * Atomically records match history and updates the player's Elo ratings and W/L/D counters.
 */
export async function recordMatchAndUpdateElo(
  uid: string,
  currentProfile: UserProfile,
  input: RecordMatchInput,
): Promise<{ profile: UserProfile; match: MatchHistoryRecord }> {
  const matchId = sanitizeId(`m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`);
  const matchPath = `users/${uid}/matches/${matchId}`;
  const profileRef = doc(db, 'users', uid);
  const matchRef = doc(db, 'users', uid, 'matches', matchId);

  const eloUpdate = computeMatchEloUpdate(
    {
      elo: currentProfile.elo,
      eloStandard: currentProfile.eloStandard,
      eloCustom: currentProfile.eloCustom,
      modeElos: currentProfile.modeElos,
    },
    input.opponentElo,
    input.mode,
    input.result,
  );

  const nextWins = currentProfile.wins + (input.result === 'win' ? 1 : 0);
  const nextLosses = currentProfile.losses + (input.result === 'loss' ? 1 : 0);
  const nextDraws = currentProfile.draws + (input.result === 'draw' ? 1 : 0);
  const nextGames = currentProfile.gamesPlayed + 1;

  const matchPayload: Record<string, unknown> = {
    id: matchId,
    ownerId: uid,
    mode: input.mode.slice(0, 32),
    opponentName: (input.opponentName.trim() || 'Opponent').slice(0, 60),
    opponentType: input.opponentType,
    result: input.result,
    eloBefore: eloUpdate.eloBefore,
    eloAfter: eloUpdate.eloAfter,
    eloDelta: eloUpdate.eloDelta,
    plies: Math.max(0, Math.min(2000, Math.round(input.plies))),
    createdAt: serverTimestamp(),
  };
  if (input.endReason) {
    matchPayload.endReason = input.endReason.slice(0, 160);
  }

  try {
    const batch = writeBatch(db);
    batch.set(matchRef, matchPayload);
    batch.update(profileRef, {
      elo: eloUpdate.nextOverall,
      eloStandard: eloUpdate.nextStandard,
      eloCustom: eloUpdate.nextCustom,
      modeElos: eloUpdate.nextModeElos,
      wins: nextWins,
      losses: nextLosses,
      draws: nextDraws,
      gamesPlayed: nextGames,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    const updatedProfile: UserProfile = {
      ...currentProfile,
      elo: eloUpdate.nextOverall,
      eloStandard: eloUpdate.nextStandard,
      eloCustom: eloUpdate.nextCustom,
      modeElos: eloUpdate.nextModeElos,
      wins: nextWins,
      losses: nextLosses,
      draws: nextDraws,
      gamesPlayed: nextGames,
      updatedAt: Date.now(),
    };
    const record: MatchHistoryRecord = {
      id: matchId,
      mode: input.mode,
      opponentName: input.opponentName,
      opponentType: input.opponentType,
      result: input.result,
      eloBefore: eloUpdate.eloBefore,
      eloAfter: eloUpdate.eloAfter,
      eloDelta: eloUpdate.eloDelta,
      endReason: input.endReason,
      plies: input.plies,
      createdAt: Date.now(),
    };
    return { profile: updatedProfile, match: record };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, matchPath);
  }
}

export async function loadMatchHistory(uid: string): Promise<MatchHistoryRecord[]> {
  const path = `users/${uid}/matches`;
  try {
    const q = query(
      collection(db, 'users', uid, 'matches'),
      where('ownerId', '==', uid),
      limit(25),
    );
    const snap = await getDocs(q);
    const list: MatchHistoryRecord[] = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        mode: String(d.mode || 'standard'),
        opponentName: String(d.opponentName || 'Opponent'),
        opponentType: (d.opponentType as OpponentType) || 'stockfish',
        result: (d.result as 'win' | 'loss' | 'draw') || 'draw',
        eloBefore: Number(d.eloBefore ?? DEFAULT_ELO),
        eloAfter: Number(d.eloAfter ?? DEFAULT_ELO),
        eloDelta: Number(d.eloDelta ?? 0),
        endReason: typeof d.endReason === 'string' ? d.endReason : undefined,
        plies: Number(d.plies ?? 0),
        createdAt: toMillis(d.createdAt),
      };
    });
    return list.sort((a, b) => b.createdAt - a.createdAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function loadLeaderboard(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(
      collection(db, 'users'),
      orderBy('elo', 'desc'),
      limit(25),
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      const eloStandard = Number(d.eloStandard ?? DEFAULT_ELO);
      const eloCustom = Number(d.eloCustom ?? DEFAULT_ELO);
      return {
        uid: String(d.uid || docSnap.id),
        displayName: String(d.displayName || 'Player'),
        photoURL: typeof d.photoURL === 'string' && d.photoURL ? d.photoURL : undefined,
        elo: Number(d.elo ?? DEFAULT_ELO),
        eloStandard,
        eloCustom,
        modeElos: normalizeModeElos(d.modeElos, eloStandard, eloCustom),
        wins: Number(d.wins ?? 0),
        losses: Number(d.losses ?? 0),
        draws: Number(d.draws ?? 0),
        gamesPlayed: Number(d.gamesPlayed ?? 0),
        createdAt: toMillis(d.createdAt),
        updatedAt: toMillis(d.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}
