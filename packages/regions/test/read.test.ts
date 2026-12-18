// @vitest-environment node
// readLimited (contract section 9): at most one byte past the limit, null when larger.
import { describe, expect, it } from 'vitest';
import { readLimited } from '../src/index.ts';

const stream = (...chunks: number[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const n of chunks) controller.enqueue(new Uint8Array(n).fill(97));
      controller.close();
    },
  });

describe('readLimited', () => {
  it('returns exactly the limit', async () => {
    const bytes = await readLimited(stream(4, 6), 10);
    expect(bytes?.byteLength).toBe(10);
  });

  it('returns null one byte over, and cancels the reader', async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(6));
      },
      cancel() {
        cancelled = true;
      },
    });
    expect(await readLimited(body, 10)).toBeNull();
    expect(cancelled).toBe(true);
    expect(await readLimited(stream(11), 10)).toBeNull();
  });

  it('gives empty bytes for no body and for an empty stream', async () => {
    expect((await readLimited(null, 10))?.byteLength).toBe(0);
    expect((await readLimited(stream(), 10))?.byteLength).toBe(0);
  });
});
