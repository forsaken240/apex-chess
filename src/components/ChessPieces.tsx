import { createContext, useContext, useState, type ReactNode } from 'react';
import { EyeOff, Shield, Snowflake, Sparkles } from 'lucide-react';
import type {
  BoardPiece,
  CustomPieceDef,
  CustomPieceFrame,
  CustomPieceSetDef,
  PieceColor,
  PieceImageSlot,
  PieceSetStyle,
  StandardPieceType,
} from '../shared/types';

export const PIECE_SETS: Array<{
  id: PieceSetStyle;
  label: string;
  description: string;
}> = [
  { id: 'classic', label: 'Classic Staunton', description: 'Warm ivory and charcoal tournament silhouettes.' },
  { id: 'modern', label: 'Modern Geometric', description: 'Bold flat architectural vector pieces.' },
  { id: 'obsidian', label: 'Obsidian & Brass', description: 'Porcelain and onyx trimmed in warm gold.' },
  { id: 'royal', label: 'Royal Marble', description: 'Cool alabaster and midnight sapphire tones.' },
  { id: 'alpha', label: 'Monogram Discs', description: 'High-contrast serif letter tokens for rapid play.' },
];

export const CUSTOM_FRAME_OPTIONS: Array<{
  id: CustomPieceFrame;
  label: string;
}> = [
  { id: 'circle', label: 'Medallion' },
  { id: 'square', label: 'Rounded Tile' },
  { id: 'shield', label: 'Crest' },
];

interface PieceAppearanceValue {
  pieceSet: PieceSetStyle | string;
  customFrame: CustomPieceFrame;
  customPieceSets: CustomPieceSetDef[];
}

const PieceAppearanceContext = createContext<PieceAppearanceValue>({
  pieceSet: 'classic',
  customFrame: 'circle',
  customPieceSets: [],
});

export function PieceAppearanceProvider({
  pieceSet,
  customFrame,
  customPieceSets = [],
  children,
}: {
  pieceSet: PieceSetStyle | string;
  customFrame: CustomPieceFrame;
  customPieceSets?: CustomPieceSetDef[];
  children: ReactNode;
}) {
  return (
    <PieceAppearanceContext.Provider value={{ pieceSet, customFrame, customPieceSets }}>
      {children}
    </PieceAppearanceContext.Provider>
  );
}

export function usePieceAppearance(): PieceAppearanceValue {
  return useContext(PieceAppearanceContext);
}

const MONOGRAM_LABEL: Record<StandardPieceType, string> = {
  k: 'K',
  q: 'Q',
  r: 'R',
  b: 'B',
  n: 'N',
  p: 'P',
};

