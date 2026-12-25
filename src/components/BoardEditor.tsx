import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Eraser,
  FlipVertical,
  Play,
  RotateCcw,
  Trash2,
  Users,
  Wand2,
} from 'lucide-react';
import {
  cloneState,
  createCustomBoardPiece,
  createEmptyBoardState,
  createInitialGameState,
  createSizedStartingBoardState,
  FILES,
  fromAlgebraic,
  getBoardDims,
  MAX_BOARD_SIZE,
  MIN_BOARD_SIZE,
  nextId,
  parseCustomFEN,
  resizeBoardState,
  toCustomFEN,
  toFEN,
} from '../shared/chessEngine';
import { useI18n } from '../lib/i18n';
import type {
  BoardPiece,
  BoardTheme,
  CustomPieceDef,
  GameState,
  PieceColor,
  SquareCoord,
  StandardPieceType,
} from '../shared/types';
import {
  BOARD_THEMES,
  getBoardImageLayerStyle,
  getBoardTextureStyle,
  hexWithAlpha,
  useBoardThemePalette,
  useCustomBoardThemes,
} from './ChessBoard';
import { CustomPieceAvatar, PieceRenderer, StandardPieceSvg } from './ChessPieces';

const STORAGE_POSITIONS_KEY = 'apex_chess_saved_positions_v1';

type Brush =
  | { kind: 'standard'; type: StandardPieceType; color: PieceColor }
  | { kind: 'custom'; customId: string; color: PieceColor }
  | { kind: 'erase' };

interface SavedPosition {
  id: string;
  name: string;
  fen: string;
  createdAt: number;
}

const STANDARD_TYPES: StandardPieceType[] = ['k', 'q', 'r', 'b', 'n', 'p'];

const PRESET_POSITIONS: Array<{ label: string; fen: string }> = [
  {
    label: 'Nuke Duel',
    fen: 'r1b1k2r/pppppppp/8/8/8/8/PPPPPPPP/R1B1K2R w KQkq - 0 1',
  },
  {
    label: 'K + Q Endgame',
    fen: '4k3/8/8/8/8/8/4Q3/4K3 w - - 0 1',
  },
  {
    label: 'Back-Rank Tactics',
    fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
  },
];

interface BoardEditorProps {
  customPieces: CustomPieceDef[];
  theme: BoardTheme | string;
  isSignedIn?: boolean;
  cloudPositions?: SavedPosition[];
  onSaveCloudPosition?: (pos: SavedPosition) => void;
  onDeleteCloudPosition?: (id: string) => void;
  onChangeTheme: (t: BoardTheme | string) => void;
  onPlayPosition: (fen: string, opp: 'stockfish' | 'local', playerColor: PieceColor) => void;
  onHostPosition: (fen: string) => void;
  onOpenForge: () => void;
}

