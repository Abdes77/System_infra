// A bounded read of a stream (docs/design/part-31.md 2.21; contract section 9). The same rule as
// the private `readLimited` of packages/server/src/workflows/hooks.ts: at most one byte past the
// limit is kept, and a larger body gives null. TS7E's receiving route reads its request with it
// before `verifyEnvelope`; `sendEnvelope` reads the answer with it.

/** The body's bytes, reading at most one byte past `maxBytes`; null when it is larger. */
export async function readLimited(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<Uint8Array | null> {
  if (body === null) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const kept = value.subarray(0, maxBytes + 1 - size);
    chunks.push(kept);
    size += kept.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}
