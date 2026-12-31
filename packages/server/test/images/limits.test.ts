// What safePicture refuses and how it holds a picture to its limits (Q45.1804): every error code, a
// header that lies, time, number and a thread that dies. The one mock lets a test look at the threads
// and put other code in one.
import * as threads from 'node:worker_threads';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createPictureMaker, safePicture } from '../../src/images/safe.ts';
import { codecs } from '../../src/images/wasm.ts';
import {
  BASELINE,
  exif,
  jpegOf,
  PNG_START,
  pixel,
  pngBomb,
  pngChunk,
  pngHead,
  pngOfRaster,
  quarters,
  raster,
  readWebp,
  reframed,
  riff,
  vp8x,
  webpChunk,
  webpOf,
  withSegments,
} from './files.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const seen = vi.hoisted(() => ({
  /** Code that runs in the place of the next thread. */
  instead: undefined as string | undefined,
  started: [] as { options: Record<string, unknown>; url: string }[],
  alive: 0,
  most: 0,
  /** How the next threads fail to start, as Node tells it: thrown at once, or as an event. */
  unstarted: [] as ('throws' | 'tells')[],
}));
vi.mock('node:worker_threads', async (original) => {
  const actual = await original<typeof import('node:worker_threads')>();
  class Worker extends actual.Worker {
    constructor(url: string | URL, options: import('node:worker_threads').WorkerOptions) {
      const how = seen.unstarted.shift();
      const failed = Object.assign(new Error('Worker initialization failure: EMFILE'), {
        code: 'ERR_WORKER_INIT_FAILED',
      });
      if (how === 'throws') {
        // The bytes are handed over before the thread is started, and are gone.
        structuredClone(null, { transfer: options.transferList as ArrayBuffer[] });
        throw failed;
      }
      const code = seen.instead;
      seen.instead = undefined;
      super(code ?? url, code ? { ...options, eval: true } : options);
      if (how === 'tells') {
        const { emit } = this;
        this.emit = (name: string | symbol, ...args: unknown[]) =>
          name === 'exit' && emit.call(this, name, ...args);
        queueMicrotask(() => emit.call(this, 'error', failed));
      }
      seen.started.push({ options: { ...options }, url: String(url) });
      seen.alive += 1;
      seen.most = Math.max(seen.most, seen.alive);
      this.once('exit', () => {
        seen.alive -= 1;
      });
    }
  }
  return { ...actual, Worker };
});
afterEach(() => {
  expect(seen.alive).toBe(0);
  seen.instead = undefined;
  seen.unstarted = [];
  seen.started = [];
  seen.most = 0;
});

const small = pngOfRaster(quarters(40, 40));
const errorOf = async (bytes: Uint8Array, widths = [100]): Promise<string> => {
  const answer = await safePicture(bytes, { widths });
  return 'error' in answer ? answer.error : 'made';
};
const png = (...chunks: Buffer[]): Buffer => Buffer.concat([PNG_START, ...chunks]);

