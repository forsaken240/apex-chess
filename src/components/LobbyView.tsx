import { useState } from 'react';
import { Play, RefreshCw, Trash2, Users, Wand2 } from 'lucide-react';
import {
  CHESS_MODES,
  TIME_CONTROLS,
  type ChessMode,
  type CustomPieceDef,
  type CustomSlotAssignment,
  type PieceColor,
  type RoomSummary,
  type TimeControl,
} from '../shared/types';
import { CustomPieceAvatar } from './ChessPieces';
import { CustomLoadoutEditor, type BotArmyPreset } from './CustomLoadoutEditor';

interface LobbyViewProps {
  selectedMode: ChessMode;
  onSelectMode: (mode: ChessMode) => void;
  timeControl: TimeControl;
  onSelectTimeControl: (tc: TimeControl) => void;
  skillLevel: number;
  onChangeSkillLevel: (lv: number) => void;
  sideChoice: PieceColor | 'random';
  onChangeSideChoice: (s: PieceColor | 'random') => void;
  customPieces: CustomPieceDef[];
  loadout: CustomSlotAssignment[];
  botPreset: BotArmyPreset;
  onChangeLoadout: (next: CustomSlotAssignment[]) => void;
  onChangeBotPreset: (preset: BotArmyPreset) => void;
  playerName: string;
  onChangePlayerName: (name: string) => void;
  userElo?: number;
  modeElos?: Partial<Record<ChessMode, number>>;
  isSignedIn?: boolean;
  openRooms: RoomSummary[];
  wsConnected: boolean;
  onRefreshRooms: () => void;
  onClearRooms?: () => void;
  clearingRooms?: boolean;
  onStartVsStockfish: () => void;
  onStartLocal: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onOpenForge: () => void;
  onOpenEditor: () => void;
  onOpenAccount?: () => void;
}

function approxElo(level: number): number {
  return Math.round(700 + level * 125);
}

