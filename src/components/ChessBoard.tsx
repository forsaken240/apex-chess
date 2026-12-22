import { useMemo, useState } from 'react';
import {
  FILES,
  isInCheck,
  normalizeHexColor,
  previewAbilityAffectedSquares,
  previewAbilityTargets,
} from '../shared/chessEngine';
import type {
  BoardTheme,
  CustomAbility,
  GameState,
  LegalAction,
  MoveJudgmentKind,
  PieceColor,
  SquareCoord,
  StandardPieceType,
  VisualEffect,
} from '../shared/types';
import { MOVE_JUDGMENT_META } from '../shared/moveJudgments';
import { PieceRenderer, StandardPieceSvg } from './ChessPieces';

export const BOARD_THEMES: Record<
  BoardTheme,
  { label: string; light: string; dark: string; lightCoord: string; darkCoord: string }
> = {
  walnut: {
    label: 'Walnut',
    light: '#E9DEC8',
    dark: '#7A5438',
    lightCoord: '#7A5438',
    darkCoord: '#E9DEC8',
  },
  emerald: {
    label: 'Emerald',
    light: '#E7E9DE',
    dark: '#4D7357',
    lightCoord: '#4D7357',
    darkCoord: '#E7E9DE',
  },
  slate: {
    label: 'Slate',
    light: '#CFD6DF',
    dark: '#526071',
    lightCoord: '#526071',
    darkCoord: '#CFD6DF',
  },
  maple: {
    label: 'Maple',
    light: '#F1E3C6',
    dark: '#A47148',
    lightCoord: '#A47148',
    darkCoord: '#F1E3C6',
  },
};

interface ChessBoardProps {
  game: GameState;
  flipped: boolean;
  theme: BoardTheme;
  canInteract: boolean;
  selectedSquare: SquareCoord | null;
  legalMovesForSelected: LegalAction[];
  activeAbility: { piecePos: SquareCoord; ability: CustomAbility } | null;
  selectedDropType: StandardPieceType | null;
  legalDropSquares: SquareCoord[];
  activeEffects: VisualEffect[];
  onSquareClick: (coord: SquareCoord) => void;
  onMoveDrop: (from: SquareCoord, to: SquareCoord) => void;
  onPromotionSelect: (piece: StandardPieceType) => void;
  pendingPromotion: { from: SquareCoord; to: SquareCoord; color: PieceColor } | null;
  onPromotionCancel: () => void;
  showCoordinates?: boolean;
  showTileEffects?: boolean;
  showMoveJudgments?: boolean;
  premove?: { from: SquareCoord; to: SquareCoord; promotion?: StandardPieceType } | null;
  premoveSelected?: SquareCoord | null;
  canPremove?: boolean;
  playerColor?: PieceColor;
  onCancelPremove?: () => void;
  lastMoveJudgment?: { kind: MoveJudgmentKind; note?: string } | null;
}

