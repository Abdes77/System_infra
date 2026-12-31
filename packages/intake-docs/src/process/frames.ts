// The frames between the reading process and its caller: two numbers of 32 bits (big end first),
// the length of a JSON head and of the raw bytes behind it, then both. JSON and nothing else is
// decoded of what a process sent that read hostile bytes. Both lengths are looked at before
// anything of the frame is kept or decoded.

/** Bytes of a frame's JSON head. */
export const MAX_HEAD = 1_048_576;
const PREFIX = 8;

export interface Frame {
  head: unknown;
  bytes: Uint8Array;
}

/** What came is no frame, or one over its size (`answer`: all frames since `reset` together). */
export class FrameError extends Error {
  readonly over: 'frame' | 'answer' | null;
  constructor(message: string, over: 'frame' | 'answer' | null = null) {
    super(message);
    this.over = over;
  }
}

/** A frame in pieces to be sent in their order; `bytes` is not copied. */
export function writeFrame(head: object, bytes?: Uint8Array): Uint8Array[] {
  const text = new TextEncoder().encode(JSON.stringify(head));
  if (text.length > MAX_HEAD) throw new RangeError('the head of a frame is too long');
  const first = new Uint8Array(PREFIX + text.length);
  const lengths = new DataView(first.buffer);
  lengths.setUint32(0, text.length);
  lengths.setUint32(4, bytes?.length ?? 0);
  first.set(text, PREFIX);
  return bytes?.length ? [first, bytes] : [first];
}

/** Takes bytes in any pieces and gives the frames in them, one at a time. */
export class FrameReader {
  readonly #maxBytes: number;
  readonly #maxAnswer: number;
  #chunks: Uint8Array[] = [];
  #held = 0;
  #total = 0;
  #lengths: { head: number; bytes: number } | null = null;

  /** `maxBytes`: raw bytes behind one head. `maxAnswer`: all frames since the last `reset`. */
  constructor(maxBytes: number, maxAnswer: number) {
    this.#maxBytes = maxBytes;
    this.#maxAnswer = maxAnswer;
  }

  push(chunk: Uint8Array): void {
    if (chunk.length === 0) return;
    this.#chunks.push(chunk);
    this.#held += chunk.length;
  }

  /** The next whole frame; null until more bytes come. Throws a `FrameError`. */
  next(): Frame | null {
    if (this.#lengths === null) {
      if (this.#held < PREFIX) return null;
      const prefix = this.#take(PREFIX);
      const view = new DataView(prefix.buffer);
      const lengths = { head: view.getUint32(0), bytes: view.getUint32(4) };
      if (lengths.head > MAX_HEAD || lengths.bytes > this.#maxBytes) {
        throw new FrameError('a frame is too long', 'frame');
      }
      this.#total += PREFIX + lengths.head + lengths.bytes;
      if (this.#total > this.#maxAnswer) throw new FrameError('the answer is too long', 'answer');
      this.#lengths = lengths;
    }
    const { head, bytes } = this.#lengths;
    if (this.#held < head + bytes) return null;
    this.#lengths = null;
    const text = this.#take(head);
    const raw = this.#take(bytes);
    try {
      return {
        head: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(text)),
        bytes: raw,
      };
    } catch {
      throw new FrameError('the head of a frame is not JSON');
    }
  }

  /** Nothing is waiting, not even a part of a frame. */
  get empty(): boolean {
    return this.#held === 0 && this.#lengths === null;
  }

  /** Begins to count a new answer. */
  reset(): void {
    this.#total = 0;
  }

  /** The first `length` bytes, copied into an array of their own. */
  #take(length: number): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(length);
    let at = 0;
    let used = 0;
    while (at < length) {
      const chunk = this.#chunks[used] as Uint8Array;
      const piece = chunk.subarray(0, length - at);
      out.set(piece, at);
      at += piece.length;
      if (piece.length === chunk.length) used++;
      else this.#chunks[used] = chunk.subarray(piece.length);
    }
    this.#chunks.splice(0, used);
    this.#held -= length;
    return out;
  }
}
