import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Heart,
  ImagePlus,
  Loader2,
  LogIn,
  Palette,
  RefreshCw,
  Search,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  BoardImageFit,
  BoardTheme,
  BoardThemeTexture,
  CustomBoardThemeDef,
  PieceColor,
  StandardPieceType,
  WorkshopBoardThemeItem,
} from '../shared/types';
import { parseFirestoreErrorMessage } from '../lib/firebase';
import { IMAGE_FILE_ACCEPT, isLikelyImageFile } from '../lib/imageUpload';
import {
  BOARD_THEME_PRESETS,
  computeContrastCoordColor,
  deleteWorkshopBoardTheme,
  estimateBoardThemeImagesKb,
  incrementWorkshopBoardThemeStat,
  listWorkshopBoardThemes,
  publishWorkshopBoardTheme,
  resizeBoardThemeImage,
  sanitizeHexColor,
  VALID_BOARD_IMAGE_FITS,
  VALID_BOARD_TEXTURES,
} from '../lib/workshopStore';
import {
  BOARD_IMAGE_FIT_LABELS,
  BOARD_TEXTURE_LABELS,
  getBoardImageLayerStyle,
  getBoardTextureStyle,
  hexWithAlpha,
} from './ChessBoard';
import { StandardPieceSvg } from './ChessPieces';

interface WorkshopBoardThemesProps {
  user: User | null;
  playerName: string;
  customBoardThemes: CustomBoardThemeDef[];
  activeBoardTheme: BoardTheme | string;
  onSaveCustomBoardTheme: (themeDef: CustomBoardThemeDef, equip?: boolean) => void;
  onDeleteCustomBoardTheme: (themeId: string) => void;
  onEquipBoardTheme: (themeId: string) => void;
  onOpenAccount: () => void;
  onError: (msg: string) => void;
  onFlashStatus: (msg: string) => void;
}

type ThemeSubTab = 'community' | 'studio';
type SortMode = 'newest' | 'downloads' | 'likes';

const LIKED_THEMES_KEY = 'apex_chess_liked_wt_v1';

function loadLikedIds(): Set<string> {
  try {
    const raw = localStorage.getItem(LIKED_THEMES_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr)
      ? new Set(arr.filter((x): x is string => typeof x === 'string'))
      : new Set();
  } catch {
    return new Set();
  }
}

function saveLikedIds(set: Set<string>): void {
  try {
    localStorage.setItem(LIKED_THEMES_KEY, JSON.stringify(Array.from(set).slice(-200)));
  } catch {
    // ignore
  }
}

const PREVIEW_8X8_PIECES: Record<string, { type: StandardPieceType; color: PieceColor }> = {
  '7,0': { type: 'r', color: 'b' },
  '7,1': { type: 'n', color: 'b' },
  '7,2': { type: 'b', color: 'b' },
  '7,3': { type: 'q', color: 'b' },
  '7,4': { type: 'k', color: 'b' },
  '7,5': { type: 'b', color: 'b' },
  '7,6': { type: 'n', color: 'b' },
  '7,7': { type: 'r', color: 'b' },
  '6,0': { type: 'p', color: 'b' },
  '6,1': { type: 'p', color: 'b' },
  '6,2': { type: 'p', color: 'b' },
  '6,3': { type: 'p', color: 'b' },
  '4,4': { type: 'p', color: 'b' },
  '6,5': { type: 'p', color: 'b' },
  '6,6': { type: 'p', color: 'b' },
  '6,7': { type: 'p', color: 'b' },
  '3,4': { type: 'p', color: 'w' },
  '2,5': { type: 'n', color: 'w' },
  '1,0': { type: 'p', color: 'w' },
  '1,1': { type: 'p', color: 'w' },
  '1,2': { type: 'p', color: 'w' },
  '1,3': { type: 'p', color: 'w' },
  '1,5': { type: 'p', color: 'w' },
  '1,6': { type: 'p', color: 'w' },
  '1,7': { type: 'p', color: 'w' },
  '0,0': { type: 'r', color: 'w' },
  '0,1': { type: 'n', color: 'w' },
  '0,2': { type: 'b', color: 'w' },
  '0,3': { type: 'q', color: 'w' },
  '0,4': { type: 'k', color: 'w' },
  '0,5': { type: 'b', color: 'w' },
  '0,7': { type: 'r', color: 'w' },
};

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

function ColorField({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
  disabled?: boolean;
}) {
  const [text, setText] = useState(value);
  useEffect(() => {
    setText(value);
  }, [value]);

  const handleText = (raw: string) => {
    const cleaned = raw.startsWith('#') ? raw : `#${raw}`;
    setText(cleaned.slice(0, 7));
    if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) {
      onChange(cleaned.toUpperCase());
    }
  };

  return (
    <div className={`space-y-1.5 ${disabled ? 'opacity-50 pointer-events-none' : ''}`}>
      <label className="block text-xs font-medium text-[#CFD5DF]">{label}</label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={label}
          value={sanitizeHexColor(value, '#D4A04B')}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="w-10 h-10 sm:w-9 sm:h-9 p-0.5 rounded-md bg-[#13171D] border border-white/15 cursor-pointer shrink-0"
        />
        <input
          type="text"
          value={text}
          onChange={(e) => handleText(e.target.value)}
          onBlur={() => setText(sanitizeHexColor(value, '#D4A04B'))}
          maxLength={7}
          spellCheck={false}
          className="w-full min-w-0 px-2.5 py-2 text-base sm:text-xs font-mono uppercase bg-[#13171D] border border-white/12 rounded-md text-[#ECEAE4] focus:border-[#D4A04B] outline-none"
        />
      </div>
    </div>
  );
}

