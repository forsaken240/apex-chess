import { useCallback, useEffect, useRef, useState } from 'react';
import { Grid3X3, Play, Store, User as UserIcon, Wand2 } from 'lucide-react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { createInitialGameState, enemyOf, parseCustomFEN } from './shared/chessEngine';
import {
  DEFAULT_BOT_LOADOUT,
  DEFAULT_CUSTOM_LOADOUT,
  mirrorSquareForBlack,
  STARTER_CUSTOM_PIECES,
} from './shared/starterPieces';
import {
  TIME_CONTROLS,
  type ActiveAbilityRequest,
  type AppLanguage,
  type BoardTheme,
  type ChessMode,
  type CustomBoardThemeDef,
  type CustomPieceDef,
  type CustomPieceSetDef,
  type CustomSlotAssignment,
  type GameState,
  type OpponentType,
  type PieceColor,
  type RoomSummary,
  type SquareCoord,
  type StandardPieceType,
  type TimeControl,
  type UserPreferences,
} from './shared/types';
import { I18nProvider, isAppLanguage, translate } from './lib/i18n';
import { soundEngine } from './game/soundEngine';
import {
  auth,
  checkGoogleRedirectResult,
  formatAuthError,
  isEmbeddedIframe,
  parseFirestoreErrorMessage,
  signInWithGoogle,
  signInWithGoogleRedirect,
  testConnection,
} from './lib/firebase';
import { approxStockfishElo, DEFAULT_ELO, getModeElo } from './lib/elo';
import {
  deleteCustomPieceFromCloud,
  deletePositionFromCloud,
  ensureUserProfile,
  loadLeaderboard,
  loadMatchHistory,
  loadSavedPositionsFromCloud,
  loadUserCustomPieces,
  recordMatchAndUpdateElo,
  saveCustomPieceToCloud,
  savePositionToCloud,
  updateUserDisplayName,
  type MatchHistoryRecord,
  type SavedPosition,
  type UserProfile,
} from './lib/cloudStore';
import {
  buildOptimisticAbility,
  buildOptimisticChat,
  buildOptimisticDrawAccept,
  buildOptimisticDrawOffer,
  buildOptimisticDrop,
  buildOptimisticMove,
  buildOptimisticResign,
  clearMyOpenFirestoreRooms,
  clearRoomCache,
  commitFirestoreSnapshot,
  createFirestoreRoom,
  joinFirestoreRoom,
  leaveFirestoreWaitingRoom,
  listOpenFirestoreRooms,
  sendFirestoreRematch,
  sendFirestoreTimeout,
  subscribeFirestoreRoom,
  type FirestoreRoomSnapshot,
} from './lib/firestoreRooms';
import {
  deleteUserCustomBoardTheme,
  deleteUserCustomPieceSet,
  loadUserCustomBoardThemes,
  loadUserCustomPieceSets,
  saveUserCustomBoardTheme,
  saveUserCustomPieceSet,
} from './lib/workshopStore';
import { AccountView } from './components/AccountView';
import { BoardEditor } from './components/BoardEditor';
import { BoardThemeProvider } from './components/ChessBoard';
import { PieceAppearanceProvider } from './components/ChessPieces';
import type { BotArmyPreset } from './components/CustomLoadoutEditor';
import { GameView } from './components/GameView';
import { LobbyView } from './components/LobbyView';
import { PieceForge } from './components/PieceForge';
import { WorkshopView } from './components/WorkshopView';

const STORAGE_PIECES_KEY = 'apex_chess_custom_pieces_v1';
const STORAGE_CUSTOM_SETS_KEY = 'apex_chess_custom_sets_v1';
const STORAGE_CUSTOM_THEMES_KEY = 'apex_chess_custom_themes_v1';
const STORAGE_LOADOUT_KEY = 'apex_chess_loadout_v1';
const STORAGE_NAME_KEY = 'apex_chess_player_name_v1';
const STORAGE_THEME_KEY = 'apex_chess_theme_v1';
const STORAGE_PREFS_KEY = 'apex_chess_prefs_v1';

const STORAGE_POSITIONS_KEY = 'apex_chess_saved_positions_v1';

const DEFAULT_PREFERENCES: UserPreferences = {
  pieceSet: 'classic',
  boardTheme: 'walnut',
  customFrame: 'circle',
  showCoordinates: true,
  showTileEffects: true,
  soundEnabled: true,
  premovesEnabled: true,
  showMoveJudgments: true,
  language: 'en',
};

