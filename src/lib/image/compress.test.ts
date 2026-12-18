import { describe, expect, it, vi } from 'vitest';
import {
  FLYER_MAX_BYTES,
  FLYER_MAX_INPUT_BYTES,
  FLYER_QUALITY_STEPS,
  FLYER_TARGET_BYTES,
  FlyerImageError,
  checkFlyerFile,
  compressFlyer,
  encodeWithinBudget,
  fitWithin,
  formatBytes,
} from './compress';
import type { DecodedImage, ImageCodec } from './compress';

function blobOfSize(size: number): Blob {
  return new Blob([new Uint8Array(size)], { type: 'image/webp' });
}

function fileOf(type: string, size = 1000): File {
  return new File([new Uint8Array(size)], 'flyer', { type });
}

describe('fitWithin', () => {
  it.each([
    { name: 'landscape', from: [4000, 3000], to: { width: 1600, height: 1200 } },
    { name: 'portrait', from: [3000, 4000], to: { width: 1200, height: 1600 } },
    { name: 'square', from: [2000, 2000], to: { width: 1600, height: 1600 } },
    { name: 'a very wide strip', from: [8000, 100], to: { width: 1600, height: 20 } },
    {
      name: 'a sliver that would round to zero',
      from: [100000, 10],
      to: { width: 1600, height: 1 },
    },
    { name: 'already small', from: [800, 600], to: { width: 800, height: 600 } },
    { name: 'exactly at the limit', from: [1600, 900], to: { width: 1600, height: 900 } },
    { name: 'one pixel over', from: [1601, 1601], to: { width: 1600, height: 1600 } },
  ])('$name', ({ from, to }) => {
    expect(fitWithin(from[0] ?? 0, from[1] ?? 0)).toEqual(to);
  });

  it('takes another longest side', () => {
    expect(fitWithin(1000, 500, 400)).toEqual({ width: 400, height: 200 });
  });
});

describe('checkFlyerFile', () => {
  it.each(['image/jpeg', 'image/png', 'image/webp'])('accepts %s', (type) => {
    expect(() => checkFlyerFile({ type, size: 1000 })).not.toThrow();
  });

  it('accepts a file of exactly 15 MB', () => {
    expect(() => checkFlyerFile({ type: 'image/jpeg', size: FLYER_MAX_INPUT_BYTES })).not.toThrow();
  });

  it.each(['image/gif', 'image/svg+xml', 'image/heic', 'application/pdf', ''])(
    'rejects %j',
    (type) => {
      expect(() => checkFlyerFile({ type, size: 1000 })).toThrow(
        expect.objectContaining({
          kind: 'unsupported-type',
          message: 'Use a JPEG, PNG or WebP image.',
        }),
      );
    },
  );

  it('rejects a file over 15 MB', () => {
    expect(() => checkFlyerFile({ type: 'image/png', size: FLYER_MAX_INPUT_BYTES + 1 })).toThrow(
      expect.objectContaining({
        kind: 'input-too-large',
        message: 'Use an image that is 15 MB or smaller.',
      }),
    );
  });
});

describe('encodeWithinBudget', () => {
  /** An encoder whose output size depends on the quality it is asked for. */
  function encoderBySize(sizes: Record<number, number>) {
    return vi.fn((quality: number) => Promise.resolve(blobOfSize(sizes[quality] ?? 0)));
  }

  it('stops at the first quality that fits the target', async () => {
    const encode = encoderBySize({
      0.85: 900_000,
      0.75: 500_000,
      0.65: FLYER_TARGET_BYTES + 1,
      0.55: FLYER_TARGET_BYTES,
      0.45: 100_000,
    });
    const blob = await encodeWithinBudget(encode);
    expect(blob.size).toBe(FLYER_TARGET_BYTES);
    expect(encode.mock.calls.map(([quality]) => quality)).toEqual([0.85, 0.75, 0.65, 0.55]);
  });

  it('encodes once when the best quality already fits', async () => {
    const encode = encoderBySize({ 0.85: 50_000 });
    await encodeWithinBudget(encode);
    expect(encode).toHaveBeenCalledTimes(1);
  });

  it('reports progress after each step', async () => {
    const onStep = vi.fn();
    await encodeWithinBudget(
      encoderBySize({ 0.85: 900_000, 0.75: 400_000, 0.65: 100_000 }),
      onStep,
    );
    const total = FLYER_QUALITY_STEPS.length;
    expect(onStep.mock.calls).toEqual([
      [1, total],
      [2, total],
      [3, total],
    ]);
  });

  it('keeps the smallest result when no step reaches the target but one fits the hard limit', async () => {
    const sizes: Record<number, number> = {};
    FLYER_QUALITY_STEPS.forEach((quality, index) => {
      sizes[quality] = 900_000 - index * 10_000;
    });
    const encode = encoderBySize(sizes);
    const blob = await encodeWithinBudget(encode);
    expect(encode).toHaveBeenCalledTimes(FLYER_QUALITY_STEPS.length);
    expect(blob.size).toBe(900_000 - (FLYER_QUALITY_STEPS.length - 1) * 10_000);
  });

  it('accepts a result of exactly 1 MB', async () => {
    const sizes: Record<number, number> = {};
    for (const quality of FLYER_QUALITY_STEPS) sizes[quality] = FLYER_MAX_BYTES;
    expect((await encodeWithinBudget(encoderBySize(sizes))).size).toBe(FLYER_MAX_BYTES);
  });

  it('refuses with a clear error when even the smallest result is over 1 MB', async () => {
    const sizes: Record<number, number> = {};
    for (const quality of FLYER_QUALITY_STEPS) sizes[quality] = FLYER_MAX_BYTES + 1;
    await expect(encodeWithinBudget(encoderBySize(sizes))).rejects.toMatchObject({
      name: 'FlyerImageError',
      kind: 'output-too-large',
      message: 'This image is still over 1 MB after compressing. Try a simpler or smaller image.',
    });
  });

  it('passes an encoder failure on as it is', async () => {
    const failure = new FlyerImageError('unsupported-browser', 'No WebP here.');
    await expect(encodeWithinBudget(() => Promise.reject(failure))).rejects.toBe(failure);
  });
});