function StauntonPaths({
  type,
  fill,
  stroke,
  accent,
  strokeW,
  color,
}: {
  type: StandardPieceType;
  fill: string;
  stroke: string;
  accent: string;
  strokeW: number;
  color: PieceColor;
}) {
  return (
    <>
      {type === 'p' && (
        <g stroke={stroke} strokeWidth={strokeW} strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z"
            fill={fill}
          />
          <path d="M13 37.5h19" stroke={accent} strokeWidth={1.6} />
        </g>
      )}
      {type === 'r' && (
        <g stroke={stroke} strokeWidth={strokeW} strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5" fill={fill} />
          <path d="M34 14l-3 3H14l-3-3" fill={fill} />
          <path d="M31 17v12.5H14V17" fill={fill} />
          <path d="M31 29.5l1.5 2.5h-20l1.5-2.5" fill={fill} />
          <path d="M11 14h23M14 17.5h17M14 29h17" stroke={accent} strokeWidth={1.3} fill="none" />
        </g>
      )}
      {type === 'n' && (
        <g stroke={stroke} strokeWidth={strokeW} strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" fill={fill} />
          <path
            d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3"
            fill={fill}
          />
          <circle cx="15" cy="15.5" r="0.85" fill={stroke} />
          <path
            d="M24.55 10.4l-.45 1.45.5.15c3.15 1 5.65 2.49 7.9 6.75S35.75 29.06 35.25 39l-.05.5h2.25l.05-.5c.5-10.06-.88-16.85-3.25-21.34-2.37-4.49-5.79-6.64-9.19-7.16l-.51-.1z"
            fill={accent}
            stroke="none"
          />
        </g>
      )}
      {type === 'b' && (
        <g stroke={stroke} strokeWidth={strokeW} strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.35.49-2.32.47-3-.5 1.35-1.94 3-2 3-2z"
            fill={fill}
          />
          <path
            d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"
            fill={fill}
          />
          <circle cx="22.5" cy="8" r="2.5" fill={fill} />
          <path
            d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5"
            fill="none"
            stroke={color === 'w' ? stroke : accent}
            strokeWidth={1.5}
          />
        </g>
      )}
      {type === 'q' && (
        <g stroke={stroke} strokeWidth={strokeW} strokeLinecap="round" strokeLinejoin="round">
          <circle cx="6" cy="12" r="2.2" fill={fill} />
          <circle cx="14" cy="9" r="2.2" fill={fill} />
          <circle cx="22.5" cy="7.5" r="2.2" fill={fill} />
          <circle cx="31" cy="9" r="2.2" fill={fill} />
          <circle cx="39" cy="12" r="2.2" fill={fill} />
          <path
            d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26z"
            fill={fill}
          />
          <path
            d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"
            fill={fill}
          />
          <path
            d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0"
            fill="none"
            stroke={accent}
            strokeWidth={1.35}
          />
        </g>
      )}
      {type === 'k' && (
        <g stroke={stroke} strokeWidth={strokeW} strokeLinecap="round" strokeLinejoin="round">
          <path d="M22.5 11.63V6M20 8h5" fill="none" strokeWidth={2.2} />
          <path
            d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5"
            fill={fill}
          />
          <path
            d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z"
            fill={fill}
          />
          <path
            d="M11.5 30c5.5-3 15.5-3 21 0M11.5 33.5c5.5-3 15.5-3 21 0M11.5 37c5.5-3 15.5-3 21 0"
            fill="none"
            stroke={accent}
            strokeWidth={1.4}
          />
        </g>
      )}
    </>
  );
}

function ModernGeometricPaths({
  type,
  fill,
  stroke,
  accent,
}: {
  type: StandardPieceType;
  fill: string;
  stroke: string;
  accent: string;
}) {
  return (
    <g stroke={stroke} strokeWidth={1.7} strokeLinejoin="round" strokeLinecap="round">
      {type === 'p' && (
        <>
          <circle cx="22.5" cy="14" r="5.5" fill={fill} />
          <path d="M16.5 21h12l3 13h-18l3-13z" fill={fill} />
          <rect x="11" y="34" width="23" height="5" rx="1.5" fill={accent} />
        </>
      )}
      {type === 'r' && (
        <>
          <path d="M11 9h5v4h4V9h5v4h4V9h5v8H11V9z" fill={fill} />
          <rect x="14" y="17" width="17" height="16" fill={fill} />
          <rect x="10" y="33" width="25" height="6" rx="1.5" fill={accent} />
          <line x1="17" y1="22" x2="28" y2="22" stroke={accent} strokeWidth={1.8} />
        </>
      )}
      {type === 'n' && (
        <>
          <path d="M13 33L16 14l9-6 9 7-4 5-6-2-2 5 9 4v6H13z" fill={fill} />
          <rect x="10" y="33" width="25" height="6" rx="1.5" fill={accent} />
          <circle cx="22" cy="13.5" r="1.4" fill={stroke} stroke="none" />
          <path d="M26 11l5 4" stroke={accent} strokeWidth={2} />
        </>
      )}
      {type === 'b' && (
        <>
          <circle cx="22.5" cy="7.5" r="2.6" fill={accent} />
          <path d="M22.5 10l9 13-5 10h-8l-5-10 9-13z" fill={fill} />
          <path d="M19 18l7 7M26 18l-7 7" stroke={accent} strokeWidth={1.8} />
          <rect x="10" y="33" width="25" height="6" rx="1.5" fill={accent} />
        </>
      )}
      {type === 'q' && (
        <>
          <path d="M8 14l7 10 7.5-15L30 24l7-10-3 19H11L8 14z" fill={fill} />
          <circle cx="8" cy="12" r="2.3" fill={accent} />
          <circle cx="22.5" cy="7.5" r="2.5" fill={accent} />
          <circle cx="37" cy="12" r="2.3" fill={accent} />
          <rect x="10" y="33" width="25" height="6" rx="1.5" fill={accent} />
        </>
      )}
      {type === 'k' && (
        <>
          <path d="M22.5 4.5v8M18.5 8.5h8" stroke={accent} strokeWidth={2.6} />
          <path d="M12 16l10.5-3L33 16l-2.5 17h-16L12 16z" fill={fill} />
          <path d="M15.5 23h14" stroke={accent} strokeWidth={2} />
          <rect x="10" y="33" width="25" height="6" rx="1.5" fill={accent} />
        </>
      )}
    </g>
  );
}

