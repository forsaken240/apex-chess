import { useState } from 'react';
import {
  Check,
  Globe,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  SlidersHorizontal,
  Trophy,
  UserCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  CHESS_MODES,
  type BoardTheme,
  type ChessMode,
  type CustomBoardThemeDef,
  type CustomPieceDef,
  type CustomPieceSetDef,
  type StandardPieceType,
  type UserPreferences,
} from '../shared/types';
import { getModeElo } from '../lib/elo';
import { APP_LANGUAGES, useI18n } from '../lib/i18n';
import type { MatchHistoryRecord, UserProfile } from '../lib/cloudStore';
import {
  BOARD_THEMES,
  getBoardImageLayerStyle,
  getBoardTextureStyle,
  hexWithAlpha,
  resolveBoardPalette,
  useCustomBoardThemes,
} from './ChessBoard';
import {
  CUSTOM_FRAME_OPTIONS,
  CustomPieceAvatar,
  PIECE_SETS,
  StandardPieceSvg,
} from './ChessPieces';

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
  authSuggestRedirect?: boolean;
  preferences: UserPreferences;
  sampleCustomPiece?: CustomPieceDef;
  customPieceSets?: CustomPieceSetDef[];
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onSignIn: () => Promise<void>;
  onSignInWithRedirect?: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onUpdateDisplayName: (nextName: string) => Promise<void>;
  onRefreshLeaderboard: () => Promise<void>;
  onOpenForge: () => void;
}

const PREVIEW_PIECE_ORDER: StandardPieceType[] = ['k', 'q', 'r', 'b', 'n', 'p'];

