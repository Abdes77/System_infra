// What a sound is (track TAS3, autobuild/SPEC.md Q46.72): its kind and its length, read from the
// bytes; what the caller says about them is never asked. `file-type` names the container and
// `music-metadata` (both MIT) finds the tracks and the length, measuring a recording whose header
// has none.
//
// A length a header claims can be a lie. Compressed sound with more bytes than its claimed seconds
// can hold is refused here, and a WAV counts at least as long as its bytes play; the rest shows when
// the provider measures the sound. A file with two sound tracks is refused: which one is heard is
// the provider's choice, and only one of them was measured. So is a WAV with two formats: which
// one its bytes are played at is the player's choice.
//
// The parser works in memory without a pause, and some made-up files of the allowed size keep it
// busy for several seconds. So it reads through `TurnBlob`, which lets the other requests of the
// process run in between and ends the work after `MAX_READS` pieces (the same on every machine) or
// `MAX_WORK_MS` of its own time. That time is processor time of this thread, not time on the clock:
// on a machine with ten busy processes a processor the clock ran 700 ms while two minutes of a
// browser's recording were read in 65 ms of work, and the recording was refused. It also ends a
// file that starts with more than `MAX_TAGS` ID3 tags: the parser unpacks each with an allowance of
// its own, whatever kind of sound follows them. An MP3 is walked through before it: between its frames
// the parser tries every place that looks like the start of one, thousands of them in one piece, and
// the time is looked at only between two pieces (`tooManyFalseStarts`).
import { setImmediate as nextTurn } from 'node:timers/promises';
import { fileTypeFromBuffer } from 'file-type';
import { type IFormat, parseBlob, TrackType } from 'music-metadata';
import type { SoundType } from '../adapters/speech.ts';

export const MAX_SOUND_BYTES = 1_500_000;
export const MAX_SOUND_SECONDS = 120;
/** A recorder that stops at the limit stops a little after it. */
export const SOUND_GRACE_SECONDS = 1;
/** 400 kbit/s: a browser records 32, the best MP3 has 320. */
export const MAX_SOUND_BYTES_PER_SECOND = 50_000;

/** The pieces a parser may read; two minutes of WebM as a browser records it are about 12,400. */
const MAX_READS = 40_000;
/**
 * The parser's own time, for work without many reads, in processor time (`workedMs`); two minutes
 * take about a tenth of a second.
 */
const MAX_WORK_MS = 700;
/**
 * The fewest turns before the time counts. The same work takes more processor time where the
 * processors are shared (measured: 1.6 times); time that is gone after a few turns says something
 * about the machine, not the file.
 */
const MIN_TURNS = 12;
/** How long the parser works before the other requests get their turn. */
const TURN_MS = 5;
/**
 * The ID3 tags a file may start with, before any kind of sound; an MP3 commonly has one. Each may
 * unpack to `MAX_SOUND_BYTES`, and a file of 90 KB with 60 of them held 150 MB.
 */
const MAX_TAGS = 2;
/**
 * The places the parser may try in an MP3 that look like the start of a frame and are none, about 3
 * microseconds each. Only those outside its frames and tags count: a recording has next to none
 * there, and up to a million inside, which the parser passes over.
 */
const MAX_FALSE_STARTS = 50_000;
/** The bytes of the head of an ID3 tag and of a chunk of a WAV, each read as a piece of its own. */
const TAG_HEAD_BYTES = 10;
/** The flag of an ID3v2.4 tag that repeats its head behind it, and the byte that holds it. */
const FOOTER = 0x10;
const FLAGS_AT = 5;
const CHUNK_HEAD_BYTES = 8;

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
  if (contentType === 'audio/mpeg' && tooManyFalseStarts(bytes)) throw new SoundError('sound_kind');
  const format = await formatOf(bytes, contentType);
  const { hasAudio, hasVideo, duration, trackInfo } = format;
  const sounds = trackInfo.filter((track) => track.type === TrackType.audio).length;
  if (!hasAudio || hasVideo || sounds > 1) throw new SoundError('sound_kind');
  if (duration === undefined || !(duration > 0)) throw new SoundError('sound_empty');

  // A WAV plays as long as its bytes last at the rate of its format, whatever else it says; one
  // that names no rate is compressed inside and cannot be measured.
  const wav = contentType === 'audio/wav';
  const rate = wav ? plainRateOf(format) : 0;
  if (wav && !(rate > 0)) throw new SoundError('sound_kind');
  const plays = wav ? Math.max(duration, Math.floor(bytes.length / rate)) : duration;
  if (plays > MAX_SOUND_SECONDS + SOUND_GRACE_SECONDS) throw new SoundError('sound_long');
  const seconds = Math.ceil(plays);
  if (!wav && bytes.length > seconds * MAX_SOUND_BYTES_PER_SECOND) {
    throw new SoundError('sound_kind');
  }
  return { contentType, seconds };
}

