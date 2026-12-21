import { useState } from 'react';
import { Check, Loader2, LogIn, LogOut, RefreshCw, Trophy, UserCheck } from 'lucide-react';
import type { User } from 'firebase/auth';
import { CHESS_MODES } from '../shared/types';
import type { MatchHistoryRecord, UserProfile } from '../lib/cloudStore';

interface AccountViewProps {
  authReady: boolean;
  user: User | null;
  profile: UserProfile | null;
  customPieceCount: number;
  savedPositionCount: number;
  matches: MatchHistoryRecord[];
  leaderboard: UserProfile[];
  isLoadingData: boolean;
  authError: string | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onUpdateDisplayName: (nextName: string) => Promise<void>;
  onRefreshLeaderboard: () => Promise<void>;
  onOpenForge: () => void;
}

function formatDateShort(ms: number): string {
  try {
    return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

export function AccountView({
  authReady,
  user,
  profile,
  customPieceCount,
  savedPositionCount,
  matches,
  leaderboard,
  isLoadingData,
  authError,
  onSignIn,
  onSignOut,
  onUpdateDisplayName,
  onRefreshLeaderboard,
  onOpenForge,
}: AccountViewProps) {
  const [nameDraft, setNameDraft] = useState(profile?.displayName ?? '');
  const [editingName, setEditingName] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    try {
      await onSignIn();
    } finally {
      setSigningIn(false);
    }
  };

  const handleSaveName = async () => {
    const clean = nameDraft.trim();
    if (!clean) return;
    setSavingName(true);
    try {
      await onUpdateDisplayName(clean);
      setEditingName(false);
      setSavedFlag(true);
      window.setTimeout(() => setSavedFlag(false), 1800);
    } finally {
      setSavingName(false);
    }
  };

  const winRate =
    profile && profile.gamesPlayed > 0
      ? Math.round((profile.wins / profile.gamesPlayed) * 100)
      : 0;

  return (
    <div className="max-w-[1200px] mx-auto px-6 py-10 space-y-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-white/10">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-medium text-[#D4A04B]">Player Account & Ratings</p>
          <h1 className="font-display text-3xl md:text-4xl font-semibold tracking-tight text-[#ECEAE4]">
            Save your pieces and climb the Elo ladder
          </h1>
          <p className="text-sm text-[#9AA3B2]">
            Sign in with Google to sync your custom AI pieces and FEN positions across sessions, track Standard and Custom Elo, and appear on the leaderboard.
          </p>
        </div>
        {user && (
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="px-4 py-2 text-xs font-medium text-[#ECEAE4] bg-[#1E2530] hover:bg-[#2A3342] border border-white/10 rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        )}
      </div>

      {authError && (
        <div className="p-3.5 rounded-md bg-red-500/12 border border-red-500/35 text-xs text-red-200">
          {authError}
        </div>
      )}

      {!authReady ? (
        <div className="py-16 flex items-center justify-center gap-2 text-sm text-[#9AA3B2]">
          <Loader2 className="w-4 h-4 animate-spin text-[#D4A04B]" />
          Checking account status…
        </div>
      ) : !user || !profile ? (
        <div className="max-w-xl bg-[#1B212A] border border-white/10 rounded-lg p-8 space-y-6">
          <div className="space-y-2">
            <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
              Sign in with Google
            </h2>
            <p className="text-sm text-[#9AA3B2] leading-relaxed">
              Your existing local custom pieces and saved FEN positions in this browser will be automatically synced to your account the moment you sign in.
            </p>
          </div>
          <ul className="space-y-2 text-xs text-[#CFD5DF]">
            <li>· Starting Elo rating of 1200 for Standard variants and Custom Mode</li>
            <li>· Automatic cloud backup for every AI-forged piece and saved position</li>
            <li>· Live match history with Elo gains and losses after Stockfish or online games</li>
          </ul>
          <button
            type="button"
            disabled={signingIn}
            onClick={() => void handleGoogleSignIn()}
            className="px-5 py-3 rounded-md bg-[#D4A04B] hover:bg-[#E0AF5D] disabled:opacity-60 text-[#13171D] text-sm font-semibold flex items-center gap-2 cursor-pointer transition-colors"
          >
            {signingIn ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <LogIn className="w-4 h-4" />
            )}
            Continue with Google
          </button>
        </div>
      ) : (
        <div className="space-y-10">
          {/* Profile Summary + Rating Strip */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-5 bg-[#1B212A] border border-white/10 rounded-lg p-6 flex flex-col justify-between gap-6">
              <div className="flex items-start gap-4">
                {profile.photoURL ? (
                  <img
                    src={profile.photoURL}
                    alt={profile.displayName}
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-full object-cover border border-white/15 shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-full bg-[#D4A04B]/20 border border-[#D4A04B]/40 flex items-center justify-center text-xl font-display font-semibold text-[#D4A04B] shrink-0">
                    {profile.displayName.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-1.5">
                  {editingName ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleSaveName();
                        }}
                        maxLength={40}
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-sm bg-[#13171D] border border-[#D4A04B]/60 rounded text-[#ECEAE4] outline-none"
                      />
                      <button
                        type="button"
                        disabled={savingName}
                        onClick={() => void handleSaveName()}
                        className="px-3 py-1.5 rounded bg-[#D4A04B] text-[#13171D] text-xs font-semibold cursor-pointer"
                      >
                        {savingName ? 'Saving…' : 'Save'}
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <h2 className="font-display text-2xl font-semibold text-[#ECEAE4] truncate">
                        {profile.displayName}
                      </h2>
                      <button
                        type="button"
                        onClick={() => {
                          setNameDraft(profile.displayName);
                          setEditingName(true);
                        }}
                        className="text-xs text-[#9AA3B2] hover:text-[#D4A04B] cursor-pointer shrink-0"
                      >
                        Edit
                      </button>
                      {savedFlag && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                    </div>
                  )}
                  <p className="text-xs text-[#9AA3B2] flex items-center gap-1.5">
                    <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                    Cloud sync active · {user.email}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 pt-4 border-t border-white/10 text-xs">
                <div>
                  <span className="text-[#9AA3B2] block">Saved custom pieces</span>
                  <span className="text-lg font-semibold text-[#ECEAE4] tabular-nums">
                    {customPieceCount}
                  </span>
                </div>
                <div>
                  <span className="text-[#9AA3B2] block">Saved FEN positions</span>
                  <span className="text-lg font-semibold text-[#ECEAE4] tabular-nums">
                    {savedPositionCount}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenForge}
                className="w-full py-2 rounded-md bg-[#252E3B] hover:bg-[#313D4E] text-xs font-medium text-[#ECEAE4] cursor-pointer"
              >
                Open Piece Forge
              </button>
            </div>

            <div className="lg:col-span-7 bg-[#1B212A] border border-white/10 rounded-lg p-6 grid grid-cols-2 sm:grid-cols-4 gap-6 items-center">
              <div className="space-y-1">
                <p className="text-xs text-[#9AA3B2]">Overall Elo</p>
                <p className="font-display text-4xl font-semibold text-[#D4A04B] tabular-nums">
                  {profile.elo}
                </p>
                <p className="text-[11px] text-[#6E7887] tabular-nums">
                  {profile.gamesPlayed} games played
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-[#9AA3B2]">Classic Elo</p>
                <p className="font-mono text-2xl font-semibold text-[#ECEAE4] tabular-nums">
                  {profile.eloStandard}
                </p>
                <p className="text-[11px] text-[#6E7887]">Standard & variants</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-[#9AA3B2]">Custom Elo</p>
                <p className="font-mono text-2xl font-semibold text-[#ECEAE4] tabular-nums">
                  {profile.eloCustom}
                </p>
                <p className="text-[11px] text-[#6E7887]">AI Custom Mode</p>
              </div>
              <div className="space-y-1">
                <p className="text-xs text-[#9AA3B2]">Record</p>
                <p className="font-mono text-lg font-semibold text-[#ECEAE4] tabular-nums">
                  {profile.wins}W · {profile.losses}L · {profile.draws}D
                </p>
                <p className="text-[11px] text-[#6E7887] tabular-nums">{winRate}% win rate</p>
              </div>
            </div>
          </div>

          {/* Match History & Leaderboard Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Match History */}
            <section className="lg:col-span-7 space-y-3">
              <div className="flex items-center justify-between pb-2.5 border-b border-white/10">
                <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
                  Recent matches
                </h2>
                {isLoadingData && (
                  <Loader2 className="w-4 h-4 animate-spin text-[#9AA3B2]" />
                )}
              </div>

              {matches.length === 0 ? (
                <div className="bg-[#1B212A] border border-white/10 rounded-lg p-8 text-center text-xs text-[#9AA3B2]">
                  Complete a match against Stockfish or an online opponent to record Elo changes here.
                </div>
              ) : (
                <div className="divide-y divide-white/8 bg-[#1B212A] border border-white/10 rounded-lg overflow-hidden">
                  {matches.map((m) => {
                    const modeLabel = CHESS_MODES.find((cm) => cm.id === m.mode)?.name ?? m.mode;
                    const deltaColor =
                      m.eloDelta > 0
                        ? 'text-emerald-400'
                        : m.eloDelta < 0
                        ? 'text-red-400'
                        : 'text-[#9AA3B2]';
                    const resultLabel =
                      m.result === 'win' ? 'Win' : m.result === 'loss' ? 'Loss' : 'Draw';
                    return (
                      <div
                        key={m.id}
                        className="px-4 py-3 flex items-center justify-between gap-4 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-[#ECEAE4] font-semibold truncate">
                            vs {m.opponentName}{' '}
                            <span className="font-normal text-[#9AA3B2]">· {modeLabel}</span>
                          </p>
                          <p className="text-[11px] text-[#6E7887] tabular-nums">
                            {resultLabel} · {m.plies} plies · {formatDateShort(m.createdAt)}
                            {m.endReason ? ` · ${m.endReason}` : ''}
                          </p>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <p className={`text-sm font-semibold ${deltaColor}`}>
                            {m.eloDelta > 0 ? `+${m.eloDelta}` : m.eloDelta}
                          </p>
                          <p className="text-[11px] text-[#9AA3B2]">
                            {m.eloBefore} → {m.eloAfter}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Leaderboard */}
            <section className="lg:col-span-5 space-y-3">
              <div className="flex items-center justify-between pb-2.5 border-b border-white/10">
                <h2 className="font-display text-2xl font-semibold text-[#ECEAE4] flex items-center gap-2">
                  <Trophy className="w-5 h-5 text-[#D4A04B]" />
                  Leaderboard
                </h2>
                <button
                  type="button"
                  onClick={() => void onRefreshLeaderboard()}
                  className="text-xs text-[#9AA3B2] hover:text-[#ECEAE4] flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  Refresh
                </button>
              </div>

              <div className="divide-y divide-white/8 bg-[#1B212A] border border-white/10 rounded-lg overflow-hidden">
                {leaderboard.length === 0 ? (
                  <p className="p-6 text-center text-xs text-[#9AA3B2]">
                    No ranked players yet.
                  </p>
                ) : (
                  leaderboard.map((row, idx) => {
                    const isMe = row.uid === profile.uid;
                    return (
                      <div
                        key={row.uid}
                        className={`px-4 py-2.5 flex items-center justify-between gap-3 text-xs ${
                          isMe ? 'bg-[#D4A04B]/10' : ''
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="font-mono text-[#9AA3B2] w-5 text-right tabular-nums shrink-0">
                            {idx + 1}.
                          </span>
                          <span
                            className={`truncate font-medium ${
                              isMe ? 'text-[#D4A04B]' : 'text-[#ECEAE4]'
                            }`}
                          >
                            {row.displayName}
                            {isMe ? ' (You)' : ''}
                          </span>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <span className="text-sm font-semibold text-[#ECEAE4]">{row.elo}</span>
                          <span className="text-[11px] text-[#6E7887] ml-2">
                            {row.wins}W/{row.losses}L
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