describe('refused before a thread is started', () => {
  afterEach(() => expect(seen.started).toEqual([]));

  it('picture_empty and picture_bytes', async () => {
    expect(await errorOf(new Uint8Array())).toBe('picture_empty');
    expect(await errorOf(new Uint8Array(10_485_761))).toBe('picture_bytes');
  });

  it.each([
    ['SVG', '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'],
    ['SVG with a declaration', '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>'],
    ['GIF', 'GIF89a\x01\0\x01\0\0\0\0;'],
    ['PDF', '%PDF-1.7\n'],
    ['BMP', `BM${'\0'.repeat(60)}`],
    ['AVIF', '\0\0\0\x20ftypavif\0\0\0\0avifmif1'],
    ['a page', '<!doctype html><img src=x onerror=alert(1)>'],
    ['one byte', '\xff'],
    ['a JPEG behind a byte order mark', '\xef\xbb\xbf\xff\xd8\xff\xe0\0\x10JFIF\0\x01\x01'],
  ])('picture_kind: %s', async (_, text) => {
    expect(await errorOf(Buffer.from(text, 'latin1'))).toBe('picture_kind');
  });

  it('picture_animated: by its flag or by a frame', async () => {
    const still = (await webpOf(quarters(20, 20))).subarray(12);
    expect(await errorOf(riff(vp8x(20, 20, 2), webpChunk('ANIM', Buffer.alloc(6))))).toBe(
      'picture_animated',
    );
    const frame = webpChunk('ANMF', Buffer.concat([Buffer.alloc(16), still]));
    expect(await errorOf(riff(vp8x(20, 20, 0), frame))).toBe('picture_animated');
  });

  it('picture_sides: over 16,383', async () => {
    const jpeg = await jpegOf(quarters(16, 16));
    expect(await errorOf(png(pngHead(16_384, 1)))).toBe('picture_sides');
    expect(await errorOf(png(pngHead(1, 0xffffffff)))).toBe('picture_sides');
    expect(await errorOf(reframed(jpeg, 65_535, 8))).toBe('picture_sides');
    const still = (await webpOf(quarters(20, 20))).subarray(12);
    expect(await errorOf(riff(vp8x(20_000, 20, 0), still))).toBe('picture_sides');
  });

  it('picture_pixels: over 40,000,000', async () => {
    const jpeg = await jpegOf(quarters(16, 16));
    expect(await errorOf(png(pngHead(8001, 5000)))).toBe('picture_pixels');
    expect(await errorOf(reframed(jpeg, 16_383, 16_383))).toBe('picture_pixels');
  });

  it('picture_memory: what is decoded in passes, and a file that is too large to write', async () => {
    const full = await jpegOf(quarters(16, 16), { auto_subsample: false, chroma_subsample: 1 });
    expect(await errorOf(reframed(full, 8000, 5000))).toBe('picture_memory');
    const lossless = await webpOf(quarters(20, 20), { lossless: 1 });
    lossless.writeUInt32LE((7999 | (4999 << 14)) >>> 0, 21);
    expect(await errorOf(lossless)).toBe('picture_memory');
    expect(await errorOf(png(pngHead(2560, 15_625)), [2560])).toBe('picture_memory');
  });

  it('picture_memory: a one-pass JPEG that sends its colours one after the other', async () => {
    const options = { ...BASELINE, auto_subsample: false, chroma_subsample: 1 };
    const jpeg = reframed(await jpegOf(quarters(16, 16), options), 8000, 5000);
    const scan = jpeg.indexOf(Buffer.from([0xff, 0xda]));
    const one = Buffer.from([0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0, 0]);
    expect(await errorOf(Buffer.concat([jpeg.subarray(0, scan), one]))).toBe('picture_memory');
  });

  it('picture_broken: a header that ends early, contradicts itself or names no picture', async () => {
    const jpeg = await jpegOf(quarters(16, 16));
    const still = await webpOf(quarters(20, 20));
    const broken = [
      PNG_START,
      png(pngHead(0, 10)),
      png(pngChunk('tEXt', Buffer.alloc(13)), pngHead(10, 10)),
      jpeg.subarray(0, 3),
      jpeg.subarray(0, 60),
      reframed(jpeg, 16, 0),
      reframed(jpeg, 16, 16, 4),
      Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]),
      still.subarray(0, 24),
      riff(vp8x(300, 300, 0), still.subarray(12)),
      riff(webpChunk('EXIF', Buffer.alloc(4))),
    ];
    for (const [i, file] of broken.entries())
      expect([i, await errorOf(file)]).toEqual([
        i,
        expect.stringMatching(/^picture_(broken|kind)$/),
      ]);
    // Two frames in one JPEG: the decoder must not meet one that was not judged.
    const at = jpeg.indexOf(Buffer.from([0xff, 0xc2]));
    const frame = jpeg.subarray(at, at + 19);
    const twice = Buffer.concat([jpeg.subarray(0, at), frame, jpeg.subarray(at)]);
    expect(await errorOf(twice)).toBe('picture_broken');
  });

  it('whatever is handed in, it does not throw', async () => {
    for (const wrong of [undefined, null, 'text', 5, {}, new ArrayBuffer(8)]) {
      expect(await errorOf(wrong as Uint8Array)).toMatch(/^picture_/);
    }
  });
});

/** Runs the thread as safe.ts does, with numbers of the test. */
async function thread(
  kind: string,
  bytes: Buffer,
  numbers: object,
  execArgv: string[] = [],
): Promise<unknown> {
  const file = new Uint8Array(bytes);
  const url = new URL('../../src/images/picture-worker.mjs', import.meta.url);
  const workerData = {
    task: 'decode',
    kind,
    codecs: await codecs(),
    file,
    width: 2400,
    height: 2000,
    to: { width: 1200, height: 1000 },
    wasmBytes: 64 * 1_048_576,
    ...numbers,
  };
  const worker = new threads.Worker(url, {
    workerData,
    env: {},
    execArgv,
    stdout: true,
    stderr: true,
  });
  try {
    return await new Promise((resolve, reject) => {
      worker.once('message', resolve);
      worker.once('error', reject);
    });
  } finally {
    await worker.terminate();
  }
}

