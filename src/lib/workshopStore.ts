import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import type {
  BoardImageFit,
  BoardThemeTexture,
  CustomBoardThemeDef,
  CustomPieceDef,
  CustomPieceSetDef,
  CustomPieceSetImages,
  PieceImageSlot,
  PieceSetStyle,
  WorkshopBoardThemeItem,
  WorkshopPieceItem,
  WorkshopPieceSetItem,
} from '../shared/types';
import { db, handleFirestoreError, OperationType } from './firebase';

const VALID_SLOTS: PieceImageSlot[] = [
  'wk', 'wq', 'wr', 'wb', 'wn', 'wp',
  'bk', 'bq', 'br', 'bb', 'bn', 'bp',
];

const VALID_FALLBACK_STYLES = new Set<PieceSetStyle>([
  'classic', 'modern', 'obsidian', 'royal', 'alpha',
]);

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
  return cleaned || `id-${Date.now().toString(36)}`;
}

function stripUndefinedDeep<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return val;
}

function isSafeImageUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  if (url === '') return true;
  if (url.length > 180000) return false;
  return (
    url.startsWith('data:image/png;base64,') ||
    url.startsWith('data:image/jpeg;base64,') ||
    url.startsWith('data:image/webp;base64,') ||
    url.startsWith('data:image/gif;base64,') ||
    url.startsWith('/images/') ||
    url.startsWith('https://')
  );
}

function sanitizeImagesMap(raw: unknown): CustomPieceSetImages {
  const out: CustomPieceSetImages = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const obj = raw as Record<string, unknown>;
  for (const slot of VALID_SLOTS) {
    const val = obj[slot];
    if (typeof val === 'string' && val && isSafeImageUrl(val) && val.length <= 70000) {
      out[slot] = val;
    }
  }
  return out;
}

/**
 * Compresses an uploaded image file to a crisp 128x128 square WebP (preserving transparency),
 * keeping 12 custom piece slots safely under Firestore's 1MB document limit.
 */
