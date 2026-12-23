// What a sound is (track TAS3, autobuild/SPEC.md Q46.72): its kind and its length, read from the
// bytes; what the caller says about them is never asked. `file-type` names the container and
// `music-metadata` (both MIT) finds the tracks and the length, measuring a recording whose header
// has none.
//
// A length a header claims can be a lie. Compressed sound with more bytes than its claimed seconds
// can hold is refused here; the rest shows when the provider measures the sound.
//
// The parser works in memory without a pause, and some made-up files of the allowed size keep it
// busy for several seconds. So it reads through `TurnBlob`, which lets the other requests of the
// process run in between and ends the work after `MAX_WORK_MS` of its own time.
import { setImmediate as nextTurn } from 'node:timers/promises';
import { fileTypeFromBuffer } from 'file-type';
import { parseBlob } from 'music-metadata';
import type { SoundType } from '../adapters/speech.ts';

export const MAX_SOUND_BYTES = 1_500_000;
export const MAX_SOUND_SECONDS = 120;
/** A recorder that stops at the limit stops a little after it. */
export const SOUND_GRACE_SECONDS = 1;
/** 400 kbit/s: a browser records 32, the best MP3 has 320. */
export const MAX_SOUND_BYTES_PER_SECOND = 50_000;

/** The parser's own time; two minutes of sound take about a tenth of a second. */
const MAX_WORK_MS = 2_000;
/** How long the parser works before the other requests get their turn. */
const TURN_MS = 10;

/** `sound_kind`: no sound we take. `sound_long`: too many bytes or seconds. `sound_empty`: nothing to hear. */
export type SoundErrorCode = 'sound_kind' | 'sound_long' | 'sound_empty';

/** Why a sound is refused: the code and nothing else, no `cause` and nothing of the bytes. */
export class SoundError extends Error {
  readonly code: SoundErrorCode;

  constructor(code: SoundErrorCode) {
    super(`sound: refused (${code})`);
    this.name = 'SoundError';
    this.code = code;
  }
}

/** The kinds by the name `file-type` gives them; it calls WebM and MP4 `video/…`, sound or not. */
const KINDS: Readonly<Record<string, SoundType>> = {
  'video/webm': 'audio/webm',
  'audio/ogg': 'audio/ogg',
  'video/mp4': 'audio/mp4',
  'audio/mp4': 'audio/mp4',
  'audio/x-m4a': 'audio/mp4',
  'audio/mpeg': 'audio/mpeg',
  'audio/wav': 'audio/wav',
};

/** The kind and the length of a sound, in whole seconds rounded up; else it throws `SoundError`. */
export async function readSound(
  bytes: Uint8Array,
): Promise<{ contentType: SoundType; seconds: number }> {
  if (bytes.length === 0) throw new SoundError('sound_empty');
  if (bytes.length > MAX_SOUND_BYTES) throw new SoundError('sound_long');

  const contentType = await kindOf(bytes);
  if (!contentType) throw new SoundError('sound_kind');
  const { hasAudio, hasVideo, duration } = await tracksOf(bytes);
  if (!hasAudio || hasVideo) throw new SoundError('sound_kind');
  if (duration === undefined || !(duration > 0)) throw new SoundError('sound_empty');
  if (duration > MAX_SOUND_SECONDS + SOUND_GRACE_SECONDS) throw new SoundError('sound_long');

  const seconds = Math.ceil(duration);
  // A WAV is not compressed: its bytes per second are as many as its format says.
  if (contentType !== 'audio/wav' && bytes.length > seconds * MAX_SOUND_BYTES_PER_SECOND) {
    throw new SoundError('sound_kind');
  }
  return { contentType, seconds };
}

async function kindOf(bytes: Uint8Array): Promise<SoundType | undefined> {
  const found = await fileTypeFromBuffer(bytes).catch(() => undefined);
  // An OGG's name carries its codec: `audio/ogg; codecs=opus`.
  const name = found?.mime.split(';', 1)[0] ?? '';
  return Object.hasOwn(KINDS, name) ? KINDS[name] : undefined;
}

async function tracksOf(bytes: Uint8Array) {
  const stop = new AbortController();
  try {
    const { format } = await parseBlob(new TurnBlob(bytes, stop), {
      duration: true,
      // A tag can be packed: by the parser's own limit 65 KB may unpack to 64 MB of memory.
      maxMemoryAllocation: MAX_SOUND_BYTES,
      signal: stop.signal,
    });
    return format;
  } catch {
    // The parser's message can quote the bytes: it is dropped here.
    throw new SoundError('sound_kind');
  }
}

/** The bytes as the parser reads them, piece by piece: here it pauses, and here it is stopped. */
class TurnBlob extends Blob {
  readonly #bytes: Uint8Array;
  readonly #stop: AbortController;
  #worked = 0;
  #since = performance.now();

  constructor(bytes: Uint8Array, stop: AbortController) {
    super([bytes as Uint8Array<ArrayBuffer>]);
    this.#bytes = bytes;
    this.#stop = stop;
  }

  override slice(start = 0, end = this.size): Blob {
    const piece = super.slice(start, end);
    piece.arrayBuffer = async () => {
      await this.#turn();
      return new Uint8Array(this.#bytes.subarray(start, end)).buffer;
    };
    return piece;
  }

  /** Only the time between two pauses counts: a busy server refuses nobody's sound. */
  async #turn(): Promise<void> {
    const ran = performance.now() - this.#since;
    if (ran < TURN_MS) return;
    this.#worked += ran;
    if (this.#worked > MAX_WORK_MS) this.#stop.abort();
    this.#stop.signal.throwIfAborted();
    await nextTurn();
    this.#since = performance.now();
  }
}
