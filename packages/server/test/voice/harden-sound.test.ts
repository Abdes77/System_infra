// Sound as a weapon (TAS3S08): files cut and damaged at random, elements without end, tags that unpack
// to more than they are, headers that lie, two tracks and two kinds in one file. Each ends quickly with
// a named code or as a sound of at most 121 seconds. An unhandled rejection fails the run by itself.
//   - With `ERP_VOICE_FUZZ=1`: 300 rounds of damage for each fixture.
//   - Without it (`pnpm verify`): 4.
import { setImmediate as nextTurn } from 'node:timers/promises';
import { deflateSync } from 'node:zlib';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  MAX_SOUND_BYTES,
  MAX_SOUND_SECONDS,
  readSound,
  SOUND_GRACE_SECONDS,
  SoundError,
  unmeasuredSeconds,
} from '../../src/voice/sound.ts';
import {
  cat,
  element,
  fixture,
  PICTURE_TRACK,
  pad,
  SOUND_TRACK,
  text,
  uint32,
  wav,
  webm,
} from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const FIXTURES = [
  'beep.webm',
  'beep.ogg',
  'beep.mp4',
  'beep-aac.mp4',
  'beep.mp3',
  'beep.wav',
] as const;
const ROUNDS = process.env.ERP_VOICE_FUZZ === '1' ? 300 : 4;
const CUTS = 50;
const DAMAGED_BYTES = 500;
const SEED = 0x7a5308;
/** The work one file may take: measured in processor time, so a busy machine fails no case. */
const MAX_WORK_MS = 1_000;

/** What became of a sound: its kind and seconds, or its code. Anything else fails. */
async function outcome(bytes: Uint8Array): Promise<string> {
  try {
    const { contentType, seconds } = await readSound(bytes);
    expect(Number.isInteger(seconds)).toBe(true);
    expect(seconds).toBeGreaterThanOrEqual(1);
    expect(seconds).toBeLessThanOrEqual(MAX_SOUND_SECONDS + SOUND_GRACE_SECONDS);
    return `${contentType} ${seconds}`;
  } catch (error) {
    expect(error).toBeInstanceOf(SoundError);
    const { code } = error as SoundError;
    expect(['sound_kind', 'sound_long', 'sound_empty']).toContain(code);
    return code;
  }
}

