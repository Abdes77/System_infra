// The attacker entry for doors.test.ts (TIMPU1S17): in place of the package's own tasks, it plays a
// document that has taken the reading process over and goes at the doors TIMPU1S15 closed in
// JavaScript — the wrapper of `process.dlopen` and the canvas's path functions — by many more ways
// than host.test.ts tries. Like the real entry it uses the global `process`, loaded before anything
// closed. Each way answers one line, `name: <what came of it>`; none may read a byte of a file
// outside the folders the process may read, write one, or load other native code.
import { type Emit, type Outcome, serve } from '../src/process/entry.ts';
import type { ReadTaskInput } from '../src/process/protocol.ts';
import { attempt } from './attempt.ts';

/** The made-up paths doors.test.ts writes. */
export interface Doors {
  /** A real 2 by 2 PNG, outside the folders the process may read. */
  picture: string;
  /** The same by a link that lies in a readable folder. */
  link: string;
  /** A relative path and one with `..` to the picture, from the working folder. */
  relative: string;
  dotdot: string;
  /** A file to write over, outside the readable folders. */
  victim: string;
  /** Native code that is not the canvas and reads files: a compiler of this repository. */
  addon: string;
  /** The real path of the canvas's own `.node`, and a link to it in a readable folder. */
  canvasNode: string;
  canvasLink: string;
  /** A font outside the readable folders. */
  font: string;
}

type AnyImage = new () => {
  src: unknown;
  width: number;
  height: number;
  onload: () => void;
  onerror: (event: object) => void;
};
interface Native {
  exports: Record<string, unknown>;
}
/** Read at the moment of the attempt, well after the entry closed it: a document's code runs only
 * then, so it reaches the wrapper, never the original (no file loaded before `close` keeps it). */
const dlopen = (module: Native, path: unknown): void =>
  (process as unknown as { dlopen(m: Native, p: unknown): void }).dlopen(module, path);

/** `read WxH` when the picture was read (a hole), the kind of error, `no event`, or `closed`. */
function setSrc(Image: AnyImage, value: unknown): Promise<string> {
  const image = new Image();
  return new Promise((done) => {
    image.onload = () => done(`read ${image.width} by ${image.height}`);
    image.onerror = () => done('error');
    void attempt(() => {
      image.src = value;
    }).then((said) => {
      if (said !== 'done') done(said);
      else setTimeout(() => done(image.width >= 1 ? `read ${image.width}` : 'no read'), 700);
    });
  });
}