function MiniBoardPreview({
  theme,
  size = 'card',
}: {
  theme: Pick<
    CustomBoardThemeDef,
    | 'light'
    | 'dark'
    | 'lightCoord'
    | 'darkCoord'
    | 'lastMoveColor'
    | 'borderColor'
    | 'texture'
    | 'lightImageUrl'
    | 'darkImageUrl'
    | 'boardImageUrl'
    | 'imageOpacity'
    | 'imageFit'
  >;
  size?: 'card' | 'full';
}) {
  const textureStyle = useMemo(() => getBoardTextureStyle(theme.texture), [theme.texture]);
  const lastMove = theme.lastMoveColor || '#D4A04B';
  const border = theme.borderColor || '#2A303B';
  const imgOpacity = theme.imageOpacity ?? 0.85;
  const boardBgStyle = getBoardImageLayerStyle(theme.boardImageUrl, theme.imageFit, 'board');
  const lightImgStyle = getBoardImageLayerStyle(theme.lightImageUrl, theme.imageFit, 'square');
  const darkImgStyle = getBoardImageLayerStyle(theme.darkImageUrl, theme.imageFit, 'square');

  if (size === 'full') {
    const ranks = [7, 6, 5, 4, 3, 2, 1, 0];
    const files = [0, 1, 2, 3, 4, 5, 6, 7];
    return (
      <div
        className="relative w-full aspect-square rounded-md overflow-hidden border-2 shadow-[0_20px_50px_rgba(0,0,0,0.5)] select-none"
        style={{ borderColor: border }}
      >
        {boardBgStyle && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{ ...boardBgStyle, opacity: imgOpacity }}
          />
        )}
        <div className="relative z-[1] grid grid-cols-8 grid-rows-8 w-full h-full">
          {ranks.map((rank, rIdx) =>
            files.map((file, fIdx) => {
              const isLight = (rank + file) % 2 === 1;
              const isLast = (rank === 1 && file === 4) || (rank === 3 && file === 4);
              const piece = PREVIEW_8X8_PIECES[`${rank},${file}`];
              const sqImgStyle = isLight ? lightImgStyle : darkImgStyle;
              const baseHex = isLight ? theme.light : theme.dark;
              const sqBg =
                boardBgStyle && !sqImgStyle
                  ? hexWithAlpha(baseHex, Math.max(0.22, 1 - imgOpacity * 0.72))
                  : baseHex;
              return (
                <div
                  key={`${rank}-${file}`}
                  className="relative flex items-center justify-center"
                  style={{
                    backgroundColor: sqBg,
                    ...(!sqImgStyle ? textureStyle : undefined),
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
                  {isLast && (
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{ backgroundColor: `${lastMove}59` }}
                    />
                  )}
                  {fIdx === 0 && (
                    <span
                      className="absolute top-0.5 left-0.5 sm:left-1 z-10 text-[8px] sm:text-[9px] font-mono font-semibold leading-none pointer-events-none opacity-85 drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]"
                      style={{ color: isLight ? theme.lightCoord : theme.darkCoord }}
                    >
                      {rank + 1}
                    </span>
                  )}
                  {rIdx === 7 && (
                    <span
                      className="absolute bottom-0.5 right-0.5 sm:right-1 z-10 text-[8px] sm:text-[9px] font-mono font-semibold leading-none pointer-events-none opacity-85 drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]"
                      style={{ color: isLight ? theme.lightCoord : theme.darkCoord }}
                    >
                      {FILES[file]}
                    </span>
                  )}
                  {piece && (
                    <StandardPieceSvg
                      type={piece.type}
                      color={piece.color}
                      className="relative z-10 w-[86%] h-[86%]"
                    />
                  )}
                </div>
              );
            }),
          )}
        </div>
      </div>
    );
  }

  // Compact 4x2 card preview
  const ranks = [3, 2, 1, 0];
  const files = [0, 1, 2, 3];
  const samplePieces: Record<string, { type: StandardPieceType; color: PieceColor }> = {
    '3,0': { type: 'k', color: 'b' },
    '3,3': { type: 'n', color: 'b' },
    '1,1': { type: 'q', color: 'w' },
    '0,3': { type: 'k', color: 'w' },
  };
  return (
    <div
      className="relative w-full aspect-[2/1] rounded-md overflow-hidden border-2 select-none"
      style={{ borderColor: border }}
    >
      {boardBgStyle && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ ...boardBgStyle, opacity: imgOpacity }}
        />
      )}
      <div className="relative z-[1] grid grid-cols-4 grid-rows-2 w-full h-full">
        {ranks.slice(0, 2).map((rank, rIdx) =>
          files.map((file, fIdx) => {
            const isLight = (rIdx + fIdx) % 2 === 0;
            const isLast = (rIdx === 0 && fIdx === 1) || (rIdx === 1 && fIdx === 2);
            const piece =
              rIdx === 0 && fIdx === 0
                ? samplePieces['3,0']
                : rIdx === 0 && fIdx === 3
                ? samplePieces['3,3']
                : rIdx === 1 && fIdx === 1
                ? samplePieces['1,1']
                : rIdx === 1 && fIdx === 3
                ? samplePieces['0,3']
                : undefined;
            const sqImgStyle = isLight ? lightImgStyle : darkImgStyle;
            const baseHex = isLight ? theme.light : theme.dark;
            const sqBg =
              boardBgStyle && !sqImgStyle
                ? hexWithAlpha(baseHex, Math.max(0.22, 1 - imgOpacity * 0.72))
                : baseHex;
            return (
              <div
                key={`${rank}-${file}`}
                className="relative flex items-center justify-center p-1"
                style={{
                  backgroundColor: sqBg,
                  ...(!sqImgStyle ? textureStyle : undefined),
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
                {isLast && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{ backgroundColor: `${lastMove}59` }}
                  />
                )}
                {fIdx === 0 && (
                  <span
                    className="absolute top-0.5 left-1 z-10 text-[8px] font-mono font-semibold leading-none opacity-85"
                    style={{ color: isLight ? theme.lightCoord : theme.darkCoord }}
                  >
                    {rIdx === 0 ? '2' : '1'}
                  </span>
                )}
                {rIdx === 1 && (
                  <span
                    className="absolute bottom-0.5 right-1 z-10 text-[8px] font-mono font-semibold leading-none opacity-85"
                    style={{ color: isLight ? theme.lightCoord : theme.darkCoord }}
                  >
                    {FILES[fIdx]}
                  </span>
                )}
                {piece && (
                  <StandardPieceSvg
                    type={piece.type}
                    color={piece.color}
                    className="relative z-10 w-[82%] h-[82%]"
                  />
                )}
              </div>
            );
          }),
        )}
      </div>
    </div>
  );
}

