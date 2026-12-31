import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createConfirm } from '../../src/components/code-reader/confirm.ts';
import { SUPPORTED_FORMATS } from '../../src/components/code-reader/index.ts';
import { openNativeDetector } from '../../src/components/code-reader/native-detector.ts';
import { openDetector, WAYS } from '../../src/components/code-reader/open-detector.ts';
import { openPackageDetector } from '../../src/components/code-reader/package/package-detector.ts';
import type { CodeDetector, FoundCode } from '../../src/components/code-reader/types.ts';
import {
  expectNothingLeft,
  PretendDetector,
  PretendFrame,
  PretendTime,
  pretendFrames,
  settle,
  watch,
  watchConsole,
} from './pretend-camera.ts';
import { PretendWorker, pretendBrowser } from './support/pretend-worker.ts';

const CAMERA = { kind: 'camera', attempt: 4 } as const;
const CODE: FoundCode = { text: 'SN-1', format: 'code_128' };
const ALL = ['aztec', 'code_128', 'code_39', 'data_matrix', 'ean_13', 'ean_8', 'pdf417', 'qr_code'];

beforeEach(() => {
  watch();
  watchConsole();
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  // Frames too: what is left open here the caller closes, which is the test itself.
  for (const one of open.splice(0)) one.close();
  await expectNothingLeft();
});
/** The frames a test gave, which stay its own when the reader rejects. */
const open: PretendFrame[] = [];