export function StandardPieceSvg({
  type,
  color,
  className = 'w-full h-full',
  styleOverride,
  customSetOverride,
}: {
  type: StandardPieceType;
  color: PieceColor;
  className?: string;
  styleOverride?: PieceSetStyle | string;
  customSetOverride?: CustomPieceSetDef;
}) {
  const ctx = usePieceAppearance();
  const rawStyle = styleOverride ?? ctx.pieceSet;

  // Resolve user-uploaded / Workshop custom piece set (via override or "custom:<id>")
  const resolvedCustomSet =
    customSetOverride ??
    (typeof rawStyle === 'string' && rawStyle.startsWith('custom:')
      ? ctx.customPieceSets.find((s) => s.id === rawStyle.slice(7))
      : undefined);

  if (resolvedCustomSet) {
    const slot = `${color}${type}` as PieceImageSlot;
    const mirrorSlot = `w${type}` as PieceImageSlot;
    const directImg = resolvedCustomSet.images[slot];
    const mirroredImg =
      !directImg && color === 'b' && resolvedCustomSet.autoMirrorColors
        ? resolvedCustomSet.images[mirrorSlot]
        : undefined;
    const finalImg = directImg || mirroredImg;

    if (finalImg) {
      return (
        <img
          src={finalImg}
          alt={`${color === 'w' ? 'White' : 'Black'} ${type.toUpperCase()}`}
          draggable={false}
          referrerPolicy="no-referrer"
          className={`${className} object-contain select-none pointer-events-none ${
            mirroredImg ? 'brightness-[0.38] contrast-125 drop-shadow-[0_0_2px_rgba(212,160,75,0.9)]' : 'drop-shadow-[0_2px_3px_rgba(0,0,0,0.45)]'
          }`}
        />
      );
    }
  }

  const activeStyle: PieceSetStyle = resolvedCustomSet
    ? resolvedCustomSet.fallbackStyle
    : (rawStyle as PieceSetStyle);

  if (activeStyle === 'alpha') {
    const bg = color === 'w' ? '#F5F0E4' : '#181D24';
    const fg = color === 'w' ? '#1A1F26' : '#E8C57B';
    const ring = color === 'w' ? '#2B251E' : '#D4A04B';
    return (
      <svg
        viewBox="0 0 45 45"
        className={className}
        style={{ filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.4))' }}
        aria-hidden="true"
      >
        <circle cx="22.5" cy="22.5" r="18.5" fill={bg} stroke={ring} strokeWidth={2.2} />
        <circle cx="22.5" cy="22.5" r="14.5" fill="none" stroke={ring} strokeOpacity={0.35} strokeWidth={1.1} />
        <text
          x="22.5"
          y="29.5"
          textAnchor="middle"
          fill={fg}
          fontFamily="Georgia, 'Times New Roman', serif"
          fontWeight="700"
          fontSize="21"
        >
          {MONOGRAM_LABEL[type]}
        </text>
      </svg>
    );
  }

  if (activeStyle === 'modern') {
    const fill = color === 'w' ? '#F8F6F1' : '#1A202C';
    const stroke = color === 'w' ? '#1A202C' : '#E2E8F0';
    const accent = color === 'w' ? '#CBD5E1' : '#475569';
    return (
      <svg
        viewBox="0 0 45 45"
        className={className}
        style={{ filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.42))' }}
        aria-hidden="true"
      >
        <ModernGeometricPaths type={type} fill={fill} stroke={stroke} accent={accent} />
      </svg>
    );
  }

  if (activeStyle === 'obsidian') {
    const fill = color === 'w' ? '#F5F2EA' : '#111419';
    const stroke = color === 'w' ? '#4A3817' : '#D4A04B';
    const accent = color === 'w' ? '#C59A45' : '#8A6728';
    return (
      <svg
        viewBox="0 0 45 45"
        className={className}
        style={{
          filter:
            color === 'w'
              ? 'drop-shadow(0 2px 3px rgba(0,0,0,0.42))'
              : 'drop-shadow(0 2px 4px rgba(0,0,0,0.65))',
        }}
        aria-hidden="true"
      >
        <StauntonPaths
          type={type}
          fill={fill}
          stroke={stroke}
          accent={accent}
          strokeW={1.65}
          color={color}
        />
      </svg>
    );
  }

  if (activeStyle === 'royal') {
    const fill = color === 'w' ? '#EEF2F7' : '#1E324D';
    const stroke = color === 'w' ? '#1F2D42' : '#DCE6F5';
    const accent = color === 'w' ? '#9EB0C8' : '#4F719B';
    return (
      <svg
        viewBox="0 0 45 45"
        className={className}
        style={{ filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.45))' }}
        aria-hidden="true"
      >
        <StauntonPaths
          type={type}
          fill={fill}
          stroke={stroke}
          accent={accent}
          strokeW={1.65}
          color={color}
        />
      </svg>
    );
  }

  // Default: Classic Staunton
  const fill = color === 'w' ? '#F6F1E5' : '#1E232B';
  const stroke = color === 'w' ? '#231F1B' : '#EAE4D7';
  const accent = color === 'w' ? '#D6CBB4' : '#353E4B';
  const strokeW = color === 'w' ? 1.75 : 1.45;

  return (
    <svg
      viewBox="0 0 45 45"
      className={className}
      style={{
        filter:
          color === 'w'
            ? 'drop-shadow(0 2px 2px rgba(0,0,0,0.32))'
            : 'drop-shadow(0 2px 3px rgba(0,0,0,0.5))',
      }}
      aria-hidden="true"
    >
      <StauntonPaths
        type={type}
        fill={fill}
        stroke={stroke}
        accent={accent}
        strokeW={strokeW}
        color={color}
      />
    </svg>
  );
}

