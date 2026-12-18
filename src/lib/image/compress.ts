/**
 * Flyers are resized and compressed in the browser before upload, because Supabase image
 * transformations are not on the free plan. Canvas APIs only; no image library.
 */

/** The longest side of a stored flyer, in pixels. */
export const FLYER_MAX_SIDE = 1600;
/** Quality is stepped down until the file is this small or the steps run out. */
export const FLYER_TARGET_BYTES = 300 * 1024;
/** Hard stop. The `flyers` bucket refuses anything bigger. */
export const FLYER_MAX_BYTES = 1024 * 1024;
/** The biggest file a person may pick. */
export const FLYER_MAX_INPUT_BYTES = 15 * 1024 * 1024;
export const FLYER_INPUT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** WebP quality, best first. */
export const FLYER_QUALITY_STEPS = [0.85, 0.75, 0.65, 0.55, 0.45, 0.35, 0.25, 0.15] as const;

export type FlyerImageErrorKind =
  | 'unsupported-type'
  | 'input-too-large'
  | 'unreadable'
  | 'unsupported-browser'
  | 'output-too-large';

/** A picture that cannot become a flyer. The message is written for the person who picked it. */
export class FlyerImageError extends Error {
  readonly kind: FlyerImageErrorKind;

  constructor(kind: FlyerImageErrorKind, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'FlyerImageError';
    this.kind = kind;
  }
}

export interface Size {
  width: number;
  height: number;
}

/** The size that fits the longest side within `maxSide`, keeping the aspect ratio. Never enlarges. */
export function fitWithin(width: number, height: number, maxSide: number = FLYER_MAX_SIDE): Size {
  const longest = Math.max(width, height);
  if (longest <= maxSide) return { width, height };
  const scale = maxSide / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function isInputType(type: string): boolean {
  return FLYER_INPUT_TYPES.some((allowed) => allowed === type);
}

/** Rejects a file that is not a JPEG, PNG or WebP, or is over 15 MB. */
export function checkFlyerFile(file: { type: string; size: number }): void {
  if (!isInputType(file.type)) {
    throw new FlyerImageError('unsupported-type', 'Use a JPEG, PNG or WebP image.');
  }
  if (file.size > FLYER_MAX_INPUT_BYTES) {
    throw new FlyerImageError('input-too-large', 'Use an image that is 15 MB or smaller.');
  }
}

/**
 * Encodes at each quality in turn and stops at the first result within the target. If none gets
 * there, the smallest one is used as long as the bucket accepts it; otherwise the picture is
 * refused. `onStep` reports progress as (steps done, steps at most).
 */
export async function encodeWithinBudget(
  encode: (quality: number) => Promise<Blob>,
  onStep?: (done: number, total: number) => void,
  steps: readonly number[] = FLYER_QUALITY_STEPS,
): Promise<Blob> {
  let smallest: Blob | null = null;
  for (const [index, quality] of steps.entries()) {
    const blob = await encode(quality);
    onStep?.(index + 1, steps.length);
    if (smallest === null || blob.size < smallest.size) smallest = blob;
    if (blob.size <= FLYER_TARGET_BYTES) return blob;
  }
  if (smallest === null || smallest.size > FLYER_MAX_BYTES) {
    throw new FlyerImageError(
      'output-too-large',
      'This image is still over 1 MB after compressing. Try a simpler or smaller image.',
    );
  }
  return smallest;
}

/** A decoded picture with its orientation already applied. */
export interface DecodedImage extends Size {
  close: () => void;
  source: CanvasImageSource;
}

/** The browser-specific half of compressing, kept apart so the rest can be tested without a canvas. */
export interface ImageCodec {
  decode: (file: Blob) => Promise<DecodedImage>;
  /** Draws the picture at this size and returns an encoder that takes a quality. */
  prepare: (image: DecodedImage, size: Size) => (quality: number) => Promise<Blob>;
}

export const browserCodec: ImageCodec = {
  async decode(file) {
    if (typeof createImageBitmap !== 'function') {
      throw new FlyerImageError(
        'unsupported-browser',
        "This browser can't prepare images. Try another browser.",
      );
    }
    try {
      // The orientation stored in the file's EXIF data is applied here, so photos are not sideways.
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        width: bitmap.width,
        height: bitmap.height,
        source: bitmap,
        close: () => bitmap.close(),
      };
    } catch (error) {
      throw new FlyerImageError('unreadable', "Couldn't read this image. Try another one.", {
        cause: error,
      });
    }
  },

  prepare(image, size) {
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new FlyerImageError(
        'unsupported-browser',
        "This browser can't prepare images. Try another browser.",
      );
    }
    context.imageSmoothingQuality = 'high';
    context.drawImage(image.source, 0, 0, size.width, size.height);

    return (quality) =>
      new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (blob) => {
            // A browser that cannot write WebP quietly returns a PNG instead.
            if (blob?.type === 'image/webp') resolve(blob);
            else {
              reject(
                new FlyerImageError(
                  'unsupported-browser',
                  "This browser can't save WebP images. Try another browser.",
                ),
              );
            }
          },
          'image/webp',
          quality,
        );
      });
  },
};

export interface CompressedFlyer extends Size {
  blob: Blob;
}

export interface CompressOptions {
  /** (steps done, steps at most) while the quality steps down. */
  onProgress?: (done: number, total: number) => void;
  codec?: ImageCodec;
}

/**
 * Turns a picked file into a WebP flyer: at most 1600 px on the longest side, 300 KB where it can
 * be, never over 1 MB. Redrawing on a canvas drops EXIF and every other kind of metadata.
 */
export async function compressFlyer(
  file: File,
  { onProgress, codec = browserCodec }: CompressOptions = {},
): Promise<CompressedFlyer> {
  checkFlyerFile(file);
  const image = await codec.decode(file);
  try {
    const size = fitWithin(image.width, image.height);
    const blob = await encodeWithinBudget(codec.prepare(image, size), onProgress);
    return { blob, ...size };
  } finally {
    image.close();
  }
}

/** "212 KB", "1.2 MB": the size as shown to people. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
