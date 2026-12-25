// The ways of reading, one after the other. A way that is there can still fail at its first frame
// (Chrome without its shape detection service), or never answer at all: that is a problem of the
// way, not "no code".
import { type CameraTime, TIME } from './camera.ts';
import { openNativeDetector } from './native-detector.ts';
import { openPackageDetector } from './package/package-detector.ts';
import type { CodeDetector, CodeFormat, OpenDetector } from './types.ts';

/** In the order they are tried. */
export const WAYS: readonly OpenDetector[] = [openNativeDetector, openPackageDetector];

// Chosen, not measured: how long a way may take before the next one is tried. Longer than what the
// package allows itself (`package-detector.ts`), which knows better when it is lost.
const OPENING_MS = 25_000;
const FRAME_MS = 4_000;
const PICTURE_MS = 12_000;

export interface OpeningOptions {
  time?: CameraTime;
  /** Gives up the opening: nobody has a hold of a way that is only being opened. */
  signal?: AbortSignal;
}

/**
 * Opens the first way that works. When its `detect` rejects, the next way gets the same frame; when
 * none is left, `detect` rejects and the caller still has the frame. One `detect` at a time.
 *
 * A way that did not answer in time may still close its frame later. So the next one gets a copy
 * of a picture, and of the camera only the frame after it: this one is answered with no code.
 */
export async function openDetector(
  formats: readonly CodeFormat[],
  ways: readonly OpenDetector[] = WAYS,
  { time = TIME, signal }: OpeningOptions = {},
): Promise<CodeDetector> {
  let next = 0;
  let current: CodeDetector | null = null;
  let closed = false;
  /** Ends the waiting for a way, if there is one. */
  const waiting = new Set<() => void>();

  function close() {
    closed = true;
    current?.close();
    current = null;
    for (const giveUp of [...waiting]) giveUp();
  }

  /** What a way answers, or 'late'. Rejects when the way does, and at once when all is closed. */
  function inTime<T>(work: Promise<T>, limit: number): Promise<T | 'late'> {
    return new Promise((resolve, reject) => {
      const done = () => {
        drop();
        waiting.delete(giveUp);
      };
      const giveUp = () => {
        done();
        reject(noWay());
      };
      const drop = time.after(limit, () => {
        done();
        resolve('late');
      });
      waiting.add(giveUp);
      work.finally(done).then(resolve, reject);
    });
  }

  /** Makes the next way that works the current one; none when no way is left. */
  async function openNext() {
    while (!current && !closed) {
      const way = ways[next];
      if (!way) return;
      next += 1;
      // Inside a promise: a way that throws at once has failed like any other.
      const opening = new Promise<CodeDetector | null>((answer) => answer(way(formats)));
      const opened = await inTime(opening, OPENING_MS).catch(() => null);
      if (closed || opened === 'late') {
        // It may still come, and nobody else has a hold of it.
        opening.then((late) => late?.close()).catch(() => {});
      } else current = opened;
    }
  }

  signal?.addEventListener('abort', close);
  if (signal?.aborted) close();
  await openNext();
  signal?.removeEventListener('abort', close);
  if (!current) throw noWay();

  return {
    async detect(frame, options) {
      const isCamera = options.kind === 'camera';
      const copies: ImageBitmap[] = [];
      let given = frame;
      try {
        while (current && !closed) {
          const used: CodeDetector = current;
          let late = false;
          try {
            const codes = await inTime(
              used.detect(given, options),
              isCamera ? FRAME_MS : PICTURE_MS,
            );
            if (codes !== 'late') {
              // The way closed what it was given.
              if (given !== frame) frame.close();
              return codes;
            }
            late = true;
          } catch {
            // The next way gets the frame, unless this one was closed under its hands.
          }
          if (closed) break;
          current = null;
          used.close();
          if (late && isCamera) frame.close();
          if (late && !isCamera) {
            const copy = await createImageBitmap(given).catch(() => null);
            // The slow way has closed it already: there is nothing left to read.
            if (!copy) break;
            copies.push(copy);
            given = copy;
          }
          await openNext();
          if (late && isCamera && current) return [];
        }
        throw noWay();
      } finally {
        for (const copy of copies) copy.close();
      }
    },
    close,
  };
}

const noWay = () => new Error('code reader: no way of reading');
