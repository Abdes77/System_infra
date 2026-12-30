import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SUPPORTED_FORMATS } from '../../src/components/code-reader/formats.ts';
import { openDetector } from '../../src/components/code-reader/open-detector.ts';
import { openPackageDetector } from '../../src/components/code-reader/package/package-detector.ts';
import type {
  CodeDetector,
  CodeFormat,
  FoundCode,
} from '../../src/components/code-reader/types.ts';
import { settle } from './pretend-camera.ts';
import { drawCode } from './support/pictures.ts';
import {
  PretendBitmap,
  type PretendBitmaps,
  PretendCanvas,
  PretendWorker,
  plainPixels,
  pretendBrowser,
  WorkingWorker,
} from './support/pretend-worker.ts';

const QR: FoundCode = { text: 'SN-1', format: 'qr' };
const CAMERA = { kind: 'camera', attempt: 0 } as const;

let bitmaps: PretendBitmaps;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  bitmaps = pretendBrowser();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const frame = () => new PretendBitmap(plainPixels());
const only = (): PretendWorker => {
  const [worker] = PretendWorker.made;
  if (!worker || PretendWorker.made.length !== 1) throw new Error('Not one worker');
  return worker;
};

async function open(formats = SUPPORTED_FORMATS): Promise<CodeDetector> {
  const opening = openPackageDetector(formats);
  await settle();
  only().answer(0, []);
  const detector = await opening;
  if (!detector) throw new Error('It did not open');
  return detector;
}

/** What became of a promise, without waiting for it. */
function fateOf(promise: Promise<unknown>) {
  const fate = { is: 'open' as 'open' | 'resolved' | 'rejected', reason: '' };
  promise.then(
    () => {
      fate.is = 'resolved';
    },
    (reason: unknown) => {
      fate.is = 'rejected';
      fate.reason = String(reason);
    },
  );
  return fate;
}

describe('opening', () => {
  it('makes a module worker from a file and is open when it answers', async () => {
    const opening = openPackageDetector(['qr', 'ean_8']);
    const fate = fateOf(opening);
    await settle();
    expect(only().url).toMatch(/\/package\/worker\.ts/);
    expect(only().url).not.toMatch(/^(?:blob|data):/);
    expect(only().options).toEqual({ type: 'module' });
    expect(only().asked).toEqual([
      { question: { id: expect.any(Number), formats: ['qr', 'ean_8'] }, frame: null },
    ]);
    expect(fate.is).toBe('open');
    only().answer(0, []);
    expect(await opening).not.toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves out a format the package does not read; with none left it is not there', async () => {
    const unknown = 'aztec' as CodeFormat;
    await open([unknown, 'qr']);
    expect(only().asked[0]?.question).toMatchObject({ formats: ['qr'] });
    PretendWorker.made = [];
    expect(await openPackageDetector([unknown])).toBeNull();
    expect(await openPackageDetector([])).toBeNull();
    expect(PretendWorker.made).toEqual([]);
  });

  it.each(['Worker', 'OffscreenCanvas'])('is not there without %s', async (name) => {
    vi.stubGlobal(name, undefined);
    expect(await openPackageDetector(SUPPORTED_FORMATS)).toBeNull();
    expect(PretendWorker.made).toEqual([]);
  });

  it('rejects after 20 s without an answer and ends the worker', async () => {
    const fate = fateOf(openPackageDetector(SUPPORTED_FORMATS));
    await vi.advanceTimersByTimeAsync(19_999);
    expect(fate.is).toBe('open');
    await vi.advanceTimersByTimeAsync(1);
    expect(fate.is).toBe('rejected');
    expect(only().terminated).toBe(1);
  });

  it('rejects when the file does not load, and says nothing on the page', async () => {
    const fate = fateOf(openPackageDetector(SUPPORTED_FORMATS));
    await settle();
    expect(only().fail()).toBe(true);
    await settle();
    expect(fate.is).toBe('rejected');
    expect(fate.reason).not.toContain('SECRET');
    expect(only().terminated).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects and ends the worker when it answers that it failed or cannot be asked', async () => {
    const fate = fateOf(openPackageDetector(SUPPORTED_FORMATS));
    await settle();
    only().say({ id: only().idOf(0), failed: true });
    await settle();
    expect(fate.is).toBe('rejected');
    expect(only().terminated).toBe(1);

    PretendWorker.made = [];
    vi.stubGlobal(
      'Worker',
      class extends PretendWorker {
        override refuse = true;
      },
    );
    const second = fateOf(openPackageDetector(SUPPORTED_FORMATS));
    await settle();
    expect(second.is).toBe('rejected');
    expect(only().terminated).toBe(1);
  });
});