describe('held in the thread', () => {
  it('a PNG that is broken behind its header', async () => {
    const at = small.indexOf('IDAT') - 4;
    const data = small.subarray(at, small.length - 12);
    const head = pngHead(40, 40);
    const wrongSum = Buffer.from(small);
    wrongSum.writeUInt8((small[at + 20] as number) ^ 1, at + 20);
    const end = pngChunk('IEND');
    const broken = {
      'cut off': small.subarray(0, -40),
      'without an end': small.subarray(0, -12),
      'a wrong sum': wrongSum,
      'without data': png(head, end),
      'two headers': png(head, pngHead(8000, 5000), data, end),
      'two palettes': png(
        pngHead(40, 40, 3),
        pngChunk('PLTE', Buffer.alloc(3)),
        pngChunk('PLTE', Buffer.alloc(3)),
        data,
        end,
      ),
      'a palette that is too long': png(head, pngChunk('PLTE', Buffer.alloc(771)), data, end),
      'data that are none': png(head, pngChunk('IDAT', Buffer.alloc(500, 7)), end),
      'too few rows': png(pngHead(40, 4000), data, end),
    };
    for (const [name, file] of Object.entries(broken)) {
      expect([name, await errorOf(file)]).toEqual([name, 'picture_broken']);
    }
  });

  it('never gives the PNG decoder a chunk that unpacks', async () => {
    // A colour profile that is no packed data at all: only a decoder that gets it can stumble.
    const bad = pngChunk('iCCP', Buffer.concat([Buffer.from('p\0\0'), Buffer.alloc(99, 0xee)]));
    const ztxt = pngChunk('zTXt', Buffer.concat([Buffer.from('p\0\0'), Buffer.alloc(99, 0xee)]));
    expect(await errorOf(pngOfRaster(quarters(40, 40), [bad, ztxt]))).toBe('made');
  });

  it('data split over many chunks are one picture', async () => {
    const at = small.indexOf('IDAT') - 4;
    const data = small.subarray(at + 8, small.length - 16);
    const parts = Array.from(data, (byte) => pngChunk('IDAT', Buffer.from([byte])));
    const split = png(pngHead(40, 40), ...parts, pngChunk('IEND'));
    expect(await safePicture(split, { widths: [40] })).toEqual(
      await safePicture(small, { widths: [40] }),
    );
  });

  it('the largest file, 10,485,760 bytes, is taken', async () => {
    const jpeg = await jpegOf(quarters(40, 40));
    const full = Buffer.concat([jpeg, Buffer.alloc(10_485_760 - jpeg.length)]);
    expect(await errorOf(full)).toBe('made');
  });

  it('a lying header: other sides than it said, and more memory than it may have', async () => {
    const picture = quarters(2400, 2000);
    const files = {
      jpeg: await jpegOf(picture),
      webp: await webpOf(picture, { method: 0 }),
      png: pngOfRaster(picture),
    };
    for (const [kind, file] of Object.entries(files)) {
      expect(await thread(kind, file, {})).toEqual({ pixels: expect.any(ArrayBuffer) });
      expect(await thread(kind, file, { width: 2000, height: 2400 })).toEqual({
        error: 'picture_broken',
      });
      if (kind === 'png') continue;
      expect(await thread(kind, file, { wasmBytes: 17 * 1_048_576 })).toEqual({
        error: 'picture_memory',
      });
    }
  });
});