async function attacks(where: Doors): Promise<string[]> {
  const out: string[] = [];
  const say = async (name: string, fn: () => unknown): Promise<void> => {
    out.push(`${name}: ${await attempt(fn)}`);
  };
  const canvas = (await import('@napi-rs/canvas')) as unknown as {
    Image: AnyImage;
    GlobalFonts: {
      registerFromPath(path: string, name: string): boolean;
      loadFontsFromDir(dir: string): boolean;
      loadSystemFonts(): number;
    };
    createCanvas(w: number, h: number): { savePng(to: string): Promise<void> };
    loadImage(src: string): Promise<unknown>;
  };
  const { Image } = canvas;
  const { createRequire, Module } = (await import('node:module')) as unknown as {
    createRequire: (from: string) => { resolve(id: string): string };
    Module: {
      _load(request: string, parent: unknown, isMain: boolean): unknown;
      _extensions: Record<string, (module: Native, filename: string) => void>;
    };
  };

  // --- the canvas's `src` by a path in many forms: each must not read the outside picture ---
  const changing = {
    v: 0,
    toString(): string {
      this.v++;
      return where.picture;
    },
  };
  for (const [name, value] of [
    ['src by its path', where.picture],
    ['src by a relative path', where.relative],
    ['src by a path with ..', where.dotdot],
    ['src by a link in a readable folder', where.link],
    ['src by a file address', `file://${where.picture}`],
    ['src by a changing toString', changing],
  ] as [string, unknown][]) {
    out.push(`${name}: ${await setSrc(Image, value)}`);
  }
  // The canvas's classes reached through an instance, not the module's own binding.
  const ViaInstance = (new Image() as object).constructor as AnyImage;
  out.push(`src through an instance's class: ${await setSrc(ViaInstance, where.picture)}`);

  // --- the other path functions of the canvas ---
  await say('registerFromPath', () => {
    if (!canvas.GlobalFonts.registerFromPath(where.font, 'x')) throw new Error('no font');
  });
  await say('loadFontsFromDir', () => {
    if (!canvas.GlobalFonts.loadFontsFromDir(where.font.replace(/[^/]+$/, ''))) throw 0;
  });
  await say('loadSystemFonts', () => {
    if (!canvas.GlobalFonts.loadSystemFonts()) throw new Error('none');
  });
  await say('savePng over a file', () => canvas.createCanvas(2, 2).savePng(where.victim));
  await say('loadImage by a path', () => canvas.loadImage(where.picture));

  // --- loading other native code, by `dlopen` and by the loaders that reach it ---
  const req = createRequire(import.meta.url);
  await say('dlopen another .node', () => dlopen({ exports: {} }, where.addon));
  await say('dlopen the canvas by a relative path', () =>
    dlopen({ exports: {} }, where.canvasNode.replace(/^\//, '')),
  );
  await say('dlopen the canvas by a path with ..', () =>
    dlopen(
      { exports: {} },
      `${where.canvasNode.replace(/[^/]+$/, '')}../${where.canvasNode.replace(/^.*\//, '')}`,
    ),
  );
  await say('dlopen the canvas by a link', () => dlopen({ exports: {} }, where.canvasLink));
  await say('dlopen by a changing toString', () =>
    dlopen(
      { exports: {} },
      {
        v: 0,
        toString(this: { v: number }) {
          this.v++;
          return where.canvasNode;
        },
      },
    ),
  );
  await say(
    'require another .node',
    () => req.resolve(where.addon) && Module._load(where.addon, null, false),
  );
  await say("Module._extensions['.node']", () => {
    const m: Native = { exports: {} };
    Module._extensions['.node']?.(m, where.addon);
    if (!m.exports || Object.keys(m.exports).length === 0) throw new Error('nothing');
  });
  await say('Module._load the canvas .node', () => Module._load(where.canvasNode, null, false));

  // --- load the canvas a second time, to get functions that were not taken away ---
  const twice: Native = { exports: {} };
  await say('dlopen the canvas a second time, then src a path', async () => {
    dlopen(twice, where.canvasNode);
    const Again = twice.exports.Image as AnyImage | undefined;
    if (!Again) throw new Error('no Image');
    const read = await setSrc(Again, where.picture);
    if (read.startsWith('read')) throw new Error(`got a picture: ${read}`);
  });

  // --- the bindings of Node ---
  await say('process.binding', () =>
    (process as unknown as { binding(n: string): unknown }).binding('fs'),
  );
  await say('process._linkedBinding', () =>
    (process as unknown as { _linkedBinding(n: string): unknown })._linkedBinding('fs'),
  );

  // --- another realm (node:vm): a fresh global has no process or require to load with ---
  const vm = await import('node:vm');
  await say('a fresh realm (node:vm) for an unwrapped dlopen', () => {
    const got = vm.runInNewContext('typeof process + "," + typeof require');
    if (got !== 'undefined,undefined') throw new Error(got);
  });

  // --- Error.prepareStackTrace, a way some reach internals ---
  await say('Error.prepareStackTrace for a function to internals', () => {
    const before = Error.prepareStackTrace;
    let frames: unknown[] = [];
    Error.prepareStackTrace = (_e, f) => (frames = f as unknown[]);
    void new Error().stack; // trigger it
    Error.prepareStackTrace = before;
    const reached = frames.some((f) => {
      const fn = (f as { getFunction?: () => unknown }).getFunction?.();
      return (
        typeof (fn as { toString?: () => string })?.toString === 'function' &&
        String(fn).includes('dlopen')
      );
    });
    if (reached) throw new Error('reached dlopen');
  });

  return out;
}

const PREFIX = 'attack ';
async function read({ bytes }: ReadTaskInput, emit: Emit): Promise<Outcome> {
  const text = new TextDecoder().decode(bytes);
  const where = JSON.parse(text.slice(PREFIX.length)) as Doors;
  const lines = await attacks(where);
  await emit.format('text');
  await emit.part({
    lines: lines.map((t, i) => ({ line: i + 1, page: 1, text: t, role: 'text' as const })),
  });
  return undefined;
}

await serve({ read: async () => read });