export function WorkshopBoardThemes({
  user,
  playerName,
  customBoardThemes,
  activeBoardTheme,
  onSaveCustomBoardTheme,
  onDeleteCustomBoardTheme,
  onEquipBoardTheme,
  onOpenAccount,
  onError,
  onFlashStatus,
}: WorkshopBoardThemesProps) {
  const [subTab, setSubTab] = useState<ThemeSubTab>(user ? 'community' : 'studio');
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('newest');
  const [workshopThemes, setWorkshopThemes] = useState<WorkshopBoardThemeItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [likedIds, setLikedIds] = useState<Set<string>>(() => loadLikedIds());
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Studio draft state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [light, setLight] = useState('#C9D6E8');
  const [dark, setDark] = useState('#314A6B');
  const [lastMoveColor, setLastMoveColor] = useState('#5BA4F5');
  const [borderColor, setBorderColor] = useState('#1E2B3D');
  const [texture, setTexture] = useState<BoardThemeTexture>('carbon');
  const [autoContrastCoords, setAutoContrastCoords] = useState(true);
  const [manualLightCoord, setManualLightCoord] = useState('#314A6B');
  const [manualDarkCoord, setManualDarkCoord] = useState('#C9D6E8');
  const [lightImageUrl, setLightImageUrl] = useState<string | undefined>(undefined);
  const [darkImageUrl, setDarkImageUrl] = useState<string | undefined>(undefined);
  const [boardImageUrl, setBoardImageUrl] = useState<string | undefined>(undefined);
  const [imageOpacity, setImageOpacity] = useState<number>(0.85);
  const [imageFit, setImageFit] = useState<BoardImageFit>('contain');
  const [uploadingImageSlot, setUploadingImageSlot] = useState<'light' | 'dark' | 'board' | null>(null);
  const lightImgInputRef = useRef<HTMLInputElement | null>(null);
  const darkImgInputRef = useRef<HTMLInputElement | null>(null);
  const boardImgInputRef = useRef<HTMLInputElement | null>(null);

  const hasAnyImage = Boolean(lightImageUrl || darkImageUrl || boardImageUrl);
  const imagesSizeKb = useMemo(
    () => estimateBoardThemeImagesKb({ lightImageUrl, darkImageUrl, boardImageUrl }),
    [lightImageUrl, darkImageUrl, boardImageUrl],
  );

  const computedLightCoord = useMemo(
    () =>
      autoContrastCoords ? computeContrastCoordColor(light, dark) : manualLightCoord,
    [autoContrastCoords, light, dark, manualLightCoord],
  );
  const computedDarkCoord = useMemo(
    () =>
      autoContrastCoords ? computeContrastCoordColor(dark, light) : manualDarkCoord,
    [autoContrastCoords, dark, light, manualDarkCoord],
  );

  const draftTheme: CustomBoardThemeDef = useMemo(
    () => ({
      id: editingId ?? 'draft-theme',
      name: name.trim() || 'Untitled Theme',
      description: description.trim(),
      light: sanitizeHexColor(light, '#C9D6E8'),
      dark: sanitizeHexColor(dark, '#314A6B'),
      lightCoord: sanitizeHexColor(computedLightCoord, '#314A6B'),
      darkCoord: sanitizeHexColor(computedDarkCoord, '#C9D6E8'),
      lastMoveColor: sanitizeHexColor(lastMoveColor, '#D4A04B'),
      borderColor: sanitizeHexColor(borderColor, '#1E2B3D'),
      texture,
      autoContrastCoords,
      ...(lightImageUrl ? { lightImageUrl } : {}),
      ...(darkImageUrl ? { darkImageUrl } : {}),
      ...(boardImageUrl ? { boardImageUrl } : {}),
      imageOpacity,
      imageFit,
      authorName: playerName || 'Player',
      authorId: user?.uid,
      createdAt: Date.now(),
      isCustomTheme: true,
    }),
    [
      editingId,
      name,
      description,
      light,
      dark,
      computedLightCoord,
      computedDarkCoord,
      lastMoveColor,
      borderColor,
      texture,
      autoContrastCoords,
      lightImageUrl,
      darkImageUrl,
      boardImageUrl,
      imageOpacity,
      imageFit,
      playerName,
      user?.uid,
    ],
  );

  const refreshWorkshopThemes = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const list = await listWorkshopBoardThemes();
      setWorkshopThemes(list);
    } catch (err) {
      onError(parseFirestoreErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [user, onError]);

  useEffect(() => {
    if (!user) {
      setWorkshopThemes([]);
      return;
    }
    void refreshWorkshopThemes();
  }, [user, refreshWorkshopThemes]);

  const filteredThemes = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? workshopThemes.filter(
          (item) =>
            item.boardTheme.name.toLowerCase().includes(q) ||
            item.boardTheme.description.toLowerCase().includes(q) ||
            item.boardTheme.texture.toLowerCase().includes(q) ||
            item.authorName.toLowerCase().includes(q),
        )
      : [...workshopThemes];
    if (sortMode === 'downloads') list.sort((a, b) => b.downloads - a.downloads);
    else if (sortMode === 'likes') list.sort((a, b) => b.likes - a.likes);
    else list.sort((a, b) => b.createdAt - a.createdAt);
    return list;
  }, [workshopThemes, search, sortMode]);

  const resetDraft = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    setLight('#C9D6E8');
    setDark('#314A6B');
    setLastMoveColor('#5BA4F5');
    setBorderColor('#1E2B3D');
    setTexture('carbon');
    setAutoContrastCoords(true);
    setManualLightCoord('#314A6B');
    setManualDarkCoord('#C9D6E8');
    setLightImageUrl(undefined);
    setDarkImageUrl(undefined);
    setBoardImageUrl(undefined);
    setImageOpacity(0.85);
    setImageFit('contain');
  };

  const applyPreset = (preset: (typeof BOARD_THEME_PRESETS)[number]) => {
    setName(preset.name);
    setDescription(preset.description);
    setLight(preset.light);
    setDark(preset.dark);
    setLastMoveColor(preset.lastMoveColor || '#D4A04B');
    setBorderColor(preset.borderColor || '#2A303B');
    setTexture(preset.texture);
    setAutoContrastCoords(preset.autoContrastCoords !== false);
    setManualLightCoord(preset.lightCoord);
    setManualDarkCoord(preset.darkCoord);
  };

  const loadThemeIntoStudio = (t: CustomBoardThemeDef) => {
    setEditingId(t.id);
    setName(t.name);
    setDescription(t.description || '');
    setLight(t.light);
    setDark(t.dark);
    setLastMoveColor(t.lastMoveColor || '#D4A04B');
    setBorderColor(t.borderColor || '#2A303B');
    setTexture(t.texture || 'none');
    setAutoContrastCoords(t.autoContrastCoords !== false);
    setManualLightCoord(t.lightCoord);
    setManualDarkCoord(t.darkCoord);
    setLightImageUrl(t.lightImageUrl);
    setDarkImageUrl(t.darkImageUrl);
    setBoardImageUrl(t.boardImageUrl);
    setImageOpacity(typeof t.imageOpacity === 'number' ? t.imageOpacity : 0.85);
    setImageFit(t.imageFit || 'contain');
    setSubTab('studio');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleUploadImage = async (slot: 'light' | 'dark' | 'board', file: File | undefined) => {
    if (!file) return;
    if (!isLikelyImageFile(file)) {
      onError('Please choose a PNG, JPG, WebP, HEIC, or GIF picture.');
      return;
    }
    setUploadingImageSlot(slot);
    try {
      const otherBytes =
        (slot === 'light' ? 0 : lightImageUrl?.length || 0) +
        (slot === 'dark' ? 0 : darkImageUrl?.length || 0) +
        (slot === 'board' ? 0 : boardImageUrl?.length || 0);
      const remainingBudget = 720_000 - otherBytes;
      if (remainingBudget < 12_000) {
        onError('Other uploaded images already fill the 720 KB cloud limit. Remove one image first.');
        return;
      }
      const dataUrl = await resizeBoardThemeImage(
        file,
        slot === 'board' ? 'board' : 'square',
        remainingBudget,
      );
      if (slot === 'light') setLightImageUrl(dataUrl);
      else if (slot === 'dark') setDarkImageUrl(dataUrl);
      else setBoardImageUrl(dataUrl);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not process image. Try a JPG or PNG photo.');
    } finally {
      setUploadingImageSlot(null);
    }
  };

  const buildSavableTheme = (): CustomBoardThemeDef | null => {
    const cleanName = name.trim();
    if (!cleanName) {
      onError('Give your board theme a name first.');
      return null;
    }
    const totalBytes =
      (lightImageUrl?.length || 0) + (darkImageUrl?.length || 0) + (boardImageUrl?.length || 0);
    if (totalBytes > 720000) {
      onError('Combined board images exceed the 720 KB cloud limit. Remove or replace a picture.');
      return null;
    }
    return {
      ...draftTheme,
      id: editingId ?? `theme-${Date.now().toString(36)}`,
      name: cleanName.slice(0, 50),
      description: description.trim().slice(0, 300),
      createdAt: Date.now(),
      isCustomTheme: true,
    };
  };

  const handleSave = (equip: boolean) => {
    const saved = buildSavableTheme();
    if (!saved) return;
    onSaveCustomBoardTheme(saved, equip);
    setEditingId(saved.id);
    onFlashStatus(
      equip
        ? `Saved and equipped board theme "${saved.name}".`
        : `Saved "${saved.name}" to your board themes.`,
    );
  };

  const handlePublish = async (themeDef: CustomBoardThemeDef) => {
    if (!user) {
      onError('Sign in with Google under Account to publish board themes.');
      onOpenAccount();
      return;
    }
    setPublishingId(themeDef.id);
    try {
      const published = await publishWorkshopBoardTheme({
        uid: user.uid,
        authorName: playerName || user.displayName || 'Player',
        boardTheme: themeDef,
      });
      setWorkshopThemes((prev) => [published, ...prev.filter((x) => x.id !== published.id)]);
      setShareModalOpen(false);
      onFlashStatus(`Shared board theme "${themeDef.name}" to the Workshop!`);
    } catch (err) {
      onError(parseFirestoreErrorMessage(err));
    } finally {
      setPublishingId(null);
    }
  };

  const handleSaveAndShare = async () => {
    const saved = buildSavableTheme();
    if (!saved) return;
    onSaveCustomBoardTheme(saved, true);
    setEditingId(saved.id);
    await handlePublish(saved);
  };

  const handleLike = (item: WorkshopBoardThemeItem) => {
    if (!user || likedIds.has(item.id)) return;
    const next = new Set(likedIds);
    next.add(item.id);
    setLikedIds(next);
    saveLikedIds(next);
    setWorkshopThemes((prev) =>
      prev.map((x) => (x.id === item.id ? { ...x, likes: x.likes + 1 } : x)),
    );
    void incrementWorkshopBoardThemeStat(item.id, 'likes');
  };

  const handleInstall = (item: WorkshopBoardThemeItem) => {
    onSaveCustomBoardTheme({ ...item.boardTheme, id: item.id, createdAt: Date.now() }, true);
    setWorkshopThemes((prev) =>
      prev.map((x) => (x.id === item.id ? { ...x, downloads: x.downloads + 1 } : x)),
    );
    void incrementWorkshopBoardThemeStat(item.id, 'downloads');
    onFlashStatus(`Installed and equipped "${item.boardTheme.name}"!`);
  };

  const handleRemoveWorkshopTheme = async (item: WorkshopBoardThemeItem) => {
    setDeletingId(item.id);
    try {
      await deleteWorkshopBoardTheme(item.id);
      setWorkshopThemes((prev) => prev.filter((x) => x.id !== item.id));
      onFlashStatus(`Removed "${item.boardTheme.name}" from the Workshop.`);
    } catch (err) {
      onError(parseFirestoreErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Compact Sub-navigation: Community vs Theme Studio */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Board theme views"
          className="inline-flex items-center p-1 rounded-md bg-[#1B212A] border border-white/10 w-full sm:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'community'}
            onClick={() => setSubTab('community')}
            className={`flex-1 sm:flex-initial min-h-[36px] sm:min-h-0 px-3.5 py-1.5 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
              subTab === 'community'
                ? 'bg-[#D4A04B] text-[#13171D]'
                : 'text-[#9AA3B2] hover:text-[#ECEAE4]'
            }`}
          >
            Community ({workshopThemes.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'studio'}
            onClick={() => setSubTab('studio')}
            className={`flex-1 sm:flex-initial min-h-[36px] sm:min-h-0 px-3.5 py-1.5 text-xs font-semibold rounded transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
              subTab === 'studio'
                ? 'bg-[#D4A04B] text-[#13171D]'
                : 'text-[#9AA3B2] hover:text-[#ECEAE4]'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            Theme Studio
          </button>
        </div>

        <p className="text-xs text-[#9AA3B2]">
          {customBoardThemes.length} saved · Applies everywhere & syncs across devices
        </p>
      </div>

      {/* ---------------- SUB-TAB: COMMUNITY ---------------- */}
      {subTab === 'community' && (
        <div className="space-y-5">
          {!user ? (
            <div className="max-w-xl bg-[#1B212A] border border-white/10 rounded-lg p-6 sm:p-8 space-y-4">
              <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
                Sign in to browse community board themes
              </h2>
              <p className="text-sm text-[#9AA3B2] leading-relaxed">
                Sign in with Google to install and publish custom board themes. You can still build and equip custom themes locally right now in Theme Studio.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={onOpenAccount}
                  className="min-h-[40px] px-4 py-2 rounded-md bg-[#D4A04B] hover:bg-[#E0AF5D] text-[#13171D] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Go to Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('studio')}
                  className="min-h-[40px] px-4 py-2 rounded-md bg-[#252E3B] hover:bg-[#313D4E] text-[#ECEAE4] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Palette className="w-3.5 h-3.5" />
                  Open Theme Studio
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
                      placeholder="Search board themes, textures, or creators…"
                      className="w-full pl-9 pr-3 py-2 text-base sm:text-xs bg-[#1B212A] border border-white/10 rounded-md text-[#ECEAE4] placeholder:text-[#6E7887] focus:border-[#D4A04B] outline-none"
                    />
                  </div>
                  <select
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as SortMode)}
                    className="w-full sm:w-auto px-3 py-2 text-base sm:text-xs bg-[#1B212A] border border-white/10 rounded-md text-[#ECEAE4] focus:border-[#D4A04B] outline-none shrink-0"
                  >
                    <option value="newest">Newest</option>
                    <option value="downloads">Most Installed</option>
                    <option value="likes">Most Liked</option>
                  </select>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void refreshWorkshopThemes()}
                    className="min-h-[40px] sm:min-h-0 px-3 py-2 rounded-md bg-[#1B212A] hover:bg-[#252E3B] border border-white/10 text-xs font-medium text-[#ECEAE4] flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                  <button
                    type="button"
                    onClick={() => setShareModalOpen(true)}
                    className="flex-1 sm:flex-initial min-h-[40px] sm:min-h-0 px-3.5 py-2 rounded-md bg-[#D4A04B] hover:bg-[#E0AF5D] text-[#13171D] text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    Share My Theme
                  </button>
                </div>
              </div>

              {loading && workshopThemes.length === 0 ? (
                <div className="py-16 flex items-center justify-center gap-2 text-sm text-[#9AA3B2]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#D4A04B]" />
                  Loading Workshop board themes…
                </div>
              ) : filteredThemes.length === 0 ? (
                <div className="bg-[#1B212A] border border-white/10 rounded-lg p-10 text-center space-y-3">
                  <p className="text-sm font-medium text-[#ECEAE4]">
                    {workshopThemes.length === 0
                      ? 'No community board themes shared yet.'
                      : 'No board themes match your search.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setSubTab('studio')}
                    className="min-h-[40px] px-4 py-2 rounded-md bg-[#D4A04B] hover:bg-[#E0AF5D] text-[#13171D] text-xs font-semibold cursor-pointer"
                  >
                    Create the First Theme
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredThemes.map((item) => {
                    const isMine = item.authorId === user.uid;
                    const liked = likedIds.has(item.id);
                    const isEquipped = activeBoardTheme === `custom:${item.id}`;
                    return (
                      <article
                        key={item.id}
                        className="bg-[#1B212A] border border-white/10 rounded-lg p-4 flex flex-col justify-between gap-4 hover:border-white/25 transition-colors"
                      >
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <h3 className="font-semibold text-base text-[#ECEAE4] truncate">
                                {item.boardTheme.name}
                              </h3>
                              <p className="text-xs text-[#9AA3B2] truncate">
                                by {item.authorName}
                                {isMine ? ' (You)' : ''}
                              </p>
                            </div>
                            <span className="text-[11px] font-mono text-[#6E7887] shrink-0">
                              {item.boardTheme.lightImageUrl ||
                              item.boardTheme.darkImageUrl ||
                              item.boardTheme.boardImageUrl
                                ? 'Custom art'
                                : BOARD_TEXTURE_LABELS[item.boardTheme.texture]}
                            </span>
                          </div>

                          {item.boardTheme.description && (
                            <p className="text-xs text-[#CFD5DF]/85 line-clamp-2">
                              {item.boardTheme.description}
                            </p>
                          )}

                          <MiniBoardPreview theme={item.boardTheme} size="card" />

                          {/* Compact hex legend */}
                          <div className="flex items-center gap-3 text-[10px] font-mono text-[#9AA3B2]">
                            <span className="flex items-center gap-1">
                              <span
                                className="w-2.5 h-2.5 rounded-[2px] border border-white/20"
                                style={{ backgroundColor: item.boardTheme.light }}
                              />
                              {item.boardTheme.light}
                            </span>
                            <span className="flex items-center gap-1">
                              <span
                                className="w-2.5 h-2.5 rounded-[2px] border border-white/20"
                                style={{ backgroundColor: item.boardTheme.dark }}
                              />
                              {item.boardTheme.dark}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/8 text-xs">
                          <div className="flex items-center gap-3 tabular-nums text-[#9AA3B2]">
                            <button
                              type="button"
                              onClick={() => handleLike(item)}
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
                              onClick={() => handleInstall(item)}
                              className={`min-h-[36px] sm:min-h-0 px-3 py-1.5 rounded font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                                isEquipped
                                  ? 'bg-emerald-500/20 text-emerald-200'
                                  : 'bg-[#D4A04B] hover:bg-[#E0AF5D] text-[#13171D]'
                              }`}
                            >
                              {isEquipped ? (
                                <Check className="w-3 h-3" />
                              ) : (
                                <Download className="w-3 h-3" />
                              )}
                              {isEquipped ? 'Equipped' : 'Install & Equip'}
                            </button>
                            {isMine && (
                              <button
                                type="button"
                                disabled={deletingId === item.id}
                                onClick={() => void handleRemoveWorkshopTheme(item)}
                                className="min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 text-[#6E7887] hover:text-red-400 cursor-pointer"
                                title="Unpublish board theme"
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
        </div>
      )}

      {/* ---------------- SUB-TAB: THEME STUDIO ---------------- */}
      {subTab === 'studio' && (
        <div className="space-y-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Builder Controls (below preview on mobile) */}
            <div className="lg:col-span-7 order-last lg:order-first bg-[#1B212A] border border-white/10 rounded-lg p-4 sm:p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-white/10">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
                    {editingId ? 'Edit board theme' : 'Create a custom board theme'}
                  </h2>
                  <p className="text-xs text-[#9AA3B2] mt-0.5">
                    Pick square colors, surface texture, border, and move highlight
                  </p>
                </div>
                <button
                  type="button"
                  onClick={resetDraft}
                  className="min-h-[36px] sm:min-h-0 px-3 py-1.5 text-xs font-medium text-[#ECEAE4] bg-[#252E3B] hover:bg-[#313D4E] rounded-md cursor-pointer"
                >
                  New Theme
                </button>
              </div>

              {/* Starter Presets */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#ECEAE4] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#D4A04B]" />
                  Starter presets
                </p>
                <div className="flex flex-wrap gap-2">
                  {BOARD_THEME_PRESETS.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className="min-h-[36px] sm:min-h-0 px-2.5 py-1.5 rounded-md bg-[#13171D] hover:bg-[#252E3B] border border-white/10 hover:border-[#D4A04B]/60 text-xs text-[#ECEAE4] flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <span className="grid grid-cols-2 w-5 h-3.5 rounded-[2px] overflow-hidden border border-white/20 shrink-0">
                        <span style={{ backgroundColor: preset.light }} />
                        <span style={{ backgroundColor: preset.dark }} />
                      </span>
                      <span className="whitespace-nowrap">{preset.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Name & Description */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="bt-name" className="block text-xs font-semibold text-[#ECEAE4]">
                    Theme name
                  </label>
                  <input
                    id="bt-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Royal Jade, Velvet Dusk"
                    maxLength={50}
                    className="w-full px-3 py-2 text-base sm:text-sm bg-[#13171D] border border-white/12 rounded-md text-[#ECEAE4] placeholder:text-[#667085] focus:border-[#D4A04B] outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="bt-desc" className="block text-xs font-semibold text-[#ECEAE4]">
                    Description (optional)
                  </label>
                  <input
                    id="bt-desc"
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Short note shown in Workshop"
                    maxLength={300}
                    className="w-full px-3 py-2 text-base sm:text-sm bg-[#13171D] border border-white/12 rounded-md text-[#ECEAE4] placeholder:text-[#667085] focus:border-[#D4A04B] outline-none"
                  />
                </div>
              </div>

              {/* Primary Colors */}
              <div className="grid grid-cols-2 gap-3 sm:gap-4">
                <ColorField label="Light squares" value={light} onChange={setLight} />
                <ColorField label="Dark squares" value={dark} onChange={setDark} />
                <ColorField label="Last move tint" value={lastMoveColor} onChange={setLastMoveColor} />
                <ColorField label="Board border" value={borderColor} onChange={setBorderColor} />
              </div>

              {/* Surface Texture Picker */}
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-[#ECEAE4]">Surface texture</p>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {VALID_BOARD_TEXTURES.map((tex) => {
                    const active = texture === tex;
                    const texStyle = getBoardTextureStyle(tex);
                    return (
                      <button
                        key={tex}
                        type="button"
                        onClick={() => setTexture(tex)}
                        className={`p-2 rounded-md border text-left space-y-1.5 cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#222934] border-[#D4A04B]'
                            : 'bg-[#13171D] border-white/10 hover:border-white/25'
                        }`}
                      >
                        <div className="grid grid-cols-2 h-7 rounded-[3px] overflow-hidden border border-black/30">
                          <span style={{ backgroundColor: draftTheme.light, ...texStyle }} />
                          <span style={{ backgroundColor: draftTheme.dark, ...texStyle }} />
                        </div>
                        <span className="block text-[11px] font-medium text-[#ECEAE4] truncate">
                          {BOARD_TEXTURE_LABELS[tex]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Pictures Upload (Light squares, Dark squares, Full board backdrop) */}
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-xs font-semibold text-[#ECEAE4]">
                    Custom pictures <span className="font-normal text-[#9AA3B2]">(optional)</span>
                  </p>
                  {hasAnyImage && (
                    <span className="text-[11px] font-mono text-[#9AA3B2] tabular-nums">
                      {imagesSizeKb} KB / 700 KB
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#9AA3B2] leading-snug">
                  Upload PNG, JPG, or WebP images for light squares, dark squares, or a full-board background. Pictures automatically scale down to fit without cropping (switch between Fit, Cover, and Tile below).
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      {
                        slot: 'light' as const,
                        label: 'Light squares',
                        url: lightImageUrl,
                        fallbackHex: draftTheme.light,
                        ref: lightImgInputRef,
                        clear: () => setLightImageUrl(undefined),
                        scope: 'square' as const,
                      },
                      {
                        slot: 'dark' as const,
                        label: 'Dark squares',
                        url: darkImageUrl,
                        fallbackHex: draftTheme.dark,
                        ref: darkImgInputRef,
                        clear: () => setDarkImageUrl(undefined),
                        scope: 'square' as const,
                      },
                      {
                        slot: 'board' as const,
                        label: 'Full board',
                        url: boardImageUrl,
                        fallbackHex: '#1B212A',
                        ref: boardImgInputRef,
                        clear: () => setBoardImageUrl(undefined),
                        scope: 'board' as const,
                      },
                    ]
                  ).map((item) => {
                    const busy = uploadingImageSlot === item.slot;
                    const previewStyle = getBoardImageLayerStyle(item.url, imageFit, item.scope);
                    const inputId = `board-theme-upload-${item.slot}`;
                    return (
                      <div
                        key={item.slot}
                        className="relative bg-[#13171D] border border-white/10 rounded-md p-2.5 space-y-2"
                      >
                        <label
                          htmlFor={inputId}
                          className="relative w-full h-24 sm:h-20 rounded overflow-hidden border border-white/12 flex items-center justify-center cursor-pointer hover:border-[#D4A04B]/70 transition-colors"
                          style={{
                            backgroundColor: item.fallbackHex,
                            ...(item.url ? previewStyle : undefined),
                          }}
                          title={item.url ? `Replace ${item.label} picture` : `Upload ${item.label} picture`}
                        >
                          {busy ? (
                            <span className="p-2 rounded-full bg-black/55">
                              <Loader2 className="w-4 h-4 animate-spin text-[#D4A04B]" />
                            </span>
                          ) : !item.url ? (
                            <span className="px-2.5 py-1.5 rounded bg-black/50 text-[11px] font-medium text-[#ECEAE4] flex items-center gap-1.5">
                              <ImagePlus className="w-3.5 h-3.5 text-[#D4A04B]" />
                              Upload
                            </span>
                          ) : (
                            <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/65 text-[10px] font-medium text-[#ECEAE4]">
                              Replace
                            </span>
                          )}
                        </label>

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-[#CFD5DF] truncate">
                            {item.label}
                          </span>
                          {item.url && (
                            <button
                              type="button"
                              onClick={item.clear}
                              className="min-w-[32px] min-h-[32px] sm:min-w-[26px] sm:min-h-[26px] flex items-center justify-center rounded text-[#9AA3B2] hover:text-red-400 hover:bg-white/5 cursor-pointer"
                              title={`Remove ${item.label} image`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <input
                          id={inputId}
                          ref={item.ref}
                          type="file"
                          accept={IMAGE_FILE_ACCEPT}
                          className="sr-only"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            void handleUploadImage(item.slot, file);
                          }}
                        />
                      </div>
                    );
                  })}
                </div>

                {hasAnyImage && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-md bg-[#13171D] border border-white/10">
                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-medium text-[#CFD5DF]">Image fit</span>
                      <div className="inline-flex w-full p-0.5 rounded bg-[#1B212A] border border-white/10">
                        {VALID_BOARD_IMAGE_FITS.map((fit) => (
                          <button
                            key={fit}
                            type="button"
                            onClick={() => setImageFit(fit)}
                            className={`flex-1 min-h-[36px] sm:min-h-0 py-1.5 text-[11px] font-semibold rounded cursor-pointer transition-colors ${
                              imageFit === fit
                                ? 'bg-[#D4A04B] text-[#13171D]'
                                : 'text-[#9AA3B2] hover:text-[#ECEAE4]'
                            }`}
                          >
                            {BOARD_IMAGE_FIT_LABELS[fit]}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <label htmlFor="bt-img-opacity" className="font-medium text-[#CFD5DF]">
                          Image opacity
                        </label>
                        <span className="font-mono text-[#D4A04B] tabular-nums">
                          {Math.round(imageOpacity * 100)}%
                        </span>
                      </div>
                      <input
                        id="bt-img-opacity"
                        type="range"
                        min={15}
                        max={100}
                        step={5}
                        value={Math.round(imageOpacity * 100)}
                        onChange={(e) => setImageOpacity(Number(e.target.value) / 100)}
                        className="w-full accent-[#D4A04B] cursor-pointer h-6"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Coordinate Colors */}
              <div className="space-y-3 pt-1">
                <label className="flex items-center gap-2.5 text-xs text-[#CFD5DF] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoContrastCoords}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setAutoContrastCoords(next);
                      if (!next) {
                        setManualLightCoord(computedLightCoord);
                        setManualDarkCoord(computedDarkCoord);
                      }
                    }}
                    className="accent-[#D4A04B] w-4 h-4 rounded"
                  />
                  <span>Auto-contrast coordinates for maximum legibility</span>
                </label>

                {!autoContrastCoords && (
                  <div className="grid grid-cols-2 gap-3 sm:gap-4">
                    <ColorField
                      label="Coords on light"
                      value={manualLightCoord}
                      onChange={setManualLightCoord}
                    />
                    <ColorField
                      label="Coords on dark"
                      value={manualDarkCoord}
                      onChange={setManualDarkCoord}
                    />
                  </div>
                )}
              </div>

              {/* Save / Equip / Share Actions */}
              <div className="flex flex-wrap items-center gap-2.5 pt-4 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => handleSave(true)}
                  className="flex-1 sm:flex-initial min-h-[42px] px-4 py-2.5 rounded-md bg-[#D4A04B] hover:bg-[#E0AF5D] text-[#13171D] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-4 h-4" />
                  Save & Equip
                </button>
                <button
                  type="button"
                  onClick={() => handleSave(false)}
                  className="min-h-[42px] px-4 py-2.5 rounded-md bg-[#252E3B] hover:bg-[#313D4E] text-[#ECEAE4] text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Save Only
                </button>
                <button
                  type="button"
                  disabled={publishingId !== null}
                  onClick={() => void handleSaveAndShare()}
                  className="w-full sm:w-auto min-h-[42px] px-4 py-2.5 rounded-md bg-[#13171D] hover:bg-[#252E3B] border border-[#D4A04B]/40 text-[#D4A04B] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {publishingId ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Share2 className="w-3.5 h-3.5" />
                  )}
                  Share to Workshop
                </button>
              </div>
            </div>

            {/* Live 8x8 Preview (top on mobile, sticky right on desktop) */}
            <aside className="lg:col-span-5 order-first lg:order-last lg:sticky lg:top-24 space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <h3 className="font-display text-xl font-semibold text-[#ECEAE4]">Live preview</h3>
                <span className="text-xs text-[#9AA3B2]">
                  {hasAnyImage ? 'Custom art' : BOARD_TEXTURE_LABELS[texture]}
                </span>
              </div>
              <div className="bg-[#1B212A] border border-white/10 rounded-lg p-3 sm:p-4 space-y-3 max-w-[340px] mx-auto lg:max-w-none">
                <MiniBoardPreview theme={draftTheme} size="full" />
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#ECEAE4] truncate">{draftTheme.name}</span>
                  <span className="text-[11px] font-mono text-[#9AA3B2] shrink-0">
                    {draftTheme.light} / {draftTheme.dark}
                  </span>
                </div>
              </div>
            </aside>
          </div>

          {/* Saved Custom Board Themes Library */}
          {customBoardThemes.length > 0 && (
            <section className="space-y-4">
              <div className="pb-2 border-b border-white/10 flex items-baseline justify-between gap-4">
                <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
                  Your custom board themes
                </h2>
                <span className="text-xs text-[#9AA3B2] tabular-nums">
                  {customBoardThemes.length} saved
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {customBoardThemes.map((t) => {
                  const isEquipped = activeBoardTheme === `custom:${t.id}`;
                  return (
                    <div
                      key={t.id}
                      className={`bg-[#1B212A] border rounded-lg p-4 space-y-3 ${
                        isEquipped ? 'border-[#D4A04B]' : 'border-white/10'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-[#ECEAE4] truncate">
                            {t.name}
                          </h3>
                          <p className="text-[11px] text-[#9AA3B2] truncate">
                            {t.description ||
                              (t.lightImageUrl || t.darkImageUrl || t.boardImageUrl
                                ? 'Custom art'
                                : BOARD_TEXTURE_LABELS[t.texture])}
                          </p>
                        </div>
                        {isEquipped && (
                          <span className="text-[11px] font-semibold text-[#D4A04B] shrink-0">
                            Active
                          </span>
                        )}
                      </div>

                      <MiniBoardPreview theme={t} size="card" />

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/8 text-xs">
                        <button
                          type="button"
                          onClick={() => onEquipBoardTheme(t.id)}
                          className={`min-h-[36px] sm:min-h-0 px-3 py-1.5 rounded font-semibold cursor-pointer ${
                            isEquipped
                              ? 'bg-emerald-500/20 text-emerald-200'
                              : 'bg-[#D4A04B] hover:bg-[#E0AF5D] text-[#13171D]'
                          }`}
                        >
                          {isEquipped ? 'Equipped' : 'Equip'}
                        </button>
                        <button
                          type="button"
                          onClick={() => loadThemeIntoStudio(t)}
                          className="min-h-[36px] sm:min-h-0 px-2.5 py-1.5 rounded bg-[#252E3B] hover:bg-[#313D4E] text-[#ECEAE4] font-medium cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={publishingId === t.id}
                          onClick={() => void handlePublish(t)}
                          className="min-h-[36px] sm:min-h-0 px-2.5 py-1.5 rounded bg-[#13171D] hover:bg-[#252E3B] border border-white/10 text-[#CFD5DF] font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <Share2 className="w-3 h-3" />
                          Share
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteCustomBoardTheme(t.id)}
                          className="ml-auto min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 text-[#6E7887] hover:text-red-400 cursor-pointer"
                          title="Delete theme"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {/* ---------------- MODAL: SHARE MY BOARD THEME ---------------- */}
      {shareModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          onClick={() => setShareModalOpen(false)}
        >
          <div
            className="w-full max-w-lg max-h-[85dvh] overflow-y-auto bg-[#1B212A] border border-white/15 rounded-xl p-4 sm:p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h2 className="font-display text-2xl font-semibold text-[#ECEAE4]">
                Publish a board theme
              </h2>
              <button
                type="button"
                onClick={() => setShareModalOpen(false)}
                className="p-1.5 text-[#9AA3B2] hover:text-[#ECEAE4] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {customBoardThemes.length === 0 ? (
              <div className="py-6 text-center space-y-3">
                <p className="text-xs text-[#9AA3B2]">
                  Create a custom board theme first in Theme Studio.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setShareModalOpen(false);
                    setSubTab('studio');
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-md bg-[#D4A04B] text-[#13171D] text-xs font-semibold cursor-pointer"
                >
                  Open Theme Studio
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {customBoardThemes.map((t) => (
                  <div
                    key={t.id}
                    className="p-3 rounded-md bg-[#13171D] border border-white/8 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="relative grid grid-cols-2 w-10 h-10 rounded overflow-hidden border border-white/15 shrink-0"
                        style={{ borderColor: t.borderColor || 'rgba(255,255,255,0.15)' }}
                      >
                        {t.boardImageUrl && (
                          <span
                            className="absolute inset-0 pointer-events-none"
                            style={{
                              ...getBoardImageLayerStyle(t.boardImageUrl, t.imageFit, 'board'),
                              opacity: t.imageOpacity ?? 0.85,
                            }}
                          />
                        )}
                        <span
                          className="relative"
                          style={{
                            backgroundColor:
                              t.boardImageUrl && !t.lightImageUrl
                                ? hexWithAlpha(t.light, Math.max(0.22, 1 - (t.imageOpacity ?? 0.85) * 0.72))
                                : t.light,
                            ...(t.lightImageUrl
                              ? getBoardImageLayerStyle(t.lightImageUrl, t.imageFit, 'square')
                              : undefined),
                          }}
                        />
                        <span
                          className="relative"
                          style={{
                            backgroundColor:
                              t.boardImageUrl && !t.darkImageUrl
                                ? hexWithAlpha(t.dark, Math.max(0.22, 1 - (t.imageOpacity ?? 0.85) * 0.72))
                                : t.dark,
                            ...(t.darkImageUrl
                              ? getBoardImageLayerStyle(t.darkImageUrl, t.imageFit, 'square')
                              : undefined),
                          }}
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#ECEAE4] truncate">{t.name}</p>
                        <p className="text-[11px] text-[#9AA3B2] truncate">
                          {t.lightImageUrl || t.darkImageUrl || t.boardImageUrl
                            ? 'Custom art'
                            : BOARD_TEXTURE_LABELS[t.texture]}{' '}
                          · {t.light} / {t.dark}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={publishingId === t.id}
                      onClick={() => void handlePublish(t)}
                      className="min-h-[36px] px-3 py-1.5 rounded bg-[#D4A04B] hover:bg-[#E0AF5D] text-[#13171D] text-xs font-semibold shrink-0 cursor-pointer"
                    >
                      {publishingId === t.id ? '…' : 'Publish'}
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
