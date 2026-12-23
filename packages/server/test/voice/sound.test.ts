// What a sound is (TAS3S03a, Q46.72): kind and length come from the bytes, and everything that is
// no sound, too long, empty or lying about its length is refused with its code.
import { readFileSync } from 'node:fs';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { inspect } from 'node:util';
import { deflateSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import {
  MAX_SOUND_BYTES,
  MAX_SOUND_BYTES_PER_SECOND,
  MAX_SOUND_SECONDS,
  readSound,
  SOUND_GRACE_SECONDS,
  SoundError,
} from '../../src/voice/sound.ts';

const fixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const text = (s: string): Uint8Array => new TextEncoder().encode(s);
const cat = (...parts: (Uint8Array | number[])[]): Uint8Array =>
  new Uint8Array(Buffer.concat(parts.map((p) => Uint8Array.from(p))));
/** `head` made `size` bytes long by repeating `unit` after it, zeros at the very end. */
function pad(head: Uint8Array, size: number, unit: number[] = [0]): Uint8Array {
  const out = new Uint8Array(size);
  out.set(head);
  for (let at = head.length; at + unit.length <= size; at += unit.length) out.set(unit, at);
  return out;
}

/** The code `readSound` refuses the bytes with; a sound that is taken fails the test. */
async function refusal(bytes: Uint8Array): Promise<string> {
  const error = await readSound(bytes).then(
    (sound) => expect.fail(`taken: ${JSON.stringify(sound)}`),
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SoundError);
  return (error as SoundError).code;
}

// ---------- sounds made here ----------

/** A WAV of 8-bit mono PCM, `rate` bytes a second. */
function wav(seconds: number, rate = 8000): Uint8Array {
  const size = Math.round(seconds * rate);
  const out = new Uint8Array(44 + size).fill(128, 44);
  const view = new DataView(out.buffer);
  out.set(text('RIFF'), 0);
  view.setUint32(4, 36 + size, true);
  out.set(text('WAVEfmt '), 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  out.set(text('data'), 36);
  view.setUint32(40, size, true);
  return out;
}

const uint32 = (n: number): number[] => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const float64 = (n: number): Uint8Array => {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setFloat64(0, n);
  return out;
};
/** An element of a WebM: its id, its size in four bytes, its content. */
function element(id: number[], ...content: (Uint8Array | number[])[]): Uint8Array {
  const body = cat(...content);
  return cat(id, uint32(0x10000000 | body.length), body);
}
const SOUND_TRACK = element(
  [0xae],
  element([0xd7], [1]),
  element([0x73, 0xc5], [1]),
  element([0x83], [2]),
  element([0x86], text('A_OPUS')),
  element([0xe1], element([0xb5], float64(48_000)), element([0x9f], [1])),
);
const PICTURE_TRACK = element(
  [0xae],
  element([0xd7], [2]),
  element([0x73, 0xc5], [2]),
  element([0x83], [1]),
  element([0x86], text('V_VP8')),
  element([0xe0], element([0xb0], [64]), element([0xba], [64])),
);
/**
 * A WebM as a browser records it: a segment of unknown size, a block of `blockBytes` for every
 * 20 ms. Without `claims` (seconds) its header names no length, as Chromium's.
 */
function webm(o: {
  seconds: number;
  blockBytes: number;
  claims?: number;
  tracks?: Uint8Array[];
}): Uint8Array {
  const clusters: Uint8Array[] = [];
  for (let second = 0; second < o.seconds; second++) {
    const blocks = Array.from({ length: 50 }, (_, i) => {
      const at = i * 20;
      return element([0xa3], [0x81, at >> 8, at & 255, 0x80], new Uint8Array(o.blockBytes));
    });
    clusters.push(
      element([0x1f, 0x43, 0xb6, 0x75], element([0xe7], uint32(second * 1000)), ...blocks),
    );
  }
  return cat(
    element([0x1a, 0x45, 0xdf, 0xa3], element([0x42, 0x82], text('webm'))),
    [0x18, 0x53, 0x80, 0x67, 0x01, 255, 255, 255, 255, 255, 255, 255],
    element(
      [0x15, 0x49, 0xa9, 0x66],
      element([0x2a, 0xd7, 0xb1], uint32(1_000_000)),
      ...(o.claims === undefined ? [] : [element([0x44, 0x89], float64(o.claims * 1000))]),
    ),
    element([0x16, 0x54, 0xae, 0x6b], ...(o.tracks ?? [SOUND_TRACK])),
    ...clusters,
  );
}

// ---------- the tests ----------

describe('kind and length', () => {
  it.each([
    ['beep.webm', 'audio/webm'],
    ['beep.ogg', 'audio/ogg'],
    ['beep.mp4', 'audio/mp4'],
    ['beep-aac.mp4', 'audio/mp4'],
    ['beep.mp3', 'audio/mpeg'],
    ['beep.wav', 'audio/wav'],
  ])('%s is %s of one and a half seconds, counted as 2', async (name, contentType) => {
    expect(await readSound(fixture(name))).toEqual({ contentType, seconds: 2 });
  });

  it('a recording whose header names no length is measured', async () => {
    const recording = webm({ seconds: 7, blockBytes: 80 });
    expect(await readSound(recording)).toEqual({ contentType: 'audio/webm', seconds: 7 });
  });

  it('an M4A is MP4', async () => {
    const m4a = fixture('beep-aac.mp4');
    m4a.set(text('M4A '), 8);
    expect(await readSound(m4a)).toEqual({ contentType: 'audio/mp4', seconds: 2 });
  });

  it('seconds are rounded up, at least 1', async () => {
    expect((await readSound(wav(0.01))).seconds).toBe(1);
    expect((await readSound(wav(3))).seconds).toBe(3);
    expect((await readSound(wav(3.001))).seconds).toBe(4);
  });

  it('bytes in the middle of a larger buffer are read as themselves', async () => {
    const sound = fixture('beep.webm');
    const larger = cat(new Uint8Array(1000).fill(255), sound, new Uint8Array(1000).fill(255));
    const inside = larger.subarray(1000, 1000 + sound.length);
    expect(await readSound(inside)).toEqual({ contentType: 'audio/webm', seconds: 2 });
  });
});

describe('sound_kind', () => {
  it.each<[string, Uint8Array]>([
    ['a renamed program (Windows)', pad(text('MZ'), 5000, [0x90, 0])],
    ['a renamed program (Linux)', pad(cat([0x7f], text('ELF'), [2, 1, 1]), 5000)],
    ['a text', text('Not a sound, only a text about one. '.repeat(50))],
    ['zeros', new Uint8Array(5000)],
    ['one byte', new Uint8Array([0xff])],
    ['a FLAC', pad(cat(text('fLaC'), [0, 0, 0, 34]), 5000)],
    ['an AVI', pad(cat(text('RIFF'), [0, 0, 1, 0], text('AVI LIST')), 5000)],
    ['a picture track', fixture('picture.webm')],
    [
      'sound with a picture track',
      webm({ seconds: 2, blockBytes: 80, tracks: [SOUND_TRACK, PICTURE_TRACK] }),
    ],
    ['a WebM without a track', webm({ seconds: 2, blockBytes: 80, claims: 2, tracks: [] })],
  ])('%s', async (_name, bytes) => {
    expect(await refusal(bytes)).toBe('sound_kind');
  });

  it('an MP4 whose only track is a picture', async () => {
    const mp4 = fixture('beep.mp4');
    mp4.set(text('vide'), Buffer.from(mp4).indexOf('soun'));
    expect(await refusal(mp4)).toBe('sound_kind');
  });
});

describe('cut files', () => {
  const cut = (name: string, share: number) => {
    const whole = fixture(name);
    return whole.slice(0, Math.floor(whole.length * share));
  };

  it.each(['beep.webm', 'beep.ogg', 'beep.mp4', 'beep-aac.mp4', 'beep.mp3', 'beep.wav'])(
    '%s cut after 8 and after 40 bytes',
    async (name) => {
      expect(await refusal(fixture(name).slice(0, 8))).toBe('sound_kind');
      // A WAV's 40 bytes hold its format and no sound.
      expect(await refusal(fixture(name).slice(0, 40))).toBe(
        name === 'beep.wav' ? 'sound_empty' : 'sound_kind',
      );
    },
  );

  it('an MP4 cut anywhere cannot be read', async () => {
    for (const name of ['beep.mp4', 'beep-aac.mp4']) {
      for (const share of [0.1, 0.5, 0.99]) {
        expect(await refusal(cut(name, share)), `${name} ${share}`).toBe('sound_kind');
      }
    }
  });

  it('half an OGG has lost its length', async () => {
    expect(await refusal(cut('beep.ogg', 0.5))).toBe('sound_empty');
  });

  it('half a WAV is half as long; a cut WebM or MP3 keeps what its header claims', async () => {
    expect(await readSound(cut('beep.wav', 0.5))).toEqual({ contentType: 'audio/wav', seconds: 1 });
    expect((await readSound(cut('beep.webm', 0.5))).seconds).toBe(2);
    expect((await readSound(cut('beep.mp3', 0.5))).seconds).toBe(2);
  });
});

describe('sound_empty', () => {
  it('no byte, or no length', async () => {
    expect(await refusal(new Uint8Array(0))).toBe('sound_empty');
    expect(await refusal(wav(0))).toBe('sound_empty');
    expect(await refusal(webm({ seconds: 0, blockBytes: 0 }))).toBe('sound_empty');
  });
});

describe('sound_long', () => {
  it('the limits', () => {
    expect([MAX_SOUND_BYTES, MAX_SOUND_SECONDS, SOUND_GRACE_SECONDS]).toEqual([1_500_000, 120, 1]);
  });

  it('1,500,000 bytes are read, 1,500,001 are not, whatever they are', async () => {
    // 60 seconds of 25,000 bytes, header included.
    const sound = wav((MAX_SOUND_BYTES - 44) / 25_000, 25_000);
    expect(sound.length).toBe(1_500_000);
    expect(await readSound(sound)).toEqual({ contentType: 'audio/wav', seconds: 60 });
    expect(await refusal(pad(sound, 1_500_001))).toBe('sound_long');
    expect(await refusal(new Uint8Array(1_500_001))).toBe('sound_long');
  });

  it('121 seconds are taken, 122 and a moment more than 121 are not', async () => {
    expect((await readSound(wav(120))).seconds).toBe(120);
    expect((await readSound(wav(121))).seconds).toBe(121);
    expect(await refusal(wav(121.01))).toBe('sound_long');
    expect(await refusal(wav(122))).toBe('sound_long');
  });

  it('a recording is measured, and a header that claims hours is believed', async () => {
    expect((await readSound(webm({ seconds: 121, blockBytes: 60 }))).seconds).toBe(121);
    expect(await refusal(webm({ seconds: 122, blockBytes: 60 }))).toBe('sound_long');
    expect(await refusal(webm({ seconds: 1, blockBytes: 60, claims: 7200 }))).toBe('sound_long');
  });
});

describe('a length that lies', () => {
  /** A WebM made `size` bytes long by one empty element after its sound. */
  const growWebm = (sound: Uint8Array, size: number) =>
    cat(sound, element([0xec], new Uint8Array(size - sound.length - 5)));

  it('200 KB that claim one second', async () => {
    const lying = webm({ seconds: 40, blockBytes: 100, claims: 1 });
    expect(lying.length).toBeGreaterThan(200_000);
    expect(await refusal(lying)).toBe('sound_kind');
    // The same sound with its true length.
    const honest = webm({ seconds: 40, blockBytes: 100, claims: 40 });
    expect(await readSound(honest)).toEqual({ contentType: 'audio/webm', seconds: 40 });
  });

  // An empty element of each format, so that the longer file stays readable.
  it.each<[string, (sound: Uint8Array, size: number) => Uint8Array]>([
    ['beep.webm', growWebm],
    ['beep.ogg', (s, size) => pad(s, size)],
    ['beep.mp3', (s, size) => pad(s, size)],
    [
      'beep-aac.mp4',
      (s, size) =>
        cat(s, uint32(size - s.length), text('free'), new Uint8Array(size - s.length - 8)),
    ],
  ])('%s claims 2 seconds: 100,000 bytes are taken, one more is not', async (name, grow) => {
    const most = 2 * MAX_SOUND_BYTES_PER_SECOND;
    const taken = grow(fixture(name), most);
    const refused = grow(fixture(name), most + 1);
    expect([taken.length, refused.length]).toEqual([100_000, 100_001]);
    expect((await readSound(taken)).seconds).toBe(2);
    expect(await refusal(refused)).toBe('sound_kind');
  });

  it('1.5 MB must claim at least 30 seconds', async () => {
    const full = (claims: number) =>
      growWebm(webm({ seconds: 1, blockBytes: 60, claims }), MAX_SOUND_BYTES);
    expect(await refusal(full(29))).toBe('sound_kind');
    expect((await readSound(full(30))).seconds).toBe(30);
  });

  it('a WAV of 200 KB a second is no lie', async () => {
    expect(await readSound(wav(1, 200_000))).toEqual({ contentType: 'audio/wav', seconds: 1 });
  });
});

describe('sounds that take long to read', () => {
  it('1.5 MB of empty elements are given up, and other work goes on meanwhile', async () => {
    const hostile: [string, Uint8Array][] = [
      [
        'webm',
        pad(webm({ seconds: 1, blockBytes: 60, claims: 60 }), MAX_SOUND_BYTES, [0xec, 0x80]),
      ],
      ['mp3', pad(fixture('beep.mp3').slice(0, 400), MAX_SOUND_BYTES, [0xff])],
    ];
    for (const [name, bytes] of hostile) {
      let turns = 0;
      let done = false;
      const read = refusal(bytes).finally(() => {
        done = true;
      });
      while (!done) {
        await nextTurn();
        turns += 1;
      }
      expect(await read, name).toBe('sound_kind');
      expect(turns, name).toBeGreaterThan(10);
    }
  }, 60_000);

  it('a small file whose tag unpacks to 60 MB is read without unpacking it', async () => {
    const size = 60_000_000;
    const packed = deflateSync(new Uint8Array(size).fill(0x61), { level: 9 });
    // An ID3v2.3 frame marked as compressed: its unpacked size, then the packed text.
    const frame = cat(
      text('TXXX'),
      uint32(packed.length + 4),
      [0, 0x80],
      uint32(size),
      new Uint8Array(packed),
    );
    const n = frame.length;
    const tag = cat(
      text('ID3'),
      [3, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127],
      frame,
    );
    const bytes = cat(tag, fixture('beep.mp3'));
    expect(bytes.length).toBeLessThan(100_000);

    let unpacked = 0;
    class Counting extends DecompressionStream {
      override get readable() {
        return super.readable.pipeThrough(
          new TransformStream({
            transform(chunk: Uint8Array<ArrayBuffer>, out) {
              unpacked += chunk.length;
              out.enqueue(chunk);
            },
          }),
        );
      }
    }
    vi.stubGlobal('DecompressionStream', Counting);
    try {
      // The tag is passed over; the sound behind it is a sound.
      expect(await readSound(bytes)).toEqual({ contentType: 'audio/mpeg', seconds: 2 });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(unpacked).toBeGreaterThan(0);
    expect(unpacked).toBeLessThan(2 * MAX_SOUND_BYTES);
  });

  it('many real recordings at once are all taken', async () => {
    const recording = webm({ seconds: 120, blockBytes: 80 });
    const sounds = await Promise.all(Array.from({ length: 40 }, () => readSound(recording)));
    expect(new Set(sounds.map((s) => s.seconds))).toEqual(new Set([120]));
  }, 60_000);
});

describe('SoundError', () => {
  it('carries the code and nothing of the sound', async () => {
    const marker = 'marker-of-the-speaker';
    for (const bytes of [
      text(marker.repeat(20)),
      cat(fixture('beep.mp4').slice(0, 36), uint32(9_999), text(marker)),
      cat(fixture('beep.webm').slice(0, 60), text(marker)),
    ]) {
      const error = await readSound(bytes).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(SoundError);
      expect(Object.getOwnPropertyNames(error).sort()).toEqual([
        'code',
        'message',
        'name',
        'stack',
      ]);
      expect(inspect(error, { depth: 20, showHidden: true })).not.toContain('marker');
    }
  });
});
