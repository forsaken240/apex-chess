import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Eye,
  Heart,
  ImagePlus,
  Loader2,
  LogIn,
  Palette,
  RefreshCw,
  Search,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  BoardTheme,
  CustomBoardThemeDef,
  CustomPieceDef,
  CustomPieceSetDef,
  CustomPieceSetImages,
  PieceColor,
  PieceImageSlot,
  PieceSetStyle,
  StandardPieceType,
  WorkshopPieceItem,
  WorkshopPieceSetItem,
} from '../shared/types';
import { parseFirestoreErrorMessage } from '../lib/firebase';
import { IMAGE_FILE_ACCEPT, isLikelyImageFile } from '../lib/imageUpload';
import {
  deleteWorkshopPiece,
  deleteWorkshopPieceSet,
  incrementWorkshopPieceStat,
  incrementWorkshopSetStat,
  listWorkshopPieces,
  listWorkshopPieceSets,
  publishWorkshopPiece,
  publishWorkshopPieceSet,
  resizePieceSetImage,
} from '../lib/workshopStore';
import { useBoardThemePalette } from './ChessBoard';
import { CustomPieceAvatar, PIECE_SETS, StandardPieceSvg } from './ChessPieces';
import { WorkshopBoardThemes } from './WorkshopBoardThemes';
import { useI18n } from '../lib/i18n';

interface WorkshopViewProps {
  user: User | null;
  playerName: string;
  customPieces: CustomPieceDef[];
  customPieceSets: CustomPieceSetDef[];
  customBoardThemes: CustomBoardThemeDef[];
  boardTheme: BoardTheme | string;
  activePieceSet: PieceSetStyle | string;
  initialSharePiece?: CustomPieceDef | null;
  onClearInitialSharePiece?: () => void;
  onSaveCustomPieceSet: (setDef: CustomPieceSetDef, equip?: boolean) => void;
  onDeleteCustomPieceSet: (setId: string) => void;
  onEquipPieceSet: (setId: string) => void;
  onSaveCustomBoardTheme: (themeDef: CustomBoardThemeDef, equip?: boolean) => void;
  onDeleteCustomBoardTheme: (themeId: string) => void;
  onEquipBoardTheme: (themeId: string) => void;
  onInstallWorkshopPiece: (piece: CustomPieceDef) => void;
  onOpenAccount: () => void;
  onError: (msg: string) => void;
}

type WorkshopTab = 'pieces' | 'sets' | 'themes' | 'studio';
type SortMode = 'newest' | 'downloads' | 'likes';

const PIECE_TYPES: Array<{ type: StandardPieceType; label: string }> = [
  { type: 'k', label: 'King' },
  { type: 'q', label: 'Queen' },
  { type: 'r', label: 'Rook' },
  { type: 'b', label: 'Bishop' },
  { type: 'n', label: 'Knight' },
  { type: 'p', label: 'Pawn' },
];

const LIKED_PIECES_KEY = 'apex_chess_liked_wp_v1';
const LIKED_SETS_KEY = 'apex_chess_liked_ws_v1';

function loadLikedIds(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function saveLikedIds(key: string, set: Set<string>): void {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(set).slice(-200)));
  } catch {
    // ignore
  }
}

function estimateImagesKb(images: CustomPieceSetImages): number {
  return Math.round((JSON.stringify(images).length / 1024) * 10) / 10;
}