/** Our recorder's rate, 32 kbit/s: what an unheard sound of so many bytes most likely holds. */
const RECORDED_BYTES_PER_SECOND = 4_000;

/**
 * The seconds to count for a sound the provider got and did not measure (it was cancelled or cut
 * off on the way): `claimed`, or for compressed sound as many as its bytes hold at our recorder's
 * rate. Else a header that says one second would make every such call cost one.
 */
export function unmeasuredSeconds(
  sound: { contentType: SoundType; seconds: number },
  bytes: number,
): number {
  if (sound.contentType === 'audio/wav') return sound.seconds;
  const held = Math.min(Math.floor(bytes / RECORDED_BYTES_PER_SECOND), MAX_SOUND_SECONDS);
  return Math.max(sound.seconds, held);
}

/** Bytes a second of a WAV by its format; 0 when the format does not say. */
function plainRateOf({ sampleRate = 0, numberOfChannels = 0, bitsPerSample = 0 }: IFormat): number {
  return (sampleRate * numberOfChannels * bitsPerSample) / 8;
}

async function kindOf(bytes: Uint8Array): Promise<SoundType | undefined> {
  const found = await fileTypeFromBuffer(bytes).catch(() => undefined);
  // An OGG's name carries its codec: `audio/ogg; codecs=opus`.
  const name = found?.mime.split(';', 1)[0] ?? '';
  return Object.hasOwn(KINDS, name) ? KINDS[name] : undefined;
}

