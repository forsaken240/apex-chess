/**
 * Mobile-safe image upload helpers.
 *
 * Works reliably with iOS Safari Photos, Android Gallery/WebViews, and desktop
 * browsers—including HEIC/HEIF files, empty MIME types, and large 12-48 MP photos.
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

/**
 * Resizes and centers any uploaded image into a crisp square WebP/PNG data URL
 * suitable for custom chess piece artwork.
 */
export async function resizeSquarePieceArt(
  file: File,
  size = 256
): Promise<string> {
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('Image is too large (max 20 MB).');
  }
  const decoded = await loadImageDrawable(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');
    ctx.clearRect(0, 0, size, size);
    const scale = Math.min(size / decoded.width, size / decoded.height);
    const w = Math.max(1, Math.round(decoded.width * scale));
    const h = Math.max(1, Math.round(decoded.height * scale));
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      decoded.source,
      Math.round((size - w) / 2),
      Math.round((size - h) / 2),
      w,
      h
    );
    let url = canvas.toDataURL('image/webp', 0.86);
    if (!url.startsWith('data:image/webp') || url.length > 150000) {
      url = canvas.toDataURL('image/webp', 0.65);
    }
    if (!url.startsWith('data:image/webp') || url.length > 150000) {
      const jpgCanvas = document.createElement('canvas');
      jpgCanvas.width = size;
      jpgCanvas.height = size;
      const jctx = jpgCanvas.getContext('2d');
      if (jctx) {
        jctx.fillStyle = '#141920';
        jctx.fillRect(0, 0, size, size);
        jctx.drawImage(canvas, 0, 0);
        url = jpgCanvas.toDataURL('image/jpeg', 0.8);
        if (url.length > 165000) {
          url = jpgCanvas.toDataURL('image/jpeg', 0.64);
        }
      } else {
        url = canvas.toDataURL('image/png');
      }
    }
    return url;
  } finally {
    decoded.cleanup();
  }
}
