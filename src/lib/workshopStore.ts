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
  CustomPieceDef,
  CustomPieceSetDef,
  CustomPieceSetImages,
  PieceImageSlot,
  PieceSetStyle,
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