function ToggleRow({
  label,
  description,
  checked,
  onChange,
  icon,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  icon?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3.5">
      <div className="space-y-0.5 min-w-0">
        <p className="text-sm font-medium text-[#ECEAE4] flex items-center gap-2">
          {icon}
          {label}
        </p>
        <p className="text-xs text-[#9AA3B2]">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer border ${
          checked
            ? 'bg-[#D4A04B] border-[#D4A04B]'
            : 'bg-[#13171D] border-white/20 hover:border-white/35'
        }`}
      >
        <span
          className={`block w-4 h-4 rounded-full shadow transition-transform ${
            checked ? 'translate-x-[22px] bg-[#13171D]' : 'translate-x-0.5 bg-[#ECEAE4]'
          }`}
        />
      </button>
    </div>
  );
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
  authSuggestRedirect = false,
  preferences,
  sampleCustomPiece,
  customPieceSets = [],
  onUpdatePreferences,
  onSignIn,
  onSignInWithRedirect,
  onSignOut,
  onUpdateDisplayName,
  onRefreshLeaderboard,
  onOpenForge,
}: AccountViewProps) {
  const customBoardThemes = useCustomBoardThemes();
  const [activeTab, setActiveTab] = useState<'profile' | 'settings'>('profile');
  const [leaderboardMode, setLeaderboardMode] = useState<'overall' | ChessMode>('overall');
  const [nameDraft, setNameDraft] = useState(profile?.displayName ?? '');
  const { language, t } = useI18n();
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
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6 sm:space-y-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 sm:pb-6 border-b border-white/10">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-medium text-[#D4A04B]">{t('account.eyebrow')}</p>
          <h1 className="font-display text-2xl sm:text-3xl md:text-4xl font-semibold tracking-tight text-[#ECEAE4]">
            {activeTab === 'settings' ? t('account.titleSettings') : t('account.titleProfile')}
          </h1>
          <p className="text-xs sm:text-sm text-[#9AA3B2]">
            {activeTab === 'settings' ? t('account.descSettings') : t('account.descProfile')}
          </p>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0 flex-wrap w-full md:w-auto">
          <div
            role="tablist"
            aria-label="Account sections"
            className="inline-flex flex-1 md:flex-initial items-center p-1 rounded-md bg-[#1B212A] border border-white/10"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'profile'}
              onClick={() => setActiveTab('profile')}
              className={`flex-1 md:flex-initial px-3.5 py-2 sm:py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'profile'
                  ? 'bg-[#D4A04B] text-[#13171D]'
                  : 'text-[#9AA3B2] hover:text-[#ECEAE4]'
              }`}
            >
              {t('account.tabProfile')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'settings'}
              onClick={() => setActiveTab('settings')}
              className={`flex-1 md:flex-initial justify-center px-3.5 py-2 sm:py-1.5 text-xs font-semibold rounded transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'settings'
                  ? 'bg-[#D4A04B] text-[#13171D]'
                  : 'text-[#9AA3B2] hover:text-[#ECEAE4]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {t('account.tabSettings')}
            </button>
          </div>

          {user && (
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="px-4 py-2 text-xs font-medium text-[#ECEAE4] bg-[#1E2530] hover:bg-[#2A3342] border border-white/10 rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              {t('account.signOut')}
            </button>
          )}
        </div>
      </div>

      {activeTab === 'settings' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Left column: Controls (appears below live preview on mobile) */}
          <div className="lg:col-span-8 order-last lg:order-first space-y-8">
            {/* Language Selector */}
            <section className="space-y-3">
              <div className="pb-2 border-b border-white/10 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                <h2 className="font-display text-2xl font-semibold text-[#ECEAE4] flex items-center gap-2">
                  <Globe className="w-5 h-5 text-[#D4A04B]" />
                  {t('settings.language')}
                </h2>
                <span className="text-xs text-[#9AA3B2]">{t('settings.languageDesc')}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
                {APP_LANGUAGES.map((opt) => {
                  const selected = language === opt.code;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onUpdatePreferences({ language: opt.code })}
                      className={`text-left px-3.5 py-2.5 min-h-[48px] rounded-lg border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        selected
                          ? 'bg-[#222934] border-[#D4A04B]'
                          : 'bg-[#1B212A] border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#ECEAE4] truncate">
                          {opt.nativeLabel}
                        </p>
                        <p className="text-[11px] text-[#9AA3B2] truncate">{opt.label}</p>
                      </div>
                      {selected && <Check className="w-4 h-4 text-[#D4A04B] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Piece Set Selector */}
            <section className="space-y-3">
              <div className="pb-2 border-b border-white/10 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
                  {t('settings.pieceSet')}
                </h2>
                <span className="text-xs text-[#9AA3B2]">{t('settings.pieceSetDesc')}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {PIECE_SETS.map((set) => {
                  const selected = preferences.pieceSet === set.id;
                  const activeBoard = resolveBoardPalette(preferences.boardTheme, customBoardThemes);
                  return (
                    <button
                      key={set.id}
                      type="button"
                      onClick={() => onUpdatePreferences({ pieceSet: set.id })}
                      className={`text-left p-4 rounded-lg border transition-colors cursor-pointer space-y-3 ${
                        selected
                          ? 'bg-[#222934] border-[#D4A04B]'
                          : 'bg-[#1B212A] border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-[#ECEAE4]">{set.label}</p>
                          <p className="text-xs text-[#9AA3B2] mt-0.5">{set.description}</p>
                        </div>
                        {selected && <Check className="w-4 h-4 text-[#D4A04B] shrink-0 mt-0.5" />}
                      </div>

                      {/* Live miniature K-P swatch strip in both colors */}
                      <div className="grid grid-cols-6 rounded overflow-hidden border border-black/30">
                        {PREVIEW_PIECE_ORDER.map((pt, idx) => (
                          <div
                            key={`${set.id}-${pt}`}
                            className="aspect-square flex items-center justify-center p-0.5"
                            style={{
                              backgroundColor: idx % 2 === 0 ? activeBoard.light : activeBoard.dark,
                            }}
                          >
                            <StandardPieceSvg
                              type={pt}
                              color={idx < 3 ? 'w' : 'b'}
                              className="w-full h-full"
                              styleOverride={set.id}
                            />
                          </div>
                        ))}
                      </div>
                    </button>
                  );
                })}

                {customPieceSets.map((set) => {
                  const prefKey = `custom:${set.id}`;
                  const selected = preferences.pieceSet === prefKey;
                  const activeBoard = resolveBoardPalette(preferences.boardTheme, customBoardThemes);
                  return (
                    <button
                      key={set.id}
                      type="button"
                      onClick={() => onUpdatePreferences({ pieceSet: prefKey })}
                      className={`text-left p-4 rounded-lg border transition-colors cursor-pointer space-y-3 ${
                        selected
                          ? 'bg-[#222934] border-[#D4A04B]'
                          : 'bg-[#1B212A] border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#ECEAE4] truncate">{set.name}</p>
                          <p className="text-xs text-[#9AA3B2] mt-0.5 truncate">
                            {set.description || `${Object.keys(set.images).length}/12 custom models`}
                          </p>
                        </div>
                        {selected && <Check className="w-4 h-4 text-[#D4A04B] shrink-0 mt-0.5" />}
                      </div>

                      <div className="grid grid-cols-6 rounded overflow-hidden border border-black/30">
                        {PREVIEW_PIECE_ORDER.map((pt, idx) => (
                          <div
                            key={`${set.id}-${pt}`}
                            className="aspect-square flex items-center justify-center p-0.5"
                            style={{
                              backgroundColor: idx % 2 === 0 ? activeBoard.light : activeBoard.dark,
                            }}
                          >
                            <StandardPieceSvg
                              type={pt}
                              color={idx < 3 ? 'w' : 'b'}
                              className="w-full h-full"
                              customSetOverride={set}
                            />
                          </div>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Board Theme Selector */}
            <section className="space-y-3">
              <div className="pb-2 border-b border-white/10">
                <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
                  {t('settings.boardTheme')}
                </h2>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {(Object.keys(BOARD_THEMES) as BoardTheme[]).map((themeKey) => {
                  const t = BOARD_THEMES[themeKey];
                  const selected = preferences.boardTheme === themeKey;
                  return (
                    <button
                      key={themeKey}
                      type="button"
                      onClick={() => onUpdatePreferences({ boardTheme: themeKey })}
                      className={`p-3 rounded-lg border text-left transition-colors cursor-pointer space-y-2.5 ${
                        selected
                          ? 'bg-[#222934] border-[#D4A04B]'
                          : 'bg-[#1B212A] border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div className="grid grid-cols-2 h-10 rounded overflow-hidden border border-black/30">
                        <span style={{ backgroundColor: t.light }} />
                        <span style={{ backgroundColor: t.dark }} />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#ECEAE4]">{t.label}</span>
                        {selected && <Check className="w-3.5 h-3.5 text-[#D4A04B] shrink-0" />}
                      </div>
                    </button>
                  );
                })}
                {customBoardThemes.map((ct: CustomBoardThemeDef) => {
                  const themeKey = `custom:${ct.id}`;
                  const selected = preferences.boardTheme === themeKey;
                  const texStyle = getBoardTextureStyle(ct.texture);
                  return (
                    <button
                      key={ct.id}
                      type="button"
                      onClick={() => onUpdatePreferences({ boardTheme: themeKey })}
                      className={`p-3 rounded-lg border text-left transition-colors cursor-pointer space-y-2.5 ${
                        selected
                          ? 'bg-[#222934] border-[#D4A04B]'
                          : 'bg-[#1B212A] border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div
                        className="relative grid grid-cols-2 h-10 rounded overflow-hidden border"
                        style={{ borderColor: ct.borderColor || 'rgba(0,0,0,0.3)' }}
                      >
                        {ct.boardImageUrl && (
                          <span
                            className="absolute inset-0 pointer-events-none"
                            style={{
                              ...getBoardImageLayerStyle(ct.boardImageUrl, ct.imageFit, 'board'),
                              opacity: ct.imageOpacity ?? 0.85,
                            }}
                          />
                        )}
                        <span
                          className="relative"
                          style={{
                            backgroundColor:
                              ct.boardImageUrl && !ct.lightImageUrl
                                ? hexWithAlpha(ct.light, Math.max(0.22, 1 - (ct.imageOpacity ?? 0.85) * 0.72))
                                : ct.light,
                            ...(ct.lightImageUrl
                              ? getBoardImageLayerStyle(ct.lightImageUrl, ct.imageFit, 'square')
                              : texStyle),
                          }}
                        />
                        <span
                          className="relative"
                          style={{
                            backgroundColor:
                              ct.boardImageUrl && !ct.darkImageUrl
                                ? hexWithAlpha(ct.dark, Math.max(0.22, 1 - (ct.imageOpacity ?? 0.85) * 0.72))
                                : ct.dark,
                            ...(ct.darkImageUrl
                              ? getBoardImageLayerStyle(ct.darkImageUrl, ct.imageFit, 'square')
                              : texStyle),
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#ECEAE4] truncate">
                          {ct.name}
                        </span>
                        {selected && <Check className="w-3.5 h-3.5 text-[#D4A04B] shrink-0" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Custom Piece Frame Selector */}
            <section className="space-y-3">
              <div className="pb-2 border-b border-white/10 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
                  {t('settings.customFrame')}
                </h2>
                <span className="text-xs text-[#9AA3B2]">{t('settings.customFrameDesc')}</span>
              </div>
              <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                {CUSTOM_FRAME_OPTIONS.map((opt) => {
                  const selected = preferences.customFrame === opt.id;
                  const activeBoard = resolveBoardPalette(preferences.boardTheme, customBoardThemes);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdatePreferences({ customFrame: opt.id })}
                      className={`p-2.5 sm:p-4 rounded-lg border flex flex-col items-center gap-2 sm:gap-3 transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#222934] border-[#D4A04B]'
                          : 'bg-[#1B212A] border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div
                        className="w-14 h-14 sm:w-16 sm:h-16 rounded-md flex items-center justify-center p-1.5 border border-black/25"
                        style={{ backgroundColor: activeBoard.dark }}
                      >
                        {sampleCustomPiece ? (
                          <CustomPieceAvatar
                            def={sampleCustomPiece}
                            color="w"
                            sizeClass="w-full h-full"
                            frameOverride={opt.id}
                          />
                        ) : (
                          <span
                            className={`w-11 h-11 bg-[#161B22] border-2 border-[#F6F1E5] flex items-center justify-center text-xs font-mono font-bold text-[#ECEAE4] ${
                              opt.id === 'square'
                                ? 'rounded-xl'
                                : opt.id === 'shield'
                                ? 'rounded-t-md rounded-b-[45%]'
                                : 'rounded-full'
                            }`}
                          >
                            AI
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-semibold text-[#ECEAE4] flex items-center gap-1.5">
                        {opt.label}
                        {selected && <Check className="w-3.5 h-3.5 text-[#D4A04B]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Display & Audio Toggles */}
            <section className="space-y-2">
              <div className="pb-2 border-b border-white/10">
                <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
                  {t('settings.displayAudio')}
                </h2>
              </div>
              <div className="bg-[#1B212A] border border-white/10 rounded-lg px-4 sm:px-5 divide-y divide-white/8">
                <ToggleRow
                  label={t('settings.showCoords')}
                  description={t('settings.showCoordsDesc')}
                  checked={preferences.showCoordinates}
                  onChange={(next) => onUpdatePreferences({ showCoordinates: next })}
                />
                <ToggleRow
                  label={t('settings.showTileEffects')}
                  description={t('settings.showTileEffectsDesc')}
                  checked={preferences.showTileEffects}
                  onChange={(next) => onUpdatePreferences({ showTileEffects: next })}
                />
                <ToggleRow
                  label={t('settings.premoves')}
                  description={t('settings.premovesDesc')}
                  checked={preferences.premovesEnabled ?? true}
                  onChange={(next) => onUpdatePreferences({ premovesEnabled: next })}
                />
                <ToggleRow
                  label={t('settings.moveJudgments')}
                  description={t('settings.moveJudgmentsDesc')}
                  checked={preferences.showMoveJudgments ?? true}
                  onChange={(next) => onUpdatePreferences({ showMoveJudgments: next })}
                />
                <ToggleRow
                  label={t('settings.sound')}
                  description={t('settings.soundDesc')}
                  checked={preferences.soundEnabled}
                  onChange={(next) => onUpdatePreferences({ soundEnabled: next })}
                  icon={
                    preferences.soundEnabled ? (
                      <Volume2 className="w-4 h-4 text-[#D4A04B]" />
                    ) : (
                      <VolumeX className="w-4 h-4 text-[#9AA3B2]" />
                    )
                  }
                />
              </div>
              <p className="text-xs text-[#6E7887] pt-1">{t('settings.savedNote')}</p>
            </section>
          </div>

          {/* Right column: Live 4x4 Preview Board (appears at top on mobile for instant visual feedback) */}
          <aside className="lg:col-span-4 order-first lg:order-last lg:sticky lg:top-24 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <h2 className="font-display text-xl font-semibold text-[#ECEAE4]">
                {t('settings.livePreview')}
              </h2>
              <span className="text-xs text-[#9AA3B2] truncate max-w-[160px]">
                {PIECE_SETS.find((p) => p.id === preferences.pieceSet)?.label ??
                  (typeof preferences.pieceSet === 'string' && preferences.pieceSet.startsWith('custom:')
                    ? customPieceSets.find((s) => s.id === preferences.pieceSet.slice(7))?.name ?? 'Custom Set'
                    : 'Custom Set')}
              </span>
            </div>

            {(() => {
              const t = resolveBoardPalette(preferences.boardTheme, customBoardThemes);
              const previewTex = getBoardTextureStyle(t.texture);
              const files = ['c', 'd', 'e', 'f'];
              const ranks = [5, 4, 3, 2];
              const pieceAt = (r: number, f: string): { type: StandardPieceType; color: 'w' | 'b' } | 'custom' | null => {
                if (r === 5 && f === 'd') return { type: 'k', color: 'b' };
                if (r === 5 && f === 'e') return { type: 'n', color: 'b' };
                if (r === 4 && f === 'c') return { type: 'r', color: 'b' };
                if (r === 3 && f === 'e') return 'custom';
                if (r === 2 && f === 'd') return { type: 'q', color: 'w' };
                if (r === 2 && f === 'f') return { type: 'k', color: 'w' };
                if (r === 2 && f === 'c') return { type: 'p', color: 'w' };
                return null;
              };
              const tileAt = (r: number, f: string): { color: string; label: string; hazard?: boolean; turns: string } | null => {
                if (!preferences.showTileEffects) return null;
                if (r === 4 && f === 'd') return { color: '#DC2626', label: 'Fallout', hazard: true, turns: '3' };
                if (r === 4 && f === 'e') return { color: '#DC2626', label: 'Fallout', hazard: true, turns: '3' };
                if (r === 3 && f === 'c') return { color: '#0EA5E9', label: 'Frozen', turns: '2' };
                return null;
              };

              const boardBgStyle = getBoardImageLayerStyle(t.boardImageUrl, t.imageFit, 'board');
              const lightImgStyle = getBoardImageLayerStyle(t.lightImageUrl, t.imageFit, 'square');
              const darkImgStyle = getBoardImageLayerStyle(t.darkImageUrl, t.imageFit, 'square');
              const imgOpacity = t.imageOpacity;

              return (
                <div className="bg-[#1B212A] border border-white/10 rounded-lg p-3.5 sm:p-4 space-y-3 max-w-[280px] mx-auto lg:max-w-none">
                  <div
                    className="relative aspect-square rounded-md overflow-hidden border-2 shadow-lg"
                    style={{ borderColor: t.borderColor }}
                  >
                    {boardBgStyle && (
                      <div
                        className="absolute inset-0 pointer-events-none"
                        style={{ ...boardBgStyle, opacity: imgOpacity }}
                      />
                    )}
                    <div className="relative z-[1] grid grid-cols-4 grid-rows-4 w-full h-full">
                    {ranks.map((rank, rIdx) =>
                      files.map((file, fIdx) => {
                        const isLight = (rIdx + fIdx) % 2 === 0;
                        const item = pieceAt(rank, file);
                        const tile = tileAt(rank, file);
                        const sqImgStyle = isLight ? lightImgStyle : darkImgStyle;
                        const baseHex = isLight ? t.light : t.dark;
                        const sqBg =
                          boardBgStyle && !sqImgStyle
                            ? hexWithAlpha(baseHex, Math.max(0.22, 1 - imgOpacity * 0.72))
                            : baseHex;
                        return (
                          <div
                            key={`${file}${rank}`}
                            className="relative flex items-center justify-center p-1.5"
                            style={{ backgroundColor: sqBg, ...(!sqImgStyle ? previewTex : undefined) }}
                            title={tile ? `${tile.label}${tile.hazard ? ' (Hazard)' : ''} · ${tile.turns}t left` : undefined}
                          >
                            {sqImgStyle && (
                              <div
                                className="absolute inset-0 pointer-events-none"
                                style={{ ...sqImgStyle, opacity: imgOpacity }}
                              />
                            )}
                            {sqImgStyle && previewTex && (
                              <div className="absolute inset-0 pointer-events-none" style={previewTex} />
                            )}
                            {tile && (
                              <div
                                className="absolute inset-0 pointer-events-none"
                                style={{
                                  backgroundColor: `${tile.color}55`,
                                  boxShadow: `inset 0 0 0 2px ${tile.color}CC`,
                                }}
                              >
                                <span
                                  className="absolute top-0.5 right-1 text-[9px] font-mono font-bold text-white leading-none drop-shadow"
                                >
                                  {tile.turns}
                                </span>
                                {tile.hazard && (
                                  <span
                                    className="absolute bottom-0.5 left-1 text-[9px] font-mono font-bold leading-none drop-shadow"
                                    style={{ color: '#FEF08A' }}
                                  >
                                    !
                                  </span>
                                )}
                              </div>
                            )}

                            {preferences.showCoordinates && fIdx === 0 && (
                              <span
                                className="absolute top-0.5 left-1 text-[9px] font-mono font-semibold leading-none select-none"
                                style={{ color: isLight ? t.lightCoord : t.darkCoord }}
                              >
                                {rank}
                              </span>
                            )}
                            {preferences.showCoordinates && rIdx === 3 && (
                              <span
                                className="absolute bottom-0.5 right-1 text-[9px] font-mono font-semibold leading-none select-none"
                                style={{ color: isLight ? t.lightCoord : t.darkCoord }}
                              >
                                {file}
                              </span>
                            )}

                            <div className="relative z-10 w-full h-full flex items-center justify-center">
                              {item === 'custom' && sampleCustomPiece ? (
                                <CustomPieceAvatar
                                  def={sampleCustomPiece}
                                  color="w"
                                  sizeClass="w-full h-full"
                                  frameOverride={preferences.customFrame}
                                />
                              ) : item && item !== 'custom' ? (
                                <StandardPieceSvg
                                  type={item.type}
                                  color={item.color}
                                  className="w-[88%] h-[88%]"
                                  styleOverride={preferences.pieceSet}
                                />
                              ) : null}
                            </div>
                          </div>
                        );
                      }),
                    )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-xs text-[#9AA3B2]">
                    <span>{t.label} board</span>
                    <span>
                      {preferences.showTileEffects ? 'Fallout & Frozen tiles shown' : 'Tile effects hidden'}
                    </span>
                  </div>
                </div>
              );
            })()}
          </aside>
        </div>
      ) : (
        <>
      {authError && (
        <div className="p-3.5 rounded-md bg-red-500/12 border border-red-500/35 text-xs text-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span>{authError}</span>
          {authSuggestRedirect && onSignInWithRedirect && (
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void onSignInWithRedirect()}
              className="px-3.5 py-2 min-h-[36px] rounded-md bg-[#ECEAE4] hover:bg-white text-[#13171D] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              Sign in with Redirect
            </button>
          )}
        </div>
      )}

      {!authReady ? (
        <div className="py-16 flex items-center justify-center gap-2 text-sm text-[#9AA3B2]">
          <Loader2 className="w-4 h-4 animate-spin text-[#D4A04B]" />
          Checking account status…
        </div>
      ) : !user || !profile ? (
        <div className="max-w-xl bg-[#1B212A] border border-white/10 rounded-lg p-5 sm:p-8 space-y-5 sm:space-y-6">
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
            <div className="lg:col-span-5 bg-[#1B212A] border border-white/10 rounded-lg p-4 sm:p-6 flex flex-col justify-between gap-5 sm:gap-6">
              <div className="flex items-start gap-3.5 sm:gap-4 min-w-0">
                {profile.photoURL ? (
                  <img
                    src={profile.photoURL}
                    alt={profile.displayName}
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 sm:w-16 sm:h-16 rounded-full object-cover border border-white/15 shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-[#D4A04B]/20 border border-[#D4A04B]/40 flex items-center justify-center text-xl font-display font-semibold text-[#D4A04B] shrink-0">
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
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-base sm:text-sm bg-[#13171D] border border-[#D4A04B]/60 rounded text-[#ECEAE4] outline-none"
                      />
                      <button
                        type="button"
                        disabled={savingName}
                        onClick={() => void handleSaveName()}
                        className="px-3 py-2 sm:py-1.5 rounded bg-[#D4A04B] text-[#13171D] text-xs font-semibold cursor-pointer shrink-0"
                      >
                        {savingName ? 'Saving…' : 'Save'}
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 min-w-0">
                      <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#ECEAE4] truncate">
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
                  <p className="text-xs text-[#9AA3B2] flex items-center gap-1.5 min-w-0">
                    <UserCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate">Cloud sync active · {user.email}</span>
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

            <div className="lg:col-span-7 bg-[#1B212A] border border-white/10 rounded-lg p-4 sm:p-6 grid grid-cols-2 sm:grid-cols-4 gap-4 sm:gap-6 items-center">
              <div className="space-y-1">
                <p className="text-xs text-[#9AA3B2]">Overall Elo</p>
                <p className="font-display text-3xl sm:text-4xl font-semibold text-[#D4A04B] tabular-nums">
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

          {/* Per-Mode Elo Ratings Grid (all 10 game modes) */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 pb-2.5 border-b border-white/10">
              <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#ECEAE4]">Ratings by game mode</h2>
              <span className="text-xs text-[#9AA3B2]">Each mode tracks its own Elo rating</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5 sm:gap-3">
              {CHESS_MODES.map((m) => {
                const rating = getModeElo(profile, m.id);
                const maxModeElo = Math.max(...CHESS_MODES.map((cm) => getModeElo(profile, cm.id)));
                const isBest = rating === maxModeElo && rating > 1200;
                return (
                  <div
                    key={m.id}
                    className={`rounded-lg border p-3 sm:p-3.5 space-y-1 min-w-0 ${
                      isBest
                        ? 'bg-[#26211A] border-[#D4A04B]/70'
                        : 'bg-[#1B212A] border-white/10'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 min-w-0">
                      <span className="text-[11px] sm:text-xs font-medium text-[#CFD5DF] truncate">{m.name}</span>
                      {isBest && (
                        <span className="text-[10px] font-mono text-[#D4A04B] shrink-0">Peak</span>
                      )}
                    </div>
                    <p
                      className={`font-mono text-lg sm:text-xl font-semibold tabular-nums ${
                        isBest ? 'text-[#D4A04B]' : 'text-[#ECEAE4]'
                      }`}
                    >
                      {rating}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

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
                        className="px-3 sm:px-4 py-3 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-[#ECEAE4] font-semibold truncate">
                            vs {m.opponentName}{' '}
                            <span className="font-normal text-[#9AA3B2]">· {modeLabel}</span>
                          </p>
                          <p className="text-[11px] text-[#6E7887] tabular-nums truncate">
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
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/10">
                <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#ECEAE4] flex items-center gap-2">
                  <Trophy className="w-5 h-5 text-[#D4A04B] shrink-0" />
                  Leaderboard
                </h2>
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Leaderboard mode"
                    value={leaderboardMode}
                    onChange={(e) => setLeaderboardMode(e.target.value as 'overall' | ChessMode)}
                    className="px-2.5 py-1.5 sm:px-2 sm:py-1 text-base sm:text-xs bg-[#1B212A] border border-white/12 rounded text-[#ECEAE4] outline-none focus:border-[#D4A04B]"
                  >
                    <option value="overall">Overall</option>
                    {CHESS_MODES.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.shortName}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void onRefreshLeaderboard()}
                    className="min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 flex items-center justify-center text-xs text-[#9AA3B2] hover:text-[#ECEAE4] cursor-pointer"
                    title="Refresh leaderboard"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="divide-y divide-white/8 bg-[#1B212A] border border-white/10 rounded-lg overflow-hidden">
                {leaderboard.length === 0 ? (
                  <p className="p-6 text-center text-xs text-[#9AA3B2]">
                    No ranked players yet.
                  </p>
                ) : (
                  [...leaderboard]
                    .sort((a, b) =>
                      leaderboardMode === 'overall'
                        ? b.elo - a.elo
                        : getModeElo(b, leaderboardMode) - getModeElo(a, leaderboardMode),
                    )
                    .map((row, idx) => {
                      const isMe = row.uid === profile.uid;
                      const score =
                        leaderboardMode === 'overall' ? row.elo : getModeElo(row, leaderboardMode);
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
                            <span className="text-sm font-semibold text-[#ECEAE4]">{score}</span>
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
        </>
      )}
    </div>
  );
}