export function WorkshopView({
  user,
  playerName,
  customPieces,
  customPieceSets,
  customBoardThemes,
  boardTheme,
  activePieceSet,
  initialSharePiece,
  onClearInitialSharePiece,
  onSaveCustomPieceSet,
  onDeleteCustomPieceSet,
  onEquipPieceSet,
  onSaveCustomBoardTheme,
  onDeleteCustomBoardTheme,
  onEquipBoardTheme,
  onInstallWorkshopPiece,
  onOpenAccount,
  onError,
}: WorkshopViewProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<WorkshopTab>('pieces');
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Community feeds
  const [workshopPieces, setWorkshopPieces] = useState<WorkshopPieceItem[]>([]);
  const [workshopSets, setWorkshopSets] = useState<WorkshopPieceSetItem[]>([]);
  const [loadingPieces, setLoadingPieces] = useState(false);
  const [loadingSets, setLoadingSets] = useState(false);
  const [likedPieces, setLikedPieces] = useState<Set<string>>(() => loadLikedIds(LIKED_PIECES_KEY));
  const [likedSets, setLikedSets] = useState<Set<string>>(() => loadLikedIds(LIKED_SETS_KEY));

  // Modals
  const [previewPieceItem, setPreviewPieceItem] = useState<WorkshopPieceItem | null>(null);
  const [sharePieceModalOpen, setSharePieceModalOpen] = useState(false);
  const [shareSetModalOpen, setShareSetModalOpen] = useState(false);
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Piece Set Studio draft
  const [editingSetId, setEditingSetId] = useState<string | null>(null);
  const [setName, setSetName] = useState('');
  const [setDescription, setSetDescription] = useState('');
  const [fallbackStyle, setFallbackStyle] = useState<PieceSetStyle>('classic');
  const [autoMirrorColors, setAutoMirrorColors] = useState(true);
  const [setImages, setSetImages] = useState<CustomPieceSetImages>({});
  const [uploadingSlot, setUploadingSlot] = useState<PieceImageSlot | null>(null);
  const slotInputRefs = useRef<Partial<Record<PieceImageSlot, HTMLInputElement | null>>>({});

  const flashStatus = useCallback((msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => {
      setStatusMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const refreshWorkshopPieces = useCallback(async () => {
    if (!user) return;
    setLoadingPieces(true);
    try {
      const list = await listWorkshopPieces();
      setWorkshopPieces(list);
    } catch (err) {
      onError(parseFirestoreErrorMessage(err));
    } finally {
      setLoadingPieces(false);
    }
  }, [user, onError]);

  const refreshWorkshopSets = useCallback(async () => {
    if (!user) return;
    setLoadingSets(true);
    try {
      const list = await listWorkshopPieceSets();
      setWorkshopSets(list);
    } catch (err) {
      onError(parseFirestoreErrorMessage(err));
    } finally {
      setLoadingSets(false);
    }
  }, [user, onError]);

  useEffect(() => {
    if (!user) {
      setWorkshopPieces([]);
      setWorkshopSets([]);
      return;
    }
    void refreshWorkshopPieces();
    void refreshWorkshopSets();
  }, [user, refreshWorkshopPieces, refreshWorkshopSets]);

  // If navigated from Piece Forge's "Share" button, open share dialog right away
  useEffect(() => {
    if (initialSharePiece) {
      setTab('pieces');
      setSharePieceModalOpen(true);
    }
  }, [initialSharePiece]);

  const filteredPieces = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? workshopPieces.filter(
          (item) =>
            item.piece.name.toLowerCase().includes(q) ||
            item.piece.summary.toLowerCase().includes(q) ||
            item.authorName.toLowerCase().includes(q),
        )
      : [...workshopPieces];
    if (sortMode === 'downloads') list.sort((a, b) => b.downloads - a.downloads);
    else if (sortMode === 'likes') list.sort((a, b) => b.likes - a.likes);
    else list.sort((a, b) => b.createdAt - a.createdAt);
    return list;
  }, [workshopPieces, search, sortMode]);

  const filteredSets = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? workshopSets.filter(
          (item) =>
            item.pieceSet.name.toLowerCase().includes(q) ||
            item.pieceSet.description.toLowerCase().includes(q) ||
            item.authorName.toLowerCase().includes(q),
        )
      : [...workshopSets];
    if (sortMode === 'downloads') list.sort((a, b) => b.downloads - a.downloads);
    else if (sortMode === 'likes') list.sort((a, b) => b.likes - a.likes);
    else list.sort((a, b) => b.createdAt - a.createdAt);
    return list;
  }, [workshopSets, search, sortMode]);

  const activeBoard = useBoardThemePalette(boardTheme);

  const draftSet: CustomPieceSetDef = useMemo(
    () => ({
      id: editingSetId ?? 'draft-preview',
      name: setName.trim() || 'Untitled Set',
      description: setDescription.trim(),
      images: setImages,
      fallbackStyle,
      autoMirrorColors,
      authorName: playerName || 'Player',
      authorId: user?.uid,
      createdAt: Date.now(),
      isCustomSet: true,
    }),
    [editingSetId, setName, setDescription, setImages, fallbackStyle, autoMirrorColors, playerName, user?.uid],
  );

  const filledSlotCount = Object.keys(setImages).length;
  const setSizeKb = estimateImagesKb(setImages);

  const resetStudioDraft = () => {
    setEditingSetId(null);
    setSetName('');
    setSetDescription('');
    setFallbackStyle('classic');
    setAutoMirrorColors(true);
    setSetImages({});
  };

  const loadSetIntoStudio = (s: CustomPieceSetDef) => {
    setEditingSetId(s.id);
    setSetName(s.name);
    setSetDescription(s.description || '');
    setFallbackStyle(s.fallbackStyle);
    setAutoMirrorColors(Boolean(s.autoMirrorColors));
    setSetImages({ ...s.images });
    setTab('studio');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleUploadSlot = async (slot: PieceImageSlot, file: File | undefined) => {
    if (!file) return;
    if (!isLikelyImageFile(file)) {
      onError('Please pick a PNG, JPG, WebP, HEIC, or GIF image.');
      return;
    }
    setUploadingSlot(slot);
    try {
      const dataUrl = await resizePieceSetImage(file);
      setSetImages((prev) => ({ ...prev, [slot]: dataUrl }));
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not process image. Try a JPG or PNG photo.');
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleClearSlot = (slot: PieceImageSlot) => {
    setSetImages((prev) => {
      const next = { ...prev };
      delete next[slot];
      return next;
    });
  };

  const buildSavableSet = (): CustomPieceSetDef | null => {
    const cleanName = setName.trim();
    if (!cleanName) {
      onError('Give your piece set a name first.');
      return null;
    }
    if (filledSlotCount === 0) {
      onError('Upload at least one piece image before saving.');
      return null;
    }
    if (JSON.stringify(setImages).length > 720000) {
      onError('Piece set exceeds the 720 KB cloud limit. Remove or swap a few large images.');
      return null;
    }
    return {
      id: editingSetId ?? `set-${Date.now().toString(36)}`,
      name: cleanName.slice(0, 50),
      description: setDescription.trim().slice(0, 300),
      images: { ...setImages },
      fallbackStyle,
      autoMirrorColors,
      authorName: playerName || 'Player',
      authorId: user?.uid,
      createdAt: Date.now(),
      isCustomSet: true,
    };
  };

  const handleSaveSet = (equip: boolean) => {
    const saved = buildSavableSet();
    if (!saved) return;
    onSaveCustomPieceSet(saved, equip);
    setEditingSetId(saved.id);
    flashStatus(
      equip
        ? `Saved and equipped "${saved.name}".`
        : `Saved "${saved.name}" to your piece sets.`,
    );
  };

  const handlePublishPiece = async (piece: CustomPieceDef) => {
    if (!user) {
      onError('Sign in with Google under Account to publish to the Workshop.');
      onOpenAccount();
      return;
    }
    setPublishingId(piece.id);
    try {
      const published = await publishWorkshopPiece({
        uid: user.uid,
        authorName: playerName || user.displayName || 'Player',
        piece,
      });
      setWorkshopPieces((prev) => [published, ...prev.filter((x) => x.id !== published.id)]);
      setSharePieceModalOpen(false);
      onClearInitialSharePiece?.();
      flashStatus(`Shared "${piece.name}" to the Workshop!`);
    } catch (err) {
      onError(parseFirestoreErrorMessage(err));
    } finally {
      setPublishingId(null);
    }
  };

  const handlePublishPieceSet = async (setDef: CustomPieceSetDef) => {
    if (!user) {
      onError('Sign in with Google under Account to publish piece sets.');
      onOpenAccount();
      return;
    }
    setPublishingId(setDef.id);
    try {
      const published = await publishWorkshopPieceSet({
        uid: user.uid,
        authorName: playerName || user.displayName || 'Player',
        pieceSet: setDef,
      });
      setWorkshopSets((prev) => [published, ...prev.filter((x) => x.id !== published.id)]);
      setShareSetModalOpen(false);
      flashStatus(`Shared piece set "${setDef.name}" to the Workshop!`);
    } catch (err) {
      onError(parseFirestoreErrorMessage(err));
    } finally {
      setPublishingId(null);
    }
  };

  const handleLikePiece = (item: WorkshopPieceItem) => {
    if (!user || likedPieces.has(item.id)) return;
    const nextLiked = new Set(likedPieces);
    nextLiked.add(item.id);
    setLikedPieces(nextLiked);
    saveLikedIds(LIKED_PIECES_KEY, nextLiked);
    setWorkshopPieces((prev) =>
      prev.map((x) => (x.id === item.id ? { ...x, likes: x.likes + 1 } : x)),
    );
    void incrementWorkshopPieceStat(item.id, 'likes');
  };

  const handleInstallPiece = (item: WorkshopPieceItem) => {
    onInstallWorkshopPiece({
      ...item.piece,
      id: `ws-${item.id}`,
      isStarter: undefined,
      createdAt: Date.now(),
    });
    setWorkshopPieces((prev) =>
      prev.map((x) => (x.id === item.id ? { ...x, downloads: x.downloads + 1 } : x)),
    );
    void incrementWorkshopPieceStat(item.id, 'downloads');
    flashStatus(`Added "${item.piece.name}" to your Piece Forge library.`);
  };

  const handleRemoveWorkshopPiece = async (item: WorkshopPieceItem) => {
    setDeletingId(item.id);
    try {
      await deleteWorkshopPiece(item.id);
      setWorkshopPieces((prev) => prev.filter((x) => x.id !== item.id));
      if (previewPieceItem?.id === item.id) setPreviewPieceItem(null);
      flashStatus(`Removed "${item.piece.name}" from the Workshop.`);
    } catch (err) {
      onError(parseFirestoreErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

  const handleLikeSet = (item: WorkshopPieceSetItem) => {
    if (!user || likedSets.has(item.id)) return;
    const nextLiked = new Set(likedSets);
    nextLiked.add(item.id);
    setLikedSets(nextLiked);
    saveLikedIds(LIKED_SETS_KEY, nextLiked);
    setWorkshopSets((prev) =>
      prev.map((x) => (x.id === item.id ? { ...x, likes: x.likes + 1 } : x)),
    );
    void incrementWorkshopSetStat(item.id, 'likes');
  };

  const handleInstallSet = (item: WorkshopPieceSetItem) => {
    onSaveCustomPieceSet({ ...item.pieceSet, id: item.id, createdAt: Date.now() }, true);
    setWorkshopSets((prev) =>
      prev.map((x) => (x.id === item.id ? { ...x, downloads: x.downloads + 1 } : x)),
    );
    void incrementWorkshopSetStat(item.id, 'downloads');
    flashStatus(`Installed and equipped "${item.pieceSet.name}"!`);
  };

  const handleRemoveWorkshopSet = async (item: WorkshopPieceSetItem) => {
    setDeletingId(item.id);
    try {
      await deleteWorkshopPieceSet(item.id);
      setWorkshopSets((prev) => prev.filter((x) => x.id !== item.id));
      flashStatus(`Removed "${item.pieceSet.name}" from the Workshop.`);
    } catch (err) {
      onError(parseFirestoreErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

  const userLibraryPieces = useMemo(() => {
    const customFirst = [...customPieces].sort((a, b) => Number(Boolean(a.isStarter)) - Number(Boolean(b.isStarter)));
    return customFirst;
  }, [customPieces]);

  return (
    <div className="max-w-[1260px] mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6 sm:space-y-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-white/10">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-medium text-[#D4A04B]">{t('workshop.eyebrow')}</p>
          <h1 className="font-display text-2xl sm:text-3xl md:text-4xl font-semibold tracking-tight text-[#ECEAE4]">
            {t('workshop.title')}
          </h1>
          <p className="text-xs sm:text-sm text-[#9AA3B2]">{t('workshop.subtitle')}</p>
        </div>

        {/* Segmented tabs */}
        <div
          role="tablist"
          aria-label="Workshop sections"
          className="inline-flex items-center p-1 rounded-md bg-[#1B212A] border border-white/10 w-full sm:w-auto overflow-x-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'pieces'}
            onClick={() => setTab('pieces')}
            className={`flex-1 sm:flex-initial px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'pieces' ? 'bg-[#D4A04B] text-[#13171D]' : 'text-[#9AA3B2] hover:text-[#ECEAE4]'
            }`}
          >
            <span className="sm:hidden">{t('workshop.piecesShort')}</span>
            <span className="hidden sm:inline">{t('workshop.pieces')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'sets'}
            onClick={() => setTab('sets')}
            className={`flex-1 sm:flex-initial px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'sets' ? 'bg-[#D4A04B] text-[#13171D]' : 'text-[#9AA3B2] hover:text-[#ECEAE4]'
            }`}
          >
            <span className="sm:hidden">{t('workshop.setsShort')}</span>
            <span className="hidden sm:inline">{t('workshop.sets')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'themes'}
            onClick={() => setTab('themes')}
            className={`flex-1 sm:flex-initial px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'themes' ? 'bg-[#D4A04B] text-[#13171D]' : 'text-[#9AA3B2] hover:text-[#ECEAE4]'
            }`}
          >
            <span className="sm:hidden">{t('workshop.themesShort')}</span>
            <span className="hidden sm:inline">{t('workshop.themes')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'studio'}
            onClick={() => setTab('studio')}
            className={`flex-1 sm:flex-initial px-2.5 sm:px-3.5 py-2 sm:py-1.5 text-xs font-semibold rounded transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'studio' ? 'bg-[#D4A04B] text-[#13171D]' : 'text-[#9AA3B2] hover:text-[#ECEAE4]'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            <span className="sm:hidden">{t('workshop.studioShort')}</span>
            <span className="hidden sm:inline">{t('workshop.studio')}</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="px-4 py-2.5 rounded-md bg-emerald-500/12 border border-emerald-500/35 text-xs text-emerald-200 flex items-center justify-between gap-2">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="text-emerald-200/70 hover:text-emerald-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ---------------- TAB 1 & 2: COMMUNITY BROWSERS ---------------- */}
      {(tab === 'pieces' || tab === 'sets') && (
        <div className="space-y-5">
          {!user ? (
            <div className="max-w-xl bg-[#1B212A] border border-white/10 rounded-lg p-6 sm:p-8 space-y-4">
              <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
                {t('workshop.signInTitle')}
              </h2>
              <p className="text-sm text-[#9AA3B2] leading-relaxed">
                Sign in with Google to explore shared custom pieces and piece sets from other players, like favorites, and publish your own. You can still design and equip custom piece sets locally right now in the Set Studio tab.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={onOpenAccount}
                  className="px-4 py-2.5 rounded-md bg-[#D4A04B] hover:bg-[#E0AF5D] text-[#13171D] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  {t('workshop.goToSignIn')}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('studio')}
                  className="px-4 py-2.5 rounded-md bg-[#252E3B] hover:bg-[#313D4E] text-[#ECEAE4] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Palette className="w-3.5 h-3.5" />
                  {t('workshop.openStudio')}
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Search, Sort & Publish Toolbar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
                <div className="flex flex-col sm:flex-row flex-1 sm:items-center gap-2 min-w-0">
                  <div className="relative flex-1 sm:max-w-md min-w-0">
                    <Search className="w-4 h-4 text-[#6E7887] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder={tab === 'pieces' ? 'Search pieces or creators…' : 'Search piece sets or creators…'}
                      className="w-full pl-9 pr-3 py-2 text-base sm:text-xs bg-[#1B212A] border border-white/10 rounded-md text-[#ECEAE4] placeholder:text-[#6E7887] focus:border-[#D4A04B] outline-none"
                    />
                  </div>
                  <select
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as SortMode)}
                    className="w-full sm:w-auto px-3 py-2 text-base sm:text-xs bg-[#1B212A] border border-white/10 rounded-md text-[#ECEAE4] focus:border-[#D4A04B] outline-none shrink-0"
                  >
                    <option value="newest">{t('workshop.newest')}</option>
                    <option value="downloads">{t('workshop.mostInstalled')}</option>
                    <option value="likes">{t('workshop.mostLiked')}</option>
                  </select>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void (tab === 'pieces' ? refreshWorkshopPieces() : refreshWorkshopSets())}
                    className="min-h-[40px] sm:min-h-0 px-3 py-2 rounded-md bg-[#1B212A] hover:bg-[#252E3B] border border-white/10 text-xs font-medium text-[#ECEAE4] flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${(tab === 'pieces' ? loadingPieces : loadingSets) ? 'animate-spin' : ''}`} />
                    {t('workshop.refresh')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      tab === 'pieces' ? setSharePieceModalOpen(true) : setShareSetModalOpen(true)
                    }
                    className="flex-1 sm:flex-initial min-h-[40px] sm:min-h-0 px-3.5 py-2 rounded-md bg-[#D4A04B] hover:bg-[#E0AF5D] text-[#13171D] text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    {tab === 'pieces' ? 'Share My Piece' : 'Share My Set'}
                  </button>
                </div>
              </div>

              {/* Custom Pieces Grid */}
              {tab === 'pieces' && (
                <>
                  {loadingPieces && workshopPieces.length === 0 ? (
                    <div className="py-16 flex items-center justify-center gap-2 text-sm text-[#9AA3B2]">
                      <Loader2 className="w-4 h-4 animate-spin text-[#D4A04B]" />
                      Loading Workshop pieces…
                    </div>
                  ) : filteredPieces.length === 0 ? (
                    <div className="bg-[#1B212A] border border-white/10 rounded-lg p-10 text-center space-y-3">
                      <p className="text-sm font-medium text-[#ECEAE4]">
                        {search.trim() ? 'No pieces match your search.' : 'Be the first to share a custom piece!'}
                      </p>
                      <p className="text-xs text-[#9AA3B2]">
                        Pick any piece from your Piece Forge library and publish it for everyone to try.
                      </p>
                      <button
                        type="button"
                        onClick={() => setSharePieceModalOpen(true)}
                        className="px-4 py-2 rounded-md bg-[#D4A04B] text-[#13171D] text-xs font-semibold cursor-pointer"
                      >
                        Share a Piece
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {filteredPieces.map((item) => {
                        const isMine = item.authorId === user.uid;
                        const liked = likedPieces.has(item.id);
                        const installed = customPieces.some((p) => p.id === `ws-${item.id}`);
                        return (
                          <article
                            key={item.id}
                            className="bg-[#1B212A] border border-white/10 rounded-lg p-4 flex flex-col justify-between gap-4 hover:border-white/25 transition-colors"
                          >
                            <div className="space-y-3">
                              <div className="flex items-start gap-3.5">
                                <CustomPieceAvatar def={item.piece} color="w" sizeClass="w-14 h-14 shrink-0" />
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <h3 className="font-semibold text-base text-[#ECEAE4] truncate">
                                    {item.piece.name}
                                  </h3>
                                  <p className="text-xs text-[#9AA3B2] truncate">
                                    by {item.authorName}
                                    {isMine ? ' (You)' : ''}
                                  </p>
                                  <p className="text-[11px] font-mono text-[#6E7887] tabular-nums">
                                    {item.piece.abilities.length} abilities · Value {item.piece.materialValue}
                                  </p>
                                </div>
                              </div>
                              <p className="text-xs text-[#CFD5DF]/85 line-clamp-2 leading-relaxed">
                                {item.piece.summary || 'Custom AI-forged chess piece.'}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 gap-y-2.5 pt-3 border-t border-white/8 text-xs">
                              <div className="flex items-center gap-3 tabular-nums text-[#9AA3B2]">
                                <button
                                  type="button"
                                  onClick={() => handleLikePiece(item)}
                                  className={`flex items-center gap-1 min-h-[32px] cursor-pointer transition-colors ${
                                    liked ? 'text-rose-400' : 'hover:text-rose-300'
                                  }`}
                                  title="Like piece"
                                >
                                  <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-current' : ''}`} />
                                  {item.likes}
                                </button>
                                <span className="flex items-center gap-1">
                                  <Download className="w-3.5 h-3.5" />
                                  {item.downloads}
                                </span>
                              </div>

                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setPreviewPieceItem(item)}
                                  className="min-h-[36px] sm:min-h-0 px-3 sm:px-2.5 py-1.5 rounded bg-[#252E3B] hover:bg-[#313D4E] text-[#ECEAE4] flex items-center gap-1 cursor-pointer"
                                >
                                  <Eye className="w-3 h-3" />
                                  Inspect
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleInstallPiece(item)}
                                  className={`min-h-[36px] sm:min-h-0 px-3 sm:px-2.5 py-1.5 rounded font-semibold flex items-center gap-1 cursor-pointer ${
                                    installed
                                      ? 'bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                                      : 'bg-[#D4A04B] hover:bg-[#E0AF5D] text-[#13171D]'
                                  }`}
                                >
                                  {installed ? <Check className="w-3 h-3" /> : <Download className="w-3 h-3" />}
                                  {installed ? 'Saved' : 'Add'}
                                </button>
                                {isMine && (
                                  <button
                                    type="button"
                                    disabled={deletingId === item.id}
                                    onClick={() => void handleRemoveWorkshopPiece(item)}
                                    className="min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 text-[#6E7887] hover:text-red-400 cursor-pointer"
                                    title="Unpublish from Workshop"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {/* Community Piece Sets Grid */}
              {tab === 'sets' && (
                <>
                  {loadingSets && workshopSets.length === 0 ? (
                    <div className="py-16 flex items-center justify-center gap-2 text-sm text-[#9AA3B2]">
                      <Loader2 className="w-4 h-4 animate-spin text-[#D4A04B]" />
                      Loading Workshop piece sets…
                    </div>
                  ) : filteredSets.length === 0 ? (
                    <div className="bg-[#1B212A] border border-white/10 rounded-lg p-10 text-center space-y-3">
                      <p className="text-sm font-medium text-[#ECEAE4]">
                        {search.trim() ? 'No piece sets match your search.' : 'No shared piece sets yet.'}
                      </p>
                      <p className="text-xs text-[#9AA3B2]">
                        Upload your own chess piece models in the Set Studio and publish them here.
                      </p>
                      <button
                        type="button"
                        onClick={() => setTab('studio')}
                        className="px-4 py-2 rounded-md bg-[#D4A04B] text-[#13171D] text-xs font-semibold cursor-pointer"
                      >
                        Create a Piece Set
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {filteredSets.map((item) => {
                        const isMine = item.authorId === user.uid;
                        const liked = likedSets.has(item.id);
                        const isEquipped = activePieceSet === `custom:${item.id}`;
                        return (
                          <article
                            key={item.id}
                            className="bg-[#1B212A] border border-white/10 rounded-lg p-4 flex flex-col justify-between gap-4 hover:border-white/25 transition-colors"
                          >
                            <div className="space-y-3">
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <h3 className="font-semibold text-base text-[#ECEAE4] truncate">
                                    {item.pieceSet.name}
                                  </h3>
                                  <p className="text-xs text-[#9AA3B2] truncate">
                                    by {item.authorName}
                                    {isMine ? ' (You)' : ''}
                                  </p>
                                </div>
                                <span className="text-[11px] font-mono text-[#6E7887] shrink-0 tabular-nums">
                                  {Object.keys(item.pieceSet.images).length}/12 custom
                                </span>
                              </div>

                              {item.pieceSet.description && (
                                <p className="text-xs text-[#CFD5DF]/85 line-clamp-2">
                                  {item.pieceSet.description}
                                </p>
                              )}

                              {/* Dual White + Black 6-piece live preview strip */}
                              <div className="rounded-md overflow-hidden border border-black/35">
                                {(['w', 'b'] as PieceColor[]).map((color, rowIdx) => (
                                  <div key={color} className="grid grid-cols-6">
                                    {PIECE_TYPES.map((pt, colIdx) => (
                                      <div
                                        key={`${item.id}-${color}${pt.type}`}
                                        className="aspect-square flex items-center justify-center p-1"
                                        style={{
                                          backgroundColor:
                                            (rowIdx + colIdx) % 2 === 0
                                              ? activeBoard.light
                                              : activeBoard.dark,
                                        }}
                                      >
                                        <StandardPieceSvg
                                          type={pt.type}
                                          color={color}
                                          className="w-[90%] h-[90%]"
                                          customSetOverride={item.pieceSet}
                                        />
                                      </div>
                                    ))}
                                  </div>
                                ))}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 gap-y-2.5 pt-3 border-t border-white/8 text-xs">
                              <div className="flex items-center gap-3 tabular-nums text-[#9AA3B2]">
                                <button
                                  type="button"
                                  onClick={() => handleLikeSet(item)}
                                  className={`flex items-center gap-1 min-h-[32px] cursor-pointer transition-colors ${
                                    liked ? 'text-rose-400' : 'hover:text-rose-300'
                                  }`}
                                >
                                  <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-current' : ''}`} />
                                  {item.likes}
                                </button>
                                <span className="flex items-center gap-1">
                                  <Download className="w-3.5 h-3.5" />
                                  {item.downloads}
                                </span>
                              </div>

                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleInstallSet(item)}
                                  className={`min-h-[36px] sm:min-h-0 px-3 py-1.5 rounded font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                                    isEquipped
                                      ? 'bg-emerald-500/20 text-emerald-200'
                                      : 'bg-[#D4A04B] hover:bg-[#E0AF5D] text-[#13171D]'
                                  }`}
                                >
                                  {isEquipped ? <Check className="w-3 h-3" /> : <Download className="w-3 h-3" />}
                                  {isEquipped ? 'Equipped' : 'Install & Equip'}
                                </button>
                                {isMine && (
                                  <button
                                    type="button"
                                    disabled={deletingId === item.id}
                                    onClick={() => void handleRemoveWorkshopSet(item)}
                                    className="min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 text-[#6E7887] hover:text-red-400 cursor-pointer"
                                    title="Unpublish piece set"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* ---------------- TAB 3: BOARD THEMES & STUDIO ---------------- */}
      {tab === 'themes' && (
        <WorkshopBoardThemes
          user={user}
          playerName={playerName}
          customBoardThemes={customBoardThemes}
          activeBoardTheme={boardTheme}
          onSaveCustomBoardTheme={onSaveCustomBoardTheme}
          onDeleteCustomBoardTheme={onDeleteCustomBoardTheme}
          onEquipBoardTheme={onEquipBoardTheme}
          onOpenAccount={onOpenAccount}
          onError={onError}
          onFlashStatus={flashStatus}
        />
      )}

      {/* ---------------- TAB 4: PIECE SET STUDIO ---------------- */}
      {tab === 'studio' && (
        <div className="space-y-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Builder Controls */}
            <div className="lg:col-span-8 bg-[#1B212A] border border-white/10 rounded-lg p-4 sm:p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-white/10">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
                    {editingSetId ? 'Edit custom piece set' : 'Create a custom piece set'}
                  </h2>
                  <p className="text-xs text-[#9AA3B2] mt-0.5 tabular-nums">
                    {filledSlotCount}/12 slots uploaded · {setSizeKb} KB / 720 KB cloud limit
                  </p>
                </div>
                <button
                  type="button"
                  onClick={resetStudioDraft}
                  className="px-3 py-1.5 text-xs font-medium text-[#ECEAE4] bg-[#252E3B] hover:bg-[#313D4E] rounded-md cursor-pointer"
                >
                  New Set
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="set-name" className="block text-xs font-semibold text-[#ECEAE4]">
                    Set name
                  </label>
                  <input
                    id="set-name"
                    type="text"
                    value={setName}
                    onChange={(e) => setSetName(e.target.value)}
                    placeholder="e.g. Retro Pixel, Glass Royale, Anime Knights"
                    maxLength={50}
                    className="w-full px-3 py-2 text-base sm:text-sm bg-[#13171D] border border-white/12 rounded-md text-[#ECEAE4] placeholder:text-[#667085] focus:border-[#D4A04B] outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="set-fallback" className="block text-xs font-semibold text-[#ECEAE4]">
                    Fallback style for blank slots
                  </label>
                  <select
                    id="set-fallback"
                    value={fallbackStyle}
                    onChange={(e) => setFallbackStyle(e.target.value as PieceSetStyle)}
                    className="w-full px-3 py-2 text-base sm:text-sm bg-[#13171D] border border-white/12 rounded-md text-[#ECEAE4] focus:border-[#D4A04B] outline-none"
                  >
                    {PIECE_SETS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="set-desc" className="block text-xs font-semibold text-[#ECEAE4]">
                  Description (optional)
                </label>
                <input
                  id="set-desc"
                  type="text"
                  value={setDescription}
                  onChange={(e) => setSetDescription(e.target.value)}
                  placeholder="Short note shown on the Workshop card"
                  maxLength={300}
                  className="w-full px-3 py-2 text-base sm:text-sm bg-[#13171D] border border-white/12 rounded-md text-[#ECEAE4] placeholder:text-[#667085] focus:border-[#D4A04B] outline-none"
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs text-[#CFD5DF] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoMirrorColors}
                  onChange={(e) => setAutoMirrorColors(e.target.checked)}
                  className="accent-[#D4A04B] w-4 h-4 rounded"
                />
                <span>
                  Auto-mirror White images for empty Black slots (adds dark tint & gold rim automatically)
                </span>
              </label>

              {/* 12 Upload Slots */}
              {(['w', 'b'] as PieceColor[]).map((color) => (
                <div key={color} className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-[#ECEAE4] flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                    <span>{color === 'w' ? 'White pieces' : 'Black pieces'}</span>
                    <span className="font-normal text-[#9AA3B2]">
                      {color === 'b' && autoMirrorColors
                        ? 'Optional if White slots are uploaded'
                        : 'PNG, JPG, WebP · transparent cutouts look best'}
                    </span>
                  </h3>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                    {PIECE_TYPES.map((pt) => {
                      const slot = `${color}${pt.type}` as PieceImageSlot;
                      const hasDirect = Boolean(setImages[slot]);
                      const busy = uploadingSlot === slot;
                      const inputId = `piece-slot-upload-${slot}`;
                      return (
                        <div
                          key={slot}
                          className="relative bg-[#13171D] border border-white/10 rounded-md p-2 flex flex-col items-center gap-1.5"
                        >
                          <label
                            htmlFor={inputId}
                            className="w-full aspect-square rounded overflow-hidden flex items-center justify-center p-1 cursor-pointer hover:ring-1 hover:ring-[#D4A04B] transition-all"
                            style={{
                              backgroundColor: color === 'w' ? activeBoard.dark : activeBoard.light,
                            }}
                            title={`Upload ${color === 'w' ? 'White' : 'Black'} ${pt.label}`}
                          >
                            {busy ? (
                              <Loader2 className="w-5 h-5 animate-spin text-[#D4A04B]" />
                            ) : (
                              <StandardPieceSvg
                                type={pt.type}
                                color={color}
                                className="w-full h-full"
                                customSetOverride={draftSet}
                              />
                            )}
                          </label>

                          <div className="w-full flex items-center justify-between gap-1">
                            <span className="text-[11px] font-medium text-[#CFD5DF] truncate">
                              {pt.label}
                            </span>
                            <label
                              htmlFor={inputId}
                              className="text-[#D4A04B] hover:text-[#E5B869] cursor-pointer shrink-0 p-0.5"
                              title={hasDirect ? 'Replace image' : 'Upload image'}
                            >
                              <ImagePlus className="w-3.5 h-3.5" />
                            </label>
                          </div>

                          {hasDirect && (
                            <button
                              type="button"
                              onClick={() => handleClearSlot(slot)}
                              className="absolute -top-2 -right-2 sm:-top-1.5 sm:-right-1.5 w-6 h-6 sm:w-5 sm:h-5 rounded-full bg-[#2A1919] border border-red-400/60 text-red-200 flex items-center justify-center cursor-pointer"
                              title="Clear uploaded image"
                            >
                              <X className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                            </button>
                          )}

                          <input
                            id={inputId}
                            ref={(el) => {
                              slotInputRefs.current[slot] = el;
                            }}
                            type="file"
                            accept={IMAGE_FILE_ACCEPT}
                            className="sr-only"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              void handleUploadSlot(slot, file);
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}

              {/* Action buttons */}
              <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => handleSaveSet(true)}
                  className="flex-1 sm:flex-initial justify-center min-h-[40px] px-4 py-2.5 rounded-md bg-[#D4A04B] hover:bg-[#E0AF5D] text-[#13171D] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  Save & Equip
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveSet(false)}
                  className="flex-1 sm:flex-initial justify-center min-h-[40px] px-4 py-2.5 rounded-md bg-[#252E3B] hover:bg-[#313D4E] text-[#ECEAE4] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Save Only
                </button>
                <button
                  type="button"
                  disabled={Boolean(publishingId)}
                  onClick={() => {
                    const ready = buildSavableSet();
                    if (!ready) return;
                    onSaveCustomPieceSet(ready, false);
                    setEditingSetId(ready.id);
                    void handlePublishPieceSet(ready);
                  }}
                  className="w-full sm:w-auto justify-center min-h-[40px] px-4 py-2.5 rounded-md bg-[#13171D] hover:bg-[#252E3B] border border-[#D4A04B]/45 text-[#D4A04B] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {publishingId ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Share2 className="w-3.5 h-3.5" />}
                  Share to Workshop
                </button>
              </div>
            </div>

            {/* Live 4x4 Preview */}
            <aside className="lg:col-span-4 lg:sticky lg:top-24 space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <h3 className="font-display text-xl font-semibold text-[#ECEAE4]">Live preview</h3>
                <span className="text-xs text-[#9AA3B2] truncate max-w-[140px]">{draftSet.name}</span>
              </div>
              <div className="bg-[#1B212A] border border-white/10 rounded-lg p-3.5 space-y-3 max-w-[300px] mx-auto lg:max-w-none">
                <div className="grid grid-cols-4 aspect-square rounded-md overflow-hidden border border-black/40">
                  {[
                    { type: 'r' as const, color: 'b' as const },
                    { type: 'n' as const, color: 'b' as const },
                    { type: 'b' as const, color: 'b' as const },
                    { type: 'k' as const, color: 'b' as const },
                    { type: 'p' as const, color: 'b' as const },
                    null,
                    { type: 'q' as const, color: 'b' as const },
                    null,
                    null,
                    { type: 'p' as const, color: 'w' as const },
                    null,
                    { type: 'p' as const, color: 'w' as const },
                    { type: 'r' as const, color: 'w' as const },
                    { type: 'n' as const, color: 'w' as const },
                    { type: 'q' as const, color: 'w' as const },
                    { type: 'k' as const, color: 'w' as const },
                  ].map((cell, idx) => {
                    const row = Math.floor(idx / 4);
                    const col = idx % 4;
                    const isLight = (row + col) % 2 === 0;
                    return (
                      <div
                        key={idx}
                        className="flex items-center justify-center p-1.5"
                        style={{ backgroundColor: isLight ? activeBoard.light : activeBoard.dark }}
                      >
                        {cell && (
                          <StandardPieceSvg
                            type={cell.type}
                            color={cell.color}
                            className="w-[90%] h-[90%]"
                            customSetOverride={draftSet}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[#9AA3B2]">
                  Tap any piece slot on the left to upload your own artwork. Blank slots automatically use the fallback style.
                </p>
              </div>
            </aside>
          </div>

          {/* Saved Custom Piece Sets */}
          <section className="space-y-4">
            <div className="pb-2.5 border-b border-white/10">
              <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
                Your custom piece sets ({customPieceSets.length})
              </h2>
              <p className="text-xs text-[#9AA3B2] mt-0.5">
                {user
                  ? 'Synced to your Google account and selectable inside Account → Settings.'
                  : 'Saved locally in this browser. Sign in to sync across devices and publish to Workshop.'}
              </p>
            </div>

            {customPieceSets.length === 0 ? (
              <div className="bg-[#1B212A] border border-white/10 rounded-lg p-8 text-center text-xs text-[#9AA3B2]">
                You have not created or installed any custom piece sets yet. Upload images above to make your first set!
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {customPieceSets.map((s) => {
                  const isEquipped = activePieceSet === `custom:${s.id}`;
                  return (
                    <div
                      key={s.id}
                      className={`bg-[#1B212A] border rounded-lg p-4 space-y-3 ${
                        isEquipped ? 'border-[#D4A04B]' : 'border-white/10'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-semibold text-sm text-[#ECEAE4] truncate">{s.name}</h3>
                          <p className="text-[11px] text-[#9AA3B2] tabular-nums">
                            {Object.keys(s.images).length}/12 custom · fallback {s.fallbackStyle}
                          </p>
                        </div>
                        {isEquipped && <Check className="w-4 h-4 text-[#D4A04B] shrink-0" />}
                      </div>

                      <div className="grid grid-cols-6 rounded overflow-hidden border border-black/30">
                        {PIECE_TYPES.map((pt, idx) => (
                          <div
                            key={`${s.id}-${pt.type}`}
                            className="aspect-square flex items-center justify-center p-0.5"
                            style={{
                              backgroundColor: idx % 2 === 0 ? activeBoard.light : activeBoard.dark,
                            }}
                          >
                            <StandardPieceSvg
                              type={pt.type}
                              color={idx < 3 ? 'w' : 'b'}
                              className="w-full h-full"
                              customSetOverride={s}
                            />
                          </div>
                        ))}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/8 text-xs">
                        <button
                          type="button"
                          onClick={() => onEquipPieceSet(s.id)}
                          className={`font-semibold cursor-pointer ${
                            isEquipped ? 'text-emerald-300' : 'text-[#D4A04B] hover:text-[#E5B869]'
                          }`}
                        >
                          {isEquipped ? 'Equipped' : 'Equip'}
                        </button>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => loadSetIntoStudio(s)}
                            className="text-[#ECEAE4] hover:text-[#D4A04B] cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={publishingId === s.id}
                            onClick={() => void handlePublishPieceSet(s)}
                            className="text-[#9AA3B2] hover:text-[#ECEAE4] cursor-pointer"
                          >
                            Share
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteCustomPieceSet(s.id)}
                            className="text-[#6E7887] hover:text-red-400 cursor-pointer"
                            title="Delete piece set"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ---------------- MODAL: INSPECT WORKSHOP PIECE ---------------- */}
      {previewPieceItem && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          onClick={() => setPreviewPieceItem(null)}
        >
          <div
            className="w-full max-w-lg max-h-[88dvh] overflow-y-auto bg-[#1B212A] border border-white/15 rounded-xl p-4 sm:p-6 space-y-4 sm:space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/10">
              <div className="flex items-center gap-3.5 min-w-0">
                <CustomPieceAvatar def={previewPieceItem.piece} color="w" sizeClass="w-16 h-16 shrink-0" />
                <div className="min-w-0">
                  <h2 className="font-display text-2xl font-semibold text-[#ECEAE4] truncate">
                    {previewPieceItem.piece.name}
                  </h2>
                  <p className="text-xs text-[#9AA3B2]">
                    by {previewPieceItem.authorName} · Value {previewPieceItem.piece.materialValue} · Symbol {previewPieceItem.piece.symbol}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewPieceItem(null)}
                className="p-1.5 text-[#9AA3B2] hover:text-[#ECEAE4] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#CFD5DF] leading-relaxed">
              {previewPieceItem.piece.summary}
            </p>

            <div className="p-3 rounded-md bg-[#13171D] border border-white/8 text-xs text-[#9AA3B2] space-y-1">
              <div>
                <span className="text-[#ECEAE4] font-medium">Movement:</span>{' '}
                {previewPieceItem.piece.movement.archetypes.join(' + ')} (range {previewPieceItem.piece.movement.maxRange})
              </div>
              <div className="flex flex-wrap gap-x-2">
                {previewPieceItem.piece.movement.canJump && <span>Can jump blockers</span>}
                {previewPieceItem.piece.movement.canTeleportEmpty && <span>· Teleport empty</span>}
                {previewPieceItem.piece.movement.canTeleportCapture && <span>· Teleport capture</span>}
                {previewPieceItem.piece.movement.ignoreCheck && <span>· Ignores pins</span>}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#ECEAE4]">
                Abilities ({previewPieceItem.piece.abilities.length})
              </p>
              {previewPieceItem.piece.abilities.map((ab) => (
                <div
                  key={ab.id}
                  className="p-3 rounded-md bg-[#13171D] border border-white/8 space-y-1"
                >
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#ECEAE4]">
                    <span
                      className="inline-block w-2 h-2 rounded-sm shrink-0"
                      style={{ backgroundColor: ab.vfxColor || '#D4A04B' }}
                    />
                    <span>{ab.name}</span>
                  </div>
                  <p className="text-[11px] text-[#9AA3B2] leading-snug">{ab.description}</p>
                  <p className="text-[10px] font-mono text-[#6E7887] tabular-nums">
                    {ab.trigger.replace('_', ' ')} · {ab.type.replace(/_/g, ' ')}
                    {ab.size ? ` · ${ab.size}x${ab.size}` : ''}
                    {ab.cooldown ? ` · ${ab.cooldown}t CD` : ''}
                    {ab.maxUses ? ` · ${ab.maxUses} use(s)` : ' · unlimited uses'}
                    {ab.canKillKing ? ' · kills king' : ''}
                  </p>
                  {ab.tileColor && (
                    <p className="text-[10px] text-[#CFD5DF] flex items-center gap-1.5 pt-0.5">
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-[2px] border border-white/25 shrink-0"
                        style={{ backgroundColor: ab.tileColor }}
                      />
                      <span>
                        Colors board {ab.tileLabel ? `“${ab.tileLabel}” ` : ''}
                        ({ab.tileDuration === 0 ? 'permanent' : `${ab.tileDuration ?? 3}t`})
                        {ab.damageEnemiesOnTile ? ' · hazard KO' : ''}
                      </span>
                    </p>
                  )}
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => setPreviewPieceItem(null)}
                className="px-4 py-2 rounded-md bg-[#252E3B] text-xs font-medium text-[#ECEAE4] cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  handleInstallPiece(previewPieceItem);
                  setPreviewPieceItem(null);
                }}
                className="px-4 py-2 rounded-md bg-[#D4A04B] hover:bg-[#E0AF5D] text-xs font-semibold text-[#13171D] flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Add to My Library
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- MODAL: SHARE MY PIECE ---------------- */}
      {sharePieceModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          onClick={() => {
            setSharePieceModalOpen(false);
            onClearInitialSharePiece?.();
          }}
        >
          <div
            className="w-full max-w-lg max-h-[85dvh] overflow-y-auto bg-[#1B212A] border border-white/15 rounded-xl p-4 sm:p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
                Publish a custom piece
              </h2>
              <button
                type="button"
                onClick={() => {
                  setSharePieceModalOpen(false);
                  onClearInitialSharePiece?.();
                }}
                className="p-1.5 text-[#9AA3B2] hover:text-[#ECEAE4] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {initialSharePiece && (
              <div className="p-3 rounded-lg bg-[#D4A04B]/10 border border-[#D4A04B]/40 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <CustomPieceAvatar def={initialSharePiece} color="w" sizeClass="w-11 h-11 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#ECEAE4] truncate">
                      {initialSharePiece.name}
                    </p>
                    <p className="text-[11px] text-[#D4A04B]">Ready to publish from Piece Forge</p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={publishingId === initialSharePiece.id}
                  onClick={() => void handlePublishPiece(initialSharePiece)}
                  className="px-3 py-1.5 rounded-md bg-[#D4A04B] text-[#13171D] text-xs font-semibold shrink-0 cursor-pointer"
                >
                  {publishingId === initialSharePiece.id ? 'Publishing…' : 'Publish'}
                </button>
              </div>
            )}

            <div className="space-y-2">
              {userLibraryPieces.map((p) => (
                <div
                  key={p.id}
                  className="p-3 rounded-md bg-[#13171D] border border-white/8 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <CustomPieceAvatar def={p} color="w" sizeClass="w-10 h-10 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#ECEAE4] truncate">{p.name}</p>
                      <p className="text-[11px] text-[#9AA3B2] tabular-nums">
                        {p.abilities.length} abilities · Value {p.materialValue}
                        {p.isStarter ? ' · Starter' : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={publishingId === p.id}
                    onClick={() => void handlePublishPiece(p)}
                    className="px-3 py-1.5 rounded bg-[#252E3B] hover:bg-[#D4A04B] hover:text-[#13171D] text-[#ECEAE4] text-xs font-semibold transition-colors shrink-0 cursor-pointer"
                  >
                    {publishingId === p.id ? '…' : 'Share'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ---------------- MODAL: SHARE MY PIECE SET ---------------- */}
      {shareSetModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          onClick={() => setShareSetModalOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[85dvh] overflow-y-auto bg-[#1B212A] border border-white/15 rounded-xl p-4 sm:p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
                Publish a piece set
              </h2>
              <button
                type="button"
                onClick={() => setShareSetModalOpen(false)}
                className="p-1.5 text-[#9AA3B2] hover:text-[#ECEAE4] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {customPieceSets.length === 0 ? (
              <div className="py-6 text-center space-y-3">
                <p className="text-xs text-[#9AA3B2]">
                  Create a custom piece set first in the Set Studio tab.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setShareSetModalOpen(false);
                    setTab('studio');
                  }}
                  className="px-4 py-2 rounded-md bg-[#D4A04B] text-[#13171D] text-xs font-semibold cursor-pointer"
                >
                  Open Set Studio
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {customPieceSets.map((s) => (
                  <div
                    key={s.id}
                    className="p-3 rounded-md bg-[#13171D] border border-white/8 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#ECEAE4] truncate">{s.name}</p>
                      <p className="text-[11px] text-[#9AA3B2] tabular-nums">
                        {Object.keys(s.images).length}/12 custom images
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={publishingId === s.id}
                      onClick={() => void handlePublishPieceSet(s)}
                      className="px-3 py-1.5 rounded bg-[#D4A04B] hover:bg-[#E0AF5D] text-[#13171D] text-xs font-semibold shrink-0 cursor-pointer"
                    >
                      {publishingId === s.id ? '…' : 'Publish'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
