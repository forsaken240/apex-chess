/**
 * Mobile-safe image upload & automatic downscaling helpers.
 *
 * Works reliably with iOS Safari Photos, Android Gallery/WebViews, and desktop
 * browsers—including HEIC/HEIF files, empty MIME types, and very large photos.
 * Every image is progressively scaled down in dimensions & quality until it
 * fits the target slot size and cloud byte budget.
 */

export const IMAGE_FILE_ACCEPT =
  'image/*,.png,.jpg,.jpeg,.webp,.gif,.heic,.heif,.avif,.bmp';

const IMAGE_EXTENSION_RE = /\.(png|jpe?g|webp|gif|heic|heif|avif|bmp|svg)$/i;

export function isLikelyImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) {
    return true;
  }
  if (!file.type && IMAGE_EXTENSION_RE.test(file.name)) {
    return true;
  }
  // Some mobile pickers return application/octet-stream for Photos items
  if (
    file.type === 'application/octet-stream' &&
    IMAGE_EXTENSION_RE.test(file.name)
  ) {
    return true;
  }
  return false;
}

export interface DecodedImageSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (w > 0 && h > 0) {
        resolve(img);
      } else {
        reject(new Error('Image has invalid dimensions.'));
      }
    };
    img.onerror = () => reject(new Error('Failed to decode image.'));
    img.src = src;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read image file.'));
      }
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Decodes an uploaded image file into a CanvasImageSource using the most
 * memory-safe path available on the current browser.
 * Always invoke `cleanup()` in a `finally` block.
 */
export async function loadImageDrawable(
  file: File
): Promise<DecodedImageSource> {
  // 1. Best path for large mobile photos (avoids huge base64 strings & honors EXIF rotation)
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image',
      } as ImageBitmapOptions);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => {
            try {
              bitmap.close();
            } catch {
              // ignore
            }
          },
        };
      }
      bitmap.close();
    } catch {
      try {
        const bitmap = await createImageBitmap(file);
        if (bitmap.width > 0 && bitmap.height > 0) {
          return {
            source: bitmap,
            width: bitmap.width,
            height: bitmap.height,
            cleanup: () => {
              try {
                bitmap.close();
              } catch {
                // ignore
              }
            },
          };
        }
        bitmap.close();
      } catch {
        // Fall through to object URL / FileReader
      }
    }
  }

  // 2. Object URL path (memory-safe, doesn't duplicate file bytes into base64)
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await loadHtmlImage(objectUrl);
      return {
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => {
          try {
            URL.revokeObjectURL(objectUrl);
          } catch {
            // ignore
          }
        },
      };
    } catch {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore
      }
    }
  }

  // 3. Final fallback: FileReader data URL
  const dataUrl = await readFileAsDataUrl(file);
  const img = await loadHtmlImage(dataUrl);
  return {
    source: img,
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    cleanup: () => {
      // nothing to revoke
    },
  };
}

export interface CompressImageOptions {
  /** Starting maximum canvas edge in pixels (scales down automatically if needed). */
  targetSize: number;
  /** Minimum maximum edge allowed when shrinking to fit the byte budget. */
  minSize?: number;
  /** Maximum data URL character length allowed for the target slot. */
  maxChars: number;
  /**
   * 'scale' preserves the full natural aspect ratio with no cropping or baked bars (best default);
   * 'contain' pads into a square canvas; 'cover' center-crops into a square canvas.
   */
  fit: 'scale' | 'contain' | 'cover';
  /** Solid backing color used only when falling back from WebP to JPEG. */
  jpegBackground?: string;
}

/**
 * Draws `source` scaled down to fit within `size` using progressive halving when
 * shrinking very large images so mobile & PC downscales remain crisp.
 * With `fit: 'scale'`, the exact natural aspect ratio is preserved with zero cropping
 * and zero baked-in letterbox bars.
 */
