import { useMemo, useState } from 'react';
import { EyeOff, Shield, Snowflake, Sparkles, X, Zap } from 'lucide-react';
import { canUseAbility, toAlgebraic } from '../shared/chessEngine';
import type {
  BoardPiece,
  CustomAbility,
  CustomMovement,
  CustomPieceDef,
  GameState,
  PieceColor,
  SquareCoord,
} from '../shared/types';
import { CustomPieceAvatar } from './ChessPieces';

interface CustomPieceInspectorProps {
  game: GameState;
  selectedSquare: SquareCoord | null;
  inspectedSquare: SquareCoord | null;
  canInteract: boolean;
  activeAbility: { piecePos: SquareCoord; ability: CustomAbility } | null;
  onSelectInspected: (coord: SquareCoord | null) => void;
  onActivateAbility: (piecePos: SquareCoord, ab: CustomAbility) => void;
  viewerColor?: PieceColor | 'all';
}

const TRIGGER_LABELS: Record<CustomAbility['trigger'], string> = {
  activated: 'Activated',
  passive: 'Passive',
  on_move: 'On move',
  on_capture: 'On capture',
  on_death: 'On death',
};

/** 7x7 mini visual diagram showing how a custom piece moves */
function MovementMiniGrid({ movement, color }: { movement: CustomMovement; color: 'w' | 'b' }) {
  const half = 3; // -3 .. +3
  const reachable = useMemo(() => {
    const map = new Map<string, 'slide' | 'leap' | 'tp'>();
    const archs = new Set(movement.archetypes);
    const maxR = Math.min(half, Math.max(1, movement.maxRange || 8));
    const fwd = color === 'w' ? 1 : -1;

    const markSlide = (dirs: Array<[number, number]>, limit: number) => {
      for (const [dr, df] of dirs) {
        for (let step = 1; step <= limit; step++) {
          const r = dr * step;
          const f = df * step;
          if (Math.abs(r) <= half && Math.abs(f) <= half) {
            map.set(`${r},${f}`, 'slide');
          }
        }
      }
    };

    const ortho: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const diag: Array<[number, number]> = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

    if (archs.has('queen')) markSlide([...ortho, ...diag], maxR);
    else {
      if (archs.has('rook')) markSlide(ortho, maxR);
      if (archs.has('bishop')) markSlide(diag, maxR);
    }
    if (archs.has('king')) markSlide([...ortho, ...diag], 1);
    if (archs.has('pawn')) {
      map.set(`${fwd},0`, 'slide');
      map.set(`${fwd},1`, 'slide');
      map.set(`${fwd},-1`, 'slide');
    }
    if (archs.has('knight')) {
      const jumps: Array<[number, number]> = [
        [2, 1], [2, -1], [-2, 1], [-2, -1],
        [1, 2], [1, -2], [-1, 2], [-1, -2],
      ];
      for (const [dr, df] of jumps) {
        map.set(`${dr},${df}`, 'leap');
      }
    }
    if (movement.customLeaps) {
      for (const leap of movement.customLeaps) {
        const dr = color === 'w' ? leap.dy : -leap.dy;
        if (Math.abs(dr) <= half && Math.abs(leap.dx) <= half) {
          map.set(`${dr},${leap.dx}`, 'leap');
        }
      }
    }
    return map;
  }, [movement, color]);

  const rows = [3, 2, 1, 0, -1, -2, -3];
  const cols = [-3, -2, -1, 0, 1, 2, 3];

  return (
    <div className="grid grid-cols-7 w-[112px] h-[112px] rounded overflow-hidden border border-white/12 shrink-0">
      {rows.map((dr) =>
        cols.map((df) => {
          const isCenter = dr === 0 && df === 0;
          const isLight = (dr + df + 10) % 2 === 1;
          const kind = reachable.get(`${dr},${df}`);
          return (
            <div
              key={`${dr},${df}`}
              className="relative flex items-center justify-center"
              style={{
                backgroundColor: isCenter
                  ? '#D4A04B'
                  : isLight
                  ? '#262E3A'
                  : '#181D25',
              }}
            >
              {isCenter ? (
                <span className="w-2 h-2 rounded-full bg-[#13171D]" />
              ) : kind === 'leap' ? (
                <span className="w-2 h-2 rotate-45 bg-[#38BDF8]" />
              ) : kind === 'slide' ? (
                <span className="w-1.5 h-1.5 rounded-full bg-[#D4A04B]" />
              ) : movement.canTeleportEmpty || movement.canTeleportCapture ? (
                <span className="w-1 h-1 rounded-full bg-sky-400/35" />
              ) : null}
            </div>
          );
        }),
      )}
    </div>
  );
}

interface CustomEntry {
  coord: SquareCoord;
  piece: BoardPiece;
  def: CustomPieceDef;
}