describe('compressFlyer', () => {
  function fakeCodec(width: number, height: number, outputSize = 100_000) {
    const close = vi.fn();
    const image: DecodedImage = { width, height, source: {} as CanvasImageSource, close };
    const encode = vi.fn(() => Promise.resolve(blobOfSize(outputSize)));
    const decode = vi.fn(() => Promise.resolve(image));
    const prepare = vi.fn(() => encode);
    const codec: ImageCodec = { decode, prepare };
    return { codec, decode, prepare, encode, close };
  }

  it('resizes to fit 1600 px and returns the blob with its final size', async () => {
    const { codec, prepare } = fakeCodec(4000, 3000);
    const result = await compressFlyer(fileOf('image/jpeg'), { codec });
    expect(prepare).toHaveBeenCalledWith(expect.anything(), { width: 1600, height: 1200 });
    expect(result.width).toBe(1600);
    expect(result.height).toBe(1200);
    expect(result.blob.size).toBe(100_000);
  });

  it('does not enlarge a small image', async () => {
    const { codec } = fakeCodec(640, 480);
    const result = await compressFlyer(fileOf('image/png'), { codec });
    expect([result.width, result.height]).toEqual([640, 480]);
  });

  it('reports progress and releases the decoded image', async () => {
    const { codec, close } = fakeCodec(1000, 1000);
    const onProgress = vi.fn();
    await compressFlyer(fileOf('image/webp'), { codec, onProgress });
    expect(onProgress).toHaveBeenCalledWith(1, FLYER_QUALITY_STEPS.length);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('releases the decoded image when the result is too big', async () => {
    const { codec, close } = fakeCodec(1000, 1000, FLYER_MAX_BYTES + 1);
    await expect(compressFlyer(fileOf('image/png'), { codec })).rejects.toMatchObject({
      kind: 'output-too-large',
    });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('rejects an unsupported type before reading the file', async () => {
    const { codec, decode } = fakeCodec(100, 100);
    await expect(compressFlyer(fileOf('image/gif'), { codec })).rejects.toMatchObject({
      kind: 'unsupported-type',
    });
    expect(decode).not.toHaveBeenCalled();
  });

  it('rejects an oversize input before reading the file', async () => {
    const { codec, decode } = fakeCodec(100, 100);
    const huge = fileOf('image/jpeg', FLYER_MAX_INPUT_BYTES + 1);
    await expect(compressFlyer(huge, { codec })).rejects.toMatchObject({
      kind: 'input-too-large',
    });
    expect(decode).not.toHaveBeenCalled();
  });

  it('passes a decoding failure on', async () => {
    const { codec } = fakeCodec(100, 100);
    codec.decode = () => Promise.reject(new FlyerImageError('unreadable', 'Nope.'));
    await expect(compressFlyer(fileOf('image/png'), { codec })).rejects.toMatchObject({
      kind: 'unreadable',
    });
  });
});

describe('formatBytes', () => {
  it.each([
    [1, '1 KB'],
    [212 * 1024, '212 KB'],
    [1024 * 1024 - 1, '1024 KB'],
    [1.5 * 1024 * 1024, '1.5 MB'],
  ])('%d bytes is %s', (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });
});