function renderFittedCanvas(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  size: number,
  fit: 'scale' | 'contain' | 'cover'
): HTMLCanvasElement {
  // Progressive pre-downscale if the source is much larger than the target slot
  let currentSource: CanvasImageSource = source;
  let curW = srcW;
  let curH = srcH;
  const maxStep = size * 2;
  let tempCanvas: HTMLCanvasElement | null = null;

  while (curW > maxStep && curH > maxStep) {
    const nextW = Math.max(1, Math.round(curW * 0.5));
    const nextH = Math.max(1, Math.round(curH * 0.5));
    const step = document.createElement('canvas');
    step.width = nextW;
    step.height = nextH;
    const sctx = step.getContext('2d');
    if (!sctx) break;
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(currentSource, 0, 0, nextW, nextH);
    currentSource = step;
    curW = nextW;
    curH = nextH;
    tempCanvas = step;
  }

  let canvasW = size;
  let canvasH = size;
  let drawW = size;
  let drawH = size;
  let dx = 0;
  let dy = 0;

  if (fit === 'scale') {
    const scale = Math.min(1, size / Math.max(curW, curH));
    canvasW = Math.max(1, Math.round(curW * scale));
    canvasH = Math.max(1, Math.round(curH * scale));
    drawW = canvasW;
    drawH = canvasH;
    dx = 0;
    dy = 0;
  } else {
    const scale =
      fit === 'cover'
        ? Math.max(size / curW, size / curH)
        : Math.min(size / curW, size / curH);
    drawW = Math.max(1, Math.round(curW * scale));
    drawH = Math.max(1, Math.round(curH * scale));
    dx = Math.round((size - drawW) / 2);
    dy = Math.round((size - drawH) / 2);
  }

  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    if (tempCanvas) {
      tempCanvas.width = 0;
      tempCanvas.height = 0;
    }
    throw new Error('Canvas is unavailable in this browser.');
  }
  ctx.clearRect(0, 0, canvasW, canvasH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(currentSource, dx, dy, drawW, drawH);

  // Release intermediate canvas eagerly on memory-constrained mobile devices
  if (tempCanvas) {
    tempCanvas.width = 0;
    tempCanvas.height = 0;
  }
  return canvas;
}

function encodeJpegWithBg(
  canvas: HTMLCanvasElement,
  quality: number,
  bgColor: string
): string {
  const jpgCanvas = document.createElement('canvas');
  jpgCanvas.width = canvas.width;
  jpgCanvas.height = canvas.height;
  const jctx = jpgCanvas.getContext('2d');
  if (!jctx) {
    return canvas.toDataURL('image/png');
  }
  jctx.fillStyle = bgColor;
  jctx.fillRect(0, 0, canvas.width, canvas.height);
  jctx.drawImage(canvas, 0, 0);
  const url = jpgCanvas.toDataURL('image/jpeg', quality);
  jpgCanvas.width = 0;
  jpgCanvas.height = 0;
  return url;
}

/**
 * Automatically scales down any uploaded photo/file in both quality and pixel
 * dimensions until the resulting data URL fits cleanly inside `maxChars`.
 */
export async function compressImageToBudget(
  file: File,
  options: CompressImageOptions
): Promise<string> {
  const {
    targetSize,
    minSize = 32,
    maxChars,
    fit,
    jpegBackground = '#181D25',
  } = options;

  const decoded = await loadImageDrawable(file);
  try {
    const qualities = [0.84, 0.72, 0.58, 0.44, 0.32];
    const startEdge =
      fit === 'scale'
        ? Math.min(Math.round(targetSize), Math.max(decoded.width, decoded.height))
        : Math.round(targetSize);
    let size = Math.max(Math.min(minSize, startEdge), startEdge);
    let bestUrl = '';

    // 1. Try preserving transparency with WebP across descending sizes & qualities
    //    (starting crisp at targetSize, shrinking smoothly until it fits maxChars).
    for (let attempt = 0; attempt < 10; attempt++) {
      const canvas = renderFittedCanvas(
        decoded.source,
        decoded.width,
        decoded.height,
        size,
        fit
      );
      try {
        for (const q of qualities) {
          const webp = canvas.toDataURL('image/webp', q);
          if (webp.startsWith('data:image/webp')) {
            if (!bestUrl || webp.length < bestUrl.length) bestUrl = webp;
            if (webp.length <= maxChars) return webp;
          } else {
            // Browser does not support WebP encoding (e.g. older iOS Safari); skip WebP loop
            break;
          }
        }

        // Fall back to JPEG at the same size if WebP didn't fit (or isn't supported)
        for (const q of qualities) {
          const jpg = encodeJpegWithBg(canvas, q, jpegBackground);
          if (!bestUrl || jpg.length < bestUrl.length) bestUrl = jpg;
          if (jpg.length <= maxChars) return jpg;
        }
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }

      if (size <= minSize) break;
      size = Math.max(minSize, Math.round(size * 0.78));
    }

    // Return the smallest encoded result achieved (always tiny at minSize JPEG 0.32)
    return bestUrl;
  } finally {
    decoded.cleanup();
  }
}

/**
 * Scales down any uploaded image while preserving its full natural aspect ratio
 * (no cropping, no baked-in bars) for custom chess piece artwork.
 */
export async function resizeSquarePieceArt(
  file: File,
  size = 200,
  maxChars = 165_000
): Promise<string> {
  return compressImageToBudget(file, {
    targetSize: size,
    minSize: 48,
    maxChars,
    fit: 'scale',
    jpegBackground: '#141920',
  });
}