function loadSavedPreferences(): UserPreferences {
  try {
    const legacyTheme = localStorage.getItem(STORAGE_THEME_KEY) as BoardTheme | null;
    const raw = localStorage.getItem(STORAGE_PREFS_KEY);
    if (!raw) {
      return legacyTheme ? { ...DEFAULT_PREFERENCES, boardTheme: legacyTheme } : DEFAULT_PREFERENCES;
    }
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      pieceSet: parsed.pieceSet ?? DEFAULT_PREFERENCES.pieceSet,
      boardTheme: parsed.boardTheme ?? legacyTheme ?? DEFAULT_PREFERENCES.boardTheme,
      customFrame: parsed.customFrame ?? DEFAULT_PREFERENCES.customFrame,
      showCoordinates: parsed.showCoordinates ?? DEFAULT_PREFERENCES.showCoordinates,
      showTileEffects: parsed.showTileEffects ?? DEFAULT_PREFERENCES.showTileEffects,
      soundEnabled: parsed.soundEnabled ?? DEFAULT_PREFERENCES.soundEnabled,
      premovesEnabled: parsed.premovesEnabled ?? DEFAULT_PREFERENCES.premovesEnabled,
      showMoveJudgments: parsed.showMoveJudgments ?? DEFAULT_PREFERENCES.showMoveJudgments,
      language: isAppLanguage(parsed.language) ? parsed.language : DEFAULT_PREFERENCES.language,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

type View = 'lobby' | 'game' | 'forge' | 'editor' | 'workshop' | 'account';

function loadSavedCustomPieceSets(): CustomPieceSetDef[] {
  try {
    const raw = localStorage.getItem(STORAGE_CUSTOM_SETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is CustomPieceSetDef => Boolean(s?.id && s?.name && s?.images && typeof s.images === 'object'),
    );
  } catch {
    return [];
  }
}

function loadSavedCustomBoardThemes(): CustomBoardThemeDef[] {
  try {
    const raw = localStorage.getItem(STORAGE_CUSTOM_THEMES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (t): t is CustomBoardThemeDef =>
        Boolean(t?.id && t?.name && typeof t.light === 'string' && typeof t.dark === 'string'),
    );
  } catch {
    return [];
  }
}

function loadSavedCustomPieces(): CustomPieceDef[] {
  try {
    const raw = localStorage.getItem(STORAGE_PIECES_KEY);
    if (!raw) return STARTER_CUSTOM_PIECES;
    const userCreated = JSON.parse(raw) as CustomPieceDef[];
    const userMap = new Map<string, CustomPieceDef>();
    if (Array.isArray(userCreated)) {
      for (const p of userCreated) {
        if (p?.id && p?.name && Array.isArray(p?.abilities)) {
          const fixedImg =
            typeof p.imageUrl === 'string' && p.imageUrl.startsWith('/src/assets/images/')
              ? p.imageUrl.replace('/src/assets/images/', '/images/')
              : p.imageUrl;
          userMap.set(p.id, { ...p, imageUrl: fixedImg });
        }
      }
    }
    const merged: CustomPieceDef[] = STARTER_CUSTOM_PIECES.map((sp) => userMap.get(sp.id) ?? sp);
    for (const [id, p] of userMap.entries()) {
      if (!STARTER_CUSTOM_PIECES.some((sp) => sp.id === id)) {
        merged.push(p);
      }
    }
    return merged;
  } catch {
    return STARTER_CUSTOM_PIECES;
  }
}

function loadSavedLoadout(): CustomSlotAssignment[] {
  try {
    const raw = localStorage.getItem(STORAGE_LOADOUT_KEY);
    if (!raw) return DEFAULT_CUSTOM_LOADOUT;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : DEFAULT_CUSTOM_LOADOUT;
  } catch {
    return DEFAULT_CUSTOM_LOADOUT;
  }
}

export default function App() {
  const [view, setView] = useState<View>('lobby');
  const [selectedMode, setSelectedMode] = useState<ChessMode>('standard');
  const [timeControl, setTimeControl] = useState<TimeControl>(TIME_CONTROLS[2]); // Rapid 5+3
  const [skillLevel, setSkillLevel] = useState<number>(10);
  const [sideChoice, setSideChoice] = useState<PieceColor | 'random'>('w');
  const [botPreset, setBotPreset] = useState<BotArmyPreset>('mirror');

  const [customPieces, setCustomPieces] = useState<CustomPieceDef[]>(loadSavedCustomPieces);
  const [customPieceSets, setCustomPieceSets] = useState<CustomPieceSetDef[]>(loadSavedCustomPieceSets);
  const [customBoardThemes, setCustomBoardThemes] = useState<CustomBoardThemeDef[]>(
    loadSavedCustomBoardThemes,
  );
  const [sharePieceDraft, setSharePieceDraft] = useState<CustomPieceDef | null>(null);
  const [loadout, setLoadout] = useState<CustomSlotAssignment[]>(loadSavedLoadout);
  const [playerName, setPlayerName] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_NAME_KEY) || 'Guest';
    } catch {
      return 'Guest';
    }
  });
  const [preferences, setPreferences] = useState<UserPreferences>(loadSavedPreferences);
  const theme = preferences.boardTheme;

  const updatePreferences = useCallback((patch: Partial<UserPreferences>) => {
    setPreferences((prev) => ({ ...prev, ...patch }));
  }, []);

  const setTheme = useCallback(
    (nextTheme: BoardTheme | string) => {
      updatePreferences({ boardTheme: nextTheme });
    },
    [updatePreferences],
  );

  // Local / Stockfish match state
  const [opponentType, setOpponentType] = useState<OpponentType>('stockfish');
  const [playerRole, setPlayerRole] = useState<PieceColor | 'spectator' | 'both'>('w');
  const [localGame, setLocalGame] = useState<GameState | null>(null);
  const [localClocks, setLocalClocks] = useState<{ w: number; b: number }>({ w: 300, b: 300 });
  const [activeCustomFen, setActiveCustomFen] = useState<string | null>(null);

  // Real-time Firestore multiplayer state (works natively on Vercel & AI Studio!)
  const roomUnsubRef = useRef<(() => void) | null>(null);
  const roomSnapshotRef = useRef<FirestoreRoomSnapshot | null>(null);
  const pendingSeqRef = useRef<number>(0);
  const timeoutSentRef = useRef<string | null>(null);
  const [openRooms, setOpenRooms] = useState<RoomSummary[]>([]);
  const [roomSnapshot, setRoomSnapshot] = useState<FirestoreRoomSnapshot | null>(null);
  const [mpClocks, setMpClocks] = useState<{ w: number; b: number }>({ w: 0, b: 0 });
  const [toastError, setToastError] = useState<string | null>(null);

  // Auth & Cloud account state
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuggestRedirect, setAuthSuggestRedirect] = useState(false);
  const [isLoadingAccountData, setIsLoadingAccountData] = useState(false);
  const [cloudPositions, setCloudPositions] = useState<SavedPosition[]>([]);
  const [matchHistory, setMatchHistory] = useState<MatchHistoryRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<UserProfile[]>([]);
  const [lastEloChange, setLastEloChange] = useState<{
    eloBefore: number;
    eloAfter: number;
    eloDelta: number;
  } | null>(null);
  const matchSessionIdRef = useRef<string>(`s-${Date.now().toString(36)}`);
  const recordedMatchKeyRef = useRef<string | null>(null);
  const signInInFlightRef = useRef(false);

  const showError = useCallback((msg: string) => {
    setToastError(msg);
    window.setTimeout(() => {
      setToastError((prev) => (prev === msg ? null : prev));
    }, 4000);
  }, []);

  // Verify Firestore connection and handle standalone redirect sign-in results on boot
  useEffect(() => {
    void testConnection();
    if (!isEmbeddedIframe()) {
      void checkGoogleRedirectResult().catch((err) => {
        const formatted = formatAuthError(err);
        setAuthError(formatted.message);
        setAuthSuggestRedirect(false);
      });
    }
  }, []);

  // Subscribe to Google Auth state and sync profile, custom pieces, positions, matches, and leaderboard
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setUser(fbUser);
      setAuthReady(true);

      if (!fbUser) {
        setProfile(null);
        setCloudPositions([]);
        setMatchHistory([]);
        setLeaderboard([]);
        return;
      }

      void (async () => {
        setIsLoadingAccountData(true);
        setAuthError(null);
        try {
          const prof = await ensureUserProfile(fbUser);
          setProfile(prof);
          setPlayerName(prof.displayName);

          // Load cloud custom pieces and merge/upload any local custom pieces
          const cloudPieces = await loadUserCustomPieces(fbUser.uid);
          const cloudIds = new Set(cloudPieces.map((p) => p.id));
          const localUserPieces = loadSavedCustomPieces().filter((p) => !p.isStarter);
          const missingLocal = localUserPieces.filter((p) => !cloudIds.has(p.id));
          for (const localPiece of missingLocal) {
            await saveCustomPieceToCloud(fbUser.uid, localPiece);
          }
          const localById = new Map(localUserPieces.map((lp) => [lp.id, lp]));
          const combinedCloudMap = new Map<string, CustomPieceDef>();
          for (const cp of cloudPieces) {
            const lp = localById.get(cp.id);
            const cloudFirst = cp.promptHistory?.[0] ?? '';
            const localFirst = lp?.promptHistory?.[0] ?? '';
            if (
              lp &&
              cloudFirst.length === 600 &&
              localFirst.length > 600 &&
              localFirst.startsWith(cloudFirst)
            ) {
              const healed: CustomPieceDef = { ...cp, promptHistory: lp.promptHistory };
              combinedCloudMap.set(cp.id, healed);
              void saveCustomPieceToCloud(fbUser.uid, healed).catch(() => {});
            } else {
              combinedCloudMap.set(cp.id, cp);
            }
          }
          for (const p of missingLocal) combinedCloudMap.set(p.id, p);
          const mergedPieces: CustomPieceDef[] = STARTER_CUSTOM_PIECES.map(
            (sp) => combinedCloudMap.get(sp.id) ?? sp,
          );
          for (const [id, p] of combinedCloudMap.entries()) {
            if (!STARTER_CUSTOM_PIECES.some((sp) => sp.id === id)) mergedPieces.push(p);
          }
          setCustomPieces(mergedPieces);

          // Load cloud custom piece sets and upload any local-only sets
          try {
            const cloudSets = await loadUserCustomPieceSets(fbUser.uid);
            const cloudSetIds = new Set(cloudSets.map((s) => s.id));
            const localSets = loadSavedCustomPieceSets();
            const missingSets = localSets.filter((s) => !cloudSetIds.has(s.id));
            for (const ls of missingSets) {
              await saveUserCustomPieceSet(fbUser.uid, ls);
            }
            const mergedSets = [...missingSets, ...cloudSets].sort((a, b) => b.createdAt - a.createdAt);
            setCustomPieceSets(mergedSets);
          } catch {
            // Non-fatal if customPieceSets rules aren't deployed yet
          }

          // Load cloud custom board themes and upload any local-only themes
          try {
            const cloudThemes = await loadUserCustomBoardThemes(fbUser.uid);
            const cloudThemeIds = new Set(cloudThemes.map((t) => t.id));
            const localThemes = loadSavedCustomBoardThemes();
            const missingThemes = localThemes.filter((t) => !cloudThemeIds.has(t.id));
            for (const lt of missingThemes) {
              await saveUserCustomBoardTheme(fbUser.uid, lt);
            }
            const mergedThemes = [...missingThemes, ...cloudThemes].sort(
              (a, b) => b.createdAt - a.createdAt,
            );
            setCustomBoardThemes(mergedThemes);
          } catch {
            // Non-fatal if customBoardThemes rules aren't deployed yet
          }

          // Load cloud saved FEN positions and migrate local-only positions
          const remotePos = await loadSavedPositionsFromCloud(fbUser.uid);
          const remotePosIds = new Set(remotePos.map((p) => p.id));
          let localPos: SavedPosition[] = [];
          try {
            const raw = localStorage.getItem(STORAGE_POSITIONS_KEY);
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed)) localPos = parsed as SavedPosition[];
            }
          } catch {
            // ignore
          }
          const missingPos = localPos.filter((p) => p?.id && !remotePosIds.has(p.id));
          for (const lp of missingPos) {
            await savePositionToCloud(fbUser.uid, lp);
          }
          setCloudPositions([...missingPos, ...remotePos].sort((a, b) => b.createdAt - a.createdAt));

          // Load match history, global leaderboard, and open multiplayer rooms
          const [hist, board, roomsList] = await Promise.all([
            loadMatchHistory(fbUser.uid),
            loadLeaderboard(),
            listOpenFirestoreRooms(),
          ]);
          setMatchHistory(hist);
          setLeaderboard(board);
          setOpenRooms(roomsList);
        } catch (err) {
          const msg = parseFirestoreErrorMessage(err);
          setAuthError(msg);
          showError(msg);
        } finally {
          setIsLoadingAccountData(false);
        }
      })();
    });

    return () => unsub();
  }, [showError]);

  const handleGoogleSignIn = useCallback(async () => {
    if (signInInFlightRef.current) return;
    signInInFlightRef.current = true;
    setAuthError(null);
    setAuthSuggestRedirect(false);
    try {
      await signInWithGoogle();
    } catch (err) {
      const formatted = formatAuthError(err);
      setAuthError(formatted.message);
      setAuthSuggestRedirect(formatted.suggestRedirect);
      showError(formatted.message);
    } finally {
      signInInFlightRef.current = false;
    }
  }, [showError]);

  const handleGoogleRedirectSignIn = useCallback(async () => {
    if (isEmbeddedIframe()) return;
    setAuthError(null);
    setAuthSuggestRedirect(false);
    try {
      await signInWithGoogleRedirect();
    } catch (err) {
      const formatted = formatAuthError(err);
      setAuthError(formatted.message);
      showError(formatted.message);
    }
  }, [showError]);

  const handleSignOut = useCallback(async () => {
    try {
      await signOut(auth);
      setLastEloChange(null);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Sign-out failed.');
    }
  }, [showError]);

  const handleUpdateProfileName = useCallback(
    async (nextName: string) => {
      if (!user || !profile) return;
      try {
        await updateUserDisplayName(user.uid, nextName, profile.photoURL);
        const clean = nextName.trim().slice(0, 40) || profile.displayName;
        setProfile((prev) => (prev ? { ...prev, displayName: clean } : prev));
        setPlayerName(clean);
        const board = await loadLeaderboard();
        setLeaderboard(board);
      } catch (err) {
        showError(parseFirestoreErrorMessage(err));
      }
    },
    [user, profile, showError],
  );

  const handleRefreshLeaderboard = useCallback(async () => {
    if (!user) return;
    try {
      const board = await loadLeaderboard();
      setLeaderboard(board);
    } catch (err) {
      showError(parseFirestoreErrorMessage(err));
    }
  }, [user, showError]);

  // Persist user data
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PIECES_KEY, JSON.stringify(customPieces));
    } catch {
      // ignore storage quota
    }
  }, [customPieces]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CUSTOM_SETS_KEY, JSON.stringify(customPieceSets));
    } catch {
      // ignore storage quota
    }
  }, [customPieceSets]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CUSTOM_THEMES_KEY, JSON.stringify(customBoardThemes));
    } catch {
      // ignore storage quota
    }
  }, [customBoardThemes]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LOADOUT_KEY, JSON.stringify(loadout));
    } catch {
      // ignore
    }
  }, [loadout]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_NAME_KEY, playerName);
    } catch {
      // ignore
    }
  }, [playerName]);

  useEffect(() => {
    soundEngine.muted = !preferences.soundEnabled;
    try {
      localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(preferences));
      localStorage.setItem(STORAGE_THEME_KEY, preferences.boardTheme);
    } catch {
      // ignore
    }
  }, [preferences]);

  // Keep latest room snapshot ref in sync for zero-latency optimistic updates
  useEffect(() => {
    roomSnapshotRef.current = roomSnapshot;
  }, [roomSnapshot]);

  // Clean up room listener on unmount
  useEffect(() => {
    return () => {
      roomUnsubRef.current?.();
      roomUnsubRef.current = null;
      clearRoomCache();
    };
  }, []);

  const [clearingRooms, setClearingRooms] = useState(false);

  const refreshRooms = useCallback(() => {
    if (!user) return;
    void listOpenFirestoreRooms()
      .then((list) => setOpenRooms(list))
      .catch((err) => showError(parseFirestoreErrorMessage(err)));
  }, [user, showError]);

  const handleClearRooms = useCallback(() => {
    if (!user || clearingRooms) return;
    setClearingRooms(true);
    void clearMyOpenFirestoreRooms(user.uid)
      .then(async () => {
        const list = await listOpenFirestoreRooms();
        setOpenRooms(list);
      })
      .catch((err) => showError(parseFirestoreErrorMessage(err)))
      .finally(() => setClearingRooms(false));
  }, [user, clearingRooms, showError]);

  const attachRoomSubscription = useCallback(
    (code: string, uid: string) => {
      roomUnsubRef.current?.();
      timeoutSentRef.current = null;
      pendingSeqRef.current = 0;
      roomUnsubRef.current = subscribeFirestoreRoom(
        code,
        uid,
        (snap, role) => {
          // Ignore stale snapshots older than an in-flight optimistic write to stop flicker
          if (pendingSeqRef.current > 0 && (snap.seq || 0) < pendingSeqRef.current) {
            return;
          }
          if ((snap.seq || 0) >= pendingSeqRef.current) {
            pendingSeqRef.current = 0;
          }
          roomSnapshotRef.current = snap;
          setRoomSnapshot(snap);
          setMpClocks({ w: Math.max(0, Math.round(snap.clocks.w)), b: Math.max(0, Math.round(snap.clocks.b)) });
          setPlayerRole(role);
          setOpponentType('multiplayer');
          setView('game');
        },
        () => {
          roomUnsubRef.current?.();
          roomUnsubRef.current = null;
          clearRoomCache(code);
          roomSnapshotRef.current = null;
          pendingSeqRef.current = 0;
          setRoomSnapshot(null);
          showError('Room was closed.');
          setView('lobby');
        },
        (msg) => showError(msg),
      );
    },
    [showError],
  );

  // Instant 0ms optimistic commit with rollback on failure
  const applyOptimisticRoomAction = useCallback(
    (nextSnap: FirestoreRoomSnapshot) => {
      const prev = roomSnapshotRef.current;
      if (!prev) return;
      pendingSeqRef.current = nextSnap.seq;
      roomSnapshotRef.current = nextSnap;
      setRoomSnapshot(nextSnap);
      setMpClocks({
        w: Math.max(0, Math.round(nextSnap.clocks.w)),
        b: Math.max(0, Math.round(nextSnap.clocks.b)),
      });
      void commitFirestoreSnapshot(prev.code, nextSnap).catch((err) => {
        pendingSeqRef.current = 0;
        roomSnapshotRef.current = prev;
        setRoomSnapshot(prev);
        setMpClocks({
          w: Math.max(0, Math.round(prev.clocks.w)),
          b: Math.max(0, Math.round(prev.clocks.b)),
        });
        showError(parseFirestoreErrorMessage(err));
      });
    },
    [showError],
  );

  // Smooth local clock countdown for active Firestore multiplayer matches (zero idle writes!)
  useEffect(() => {
    if (view !== 'game' || opponentType !== 'multiplayer' || !roomSnapshot) return;
    if (roomSnapshot.game.status !== 'active' || roomSnapshot.timeControl.initialSeconds <= 0) {
      setMpClocks({
        w: Math.max(0, Math.round(roomSnapshot.clocks.w)),
        b: Math.max(0, Math.round(roomSnapshot.clocks.b)),
      });
      return;
    }

    const update = () => {
      const elapsed = Math.max(0, (Date.now() - (roomSnapshot.lastTickAt || Date.now())) / 1000);
      const active = roomSnapshot.game.turn;
      const nextW = Math.max(0, Math.round(roomSnapshot.clocks.w - (active === 'w' ? elapsed : 0)));
      const nextB = Math.max(0, Math.round(roomSnapshot.clocks.b - (active === 'b' ? elapsed : 0)));
      setMpClocks({ w: nextW, b: nextB });

      const activeRemaining = active === 'w' ? nextW : nextB;
      const flagKey = `${roomSnapshot.code}-${roomSnapshot.game.history.length}-${active}`;
      if (
        activeRemaining <= 0 &&
        user &&
        playerRole === active &&
        timeoutSentRef.current !== flagKey
      ) {
        timeoutSentRef.current = flagKey;
        void sendFirestoreTimeout(roomSnapshot.code, roomSnapshot, active).catch(() => {
          // non-fatal if opponent already moved
        });
      }
    };

    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [view, opponentType, roomSnapshot, user, playerRole]);

  // Local clock countdown for Stockfish & Pass-and-Play
  useEffect(() => {
    if (view !== 'game' || opponentType === 'multiplayer') return;
    if (!localGame || localGame.status !== 'active' || timeControl.initialSeconds <= 0) return;

    const timer = window.setInterval(() => {
      setLocalClocks((prev) => {
        const active = localGame.turn;
        const nextVal = Math.max(0, prev[active] - 1);
        if (nextVal <= 0) {
          setLocalGame((g) =>
            g && g.status === 'active'
              ? {
                  ...g,
                  status: 'victory',
                  winner: enemyOf(active),
                  endReason: `${active === 'w' ? 'White' : 'Black'} ran out of time.`,
                }
              : g,
          );
        }
        return { ...prev, [active]: nextVal };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [view, opponentType, localGame?.status, localGame?.turn, timeControl.initialSeconds]);

  const buildRegistryMap = useCallback(() => {
    const map: Record<string, CustomPieceDef> = {};
    for (const cp of customPieces) map[cp.id] = cp;
    return map;
  }, [customPieces]);

  const buildBotLoadout = useCallback(
    (humanColor: PieceColor, humanLoadout: CustomSlotAssignment[]): CustomSlotAssignment[] => {
      const targetSquares = ['a1', 'b1', 'c1', 'd1', 'f1', 'g1', 'h1'];
      const mapSq = (sq: string) => (humanColor === 'w' ? mirrorSquareForBlack(sq) : sq);

      if (botPreset === 'standard') return [];
      if (botPreset === 'mirror') {
        return humanLoadout.map((s) => ({ square: mapSq(s.square), customId: s.customId }));
      }
      if (botPreset === 'starters') {
        return DEFAULT_BOT_LOADOUT.map((s) => ({
          square: humanColor === 'w' ? s.square : mirrorSquareForBlack(s.square),
          customId: s.customId,
        }));
      }
      // Random chaos
      return targetSquares.slice(0, 3).map((sq) => ({
        square: mapSq(sq),
        customId: customPieces[Math.floor(Math.random() * customPieces.length)].id,
      }));
    },
    [botPreset, customPieces],
  );

  const launchLocalMatch = useCallback(
    (mode: ChessMode, opp: 'stockfish' | 'local', overrideLoadout?: CustomSlotAssignment[]) => {
      const chosenSide: PieceColor =
        opp === 'local'
          ? 'w'
          : sideChoice === 'random'
          ? Math.random() < 0.5
            ? 'w'
            : 'b'
          : sideChoice;

      const activeLoadout = overrideLoadout ?? loadout;
      const registry = buildRegistryMap();
      const humanSlots =
        chosenSide === 'w'
          ? activeLoadout
          : activeLoadout.map((s) => ({ square: mirrorSquareForBlack(s.square), customId: s.customId }));
      const aiSlots = opp === 'local'
        ? activeLoadout.map((s) => ({ square: mirrorSquareForBlack(s.square), customId: s.customId }))
        : buildBotLoadout(chosenSide, activeLoadout);

      const whiteLoadout = chosenSide === 'w' ? humanSlots : aiSlots;
      const blackLoadout = chosenSide === 'w' ? aiSlots : humanSlots;

      const state = createInitialGameState(mode, {
        customPieces: registry,
        whiteLoadout,
        blackLoadout,
      });

      matchSessionIdRef.current = `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      recordedMatchKeyRef.current = null;
      setLastEloChange(null);
      setOpponentType(opp);
      setPlayerRole(opp === 'local' ? 'both' : chosenSide);
      setLocalGame(state);
      setActiveCustomFen(null);
      setLocalClocks({ w: timeControl.initialSeconds, b: timeControl.initialSeconds });
      setRoomSnapshot(null);
      setView('game');
    },
    [sideChoice, loadout, buildRegistryMap, buildBotLoadout, timeControl.initialSeconds],
  );

  const launchFromFen = useCallback(
    (fen: string, opp: 'stockfish' | 'local', playerColor: PieceColor) => {
      const registry = buildRegistryMap();
      const parsed = parseCustomFEN(fen, selectedMode === 'custom' ? 'custom' : 'standard', registry);
      if (!parsed.ok) {
        showError(parsed.error);
        return;
      }
      matchSessionIdRef.current = `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      recordedMatchKeyRef.current = null;
      setLastEloChange(null);
      setOpponentType(opp);
      setPlayerRole(opp === 'local' ? 'both' : playerColor);
      setLocalGame(parsed.state);
      setActiveCustomFen(fen);
      setLocalClocks({ w: timeControl.initialSeconds, b: timeControl.initialSeconds });
      setRoomSnapshot(null);
      setView('game');
    },
    [buildRegistryMap, selectedMode, showError, timeControl.initialSeconds],
  );

  const handleHostFromFen = useCallback(
    (fen: string) => {
      if (!user) {
        showError('Sign in with Google under Account to host online rooms.');
        setView('account');
        return;
      }
      const registry = buildRegistryMap();
      const parsed = parseCustomFEN(fen, 'custom', registry);
      if (!parsed.ok) {
        showError(parsed.error);
        return;
      }
      matchSessionIdRef.current = `mp-${Date.now().toString(36)}`;
      recordedMatchKeyRef.current = null;
      setLastEloChange(null);
      void createFirestoreRoom({
        uid: user.uid,
        playerName: playerName.trim() || 'Player',
        playerElo: profile ? getModeElo(profile, parsed.state.mode) : undefined,
        mode: parsed.state.mode,
        timeControl,
        customPieces,
        loadout: [],
        customFen: fen,
      })
        .then(({ code, snapshot }) => {
          setRoomSnapshot(snapshot);
          setMpClocks({ w: snapshot.clocks.w, b: snapshot.clocks.b });
          setPlayerRole('w');
          setOpponentType('multiplayer');
          setView('game');
          attachRoomSubscription(code, user.uid);
        })
        .catch((err) => showError(parseFirestoreErrorMessage(err)));
    },
    [user, buildRegistryMap, customPieces, playerName, profile, showError, timeControl, attachRoomSubscription],
  );

  const handleLocalStateUpdate = useCallback(
    (next: GameState, mover: PieceColor) => {
      setLocalGame(next);
      if (timeControl.initialSeconds > 0 && timeControl.incrementSeconds > 0) {
        setLocalClocks((prev) => ({
          ...prev,
          [mover]: prev[mover] + timeControl.incrementSeconds,
        }));
      }
    },
    [timeControl.initialSeconds, timeControl.incrementSeconds],
  );

  const handleCreateRoom = () => {
    if (!user) {
      showError('Sign in with Google under Account to host online rooms.');
      setView('account');
      return;
    }
    matchSessionIdRef.current = `mp-${Date.now().toString(36)}`;
    recordedMatchKeyRef.current = null;
    setLastEloChange(null);
    void createFirestoreRoom({
      uid: user.uid,
      playerName: playerName.trim() || 'Player',
      playerElo: profile ? getModeElo(profile, selectedMode) : undefined,
      mode: selectedMode,
      timeControl,
      customPieces: selectedMode === 'custom' ? customPieces : [],
      loadout: selectedMode === 'custom' ? loadout : [],
    })
      .then(({ code, snapshot }) => {
        setRoomSnapshot(snapshot);
        setMpClocks({ w: snapshot.clocks.w, b: snapshot.clocks.b });
        setPlayerRole('w');
        setOpponentType('multiplayer');
        setView('game');
        attachRoomSubscription(code, user.uid);
      })
      .catch((err) => showError(parseFirestoreErrorMessage(err)));
  };

  const handleJoinRoom = (code: string) => {
    if (!user) {
      showError('Sign in with Google under Account to join online rooms.');
      setView('account');
      return;
    }
    const cleanCode = code.trim().toUpperCase();
    const targetMode = openRooms.find((r) => r.code === cleanCode)?.mode ?? selectedMode;
    matchSessionIdRef.current = `mp-${cleanCode}-${Date.now().toString(36)}`;
    recordedMatchKeyRef.current = null;
    setLastEloChange(null);
    void joinFirestoreRoom({
      code: cleanCode,
      uid: user.uid,
      playerName: playerName.trim() || 'Player',
      playerElo: profile ? getModeElo(profile, targetMode) : undefined,
      customPieces,
      loadout,
    })
      .then(({ snapshot, role }) => {
        setRoomSnapshot(snapshot);
        setMpClocks({ w: snapshot.clocks.w, b: snapshot.clocks.b });
        setPlayerRole(role);
        setOpponentType('multiplayer');
        setView('game');
        attachRoomSubscription(cleanCode, user.uid);
      })
      .catch((err) => showError(parseFirestoreErrorMessage(err)));
  };

  const handleExitGame = () => {
    roomUnsubRef.current?.();
    roomUnsubRef.current = null;
    if (opponentType === 'multiplayer' && roomSnapshot && user && roomSnapshot.game.status === 'waiting') {
      void leaveFirestoreWaitingRoom(roomSnapshot.code, user.uid);
    } else if (roomSnapshot) {
      clearRoomCache(roomSnapshot.code);
    }
    roomSnapshotRef.current = null;
    pendingSeqRef.current = 0;
    setRoomSnapshot(null);
    refreshRooms();
    setLastEloChange(null);
    setView('lobby');
  };

  const handleSavePiece = (piece: CustomPieceDef) => {
    setCustomPieces((prev) => {
      const idx = prev.findIndex((p) => p.id === piece.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = piece;
        return copy;
      }
      return [piece, ...prev];
    });
    if (user) {
      void saveCustomPieceToCloud(user.uid, piece).catch((err) =>
        showError(parseFirestoreErrorMessage(err)),
      );
    }
  };

  const handleDeletePiece = (id: string) => {
    setCustomPieces((prev) => prev.filter((p) => p.id !== id));
    setLoadout((prev) => prev.filter((s) => s.customId !== id));
    if (user) {
      void deleteCustomPieceFromCloud(user.uid, id).catch((err) =>
        showError(parseFirestoreErrorMessage(err)),
      );
    }
  };

  const handleImportPieces = (imported: CustomPieceDef[]) => {
    setCustomPieces((prev) => {
      const map = new Map(prev.map((p) => [p.id, p]));
      for (const p of imported) map.set(p.id, p);
      return Array.from(map.values());
    });
    if (user) {
      for (const p of imported) {
        void saveCustomPieceToCloud(user.uid, p).catch((err) =>
          showError(parseFirestoreErrorMessage(err)),
        );
      }
    }
  };

  const handleSaveCloudPosition = (pos: SavedPosition) => {
    setCloudPositions((prev) => [pos, ...prev.filter((p) => p.id !== pos.id)]);
    if (user) {
      void savePositionToCloud(user.uid, pos).catch((err) =>
        showError(parseFirestoreErrorMessage(err)),
      );
    }
  };

  const handleDeleteCloudPosition = (id: string) => {
    setCloudPositions((prev) => prev.filter((p) => p.id !== id));
    if (user) {
      void deletePositionFromCloud(user.uid, id).catch((err) =>
        showError(parseFirestoreErrorMessage(err)),
      );
    }
  };

  const handleSaveCustomPieceSet = (setDef: CustomPieceSetDef, equip = false) => {
    setCustomPieceSets((prev) => {
      const idx = prev.findIndex((s) => s.id === setDef.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = setDef;
        return copy;
      }
      return [setDef, ...prev];
    });
    if (equip) {
      updatePreferences({ pieceSet: `custom:${setDef.id}` });
    }
    if (user) {
      void saveUserCustomPieceSet(user.uid, setDef).catch((err) =>
        showError(parseFirestoreErrorMessage(err)),
      );
    }
  };

  const handleDeleteCustomPieceSet = (setId: string) => {
    setCustomPieceSets((prev) => prev.filter((s) => s.id !== setId));
    if (preferences.pieceSet === `custom:${setId}`) {
      updatePreferences({ pieceSet: 'classic' });
    }
    if (user) {
      void deleteUserCustomPieceSet(user.uid, setId).catch((err) =>
        showError(parseFirestoreErrorMessage(err)),
      );
    }
  };

  const handleSaveCustomBoardTheme = (themeDef: CustomBoardThemeDef, equip = false) => {
    setCustomBoardThemes((prev) => {
      const idx = prev.findIndex((t) => t.id === themeDef.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = themeDef;
        return copy;
      }
      return [themeDef, ...prev];
    });
    if (equip) {
      updatePreferences({ boardTheme: `custom:${themeDef.id}` });
    }
    if (user) {
      void saveUserCustomBoardTheme(user.uid, themeDef).catch((err) =>
        showError(parseFirestoreErrorMessage(err)),
      );
    }
  };

  const handleDeleteCustomBoardTheme = (themeId: string) => {
    setCustomBoardThemes((prev) => prev.filter((t) => t.id !== themeId));
    if (preferences.boardTheme === `custom:${themeId}`) {
      updatePreferences({ boardTheme: 'walnut' });
    }
    if (user) {
      void deleteUserCustomBoardTheme(user.uid, themeId).catch((err) =>
        showError(parseFirestoreErrorMessage(err)),
      );
    }
  };

  const handleSharePieceToWorkshop = (piece: CustomPieceDef) => {
    setSharePieceDraft(piece);
    setView('workshop');
  };

  const handlePlayCustomFromForge = (pieceId?: string) => {
    setSelectedMode('custom');
    let nextLoadout = loadout;
    if (pieceId && !loadout.some((s) => s.customId === pieceId)) {
      const rest = loadout.filter((s) => s.square !== 'd1');
      nextLoadout = [...rest, { square: 'd1', customId: pieceId }];
      setLoadout(nextLoadout);
    }
    launchLocalMatch('custom', 'stockfish', nextLoadout);
  };

  const activeGame = opponentType === 'multiplayer' ? roomSnapshot?.game ?? null : localGame;
  const activeClocks = opponentType === 'multiplayer' ? mpClocks : localClocks;
  const activeTimeControl = opponentType === 'multiplayer' ? roomSnapshot?.timeControl ?? timeControl : timeControl;

  // Record completed match and update Elo in Firestore exactly once per finished game
  useEffect(() => {
    if (!user || !profile || !activeGame) return;
    if (activeGame.status === 'active' || activeGame.status === 'waiting') {
      // Allow rematch inside the same room to record a new match
      if (recordedMatchKeyRef.current?.startsWith('mp-') && activeGame.history.length === 0) {
        recordedMatchKeyRef.current = null;
        setLastEloChange(null);
      }
      return;
    }
    if (opponentType === 'local' || playerRole === 'both' || playerRole === 'spectator') return;

    const matchKey =
      opponentType === 'multiplayer'
        ? `mp-${roomSnapshot?.code ?? 'room'}-${activeGame.history.length}-${activeGame.winner}`
        : `${matchSessionIdRef.current}-${activeGame.history.length}-${activeGame.winner}`;
    if (recordedMatchKeyRef.current === matchKey) return;
    recordedMatchKeyRef.current = matchKey;

    const result: 'win' | 'loss' | 'draw' =
      activeGame.winner === 'draw'
        ? 'draw'
        : activeGame.winner === playerRole
        ? 'win'
        : 'loss';

    const oppColor = enemyOf(playerRole);
    const opponentName =
      opponentType === 'multiplayer'
        ? roomSnapshot?.players?.[oppColor]?.name || 'Opponent'
        : activeGame.mode === 'custom'
        ? `Custom AI (Lv ${skillLevel})`
        : `Stockfish 19 (Lv ${skillLevel})`;
    const opponentElo =
      opponentType === 'multiplayer'
        ? roomSnapshot?.players?.[oppColor]?.elo ?? DEFAULT_ELO
        : approxStockfishElo(skillLevel);

    void recordMatchAndUpdateElo(user.uid, profile, {
      mode: activeGame.mode,
      opponentName,
      opponentType,
      opponentElo,
      result,
      endReason: activeGame.endReason,
      plies: activeGame.history.length,
    })
      .then(async ({ profile: updatedProfile, match }) => {
        setProfile(updatedProfile);
        setLastEloChange({
          eloBefore: match.eloBefore,
          eloAfter: match.eloAfter,
          eloDelta: match.eloDelta,
        });
        setMatchHistory((prev) => [match, ...prev].slice(0, 25));
        const board = await loadLeaderboard();
        setLeaderboard(board);
      })
      .catch((err) => showError(parseFirestoreErrorMessage(err)));
  }, [
    user,
    profile,
    activeGame,
    opponentType,
    playerRole,
    roomSnapshot?.code,
    roomSnapshot?.players,
    skillLevel,
    showError,
  ]);

  const activeLanguage: AppLanguage = isAppLanguage(preferences.language)
    ? preferences.language
    : 'en';
  const t = (key: Parameters<typeof translate>[1]) => translate(activeLanguage, key);

  return (
    <I18nProvider language={activeLanguage}>
    <BoardThemeProvider customBoardThemes={customBoardThemes}>
    <PieceAppearanceProvider
      pieceSet={preferences.pieceSet}
      customFrame={preferences.customFrame}
      customPieceSets={customPieceSets}
    >
    <div className={`min-h-[100dvh] bg-[#13171D] text-[#ECEAE4] flex flex-col ${view !== 'game' ? 'pb-[68px] md:pb-0' : ''}`}>
      {/* Top Bar Contract: exactly 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 bg-[#13171D]/95 backdrop-blur border-b border-white/10 pt-safe">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-4 md:gap-8">
          {/* Zone 1: Single text wordmark */}
          <button
            type="button"
            onClick={() => (view === 'game' ? handleExitGame() : setView('lobby'))}
            className="font-display text-lg sm:text-xl font-semibold tracking-tight text-[#ECEAE4] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Apex Chess
          </button>

          {/* Zone 2: Clean single-line navigation links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#9AA3B2]">
            <button
              type="button"
              onClick={() => (view === 'game' ? handleExitGame() : setView('lobby'))}
              className={`hover:text-[#ECEAE4] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'lobby' ? 'text-[#ECEAE4]' : ''
              }`}
            >
              {t('nav.play')}
            </button>
            <button
              type="button"
              onClick={() => setView('editor')}
              className={`hover:text-[#ECEAE4] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'editor' ? 'text-[#D4A04B]' : ''
              }`}
            >
              {t('nav.fenBuilder')}
            </button>
            <button
              type="button"
              onClick={() => setView('forge')}
              className={`hover:text-[#ECEAE4] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'forge' ? 'text-[#D4A04B]' : ''
              }`}
            >
              {t('nav.pieceForge')}
            </button>
            <button
              type="button"
              onClick={() => setView('workshop')}
              className={`hover:text-[#ECEAE4] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'workshop' ? 'text-[#D4A04B]' : ''
              }`}
            >
              {t('nav.workshop')}
            </button>
            <button
              type="button"
              onClick={() => {
                setView('lobby');
                refreshRooms();
                window.setTimeout(() => document.getElementById('multiplayer')?.scrollIntoView({ behavior: 'smooth' }), 60);
              }}
              className="hover:text-[#ECEAE4] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t('nav.multiplayer')}
            </button>
            <button
              type="button"
              onClick={() => setView('account')}
              className={`hover:text-[#ECEAE4] transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                view === 'account' ? 'text-[#D4A04B]' : ''
              }`}
            >
              {profile ? `${t('nav.account')} · ${profile.elo}` : t('nav.account')}
            </button>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => launchLocalMatch(selectedMode, 'stockfish')}
              className="px-3.5 sm:px-4 py-2 text-xs font-semibold text-[#13171D] bg-[#D4A04B] hover:bg-[#E0AF5D] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t('nav.newMatch')}
            </button>
          </div>
        </div>
      </header>

      {/* Error Toast */}
      {toastError && (
        <div
          className={`fixed z-50 px-4 py-2.5 rounded-md bg-[#2A1919] border border-red-500/50 text-xs text-red-100 shadow-xl left-4 right-4 sm:left-auto sm:right-5 sm:max-w-sm ${
            view !== 'game' ? 'bottom-20 md:bottom-5' : 'bottom-5'
          }`}
        >
          {toastError}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1">
        {view === 'lobby' && (
          <LobbyView
            selectedMode={selectedMode}
            onSelectMode={setSelectedMode}
            timeControl={timeControl}
            onSelectTimeControl={setTimeControl}
            skillLevel={skillLevel}
            onChangeSkillLevel={setSkillLevel}
            sideChoice={sideChoice}
            onChangeSideChoice={setSideChoice}
            customPieces={customPieces}
            loadout={loadout}
            botPreset={botPreset}
            onChangeLoadout={setLoadout}
            onChangeBotPreset={setBotPreset}
            playerName={playerName}
            onChangePlayerName={setPlayerName}
            userElo={profile?.elo}
            modeElos={profile?.modeElos}
            isSignedIn={Boolean(user)}
            openRooms={openRooms}
            wsConnected={Boolean(user)}
            onRefreshRooms={refreshRooms}
            onClearRooms={handleClearRooms}
            clearingRooms={clearingRooms}
            onStartVsStockfish={() => launchLocalMatch(selectedMode, 'stockfish')}
            onStartLocal={() => launchLocalMatch(selectedMode, 'local')}
            onCreateRoom={handleCreateRoom}
            onJoinRoom={handleJoinRoom}
            onOpenForge={() => setView('forge')}
            onOpenEditor={() => setView('editor')}
            onOpenAccount={() => setView('account')}
          />
        )}

        {view === 'forge' && (
          <PieceForge
            pieces={customPieces}
            isSignedIn={Boolean(user)}
            onSavePiece={handleSavePiece}
            onDeletePiece={handleDeletePiece}
            onImportPieces={handleImportPieces}
            onPlayCustomNow={handlePlayCustomFromForge}
            onShareToWorkshop={handleSharePieceToWorkshop}
          />
        )}

        {view === 'workshop' && (
          <WorkshopView
            user={user}
            playerName={playerName}
            customPieces={customPieces}
            customPieceSets={customPieceSets}
            customBoardThemes={customBoardThemes}
            boardTheme={theme}
            activePieceSet={preferences.pieceSet}
            initialSharePiece={sharePieceDraft}
            onClearInitialSharePiece={() => setSharePieceDraft(null)}
            onSaveCustomPieceSet={handleSaveCustomPieceSet}
            onDeleteCustomPieceSet={handleDeleteCustomPieceSet}
            onEquipPieceSet={(setId) => updatePreferences({ pieceSet: `custom:${setId}` })}
            onSaveCustomBoardTheme={handleSaveCustomBoardTheme}
            onDeleteCustomBoardTheme={handleDeleteCustomBoardTheme}
            onEquipBoardTheme={(themeId) => updatePreferences({ boardTheme: `custom:${themeId}` })}
            onInstallWorkshopPiece={handleSavePiece}
            onOpenAccount={() => setView('account')}
            onError={showError}
          />
        )}

        {view === 'editor' && (
          <BoardEditor
            customPieces={customPieces}
            theme={theme}
            isSignedIn={Boolean(user)}
            cloudPositions={cloudPositions}
            onSaveCloudPosition={handleSaveCloudPosition}
            onDeleteCloudPosition={handleDeleteCloudPosition}
            onChangeTheme={setTheme}
            onPlayPosition={launchFromFen}
            onHostPosition={handleHostFromFen}
            onOpenForge={() => setView('forge')}
          />
        )}

        {view === 'account' && (
          <AccountView
            authReady={authReady}
            user={user}
            profile={profile}
            customPieceCount={customPieces.filter((p) => !p.isStarter).length}
            savedPositionCount={cloudPositions.length}
            matches={matchHistory}
            leaderboard={leaderboard}
            isLoadingData={isLoadingAccountData}
            authError={authError}
            authSuggestRedirect={authSuggestRedirect}
            preferences={preferences}
            sampleCustomPiece={customPieces[0]}
            customPieceSets={customPieceSets}
            onUpdatePreferences={updatePreferences}
            onSignIn={handleGoogleSignIn}
            onSignInWithRedirect={handleGoogleRedirectSignIn}
            onSignOut={handleSignOut}
            onUpdateDisplayName={handleUpdateProfileName}
            onRefreshLeaderboard={handleRefreshLeaderboard}
            onOpenForge={() => setView('forge')}
          />
        )}

        {view === 'game' && activeGame && (
          <GameView
            game={activeGame}
            opponentType={opponentType}
            playerRole={playerRole}
            playerName={playerName}
            players={roomSnapshot?.players}
            timeControl={activeTimeControl}
            clocks={activeClocks}
            skillLevel={skillLevel}
            userElo={profile ? getModeElo(profile, activeGame.mode) : undefined}
            lastEloChange={lastEloChange}
            roomCode={roomSnapshot?.code}
            drawOfferBy={roomSnapshot?.drawOfferBy}
            chat={roomSnapshot?.chat}
            theme={theme}
            showCoordinates={preferences.showCoordinates}
            showTileEffects={preferences.showTileEffects}
            showMoveJudgments={preferences.showMoveJudgments ?? true}
            premovesEnabled={preferences.premovesEnabled ?? true}
            soundEnabled={preferences.soundEnabled}
            onToggleSound={(enabled) => updatePreferences({ soundEnabled: enabled })}
            onChangeTheme={setTheme}
            onLocalStateUpdate={handleLocalStateUpdate}
            onWsMove={(from: SquareCoord, to: SquareCoord, promotion?: StandardPieceType) => {
              const snap = roomSnapshotRef.current;
              if (!user || !snap || (playerRole !== 'w' && playerRole !== 'b')) return;
              const res = buildOptimisticMove(snap, playerRole, from, to, promotion);
              if (!res.ok) {
                showError(res.error);
                return;
              }
              applyOptimisticRoomAction(res.next);
            }}
            onWsDrop={(pieceType: StandardPieceType, to: SquareCoord) => {
              const snap = roomSnapshotRef.current;
              if (!user || !snap || (playerRole !== 'w' && playerRole !== 'b')) return;
              const res = buildOptimisticDrop(snap, playerRole, pieceType, to);
              if (!res.ok) {
                showError(res.error);
                return;
              }
              applyOptimisticRoomAction(res.next);
            }}
            onWsAbility={(req: ActiveAbilityRequest) => {
              const snap = roomSnapshotRef.current;
              if (!user || !snap || (playerRole !== 'w' && playerRole !== 'b')) return;
              const res = buildOptimisticAbility(snap, playerRole, req);
              if (!res.ok) {
                showError(res.error);
                return;
              }
              applyOptimisticRoomAction(res.next);
            }}
            onWsResign={() => {
              const snap = roomSnapshotRef.current;
              if (!user || !snap || (playerRole !== 'w' && playerRole !== 'b')) return;
              const next = buildOptimisticResign(snap, playerRole);
              if (next) applyOptimisticRoomAction(next);
            }}
            onWsDrawOffer={() => {
              const snap = roomSnapshotRef.current;
              if (!user || !snap || (playerRole !== 'w' && playerRole !== 'b')) return;
              const next = buildOptimisticDrawOffer(snap, playerRole);
              if (next) applyOptimisticRoomAction(next);
            }}
            onWsDrawAccept={() => {
              const snap = roomSnapshotRef.current;
              if (!user || !snap || (playerRole !== 'w' && playerRole !== 'b')) return;
              const next = buildOptimisticDrawAccept(snap, playerRole);
              if (next) applyOptimisticRoomAction(next);
            }}
            onWsRematch={() => {
              if (!user || !roomSnapshot) return;
              recordedMatchKeyRef.current = null;
              pendingSeqRef.current = 0;
              setLastEloChange(null);
              void sendFirestoreRematch(roomSnapshot.code, user.uid).catch((err) =>
                showError(parseFirestoreErrorMessage(err)),
              );
            }}
            onWsChat={(text: string) => {
              const snap = roomSnapshotRef.current;
              if (!user || !snap || (playerRole !== 'w' && playerRole !== 'b')) return;
              const next = buildOptimisticChat(snap, playerRole, playerName, text);
              if (next) applyOptimisticRoomAction(next);
            }}
            onLocalResign={() => {
              if (!localGame || localGame.status !== 'active') return;
              const loser = playerRole === 'both' ? localGame.turn : (playerRole as PieceColor);
              setLocalGame({
                ...localGame,
                status: 'victory',
                winner: enemyOf(loser),
                endReason: `${loser === 'w' ? 'White' : 'Black'} resigned.`,
              });
            }}
            onLocalRematch={() =>
              activeCustomFen
                ? launchFromFen(
                    activeCustomFen,
                    opponentType === 'local' ? 'local' : 'stockfish',
                    playerRole === 'b' ? 'b' : 'w',
                  )
                : launchLocalMatch(selectedMode, opponentType === 'local' ? 'local' : 'stockfish')
            }
            onExit={handleExitGame}
          />
        )}
      </main>

      {/* Quiet footer */}
      <footer className="border-t border-white/8 py-5 px-4 sm:px-6 mt-8">
        <div className="max-w-[1380px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#6E7887] text-center sm:text-left">
          <span>{t('footer.left')}</span>
          <span>{t('footer.right')}</span>
        </div>
      </footer>

      {/* Mobile Bottom Navigation Bar (hidden during active match to maximize board space) */}
      {view !== 'game' && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#13171D]/96 backdrop-blur border-t border-white/10 pb-safe"
        >
          <div className="grid grid-cols-5 h-[58px]">
            <button
              type="button"
              onClick={() => setView('lobby')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer transition-colors px-0.5 ${
                view === 'lobby' ? 'text-[#D4A04B]' : 'text-[#9AA3B2]'
              }`}
            >
              <Play className="w-4 h-4" />
              <span className="truncate max-w-full">{t('nav.play')}</span>
            </button>
            <button
              type="button"
              onClick={() => setView('forge')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer transition-colors px-0.5 ${
                view === 'forge' ? 'text-[#D4A04B]' : 'text-[#9AA3B2]'
              }`}
            >
              <Wand2 className="w-4 h-4" />
              <span className="truncate max-w-full">{t('nav.forgeShort')}</span>
            </button>
            <button
              type="button"
              onClick={() => setView('editor')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer transition-colors px-0.5 ${
                view === 'editor' ? 'text-[#D4A04B]' : 'text-[#9AA3B2]'
              }`}
            >
              <Grid3X3 className="w-4 h-4" />
              <span className="truncate max-w-full">{t('nav.fenShort')}</span>
            </button>
            <button
              type="button"
              onClick={() => setView('workshop')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer transition-colors px-0.5 ${
                view === 'workshop' ? 'text-[#D4A04B]' : 'text-[#9AA3B2]'
              }`}
            >
              <Store className="w-4 h-4" />
              <span className="truncate max-w-full">{t('nav.workshopShort')}</span>
            </button>
            <button
              type="button"
              onClick={() => setView('account')}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer transition-colors px-0.5 ${
                view === 'account' ? 'text-[#D4A04B]' : 'text-[#9AA3B2]'
              }`}
            >
              <UserIcon className="w-4 h-4" />
              <span className="truncate max-w-full">{t('nav.accountShort')}</span>
            </button>
          </div>
        </nav>
      )}
    </div>
    </PieceAppearanceProvider>
    </BoardThemeProvider>
    </I18nProvider>
  );
}
