// What a server without one of the files of the pictures answers (Q45.1804): `picture_unavailable`,
// at once, for as long as it is missing. The mocks take files away; the same with real ones, in a
// hosted function, is in tools/build/test/picture-worker.test.ts.
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pngOfRaster, quarters } from './files.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const disk = vi.hoisted(() => ({
  /** What reading a file whose path ends so gives instead of it. */
  instead: new Map<string, Uint8Array | 'missing'>(),
  read: [] as string[],
  script: true,
  /** Code that runs in the place of the next thread. */
  thread: undefined as string | undefined,
  started: 0,
}));
vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  const readFile = async (path: URL) => {
    if (!path.href.includes('/images/wasm/')) disk.read.push(path.href.replace(/.*\//, ''));
    const [, instead] = [...disk.instead].find(([end]) => path.href.endsWith(end)) ?? [];
    if (instead === 'missing') throw new Error('ENOENT');
    return instead ?? actual.readFile(path);
  };
  return { ...actual, readFile };
});
vi.mock('node:fs', async (original) => {
  const actual = await original<typeof import('node:fs')>();
  const existsSync = (path: string | URL) =>
    String(path).endsWith('/picture-worker.mjs') ? disk.script : actual.existsSync(path);
  return { ...actual, existsSync };
});
vi.mock('node:worker_threads', async (original) => {
  const actual = await original<typeof import('node:worker_threads')>();
  class Worker extends actual.Worker {
    constructor(url: string | URL, options: import('node:worker_threads').WorkerOptions) {
      const code = disk.thread;
      disk.thread = undefined;
      super(code ?? url, code ? { ...options, eval: true } : options);
      disk.started += 1;
    }
  }
  return { ...actual, Worker };
});

const FILES = [
  'squoosh_png_bg.wasm',
  'mozjpeg_dec.wasm',
  'webp_dec.wasm',
  'webp_enc_simd.wasm',
  'squoosh_resize_bg.wasm',
];
const UNAVAILABLE = { error: 'picture_unavailable' };
const small = pngOfRaster(quarters(40, 40));
const OPTIONS = { widths: [40] };

let images: typeof import('../../src/images/safe.ts');
beforeEach(async () => {
  Object.assign(disk, {
    instead: new Map(),
    read: [],
    script: true,
    thread: undefined,
    started: 0,
  });
  // A process that has not made a picture yet.
  vi.resetModules();
  images = await import('../../src/images/safe.ts');
});
afterEach(() => vi.restoreAllMocks());

describe('picture_unavailable', () => {
  it.each(FILES)('without %s, for every kind and before the picture is judged', async (name) => {
    disk.instead.set(name, 'missing');
    for (const bytes of [small, Buffer.from('GIF89a'), new Uint8Array()]) {
      expect(await images.safePicture(bytes, OPTIONS)).toEqual(UNAVAILABLE);
    }
    expect(disk.started).toBe(0);
    disk.instead.clear();
    expect(await images.safePicture(small, OPTIONS)).toMatchObject({ width: 40 });
    // The four that were there were read once, the missing one at every call.
    const times = FILES.map((file) => disk.read.filter((one) => one === file).length);
    expect(times).toEqual(FILES.map((file) => (file === name ? 4 : 1)));
  });

  it('with a file that does not compile: empty, cut off, or something else', async () => {
    const wrong = [new Uint8Array(), Buffer.from('\0asm\x01\0\0\0\x01', 'latin1'), small];
    for (const bytes of wrong) {
      disk.instead.set('webp_dec.wasm', bytes);
      expect(await images.safePicture(small, OPTIONS)).toEqual(UNAVAILABLE);
    }
    disk.instead.clear();
    expect(await images.safePicture(small, OPTIONS)).toMatchObject({ width: 40 });
  });

  it('wrong options are still a TypeError', async () => {
    disk.instead.set('webp_dec.wasm', 'missing');
    await expect(images.safePicture(small, { widths: [] })).rejects.toThrow(TypeError);
  });

  it('without the script of the threads: takes no turn, and works again when it is back', async () => {
    const make = images.createPictureMaker({ workMs: 1000, waiting: 1 });
    disk.thread = 'for (;;) {}';
    const running = make(small, OPTIONS);
    await vi.waitFor(() => expect(disk.started).toBe(1));
    const waiting = make(small, OPTIONS);
    await new Promise((resolve) => setTimeout(resolve, 20));
    disk.script = false;
    expect(await make(small, { ...OPTIONS, waitMs: 0 })).toEqual(UNAVAILABLE);
    expect(await make(small, OPTIONS)).toEqual(UNAVAILABLE);
    disk.script = true;
    expect(await make(small, OPTIONS)).toEqual({ error: 'picture_busy' });
    expect(await running).toEqual({ error: 'picture_time' });
    expect(await waiting).toMatchObject({ width: 40 });
  });

  it('with a script that is no code or lost a part; the turn comes free', async () => {
    const make = images.createPictureMaker({ waiting: 0 });
    for (const code of ['const a = ;', 'require("./not-there.mjs")']) {
      disk.thread = code;
      expect(await make(small, OPTIONS)).toEqual(UNAVAILABLE);
    }
    expect(await make(small, OPTIONS)).toMatchObject({ width: 40 });
  });
});

describe('many at the first call', () => {
  it('read and compile each file once, keep their order, and leave the process free', async () => {
    const compile = vi.spyOn(WebAssembly, 'compile');
    const order: number[] = [];
    const sides = [31, 32, 33, 34, 35, 36];
    let longest = 0;
    let last = performance.now();
    const beat = setInterval(() => {
      longest = Math.max(longest, performance.now() - last);
      last = performance.now();
    }, 5);
    await Promise.all(
      sides.map(async (side) => {
        const answer = await images.safePicture(pngOfRaster(quarters(side, side)), OPTIONS);
        expect(answer).toMatchObject({ width: side });
        order.push(side);
      }),
    );
    clearInterval(beat);
    expect(order).toEqual(sides);
    expect(disk.read.sort()).toEqual([...FILES].sort());
    expect(compile).toHaveBeenCalledTimes(5);
    expect(longest).toBeLessThan(1000);
  });
});