describe('reading', () => {
  it('sends a copy and closes the frame when the answer comes', async () => {
    const detector = await open();
    const original = frame();
    const reading = detector.detect(original.real(), { kind: 'camera', attempt: 7 });
    await settle();
    expect(only().asked[1]?.question).toMatchObject({ options: { kind: 'camera', attempt: 7 } });
    expect(bitmaps.calls).toEqual([{ source: original, options: undefined }]);
    expect(bitmaps.made[0]?.ended).toBe('handed over');
    expect(original.width).toBe(8);
    only().answer(1, [QR]);
    expect(await reading).toEqual([QR]);
    expect(original.ended).toBe('closed');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives two answers in the wrong order to their own questions, and drops old ones', async () => {
    const detector = await open();
    const [first, second] = [frame(), frame()];
    const one = detector.detect(first.real(), CAMERA);
    const two = detector.detect(second.real(), CAMERA);
    const fate = fateOf(one);
    await settle();
    const ids = [0, 1, 2].map((at) => only().idOf(at));
    expect(new Set(ids).size).toBe(3);
    // Unknown, and the opening once more.
    only().say({ id: 99, codes: [QR] });
    only().say({ id: only().idOf(0), codes: [QR] });
    only().answer(2, [{ ...QR, text: 'second' }]);
    expect(await two).toEqual([{ ...QR, text: 'second' }]);
    expect(fate.is).toBe('open');
    only().answer(2, [{ ...QR, text: 'old' }]);
    await settle();
    expect(fate.is).toBe('open');
    only().answer(1, [{ ...QR, text: 'first' }]);
    expect(await one).toEqual([{ ...QR, text: 'first' }]);
  });

  it.each([
    ['a frame of the camera', CAMERA, 3_000],
    ['a picture', { kind: 'picture' } as const, 10_000],
  ])('gives up on %s when the worker never answers', async (_what, options, limit) => {
    const detector = await open();
    const original = frame();
    const fate = fateOf(detector.detect(original.real(), options));
    await vi.advanceTimersByTimeAsync(limit - 1);
    expect(fate.is).toBe('open');
    expect(only().terminated).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(fate.is).toBe('rejected');
    expect(only().terminated).toBe(1);
    expect(original.width).toBe(8);

    // The next one does not wait and does not ask.
    const copies = bitmaps.calls.length;
    const next = fateOf(detector.detect(frame().real(), options));
    await settle();
    expect(next.is).toBe('rejected');
    expect(bitmaps.calls).toHaveLength(copies);
    expect(only().asked).toHaveLength(2);
  });

  it('every open question rejects when one of them is given up', async () => {
    const detector = await open();
    const camera = fateOf(detector.detect(frame().real(), CAMERA));
    const picture = fateOf(detector.detect(frame().real(), { kind: 'picture' }));
    await vi.advanceTimersByTimeAsync(3_000);
    expect([camera.is, picture.is]).toEqual(['rejected', 'rejected']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up on a copy that is never made, and closes it when it comes late', async () => {
    const detector = await open();
    let release = () => {};
    bitmaps.wait = new Promise((resolve) => {
      release = resolve;
    });
    const fate = fateOf(detector.detect(frame().real(), CAMERA));
    await vi.advanceTimersByTimeAsync(3_000);
    expect(fate.is).toBe('rejected');
    release();
    await settle();
    expect(bitmaps.made).toHaveLength(1);
    expect(bitmaps.allEnded()).toBe(true);
    expect(only().asked).toHaveLength(1);
  });

  it.each(['error', 'messageerror'])('ends at an %s of the worker that lives on', async (type) => {
    const detector = await open();
    const original = frame();
    const fate = fateOf(detector.detect(original.real(), CAMERA));
    await settle();
    if (type === 'error') expect(only().fail()).toBe(true);
    else only().dispatchEvent(new MessageEvent(type));
    await settle();
    expect(fate.is).toBe('rejected');
    expect(fate.reason).not.toContain('SECRET');
    expect(only().terminated).toBe(1);
    expect(original.width).toBe(8);
    const next = fateOf(detector.detect(frame().real(), CAMERA));
    await settle();
    expect(next.is).toBe('rejected');
  });

  it('rejects when the worker answers that it failed, and leaves the frame open', async () => {
    const detector = await open();
    const original = frame();
    const fate = fateOf(detector.detect(original.real(), CAMERA));
    await settle();
    only().say({ id: only().idOf(1), failed: true });
    await settle();
    expect(fate.is).toBe('rejected');
    expect(original.width).toBe(8);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects, never throws, when the copy or the message cannot be made', async () => {
    const detector = await open();
    for (const what of ['copy', 'message', 'copy at once'] as const) {
      const original = frame();
      bitmaps.refuse = what === 'copy';
      only().refuse = what === 'message';
      if (what === 'copy at once') {
        vi.stubGlobal('createImageBitmap', () => {
          throw new Error('SECRET');
        });
      }
      const fate = fateOf(detector.detect(original.real(), CAMERA));
      await settle();
      expect(fate.is, what).toBe('rejected');
      expect(fate.reason, what).not.toContain('SECRET');
      expect(original.width, what).toBe(8);
      expect(bitmaps.allEnded(), what).toBe(true);
    }
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('closing', () => {
  it('while reading: the question rejects, the worker is ended, the frame stays', async () => {
    const detector = await open();
    const original = frame();
    const fate = fateOf(detector.detect(original.real(), CAMERA));
    await settle();
    detector.close();
    await settle();
    expect(fate.is).toBe('rejected');
    expect(only().terminated).toBe(1);
    expect(original.width).toBe(8);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('while the copy is made: nothing is sent and the copy is closed', async () => {
    const detector = await open();
    const fate = fateOf(detector.detect(frame().real(), CAMERA));
    detector.close();
    await settle();
    expect(fate.is).toBe('rejected');
    expect(only().asked).toHaveLength(1);
    expect(bitmaps.allEnded()).toBe(true);
  });

  it('twice, and after a failure', async () => {
    const detector = await open();
    detector.close();
    expect(() => detector.close()).not.toThrow();
    expect(only().terminated).toBe(1);
    PretendWorker.made = [];
    const failed = await open();
    only().fail();
    expect(() => failed.close()).not.toThrow();
    expect(only().terminated).toBe(1);
  });
});

describe('with the real work behind it', () => {
  it('the next way still reads the frame when the worker dies', async () => {
    const opening = openDetector(
      ['qr'],
      [
        openPackageDetector,
        async () => ({
          async detect(given) {
            expect(given.width).toBeGreaterThan(0);
            (given as unknown as PretendBitmap).use();
            given.close();
            return [QR];
          },
          close() {},
        }),
      ],
    );
    await settle();
    only().answer(0, []);
    const detector = await opening;
    const original = frame();
    const reading = detector.detect(original.real(), CAMERA);
    await settle();
    only().fail();
    expect(await reading).toEqual([QR]);
    expect(original.ended).toBe('closed');
  });

  it('reads a frame, closes every copy and makes one canvas for 100 frames', async () => {
    bitmaps = pretendBrowser(WorkingWorker);
    const detector = await openPackageDetector(['qr']);
    const pixels = drawCode({
      format: 'qr',
      text: 'SN-1',
      module: 3,
      seed: 3,
      width: 100,
      height: 90,
    });
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const original = new PretendBitmap(pixels);
      expect(await detector?.detect(original.real(), { kind: 'camera', attempt })).toEqual([QR]);
      expect(original.ended).toBe('closed');
    }
    expect(PretendCanvas.made).toHaveLength(1);
    expect(bitmaps.made).toHaveLength(100);
    expect(bitmaps.allEnded()).toBe(true);
    const there = only().asked.flatMap(({ frame }) => (frame ? [frame] : []));
    expect(there).toHaveLength(100);
    expect(there.every((copy) => copy.ended === 'closed')).toBe(true);
    detector?.close();
  });
});