export function LobbyView({
  selectedMode,
  onSelectMode,
  timeControl,
  onSelectTimeControl,
  skillLevel,
  onChangeSkillLevel,
  sideChoice,
  onChangeSideChoice,
  customPieces,
  loadout,
  botPreset,
  onChangeLoadout,
  onChangeBotPreset,
  playerName,
  onChangePlayerName,
  userElo,
  modeElos,
  isSignedIn = false,
  openRooms,
  wsConnected,
  onRefreshRooms,
  onClearRooms,
  clearingRooms = false,
  onStartVsStockfish,
  onStartLocal,
  onCreateRoom,
  onJoinRoom,
  onOpenForge,
  onOpenEditor,
  onOpenAccount,
}: LobbyViewProps) {
  const [joinCode, setJoinCode] = useState('');
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const activeMode = CHESS_MODES.find((m) => m.id === selectedMode) ?? CHESS_MODES[0];

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8 sm:space-y-12">
      {/* Hero Split Banner */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-center space-y-4 sm:space-y-6 py-1 sm:py-2">
          <p className="text-xs font-medium text-[#D4A04B]">
            Standard · Chess960 · Variants · Custom AI Mode
          </p>
          <h1 className="font-display text-3xl sm:text-4xl md:text-5xl font-semibold tracking-tight leading-[1.08] text-[#ECEAE4] [text-wrap:balance]">
            Classic chess, Stockfish 19, and limitless custom pieces
          </h1>
          <p className="text-sm sm:text-[15px] text-[#9AA3B2] leading-relaxed max-w-[54ch]">
            Play every classic variant against Stockfish or live online opponents. Step into the Piece Forge to upload artwork, describe any ability—like a 9x9 nuke—and deploy it straight onto the board.
          </p>
          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 pt-1">
            <button
              type="button"
              onClick={onStartVsStockfish}
              className="flex-1 sm:flex-initial justify-center px-5 py-3 rounded-md bg-[#D4A04B] hover:bg-[#E0AF5D] text-[#13171D] text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Play className="w-4 h-4" />
              Play vs Stockfish
            </button>
            <button
              type="button"
              onClick={onOpenForge}
              className="flex-1 sm:flex-initial justify-center px-5 py-3 rounded-md bg-[#1B212A] hover:bg-[#252E3B] border border-white/12 text-[#ECEAE4] text-sm font-medium flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Wand2 className="w-4 h-4 text-[#D4A04B]" />
              Piece Forge
            </button>
            <button
              type="button"
              onClick={onOpenEditor}
              className="px-4 py-2.5 sm:py-3 text-sm font-medium text-[#CFD5DF] hover:text-[#D4A04B] transition-colors cursor-pointer whitespace-nowrap"
            >
              FEN Builder →
            </button>
          </div>
        </div>

        <div className="lg:col-span-6 relative rounded-lg overflow-hidden border border-white/10 min-h-[200px] sm:min-h-[280px] bg-[#1B212A]">
          {!heroImgFailed ? (
            <img
              src="/images/hero_chess_hall_1797829160162.jpg"
              alt="Handcrafted walnut and maple tournament chessboard"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="w-full h-full object-cover lg:h-full"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#2C241B] via-[#1B212A] to-[#13171D]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#13171D]/85 via-[#13171D]/20 to-transparent" />
          <div className="absolute bottom-4 left-4 right-4 sm:bottom-5 sm:left-5 sm:right-5 flex items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#D4A04B]">10 game modes ready</p>
              <p className="text-xs sm:text-sm text-[#ECEAE4] mt-0.5">
                Browser-side Stockfish 19 + real-time cloud rooms
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Mode Selector Grid */}
      <section id="modes" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-3 border-b border-white/10">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">01. Choose game mode</h2>
            <p className="text-xs text-[#9AA3B2] mt-0.5">{activeMode.description}</p>
          </div>
          <span className="text-xs text-[#9AA3B2]">
            {activeMode.stockfishNative ? 'Powered by Stockfish 19' : 'Powered by Custom Tactical Engine'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {CHESS_MODES.map((m) => {
            const active = m.id === selectedMode;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMode(m.id)}
                className={`text-left p-3 sm:p-3.5 rounded-md border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#26211A] border-[#D4A04B] text-[#ECEAE4]'
                    : 'bg-[#1B212A] border-white/8 hover:border-white/25 text-[#CFD5DF]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs sm:text-sm font-semibold truncate">{m.name}</span>
                  {isSignedIn && modeElos?.[m.id] !== undefined && (
                    <span className="text-[11px] font-mono text-[#D4A04B] tabular-nums shrink-0">
                      {modeElos[m.id]}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#9AA3B2] mt-1 line-clamp-2 leading-snug">
                  {m.rulesSummary}
                </p>
              </button>
            );
          })}
        </div>

        {/* Inline Custom Army Setup when Custom Mode is active */}
        {selectedMode === 'custom' && (
          <CustomLoadoutEditor
            pieces={customPieces}
            loadout={loadout}
            botPreset={botPreset}
            onChangeLoadout={onChangeLoadout}
            onChangeBotPreset={onChangeBotPreset}
            onOpenForge={onOpenForge}
          />
        )}
      </section>

      {/* Play vs Stockfish & Online Multiplayer Split */}
      <section id="multiplayer" className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-start">
        {/* Left: Solo vs Stockfish / Local */}
        <div className="lg:col-span-6 bg-[#1B212A] border border-white/10 rounded-lg p-4 sm:p-6 space-y-5">
          <div className="pb-3 border-b border-white/10">
            <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
              02. Play vs Stockfish
            </h2>
            <p className="text-xs text-[#9AA3B2] mt-0.5">
              Adjust engine strength from casual club play to grandmaster level.
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#9AA3B2]">Strength</span>
              <span className="font-mono font-semibold text-[#ECEAE4] tabular-nums">
                Level {skillLevel} · ~{approxElo(skillLevel)} Elo
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={20}
              value={skillLevel}
              onChange={(e) => onChangeSkillLevel(Number(e.target.value))}
              className="w-full accent-[#D4A04B] cursor-pointer"
            />
          </div>

          <div className="space-y-2">
            <span className="block text-xs text-[#9AA3B2]">Time control</span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {TIME_CONTROLS.map((tc) => (
                <button
                  key={tc.label}
                  type="button"
                  onClick={() => onSelectTimeControl(tc)}
                  className={`py-2 px-3 text-xs font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                    timeControl.label === tc.label
                      ? 'border-[#D4A04B] bg-[#D4A04B]/18 text-[#ECEAE4]'
                      : 'border-white/10 bg-[#13171D] text-[#9AA3B2] hover:text-[#ECEAE4]'
                  }`}
                >
                  {tc.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-xs text-[#9AA3B2]">Play as</span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'w', label: 'White' },
                  { id: 'random', label: 'Random' },
                  { id: 'b', label: 'Black' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeSideChoice(opt.id)}
                  className={`py-2 px-3 text-xs font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                    sideChoice === opt.id
                      ? 'border-[#D4A04B] bg-[#D4A04B]/18 text-[#ECEAE4]'
                      : 'border-white/10 bg-[#13171D] text-[#9AA3B2] hover:text-[#ECEAE4]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-3 pt-2">
            <button
              type="button"
              onClick={onStartVsStockfish}
              className="flex-1 py-3 px-4 rounded-md bg-[#D4A04B] hover:bg-[#E0AF5D] text-[#13171D] text-sm font-semibold cursor-pointer"
            >
              Start {activeMode.shortName} Match
            </button>
            <button
              type="button"
              onClick={onStartLocal}
              className="py-3 px-4 rounded-md bg-[#252E3B] hover:bg-[#313D4E] text-[#ECEAE4] text-sm font-medium cursor-pointer whitespace-nowrap"
            >
              Pass & Play
            </button>
          </div>
        </div>

        {/* Right: Online Multiplayer Rooms */}
        <div className="lg:col-span-6 bg-[#1B212A] border border-white/10 rounded-lg p-4 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/10">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
                03. Online multiplayer
              </h2>
              <p className="text-xs text-[#9AA3B2] mt-0.5">
                Host a live {activeMode.name} room or join by code. Custom pieces sync automatically.
              </p>
            </div>
            <span className="flex items-center gap-1.5 text-xs text-[#9AA3B2] shrink-0">
              <span
                className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-emerald-500' : 'bg-amber-500'}`}
              />
              {wsConnected ? 'Live' : 'Sign in'}
            </span>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
              <label htmlFor="player-name-input" className="text-[#9AA3B2]">
                Your display name
              </label>
              {isSignedIn && (modeElos?.[selectedMode] ?? userElo) !== undefined ? (
                <button
                  type="button"
                  onClick={onOpenAccount}
                  className="font-mono font-semibold text-[#D4A04B] hover:text-[#E5B869] tabular-nums cursor-pointer whitespace-nowrap"
                >
                  {activeMode.shortName}: {modeElos?.[selectedMode] ?? userElo} Elo
                </button>
              ) : onOpenAccount ? (
                <button
                  type="button"
                  onClick={onOpenAccount}
                  className="text-[#D4A04B] hover:text-[#E5B869] font-medium cursor-pointer whitespace-nowrap"
                >
                  Sign in for Elo & cloud save
                </button>
              ) : null}
            </div>
            <input
              id="player-name-input"
              type="text"
              value={playerName}
              maxLength={24}
              onChange={(e) => onChangePlayerName(e.target.value)}
              placeholder="Enter nickname"
              className="w-full px-3.5 py-2.5 sm:py-2 text-base sm:text-sm bg-[#13171D] border border-white/12 rounded-md text-[#ECEAE4] outline-none focus:border-[#D4A04B]"
            />
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={onCreateRoom}
              className="flex-1 py-2.5 px-4 rounded-md bg-[#ECEAE4] hover:bg-white text-[#13171D] text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <Users className="w-4 h-4" />
              Create {activeMode.shortName} Room
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (joinCode.trim()) onJoinRoom(joinCode.trim().toUpperCase());
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="Room code"
                maxLength={6}
                className="flex-1 sm:flex-initial sm:w-28 min-w-0 px-3 py-2 text-base sm:text-xs font-mono uppercase bg-[#13171D] border border-white/12 rounded-md text-[#ECEAE4] outline-none focus:border-[#D4A04B]"
              />
              <button
                type="submit"
                className="px-4 py-2 min-h-[40px] sm:min-h-0 rounded-md bg-[#252E3B] hover:bg-[#313D4E] text-xs font-semibold text-[#ECEAE4] cursor-pointer whitespace-nowrap shrink-0"
              >
                Join
              </button>
            </form>
          </div>

          {/* Open rooms list */}
          {(() => {
            const visibleRooms = openRooms.filter(
              (room) => room.status === 'waiting' || room.status === 'active',
            );
            return (
              <div className="space-y-2 pt-2 border-t border-white/8">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#9AA3B2]">
                    Open rooms ({visibleRooms.length})
                  </span>
                  <div className="flex items-center gap-2.5">
                    {isSignedIn && visibleRooms.length > 0 && onClearRooms && (
                      <button
                        type="button"
                        disabled={clearingRooms}
                        onClick={onClearRooms}
                        className="text-xs text-[#9AA3B2] hover:text-red-300 disabled:opacity-50 flex items-center gap-1 min-h-[32px] px-1 cursor-pointer"
                        title="Remove your waiting rooms and close your active rooms"
                      >
                        <Trash2 className="w-3 h-3" />
                        {clearingRooms ? 'Clearing…' : 'Clear mine'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onRefreshRooms}
                      className="text-xs text-[#9AA3B2] hover:text-[#ECEAE4] flex items-center gap-1 min-h-[32px] px-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Refresh
                    </button>
                  </div>
                </div>
                <div className="max-h-[200px] sm:max-h-[168px] overflow-y-auto divide-y divide-white/8">
                  {visibleRooms.length === 0 ? (
                    <p className="text-xs text-[#667085] py-5 text-center">
                      No open rooms right now. Create one to invite a friend.
                    </p>
                  ) : (
                    visibleRooms.map((room) => {
                      const canSit = room.status === 'waiting' && !room.blackName;
                      return (
                        <div key={room.code} className="flex items-center justify-between py-2.5 gap-3 text-xs">
                          <div className="min-w-0">
                            <p className="text-[#ECEAE4] font-medium truncate">
                              {room.whiteName} · <span className="font-mono text-[#D4A04B]">{room.code}</span>
                            </p>
                            <p className="text-[#9AA3B2] text-[11px] tabular-nums truncate">
                              {CHESS_MODES.find((m) => m.id === room.mode)?.name ?? room.mode} · {room.timeControl.label}
                              {canSit ? ' · Open seat' : ' · Live match'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onJoinRoom(room.code)}
                            className="px-3.5 py-2 sm:px-3 sm:py-1.5 min-h-[36px] sm:min-h-0 rounded bg-[#252E3B] hover:bg-[#D4A04B] hover:text-[#13171D] text-[#ECEAE4] font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                          >
                            {canSit ? 'Join' : 'Spectate'}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      </section>

      {/* Custom Pieces Showcase Strip */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 pb-3 border-b border-white/10">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
              Featured custom pieces
            </h2>
            <p className="text-xs text-[#9AA3B2] mt-0.5">
              Ready to deploy right away in Custom Mode, or forge unlimited new pieces with AI.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenForge}
            className="text-xs font-medium text-[#D4A04B] hover:text-[#E5B869] cursor-pointer whitespace-nowrap shrink-0"
          >
            Forge custom piece →
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {customPieces.slice(0, 3).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                onSelectMode('custom');
                window.scrollTo({ top: 380, behavior: 'smooth' });
              }}
              className="text-left bg-[#1B212A] border border-white/10 hover:border-[#D4A04B]/60 rounded-lg p-4 flex items-start gap-4 transition-colors cursor-pointer"
            >
              <CustomPieceAvatar def={p} color="w" sizeClass="w-16 h-16 shrink-0" />
              <div className="min-w-0 space-y-1">
                <h3 className="font-semibold text-base text-[#ECEAE4] truncate">{p.name}</h3>
                <p className="text-xs text-[#D4A04B] tabular-nums">
                  {p.abilities.length} abilities · Value {p.materialValue}
                </p>
                <p className="text-xs text-[#9AA3B2] line-clamp-2 leading-relaxed">{p.summary}</p>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
