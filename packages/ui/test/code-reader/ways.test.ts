import { afterEach, describe, expect, it, vi } from 'vitest';
import { SUPPORTED_FORMATS } from '../../src/components/code-reader/index.ts';
import { openNativeDetector } from '../../src/components/code-reader/native-detector.ts';
import { openDetector, WAYS } from '../../src/components/code-reader/open-detector.ts';
import { openPackageDetector } from '../../src/components/code-reader/package/package-detector.ts';
import type { CodeDetector, FoundCode } from '../../src/components/code-reader/types.ts';
import { PretendDetector, PretendFrame, settle } from './pretend-camera.ts';

const CAMERA = { kind: 'camera', attempt: 4 } as const;
const CODE: FoundCode = { text: 'SN-1', format: 'code_128' };
const ALL = ['aztec', 'code_128', 'code_39', 'data_matrix', 'ean_13', 'ean_8', 'pdf417', 'qr_code'];

afterEach(() => vi.unstubAllGlobals());

const frame = () => {
  const pretended = new PretendFrame();
  return { pretended, real: pretended as unknown as ImageBitmap };
};

function standIn(known: string[], detect: () => Promise<{ rawValue: string; format: string }[]>) {
  const asked: unknown[] = [];
  vi.stubGlobal(
    'BarcodeDetector',
    class {
      static getSupportedFormats = async () => known;
      detect = detect;
      constructor(options: unknown) {
        asked.push(options);
      }
    },
  );
  return asked;
}

describe('the reader of the browser', () => {
  it('is not there where the browser has none', async () => {
    expect(await openNativeDetector(SUPPORTED_FORMATS)).toBeNull();
  });

  it('is asked for the wanted formats by its own names, and closes the frame', async () => {
    const asked = standIn(ALL, async () => [
      { rawValue: 'A\u001DB', format: 'qr_code' },
      { rawValue: 'unasked', format: 'aztec' },
      { rawValue: '123', format: 'pdf417' },
    ]);
    const detector = await openNativeDetector(SUPPORTED_FORMATS);
    expect(asked).toEqual([
      {
        formats: ['qr_code', 'data_matrix', 'code_128', 'code_39', 'ean_13', 'ean_8', 'pdf417'],
      },
    ]);
    const { pretended, real } = frame();
    expect(await detector?.detect(real, CAMERA)).toEqual([
      { text: 'A\u001DB', format: 'qr' },
      { text: '123', format: 'pdf417' },
    ]);
    expect(pretended.closed).toBe(1);
  });

  it('is passed over when one wanted format is missing', async () => {
    standIn(
      ALL.filter((name) => name !== 'pdf417'),
      async () => [],
    );
    expect(await openNativeDetector(SUPPORTED_FORMATS)).toBeNull();
    expect(await openNativeDetector(['qr', 'ean_13'])).not.toBeNull();
  });

  it('leaves the frame open when it fails', async () => {
    standIn(ALL, () => Promise.reject(new DOMException('SECRET', 'NotSupportedError')));
    const detector = await openNativeDetector(['qr']);
    const { pretended, real } = frame();
    await expect(detector?.detect(real, CAMERA)).rejects.toThrow();
    expect(pretended.closed).toBe(0);
  });
});

describe('one way after the other', () => {
  it('has the reader of the browser first and the package after it', async () => {
    expect(WAYS).toEqual([openNativeDetector, openPackageDetector]);
  });

  it('passes over a way that is not there and one that fails at opening', async () => {
    const second = new PretendDetector([CODE]);
    const third = vi.fn(async () => new PretendDetector());
    const detector = await openDetector(
      ['qr'],
      [async () => null, () => Promise.reject(new Error('SECRET')), async () => second, third],
    );
    const { real } = frame();
    expect(await detector.detect(real, CAMERA)).toEqual([CODE]);
    expect(third).not.toHaveBeenCalled();
    detector.close();
    detector.close();
    expect(second.closed).toBe(1);
  });

  it('gives the same frame to the next way when one fails at reading, and stays there', async () => {
    const first = new PretendDetector(new Error('SECRET'));
    const second = new PretendDetector([CODE], [CODE]);
    const opened = vi.fn(async () => second);
    const detector = await openDetector(['code_128'], [async () => first, opened]);
    expect(opened).not.toHaveBeenCalled();
    const { pretended, real } = frame();
    expect(await detector.detect(real, CAMERA)).toEqual([CODE]);
    expect(opened).toHaveBeenCalledWith(['code_128']);
    expect(first.closed).toBe(1);
    expect(second.frames).toEqual([real]);
    expect(second.options).toEqual([CAMERA]);
    expect(pretended.closed).toBe(1);
    await detector.detect(frame().real, CAMERA);
    expect(first.frames).toHaveLength(1);
    expect(second.frames).toHaveLength(2);
  });

  it('rejects when no way is left, without a word of the reader', async () => {
    await expect(openDetector(['qr'], [async () => null])).rejects.toThrow(
      'code reader: no way of reading',
    );
    const detector = await openDetector(
      ['qr'],
      [
        async () => new PretendDetector(new Error('SECRET')),
        async () => new PretendDetector(new Error('SECRET')),
      ],
    );
    const { pretended, real } = frame();
    await expect(detector.detect(real, CAMERA)).rejects.toThrow('code reader: no way of reading');
    // The caller still has the frame.
    expect(pretended.closed).toBe(0);
    await expect(detector.detect(real, CAMERA)).rejects.toThrow();
  });

  it('opens nothing more once it is closed, and closes a way that comes too late', async () => {
    let fail: (error: Error) => void = () => {};
    const first: CodeDetector = {
      detect: () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
      close: vi.fn(),
    };
    const second = vi.fn(async () => new PretendDetector());
    let detector = await openDetector(['qr'], [async () => first, second]);
    let reading = detector.detect(frame().real, CAMERA);
    detector.close();
    fail(new Error('closed'));
    await expect(reading).rejects.toThrow();
    expect(second).not.toHaveBeenCalled();
    expect(first.close).toHaveBeenCalledTimes(1);

    let give: (reader: CodeDetector) => void = () => {};
    const late = new PretendDetector([CODE]);
    detector = await openDetector(
      ['qr'],
      [
        async () => new PretendDetector(new Error('SECRET')),
        () =>
          new Promise((resolve) => {
            give = resolve;
          }),
      ],
    );
    reading = detector.detect(frame().real, CAMERA);
    await settle();
    detector.close();
    give(late);
    await expect(reading).rejects.toThrow();
    expect(late.closed).toBe(1);
    expect(late.frames).toHaveLength(0);
  });
});