export function CustomPieceAvatar({
  def,
  color,
  sizeClass = 'w-full h-full',
  shields = 0,
  frozen = false,
  immortal = false,
  invisibleTurns = 0,
  frameOverride,
}: {
  def: CustomPieceDef;
  color: PieceColor;
  sizeClass?: string;
  shields?: number;
  frozen?: boolean;
  immortal?: boolean;
  invisibleTurns?: number;
  frameOverride?: CustomPieceFrame;
}) {
  const [imgError, setImgError] = useState(false);
  const { customFrame } = usePieceAppearance();
  const activeFrame = frameOverride ?? customFrame;
  const isInvisible = invisibleTurns > 0;

  const shapeClass =
    activeFrame === 'square'
      ? 'rounded-xl'
      : activeFrame === 'shield'
      ? 'rounded-t-md rounded-b-[45%]'
      : 'rounded-full';

  const ringClass =
    color === 'w'
      ? 'border-[#F6F1E5] shadow-[0_3px_8px_rgba(0,0,0,0.45),0_0_0_1px_rgba(30,25,20,0.65)]'
      : 'border-[#252B36] shadow-[0_3px_10px_rgba(0,0,0,0.65),0_0_0_1.5px_#D4A04B]';

  return (
    <div
      className={`relative select-none flex items-center justify-center ${sizeClass} ${
        isInvisible ? 'opacity-55' : ''
      }`}
    >
      <div
        className={`relative w-[88%] h-[88%] overflow-hidden border-[2.5px] bg-[#161B22] flex flex-col items-center justify-center ${shapeClass} ${ringClass} ${
          immortal ? 'ring-2 ring-[#D4A04B]' : ''
        } ${isInvisible ? 'border-dashed ring-2 ring-purple-400/80' : ''}`}
      >
        {def.imageUrl && !imgError ? (
          <div className="w-full flex-1 min-h-0 flex items-center justify-center p-[4%]">
            <img
              src={def.imageUrl}
              alt={def.name}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className={`max-w-full max-h-full w-full h-full object-contain ${color === 'b' ? 'brightness-90 contrast-110' : 'brightness-105'}`}
              draggable={false}
            />
          </div>
        ) : (
          <div className="w-full flex-1 min-h-0 flex flex-col items-center justify-center bg-gradient-to-br from-[#2B3442] to-[#141920] text-[#ECEAE4]">
            <span className="font-mono text-xs font-bold tracking-tight">{def.symbol}</span>
          </div>
        )}

        {/* Crisp side indicator strip */}
        <span
          className={`w-full h-[20%] shrink-0 text-[8px] font-mono font-bold flex items-center justify-center leading-none tracking-tight ${
            color === 'w' ? 'bg-[#F6F1E5]/92 text-[#1A1D22]' : 'bg-[#12161C]/92 text-[#D4A04B]'
          }`}
        >
          {def.symbol}
        </span>

        {frozen && (
          <div className="absolute inset-0 bg-sky-400/35 flex items-center justify-center">
            <Snowflake className="w-5 h-5 text-sky-100 drop-shadow" />
          </div>
        )}
      </div>

      {shields > 0 && (
        <span
          title={`${shields} shield charge(s)`}
          className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#1C2C3E] border border-sky-400 text-sky-200 text-[10px] font-mono font-semibold flex items-center justify-center gap-0.5 shadow"
        >
          <Shield className="w-2.5 h-2.5" />
          {shields}
        </span>
      )}

      {immortal && (
        <span
          title="Immortal"
          className="absolute -top-0.5 -left-0.5 w-[17px] h-[17px] rounded-full bg-[#2B2415] border border-[#D4A04B] text-[#D4A04B] flex items-center justify-center shadow"
        >
          <Sparkles className="w-2.5 h-2.5" />
        </span>
      )}

      {isInvisible && (
        <span
          title={`Hidden from opponent for ${invisibleTurns} more turn(s)`}
          className="absolute -bottom-0.5 -left-0.5 min-w-[20px] h-[16px] px-1 rounded-full bg-[#27183B] border border-purple-400/90 text-purple-200 text-[9px] font-mono font-bold flex items-center justify-center gap-0.5 shadow"
        >
          <EyeOff className="w-2.5 h-2.5" />
          {invisibleTurns}
        </span>
      )}
    </div>
  );
}