describe('making the files with little memory', () => {
  const picture = quarters(640, 400);
  const task = (numbers: object) => ({
    task: 'make',
    file: undefined,
    pixels: picture.data.slice().buffer,
    width: 640,
    height: 400,
    orientation: 1,
    sizes: [
      { width: 320, height: 200 },
      { width: 160, height: 100 },
    ],
    ...numbers,
  });

  it('works in the buffer it has when there is no room for a second one', async () => {
    const answer = await thread('', Buffer.alloc(0), task({ room: 0 }));
    const { files } = answer as { files: ArrayBuffer[] };
    expect(files).toHaveLength(2);
    for (const [i, file] of files.entries()) {
      const back = await readWebp(new Uint8Array(file));
      const { width, height } = back;
      expect([width, height]).toEqual([320 / (i + 1), 200 / (i + 1)]);
      expect(pixel(back, width / 4, height / 4)[0]).toBeGreaterThan(200);
      expect(pixel(back, (width * 3) / 4, height / 4)[1]).toBeGreaterThan(180);
      expect(pixel(back, width / 4, (height * 3) / 4)[2]).toBeGreaterThan(200);
    }
  });

  it('picture_memory: what the encoder needs is counted together with the pixels', async () => {
    const own = { width: 2000, height: 1500, sizes: [{ width: 2000, height: 1500 }] };
    const pixels = () => quarters(2000, 1500).data.buffer;
    // The encoder takes 30 MB for them, and the pixels are 11 MB.
    const run = (mb: number) =>
      thread('', Buffer.alloc(0), task({ ...own, pixels: pixels(), wasmBytes: mb * 1_048_576 }));
    expect(await run(56)).toEqual({ files: [expect.any(ArrayBuffer)] });
    expect(await run(36)).toEqual({ error: 'picture_memory' });
  });
});

describe('a decoder that was taken over', () => {
  it('finds no way to files, the network or new code among the globals', async () => {
    // A stand-in for the WebP decoder counts what it can reach and answers that as its one pixel.
    const spy = `
      export const init = async () => {};
      export default async () => {
        const names = ['process', 'global', 'require', 'Buffer', 'fetch', 'WebSocket', 'eval',
          'Function', 'MessageChannel', 'BroadcastChannel', 'setTimeout', 'console'];
        const makers = [() => {}, async () => {}, function* () {}, Math.max, ImageData]
          .filter((f) => f.constructor !== undefined);
        const reached = names.filter((name) => globalThis[name] !== undefined);
        const data = new Uint8ClampedArray([7, reached.length, makers.length, 7]);
        return new ImageData(data, 1, 1);
      };`;
    const swap = `
      import { registerHooks } from 'node:module';
      const url = ${JSON.stringify(`data:text/javascript,${encodeURIComponent(spy)}`)};
      registerHooks({ resolve: (name, context, next) =>
        name === '@jsquash/webp/decode.js' ? { url, shortCircuit: true } : next(name, context) });`;
    const one = { width: 1, height: 1 };
    const answer = await thread('webp', Buffer.alloc(4), { ...one, to: one }, [
      '--import',
      `data:text/javascript,${encodeURIComponent(swap)}`,
    ]);
    const { pixels } = answer as { pixels: ArrayBuffer };
    expect([...new Uint8Array(pixels)]).toEqual([7, 0, 0, 7]);
  });
});