const frame = () => {
  const pretended = new PretendFrame();
  open.push(pretended);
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

  it('29: a format nobody asked for and an empty text are dropped, the next code counts', async () => {
    standIn(ALL, async () => [
      { rawValue: '4006381333931', format: 'upc_a' },
      { rawValue: '', format: 'qr_code' },
      { rawValue: 'SN-2', format: 'qr_code' },
    ]);
    const detector = await openNativeDetector(['ean_13', 'qr']);
    const codes = (await detector?.detect(frame().real, CAMERA)) ?? [];
    expect(codes.map(({ format }) => format)).toEqual(['qr', 'qr']);
    expect(createConfirm()(codes, 0)).toEqual({ text: 'SN-2', format: 'qr' });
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

describe('17: closing is no failure of a way', () => {
  const PICTURE = { kind: 'picture' } as const;

  it('while the first way opens: it rejects at once, and a late way is closed', async () => {
    for (const before of [false, true]) {
      const over = new AbortController();
      const added = vi.spyOn(over.signal, 'addEventListener');
      const taken = vi.spyOn(over.signal, 'removeEventListener');
      let come: (late: CodeDetector) => void = () => {};
      const second = vi.fn(async () => new PretendDetector());
      const first = () =>
        new Promise<CodeDetector>((resolve) => {
          come = resolve;
        });
      const time = new PretendTime();
      if (before) over.abort();
      const opening = openDetector(['qr'], [first, second], { time, signal: over.signal });
      const failed = vi.fn();
      opening.catch(failed);
      await settle();
      expect(failed).toHaveBeenCalledTimes(before ? 1 : 0);
      over.abort();
      expect(time.timers.size).toBe(0);
      await settle();
      expect(failed).toHaveBeenCalledTimes(1);
      const late = new PretendDetector();
      come(late);
      await settle();
      if (!before) expect(late.closed).toBe(1);
      expect(second).not.toHaveBeenCalled();
      expect(taken).toHaveBeenCalledTimes(added.mock.calls.length);
    }
  });

  it('while a frame is read by a way that does not notice: at once, and none is opened', async () => {
    const first = new PretendDetector();
    first.held = true;
    first.failsWhenClosed = false;
    const second = vi.fn(async () => new PretendDetector());
    const time = new PretendTime();
    const detector = await openDetector(['qr'], [async () => first, second], { time });
    const reading = detector.detect(frame().real, CAMERA);
    detector.close();
    expect(time.timers.size).toBe(0);
    await expect(reading).rejects.toThrow('code reader: no way of reading');
    first.answer([CODE]);
    await settle();
    expect(second).not.toHaveBeenCalled();
    expect(first.closed).toBe(1);
  });

  it('with the real ways: no worker is made, whenever it was closed', async () => {
    pretendBrowser();
    let known: (names: string[]) => void = () => {};
    let fail: (reason: Error) => void = () => {};
    vi.stubGlobal(
      'BarcodeDetector',
      class {
        static getSupportedFormats = () =>
          new Promise<string[]>((resolve) => {
            known = resolve;
          });
        detect = () =>
          new Promise((_, reject) => {
            fail = reject;
          });
      },
    );
    const over = new AbortController();
    const opening = openDetector(SUPPORTED_FORMATS, WAYS, { signal: over.signal });
    over.abort();
    await expect(opening).rejects.toThrow('code reader: no way of reading');
    known([]);
    await settle();
    expect(PretendWorker.made).toEqual([]);

    const again = openDetector(SUPPORTED_FORMATS, WAYS);
    known(ALL);
    const detector = await again;
    const reading = detector.detect(frame().real, PICTURE);
    detector.close();
    fail(new DOMException('SECRET', 'AbortError'));
    await expect(reading).rejects.toThrow('code reader: no way of reading');
    await settle();
    expect(PretendWorker.made).toEqual([]);
  });

  it('with the real ways: the worker that is only starting is ended', async () => {
    pretendBrowser();
    const over = new AbortController();
    const time = new PretendTime();
    const opening = openDetector(SUPPORTED_FORMATS, WAYS, { time, signal: over.signal });
    await settle();
    expect(PretendWorker.made).toHaveLength(1);
    over.abort();
    await expect(opening).rejects.toThrow('code reader: no way of reading');
    // It answers after all: the way is there, and nobody wants it.
    PretendWorker.made[0]?.answer(0, []);
    await settle();
    expect(PretendWorker.made[0]?.terminated).toBe(1);
  });
});

describe('19: a way that never answers', () => {
  const PICTURE = { kind: 'picture' } as const;
  let time: PretendTime;
  let first: PretendDetector;
  let second: PretendDetector;
  beforeEach(() => {
    time = new PretendTime();
    pretendFrames();
    first = new PretendDetector();
    first.held = true;
    first.failsWhenClosed = false;
    second = new PretendDetector([CODE]);
  });
  const both = () => openDetector(['qr'], [async () => first, async () => second], { time });

  it('at its opening: after 25 s the next one; it is closed when it comes', async () => {
    let come: (late: CodeDetector) => void = () => {};
    const slow = () =>
      new Promise<CodeDetector>((resolve) => {
        come = resolve;
      });
    const opened = vi.fn();
    const opening = openDetector(['qr'], [slow, async () => second], { time });
    void opening.then(opened);
    await time.pass(24_999);
    expect(opened).not.toHaveBeenCalled();
    await time.pass(1);
    expect(opened).toHaveBeenCalledTimes(1);
    come(first);
    await settle();
    expect(first.closed).toBe(1);
    expect(second.closed).toBe(0);
    expect(await (await opening).detect(frame().real, CAMERA)).toEqual([CODE]);
  });

  it('at a frame of the camera: after 4 s the next one is there for the frame after', async () => {
    const detector = await both();
    const slow = frame();
    const answered = vi.fn();
    void detector.detect(slow.real, CAMERA).then(answered);
    await time.pass(3_999);
    expect(answered).not.toHaveBeenCalled();
    await time.pass(1);
    expect(answered.mock.calls).toEqual([[[]]]);
    expect(first.closed).toBe(1);
    // The slow way may still close it: the next one never gets it.
    expect(slow.pretended.width).toBe(0);
    expect(second.frames).toEqual([]);
    first.answer([{ ...CODE, text: 'late' }]);
    const { real } = frame();
    expect(await detector.detect(real, CAMERA)).toEqual([CODE]);
    expect(second.frames).toEqual([real]);
  });

  it('at a frame of the camera with no way left: it rejects', async () => {
    const detector = await openDetector(['qr'], [async () => first], { time });
    const failed = vi.fn();
    detector.detect(frame().real, CAMERA).catch(failed);
    await time.pass(4_000);
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it('at a picture: after 12 s the next one gets a copy', async () => {
    const detector = await both();
    const slow = frame();
    const answered = vi.fn();
    void detector.detect(slow.real, PICTURE).then(answered);
    await time.pass(11_999);
    expect(answered).not.toHaveBeenCalled();
    await time.pass(1);
    expect(answered.mock.calls).toEqual([[[CODE]]]);
    expect(second.frames).toHaveLength(1);
    expect(second.frames[0]).not.toBe(slow.real);
    expect(slow.pretended.closed).toBe(1);
  });

  it('at a picture that the slow way has closed already: it rejects', async () => {
    const detector = await both();
    const slow = frame();
    const failed = vi.fn();
    detector.detect(slow.real, PICTURE).catch(failed);
    slow.real.close();
    await time.pass(12_000);
    expect(failed).toHaveBeenCalledTimes(1);
    expect(second.frames).toEqual([]);
  });

  it('at a picture, and closed while the copy is made: the copy is closed too', async () => {
    const frames = pretendFrames();
    const detector = await both();
    let bring: () => void = () => {};
    frames.wait = new Promise((resolve) => {
      bring = resolve;
    });
    const failed = vi.fn();
    detector.detect(frame().real, PICTURE).catch(failed);
    await time.pass(12_000);
    detector.close();
    bring();
    await settle();
    expect(failed).toHaveBeenCalledTimes(1);
    expect(frames.made.map((one) => one.closed)).toEqual([1]);
    expect(second.frames).toEqual([]);
  });
});