/** The kbit/s of an MP3 frame by its bitrate index, 0 and 15 left out: MPEG 1 by layer, then MPEG 2. */
const BITRATES_1: Readonly<Record<number, readonly number[]>> = {
  1: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
};
const BITRATES_2: Readonly<Record<number, readonly number[]>> = {
  1: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  3: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const SAMPLE_RATES = [44_100, 48_000, 32_000];

/**
 * The bytes of the MP3 frame whose second and third byte these are; 0 when the version, layer,
 * bitrate or sampling rate is a reserved one, so that no frame starts here.
 */
function frameBytes(second: number, third: number): number {
  const version = (second >> 3) & 3;
  const layer = 4 - ((second >> 1) & 3);
  const mpeg1 = version === 3;
  const kbits = (mpeg1 ? BITRATES_1 : BITRATES_2)[layer]?.[third >> 4] ?? 0;
  const rate = (SAMPLE_RATES[(third >> 2) & 3] ?? 0) / (mpeg1 ? 1 : version === 2 ? 2 : 4);
  if (version === 1 || kbits === 0 || rate === 0) return 0;
  const samples = layer === 1 ? 384 : layer === 2 || mpeg1 ? 1152 : 576;
  const slot = layer === 1 ? 4 : 1;
  const padded = (third >> 1) & 1;
  return (Math.floor(((samples / 8) * kbits * 1000) / (rate * slot)) + padded) * slot;
}

/** Where the sound of an MP3 starts: behind its ID3 tags (one with a footer is refused). */
function behindTags(bytes: Uint8Array): number {
  let at = 0;
  while (named(bytes.subarray(at, at + TAG_HEAD_BYTES), 'ID3')) {
    const [a = 0, b = 0, c = 0, d = 0] = bytes.subarray(at + 6, at + TAG_HEAD_BYTES);
    const size = ((a & 127) << 21) | ((b & 127) << 14) | ((c & 127) << 7) | (d & 127);
    at += TAG_HEAD_BYTES + size;
  }
  return at;
}

/** Whether the head of an ID3 tag says that it is repeated behind the tag. */
const hasFooter = (head: Uint8Array): boolean =>
  head[3] === 4 && ((head[FLAGS_AT] ?? 0) & FOOTER) !== 0;

/**
 * Whether the parser would try more than `MAX_FALSE_STARTS` places of an MP3 in vain. It goes the
 * parser's way: over the tags, from a frame to the next one, and byte by byte where none starts. One
 * pass over the bytes, ended at the first one too many.
 */
function tooManyFalseStarts(bytes: Uint8Array): boolean {
  let found = 0;
  let at = bytes.indexOf(0xff, behindTags(bytes));
  while (at >= 0) {
    const second = bytes[at + 1] ?? 0;
    let step = 1;
    // Layer 0 of MPEG 1 or 2 is another kind of frame (ADTS), which the parser reads by itself.
    if ((second & 0xe0) === 0xe0 && (second & 0x16) !== 0x10) {
      const frame = frameBytes(second, bytes[at + 2] ?? 0);
      if (frame === 0) found += 1;
      if (found > MAX_FALSE_STARTS) return true;
      step = Math.max(frame, 1);
    }
    at = bytes.indexOf(0xff, at + step);
  }
  return false;
}

async function formatOf(bytes: Uint8Array, contentType: SoundType): Promise<IFormat> {
  const stop = new AbortController();
  try {
    const { format } = await parseBlob(new TurnBlob(bytes, contentType, stop), {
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

/**
 * The processor time this thread has used, in milliseconds: it stands still while another process
 * has the processor. Node before 22.19 knows only the time of the whole process.
 */
function workedMs(): number {
  const { user, system } = process.threadCpuUsage?.() ?? process.cpuUsage();
  return (user + system) / 1000;
}

/** The bytes as the parser reads them, piece by piece: here it pauses, and here it is stopped. */
class TurnBlob extends Blob {
  readonly #bytes: Uint8Array;
  readonly #wav: boolean;
  readonly #stop: AbortController;
  #reads = 0;
  #tags = 0;
  #formats = 0;
  #turns = 0;
  #worked = 0;
  /** When the parser last got its turn: on the clock, for the next pause, and in processor time. */
  #since = performance.now();
  #workedAt = workedMs();

  constructor(bytes: Uint8Array, contentType: SoundType, stop: AbortController) {
    super();
    this.#bytes = bytes;
    this.#wav = contentType === 'audio/wav';
    this.#stop = stop;
  }

  override get size(): number {
    return this.#bytes.length;
  }

  /** The parser asks a piece for its bytes and for nothing else. */
  override slice(start = 0, end = this.size): Blob {
    return { arrayBuffer: () => this.#read(start, end) } as Blob;
  }

  async #read(start: number, end: number): Promise<ArrayBuffer> {
    this.#reads += 1;
    if (this.#reads > MAX_READS) this.#stop.abort();
    // Not awaited when nothing is due: a recording is read in thousands of pieces.
    if (performance.now() - this.#since >= TURN_MS) await this.#turn();
    this.#stop.signal.throwIfAborted();
    // A copy: `slice` of a Buffer, which base64 is read into, would give all of its memory.
    const read = new Uint8Array(this.#bytes.subarray(start, end));
    if (this.#oneTooMany(read)) this.#stop.abort();
    this.#stop.signal.throwIfAborted();
    if (this.#wav) hideTag(read);
    return read.buffer;
  }

  /**
   * Whether this piece is a head the file has too many of: one more ID3 tag at its start than
   * `MAX_TAGS`, or the second format of a WAV (the length is counted at the rate of one format, and a
   * player may take the other). A tag with a footer is one too many: `file-type` looks for the kind
   * right behind the tag, so it finds none in an honest file, and the parser looks behind the footer,
   * where it reads what it does not know as an MP3 nobody walked through.
   */
  #oneTooMany(head: Uint8Array): boolean {
    if (head.length === TAG_HEAD_BYTES && named(head, 'ID3')) {
      this.#tags += 1;
      return this.#tags > MAX_TAGS || hasFooter(head);
    }
    if (this.#wav && head.length === CHUNK_HEAD_BYTES && named(head, 'fmt ')) {
      this.#formats += 1;
      return this.#formats > 1;
    }
    return false;
  }

  /**
   * Only the processor time between two pauses counts: neither the other requests' turns nor the
   * time another process had the processor, so a busy server refuses nobody's sound.
   */
  async #turn(): Promise<void> {
    this.#turns += 1;
    this.#worked += workedMs() - this.#workedAt;
    if (this.#worked > MAX_WORK_MS && this.#turns >= MIN_TURNS) this.#stop.abort();
    this.#stop.signal.throwIfAborted();
    await nextTurn();
    this.#since = performance.now();
    this.#workedAt = workedMs();
  }
}

/** Whether a piece begins with these letters. */
const named = (head: Uint8Array, name: string): boolean =>
  [...name].every((letter, i) => head[i] === letter.charCodeAt(0));

/**
 * Gives the head of an ID3 chunk (eight bytes) another name, so the parser passes over the chunk. A
 * WAV may hold any number of them, each with its own allowance for unpacking: 800 in 400 KB took
 * 300 MB. A tag says nothing about the kind or the length.
 */
function hideTag(head: Uint8Array): void {
  if (head.length !== 8) return;
  const name = String.fromCharCode(...head.subarray(0, 4));
  if (name === 'id3 ' || name === 'ID3 ') head.set([0x6a, 0x75, 0x6e, 0x6b]); // "junk"
}