export function ChessBoard({
  game,
  flipped,
  theme,
  canInteract,
  selectedSquare,
  legalMovesForSelected,
  activeAbility,
  selectedDropType,
  legalDropSquares,
  activeEffects,
  onSquareClick,
  onMoveDrop,
  onPromotionSelect,
  pendingPromotion,
  onPromotionCancel,
  showCoordinates = true,
  showTileEffects = true,
  showMoveJudgments = true,
  premove = null,
  premoveSelected = null,
  canPremove = false,
  playerColor,
  onCancelPremove,
  lastMoveJudgment = null,
}: ChessBoardProps) {
  const [hoverSquare, setHoverSquare] = useState<SquareCoord | null>(null);
  const [dragFrom, setDragFrom] = useState<SquareCoord | null>(null);

  const palette = BOARD_THEMES[theme];
  const displayRanks = flipped ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
  const displayFiles = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

  const legalTargetSet = useMemo(() => {
    const map = new Map<string, LegalAction>();
    for (const m of legalMovesForSelected) map.set(`${m.to.rank},${m.to.file}`, m);
    return map;
  }, [legalMovesForSelected]);

  const dropTargetSet = useMemo(() => {
    const s = new Set<string>();
    for (const d of legalDropSquares) s.add(`${d.rank},${d.file}`);
    return s;
  }, [legalDropSquares]);

  const abilityTargetSet = useMemo(() => {
    const s = new Set<string>();
    if (!activeAbility) return s;
    const targets = previewAbilityTargets(game, activeAbility.piecePos, activeAbility.ability);
    for (const t of targets) s.add(`${t.rank},${t.file}`);
    return s;
  }, [game, activeAbility]);

  const abilityPreviewSet = useMemo(() => {
    const s = new Set<string>();
    if (!activeAbility || !hoverSquare) return s;
    if (!abilityTargetSet.has(`${hoverSquare.rank},${hoverSquare.file}`)) return s;
    const preview = previewAbilityAffectedSquares(
      game,
      activeAbility.piecePos,
      activeAbility.ability,
      hoverSquare,
    );
    for (const p of preview) s.add(`${p.rank},${p.file}`);
    return s;
  }, [game, activeAbility, hoverSquare, abilityTargetSet]);

  const checkedKingKey = useMemo(() => {
    if (game.status !== 'active' && game.status !== 'checkmate') return null;
    if (!isInCheck(game, game.turn)) return null;
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = game.board[r][f];
        if (p && p.color === game.turn && p.type === 'k' && !p.customId) {
          return `${r},${f}`;
        }
      }
    }
    return null;
  }, [game]);

  const effectSquaresMap = useMemo(() => {
    const m = new Map<string, { color: string; kind: VisualEffect['kind'] }>();
    for (const fx of activeEffects) {
      for (const sq of fx.squares) {
        m.set(`${sq.rank},${sq.file}`, { color: fx.color, kind: fx.kind });
      }
    }
    return m;
  }, [activeEffects]);

  const promotionOptions: StandardPieceType[] =
    game.mode === 'antichess' ? ['q', 'r', 'b', 'n', 'k'] : ['q', 'r', 'b', 'n'];

  const isHill = (r: number, f: number) =>
    game.mode === 'koth' && (r === 3 || r === 4) && (f === 3 || f === 4);

  return (
    <div className="relative w-full aspect-square select-none touch-none rounded-md overflow-hidden border border-white/15 shadow-[0_24px_60px_rgba(0,0,0,0.55)]">
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
        {displayRanks.map((rank, rIdx) =>
          displayFiles.map((file, fIdx) => {
            const isLight = (rank + file) % 2 === 1;
            const key = `${rank},${file}`;
            const piece = game.board[rank][file];
            const isSelected = selectedSquare?.rank === rank && selectedSquare?.file === file;
            const isLastFrom = game.lastMove?.from.rank === rank && game.lastMove?.from.file === file;
            const isLastTo = game.lastMove?.to.rank === rank && game.lastMove?.to.file === file;
            const isPremoveFrom = premove?.from.rank === rank && premove?.from.file === file;
            const isPremoveTo = premove?.to.rank === rank && premove?.to.file === file;
            const isPremoveSelected = premoveSelected?.rank === rank && premoveSelected?.file === file;
            const interactive = canInteract || canPremove;
            const moveAction = legalTargetSet.get(key);
            const isDropTarget = selectedDropType !== null && dropTargetSet.has(key);
            const isAbilityTarget = abilityTargetSet.has(key);
            const isAbilityPreview = abilityPreviewSet.has(key);
            const isChecked = checkedKingKey === key;
            const fxHit = effectSquaresMap.get(key);
            const tileEffect = showTileEffects ? game.tileEffects?.[key] : undefined;
            const safeTileColor = tileEffect ? normalizeHexColor(tileEffect.color, '') : '';
            const tileTitle = tileEffect
              ? `${tileEffect.label || 'Effect'}${tileEffect.damageEnemies ? ' (Hazard)' : ''} · ${
                  tileEffect.turnsRemaining === 0 ? 'Permanent' : `${tileEffect.turnsRemaining}t left`
                }`
              : undefined;
            const judgmentMeta =
              showMoveJudgments && isLastTo && lastMoveJudgment
                ? MOVE_JUDGMENT_META[lastMoveJudgment.kind]
                : null;

            return (
              <div
                key={key}
                data-square={`${FILES[file]}${rank + 1}`}
                title={tileTitle}
                style={{
                  backgroundColor: isLight ? palette.light : palette.dark,
                }}
                className={`relative flex items-center justify-center transition-transform duration-100 ${
                  interactive ? 'cursor-pointer' : 'cursor-default'
                }`}
                onClick={() => interactive && onSquareClick({ rank, file })}
                onContextMenu={(e) => {
                  if (premove || premoveSelected) {
                    e.preventDefault();
                    onCancelPremove?.();
                  }
                }}
                onMouseEnter={() => setHoverSquare({ rank, file })}
                onMouseLeave={() => setHoverSquare(null)}
                onDragOver={(e) => {
                  if (interactive && !activeAbility && !selectedDropType) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (!interactive || !dragFrom) return;
                  onMoveDrop(dragFrom, { rank, file });
                  setDragFrom(null);
                }}
              >
                {/* KOTH Hill subtle marker */}
                {isHill(rank, file) && (
                  <div className="absolute inset-0 border-2 border-[#D4A04B]/65 bg-[#D4A04B]/12 pointer-events-none" />
                )}

                {/* AI Ability Painted Board Square Color */}
                {safeTileColor && tileEffect && (
                  <div
                    className="absolute inset-0 pointer-events-none transition-opacity duration-200"
                    style={{
                      backgroundColor: `${safeTileColor}${tileEffect.damageEnemies ? '78' : '58'}`,
                      boxShadow: tileEffect.damageEnemies
                        ? `inset 0 0 0 2px ${safeTileColor}CC`
                        : `inset 0 0 0 1px ${safeTileColor}99`,
                    }}
                  >
                    {tileEffect.turnsRemaining > 0 && (
                      <span
                        className="absolute top-0.5 right-0.5 sm:right-1 text-[7px] sm:text-[8px] font-mono font-bold leading-none text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)] tabular-nums"
                      >
                        {tileEffect.turnsRemaining}t
                      </span>
                    )}
                    {tileEffect.turnsRemaining === 0 && (
                      <span
                        className="absolute top-0.5 right-0.5 sm:right-1 text-[8px] sm:text-[9px] font-mono font-bold leading-none text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]"
                      >
                        ∞
                      </span>
                    )}
                    {tileEffect.damageEnemies && (
                      <span
                        className="absolute bottom-0.5 left-0.5 sm:left-1 text-[7px] sm:text-[8px] font-mono font-bold leading-none text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
                      >
                        !
                      </span>
                    )}
                  </div>
                )}

                {/* Racing Kings goal rank marker */}
                {game.mode === 'racingKings' && rank === 7 && (
                  <div className="absolute inset-x-0 top-0 h-1 bg-[#D4A04B]/70 pointer-events-none" />
                )}

                {/* Last move highlight */}
                {(isLastFrom || isLastTo) && !isPremoveFrom && !isPremoveTo && (
                  <div className="absolute inset-0 bg-[#D4A04B]/32 pointer-events-none" />
                )}

                {/* Queued Premove highlight (Chess.com style rose/crimson) */}
                {(isPremoveFrom || isPremoveTo) && (
                  <div className="absolute inset-0 bg-[#E54D4D]/45 ring-2 ring-inset ring-[#FF8A8A]/75 pointer-events-none" />
                )}

                {/* Selected square / Premove selected piece */}
                {(isSelected || isPremoveSelected) && (
                  <div
                    className={`absolute inset-0 pointer-events-none ring-2 ring-inset ${
                      isPremoveSelected
                        ? 'bg-[#E54D4D]/55 ring-[#FFD2D2]/85'
                        : 'bg-[#D4A04B]/45 ring-[#F6F1E5]/70'
                    }`}
                  />
                )}

                {/* Checked king highlight */}
                {isChecked && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        'radial-gradient(circle, rgba(220,38,38,0.85) 0%, rgba(185,28,28,0.45) 55%, transparent 80%)',
                    }}
                  />
                )}

                {/* Active Ability Targeting & Hover Blast Radius Preview (e.g. 9x9 Nuke!) */}
                {isAbilityTarget && !isAbilityPreview && (
                  <div
                    className="absolute inset-0 pointer-events-none ring-1 ring-inset"
                    style={{
                      backgroundColor: `${activeAbility?.ability.vfxColor || '#D4A04B'}18`,
                      borderColor: `${activeAbility?.ability.vfxColor || '#D4A04B'}55`,
                    }}
                  />
                )}
                {isAbilityPreview && (
                  <div
                    className="absolute inset-0 pointer-events-none ring-2 ring-inset"
                    style={{
                      backgroundColor: `${activeAbility?.ability.vfxColor || '#EF4444'}52`,
                      boxShadow: `inset 0 0 0 1px ${activeAbility?.ability.vfxColor || '#EF4444'}`,
                    }}
                  />
                )}

                {/* Crazyhouse drop highlight */}
                {isDropTarget && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <span className="w-[30%] h-[30%] rounded-full bg-emerald-500/70 ring-2 ring-emerald-200/80" />
                  </div>
                )}

                {/* Coordinates */}
                {showCoordinates && fIdx === 0 && (
                  <span
                    className="absolute top-0.5 left-0.5 sm:left-1 text-[8px] sm:text-[10px] font-mono font-semibold leading-none pointer-events-none opacity-80"
                    style={{ color: isLight ? palette.lightCoord : palette.darkCoord }}
                  >
                    {rank + 1}
                  </span>
                )}
                {showCoordinates && rIdx === 7 && (
                  <span
                    className="absolute bottom-0.5 right-0.5 sm:right-1 text-[8px] sm:text-[10px] font-mono font-semibold leading-none pointer-events-none opacity-80"
                    style={{ color: isLight ? palette.lightCoord : palette.darkCoord }}
                  >
                    {FILES[file]}
                  </span>
                )}

                {/* Piece */}
                {piece && (
                  <div
                    draggable={
                      !activeAbility &&
                      !selectedDropType &&
                      piece.frozenTurns === 0 &&
                      ((canInteract && piece.color === game.turn) ||
                        (canPremove && playerColor !== undefined && piece.color === playerColor))
                    }
                    onDragStart={(e) => {
                      setDragFrom({ rank, file });
                      e.dataTransfer.effectAllowed = 'move';
                      onSquareClick({ rank, file });
                    }}
                    className={`relative z-10 w-full h-full flex items-center justify-center transition-transform duration-100 ${
                      dragFrom?.rank === rank && dragFrom?.file === file ? 'opacity-35 scale-90' : 'opacity-100'
                    }`}
                  >
                    <PieceRenderer piece={piece} customPieces={game.customPieces} />
                  </div>
                )}

                {/* Chess.com-style move judgment badge on destination square */}
                {judgmentMeta && (
                  <div
                    title={lastMoveJudgment?.note || `${judgmentMeta.label} — ${judgmentMeta.description}`}
                    style={{ backgroundColor: judgmentMeta.bg }}
                    className="absolute -top-0.5 -right-0.5 sm:top-0.5 sm:right-0.5 z-30 min-w-[16px] h-[16px] sm:min-w-[20px] sm:h-[20px] px-0.5 rounded-full border border-[#13171D]/80 shadow-md flex items-center justify-center text-[8px] sm:text-[10px] font-bold font-mono text-white leading-none pointer-events-auto"
                  >
                    {judgmentMeta.symbol}
                  </div>
                )}

                {/* Legal move dot / capture ring */}
                {moveAction && !activeAbility && !selectedDropType && (
                  <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
                    {moveAction.isCapture ? (
                      <span className="w-[86%] h-[86%] rounded-full border-[4px] border-black/30 ring-1 ring-white/25" />
                    ) : moveAction.isAbilityTeleport ? (
                      <span className="w-[34%] h-[34%] rounded-full bg-sky-400/75 ring-2 ring-sky-200/80" />
                    ) : (
                      <span className="w-[28%] h-[28%] rounded-full bg-black/28" />
                    )}
                  </div>
                )}

                {/* Animated VFX Tile Flash */}
                {fxHit && (
                  <div
                    className="absolute inset-0 z-30 pointer-events-none animate-flash-tile"
                    style={{
                      backgroundColor:
                        fxHit.kind === 'freeze'
                          ? 'rgba(56, 189, 248, 0.55)'
                          : fxHit.kind === 'convert'
                          ? 'rgba(168, 85, 247, 0.55)'
                          : fxHit.kind === 'revive' || fxHit.kind === 'summon'
                          ? 'rgba(16, 185, 129, 0.52)'
                          : `${fxHit.color}88`,
                    }}
                  />
                )}
              </div>
            );
          }),
        )}
      </div>

      {/* Center Shockwave & Banner VFX overlays */}
      {activeEffects.map((fx) => {
        if (fx.kind === 'blast' && fx.center) {
          const dispRow = flipped ? 7 - fx.center.rank : fx.center.rank;
          const dispCol = flipped ? 7 - fx.center.file : fx.center.file;
          const topPct = (7 - dispRow + 0.5) * 12.5;
          const leftPct = (dispCol + 0.5) * 12.5;
          const spanPct = Math.min(180, fx.squares.length >= 25 ? 150 : 60);
          return (
            <div key={fx.id} className="absolute inset-0 pointer-events-none z-40 overflow-hidden">
              <div
                className="absolute rounded-full border-4 animate-shockwave"
                style={{
                  top: `${topPct}%`,
                  left: `${leftPct}%`,
                  width: `${spanPct}%`,
                  height: `${spanPct}%`,
                  marginLeft: `-${spanPct / 2}%`,
                  marginTop: `-${spanPct / 2}%`,
                  borderColor: fx.color,
                  background: `radial-gradient(circle, ${fx.color}AA 0%, ${fx.color}33 48%, transparent 72%)`,
                }}
              />
              {fx.label && (
                <div
                  className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 px-4 py-1.5 rounded bg-[#11151B]/90 border text-sm font-mono font-semibold text-[#ECEAE4] shadow-xl whitespace-nowrap animate-float-up-fade"
                  style={{ borderColor: fx.color }}
                >
                  {fx.label}
                </div>
              )}
            </div>
          );
        }
        if (fx.label) {
          return (
            <div
              key={fx.id}
              className="absolute left-1/2 top-[16%] -translate-x-1/2 z-40 pointer-events-none px-3.5 py-1 rounded bg-[#11151B]/90 border text-xs font-mono font-semibold text-[#ECEAE4] shadow-lg whitespace-nowrap animate-float-up-fade"
              style={{ borderColor: fx.color }}
            >
              {fx.label}
            </div>
          );
        }
        return null;
      })}

      {/* Promotion Picker Modal */}
      {pendingPromotion && (
        <div
          className="absolute inset-0 z-50 bg-black/55 flex items-center justify-center p-2 sm:p-4"
          onClick={onPromotionCancel}
        >
          <div
            className="bg-[#1B212A] border border-white/15 rounded-lg p-3 sm:p-4 shadow-2xl max-w-[96%]"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-xs font-medium text-[#9AA3B2] mb-2.5 sm:mb-3 text-center">Choose promotion</p>
            <div className="flex items-center justify-center gap-1.5 sm:gap-2">
              {promotionOptions.map((pt) => (
                <button
                  key={pt}
                  type="button"
                  onClick={() => onPromotionSelect(pt)}
                  className="w-12 h-12 sm:w-14 sm:h-14 p-1 sm:p-1.5 rounded-md bg-[#252D39] hover:bg-[#D4A04B]/25 border border-white/10 hover:border-[#D4A04B] transition-colors cursor-pointer shrink-0"
                  title={pt.toUpperCase()}
                >
                  <StandardPieceSvg type={pt} color={pendingPromotion.color} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
