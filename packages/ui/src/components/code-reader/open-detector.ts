// The ways of reading, one after the other. A way that is there can still fail at its first frame
// (Chrome without its shape detection service): that is a problem of the way, not "no code".
import { openNativeDetector } from './native-detector.ts';
import { openPackageDetector } from './package/package-detector.ts';
import type { CodeDetector, CodeFormat, OpenDetector } from './types.ts';

/** In the order they are tried. */
export const WAYS: readonly OpenDetector[] = [openNativeDetector, openPackageDetector];

/**
 * Opens the first way that works. When its `detect` rejects, the next way gets the same frame; when
 * none is left, `detect` rejects and the caller still has the frame. One `detect` at a time.
 */
export async function openDetector(
  formats: readonly CodeFormat[],
  ways: readonly OpenDetector[] = WAYS,
): Promise<CodeDetector> {
  let next = 0;
  let closed = false;

  /** Null when no way is left. */
  async function openNext(): Promise<CodeDetector | null> {
    while (next < ways.length && !closed) {
      try {
        const detector = await ways[next++]?.(formats);
        if (detector) return detector;
      } catch {
        // It is there and failed: the next one.
      }
    }
    return null;
  }

  let current = await openNext();
  if (!current) throw noWay();
  return {
    async detect(frame, options) {
      while (current && !closed) {
        const used = current;
        try {
          return await used.detect(frame, options);
        } catch {
          // The next way gets the frame, unless this one was closed under its hands.
        }
        if (closed) break;
        current = null;
        used.close();
        const opened = await openNext();
        // Closed while the next way was opening: nobody else has a hold of it.
        if (closed) opened?.close();
        else current = opened;
      }
      throw noWay();
    },
    close() {
      closed = true;
      current?.close();
      current = null;
    },
  };
}

const noWay = () => new Error('code reader: no way of reading');
