import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Eye,
  EyeOff,
  Flag,
  Handshake,
  RotateCw,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  applyAbility,
  applyDrop,
  applyMove,
  fromAlgebraic,
  getLegalDrops,
  getLegalMoves,
  isStandardBoardSize,
  toFEN,
} from '../shared/chessEngine';
import { chooseBotDecision, evaluatePosition } from '../shared/customBot';
import {
  annotateLastMove,
  MOVE_JUDGMENT_META,
  summarizeJudgments,
  toCentipawns,
} from '../shared/moveJudgments';
import type {
  ActiveAbilityRequest,
  BoardTheme,
  ChatMessage,
  CustomAbility,
  GameState,
  MoveJudgmentKind,
  OpponentType,
  PieceColor,
  PlayerInfo,
  SquareCoord,
  StandardPieceType,
  StockfishEval,
  TimeControl,
  VisualEffect,
} from '../shared/types';
import { CHESS_MODES } from '../shared/types';
import { useI18n } from '../lib/i18n';
import { StockfishClient } from '../game/stockfishClient';
import { soundEngine } from '../game/soundEngine';
import { BOARD_THEMES, ChessBoard, useCustomBoardThemes } from './ChessBoard';
import { StandardPieceSvg } from './ChessPieces';
import { CustomPieceInspector } from './CustomPieceInspector';

interface GameViewProps {
  game: GameState;
  opponentType: OpponentType;
  playerRole: PieceColor | 'spectator' | 'both';
  playerName: string;
  players?: { w: PlayerInfo | null; b: PlayerInfo | null };
  timeControl: TimeControl;
  clocks: { w: number; b: number };
  skillLevel: number;
  userElo?: number;
  lastEloChange?: { eloBefore: number; eloAfter: number; eloDelta: number } | null;
  roomCode?: string;
  drawOfferBy?: PieceColor | null;
  chat?: ChatMessage[];
  theme: BoardTheme | string;
  showCoordinates?: boolean;
  showTileEffects?: boolean;
  showMoveJudgments?: boolean;
  premovesEnabled?: boolean;
  soundEnabled?: boolean;
  onToggleSound?: (enabled: boolean) => void;
  onChangeTheme: (t: BoardTheme | string) => void;
  onLocalStateUpdate: (next: GameState, mover: PieceColor) => void;
  onWsMove: (from: SquareCoord, to: SquareCoord, promotion?: StandardPieceType) => void;
  onWsDrop: (pieceType: StandardPieceType, to: SquareCoord) => void;
  onWsAbility: (req: ActiveAbilityRequest) => void;
  onWsResign: () => void;
  onWsDrawOffer: () => void;
  onWsDrawAccept: () => void;
  onWsRematch: () => void;
  onWsChat: (text: string) => void;
  onLocalResign: () => void;
  onLocalRematch: () => void;
  onExit: () => void;
}

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