/** The same numbers in every run (mulberry32). */
function numbers(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

describe('damaged at random', () => {
  it.each(FIXTURES)(`%s cut at ${CUTS} places`, async (name) => {
    const whole = fixture(name);
    const next = numbers(SEED);
    const seen = new Set<string>();
    for (let i = 0; i < CUTS; i++) seen.add(await outcome(whole.slice(0, next(whole.length))));
    expect(seen.size).toBeGreaterThan(0);
  });

  it.each(FIXTURES)(
    `%s with ${DAMAGED_BYTES} bytes changed, ${ROUNDS} rounds`,
    async (name) => {
      const next = numbers(SEED);
      for (let round = 0; round < ROUNDS; round++) {
        const bytes = fixture(name);
        // Every second round leaves the first bytes, so that the kind is still found.
        const from = round % 2 ? 0 : 64;
        for (let i = 0; i < DAMAGED_BYTES; i++) {
          bytes[from + next(bytes.length - from)] = next(256);
        }
        await outcome(bytes);
        // A few changed bytes get further into the parser than many.
        const nearly = fixture(name);
        for (let i = 0; i < 5; i++) nearly[next(400)] = next(256);
        await outcome(nearly);
      }
    },
    120_000,
  );
});

// ---------- files made to cost ----------

const ascii = (id: string): number[] => [...text(id)];
const little = (n: number): number[] => uint32(n).reverse();
/** `n` copies one after another. */
function times(n: number, unit: Uint8Array): Uint8Array {
  const out = new Uint8Array(n * unit.length);
  for (let i = 0; i < n; i++) out.set(unit, i * unit.length);
  return out;
}
const box = (type: string, ...content: Uint8Array[]): Uint8Array => {
  const body = cat(...content);
  return cat(uint32(body.length + 8), ascii(type), body);
};
const FTYP = box('ftyp', text('isom'), new Uint8Array(4), text('isom'));
/** The size of an ID3 tag: seven bits a byte. */
const synchsafe = (n: number) => [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127];
const id3 = (...frames: Uint8Array[]) => {
  const body = cat(...frames);
  return cat(text('ID3'), [3, 0, 0], synchsafe(body.length), body);
};
const frame = (id: string, body: Uint8Array) => cat(ascii(id), uint32(body.length), [0, 0], body);
/** An ID3 tag whose one text unpacks to `size` bytes. */
function packedTag(size: number): Uint8Array {
  const packed = new Uint8Array(deflateSync(new Uint8Array(size).fill(0x61), { level: 9 }));
  const body = cat(uint32(size), packed);
  return id3(cat(ascii('TXXX'), uint32(body.length), [0, 0x80], body));
}
const chunk = (id: string, body: Uint8Array) =>
  cat(ascii(id), little(body.length), body, new Uint8Array(body.length % 2));
const FMT = wav(0).slice(12, 36);
const riff = (...chunks: Uint8Array[]) => {
  const body = cat(...chunks);
  return cat(ascii('RIFF'), little(body.length + 4), ascii('WAVE'), body);
};
const DATA = chunk('data', new Uint8Array(8000).fill(128));
/** The head of a WebM up to its first cluster, and an element that says it has no end. */
const HEAD = webm({ seconds: 0, blockBytes: 0 });
const endless = (id: number[]) => [...id, 0x01, 255, 255, 255, 255, 255, 255, 255];
const NESTED = 180_000;

const COSTLY: [string, () => Uint8Array, string][] = [
  ['WebM: empty elements', () => pad(HEAD, MAX_SOUND_BYTES, [0xec, 0x80]), 'sound_kind'],
  [
    'WebM: clusters without an end in one another',
    () => pad(HEAD, MAX_SOUND_BYTES, endless([0x1f, 0x43, 0xb6, 0x75])),
    'sound_kind',
  ],
  [
    'WebM: tags without an end in one another',
    () => pad(cat(HEAD, endless([0x12, 0x54, 0xc3, 0x67])), MAX_SOUND_BYTES, endless([0x67, 0xc8])),
    'sound_empty',
  ],
  [
    'WebM: a track of 2^56 bytes',
    () => cat(HEAD.slice(0, 24), endless([0x16, 0x54, 0xae, 0x6b]), endless([0xae]), SOUND_TRACK),
    'sound_kind',
  ],
  [
    'MP4: boxes in one another',
    () =>
      cat(
        FTYP,
        ...Array.from({ length: NESTED / 1000 }, (_, k) =>
          cat(
            ...Array.from({ length: 1000 }, (_, i) =>
              cat(uint32((NESTED - k * 1000 - i) * 8), ascii('moov')),
            ),
          ),
        ),
      ),
    'sound_kind',
  ],
  ['MP4: empty boxes', () => cat(FTYP, times(NESTED, box('free'))), 'sound_kind'],
  ['MP4: empty tracks', () => cat(FTYP, box('moov', times(NESTED, box('trak')))), 'sound_kind'],
  [
    'MP4: a box of 2^53 bytes',
    () => cat(FTYP, uint32(1), ascii('moov'), [0, 31, 255, 255, 255, 255, 255, 255], DATA),
    'sound_kind',
  ],
  [
    'MP3: 1.5 MB that look like the start of a frame',
    () => pad(fixture('beep.mp3').slice(0, 400), MAX_SOUND_BYTES, [0xff]),
    'sound_kind',
  ],
  [
    'MP3: a tag of 1.3 MB with 110,000 texts',
    () => cat(id3(times(110_000, frame('TIT2', new Uint8Array([0, 65])))), fixture('beep.mp3')),
    'sound_kind',
  ],
  [
    'MP3: a tag that says 256 MB',
    () => cat(text('ID3'), [3, 0, 0, 127, 127, 127, 127], fixture('beep.mp3')),
    'sound_kind',
  ],
  [
    // Refused before the parser reads it: over 200 tags, `file-type` names no kind. What the parser
    // does with the tags it is given is in "60 packed tags" below.
    'MP3: 800 tags that unpack to 1.4 MB each',
    () => cat(times(800, packedTag(1_400_000)), fixture('beep.mp3')),
    'sound_kind',
  ],
  [
    'WAV: 175,000 empty chunks',
    () => riff(FMT, times(175_000, chunk('abcd', new Uint8Array(0))), DATA),
    'sound_kind',
  ],
  [
    'WAV: 110,000 texts',
    () =>
      riff(
        FMT,
        times(100, chunk('LIST', cat(ascii('INFO'), times(1100, chunk('IART', text('a')))))),
        DATA,
      ),
    'sound_kind',
  ],
];

/** Runs `work` and answers its processor time and how much memory it held at once, in MB. */
async function measured<T>(work: () => Promise<T>) {
  const held = () => {
    const { external, heapUsed } = process.memoryUsage();
    return (external + heapUsed) / 1e6;
  };
  const before = held();
  let most = before;
  let done = false;
  const cpu = process.threadCpuUsage();
  const running = work().finally(() => {
    done = true;
  });
  while (!done) {
    await nextTurn();
    most = Math.max(most, held());
  }
  const { user } = process.threadCpuUsage(cpu);
  return { result: await running, ms: user / 1000, mb: most - before };
}

/** Counts how often something is unpacked from now on; the caller ends it with `vi.unstubAllGlobals()`. */
function countUnpacking(): () => number {
  let opened = 0;
  class Counting extends DecompressionStream {
    constructor(format: CompressionFormat) {
      super(format);
      opened += 1;
    }
  }
  vi.stubGlobal('DecompressionStream', Counting);
  return () => opened;
}

describe('files made to cost', () => {
  it.each(COSTLY)(
    '%s',
    async (_name, make, code) => {
      const bytes = make();
      expect(bytes.length).toBeLessThanOrEqual(MAX_SOUND_BYTES);
      // Every piece anybody reads is cut from the bytes.
      let read = 0;
      bytes.subarray = (start = 0, end = bytes.length) => {
        read += end - start;
        return Uint8Array.prototype.subarray.call(bytes, start, end) as Uint8Array<ArrayBuffer>;
      };
      const { result, ms } = await measured(() => outcome(bytes));
      expect(result).toBe(code);
      expect(ms).toBeLessThan(MAX_WORK_MS);
      // The file is not read again and again.
      expect(read).toBeLessThan(2 * MAX_SOUND_BYTES);
    },
    30_000,
  );

  it.each([
    ['bytes that all look like the start of a frame', [0xff]],
    ['starts of a reserved version', [0xff, 0xe8, 0x90, 0x00]],
    ['starts without a bitrate', [0xff, 0xfb, 0x00, 0x00]],
    ['starts with a reserved sampling rate', [0xff, 0xfb, 0x9c, 0x00]],
  ])('an MP3 of %s is refused before the parser tries them one by one', async (_name, unit) => {
    const bytes = pad(fixture('beep.mp3').slice(0, 400), MAX_SOUND_BYTES, unit);
    // Counted in bytes, not in time: the same on every machine.
    let read = 0;
    bytes.subarray = (start = 0, end = bytes.length) => {
      read += end - start;
      return Uint8Array.prototype.subarray.call(bytes, start, end) as Uint8Array<ArrayBuffer>;
    };
    expect(await outcome(bytes)).toBe('sound_kind');
    expect(read).toBeLessThan(16_384);
  });

  it('an MP3 with some of them is read as before: at its end and between its frames', async () => {
    const mp3 = fixture('beep.mp3');
    const some = new Uint8Array(20_000).fill(0xff);
    expect(await outcome(cat(mp3, some))).toBe('audio/mpeg 2');
    expect(await outcome(cat(mp3, some, mp3))).toMatch(/^audio\/mpeg [2-4]$/);
  });

  // The parser goes from frame to frame and passes over a tag, so what looks like a frame inside one
  // costs nothing. Encoders fill frames so: 120 seconds of silence had 1.3 million such places.
  it('a recording whose frames and pictures hold nothing but such places is taken', async () => {
    // 128 kbit/s, 44.1 kHz, one channel: 417 bytes a frame, 1.4 MB.
    const full = new Uint8Array(417).fill(0xff);
    full.set([0xff, 0xfb, 0x90, 0xc0]);
    const long = times(3_400, full);
    expect(await outcome(long)).toBe('audio/mpeg 89');
    // The other sizes of a frame: a padded one, MPEG 2, layer II and layer I.
    const sizes: [string, number[], number, number][] = [
      ['padded', [0xff, 0xfb, 0x92, 0xc0], 418, 0.026_12],
      ['MPEG 2, 64 kbit/s, 24 kHz', [0xff, 0xf3, 0x84, 0xc0], 192, 0.024],
      ['MPEG 2.5, 32 kbit/s, 8 kHz', [0xff, 0xe3, 0x48, 0xc0], 288, 0.072],
      ['layer II, 192 kbit/s, 48 kHz', [0xff, 0xfd, 0xa4, 0xc0], 576, 0.024],
      ['layer I, 192 kbit/s, 48 kHz', [0xff, 0xff, 0x64, 0xc0], 192, 0.008],
    ];
    for (const [what, head, size, seconds] of sizes) {
      const one = new Uint8Array(size).fill(0xff);
      one.set(head);
      // More of these places than a file may have, at most two minutes.
      const n = Math.min(Math.floor(1_400_000 / size), Math.floor(110 / seconds));
      expect(n * size, what).toBeGreaterThan(200_000);
      expect(await outcome(times(n, one)), what).toMatch(/^audio\/mpeg \d+$/);
    }
    // A picture without compression in a tag, and one tag more.
    const picture = cat([0], text('image/bmp'), [0, 3, 0], new Uint8Array(200_000).fill(0xff));
    const sound = times(400, full);
    expect(await outcome(cat(id3(frame('APIC', picture)), sound))).toBe('audio/mpeg 11');
    const title = id3(frame('TIT2', text('\0a')));
    expect(await outcome(cat(title, id3(frame('APIC', picture)), sound))).toBe('audio/mpeg 11');
  });

  it('a valid frame now and then hides no such place behind it', async () => {
    const one = new Uint8Array(417);
    one.set([0xff, 0xfb, 0x90, 0xc0]);
    const bytes = pad(cat(one, one), MAX_SOUND_BYTES, [
      ...one,
      ...new Array<number>(417).fill(0xff),
    ]);
    let read = 0;
    bytes.subarray = (start = 0, end = bytes.length) => {
      read += end - start;
      return Uint8Array.prototype.subarray.call(bytes, start, end) as Uint8Array<ArrayBuffer>;
    };
    expect(await outcome(bytes)).toBe('sound_kind');
    expect(read).toBeLessThan(16_384);
  });

  // `file-type` takes the kind from the bytes behind the tag, the parser from those behind its footer;
  // where it knows none there it reads the rest as an MP3.
  it.each(['beep.webm', 'beep.ogg', 'beep.mp4', 'beep.wav'])(
    '%s behind a tag with a footer is refused before the parser reads on',
    async (name) => {
      const tag = cat(text('ID3'), [4, 0, 0x10], synchsafe(20), new Uint8Array(20));
      const bytes = pad(cat(tag, fixture(name)), MAX_SOUND_BYTES, [0xff]);
      let read = 0;
      bytes.subarray = (start = 0, end = bytes.length) => {
        read += end - start;
        return Uint8Array.prototype.subarray.call(bytes, start, end) as Uint8Array<ArrayBuffer>;
      };
      expect(await outcome(bytes)).toBe('sound_kind');
      expect(read).toBeLessThan(16_384);
    },
  );

  it('a WAV with 800 small packed tags unpacks none of them (F-TAS3-3)', async () => {
    const bytes = riff(FMT, times(800, chunk('id3 ', packedTag(500_000))), DATA);
    expect(bytes.length).toBeLessThan(600_000);
    let opened = 0;
    class Counting extends DecompressionStream {
      constructor(format: CompressionFormat) {
        super(format);
        opened += 1;
      }
    }
    vi.stubGlobal('DecompressionStream', Counting);
    try {
      const { result, ms, mb } = await measured(() => outcome(bytes));
      // The tags are counted like sound: a WAV of so many bytes plays that long.
      expect(result).toBe(`audio/wav ${Math.floor(bytes.length / 8000)}`);
      expect(opened).toBe(0);
      expect(ms).toBeLessThan(MAX_WORK_MS);
      expect(mb).toBeLessThan(60);
      // Live: the one tag of an MP3 is unpacked, and the same count sees it.
      expect(await outcome(cat(packedTag(500_000), fixture('beep.mp3')))).toBe('audio/mpeg 2');
      expect(opened).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('60 packed tags before a sound of any kind: the file ends at the third, at most two are unpacked (F-TAS3-4)', async () => {
    const tag = packedTag(1_400_000);
    const tags = times(60, tag);
    expect(tags.length).toBeLessThan(100_000);
    // With room between them, which the parser passes over.
    const spaced = times(60, cat(tag, [0, 0, 0, 0]));
    const files: [string, Uint8Array][] = [
      ...FIXTURES.map((name): [string, Uint8Array] => [name, cat(tags, fixture(name))]),
      ['beep.webm, spaced', cat(spaced, fixture('beep.webm'))],
      ['beep.mp3, spaced', cat(spaced, fixture('beep.mp3'))],
    ];
    for (const [what, bytes] of files) {
      const unpacked = countUnpacking();
      try {
        const { result, ms, mb } = await measured(() => outcome(bytes));
        expect(result, what).toBe('sound_kind');
        expect(unpacked(), what).toBeLessThanOrEqual(2);
        expect(ms, what).toBeLessThan(MAX_WORK_MS);
        expect(mb, what).toBeLessThan(60);
      } finally {
        vi.unstubAllGlobals();
      }
    }
  });

  it('a file that starts with one tag or two is read as before, and its tags are unpacked', async () => {
    const tag = packedTag(2000);
    const unpacked = countUnpacking();
    try {
      expect(await outcome(cat(tag, tag, fixture('beep.webm')))).toBe('audio/webm 2');
      expect(unpacked()).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }
    // The recorded MP3 has a tag of its own.
    expect(await outcome(fixture('beep.mp3'))).toBe('audio/mpeg 2');
    expect(await outcome(cat(tag, fixture('beep.mp3')))).toBe('audio/mpeg 2');
    expect(await outcome(cat(tag, tag, fixture('beep.mp3')))).toBe('sound_kind');
    for (const name of ['beep.ogg', 'beep.mp4', 'beep.wav'] as const) {
      const alone = await outcome(fixture(name));
      expect(alone).toMatch(/^audio\//);
      expect(await outcome(cat(tag, tag, fixture(name))), name).toBe(alone);
      expect(await outcome(cat(tag, tag, tag, fixture(name))), name).toBe('sound_kind');
    }
  });

  it('recordings read beside costly files are all taken', async () => {
    const recording = webm({ seconds: 60, blockBytes: 80 });
    const costly = pad(HEAD, MAX_SOUND_BYTES, [0xec, 0x80]);
    const all = await Promise.all(
      Array.from({ length: 8 }, (_, i) => outcome(i % 4 ? recording : costly)),
    );
    expect(all).toEqual(
      Array.from({ length: 8 }, (_, i) => (i % 4 ? 'audio/webm 60' : 'sound_kind')),
    );
  }, 30_000);

  it('a machine that gives this process a fiftieth of a processor refuses no recording: the work is counted in processor time', async () => {
    // Two minutes as a browser records them: about 12,400 pieces and 40 to 90 ms of work. With ten
    // busy processes a processor the clock ran over 700 ms meanwhile, and the recording was refused
    // (the review of the merge of main). Here the clock runs fifty times as fast as the work.
    const recording = webm({ seconds: 120, blockBytes: 80 });
    const real = performance.now.bind(performance);
    const from = real();
    const clock = vi
      .spyOn(performance, 'now')
      .mockImplementation(() => from + (real() - from) * 50);
    try {
      expect(await outcome(recording)).toBe('audio/webm 120');
      // Live: on that clock the reading took longer than a file may work.
      expect(performance.now() - from).toBeGreaterThan(700);
    } finally {
      clock.mockRestore();
    }
  }, 30_000);
});

// ---------- headers that lie ----------

/** A WAV with these fields of its format, `fact` samples and `bytes` of sound. */
function wavOf(
  o: { format?: number; rate?: number; align?: number; bits?: number; fact?: number },
  bytes: number,
): Uint8Array {
  const { format = 1, rate = 8000, align = 1, bits = 8, fact } = o;
  const head = cat(
    little(format | (1 << 16)),
    little(rate),
    little(rate),
    little(align | (bits << 16)),
  );
  return riff(
    chunk('fmt ', head),
    ...(fact === undefined ? [] : [chunk('fact', cat(little(fact)))]),
    chunk('data', new Uint8Array(bytes).fill(128)),
  );
}

describe('a length that lies', () => {
  it('a WAV counts as long as its bytes play, whatever its header says', async () => {
    for (const lie of [{}, { fact: 100 }, { align: 60_000 }, { fact: 1, align: 60_000 }]) {
      expect(await outcome(wavOf(lie, 400_000)), JSON.stringify(lie)).toBe('audio/wav 50');
      expect(await outcome(wavOf(lie, 1_000_000)), JSON.stringify(lie)).toBe('sound_long');
    }
    // The other way round it is believed: it costs only the one who says so.
    expect(await outcome(wavOf({ fact: 800_000 }, 8000))).toBe('audio/wav 100');
    expect(await outcome(wavOf({ fact: 8_000_000 }, 8000))).toBe('sound_long');
    // ADPCM has four bits a sample.
    expect(await outcome(wavOf({ format: 0x11, bits: 4, align: 256, fact: 100 }, 400_000))).toBe(
      'audio/wav 100',
    );
  });

  it('a WAV with a second format is refused: its bytes are counted at the rate of one, and a player may take the other (F-TAS3-5)', async () => {
    // 8 bits, one channel, 8 kHz; and 32 bits, eight channels, 192 kHz.
    const quiet = FMT;
    const loud = chunk(
      'fmt ',
      cat(little(1 | (8 << 16)), little(192_000), little(6_144_000), little(32 | (32 << 16))),
    );
    const second = chunk('fact', cat(little(8000)));
    const sound = chunk('data', new Uint8Array(1_400_000).fill(128));
    // One format: 175 seconds, whatever `fact` says.
    expect(await outcome(riff(quiet, second, sound))).toBe('sound_long');
    expect(await outcome(riff(loud, second, sound))).toBe('audio/wav 1');
    const two: [string, Uint8Array][] = [
      ['after the sound', riff(quiet, second, sound, loud)],
      ['before the sound', riff(quiet, loud, second, sound)],
      ['the other way round', riff(loud, second, quiet, sound)],
      ['the same twice', riff(quiet, quiet, DATA)],
    ];
    for (const [what, file] of two) expect(await outcome(file), what).toBe('sound_kind');
    expect(await outcome(riff(quiet, DATA))).toBe('audio/wav 1');
  });

  it('a WAV that holds compressed sound cannot be measured', async () => {
    // GSM and MP3: no bits per sample.
    for (const format of [0x31, 0x55]) {
      expect(await outcome(wavOf({ format, bits: 0, fact: 100 }, 40_000))).toBe('sound_kind');
    }
  });

  it('a WAV whose header says 4 GB, or nothing, has the sound it has', async () => {
    for (const size of [0xffffffff, 0x7fffffff]) {
      const bytes = wav(3);
      const view = new DataView(bytes.buffer);
      view.setUint32(4, size, true);
      view.setUint32(40, size, true);
      expect(await outcome(bytes), String(size)).toBe('audio/wav 3');
    }
    const empty = wav(3);
    new DataView(empty.buffer).setUint32(40, 0, true);
    expect(await outcome(empty)).toBe('sound_empty');
  });

  it('a WebM: hours are refused, a second for many bytes too', async () => {
    const claims = (seconds: number, holds = 1) =>
      outcome(webm({ seconds: holds, blockBytes: 60, claims: seconds }));
    expect(await claims(7200)).toBe('sound_long');
    expect(await claims(1, 30)).toBe('sound_kind');
    for (const none of [0, -5, 1e300, Number.NaN, Number.POSITIVE_INFINITY]) {
      // Such a header says nothing; whatever comes of it, no length below a second.
      expect(await claims(none)).toMatch(/^(audio\/webm 1|sound_empty|sound_kind)$/);
    }
  });

  it('a sound nobody measured counts what its bytes hold at 32 kbit/s, at most two minutes', () => {
    const compressed = { contentType: 'audio/webm', seconds: 1 } as const;
    expect(unmeasuredSeconds(compressed, 3_000)).toBe(1);
    expect(unmeasuredSeconds(compressed, 48_000)).toBe(12);
    expect(unmeasuredSeconds(compressed, MAX_SOUND_BYTES)).toBe(120);
    // Our recorder's own sound costs its own seconds.
    expect(unmeasuredSeconds({ contentType: 'audio/mp4', seconds: 60 }, 240_000)).toBe(60);
    expect(unmeasuredSeconds({ contentType: 'audio/wav', seconds: 3 }, 1_000_000)).toBe(3);
  });
});

// ---------- more in it than one sound ----------

/** An MP4 whose movie has its track twice, the second one of `kind`. */
function twoTracks(kind: string): Uint8Array {
  const whole = Buffer.from(fixture('beep-aac.mp4'));
  const track = whole.indexOf('trak') - 4;
  const end = track + whole.readUInt32BE(track);
  const movie = whole.indexOf('moov') - 4;
  const second = Buffer.from(whole.subarray(track, end));
  second.write(kind, second.indexOf('soun'), 'latin1');
  // Its own number, behind the two dates of the track's header.
  second.writeUInt32BE(9, second.indexOf('tkhd') + 16);
  const out = Buffer.concat([whole.subarray(0, end), second, whole.subarray(end)]);
  out.writeUInt32BE(whole.readUInt32BE(movie) + second.length, movie);
  return new Uint8Array(out);
}

/** An OGG of two streams side by side: the same sound under another number. */
function twoStreams(): Uint8Array {
  const whole = Buffer.from(fixture('beep.ogg'));
  const starts: number[] = [];
  for (let at = whole.indexOf('OggS'); at >= 0; at = whole.indexOf('OggS', at + 4)) starts.push(at);
  const pages = starts.map((at, i) => whole.subarray(at, starts[i + 1]));
  const other = pages.map((page) => {
    const copy = Buffer.from(page);
    copy.writeUInt32LE(4242, 14);
    return copy;
  });
  const [first, ...rest] = pages as [Buffer, ...Buffer[]];
  const [otherFirst, ...otherRest] = other as [Buffer, ...Buffer[]];
  return new Uint8Array(Buffer.concat([first, otherFirst, ...rest, ...otherRest]));
}

describe('more in it than one sound', () => {
  it('two sound tracks: refused, for only one was measured', async () => {
    const second = SOUND_TRACK.slice();
    second.set([2], second.indexOf(0xd7) + 5);
    const both = webm({ seconds: 2, blockBytes: 80, claims: 2, tracks: [SOUND_TRACK, second] });
    expect(await outcome(both)).toBe('sound_kind');
    expect(await outcome(twoTracks('soun'))).toBe('sound_kind');
    expect(await outcome(twoStreams())).toBe('sound_kind');
    // One recording after another in one file.
    expect(await outcome(cat(fixture('beep.webm'), fixture('beep.webm')))).toBe('sound_kind');
  });

  it('a hidden picture: refused, wherever the track stands', async () => {
    for (const tracks of [
      [SOUND_TRACK, PICTURE_TRACK],
      [PICTURE_TRACK, SOUND_TRACK],
    ]) {
      expect(await outcome(webm({ seconds: 2, blockBytes: 80, tracks }))).toBe('sound_kind');
    }
    expect(await outcome(twoTracks('vide'))).toBe('sound_kind');
  });

  it('two kinds at once: the kind and the length are those of one and the same reading', async () => {
    const [webmSound, mp3, sound] = ['beep.webm', 'beep.mp3', 'beep.wav'].map((n) =>
      fixture(n),
    ) as [Uint8Array, Uint8Array, Uint8Array];
    expect(await outcome(cat(webmSound, mp3))).toBe('audio/webm 2');
    expect(await outcome(cat(mp3, webmSound))).toBe('audio/mpeg 2');
    // The second WAV is only more bytes, and they count.
    expect(await outcome(cat(sound, sound))).toBe('audio/wav 3');
    const title = id3(frame('TIT2', text('\0<script>alert(1)</script>')));
    expect(await outcome(cat(title, mp3))).toBe('audio/mpeg 2');
    expect(await outcome(cat(title, sound))).toBe('audio/wav 2');
    for (const other of [
      '%PDF-1.7\n',
      'PK\u0003\u0004',
      'GIF89a',
      '<!doctype html>',
      '#!/bin/sh\n',
    ]) {
      expect(await outcome(cat(text(other), mp3)), other).toBe('sound_kind');
    }
  });

  it('a WebM whose empty track stands beside nothing else', async () => {
    const nothing = webm({ seconds: 1, blockBytes: 60, claims: 1, tracks: [element([0xae])] });
    expect(await outcome(nothing)).toBe('sound_kind');
  });
});