export async function resizePieceSetImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas is unavailable in this browser.'));
          return;
        }
        ctx.clearRect(0, 0, size, size);
        // Preserve aspect ratio centered inside square (great for chess piece cutouts!)
        const scale = Math.min(size / img.width, size / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        const dx = (size - w) / 2;
        const dy = (size - h) / 2;
        ctx.drawImage(img, dx, dy, w, h);

        let url = canvas.toDataURL('image/webp', 0.8);
        if (!url.startsWith('data:image/webp') || url.length > 52000) {
          url = canvas.toDataURL('image/webp', 0.58);
        }
        if (!url.startsWith('data:image/webp') || url.length > 58000) {
          // Fill subtle dark backing only if falling back to JPEG
          const jpgCanvas = document.createElement('canvas');
          jpgCanvas.width = size;
          jpgCanvas.height = size;
          const jctx = jpgCanvas.getContext('2d');
          if (jctx) {
            jctx.fillStyle = '#181D25';
            jctx.fillRect(0, 0, size, size);
            jctx.drawImage(canvas, 0, 0);
            url = jpgCanvas.toDataURL('image/jpeg', 0.72);
          }
        }
        if (url.length > 68000) {
          reject(new Error('Image is still too large after compression. Try a simpler image.'));
          return;
        }
        resolve(url);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

// ---------------------------------------------------------------------------
// Owner-scoped Custom Piece Sets (`users/{uid}/customPieceSets/{setId}`)
// ---------------------------------------------------------------------------

export async function loadUserCustomPieceSets(uid: string): Promise<CustomPieceSetDef[]> {
  const path = `users/${uid}/customPieceSets`;
  try {
    const q = query(
      collection(db, 'users', uid, 'customPieceSets'),
      where('ownerId', '==', uid),
      limit(50),
    );
    const snap = await getDocs(q);
    const list: CustomPieceSetDef[] = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        name: String(d.name || 'Custom Set'),
        description: String(d.description || ''),
        images: sanitizeImagesMap(d.images),
        fallbackStyle: VALID_FALLBACK_STYLES.has(d.fallbackStyle as PieceSetStyle)
          ? (d.fallbackStyle as PieceSetStyle)
          : 'classic',
        autoMirrorColors: Boolean(d.autoMirrorColors),
        authorName: typeof d.authorName === 'string' ? d.authorName : undefined,
        authorId: typeof d.authorId === 'string' ? d.authorId : uid,
        createdAt: toMillis(d.createdAt),
        isCustomSet: true,
      };
    });
    return list.sort((a, b) => b.createdAt - a.createdAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveUserCustomPieceSet(
  uid: string,
  setDef: CustomPieceSetDef,
): Promise<void> {
  const safeId = sanitizeId(setDef.id);
  const path = `users/${uid}/customPieceSets/${safeId}`;
  const images = sanitizeImagesMap(setDef.images);
  const totalBytes = JSON.stringify(images).length;
  if (totalBytes > 720000) {
    throw new Error('This piece set exceeds the 720 KB cloud limit. Compress or remove a few images.');
  }
  const docRef = doc(db, 'users', uid, 'customPieceSets', safeId);
  const baseFields = {
    name: (setDef.name.trim() || 'Custom Set').slice(0, 50),
    description: (setDef.description || '').slice(0, 300),
    images,
    fallbackStyle: VALID_FALLBACK_STYLES.has(setDef.fallbackStyle)
      ? setDef.fallbackStyle
      : 'classic',
    autoMirrorColors: Boolean(setDef.autoMirrorColors),
    updatedAt: serverTimestamp(),
  };
  try {
    const existing = await getDoc(docRef);
    if (existing.exists()) {
      await updateDoc(docRef, baseFields);
    } else {
      await setDoc(docRef, {
        ...baseFields,
        id: safeId,
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteUserCustomPieceSet(uid: string, setId: string): Promise<void> {
  const safeId = sanitizeId(setId);
  const path = `users/${uid}/customPieceSets/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'customPieceSets', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---------------------------------------------------------------------------
// Community Workshop: Custom Pieces (`workshopPieces/{itemId}`)
// ---------------------------------------------------------------------------

export async function listWorkshopPieces(): Promise<WorkshopPieceItem[]> {
  const path = 'workshopPieces';
  try {
    const q = query(collection(db, 'workshopPieces'), limit(40));
    const snap = await getDocs(q);
    const items: WorkshopPieceItem[] = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      const piece: CustomPieceDef = {
        id: String(d.id || docSnap.id),
        name: String(d.name || 'Custom Piece'),
        symbol: String(d.symbol || 'CP'),
        imageUrl: isSafeImageUrl(d.imageUrl) ? d.imageUrl : '',
        summary: String(d.summary || ''),
        materialValue: Number(d.materialValue ?? 10),
        movement: d.movement as CustomPieceDef['movement'],
        abilities: Array.isArray(d.abilities) ? (d.abilities as CustomPieceDef['abilities']) : [],
        createdAt: toMillis(d.createdAt),
      };
      return {
        id: String(d.id || docSnap.id),
        authorId: String(d.authorId || ''),
        authorName: String(d.authorName || 'Player'),
        piece,
        likes: Math.max(0, Number(d.likes ?? 0)),
        downloads: Math.max(0, Number(d.downloads ?? 0)),
        createdAt: toMillis(d.createdAt),
      };
    });
    return items.sort((a, b) => b.createdAt - a.createdAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function publishWorkshopPiece(opts: {
  uid: string;
  authorName: string;
  piece: CustomPieceDef;
}): Promise<WorkshopPieceItem> {
  const safeId = sanitizeId(`wp-${opts.uid.slice(0, 8)}-${opts.piece.id}`);
  const path = `workshopPieces/${safeId}`;
  const safeImageUrl = isSafeImageUrl(opts.piece.imageUrl) ? opts.piece.imageUrl : '';
  const cleanName = (opts.piece.name.trim() || 'Custom Piece').slice(0, 50);
  const cleanAuthor = (opts.authorName.trim() || 'Player').slice(0, 40);
  const payload = {
    id: safeId,
    authorId: opts.uid,
    authorName: cleanAuthor,
    name: cleanName,
    symbol: (opts.piece.symbol.trim() || 'CP').slice(0, 3).toUpperCase(),
    imageUrl: safeImageUrl,
    summary: (opts.piece.summary || '').slice(0, 600),
    materialValue: Math.max(1, Math.min(1000, Number(opts.piece.materialValue) || 10)),
    movement: stripUndefinedDeep(opts.piece.movement),
    abilities: stripUndefinedDeep((opts.piece.abilities || []).slice(0, 100)),
    likes: 0,
    downloads: 0,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'workshopPieces', safeId), payload);
    return {
      id: safeId,
      authorId: opts.uid,
      authorName: cleanAuthor,
      piece: {
        ...opts.piece,
        id: safeId,
        name: cleanName,
        imageUrl: safeImageUrl,
        createdAt: Date.now(),
      },
      likes: 0,
      downloads: 0,
      createdAt: Date.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteWorkshopPiece(itemId: string): Promise<void> {
  const safeId = sanitizeId(itemId);
  const path = `workshopPieces/${safeId}`;
  try {
    await deleteDoc(doc(db, 'workshopPieces', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function incrementWorkshopPieceStat(
  itemId: string,
  field: 'likes' | 'downloads',
): Promise<void> {
  const safeId = sanitizeId(itemId);
  try {
    await updateDoc(doc(db, 'workshopPieces', safeId), {
      [field]: increment(1),
    });
  } catch {
    // Non-fatal counter bump
  }
}

// ---------------------------------------------------------------------------
// Community Workshop: Custom Piece Sets (`workshopPieceSets/{setId}`)
// ---------------------------------------------------------------------------

export async function listWorkshopPieceSets(): Promise<WorkshopPieceSetItem[]> {
  const path = 'workshopPieceSets';
  try {
    const q = query(collection(db, 'workshopPieceSets'), limit(30));
    const snap = await getDocs(q);
    const items: WorkshopPieceSetItem[] = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      const setDef: CustomPieceSetDef = {
        id: String(d.id || docSnap.id),
        name: String(d.name || 'Piece Set'),
        description: String(d.description || ''),
        images: sanitizeImagesMap(d.images),
        fallbackStyle: VALID_FALLBACK_STYLES.has(d.fallbackStyle as PieceSetStyle)
          ? (d.fallbackStyle as PieceSetStyle)
          : 'classic',
        autoMirrorColors: Boolean(d.autoMirrorColors),
        authorName: String(d.authorName || 'Player'),
        authorId: String(d.authorId || ''),
        createdAt: toMillis(d.createdAt),
        isCustomSet: true,
      };
      return {
        id: String(d.id || docSnap.id),
        authorId: String(d.authorId || ''),
        authorName: String(d.authorName || 'Player'),
        pieceSet: setDef,
        likes: Math.max(0, Number(d.likes ?? 0)),
        downloads: Math.max(0, Number(d.downloads ?? 0)),
        createdAt: toMillis(d.createdAt),
      };
    });
    return items.sort((a, b) => b.createdAt - a.createdAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function publishWorkshopPieceSet(opts: {
  uid: string;
  authorName: string;
  pieceSet: CustomPieceSetDef;
}): Promise<WorkshopPieceSetItem> {
  const safeId = sanitizeId(`ws-${opts.uid.slice(0, 8)}-${opts.pieceSet.id}`);
  const path = `workshopPieceSets/${safeId}`;
  const images = sanitizeImagesMap(opts.pieceSet.images);
  if (Object.keys(images).length === 0) {
    throw new Error('Upload at least one piece image before sharing a set to the Workshop.');
  }
  if (JSON.stringify(images).length > 720000) {
    throw new Error('Piece set images are too large to publish. Use smaller images.');
  }
  const cleanName = (opts.pieceSet.name.trim() || 'Custom Piece Set').slice(0, 50);
  const cleanAuthor = (opts.authorName.trim() || 'Player').slice(0, 40);
  const fallbackStyle = VALID_FALLBACK_STYLES.has(opts.pieceSet.fallbackStyle)
    ? opts.pieceSet.fallbackStyle
    : 'classic';

  const payload = {
    id: safeId,
    authorId: opts.uid,
    authorName: cleanAuthor,
    name: cleanName,
    description: (opts.pieceSet.description || '').slice(0, 300),
    images,
    fallbackStyle,
    autoMirrorColors: Boolean(opts.pieceSet.autoMirrorColors),
    likes: 0,
    downloads: 0,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'workshopPieceSets', safeId), payload);
    return {
      id: safeId,
      authorId: opts.uid,
      authorName: cleanAuthor,
      pieceSet: {
        ...opts.pieceSet,
        id: safeId,
        name: cleanName,
        images,
        fallbackStyle,
        authorId: opts.uid,
        authorName: cleanAuthor,
        createdAt: Date.now(),
        isCustomSet: true,
      },
      likes: 0,
      downloads: 0,
      createdAt: Date.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteWorkshopPieceSet(setId: string): Promise<void> {
  const safeId = sanitizeId(setId);
  const path = `workshopPieceSets/${safeId}`;
  try {
    await deleteDoc(doc(db, 'workshopPieceSets', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function incrementWorkshopSetStat(
  setId: string,
  field: 'likes' | 'downloads',
): Promise<void> {
  const safeId = sanitizeId(setId);
  try {
    await updateDoc(doc(db, 'workshopPieceSets', safeId), {
      [field]: increment(1),
    });
  } catch {
    // Non-fatal counter bump
  }
}

// ---------------------------------------------------------------------------
// Custom Board Theme helpers & presets
// ---------------------------------------------------------------------------

export const VALID_BOARD_TEXTURES: BoardThemeTexture[] = [
  'none',
  'wood',
  'marble',
  'linen',
  'carbon',
];

const VALID_TEXTURE_SET = new Set<BoardThemeTexture>(VALID_BOARD_TEXTURES);
const HEX6_RE = /^#[0-9a-fA-F]{6}$/;

export function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (HEX6_RE.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

export function sanitizeBoardTexture(raw: unknown): BoardThemeTexture {
  return VALID_TEXTURE_SET.has(raw as BoardThemeTexture)
    ? (raw as BoardThemeTexture)
    : 'none';
}

/**
 * Picks the higher-contrast coordinate color between the opposite square color
 * and a pure light/dark fallback so board labels always stay readable.
 */
export function computeContrastCoordColor(squareHex: string, oppositeHex: string): string {
  const lum = (hex: string): number => {
    const safe = sanitizeHexColor(hex, '#808080');
    const r = parseInt(safe.slice(1, 3), 16) / 255;
    const g = parseInt(safe.slice(3, 5), 16) / 255;
    const b = parseInt(safe.slice(5, 7), 16) / 255;
    const toLin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
  };
  const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const sqL = lum(squareHex);
  const oppSafe = sanitizeHexColor(oppositeHex, '#808080');
  if (ratio(sqL, lum(oppSafe)) >= 3.0) return oppSafe;
  return ratio(sqL, 1) >= ratio(sqL, 0.02) ? '#F6F1E5' : '#181C22';
}

export const BOARD_THEME_PRESETS: Array<Omit<CustomBoardThemeDef, 'id' | 'createdAt' | 'isCustomTheme'>> = [
  {
    name: 'Midnight Blue',
    description: 'Cool tournament indigo with brushed carbon grain.',
    light: '#C9D6E8',
    dark: '#314A6B',
    lightCoord: '#314A6B',
    darkCoord: '#C9D6E8',
    lastMoveColor: '#5BA4F5',
    borderColor: '#1E2B3D',
    texture: 'carbon',
    autoContrastCoords: true,
  },
  {
    name: 'Sakura',
    description: 'Soft blossom cream and dusty rose linen.',
    light: '#F7E7EC',
    dark: '#9E6275',
    lightCoord: '#9E6275',
    darkCoord: '#F7E7EC',
    lastMoveColor: '#E57AA1',
    borderColor: '#4A2B36',
    texture: 'linen',
    autoContrastCoords: true,
  },
  {
    name: 'Obsidian Gold',
    description: 'Warm charcoal marble inlaid with antique brass.',
    light: '#494E59',
    dark: '#22262E',
    lightCoord: '#ECEAE4',
    darkCoord: '#D4A04B',
    lastMoveColor: '#D4A04B',
    borderColor: '#D4A04B',
    texture: 'marble',
    autoContrastCoords: false,
  },
  {
    name: 'Forest Moss',
    description: 'Botanical sage and deep pine wood grain.',
    light: '#E0E6D5',
    dark: '#3D5C47',
    lightCoord: '#3D5C47',
    darkCoord: '#E0E6D5',
    lastMoveColor: '#A9C86B',
    borderColor: '#233529',
    texture: 'wood',
    autoContrastCoords: true,
  },
  {
    name: 'Ocean Glass',
    description: 'Crisp seafoam and teal slate with subtle marble veining.',
    light: '#D7ECEC',
    dark: '#2F6F7E',
    lightCoord: '#2F6F7E',
    darkCoord: '#D7ECEC',
    lastMoveColor: '#3EC1D3',
    borderColor: '#1C3F47',
    texture: 'marble',
    autoContrastCoords: true,
  },
  {
    name: 'Parchment',
    description: 'Aged manuscript paper and sepia walnut ink.',
    light: '#F0E4CC',
    dark: '#7C6245',
    lightCoord: '#7C6245',
    darkCoord: '#F0E4CC',
    lastMoveColor: '#C89B54',
    borderColor: '#423222',
    texture: 'linen',
    autoContrastCoords: true,
  },
];

export const VALID_BOARD_IMAGE_FITS: BoardImageFit[] = ['cover', 'contain', 'repeat'];
const VALID_FIT_SET = new Set<BoardImageFit>(VALID_BOARD_IMAGE_FITS);

export function sanitizeBoardImageFit(raw: unknown): BoardImageFit {
  return VALID_FIT_SET.has(raw as BoardImageFit) ? (raw as BoardImageFit) : 'cover';
}

export function sanitizeBoardImageOpacity(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return 0.85;
  return Math.max(0.15, Math.min(1, Math.round(n * 100) / 100));
}

export function isSafeBoardThemeImageUrl(url: unknown, maxLen: number): url is string {
  if (typeof url !== 'string' || url === '') return false;
  if (url.length > maxLen) return false;
  return (
    url.startsWith('data:image/png;base64,') ||
    url.startsWith('data:image/jpeg;base64,') ||
    url.startsWith('data:image/webp;base64,') ||
    url.startsWith('data:image/gif;base64,') ||
    url.startsWith('/images/') ||
    url.startsWith('https://')
  );
}

export function estimateBoardThemeImagesKb(theme: {
  lightImageUrl?: string;
  darkImageUrl?: string;
  boardImageUrl?: string;
}): number {
  const bytes =
    (theme.lightImageUrl?.length || 0) +
    (theme.darkImageUrl?.length || 0) +
    (theme.boardImageUrl?.length || 0);
  return Math.round((bytes / 1024) * 10) / 10;
}

/**
 * Compresses an uploaded board theme picture to a crisp WebP/JPEG data URL
 * so light square, dark square, and full-board images stay well inside
 * Firestore's 1 MB document limit and load instantaneously on mobile.
 */
export async function resizeBoardThemeImage(
  file: File,
  kind: 'square' | 'board',
): Promise<string> {
  const targetSize = kind === 'board' ? 640 : 256;
  const maxChars = kind === 'board' ? 350000 : 240000;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = targetSize;
        canvas.height = targetSize;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas is unavailable in this browser.'));
          return;
        }
        ctx.clearRect(0, 0, targetSize, targetSize);
        // Center-crop to square so board squares and full boards fill cleanly without distortion
        const scale = Math.max(targetSize / img.width, targetSize / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        const dx = (targetSize - w) / 2;
        const dy = (targetSize - h) / 2;
        ctx.drawImage(img, dx, dy, w, h);

        let url = canvas.toDataURL('image/webp', kind === 'board' ? 0.76 : 0.8);
        if (!url.startsWith('data:image/webp') || url.length > maxChars * 0.75) {
          url = canvas.toDataURL('image/webp', 0.56);
        }
        if (!url.startsWith('data:image/webp') || url.length > maxChars * 0.9) {
          const jpgCanvas = document.createElement('canvas');
          jpgCanvas.width = targetSize;
          jpgCanvas.height = targetSize;
          const jctx = jpgCanvas.getContext('2d');
          if (jctx) {
            jctx.fillStyle = '#181D25';
            jctx.fillRect(0, 0, targetSize, targetSize);
            jctx.drawImage(canvas, 0, 0);
            url = jpgCanvas.toDataURL('image/jpeg', 0.68);
          }
        }
        if (url.length > maxChars) {
          const smallSize = kind === 'board' ? 420 : 160;
          const sCanvas = document.createElement('canvas');
          sCanvas.width = smallSize;
          sCanvas.height = smallSize;
          const sctx = sCanvas.getContext('2d');
          if (sctx) {
            sctx.drawImage(canvas, 0, 0, smallSize, smallSize);
            url = sCanvas.toDataURL('image/jpeg', 0.62);
          }
        }
        if (url.length > maxChars) {
          reject(new Error('Image is still too large after compression. Try a simpler image.'));
          return;
        }
        resolve(url);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function parseCustomBoardThemeDoc(id: string, d: Record<string, unknown>, ownerFallback?: string): CustomBoardThemeDef {
  const light = sanitizeHexColor(d.light, '#E9DEC8');
  const dark = sanitizeHexColor(d.dark, '#7A5438');
  const autoContrastCoords = d.autoContrastCoords !== false;
  const lightImageUrl = isSafeBoardThemeImageUrl(d.lightImageUrl, 260000) ? d.lightImageUrl : undefined;
  const darkImageUrl = isSafeBoardThemeImageUrl(d.darkImageUrl, 260000) ? d.darkImageUrl : undefined;
  const boardImageUrl = isSafeBoardThemeImageUrl(d.boardImageUrl, 360000) ? d.boardImageUrl : undefined;
  return {
    id,
    name: String(d.name || 'Custom Theme').slice(0, 50),
    description: String(d.description || '').slice(0, 300),
    light,
    dark,
    lightCoord: sanitizeHexColor(d.lightCoord, computeContrastCoordColor(light, dark)),
    darkCoord: sanitizeHexColor(d.darkCoord, computeContrastCoordColor(dark, light)),
    lastMoveColor: sanitizeHexColor(d.lastMoveColor, '#D4A04B'),
    borderColor: sanitizeHexColor(d.borderColor, '#2A303B'),
    texture: sanitizeBoardTexture(d.texture),
    autoContrastCoords,
    ...(lightImageUrl ? { lightImageUrl } : {}),
    ...(darkImageUrl ? { darkImageUrl } : {}),
    ...(boardImageUrl ? { boardImageUrl } : {}),
    imageOpacity: sanitizeBoardImageOpacity(d.imageOpacity),
    imageFit: sanitizeBoardImageFit(d.imageFit),
    authorName: typeof d.authorName === 'string' ? d.authorName : undefined,
    authorId: typeof d.authorId === 'string' ? d.authorId : ownerFallback,
    createdAt: toMillis(d.createdAt),
    isCustomTheme: true,
  };
}

// ---------------------------------------------------------------------------
// Owner-scoped Custom Board Themes (`users/{uid}/customBoardThemes/{themeId}`)
// ---------------------------------------------------------------------------

export async function loadUserCustomBoardThemes(uid: string): Promise<CustomBoardThemeDef[]> {
  const path = `users/${uid}/customBoardThemes`;
  try {
    const q = query(
      collection(db, 'users', uid, 'customBoardThemes'),
      where('ownerId', '==', uid),
      limit(50),
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((docSnap) =>
      parseCustomBoardThemeDoc(String(docSnap.data().id || docSnap.id), docSnap.data(), uid),
    );
    return list.sort((a, b) => b.createdAt - a.createdAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveUserCustomBoardTheme(
  uid: string,
  themeDef: CustomBoardThemeDef,
): Promise<void> {
  const safeId = sanitizeId(themeDef.id);
  const path = `users/${uid}/customBoardThemes/${safeId}`;
  const light = sanitizeHexColor(themeDef.light, '#E9DEC8');
  const dark = sanitizeHexColor(themeDef.dark, '#7A5438');
  const autoContrastCoords = themeDef.autoContrastCoords !== false;
  const lightCoord = autoContrastCoords
    ? computeContrastCoordColor(light, dark)
    : sanitizeHexColor(themeDef.lightCoord, computeContrastCoordColor(light, dark));
  const darkCoord = autoContrastCoords
    ? computeContrastCoordColor(dark, light)
    : sanitizeHexColor(themeDef.darkCoord, computeContrastCoordColor(dark, light));
  const lightImageUrl = isSafeBoardThemeImageUrl(themeDef.lightImageUrl, 260000)
    ? themeDef.lightImageUrl
    : '';
  const darkImageUrl = isSafeBoardThemeImageUrl(themeDef.darkImageUrl, 260000)
    ? themeDef.darkImageUrl
    : '';
  const boardImageUrl = isSafeBoardThemeImageUrl(themeDef.boardImageUrl, 360000)
    ? themeDef.boardImageUrl
    : '';
  const totalBytes = lightImageUrl.length + darkImageUrl.length + boardImageUrl.length;
  if (totalBytes > 720000) {
    throw new Error('Uploaded board images exceed the 720 KB cloud limit. Remove or swap a picture.');
  }
  const docRef = doc(db, 'users', uid, 'customBoardThemes', safeId);
  const baseFields = {
    name: (themeDef.name.trim() || 'Custom Theme').slice(0, 50),
    description: (themeDef.description || '').slice(0, 300),
    light,
    dark,
    lightCoord,
    darkCoord,
    lastMoveColor: sanitizeHexColor(themeDef.lastMoveColor, '#D4A04B'),
    borderColor: sanitizeHexColor(themeDef.borderColor, '#2A303B'),
    texture: sanitizeBoardTexture(themeDef.texture),
    autoContrastCoords,
    lightImageUrl,
    darkImageUrl,
    boardImageUrl,
    imageOpacity: sanitizeBoardImageOpacity(themeDef.imageOpacity),
    imageFit: sanitizeBoardImageFit(themeDef.imageFit),
    updatedAt: serverTimestamp(),
  };
  try {
    const existing = await getDoc(docRef);
    if (existing.exists()) {
      await updateDoc(docRef, baseFields);
    } else {
      await setDoc(docRef, {
        ...baseFields,
        id: safeId,
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteUserCustomBoardTheme(uid: string, themeId: string): Promise<void> {
  const safeId = sanitizeId(themeId);
  const path = `users/${uid}/customBoardThemes/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'customBoardThemes', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---------------------------------------------------------------------------
// Community Workshop: Custom Board Themes (`workshopBoardThemes/{themeId}`)
// ---------------------------------------------------------------------------

export async function listWorkshopBoardThemes(): Promise<WorkshopBoardThemeItem[]> {
  const path = 'workshopBoardThemes';
  try {
    const q = query(collection(db, 'workshopBoardThemes'), limit(40));
    const snap = await getDocs(q);
    const items: WorkshopBoardThemeItem[] = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      const id = String(d.id || docSnap.id);
      const themeDef = parseCustomBoardThemeDoc(id, d, String(d.authorId || ''));
      themeDef.authorName = String(d.authorName || 'Player');
      return {
        id,
        authorId: String(d.authorId || ''),
        authorName: String(d.authorName || 'Player'),
        boardTheme: themeDef,
        likes: Math.max(0, Number(d.likes ?? 0)),
        downloads: Math.max(0, Number(d.downloads ?? 0)),
        createdAt: toMillis(d.createdAt),
      };
    });
    return items.sort((a, b) => b.createdAt - a.createdAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function publishWorkshopBoardTheme(opts: {
  uid: string;
  authorName: string;
  boardTheme: CustomBoardThemeDef;
}): Promise<WorkshopBoardThemeItem> {
  const safeId = sanitizeId(`wt-${opts.uid.slice(0, 8)}-${opts.boardTheme.id}`);
  const path = `workshopBoardThemes/${safeId}`;
  const cleanName = (opts.boardTheme.name.trim() || 'Custom Board Theme').slice(0, 50);
  const cleanAuthor = (opts.authorName.trim() || 'Player').slice(0, 40);
  const light = sanitizeHexColor(opts.boardTheme.light, '#E9DEC8');
  const dark = sanitizeHexColor(opts.boardTheme.dark, '#7A5438');
  const autoContrastCoords = opts.boardTheme.autoContrastCoords !== false;
  const lightCoord = autoContrastCoords
    ? computeContrastCoordColor(light, dark)
    : sanitizeHexColor(opts.boardTheme.lightCoord, computeContrastCoordColor(light, dark));
  const darkCoord = autoContrastCoords
    ? computeContrastCoordColor(dark, light)
    : sanitizeHexColor(opts.boardTheme.darkCoord, computeContrastCoordColor(dark, light));
  const lastMoveColor = sanitizeHexColor(opts.boardTheme.lastMoveColor, '#D4A04B');
  const borderColor = sanitizeHexColor(opts.boardTheme.borderColor, '#2A303B');
  const texture = sanitizeBoardTexture(opts.boardTheme.texture);
  const description = (opts.boardTheme.description || '').slice(0, 300);
  const lightImageUrl = isSafeBoardThemeImageUrl(opts.boardTheme.lightImageUrl, 260000)
    ? opts.boardTheme.lightImageUrl
    : '';
  const darkImageUrl = isSafeBoardThemeImageUrl(opts.boardTheme.darkImageUrl, 260000)
    ? opts.boardTheme.darkImageUrl
    : '';
  const boardImageUrl = isSafeBoardThemeImageUrl(opts.boardTheme.boardImageUrl, 360000)
    ? opts.boardTheme.boardImageUrl
    : '';
  const imageOpacity = sanitizeBoardImageOpacity(opts.boardTheme.imageOpacity);
  const imageFit = sanitizeBoardImageFit(opts.boardTheme.imageFit);

  if (lightImageUrl.length + darkImageUrl.length + boardImageUrl.length > 720000) {
    throw new Error('Uploaded board images exceed the 720 KB Workshop limit. Use smaller pictures.');
  }

  const payload = {
    id: safeId,
    authorId: opts.uid,
    authorName: cleanAuthor,
    name: cleanName,
    description,
    light,
    dark,
    lightCoord,
    darkCoord,
    lastMoveColor,
    borderColor,
    texture,
    autoContrastCoords,
    lightImageUrl,
    darkImageUrl,
    boardImageUrl,
    imageOpacity,
    imageFit,
    likes: 0,
    downloads: 0,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'workshopBoardThemes', safeId), payload);
    return {
      id: safeId,
      authorId: opts.uid,
      authorName: cleanAuthor,
      boardTheme: {
        id: safeId,
        name: cleanName,
        description,
        light,
        dark,
        lightCoord,
        darkCoord,
        lastMoveColor,
        borderColor,
        texture,
        autoContrastCoords,
        ...(lightImageUrl ? { lightImageUrl } : {}),
        ...(darkImageUrl ? { darkImageUrl } : {}),
        ...(boardImageUrl ? { boardImageUrl } : {}),
        imageOpacity,
        imageFit,
        authorId: opts.uid,
        authorName: cleanAuthor,
        createdAt: Date.now(),
        isCustomTheme: true,
      },
      likes: 0,
      downloads: 0,
      createdAt: Date.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteWorkshopBoardTheme(themeId: string): Promise<void> {
  const safeId = sanitizeId(themeId);
  const path = `workshopBoardThemes/${safeId}`;
  try {
    await deleteDoc(doc(db, 'workshopBoardThemes', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function incrementWorkshopBoardThemeStat(
  themeId: string,
  field: 'likes' | 'downloads',
): Promise<void> {
  const safeId = sanitizeId(themeId);
  try {
    await updateDoc(doc(db, 'workshopBoardThemes', safeId), {
      [field]: increment(1),
    });
  } catch {
    // Non-fatal counter bump
  }
}