export function CustomPieceInspector({
  game,
  selectedSquare,
  inspectedSquare,
  canInteract,
  activeAbility,
  onSelectInspected,
  onActivateAbility,
  viewerColor = 'all',
}: CustomPieceInspectorProps) {
  const [tab, setTab] = useState<'abilities' | 'passives' | 'move'>('abilities');

  const isHiddenFromViewer = (p: BoardPiece) =>
    Boolean(p.invisibleTurns && p.invisibleTurns > 0 && viewerColor !== 'all' && p.color !== viewerColor);

  const boardCustomPieces = useMemo<CustomEntry[]>(() => {
    const list: CustomEntry[] = [];
    for (let r = 0; r < game.board.length; r++) {
      const row = game.board[r];
      for (let f = 0; f < row.length; f++) {
        const p = row[f];
        if (!p || !p.customId) continue;
        if (isHiddenFromViewer(p)) continue;
        const def = game.customPieces[p.customId];
        if (!def) continue;
        list.push({ coord: { rank: r, file: f }, piece: p, def });
      }
    }
    // Sort own turn pieces first, then by value
    list.sort((a, b) => {
      if (a.piece.color === game.turn && b.piece.color !== game.turn) return -1;
      if (b.piece.color === game.turn && a.piece.color !== game.turn) return 1;
      return b.def.materialValue - a.def.materialValue;
    });
    return list;
  }, [game, viewerColor]);

  // Determine which piece to inspect: explicit selected custom piece > explicit inspected > null
  const activeEntry = useMemo<CustomEntry | null>(() => {
    const tryCoord = (coord: SquareCoord | null): CustomEntry | null => {
      if (!coord) return null;
      const p = game.board[coord.rank]?.[coord.file];
      if (!p || !p.customId || isHiddenFromViewer(p)) return null;
      const def = game.customPieces[p.customId];
      return def ? { coord, piece: p, def } : null;
    };
    return tryCoord(selectedSquare) ?? tryCoord(inspectedSquare);
  }, [game, selectedSquare, inspectedSquare, viewerColor]);

  if (boardCustomPieces.length === 0) return null;

  // Compact roster view when no custom piece is currently selected/inspected
  if (!activeEntry) {
    return (
      <div className="bg-[#1B212A] border border-white/10 rounded-lg p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-[#ECEAE4]">
            Custom pieces on board ({boardCustomPieces.length})
          </h3>
          <span className="text-[10px] text-[#9AA3B2]">Click to inspect</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {boardCustomPieces.map((entry) => {
            const hasCooldown = Object.values(entry.piece.abilityCooldowns ?? {}).some((v) => v > 0);
            return (
              <button
                key={entry.piece.id}
                type="button"
                onClick={() => onSelectInspected(entry.coord)}
                className="flex items-center gap-1.5 pr-2.5 pl-1 py-1 rounded border border-white/10 bg-[#13171D] hover:border-[#D4A04B]/60 transition-colors cursor-pointer"
                title={`Inspect ${entry.def.name} on ${toAlgebraic(entry.coord)}`}
              >
                <CustomPieceAvatar def={entry.def} color={entry.piece.color} sizeClass="w-6 h-6" />
                <span className="text-[11px] font-medium text-[#ECEAE4] max-w-[82px] truncate">
                  {entry.def.name}
                </span>
                <span className="text-[10px] font-mono text-[#9AA3B2]">
                  {toAlgebraic(entry.coord)}
                </span>
                {hasCooldown && (
                  <span className="text-[9px] font-mono text-amber-400">CD</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const { coord, piece, def } = activeEntry;
  const isOwnerTurn = canInteract && piece.color === game.turn;
  const activatedAbilities = def.abilities.filter((a) => a.trigger === 'activated');
  const passiveAbilities = def.abilities.filter((a) => a.trigger !== 'activated');

  const renderAbilityCard = (ab: CustomAbility) => {
    const cd = piece.abilityCooldowns?.[ab.id] ?? 0;
    const used = piece.abilityUses?.[ab.id] ?? 0;
    const maxUses = ab.maxUses ?? 0;
    const exhausted = maxUses > 0 && used >= maxUses;
    const remaining = maxUses > 0 ? Math.max(0, maxUses - used) : null;
    const usable = isOwnerTurn && ab.trigger === 'activated' && canUseAbility(piece, ab);
    const isTargeting =
      activeAbility?.ability.id === ab.id &&
      activeAbility.piecePos.rank === coord.rank &&
      activeAbility.piecePos.file === coord.file;

    const statusLabel = exhausted
      ? 'Used up'
      : cd > 0
      ? `Cooldown: ${cd}t`
      : remaining !== null
      ? `${remaining}/${maxUses} left`
      : ab.cooldown && ab.cooldown > 0
      ? `Ready · ${ab.cooldown}t CD`
      : 'Ready';

    return (
      <div
        key={ab.id}
        className={`p-2.5 rounded-md border text-xs space-y-1.5 ${
          isTargeting ? 'bg-[#2C2217] border-[#D4A04B]' : 'bg-[#13171D] border-white/8'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <span className="font-semibold text-[#ECEAE4] flex items-center gap-1.5 min-w-0">
            <span
              className="w-2 h-2 rounded-sm shrink-0"
              style={{ backgroundColor: ab.vfxColor || '#D4A04B' }}
            />
            <span className="truncate">{ab.name}</span>
          </span>
          <span
            className={`text-[10px] font-mono shrink-0 tabular-nums ${
              exhausted
                ? 'text-red-300'
                : cd > 0
                ? 'text-amber-300'
                : 'text-emerald-300'
            }`}
          >
            {statusLabel}
          </span>
        </div>

        <p className="text-[11px] text-[#9AA3B2] leading-snug">{ab.description}</p>

        <p className="text-[10px] font-mono text-[#788394] tabular-nums">
          {TRIGGER_LABELS[ab.trigger]} · {ab.type.replace(/_/g, ' ')}
          {ab.size ? ` · ${ab.size}×${ab.size}` : ''}
          {ab.tilePattern && ab.tilePattern !== 'square' ? ` · ${ab.tilePattern}` : ''}
          {ab.range ? ` · range ${ab.range}` : ''}
          {ab.power ? ` · x${ab.power}` : ''}
          {ab.canKillKing ? ' · kills king' : ''}
          {ab.affectsAllies ? ' · hits allies' : ''}
        </p>

        {ab.tileColor && (
          <p className="text-[10px] text-[#CFD5DF] flex items-center gap-1.5">
            <span
              className="inline-block w-2.5 h-2.5 rounded-[2px] border border-white/25 shrink-0"
              style={{ backgroundColor: ab.tileColor }}
            />
            <span>
              Colors squares {ab.tileLabel ? `“${ab.tileLabel}” ` : ''}·{' '}
              {ab.tileDuration === 0 ? 'permanent' : `${ab.tileDuration ?? 3}t`}
              {ab.damageEnemiesOnTile ? ' · hazard KO' : ''}
            </span>
          </p>
        )}

        {ab.trigger === 'activated' && piece.color === game.turn && (
          <button
            type="button"
            disabled={!usable}
            onClick={() => onActivateAbility(coord, ab)}
            className={`w-full py-1.5 px-2.5 rounded text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
              isTargeting
                ? 'bg-[#D4A04B] text-[#13171D]'
                : 'bg-[#252E3B] hover:bg-[#D4A04B] hover:text-[#13171D] text-[#ECEAE4]'
            }`}
          >
            <Zap className="w-3 h-3" />
            {exhausted
              ? 'No uses remaining'
              : cd > 0
              ? `On cooldown (${cd} turn${cd === 1 ? '' : 's'})`
              : isTargeting
              ? 'Targeting on board…'
              : `Activate${ab.size ? ` (${ab.size}×${ab.size})` : ''}`}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="bg-[#1B212A] border border-white/12 rounded-lg p-4 space-y-3">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 pb-3 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <CustomPieceAvatar
            def={def}
            color={piece.color}
            sizeClass="w-12 h-12 shrink-0"
            shields={piece.shields}
            frozen={piece.frozenTurns > 0}
            immortal={piece.immortal}
            invisibleTurns={piece.invisibleTurns ?? 0}
          />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[#ECEAE4] truncate">{def.name}</h3>
            <p className="text-[11px] text-[#9AA3B2] tabular-nums">
              {piece.color === 'w' ? 'White' : 'Black'} · {toAlgebraic(coord)} · Value {def.materialValue}
            </p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[10px] font-mono">
              {piece.shields > 0 && (
                <span className="text-sky-300 flex items-center gap-0.5">
                  <Shield className="w-2.5 h-2.5" /> {piece.shields} shield
                </span>
              )}
              {piece.frozenTurns > 0 && (
                <span className="text-cyan-300 flex items-center gap-0.5">
                  <Snowflake className="w-2.5 h-2.5" /> frozen {piece.frozenTurns}t
                </span>
              )}
              {piece.immortal && (
                <span className="text-[#D4A04B] flex items-center gap-0.5">
                  <Sparkles className="w-2.5 h-2.5" /> immortal
                </span>
              )}
              {Boolean(piece.invisibleTurns && piece.invisibleTurns > 0) && (
                <span className="text-purple-300 flex items-center gap-0.5">
                  <EyeOff className="w-2.5 h-2.5" /> invisible {piece.invisibleTurns}t
                </span>
              )}
              {!piece.shields &&
                !piece.frozenTurns &&
                !piece.immortal &&
                !(piece.invisibleTurns && piece.invisibleTurns > 0) && (
                  <span className="text-[#788394]">No active statuses</span>
                )}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onSelectInspected(null)}
          className="p-1 text-[#667085] hover:text-[#ECEAE4] cursor-pointer shrink-0"
          title="Close inspector"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Quick piece switcher chips */}
      {boardCustomPieces.length > 1 && (
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {boardCustomPieces.map((entry) => {
            const isCurrent =
              entry.coord.rank === coord.rank && entry.coord.file === coord.file;
            return (
              <button
                key={entry.piece.id}
                type="button"
                onClick={() => onSelectInspected(entry.coord)}
                className={`px-2 py-1 rounded text-[10px] font-mono whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                  isCurrent
                    ? 'border-[#D4A04B] bg-[#D4A04B]/18 text-[#ECEAE4]'
                    : 'border-white/8 bg-[#13171D] text-[#9AA3B2] hover:text-[#ECEAE4]'
                }`}
              >
                {entry.piece.color === 'w' ? 'W' : 'B'}·{entry.def.symbol} {toAlgebraic(entry.coord)}
              </button>
            );
          })}
        </div>
      )}

      {/* Clean segmented tabs: Abilities / Passives / Movement */}
      <div className="grid grid-cols-3 gap-1 p-1 bg-[#13171D] rounded-md text-[11px] font-medium">
        <button
          type="button"
          onClick={() => setTab('abilities')}
          className={`py-1.5 rounded transition-colors cursor-pointer whitespace-nowrap ${
            tab === 'abilities' ? 'bg-[#252E3B] text-[#ECEAE4]' : 'text-[#9AA3B2] hover:text-[#ECEAE4]'
          }`}
        >
          Active ({activatedAbilities.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('passives')}
          className={`py-1.5 rounded transition-colors cursor-pointer whitespace-nowrap ${
            tab === 'passives' ? 'bg-[#252E3B] text-[#ECEAE4]' : 'text-[#9AA3B2] hover:text-[#ECEAE4]'
          }`}
        >
          Passives ({passiveAbilities.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('move')}
          className={`py-1.5 rounded transition-colors cursor-pointer whitespace-nowrap ${
            tab === 'move' ? 'bg-[#252E3B] text-[#ECEAE4]' : 'text-[#9AA3B2] hover:text-[#ECEAE4]'
          }`}
        >
          Movement
        </button>
      </div>

      {/* Tab Body */}
      <div className="max-h-[260px] overflow-y-auto space-y-2 pr-1">
        {tab === 'abilities' && (
          <>
            {activatedAbilities.length === 0 ? (
              <p className="text-xs text-[#6E7887] py-4 text-center">
                This piece has no activated abilities. Check Passives or Movement.
              </p>
            ) : (
              activatedAbilities.map(renderAbilityCard)
            )}
          </>
        )}

        {tab === 'passives' && (
          <>
            {passiveAbilities.length === 0 ? (
              <p className="text-xs text-[#6E7887] py-4 text-center">
                No passive or triggered abilities configured.
              </p>
            ) : (
              passiveAbilities.map(renderAbilityCard)
            )}
          </>
        )}

        {tab === 'move' && (
          <div className="flex items-start gap-3.5 p-2 rounded-md bg-[#13171D] border border-white/8">
            <MovementMiniGrid movement={def.movement} color={piece.color} />
            <div className="space-y-1.5 text-xs min-w-0">
              <p className="text-[#ECEAE4] font-semibold capitalize">
                {def.movement.archetypes.join(' + ')}
              </p>
              <p className="text-[11px] text-[#9AA3B2] tabular-nums">
                Max range: <span className="text-[#ECEAE4] font-mono">{def.movement.maxRange}</span> sq
              </p>
              <ul className="space-y-0.5 text-[11px] text-[#CFD5DF]">
                <li>{def.movement.canJump ? '✓ Jumps over blockers' : '· Blocked by pieces'}</li>
                <li>{def.movement.canTeleportEmpty ? '✓ Teleports to empty sq' : '· Standard pathing'}</li>
                {def.movement.canTeleportCapture && (
                  <li>✓ Can warp-capture enemies</li>
                )}
                {def.movement.ignoreCheck && <li>✓ Moves ignoring check pins</li>}
                {def.movement.customLeaps && def.movement.customLeaps.length > 0 && (
                  <li>✓ {def.movement.customLeaps.length} custom leap vector(s)</li>
                )}
              </ul>
              <p className="text-[10px] text-[#788394] pt-0.5">
                Amber dot = move · Blue diamond = leap
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Summary line */}
      {def.summary && (
        <p className="text-[11px] text-[#9AA3B2] leading-snug pt-2 border-t border-white/8">
          {def.summary}
        </p>
      )}
    </div>
  );
}