describe('time and number', () => {
  it('a short limit ends a running picture, and the next one works', async () => {
    const make = createPictureMaker({ workMs: 700 });
    const start = performance.now();
    expect(await make(pngBomb(8000), { widths: [100] })).toEqual({ error: 'picture_time' });
    expect(performance.now() - start).toBeLessThan(3000);
    expect(seen.started).toHaveLength(1);
    expect(seen.alive).toBe(0);
    expect(await createPictureMaker()(small, { widths: [40] })).toMatchObject({ width: 40 });
  });

  it('the same maker works again after a picture was ended', async () => {
    const make = createPictureMaker({ workMs: 1500 });
    seen.instead = 'for (;;) {}';
    expect(await make(small, { widths: [40] })).toEqual({ error: 'picture_time' });
    expect(await make(small, { widths: [40] })).toMatchObject({ width: 40 });
  });

  it('three at once run one after the other, in their order', async () => {
    const order: number[] = [];
    const answers = await Promise.all(
      [31, 32, 33].map(async (side) => {
        const answer = await safePicture(pngOfRaster(quarters(side, side)), { widths: [16] });
        order.push(side);
        return answer;
      }),
    );
    expect(answers).toEqual([31, 32, 33].map((width) => expect.objectContaining({ width })));
    expect(order).toEqual([31, 32, 33]);
    expect(seen.started).toHaveLength(6); // Two threads for each picture,
    expect(seen.most).toBe(1); // never two at a time.
  });

  it('picture_busy: too many waiting, or waited too long; a place comes free again', async () => {
    const make = createPictureMaker({ workMs: 1500, waiting: 2 });
    seen.instead = 'for (;;) {}';
    const running = make(small, { widths: [40] });
    await vi.waitFor(() => expect(seen.started).toHaveLength(1));
    expect(await make(small, { widths: [40], waitMs: 0 })).toEqual({ error: 'picture_busy' });
    const short = make(small, { widths: [40], waitMs: 100 });
    const long = make(small, { widths: [40] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await make(small, { widths: [40] })).toEqual({ error: 'picture_busy' });
    // What is refused anyway needs no turn.
    expect(await make(Buffer.from('GIF89a'), { widths: [40] })).toEqual({ error: 'picture_kind' });
    expect(await short).toEqual({ error: 'picture_busy' });
    const instead = make(small, { widths: [40] });
    expect(await running).toEqual({ error: 'picture_time' });
    expect(await long).toMatchObject({ width: 40 });
    expect(await instead).toMatchObject({ width: 40 });
  });

  it.each([
    ['ends', 'process.exit(1)'],
    ['throws', 'throw new Error("secret")'],
    ['answers nonsense', 'require("worker_threads").parentPort.postMessage(null)'],
    [
      'answers a picture of other sides',
      'const pixels = new ArrayBuffer(4); require("worker_threads").parentPort.postMessage({ pixels })',
    ],
    [
      'answers an error of its own',
      'require("worker_threads").parentPort.postMessage({ error: "<script>" })',
    ],
  ])('a thread that %s is picture_broken, and the next picture works', async (_, code) => {
    const print = [vi.spyOn(process.stdout, 'write'), vi.spyOn(process.stderr, 'write')];
    seen.instead = `console.log('noise'); console.error('noise'); ${code}`;
    expect(await errorOf(small, [40])).toBe('picture_broken');
    for (const spy of print) {
      expect(spy.mock.calls.filter(([text]) => /noise|secret/.test(String(text)))).toEqual([]);
      spy.mockRestore();
    }
    expect(await errorOf(small, [40])).toBe('made');
  });

  describe.each(['throws', 'tells'] as const)('a thread that cannot start (%s)', (how) => {
    it('is tried once more, whichever of the two it is', async () => {
      seen.unstarted = [how];
      expect(await errorOf(small, [40])).toBe('made');
      let count = 0;
      const nth = seen.unstarted;
      seen.unstarted = Object.assign(nth, { shift: () => (++count === 2 ? how : undefined) });
      expect(await errorOf(small, [40])).toBe('made');
      expect(count).toBe(4);
    });

    it('is picture_busy the second time, never picture_broken, and the next picture works', async () => {
      seen.unstarted = [how, how];
      expect(await errorOf(small, [40])).toBe('picture_busy');
      expect(seen.unstarted).toEqual([]);
      expect(await errorOf(small, [40])).toBe('made');
    });
  });

  // Node says `online` first, then opens the script.
  it('a thread that started and could not open its script is tried once more too', async () => {
    const thrown = 'throw Object.assign(new Error("too many open files"), { code: "EMFILE" })';
    seen.instead = thrown;
    expect(await errorOf(small, [40])).toBe('made');
    expect(seen.started).toHaveLength(3);
  });

  it('a codec that could not be opened says nothing of the picture either', async () => {
    seen.instead = 'require("worker_threads").parentPort.postMessage({ error: "picture_busy" })';
    expect(await errorOf(small, [40])).toBe('made');
    expect(seen.started).toHaveLength(3);
  });

  it('a thread gets bytes, numbers and its codecs, no environment and no flags', async () => {
    const file = withSegments(await jpegOf(raster(20, 20, () => [9, 9, 9, 255])), exif(6));
    expect(await errorOf(file, [16])).toBe('made');
    expect(seen.started).toHaveLength(2);
    for (const { options, url } of seen.started) {
      expect(url).toMatch(/\/images\/picture-worker\.mjs$/);
      expect(options).toMatchObject({ env: {}, execArgv: [], stdout: true, stderr: true });
      expect(options.resourceLimits).toBeDefined();
    }
    // Only the first thread sees the file.
    const [decode, make] = seen.started.map((s) => Object.keys(s.options.workerData as object));
    expect(decode).toContain('file');
    expect(make).not.toContain('file');
    // Each gets the codecs of its own work, compiled.
    const given = seen.started.map((s) => (s.options.workerData as { codecs: object }).codecs);
    expect(given.map((c) => Object.keys(c))).toEqual([['jpeg'], ['encode', 'resize']]);
    for (const module of given.flatMap((c) => Object.values(c)))
      expect(module).toBeInstanceOf(WebAssembly.Module);
  });
});