export function PieceRenderer({
  piece,
  customPieces,
  className = 'w-full h-full',
}: {
  piece: BoardPiece;
  customPieces: Record<string, CustomPieceDef>;
  className?: string;
}) {
  if (piece.customId && customPieces[piece.customId]) {
    return (
      <CustomPieceAvatar
        def={customPieces[piece.customId]}
        color={piece.color}
        sizeClass={className}
        shields={piece.shields}
        frozen={piece.frozenTurns > 0}
        immortal={piece.immortal}
        invisibleTurns={piece.invisibleTurns ?? 0}
      />
    );
  }
  const isInvisible = Boolean(piece.invisibleTurns && piece.invisibleTurns > 0);
  return (
    <div className={`relative flex items-center justify-center ${className} ${isInvisible ? 'opacity-55' : ''}`}>
      <StandardPieceSvg type={piece.type} color={piece.color} className="w-[88%] h-[88%]" />
      {piece.frozenTurns > 0 && (
        <div className="absolute inset-1 rounded-full bg-sky-400/25 flex items-center justify-center pointer-events-none">
          <Snowflake className="w-5 h-5 text-sky-100 drop-shadow" />
        </div>
      )}
      {piece.shields > 0 && (
        <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-0.5 rounded-full bg-[#1C2C3E] border border-sky-400 text-sky-200 text-[9px] font-mono flex items-center justify-center">
          {piece.shields}
        </span>
      )}
      {isInvisible && (
        <span
          title={`Hidden from opponent for ${piece.invisibleTurns} more turn(s)`}
          className="absolute -bottom-0.5 -left-0.5 min-w-[20px] h-[16px] px-1 rounded-full bg-[#27183B] border border-purple-400/90 text-purple-200 text-[9px] font-mono font-bold flex items-center justify-center gap-0.5 shadow"
        >
          <EyeOff className="w-2.5 h-2.5" />
          {piece.invisibleTurns}
        </span>
      )}
    </div>
  );
}
