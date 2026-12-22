import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { FILES } from '../shared/chessEngine';
import type { CustomPieceDef, CustomSlotAssignment, StandardPieceType } from '../shared/types';
import { CustomPieceAvatar, StandardPieceSvg } from './ChessPieces';

export type BotArmyPreset = 'mirror' | 'starters' | 'standard' | 'chaos';

interface CustomLoadoutEditorProps {
  pieces: CustomPieceDef[];
  loadout: CustomSlotAssignment[];
  botPreset: BotArmyPreset;
  onChangeLoadout: (next: CustomSlotAssignment[]) => void;
  onChangeBotPreset: (preset: BotArmyPreset) => void;
  onOpenForge: () => void;
}

const BACK_RANK: StandardPieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];

export function CustomLoadoutEditor({
  pieces,
  loadout,
  botPreset,
  onChangeLoadout,
  onChangeBotPreset,
  onOpenForge,
}: CustomLoadoutEditorProps) {
  const [brushId, setBrushId] = useState<string>(pieces[0]?.id ?? 'starter-nuke');

  const assignmentMap = new Map<string, string>();
  for (const s of loadout) assignmentMap.set(s.square, s.customId);

  const pieceById = new Map<string, CustomPieceDef>();
  for (const p of pieces) pieceById.set(p.id, p);

  const handleToggleSquare = (square: string) => {
    if (square === 'e1') return; // preserve king
    if (brushId === '__clear__') {
      onChangeLoadout(loadout.filter((s) => s.square !== square));
      return;
    }
    const existing = assignmentMap.get(square);
    if (existing === brushId) {
      onChangeLoadout(loadout.filter((s) => s.square !== square));
    } else {
      const rest = loadout.filter((s) => s.square !== square);
      onChangeLoadout([...rest, { square, customId: brushId }]);
    }
  };

  return (
    <div className="bg-[#1B212A] border border-white/10 rounded-lg p-3.5 sm:p-5 space-y-4 sm:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-white/10">
        <div>
          <h3 className="font-display text-lg font-semibold text-[#ECEAE4]">Custom Army Setup</h3>
          <p className="text-xs text-[#9AA3B2]">
            Select a piece below, then click any square on ranks 1–2 (except your King on e1) to place it.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChangeLoadout([])}
          className="text-xs text-[#9AA3B2] hover:text-[#ECEAE4] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Clear all
        </button>
      </div>

      {/* Piece brush selector */}
      <div className="flex flex-wrap gap-2">
        {pieces.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setBrushId(p.id)}
            className={`flex items-center gap-2 pr-3 pl-1.5 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              brushId === p.id
                ? 'border-[#D4A04B] bg-[#D4A04B]/18 text-[#ECEAE4]'
                : 'border-white/10 bg-[#13171D] text-[#9AA3B2] hover:text-[#ECEAE4]'
            }`}
          >
            <CustomPieceAvatar def={p} color="w" sizeClass="w-7 h-7" />
            <span>{p.name}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => setBrushId('__clear__')}
          className={`px-3 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
            brushId === '__clear__'
              ? 'border-red-400 bg-red-500/15 text-red-200'
              : 'border-white/10 bg-[#13171D] text-[#9AA3B2] hover:text-[#ECEAE4]'
          }`}
        >
          Eraser
        </button>
        <button
          type="button"
          onClick={onOpenForge}
          className="px-3 py-1.5 rounded-md border border-white/15 bg-transparent hover:bg-white/5 text-xs font-medium text-[#D4A04B] cursor-pointer whitespace-nowrap"
        >
          + Create with AI
        </button>
      </div>

      {/* Ranks 2 & 1 interactive strip */}
      <div className="grid grid-cols-8 rounded-md overflow-hidden border border-white/15 max-w-[520px]">
        {[1, 0].map((rank) =>
          FILES.map((file, fIdx) => {
            const sq = `${file}${rank + 1}`;
            const isLight = (rank + fIdx) % 2 === 1;
            const assignedId = assignmentMap.get(sq);
            const customDef = assignedId ? pieceById.get(assignedId) : undefined;
            const isKingSlot = sq === 'e1';

            return (
              <button
                key={sq}
                type="button"
                disabled={isKingSlot}
                onClick={() => handleToggleSquare(sq)}
                style={{ backgroundColor: isLight ? '#E9DEC8' : '#7A5438' }}
                className={`relative aspect-square flex items-center justify-center p-1 transition-opacity ${
                  isKingSlot ? 'cursor-not-allowed opacity-90' : 'cursor-pointer hover:brightness-110'
                }`}
                title={isKingSlot ? 'King (locked)' : `Place on ${sq}`}
              >
                <span
                  className="absolute bottom-0.5 right-1 text-[9px] font-mono font-semibold opacity-75"
                  style={{ color: isLight ? '#7A5438' : '#E9DEC8' }}
                >
                  {sq}
                </span>
                {customDef ? (
                  <CustomPieceAvatar def={customDef} color="w" sizeClass="w-full h-full" />
                ) : (
                  <StandardPieceSvg type={rank === 1 ? 'p' : BACK_RANK[fIdx]} color="w" className="w-[82%] h-[82%]" />
                )}
              </button>
            );
          }),
        )}
      </div>

      {/* AI opponent army selector */}
      <div className="pt-2 border-t border-white/8 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-[#9AA3B2] mr-1">AI Opponent brings:</span>
        {(
          [
            { id: 'mirror', label: 'Mirror My Army' },
            { id: 'starters', label: 'Starter Bosses' },
            { id: 'chaos', label: 'Random Chaos' },
            { id: 'standard', label: 'Classic Chess' },
          ] as Array<{ id: BotArmyPreset; label: string }>
        ).map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChangeBotPreset(opt.id)}
            className={`px-3 py-1.5 rounded border font-medium transition-colors cursor-pointer whitespace-nowrap ${
              botPreset === opt.id
                ? 'border-[#D4A04B] bg-[#D4A04B]/18 text-[#ECEAE4]'
                : 'border-white/10 bg-[#13171D] text-[#9AA3B2] hover:text-[#ECEAE4]'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}