function loadSavedPositions(): SavedPosition[] {
  try {
    const raw = localStorage.getItem(STORAGE_POSITIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function BoardEditor({
  customPieces,
  theme,
  isSignedIn = false,
  cloudPositions,
  onSaveCloudPosition,
  onDeleteCloudPosition,
  onChangeTheme,
  onPlayPosition,
  onHostPosition,
  onOpenForge,
}: BoardEditorProps) {
  const customRegistry = useMemo(() => {
    const map: Record<string, CustomPieceDef> = {};
    for (const cp of customPieces) map[cp.id] = cp;
    return map;
  }, [customPieces]);

  const [state, setState] = useState<GameState>(() =>
    createInitialGameState('custom', { customPieces: customRegistry }),
  );
  const [brush, setBrush] = useState<Brush>({ kind: 'standard', type: 'q', color: 'w' });
  const [flipped, setFlipped] = useState(false);
  const [fenDraft, setFenDraft] = useState<string>(() => toCustomFEN(state));
  const [fenError, setFenError] = useState<string | null>(null);
  const [fenNotice, setFenNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'cfen' | 'std' | null>(null);
  const [saveName, setSaveName] = useState('');
  const [localSavedPositions, setLocalSavedPositions] = useState<SavedPosition[]>(loadSavedPositions);
  const savedPositions = isSignedIn && cloudPositions ? cloudPositions : localSavedPositions;
  const isPaintingRef = useRef(false);

  // Keep registry synced if user returns from Forge with new pieces
  useEffect(() => {
    setState((prev) => ({ ...prev, customPieces: customRegistry }));
  }, [customRegistry]);

  // Persist local saved positions
  useEffect(() => {
    if (isSignedIn) return;
    try {
      localStorage.setItem(STORAGE_POSITIONS_KEY, JSON.stringify(localSavedPositions));
    } catch {
      // ignore storage quota
    }
  }, [localSavedPositions, isSignedIn]);

  // Stop drag painting on mouseup anywhere
  useEffect(() => {
    const stop = () => {
      isPaintingRef.current = false;
    };
    window.addEventListener('mouseup', stop);
    return () => window.removeEventListener('mouseup', stop);
  }, []);

  const currentCustomFen = useMemo(() => toCustomFEN(state), [state]);
  const currentStdFen = useMemo(() => toFEN(state), [state]);

  const { ranks: boardRanks, files: boardFiles } = getBoardDims(state);
  const isStandardSize = boardRanks === 8 && boardFiles === 8;

  const hasCustomOnBoard = useMemo(() => {
    for (let r = 0; r < boardRanks; r++) {
      for (let f = 0; f < boardFiles; f++) {
        if (state.board[r]?.[f]?.customId) return true;
      }
    }
    return false;
  }, [state, boardRanks, boardFiles]);

  // Sync editable FEN box whenever board mutates via clicking
  useEffect(() => {
    setFenDraft(currentCustomFen);
  }, [currentCustomFen]);

  const applyBrushAt = (coord: SquareCoord, forceErase = false) => {
    setState((prev) => {
      const next = cloneState(prev);
      next.customPieces = customRegistry;
      if (forceErase || brush.kind === 'erase') {
        next.board[coord.rank][coord.file] = null;
      } else if (brush.kind === 'standard') {
        const piece: BoardPiece = {
          id: nextId(brush.color + brush.type),
          type: brush.type,
          color: brush.color,
          hasMoved:
            brush.type === 'p' &&
            ((brush.color === 'w' && coord.rank !== 1) ||
              (brush.color === 'b' && coord.rank !== boardRanks - 2)),
          shields: 0,
          frozenTurns: 0,
        };
        next.board[coord.rank][coord.file] = piece;
      } else {
        const def = customRegistry[brush.customId];
        if (!def) return prev;
        next.board[coord.rank][coord.file] = createCustomBoardPiece(def, brush.color);
      }
      return next;
    });
    setFenError(null);
  };

  const handleLoadFen = (rawFen?: string) => {
    const target = (rawFen ?? fenDraft).trim();
    const parsed = parseCustomFEN(target, 'custom', customRegistry);
    if (!parsed.ok) {
      setFenError(parsed.error);
      setFenNotice(null);
      return;
    }
    setState(parsed.state);
    setFenError(null);
    if (parsed.missingCustomIds.length > 0) {
      setFenNotice(
        `Loaded position. Missing custom piece ID(s) replaced with queens: ${parsed.missingCustomIds.join(', ')}.`,
      );
    } else {
      setFenNotice('Position loaded from FEN.');
      window.setTimeout(() => setFenNotice(null), 2200);
    }
  };

  const handleLoadPreset = (label: string) => {
    if (label === 'Nuke Duel') {
      const fresh = createInitialGameState('custom', {
        customPieces: customRegistry,
        whiteLoadout: customRegistry['starter-nuke'] ? [{ square: 'd1', customId: 'starter-nuke' }] : [],
        blackLoadout: customRegistry['starter-nuke'] ? [{ square: 'd8', customId: 'starter-nuke' }] : [],
      });
      setState(fresh);
      setFenNotice('Loaded Nuke Duel setup.');
      window.setTimeout(() => setFenNotice(null), 2000);
      return;
    }
    const found = PRESET_POSITIONS.find((p) => p.label === label);
    if (found) handleLoadFen(found.fen);
  };

  const handleResizeBoard = (nextRanks: number, nextFiles: number) => {
    const r = Math.max(MIN_BOARD_SIZE, Math.min(MAX_BOARD_SIZE, nextRanks));
    const f = Math.max(MIN_BOARD_SIZE, Math.min(MAX_BOARD_SIZE, nextFiles));
    if (r === boardRanks && f === boardFiles) return;
    setState((prev) => resizeBoardState(prev, r, f));
    setFenError(null);
    setFenNotice(`Board resized to ${f}×${r}.`);
    window.setTimeout(() => setFenNotice(null), 1800);
  };

  const handleMirrorColors = () => {
    setState((prev) => {
      const dims = getBoardDims(prev);
      const next = createEmptyBoardState('custom', customRegistry, dims.ranks, dims.files);
      for (let r = 0; r < dims.ranks; r++) {
        for (let f = 0; f < dims.files; f++) {
          const p = prev.board[r]?.[f];
          if (!p) continue;
          next.board[dims.ranks - 1 - r][f] = {
            ...p,
            id: nextId(p.color === 'w' ? 'b' : 'w'),
            color: p.color === 'w' ? 'b' : 'w',
          };
        }
      }
      next.turn = prev.turn === 'w' ? 'b' : 'w';
      return next;
    });
  };

  const handleCopy = (kind: 'cfen' | 'std', text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(kind);
    window.setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleSaveCurrent = () => {
    const label = saveName.trim() || `Position ${savedPositions.length + 1}`;
    const pos: SavedPosition = {
      id: nextId('pos'),
      name: label,
      fen: currentCustomFen,
      createdAt: Date.now(),
    };
    if (isSignedIn && onSaveCloudPosition) {
      onSaveCloudPosition(pos);
    } else {
      setLocalSavedPositions((prev) => [pos, ...prev]);
    }
    setSaveName('');
    setFenNotice(isSignedIn ? `Saved "${label}" to account.` : `Saved "${label}".`);
    window.setTimeout(() => setFenNotice(null), 2000);
  };

  const { t } = useI18n();
  const customBoardThemes = useCustomBoardThemes();
  const palette = useBoardThemePalette(theme);
  const textureStyle = useMemo(() => getBoardTextureStyle(palette.texture), [palette.texture]);
  const displayRanks = useMemo(
    () =>
      Array.from({ length: boardRanks }, (_, i) => (flipped ? i : boardRanks - 1 - i)),
    [boardRanks, flipped],
  );
  const displayFiles = useMemo(
    () =>
      Array.from({ length: boardFiles }, (_, i) => (flipped ? boardFiles - 1 - i : i)),
    [boardFiles, flipped],
  );

  const isBrushActive = (b: Brush) => {
    if (brush.kind !== b.kind) return false;
    if (b.kind === 'erase') return true;
    if (b.kind === 'standard' && brush.kind === 'standard') {
      return b.type === brush.type && b.color === brush.color;
    }
    if (b.kind === 'custom' && brush.kind === 'custom') {
      return b.customId === brush.customId && b.color === brush.color;
    }
    return false;
  };

  return (
    <div className="max-w-[1320px] mx-auto px-3 sm:px-6 py-5 sm:py-8 space-y-6 sm:space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-white/10">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-medium text-[#D4A04B]">{t('editor.eyebrow')}</p>
          <h1 className="font-display text-2xl sm:text-3xl md:text-4xl font-semibold tracking-tight text-[#ECEAE4] [text-wrap:balance]">
            {t('editor.title')}
          </h1>
          <p className="text-xs sm:text-sm text-[#9AA3B2]">{t('editor.desc')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onPlayPosition(currentCustomFen, 'stockfish', state.turn)}
            className="flex-1 sm:flex-initial justify-center px-4 py-2.5 rounded-md bg-[#D4A04B] hover:bg-[#E0AF5D] text-[#13171D] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            {t('lobby.playStockfish')}
          </button>
          <button
            type="button"
            onClick={() => onPlayPosition(currentCustomFen, 'local', 'w')}
            className="flex-1 sm:flex-initial justify-center px-4 py-2.5 rounded-md bg-[#252E3B] hover:bg-[#313D4E] text-[#ECEAE4] text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            {t('lobby.passAndPlay')}
          </button>
          <button
            type="button"
            onClick={() => onHostPosition(currentCustomFen)}
            className="w-full sm:w-auto justify-center px-4 py-2.5 rounded-md bg-[#ECEAE4] hover:bg-white text-[#13171D] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Users className="w-3.5 h-3.5" />
            {t('editor.hostRoom')}
          </button>
        </div>
      </div>

      {/* Main Editor Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Board + Quick Toolbar */}
        <div className="lg:col-span-7 space-y-3">
          {/* Quick Board Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setState(
                    createSizedStartingBoardState(
                      'custom',
                      customRegistry,
                      boardRanks,
                      boardFiles,
                    ),
                  )
                }
                className="px-3 py-1.5 rounded border border-white/12 bg-[#1B212A] hover:bg-[#252E3B] text-xs font-medium text-[#ECEAE4] flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t('editor.starting')}
              </button>
              <button
                type="button"
                onClick={() =>
                  setState(createEmptyBoardState('custom', customRegistry, boardRanks, boardFiles))
                }
                className="px-3 py-1.5 rounded border border-white/12 bg-[#1B212A] hover:bg-red-500/20 text-xs font-medium text-[#ECEAE4] flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {t('editor.clear')}
              </button>
              <button
                type="button"
                onClick={() => setFlipped((f) => !f)}
                className="px-3 py-1.5 rounded border border-white/12 bg-[#1B212A] hover:bg-[#252E3B] text-xs font-medium text-[#ECEAE4] flex items-center gap-1.5 cursor-pointer"
              >
                <FlipVertical className="w-3.5 h-3.5" />
                {t('editor.flip')}
              </button>
              <button
                type="button"
                onClick={handleMirrorColors}
                className="px-3 py-1.5 rounded border border-white/12 bg-[#1B212A] hover:bg-[#252E3B] text-xs font-medium text-[#ECEAE4] cursor-pointer"
              >
                {t('editor.swapSides')}
              </button>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono tabular-nums text-[#D4A04B] px-2 py-1 rounded border border-[#D4A04B]/35 bg-[#D4A04B]/10">
                {boardFiles}×{boardRanks}
              </span>
              <select
                aria-label="Board theme"
                value={theme}
                onChange={(e) => onChangeTheme(e.target.value)}
                className="px-2.5 min-h-[36px] text-base sm:text-xs bg-[#1B212A] border border-white/12 rounded text-[#ECEAE4] cursor-pointer max-w-[160px]"
              >
                {(Object.keys(BOARD_THEMES) as BoardTheme[]).map((t) => (
                  <option key={t} value={t}>
                    {BOARD_THEMES[t].label}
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
            </div>
          </div>

          {/* Interactive Editor Grid (supports mouse drag & touch drag painting) */}
          {(() => {
            const boardBgStyle = getBoardImageLayerStyle(palette.boardImageUrl, palette.imageFit, 'board');
            const lightSqImgStyle = getBoardImageLayerStyle(palette.lightImageUrl, palette.imageFit, 'square');
            const darkSqImgStyle = getBoardImageLayerStyle(palette.darkImageUrl, palette.imageFit, 'square');
            const imgOpacity = palette.imageOpacity;
            return (
          <div
            className="relative w-full max-w-[600px] mx-auto rounded-md overflow-hidden border-2 shadow-[0_24px_60px_rgba(0,0,0,0.5)] select-none touch-none"
            style={{
              borderColor: palette.borderColor,
              aspectRatio: `${boardFiles} / ${boardRanks}`,
            }}
            onTouchMove={(e) => {
              const touch = e.touches[0];
              if (!touch) return;
              const el = document.elementFromPoint(touch.clientX, touch.clientY) as HTMLElement | null;
              const sqAttr = el?.closest('[data-editor-sq]')?.getAttribute('data-editor-sq');
              if (!sqAttr) return;
              const [rs, fs] = sqAttr.split(',');
              const r = Number(rs);
              const f = Number(fs);
              if (
                Number.isInteger(r) &&
                Number.isInteger(f) &&
                r >= 0 &&
                r < boardRanks &&
                f >= 0 &&
                f < boardFiles
              ) {
                applyBrushAt({ rank: r, file: f });
              }
            }}
            onTouchEnd={() => {
              isPaintingRef.current = false;
            }}
          >
            {boardBgStyle && (
              <div
                className="absolute inset-0 pointer-events-none"
                style={{ ...boardBgStyle, opacity: imgOpacity }}
              />
            )}
            <div
              className="relative z-[1] grid w-full h-full"
              style={{
                gridTemplateColumns: `repeat(${boardFiles}, minmax(0, 1fr))`,
                gridTemplateRows: `repeat(${boardRanks}, minmax(0, 1fr))`,
              }}
            >
              {displayRanks.map((rank, rIdx) =>
                displayFiles.map((file, fIdx) => {
                  const isLight = (rank + file) % 2 === 1;
                  const piece = state.board[rank][file];
                  const sqImgStyle = isLight ? lightSqImgStyle : darkSqImgStyle;
                  const baseHex = isLight ? palette.light : palette.dark;
                  const sqBg =
                    boardBgStyle && !sqImgStyle
                      ? hexWithAlpha(baseHex, Math.max(0.22, 1 - imgOpacity * 0.72))
                      : baseHex;
                  return (
                    <div
                      key={`${rank}-${file}`}
                      data-editor-sq={`${rank},${file}`}
                      style={{ backgroundColor: sqBg, ...(!sqImgStyle ? textureStyle : undefined) }}
                      className="relative flex items-center justify-center cursor-crosshair hover:brightness-110 transition-[filter]"
                      onMouseDown={(e) => {
                        if (e.button === 2) {
                          e.preventDefault();
                          applyBrushAt({ rank, file }, true);
                          return;
                        }
                        isPaintingRef.current = true;
                        applyBrushAt({ rank, file });
                      }}
                      onMouseEnter={() => {
                        if (isPaintingRef.current) applyBrushAt({ rank, file });
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        applyBrushAt({ rank, file }, true);
                      }}
                    >
                      {sqImgStyle && (
                        <div
                          className="absolute inset-0 pointer-events-none"
                          style={{ ...sqImgStyle, opacity: imgOpacity }}
                        />
                      )}
                      {sqImgStyle && textureStyle && (
                        <div className="absolute inset-0 pointer-events-none" style={textureStyle} />
                      )}
                      {fIdx === 0 && (
                        <span
                          className="absolute top-0.5 left-0.5 sm:left-1 z-10 text-[8px] sm:text-[10px] font-mono font-semibold leading-none pointer-events-none opacity-85 drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]"
                          style={{ color: isLight ? palette.lightCoord : palette.darkCoord }}
                        >
                          {rank + 1}
                        </span>
                      )}
                      {rIdx === boardRanks - 1 && (
                        <span
                          className="absolute bottom-0.5 right-0.5 sm:right-1 z-10 text-[8px] sm:text-[10px] font-mono font-semibold leading-none pointer-events-none opacity-85 drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]"
                          style={{ color: isLight ? palette.lightCoord : palette.darkCoord }}
                        >
                          {FILES[file]}
                        </span>
                      )}
                      {piece && (
                        <div className="relative z-10 w-full h-full pointer-events-none">
                          <PieceRenderer piece={piece} customPieces={customRegistry} />
                        </div>
                      )}
                    </div>
                  );
                }),
              )}
            </div>
          </div>
            );
          })()}

          {/* Preset starters */}
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-[#9AA3B2]">
            <span>Quick setups:</span>
            {PRESET_POSITIONS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => handleLoadPreset(p.label)}
                className="text-[#CFD5DF] hover:text-[#D4A04B] cursor-pointer transition-colors"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Right: Palette + Position Settings + Live FEN */}
        <div className="lg:col-span-5 space-y-4">
          {/* Piece Palette */}
          <div className="bg-[#1B212A] border border-white/10 rounded-lg p-4 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
              <h2 className="text-sm font-semibold text-[#ECEAE4]">Piece palette</h2>
              <button
                type="button"
                onClick={() => setBrush({ kind: 'erase' })}
                className={`px-2.5 py-1 rounded border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                  isBrushActive({ kind: 'erase' })
                    ? 'border-red-400 bg-red-500/20 text-red-200'
                    : 'border-white/12 bg-[#13171D] text-[#9AA3B2] hover:text-[#ECEAE4]'
                }`}
              >
                <Eraser className="w-3.5 h-3.5" />
                Eraser
              </button>
            </div>

            {/* White & Black standard rows */}
            {(['w', 'b'] as PieceColor[]).map((color) => (
              <div key={color} className="space-y-1.5">
                <p className="text-[11px] text-[#9AA3B2]">
                  {color === 'w' ? 'White classic pieces' : 'Black classic pieces'}
                </p>
                <div className="grid grid-cols-6 gap-1.5">
                  {STANDARD_TYPES.map((type) => {
                    const b: Brush = { kind: 'standard', type, color };
                    const active = isBrushActive(b);
                    return (
                      <button
                        key={`${color}-${type}`}
                        type="button"
                        onClick={() => setBrush(b)}
                        className={`aspect-square p-1 rounded border transition-colors cursor-pointer ${
                          active
                            ? 'border-[#D4A04B] bg-[#D4A04B]/22'
                            : 'border-white/10 bg-[#13171D] hover:border-white/30'
                        }`}
                        title={`${color === 'w' ? 'White' : 'Black'} ${type.toUpperCase()}`}
                      >
                        <StandardPieceSvg type={type} color={color} />
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {/* Custom Pieces palette (both sides!) */}
            <div className="pt-2 border-t border-white/10 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[11px] text-[#D4A04B] font-medium">
                  Custom pieces ({customPieces.length})
                </p>
                <button
                  type="button"
                  onClick={onOpenForge}
                  className="text-[11px] text-[#9AA3B2] hover:text-[#ECEAE4] flex items-center gap-1 cursor-pointer"
                >
                  <Wand2 className="w-3 h-3" />
                  Forge new
                </button>
              </div>
              <div className="max-h-[180px] overflow-y-auto space-y-1.5 pr-1">
                {customPieces.map((cp) => (
                  <div
                    key={cp.id}
                    className="flex items-center justify-between gap-2 p-1.5 rounded bg-[#13171D] border border-white/8"
                  >
                    <span className="text-xs text-[#ECEAE4] font-medium truncate pl-1">
                      {cp.name}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {(['w', 'b'] as PieceColor[]).map((color) => {
                        const b: Brush = { kind: 'custom', customId: cp.id, color };
                        const active = isBrushActive(b);
                        return (
                          <button
                            key={color}
                            type="button"
                            onClick={() => setBrush(b)}
                            title={`Place ${color === 'w' ? 'White' : 'Black'} ${cp.name}`}
                            className={`w-9 h-9 rounded border p-0.5 cursor-pointer transition-colors ${
                              active
                                ? 'border-[#D4A04B] bg-[#D4A04B]/25'
                                : 'border-white/10 hover:border-white/30'
                            }`}
                          >
                            <CustomPieceAvatar def={cp} color={color} sizeClass="w-full h-full" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Rules Metadata (Board Size, Turn, Castling, En Passant, Move Numbers) */}
          <div className="bg-[#1B212A] border border-white/10 rounded-lg p-4 space-y-3 text-xs">
            <h2 className="text-sm font-semibold text-[#ECEAE4] pb-2 border-b border-white/10">
              Position settings
            </h2>

            {/* Custom Board Size */}
            <div className="space-y-2 pb-3 border-b border-white/10">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#9AA3B2]">Board size</span>
                <span className="font-mono tabular-nums text-[#ECEAE4] font-semibold">
                  {boardFiles} × {boardRanks}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <span className="text-[11px] text-[#788394]">Files (width)</span>
                  <div className="flex items-center rounded border border-white/12 bg-[#13171D] overflow-hidden">
                    <button
                      type="button"
                      aria-label="Decrease board width"
                      disabled={boardFiles <= MIN_BOARD_SIZE}
                      onClick={() => handleResizeBoard(boardRanks, boardFiles - 1)}
                      className="min-w-[38px] min-h-[38px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center text-sm font-semibold text-[#ECEAE4] hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                    >
                      −
                    </button>
                    <span className="flex-1 text-center font-mono tabular-nums text-xs text-[#ECEAE4]">
                      {boardFiles}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase board width"
                      disabled={boardFiles >= MAX_BOARD_SIZE}
                      onClick={() => handleResizeBoard(boardRanks, boardFiles + 1)}
                      className="min-w-[38px] min-h-[38px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center text-sm font-semibold text-[#ECEAE4] hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
                <div className="space-y-1">
                  <span className="text-[11px] text-[#788394]">Ranks (height)</span>
                  <div className="flex items-center rounded border border-white/12 bg-[#13171D] overflow-hidden">
                    <button
                      type="button"
                      aria-label="Decrease board height"
                      disabled={boardRanks <= MIN_BOARD_SIZE}
                      onClick={() => handleResizeBoard(boardRanks - 1, boardFiles)}
                      className="min-w-[38px] min-h-[38px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center text-sm font-semibold text-[#ECEAE4] hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                    >
                      −
                    </button>
                    <span className="flex-1 text-center font-mono tabular-nums text-xs text-[#ECEAE4]">
                      {boardRanks}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase board height"
                      disabled={boardRanks >= MAX_BOARD_SIZE}
                      onClick={() => handleResizeBoard(boardRanks + 1, boardFiles)}
                      className="min-w-[38px] min-h-[38px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center text-sm font-semibold text-[#ECEAE4] hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-1.5 pt-0.5">
                {([
                  [6, 6],
                  [8, 8],
                  [10, 10],
                  [12, 12],
                ] as const).map(([szR, szF]) => {
                  const active = boardRanks === szR && boardFiles === szF;
                  return (
                    <button
                      key={`${szF}x${szR}`}
                      type="button"
                      onClick={() => handleResizeBoard(szR, szF)}
                      className={`min-h-[34px] sm:min-h-[28px] rounded border font-mono text-[11px] font-medium cursor-pointer transition-colors ${
                        active
                          ? 'border-[#D4A04B] bg-[#D4A04B]/20 text-[#ECEAE4]'
                          : 'border-white/10 bg-[#13171D] text-[#9AA3B2] hover:text-[#ECEAE4] hover:border-white/25'
                      }`}
                    >
                      {szF}×{szR}
                    </button>
                  );
                })}
              </div>
              {!isStandardSize && (
                <p className="text-[11px] text-[#9AA3B2] leading-snug">
                  Custom size active — AI games use the built-in board engine automatically (Stockfish only supports 8×8).
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <span className="text-[#9AA3B2]">Side to move</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['w', 'b'] as PieceColor[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setState((prev) => ({ ...prev, turn: c }))}
                      className={`py-1.5 rounded border font-medium cursor-pointer ${
                        state.turn === c
                          ? 'border-[#D4A04B] bg-[#D4A04B]/20 text-[#ECEAE4]'
                          : 'border-white/10 bg-[#13171D] text-[#9AA3B2]'
                      }`}
                    >
                      {c === 'w' ? 'White' : 'Black'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="ep-input" className="text-[#9AA3B2]">
                  En passant target
                </label>
                <input
                  id="ep-input"
                  type="text"
                  maxLength={3}
                  value={state.enPassant ? `${FILES[state.enPassant.file]}${state.enPassant.rank + 1}` : '-'}
                  onChange={(e) => {
                    const val = e.target.value.trim();
                    setState((prev) => ({
                      ...prev,
                      enPassant: val === '-' || !val ? null : fromAlgebraic(val, prev.board),
                    }));
                  }}
                  className="w-full px-2.5 py-1.5 font-mono bg-[#13171D] border border-white/12 rounded text-[#ECEAE4] outline-none focus:border-[#D4A04B]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#9AA3B2]">Castling rights</span>
                {!isStandardSize && (
                  <span className="text-[10px] text-[#788394]">8×8 only</span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['wK', 'White O-O (K)'],
                    ['wQ', 'White O-O-O (Q)'],
                    ['bK', 'Black O-O (k)'],
                    ['bQ', 'Black O-O-O (q)'],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className={`flex items-center gap-2 ${
                      isStandardSize ? 'text-[#CFD5DF] cursor-pointer' : 'text-[#667085] cursor-not-allowed'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={!isStandardSize}
                      checked={isStandardSize && state.castling[key]}
                      onChange={(e) =>
                        setState((prev) => ({
                          ...prev,
                          castling: { ...prev.castling, [key]: e.target.checked },
                        }))
                      }
                      className="accent-[#D4A04B]"
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <label className="space-y-1 block">
                <span className="text-[#9AA3B2]">Half-move clock</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={state.halfMoveClock}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      halfMoveClock: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-full px-2.5 py-1.5 font-mono tabular-nums bg-[#13171D] border border-white/12 rounded text-[#ECEAE4] outline-none focus:border-[#D4A04B]"
                />
              </label>
              <label className="space-y-1 block">
                <span className="text-[#9AA3B2]">Full-move number</span>
                <input
                  type="number"
                  min={1}
                  value={state.fullMoveNumber}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      fullMoveNumber: Math.max(1, Number(e.target.value) || 1),
                    }))
                  }
                  className="w-full px-2.5 py-1.5 font-mono tabular-nums bg-[#13171D] border border-white/12 rounded text-[#ECEAE4] outline-none focus:border-[#D4A04B]"
                />
              </label>
            </div>
          </div>

          {/* Live FEN Input / Export */}
          <div className="bg-[#1B212A] border border-white/10 rounded-lg p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#ECEAE4]">
                {hasCustomOnBoard ? 'Custom FEN (CFEN)' : 'FEN string'}
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleCopy('cfen', currentCustomFen)}
                  className="px-2.5 py-1 rounded bg-[#252E3B] hover:bg-[#313D4E] text-[#ECEAE4] flex items-center gap-1 cursor-pointer"
                >
                  {copiedKey === 'cfen' ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  Copy
                </button>
              </div>
            </div>

            <textarea
              rows={2}
              value={fenDraft}
              onChange={(e) => setFenDraft(e.target.value)}
              spellCheck={false}
              className="w-full px-3 py-2 font-mono text-[11px] bg-[#13171D] border border-white/12 rounded text-[#ECEAE4] outline-none focus:border-[#D4A04B] break-all resize-none"
            />

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleLoadFen()}
                className="flex-1 py-2 px-3 rounded bg-[#252E3B] hover:bg-[#313D4E] text-[#ECEAE4] font-semibold cursor-pointer"
              >
                Load FEN
              </button>
              {hasCustomOnBoard && isStandardSize && (
                <button
                  type="button"
                  onClick={() => handleCopy('std', currentStdFen)}
                  className="py-2 px-3 rounded border border-white/12 bg-[#13171D] hover:bg-white/5 text-[#9AA3B2] hover:text-[#ECEAE4] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  title="Copies a standard Stockfish-compatible FEN (custom pieces mapped to queens)"
                >
                  {copiedKey === 'std' ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  Std FEN
                </button>
              )}
            </div>

            {fenError && (
              <p className="text-[11px] text-red-300 bg-red-500/10 border border-red-500/30 rounded px-2.5 py-1.5">
                {fenError}
              </p>
            )}
            {fenNotice && (
              <p className="text-[11px] text-emerald-200 bg-emerald-500/10 border border-emerald-500/30 rounded px-2.5 py-1.5">
                {fenNotice}
              </p>
            )}

            {/* Save Position */}
            <div className="pt-2 border-t border-white/8 flex gap-2">
              <input
                type="text"
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveCurrent();
                }}
                placeholder="Name to save position…"
                maxLength={40}
                className="flex-1 min-w-0 px-2.5 py-1.5 bg-[#13171D] border border-white/12 rounded text-[#ECEAE4] outline-none focus:border-[#D4A04B]"
              />
              <button
                type="button"
                onClick={handleSaveCurrent}
                className="px-3 py-1.5 rounded bg-[#252E3B] hover:bg-[#313D4E] text-[#ECEAE4] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Bookmark className="w-3.5 h-3.5" />
                Save
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Saved Positions Library */}
      {savedPositions.length > 0 && (
        <div className="space-y-3 pt-4 border-t border-white/10">
          <h2 className="font-display text-xl font-semibold text-[#ECEAE4]">
            Saved positions ({savedPositions.length})
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {savedPositions.map((pos) => (
              <div
                key={pos.id}
                className="bg-[#1B212A] border border-white/10 rounded-lg p-3.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold text-[#ECEAE4] truncate">{pos.name}</p>
                  <button
                    type="button"
                    onClick={() => {
                      if (isSignedIn && onDeleteCloudPosition) {
                        onDeleteCloudPosition(pos.id);
                      } else {
                        setLocalSavedPositions((prev) => prev.filter((p) => p.id !== pos.id));
                      }
                    }}
                    className="text-[#667085] hover:text-red-400 cursor-pointer shrink-0"
                    title="Delete saved position"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="font-mono text-[10px] text-[#9AA3B2] truncate">{pos.fen}</p>
                <div className="flex items-center gap-2 pt-1 text-xs">
                  <button
                    type="button"
                    onClick={() => handleLoadFen(pos.fen)}
                    className="text-[#D4A04B] hover:text-[#E5B869] font-medium cursor-pointer"
                  >
                    Load
                  </button>
                  <span className="text-white/15">·</span>
                  <button
                    type="button"
                    onClick={() => onPlayPosition(pos.fen, 'stockfish', 'w')}
                    className="text-[#ECEAE4] hover:text-[#D4A04B] cursor-pointer"
                  >
                    Play AI
                  </button>
                  <span className="text-white/15">·</span>
                  <button
                    type="button"
                    onClick={() => onHostPosition(pos.fen)}
                    className="text-[#ECEAE4] hover:text-[#D4A04B] cursor-pointer"
                  >
                    Host Online
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