export function GameView({
  game,
  opponentType,
  playerRole,
  players,
  timeControl,
  clocks,
  skillLevel,
  userElo,
  lastEloChange,
  roomCode,
  drawOfferBy,
  chat = [],
  theme,
  showCoordinates = true,
  showTileEffects = true,
  showMoveJudgments = true,
  premovesEnabled = true,
  soundEnabled,
  onToggleSound,
  onChangeTheme,
  onLocalStateUpdate,
  onWsMove,
  onWsDrop,
  onWsAbility,
  onWsResign,
  onWsDrawOffer,
  onWsDrawAccept,
  onWsRematch,
  onWsChat,
  onLocalResign,
  onLocalRematch,
  onExit,
}: GameViewProps) {
  const { t } = useI18n();
  const customBoardThemes = useCustomBoardThemes();
  const [flipped, setFlipped] = useState(playerRole === 'b');
  const [localMuted, setLocalMuted] = useState(soundEngine.muted);
  const muted = soundEnabled !== undefined ? !soundEnabled : localMuted;
  const [selectedSquare, setSelectedSquare] = useState<SquareCoord | null>(null);
  const [inspectedSquare, setInspectedSquare] = useState<SquareCoord | null>(null);
  const [activeAbility, setActiveAbility] = useState<{ piecePos: SquareCoord; ability: CustomAbility } | null>(null);
  const [selectedDropType, setSelectedDropType] = useState<StandardPieceType | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: SquareCoord;
    to: SquareCoord;
    color: PieceColor;
    isPremove?: boolean;
  } | null>(null);
  const [premove, setPremove] = useState<{
    from: SquareCoord;
    to: SquareCoord;
    promotion?: StandardPieceType;
  } | null>(null);
  const [premoveSelected, setPremoveSelected] = useState<SquareCoord | null>(null);
  const [activeEffects, setActiveEffects] = useState<VisualEffect[]>([]);
  const [sfEval, setSfEval] = useState<StockfishEval | null>(null);
  const [engineThinking, setEngineThinking] = useState(false);
  const [engineLabel, setEngineLabel] = useState<string>('Stockfish 19');
  const [copiedCode, setCopiedCode] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [showPovMobile, setShowPovMobile] = useState(false);

  const sfRef = useRef<StockfishClient | null>(null);
  const lastEvalWhiteRef = useRef<number>(0);
  const moveLogRef = useRef<HTMLDivElement>(null);
  const prevHistoryLenRef = useRef<number>(game.history.length);

  const modeMeta = CHESS_MODES.find((m) => m.id === game.mode);

  const canInteract = useMemo(() => {
    if (game.status !== 'active') return false;
    if (opponentType === 'local' || playerRole === 'both') return true;
    if (playerRole === 'spectator') return false;
    return game.turn === playerRole;
  }, [game.status, game.turn, opponentType, playerRole]);

  const canPremove = useMemo(() => {
    if (!premovesEnabled) return false;
    if (game.status !== 'active') return false;
    if (opponentType === 'local' || playerRole === 'both' || playerRole === 'spectator') return false;
    return game.turn !== playerRole;
  }, [premovesEnabled, game.status, game.turn, opponentType, playerRole]);

  const playerColor: PieceColor | undefined =
    playerRole === 'w' || playerRole === 'b' ? playerRole : undefined;

  const viewerColor: PieceColor | 'all' =
    opponentType === 'local' || playerRole === 'both' ? 'all' : playerColor ?? 'all';

  const stockfishColor: PieceColor = playerColor === 'b' ? 'w' : 'b';
  const showStockfishPov = game.mode === 'custom' && opponentType === 'stockfish';

  const hiddenFromStockfishCount = useMemo(() => {
    if (!showStockfishPov) return 0;
    let count = 0;
    for (let r = 0; r < game.board.length; r++) {
      const row = game.board[r];
      for (let f = 0; f < row.length; f++) {
        const p = row[f];
        if (p && p.color !== stockfishColor && p.invisibleTurns && p.invisibleTurns > 0) {
          count++;
        }
      }
    }
    return count;
  }, [game.board, showStockfishPov, stockfishColor]);

  const isPieceHiddenFromViewer = (piece: GameState['board'][number][number]) =>
    Boolean(
      piece &&
        piece.invisibleTurns &&
        piece.invisibleTurns > 0 &&
        viewerColor !== 'all' &&
        piece.color !== viewerColor,
    );

  const visibleInspectedSquare = useMemo(() => {
    if (!inspectedSquare) return null;
    const p = game.board[inspectedSquare.rank]?.[inspectedSquare.file];
    if (isPieceHiddenFromViewer(p)) return null;
    return inspectedSquare;
  }, [inspectedSquare, game.board, viewerColor]);

  // Initialize Stockfish Web Worker when playing against AI
  useEffect(() => {
    if (opponentType !== 'stockfish') return;
    const client = new StockfishClient();
    client.onEval((ev) => setSfEval(ev));
    sfRef.current = client;
    return () => {
      client.destroy();
      sfRef.current = null;
    };
  }, [opponentType]);

  // Trigger sound + visual effects on incoming game.effects
  useEffect(() => {
    if (game.effects && game.effects.length > 0) {
      setActiveEffects(game.effects);
      game.effects.forEach((fx) => soundEngine.playEffect(fx.kind));
      const timer = window.setTimeout(() => setActiveEffects([]), 1200);
      return () => window.clearTimeout(timer);
    }
  }, [game.effects]);

  // Standard move/capture/check/end sounds
  useEffect(() => {
    if (game.history.length > prevHistoryLenRef.current) {
      const last = game.history[game.history.length - 1];
      if (!game.effects || game.effects.length === 0) {
        if (last.notation.includes('x')) soundEngine.playCapture();
        else if (last.notation.endsWith('+') || last.notation.endsWith('#')) soundEngine.playCheck();
        else soundEngine.playMove();
      }
      if (moveLogRef.current) {
        moveLogRef.current.scrollTop = moveLogRef.current.scrollHeight;
      }
    }
    prevHistoryLenRef.current = game.history.length;
  }, [game.history.length, game.effects, game.history]);

  useEffect(() => {
    if (game.status !== 'active' && game.status !== 'waiting') {
      const won =
        playerRole === 'both'
          ? game.winner === 'w'
          : game.winner === playerRole;
      soundEngine.playGameEnd(won);
    }
  }, [game.status, game.winner, playerRole]);

  // Clear selection when turn changes (keep premove until it becomes our turn!)
  useEffect(() => {
    setSelectedSquare(null);
    setActiveAbility(null);
    setSelectedDropType(null);
    if (game.status !== 'active') {
      setPremove(null);
      setPremoveSelected(null);
    }
  }, [game.turn, game.history.length, game.status]);

  // Cancel premove on Escape key
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPremove(null);
        setPremoveSelected(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Automatically execute queued premove the instant our turn arrives
  useEffect(() => {
    if (!premove || !canInteract || !playerColor) return;
    if (game.turn !== playerColor || game.status !== 'active') return;
    const queued = premove;
    setPremove(null);
    setPremoveSelected(null);

    const legal = getLegalMoves(game, queued.from);
    const match = legal.find((m) => m.to.rank === queued.to.rank && m.to.file === queued.to.file);
    if (!match) return;

    const promo = match.promotion ? (queued.promotion ?? 'q') : undefined;
    const timer = window.setTimeout(() => {
      if (opponentType === 'multiplayer') {
        onWsMove(queued.from, queued.to, promo);
      } else {
        const res = applyMove(game, queued.from, queued.to, promo);
        if (res.ok) {
          const evalBefore = lastEvalWhiteRef.current || evaluatePosition(game, 'w');
          const evalAfter = evaluatePosition(res.state, 'w');
          lastEvalWhiteRef.current = evalAfter;
          if (opponentType === 'stockfish' && game.mode !== 'standard' && game.mode !== 'chess960') {
            setSfEval({ type: 'cp', value: Math.round(evalAfter) });
          }
          const annotated = annotateLastMove(game, res.state, game.turn, queued.to, {
            evalBeforeWhiteCp: evalBefore,
            evalAfterWhiteCp: evalAfter,
          });
          onLocalStateUpdate(annotated, game.turn);
        }
      }
    }, 30);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.turn, game.history.length, game.status, canInteract, premove, playerColor]);

  // Stockfish / Variant AI turn execution
  useEffect(() => {
    if (opponentType !== 'stockfish') return;
    if (game.status !== 'active') return;
    if (playerRole === 'both' || playerRole === 'spectator') return;
    if (game.turn === playerRole) return;

    let cancelled = false;
    setEngineThinking(true);

    const runAi = async () => {
      const useNativeStockfish =
        isStandardBoardSize(game) &&
        (game.mode === 'standard' || game.mode === 'chess960') &&
        sfRef.current?.isAvailable();

      await new Promise((r) => window.setTimeout(r, 380));
      if (cancelled) return;

      if (useNativeStockfish && sfRef.current) {
        setEngineLabel('Stockfish 19');
        const fen = toFEN(game);
        const sfRes = await sfRef.current.findBestMove(fen, {
          skillLevel,
          isChess960: game.mode === 'chess960',
        });
        if (cancelled) return;
        if (sfRes?.uci && sfRes.uci.length >= 4) {
          const from = fromAlgebraic(sfRes.uci.slice(0, 2));
          const to = fromAlgebraic(sfRes.uci.slice(2, 4));
          const promo = sfRes.uci[4] as StandardPieceType | undefined;
          if (from && to) {
            const applied = applyMove(game, from, to, promo);
            if (applied.ok) {
              const evalBefore = lastEvalWhiteRef.current || evaluatePosition(game, 'w');
              const evalAfter = sfRes.eval
                ? toCentipawns(sfRes.eval, 'w')
                : evaluatePosition(applied.state, 'w');
              lastEvalWhiteRef.current = evalAfter;
              if (sfRes.eval) setSfEval(sfRes.eval);
              const annotated = annotateLastMove(game, applied.state, game.turn, to, {
                evalBeforeWhiteCp: evalBefore,
                evalAfterWhiteCp: evalAfter,
                isTopEngineMove: skillLevel >= 12,
              });
              onLocalStateUpdate(annotated, game.turn);
              setEngineThinking(false);
              return;
            }
          }
        }
      }

      // Custom Engine / Variant fallback (handles all variants & custom abilities!)
      setEngineLabel(game.mode === 'custom' ? 'Custom Tactical AI' : `${modeMeta?.shortName ?? 'Variant'} AI`);
      const decision = chooseBotDecision(game, skillLevel);
      if (cancelled) return;

      if (decision) {
        const evalBefore = evaluatePosition(game, 'w');
        if (decision.kind === 'move') {
          const applied = applyMove(game, decision.from, decision.to, decision.promotion);
          if (applied.ok) {
            const evalAfter = evaluatePosition(applied.state, 'w');
            lastEvalWhiteRef.current = evalAfter;
            setSfEval({ type: 'cp', value: Math.round(evalAfter) });
            const annotated = annotateLastMove(game, applied.state, game.turn, decision.to, {
              evalBeforeWhiteCp: evalBefore,
              evalAfterWhiteCp: evalAfter,
            });
            onLocalStateUpdate(annotated, game.turn);
          }
        } else if (decision.kind === 'drop') {
          const applied = applyDrop(game, decision.pieceType, decision.to);
          if (applied.ok) {
            const evalAfter = evaluatePosition(applied.state, 'w');
            lastEvalWhiteRef.current = evalAfter;
            const annotated = annotateLastMove(game, applied.state, game.turn, decision.to, {
              evalBeforeWhiteCp: evalBefore,
              evalAfterWhiteCp: evalAfter,
            });
            onLocalStateUpdate(annotated, game.turn);
          }
        } else {
          const applied = applyAbility(game, decision.req);
          if (applied.ok) {
            const evalAfter = evaluatePosition(applied.state, 'w');
            lastEvalWhiteRef.current = evalAfter;
            const annotated = annotateLastMove(game, applied.state, game.turn, decision.req.target ?? decision.req.piecePos, {
              evalBeforeWhiteCp: evalBefore,
              evalAfterWhiteCp: evalAfter,
            });
            onLocalStateUpdate(annotated, game.turn);
          }
        }
      }
      setEngineThinking(false);
    };

    void runAi();
    return () => {
      cancelled = true;
      setEngineThinking(false);
    };
  }, [game, opponentType, playerRole, skillLevel, modeMeta?.shortName, onLocalStateUpdate]);

  const legalMovesForSelected = useMemo(() => {
    if (!selectedSquare) return [];
    return getLegalMoves(game, selectedSquare);
  }, [game, selectedSquare]);

  const legalDropSquares = useMemo(() => {
    if (!selectedDropType) return [];
    return getLegalDrops(game, selectedDropType);
  }, [game, selectedDropType]);

  const selectedPiece = selectedSquare ? game.board[selectedSquare.rank][selectedSquare.file] : null;
  void selectedPiece;

  const commitMove = (from: SquareCoord, to: SquareCoord, promotion?: StandardPieceType) => {
    if (opponentType === 'multiplayer') {
      onWsMove(from, to, promotion);
    } else {
      const res = applyMove(game, from, to, promotion);
      if (res.ok) {
        const evalBefore = lastEvalWhiteRef.current || evaluatePosition(game, 'w');
        const evalAfter = evaluatePosition(res.state, 'w');
        lastEvalWhiteRef.current = evalAfter;
        if (opponentType === 'stockfish' && game.mode !== 'standard' && game.mode !== 'chess960') {
          setSfEval({ type: 'cp', value: Math.round(evalAfter) });
        }
        const annotated = annotateLastMove(game, res.state, game.turn, to, {
          evalBeforeWhiteCp: evalBefore,
          evalAfterWhiteCp: evalAfter,
        });
        onLocalStateUpdate(annotated, game.turn);
      }
    }
    setSelectedSquare(null);
    setPendingPromotion(null);
    setPremove(null);
    setPremoveSelected(null);
  };

  const commitDrop = (pieceType: StandardPieceType, to: SquareCoord) => {
    if (opponentType === 'multiplayer') {
      onWsDrop(pieceType, to);
    } else {
      const res = applyDrop(game, pieceType, to);
      if (res.ok) {
        const evalBefore = evaluatePosition(game, 'w');
        const evalAfter = evaluatePosition(res.state, 'w');
        lastEvalWhiteRef.current = evalAfter;
        onLocalStateUpdate(
          annotateLastMove(game, res.state, game.turn, to, {
            evalBeforeWhiteCp: evalBefore,
            evalAfterWhiteCp: evalAfter,
          }),
          game.turn,
        );
      }
    }
    setSelectedDropType(null);
  };

  const commitAbility = (req: ActiveAbilityRequest) => {
    if (opponentType === 'multiplayer') {
      onWsAbility(req);
    } else {
      const res = applyAbility(game, req);
      if (res.ok) {
        const evalBefore = evaluatePosition(game, 'w');
        const evalAfter = evaluatePosition(res.state, 'w');
        lastEvalWhiteRef.current = evalAfter;
        onLocalStateUpdate(
          annotateLastMove(game, res.state, game.turn, req.target ?? req.piecePos, {
            evalBeforeWhiteCp: evalBefore,
            evalAfterWhiteCp: evalAfter,
          }),
          game.turn,
        );
      }
    }
    setActiveAbility(null);
    setSelectedSquare(null);
  };

  const queuePremove = (from: SquareCoord, to: SquareCoord) => {
    if (!playerColor) return;
    const movingPiece = game.board[from.rank]?.[from.file];
    if (!movingPiece || movingPiece.color !== playerColor) return;
    if (from.rank === to.rank && from.file === to.file) {
      setPremoveSelected(null);
      return;
    }
    const isPawnPromo =
      movingPiece.type === 'p' &&
      !movingPiece.customId &&
      ((playerColor === 'w' && to.rank === 7) || (playerColor === 'b' && to.rank === 0));
    if (isPawnPromo) {
      setPendingPromotion({ from, to, color: playerColor, isPremove: true });
      setPremoveSelected(null);
      return;
    }
    setPremove({ from, to });
    setPremoveSelected(null);
  };

  const handleSquareClick = (coord: SquareCoord) => {
    // 0. Premove mode during opponent's turn
    if (!canInteract) {
      if (!canPremove || !playerColor) return;
      const clicked = game.board[coord.rank][coord.file];
      if (premoveSelected) {
        if (premoveSelected.rank === coord.rank && premoveSelected.file === coord.file) {
          setPremoveSelected(null);
          return;
        }
        queuePremove(premoveSelected, coord);
        return;
      }
      if (clicked && clicked.color === playerColor && clicked.frozenTurns === 0) {
        setPremoveSelected(coord);
        if (clicked.customId) setInspectedSquare(coord);
      } else {
        setPremove(null);
        setPremoveSelected(null);
        if (clicked?.customId) setInspectedSquare(coord);
      }
      return;
    }

    // 1. Active ability targeting
    if (activeAbility) {
      if (
        coord.rank === activeAbility.piecePos.rank &&
        coord.file === activeAbility.piecePos.file &&
        !['area_blast', 'freeze', 'push_pull', 'shield', 'extra_turn', 'immortal', 'aura_buff', 'invisible'].includes(
          activeAbility.ability.type,
        )
      ) {
        setActiveAbility(null);
        return;
      }
      commitAbility({
        piecePos: activeAbility.piecePos,
        abilityId: activeAbility.ability.id,
        target: coord,
      });
      return;
    }

    // 2. Crazyhouse pocket drop
    if (selectedDropType) {
      if (legalDropSquares.some((d) => d.rank === coord.rank && d.file === coord.file)) {
        commitDrop(selectedDropType, coord);
      } else {
        setSelectedDropType(null);
      }
      return;
    }

    const clickedPiece = game.board[coord.rank][coord.file];

    // 3. Try moving selected piece
    if (selectedSquare) {
      const matchingMove = legalMovesForSelected.find(
        (m) => m.to.rank === coord.rank && m.to.file === coord.file,
      );
      if (matchingMove) {
        if (matchingMove.promotion) {
          setPendingPromotion({ from: selectedSquare, to: coord, color: game.turn });
          return;
        }
        commitMove(selectedSquare, coord);
        return;
      }
    }

    // 4. Select friendly piece (or inspect visible enemy custom piece!)
    const canInspect = clickedPiece?.customId && !isPieceHiddenFromViewer(clickedPiece);
    if (clickedPiece && clickedPiece.color === game.turn) {
      setSelectedSquare(coord);
      if (canInspect) setInspectedSquare(coord);
    } else {
      setSelectedSquare(null);
      if (canInspect) setInspectedSquare(coord);
    }
  };

  const handleMoveDrop = (from: SquareCoord, to: SquareCoord) => {
    if (!canInteract) {
      if (canPremove && playerColor) queuePremove(from, to);
      return;
    }
    const moves = getLegalMoves(game, from);
    const match = moves.find((m) => m.to.rank === to.rank && m.to.file === to.file);
    if (!match) return;
    if (match.promotion) {
      setPendingPromotion({ from, to, color: game.turn });
      return;
    }
    commitMove(from, to);
  };

  const handleTriggerAbilityForPiece = (piecePos: SquareCoord, ab: CustomAbility) => {
    const instantSelf = ['shield', 'extra_turn', 'immortal', 'aura_buff', 'invisible'].includes(ab.type);
    if (instantSelf) {
      commitAbility({
        piecePos,
        abilityId: ab.id,
        target: piecePos,
      });
    } else {
      setSelectedSquare(piecePos);
      setActiveAbility({ piecePos, ability: ab });
    }
  };

  const evalPercent = useMemo(() => {
    if (!sfEval) return 50;
    if (sfEval.type === 'mate') return sfEval.value > 0 ? 96 : 4;
    const clamped = Math.max(-900, Math.min(900, sfEval.value));
    return 50 + (clamped / 900) * 44;
  }, [sfEval]);

  const evalText = useMemo(() => {
    if (!sfEval) return '0.0';
    if (sfEval.type === 'mate') return sfEval.value > 0 ? `M${sfEval.value}` : `-M${Math.abs(sfEval.value)}`;
    const v = sfEval.value / 100;
    return `${v >= 0 ? '+' : ''}${v.toFixed(1)}`;
  }, [sfEval]);

  const topColor: PieceColor = flipped ? 'w' : 'b';
  const bottomColor: PieceColor = flipped ? 'b' : 'w';

  const getPlayerLabel = (c: PieceColor) => {
    if (opponentType === 'multiplayer') return players?.[c]?.name ?? (c === 'w' ? 'White' : 'Black');
    if (opponentType === 'local') return c === 'w' ? 'White' : 'Black';
    if (c === playerRole) return 'You';
    return `${engineLabel} (Lv ${skillLevel})`;
  };

  const getPlayerEloLabel = (c: PieceColor): number | undefined => {
    if (opponentType === 'multiplayer') return players?.[c]?.elo;
    if (opponentType === 'stockfish') {
      if (c === playerRole) return userElo;
      return Math.round(700 + skillLevel * 125);
    }
    return undefined;
  };

  const copyRoomCode = () => {
    if (!roomCode) return;
    void navigator.clipboard.writeText(roomCode);
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  // Group history into move pairs
  const movePairs = useMemo(() => {
    const pairs: Array<{ num: number; w?: GameState['history'][number]; b?: GameState['history'][number] }> = [];
    for (const entry of game.history) {
      if (entry.color === 'w' || pairs.length === 0) {
        pairs.push({ num: pairs.length + 1, w: entry.color === 'w' ? entry : undefined, b: entry.color === 'b' ? entry : undefined });
      } else {
        pairs[pairs.length - 1].b = entry;
      }
    }
    return pairs;
  }, [game.history]);

  const lastMoveEntry = game.history.length > 0 ? game.history[game.history.length - 1] : null;
  const lastMoveJudgment =
    lastMoveEntry?.judgment
      ? { kind: lastMoveEntry.judgment, note: lastMoveEntry.judgmentNote }
      : null;

  const judgmentSummary = useMemo(() => {
    const targetColor: PieceColor = playerColor ?? 'w';
    return summarizeJudgments(game.history, targetColor);
  }, [game.history, playerColor]);

  const renderJudgmentChip = (kind?: MoveJudgmentKind, note?: string) => {
    if (!showMoveJudgments || !kind) return null;
    const meta = MOVE_JUDGMENT_META[kind];
    return (
      <span
        title={note || `${meta.label} — ${meta.description}`}
        style={{ backgroundColor: meta.bg }}
        className="inline-flex items-center justify-center min-w-[16px] h-[16px] px-1 rounded-full text-[9px] font-bold font-mono text-white leading-none shrink-0"
      >
        {meta.symbol}
      </span>
    );
  };

  const renderPlayerStrip = (color: PieceColor) => {
    const isActiveTurn = game.status === 'active' && game.turn === color;
    const checks = game.checksDelivered[color];
    const pocket = game.pocket[color];

    return (
      <div className="flex flex-col gap-2">
        <div
          className={`flex items-center justify-between gap-2 px-3 sm:px-3.5 py-2 rounded-md border transition-colors ${
            isActiveTurn
              ? 'bg-[#222934] border-[#D4A04B]/60'
              : 'bg-[#191F28] border-white/8'
          }`}
        >
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <span
              className={`w-3 h-3 rounded-sm border shrink-0 ${
                color === 'w' ? 'bg-[#F6F1E5] border-black/40' : 'bg-[#14181F] border-white/40'
              }`}
            />
            <span className="text-xs sm:text-sm font-semibold text-[#ECEAE4] truncate">
              {getPlayerLabel(color)}
            </span>
            {getPlayerEloLabel(color) !== undefined && (
              <span className="text-[11px] sm:text-xs font-mono text-[#D4A04B] tabular-nums whitespace-nowrap shrink-0">
                {getPlayerEloLabel(color)}
              </span>
            )}
            {game.mode === 'threeCheck' && (
              <span className="text-[11px] sm:text-xs font-mono text-[#D4A04B] tabular-nums whitespace-nowrap shrink-0">
                · {checks}/3
              </span>
            )}
            {opponentType === 'stockfish' && isActiveTurn && engineThinking && color !== playerRole && (
              <span className="text-[11px] sm:text-xs text-[#9AA3B2] shrink-0 hidden sm:inline">thinking…</span>
            )}
          </div>
          {timeControl.initialSeconds > 0 && (
            <span
              className={`font-mono text-sm sm:text-base font-semibold tabular-nums px-2 sm:px-2.5 py-0.5 rounded shrink-0 ${
                isActiveTurn ? 'bg-[#ECEAE4] text-[#13171D]' : 'bg-[#13171D] text-[#9AA3B2]'
              }`}
            >
              {formatClock(clocks[color])}
            </span>
          )}
        </div>

        {/* Crazyhouse Pocket Drop Bar */}
        {game.mode === 'crazyhouse' && pocket.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap px-2">
            <span className="text-[11px] text-[#9AA3B2] mr-1">Pocket:</span>
            {Array.from(new Set(pocket)).map((pt) => {
              const count = pocket.filter((x) => x === pt).length;
              const isSelectedDrop = selectedDropType === pt && game.turn === color;
              return (
                <button
                  key={pt}
                  type="button"
                  disabled={!canInteract || game.turn !== color}
                  onClick={() => setSelectedDropType(isSelectedDrop ? null : pt)}
                  className={`flex items-center gap-1 px-1.5 py-1 rounded border cursor-pointer disabled:opacity-50 ${
                    isSelectedDrop
                      ? 'border-[#D4A04B] bg-[#D4A04B]/20'
                      : 'border-white/10 bg-[#1B212A] hover:border-white/30'
                  }`}
                >
                  <StandardPieceSvg type={pt} color={color} className="w-5 h-5" />
                  <span className="text-[11px] font-mono tabular-nums text-[#ECEAE4]">×{count}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderStockfishPovCard = () => (
    <div className="bg-[#1B212A] border border-white/12 rounded-lg p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Eye className="w-3.5 h-3.5 text-[#D4A04B] shrink-0" />
          <span className="text-xs font-semibold text-[#ECEAE4] truncate">Stockfish POV</span>
        </div>
        <span className="text-[10px] font-mono text-[#9AA3B2] shrink-0">
          {stockfishColor === 'w' ? 'White' : 'Black'}
        </span>
      </div>

      <div className="w-full max-w-[300px] mx-auto">
        <ChessBoard
          game={game}
          flipped={stockfishColor === 'b'}
          theme={theme}
          showCoordinates={false}
          showTileEffects={showTileEffects}
          showMoveJudgments={false}
          canInteract={false}
          canPremove={false}
          selectedSquare={null}
          legalMovesForSelected={[]}
          activeAbility={null}
          selectedDropType={null}
          legalDropSquares={[]}
          activeEffects={activeEffects}
          onSquareClick={() => {}}
          onMoveDrop={() => {}}
          onPromotionSelect={() => {}}
          pendingPromotion={null}
          onPromotionCancel={() => {}}
          viewerColor={stockfishColor}
          readOnly
        />
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px] pt-1 border-t border-white/8">
        <span className="text-[#9AA3B2] truncate">{engineLabel} view</span>
        {hiddenFromStockfishCount > 0 ? (
          <span className="text-purple-300 font-medium flex items-center gap-1 shrink-0">
            <EyeOff className="w-3 h-3" />
            {hiddenFromStockfishCount} hidden
          </span>
        ) : (
          <span className="text-[#788394] shrink-0">Full board visible</span>
        )}
      </div>
    </div>
  );

  return (
    <div
      className={`${
        showStockfishPov ? 'max-w-[1520px]' : 'max-w-[1380px]'
      } mx-auto px-2.5 sm:px-6 py-3 sm:py-5 space-y-3 sm:space-y-4`}
    >
      {/* Top Match Meta Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 pb-2.5 sm:pb-3 border-b border-white/10">
        <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
          <button
            type="button"
            onClick={onExit}
            className="text-xs font-medium text-[#9AA3B2] hover:text-[#ECEAE4] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 min-h-[36px]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {t('nav.play')}
          </button>
          <span className="text-white/15">|</span>
          <div className="text-sm font-semibold text-[#ECEAE4] truncate">
            {modeMeta?.name ?? game.mode}
            {game.chess960Index !== undefined && (
              <span className="ml-1.5 text-xs font-mono text-[#9AA3B2]">#{game.chess960Index}</span>
            )}
          </div>
          <span className="hidden sm:inline text-xs text-[#9AA3B2] whitespace-nowrap">
            {timeControl.label}
          </span>
          {game.extraTurns > 0 && (
            <span className="text-[11px] sm:text-xs font-medium text-[#D4A04B] whitespace-nowrap">
              · Extra turn ({game.extraTurns})
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 flex-wrap">
          {roomCode && (
            <button
              type="button"
              onClick={copyRoomCode}
              className="px-2.5 sm:px-3 min-h-[36px] text-xs font-mono font-medium bg-[#1B212A] hover:bg-[#252E3B] border border-white/12 rounded-md text-[#ECEAE4] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{t('game.room')} </span>
              {roomCode}
            </button>
          )}
          <select
            aria-label={t('game.boardTheme')}
            value={theme}
            onChange={(e) => onChangeTheme(e.target.value)}
            className="px-2 min-h-[36px] text-base sm:text-xs bg-[#1B212A] border border-white/12 rounded-md text-[#ECEAE4] cursor-pointer max-w-[140px] sm:max-w-[180px]"
          >
            {(Object.keys(BOARD_THEMES) as BoardTheme[]).map((themeKey) => (
              <option key={themeKey} value={themeKey}>
                {BOARD_THEMES[themeKey].label}
              </option>
            ))}
            {customBoardThemes.length > 0 && (
              <optgroup label="Custom Themes">
                {customBoardThemes.map((ct) => (
                  <option key={ct.id} value={`custom:${ct.id}`}>
                    {ct.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <button
            type="button"
            onClick={() => setFlipped((f) => !f)}
            className="w-9 h-9 flex items-center justify-center bg-[#1B212A] hover:bg-[#252E3B] border border-white/12 rounded-md text-[#ECEAE4] cursor-pointer"
            title={t('game.flipBoard')}
          >
            <RotateCw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              const nextMuted = !muted;
              soundEngine.muted = nextMuted;
              setLocalMuted(nextMuted);
              onToggleSound?.(!nextMuted);
            }}
            className="w-9 h-9 flex items-center justify-center bg-[#1B212A] hover:bg-[#252E3B] border border-white/12 rounded-md text-[#ECEAE4] cursor-pointer"
            title={muted ? t('game.unmuteAudio') : t('game.muteAudio')}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Main Arena Grid */}
      <div
        className={`grid grid-cols-1 gap-4 lg:gap-5 items-start ${
          showStockfishPov ? 'xl:grid-cols-12 lg:grid-cols-12' : 'lg:grid-cols-12'
        }`}
      >
        {/* Left Side: Live Stockfish POV Board (Custom Mode vs Stockfish) */}
        {showStockfishPov && (
          <div className="hidden xl:block xl:col-span-3 sticky top-20">
            {renderStockfishPovCard()}
          </div>
        )}

        {/* Center: Eval Bar + Playable Board */}
        <div
          className={`${
            showStockfishPov ? 'lg:col-span-8 xl:col-span-6' : 'lg:col-span-8'
          } flex flex-col gap-2.5 sm:gap-3`}
        >
          {renderPlayerStrip(topColor)}

          {/* Compact horizontal eval bar on mobile */}
          {opponentType === 'stockfish' && (
            <div className="flex sm:hidden items-center gap-2">
              <div className="flex-1 h-2.5 rounded-full overflow-hidden border border-white/12 bg-[#1A1F27] flex">
                <div
                  className="bg-[#EFEAD9] transition-[width] duration-300 h-full"
                  style={{ width: `${evalPercent}%` }}
                />
              </div>
              <span className="font-mono text-[11px] font-semibold text-[#CFD5DF] tabular-nums w-10 text-right shrink-0">
                {evalText}
              </span>
            </div>
          )}

          <div className="flex items-stretch gap-2.5">
            {/* Live Stockfish / Engine Eval Bar */}
            {opponentType === 'stockfish' && (
              <div className="hidden sm:flex flex-col w-6 rounded overflow-hidden border border-white/12 bg-[#1A1F27] relative shrink-0">
                <div
                  className="bg-[#1A1F27] transition-[height] duration-300"
                  style={{ height: `${100 - evalPercent}%` }}
                />
                <div
                  className="bg-[#EFEAD9] transition-[height] duration-300"
                  style={{ height: `${evalPercent}%` }}
                />
                <span className="absolute inset-x-0 bottom-1 text-center font-mono text-[9px] font-bold text-[#13171D] leading-none">
                  {evalText}
                </span>
              </div>
            )}

            <div className="flex-1 max-w-[660px] mx-auto w-full">
              <ChessBoard
                game={game}
                flipped={flipped}
                theme={theme}
                showCoordinates={showCoordinates}
                showTileEffects={showTileEffects}
                showMoveJudgments={showMoveJudgments}
                canInteract={canInteract}
                canPremove={canPremove}
                playerColor={playerColor}
                viewerColor={viewerColor}
                premove={premove}
                premoveSelected={premoveSelected}
                onCancelPremove={() => {
                  setPremove(null);
                  setPremoveSelected(null);
                }}
                lastMoveJudgment={lastMoveJudgment}
                selectedSquare={selectedSquare}
                legalMovesForSelected={legalMovesForSelected}
                activeAbility={activeAbility}
                selectedDropType={selectedDropType}
                legalDropSquares={legalDropSquares}
                activeEffects={activeEffects}
                onSquareClick={handleSquareClick}
                onMoveDrop={handleMoveDrop}
                onPromotionSelect={(pt) => {
                  if (!pendingPromotion) return;
                  if (pendingPromotion.isPremove) {
                    setPremove({
                      from: pendingPromotion.from,
                      to: pendingPromotion.to,
                      promotion: pt,
                    });
                    setPendingPromotion(null);
                  } else {
                    commitMove(pendingPromotion.from, pendingPromotion.to, pt);
                  }
                }}
                pendingPromotion={pendingPromotion}
                onPromotionCancel={() => setPendingPromotion(null)}
              />
            </div>
          </div>

          {renderPlayerStrip(bottomColor)}

          {/* Queued Premove Banner */}
          {premove && (
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-md bg-[#2A191B] border border-[#E54D4D]/55 text-xs text-[#FFDCDC]">
              <span className="leading-snug">
                Premove queued — executes on your turn.
              </span>
              <button
                type="button"
                onClick={() => {
                  setPremove(null);
                  setPremoveSelected(null);
                }}
                className="px-3.5 py-1.5 min-h-[36px] sm:min-h-0 rounded bg-white/10 hover:bg-white/20 text-xs font-medium text-white cursor-pointer whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Active Ability Targeting Banner */}
          {activeAbility && (
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-md bg-[#2A1F18] border border-[#D4A04B]/60 text-xs text-[#ECEAE4]">
              <span className="leading-snug">
                Targeting <strong className="text-[#D4A04B]">{activeAbility.ability.name}</strong> — tap a highlighted square to fire.
              </span>
              <button
                type="button"
                onClick={() => setActiveAbility(null)}
                className="px-3 py-1.5 rounded bg-white/10 hover:bg-white/20 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        {/* Right Side Panel: Custom Abilities + Outcome + Move Log + Actions + Chat */}
        <div
          className={`${
            showStockfishPov ? 'lg:col-span-4 xl:col-span-3' : 'lg:col-span-4'
          } space-y-4`}
        >
          {/* Mobile / Tablet collapsible Stockfish POV toggle */}
          {showStockfishPov && (
            <div className="xl:hidden">
              <button
                type="button"
                onClick={() => setShowPovMobile((v) => !v)}
                className="w-full min-h-[40px] px-3.5 py-2 rounded-lg bg-[#1B212A] border border-white/12 flex items-center justify-between gap-2 text-xs font-medium text-[#ECEAE4] cursor-pointer hover:border-[#D4A04B]/60"
              >
                <span className="flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-[#D4A04B]" />
                  Stockfish POV
                  {hiddenFromStockfishCount > 0 && (
                    <span className="text-purple-300 font-mono text-[10px]">
                      · {hiddenFromStockfishCount} hidden
                    </span>
                  )}
                </span>
                <span className="text-[11px] text-[#9AA3B2]">
                  {showPovMobile ? 'Hide' : 'Show'}
                </span>
              </button>
              {showPovMobile && <div className="mt-2">{renderStockfishPovCard()}</div>}
            </div>
          )}
          {/* Waiting for multiplayer opponent banner */}
          {game.status === 'waiting' && roomCode && (
            <div className="bg-[#1B212A] border border-[#D4A04B]/50 rounded-lg p-5 space-y-3">
              <h2 className="font-display text-xl font-semibold text-[#ECEAE4]">Waiting for opponent</h2>
              <p className="text-xs text-[#9AA3B2] leading-relaxed">
                Share this room code with another player so they can join your {modeMeta?.name} match.
              </p>
              <div className="flex items-center gap-2">
                <span className="flex-1 text-center font-mono text-xl font-bold tracking-widest py-2 rounded bg-[#13171D] border border-white/12 text-[#D4A04B]">
                  {roomCode}
                </span>
                <button
                  type="button"
                  onClick={copyRoomCode}
                  className="px-4 py-2.5 text-xs font-semibold rounded bg-[#D4A04B] text-[#13171D] cursor-pointer whitespace-nowrap"
                >
                  {copiedCode ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}

          {/* Match Over Banner */}
          {game.status !== 'active' && game.status !== 'waiting' && (
            <div className="bg-[#1B212A] border border-[#D4A04B]/50 rounded-lg p-5 space-y-3">
              <p className="text-xs font-medium text-[#D4A04B]">Game Over</p>
              <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
                {game.winner === 'draw'
                  ? 'Match Drawn'
                  : game.winner === 'w'
                  ? 'White Wins'
                  : 'Black Wins'}
              </h2>
              {game.endReason && <p className="text-xs text-[#CFD5DF]">{game.endReason}</p>}
              {lastEloChange && (
                <div className="pt-1 flex items-center justify-between text-xs font-mono tabular-nums border-t border-white/10">
                  <span className="text-[#9AA3B2] font-sans">{modeMeta?.shortName ?? game.mode} Elo</span>
                  <span
                    className={
                      lastEloChange.eloDelta > 0
                        ? 'text-emerald-400 font-semibold'
                        : lastEloChange.eloDelta < 0
                        ? 'text-red-400 font-semibold'
                        : 'text-[#ECEAE4] font-semibold'
                    }
                  >
                    {lastEloChange.eloBefore} → {lastEloChange.eloAfter} (
                    {lastEloChange.eloDelta > 0 ? `+${lastEloChange.eloDelta}` : lastEloChange.eloDelta})
                  </span>
                </div>
              )}
              {showMoveJudgments && judgmentSummary.totalMoves > 0 && (
                <div className="pt-2 border-t border-white/10 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#9AA3B2]">Estimated Accuracy</span>
                    <span className="font-mono font-semibold text-[#ECEAE4] tabular-nums">
                      {judgmentSummary.accuracy}%
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      ['brilliant', 'great', 'best', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'] as MoveJudgmentKind[]
                    )
                      .filter((k) => judgmentSummary.counts[k] > 0)
                      .map((k) => {
                        const meta = MOVE_JUDGMENT_META[k];
                        return (
                          <span
                            key={k}
                            style={{ backgroundColor: `${meta.bg}33`, borderColor: `${meta.bg}80` }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono text-[#ECEAE4] tabular-nums"
                          >
                            <span style={{ color: meta.color }} className="font-bold">
                              {meta.symbol}
                            </span>
                            {judgmentSummary.counts[k]} {meta.label}
                          </span>
                        );
                      })}
                  </div>
                </div>
              )}
              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={opponentType === 'multiplayer' ? onWsRematch : onLocalRematch}
                  className="flex-1 min-h-[42px] py-2.5 px-4 rounded-md bg-[#D4A04B] hover:bg-[#E0AF5D] text-[#13171D] text-xs font-semibold cursor-pointer"
                >
                  {t('game.rematch')}
                </button>
                <button
                  type="button"
                  onClick={onExit}
                  className="min-h-[42px] py-2.5 px-4 rounded-md bg-[#252E3B] hover:bg-[#313D4E] text-[#ECEAE4] text-xs font-medium cursor-pointer"
                >
                  {t('game.exit')}
                </button>
              </div>
            </div>
          )}

          {/* Draw Offer Banner */}
          {drawOfferBy && opponentType === 'multiplayer' && drawOfferBy !== playerRole && (
            <div className="bg-[#1B212A] border border-sky-400/40 rounded-lg p-4 flex items-center justify-between gap-3">
              <span className="text-xs text-[#ECEAE4]">Opponent offered a draw.</span>
              <button
                type="button"
                onClick={onWsDrawAccept}
                className="px-3 py-1.5 rounded bg-sky-500 text-[#0B1016] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Accept Draw
              </button>
            </div>
          )}

          {/* Right-Side Custom Piece Inspector (passives, movement grid, cooldowns, active abilities) */}
          <CustomPieceInspector
            game={game}
            selectedSquare={selectedSquare}
            inspectedSquare={visibleInspectedSquare}
            viewerColor={viewerColor}
            canInteract={canInteract}
            activeAbility={activeAbility}
            onSelectInspected={(coord) => {
              setInspectedSquare(coord);
              if (coord) {
                const p = game.board[coord.rank]?.[coord.file];
                if (p && p.color === game.turn) setSelectedSquare(coord);
              } else {
                setSelectedSquare((prev) =>
                  prev && game.board[prev.rank]?.[prev.file]?.customId ? null : prev,
                );
              }
            }}
            onActivateAbility={handleTriggerAbilityForPiece}
          />

          {/* Move History */}
          <div className="bg-[#1B212A] border border-white/10 rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#ECEAE4]">Move list</h3>
              <span className="text-[11px] font-mono text-[#9AA3B2] tabular-nums">
                {game.history.length} plies
              </span>
            </div>
            <div ref={moveLogRef} className="h-[160px] sm:h-[220px] overflow-y-auto p-2 font-mono text-xs tabular-nums">
              {movePairs.length === 0 ? (
                <p className="text-center text-[#667085] py-12 font-sans text-xs">
                  Make your first move to begin.
                </p>
              ) : (
                movePairs.map((pair) => (
                  <div
                    key={pair.num}
                    className="grid grid-cols-12 items-center px-1.5 sm:px-2 py-1 rounded hover:bg-white/5 gap-1"
                  >
                    <span className="col-span-2 text-[#667085]">{pair.num}.</span>
                    <span
                      className="col-span-5 min-w-0 text-[#ECEAE4] flex items-center gap-1"
                      title={pair.w?.judgmentNote || pair.w?.specialTag}
                    >
                      <span className="truncate">{pair.w?.notation ?? ''}</span>
                      {renderJudgmentChip(pair.w?.judgment, pair.w?.judgmentNote)}
                    </span>
                    <span
                      className="col-span-5 min-w-0 text-[#CFD5DF] flex items-center gap-1"
                      title={pair.b?.judgmentNote || pair.b?.specialTag}
                    >
                      <span className="truncate">{pair.b?.notation ?? ''}</span>
                      {renderJudgmentChip(pair.b?.judgment, pair.b?.judgmentNote)}
                    </span>
                  </div>
                ))
              )}
            </div>

            {/* Action buttons */}
            {game.status === 'active' && playerRole !== 'spectator' && (
              <div className="px-3 py-2.5 border-t border-white/10 flex items-center gap-2">
                {opponentType === 'multiplayer' && (
                  <button
                    type="button"
                    onClick={onWsDrawOffer}
                    className="flex-1 min-h-[40px] sm:min-h-0 py-2 sm:py-1.5 px-3 text-xs font-medium bg-[#13171D] hover:bg-white/10 border border-white/10 rounded text-[#ECEAE4] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Handshake className="w-3.5 h-3.5" />
                    {t('game.draw')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={opponentType === 'multiplayer' ? onWsResign : onLocalResign}
                  className="flex-1 min-h-[40px] sm:min-h-0 py-2 sm:py-1.5 px-3 text-xs font-medium bg-[#13171D] hover:bg-red-500/20 border border-white/10 hover:border-red-500/40 rounded text-[#ECEAE4] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Flag className="w-3.5 h-3.5" />
                  {t('game.resign')}
                </button>
              </div>
            )}
          </div>

          {/* Live Chat (multiplayer) */}
          {opponentType === 'multiplayer' && (
            <div className="bg-[#1B212A] border border-white/10 rounded-lg overflow-hidden">
              <div className="px-4 py-2 border-b border-white/10 text-xs font-semibold text-[#ECEAE4]">
                Match chat
              </div>
              <div className="h-[120px] overflow-y-auto p-3 space-y-1.5 text-xs">
                {chat.length === 0 ? (
                  <p className="text-[#667085] text-center py-6">No messages yet.</p>
                ) : (
                  chat.map((c) => (
                    <div key={c.id} className="leading-snug">
                      <span className="font-semibold text-[#D4A04B] mr-1.5">{c.sender}:</span>
                      <span className="text-[#CFD5DF]">{c.text}</span>
                    </div>
                  ))
                )}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!chatInput.trim()) return;
                  onWsChat(chatInput.trim());
                  setChatInput('');
                }}
                className="p-2 border-t border-white/10 flex gap-2"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Say something…"
                  maxLength={200}
                  className="flex-1 min-w-0 px-2.5 py-2 sm:py-1.5 text-base sm:text-xs bg-[#13171D] border border-white/12 rounded text-[#ECEAE4] outline-none focus:border-[#D4A04B]"
                />
                <button
                  type="submit"
                  className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 px-2.5 py-1.5 flex items-center justify-center bg-[#252E3B] hover:bg-[#313D4E] rounded text-[#ECEAE4] cursor-pointer shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
