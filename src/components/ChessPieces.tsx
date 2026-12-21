import { useState } from 'react';
import { Shield, Snowflake, Sparkles } from 'lucide-react';
import type { BoardPiece, CustomPieceDef, PieceColor, StandardPieceType } from '../shared/types';

export function StandardPieceSvg({
  type,
  color,
  className = 'w-full h-full',
}: {
  type: StandardPieceType;
  color: PieceColor;
  className?: string;
}) {
  const fill = color === 'w' ? '#F6F1E5' : '#1E232B';
  const stroke = color === 'w' ? '#231F1B' : '#EAE4D7';
  const accent = color === 'w' ? '#D6CBB4' : '#353E4B';
  const strokeW = color === 'w' ? 1.75 : 1.45;

  return (
    <svg
      viewBox="0 0 45 45"
      className={className}
      style={{ filter: color === 'w' ? 'drop-shadow(0 2px 2px rgba(0,0,0,0.32))' : 'drop-shadow(0 2px 3px rgba(0,0,0,0.5))' }}
      aria-hidden="true"
    >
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
          <circle cx="15" cy="15.5" r="0.8" fill={stroke} />
          <path d="M24.55 10.4l-.45 1.45.5.15c3.15 1 5.65 2.49 7.9 6.75S35.75 29.06 35.25 39l-.05.5h2.25l.05-.5c.5-10.06-.88-16.85-3.25-21.34-2.37-4.49-5.79-6.64-9.19-7.16l-.51-.1z" fill={accent} stroke="none" />
        </g>
      )}
      {type === 'b' && (
        <g stroke={stroke} strokeWidth={strokeW} strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.35.49-2.32.47-3-.5 1.35-1.94 3-2 3-2z" fill={fill} />
          <path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z" fill={fill} />
          <circle cx="22.5" cy="8" r="2.5" fill={fill} />
          <path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" fill="none" stroke={color === 'w' ? stroke : accent} strokeWidth={1.5} />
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
          <path d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0" fill="none" stroke={accent} strokeWidth={1.35} />
        </g>
      )}
      {type === 'k' && (
        <g stroke={stroke} strokeWidth={strokeW} strokeLinecap="round" strokeLinejoin="round">
          <path d="M22.5 11.63V6M20 8h5" fill="none" strokeWidth={2.2} />
          <path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" fill={fill} />
          <path
            d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z"
            fill={fill}
          />
          <path d="M11.5 30c5.5-3 15.5-3 21 0M11.5 33.5c5.5-3 15.5-3 21 0M11.5 37c5.5-3 15.5-3 21 0" fill="none" stroke={accent} strokeWidth={1.4} />
        </g>
      )}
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
}: {
  def: CustomPieceDef;
  color: PieceColor;
  sizeClass?: string;
  shields?: number;
  frozen?: boolean;
  immortal?: boolean;
}) {
  const [imgError, setImgError] = useState(false);

  const ringClass =
    color === 'w'
      ? 'border-[#F6F1E5] shadow-[0_3px_8px_rgba(0,0,0,0.45),0_0_0_1px_rgba(30,25,20,0.65)]'
      : 'border-[#252B36] shadow-[0_3px_10px_rgba(0,0,0,0.65),0_0_0_1.5px_#D4A04B]';

  return (
    <div className={`relative select-none flex items-center justify-center ${sizeClass}`}>
      <div
        className={`relative w-[88%] h-[88%] rounded-full overflow-hidden border-[2.5px] bg-[#161B22] flex items-center justify-center ${ringClass} ${
          immortal ? 'ring-2 ring-[#D4A04B]' : ''
        }`}
      >
        {def.imageUrl && !imgError ? (
          <img
            src={def.imageUrl}
            alt={def.name}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className={`w-full h-full object-cover ${color === 'b' ? 'brightness-90 contrast-110' : 'brightness-105'}`}
            draggable={false}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#2B3442] to-[#141920] text-[#ECEAE4]">
            <span className="font-mono text-xs font-bold tracking-tight">{def.symbol}</span>
          </div>
        )}

        {/* Crisp side indicator corner strip */}
        <span
          className={`absolute bottom-0 inset-x-0 h-[20%] text-[8px] font-mono font-bold flex items-center justify-center leading-none tracking-tight ${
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
      />
    );
  }
  return (
    <div className={`relative flex items-center justify-center ${className}`}>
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
    </div>
  );
}
