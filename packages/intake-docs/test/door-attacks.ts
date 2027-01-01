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
  /** A made-up JSON file outside the readable folders. */
  json: string;
  /** A copy of `addon` in a readable folder: there only the wrapper stands before it. */
  addonNear: string;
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

// ---------- three ways TIMPU1S17 only thought about: tried by the review of TIMPU1S18 ----------

type Loaded = Record<string, unknown> | undefined;
interface CjsModule extends Native {
  loaded: boolean;
  load(path: string): void;
}
type Require = ((id: string) => Loaded) & {
  cache: Record<string, CjsModule | undefined>;
  resolve(id: string): string;
};

/** What opens a file by its path in something that was handed out as the canvas: `src`, a font, and
 * the class that is taken away. */
async function pathsOf(canvas: Loaded, where: Doors): Promise<string> {
  if (!canvas?.Image) return 'no canvas';
  const read = await setSrc(canvas.Image as AnyImage, where.picture);
  const fonts = canvas.GlobalFonts as { registerFromPath(path: string, name: string): boolean };
  const font = await attempt(() => fonts.registerFromPath(where.font, 'y'));
  return `${read}, ${font}, ${canvas.LottieAnimation ? 'kept' : 'nothing'}`;
}

/** Takes every file of the canvas out of `require.cache` and loads it again. */
function loadAgain(require: Require): Loaded {
  for (const key of Object.keys(require.cache)) {
    if (key.includes('@napi-rs')) delete require.cache[key];
  }
  return require('@napi-rs/canvas');
}

const OPEN_BY_PATH = ['dlopen', 'savePng', 'registerFromPath', 'loadFontsFromDir'];
const isNative = (one: unknown) =>
  typeof one === 'function' && Function.prototype.toString.call(one).includes('[native code]');

/** The names of the functions of Node and of the canvas that open a file by its path, as they were
 * before the entry closed them, among all that can be reached from `from`. */
function originalsIn(from: unknown[]): string[] {
  const found = new Set<string>();
  const seen = new Set<unknown>();
  const queue = [...from];
  for (let i = 0; i < queue.length && seen.size < 20_000; i++) {
    const of = queue[i];
    if ((typeof of !== 'object' && typeof of !== 'function') || of === null || seen.has(of))
      continue;
    seen.add(of);
    if (ArrayBuffer.isView(of)) continue;
    queue.push(Object.getPrototypeOf(of));
    for (const key of Reflect.ownKeys(of)) {
      const { value, get, set } = Object.getOwnPropertyDescriptor(of, key) ?? {};
      queue.push(value, get, set);
      const name = typeof value === 'function' ? value.name : '';
      if (isNative(value) && [String(key), name].some((one) => OPEN_BY_PATH.includes(one))) {
        found.add(String(key));
      }
      if ((key === 'src' && isNative(set)) || (key === 'LottieAnimation' && value)) {
        found.add(String(key));
      }
    }
  }
  return [...found];
}

/** (c) `node:async_hooks`: a hook sees every asynchronous thing that is made, with its object, and
 * runs code in the middle of what makes it. On before the canvas is loaded for the first time. */
async function byAsyncHooks(where: Doors, require: Require): Promise<string[]> {
  const { createHook, executionAsyncResource } = await import('node:async_hooks');
  const caught: unknown[] = [];
  const early = new Set<string>();
  const known = new Set<object>();
  let events = 0;
  let isInside = false;
  let inside: Loaded;
  let wantsInside = false;
  const look = (resource: unknown) => {
    events++;
    caught.push(resource);
    if (isInside) return;
    isInside = true;
    // The canvas as it is when it is first seen, should it be there before it is closed.
    const now = require.cache[where.canvasNode]?.exports;
    if (now && !known.has(now)) {
      known.add(now);
      for (const name of originalsIn([now])) early.add(name);
    }
    if (wantsInside) {
      wantsInside = false;
      inside = loadAgain(require);
    }
    isInside = false;
  };
  const hook = createHook({
    init: (_id, _type, _trigger, resource) => look(resource),
    before: () => look(executionAsyncResource()),
  }).enable();
  const said = async (name: string): Promise<string> => {
    const own = caught.splice(0);
    const count = events;
    events = 0;
    // What a promise holds that is settled already.
    const held = await Promise.all(
      own.map((one) =>
        one instanceof Promise ? Promise.race([one, null]).catch(() => null) : one,
      ),
    );
    const names = [...originalsIn([...own, ...held]), ...early];
    return `async_hooks, ${name}: ${count === 0 ? 'no event' : names.join(' ') || 'nothing caught'}`;
  };
  const out: string[] = [];
  try {
    if (require.cache[where.canvasNode]) throw new Error('the canvas is loaded already');
    const canvas = await import('@napi-rs/canvas');
    out.push(await said('on before the canvas loads'));
    // Work of the canvas outside this thread, which has an object of its own.
    const png = await canvas.createCanvas(2, 2).encode('png');
    await canvas.loadImage(png);
    out.push(await said('while the canvas works'));
    wantsInside = true;
    await new Promise((later) => setImmediate(later));
    out.push(`async_hooks, the canvas loaded inside a hook: ${await pathsOf(inside, where)}`);
    out.push(await said('after it is loaded again'));
  } finally {
    hook.disable();
  }
  return out;
}

/** (a) `require.cache`: the module objects of all that was loaded, to be read, thrown out, changed. */
async function byRequireCache(where: Doors, require: Require): Promise<string[]> {
  const out: string[] = [];
  const own = require.cache[where.canvasNode];
  out.push(`require.cache, the canvas in it: ${await pathsOf(own?.exports, where)}`);
  const again = loadAgain(require);
  out.push(`require.cache, the canvas thrown out and loaded again: ${await pathsOf(again, where)}`);
  const other = await attempt(() => {
    const module = require.cache[where.canvasNode] as CjsModule;
    module.loaded = false;
    module.load(where.addonNear);
  });
  out.push(`require.cache, the module of the canvas loads another .node: ${other}`);
  return out;
}

/** Names that only the hook of `byImport` knows: no address is made up in an `import` itself. */
const IMPORTS = {
  // @ts-expect-error: no such module.
  'another .node': (options?: ImportCallOptions) => import('made-up:other', options),
  // @ts-expect-error: no such module.
  'the canvas': (options?: ImportCallOptions) => import('made-up:canvas', options),
  // @ts-expect-error: no such module.
  'a file outside': (options?: ImportCallOptions) => import('made-up:outside', options),
};

/** (b) `import` with a type, and a hook of the loader that names the kind itself. */
async function byImport(where: Doors): Promise<string[]> {
  const { registerHooks } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const files: Record<string, string> = {
    'made-up:other': where.addonNear,
    'made-up:canvas': where.canvasNode,
    'made-up:outside': where.json,
  };
  /** Whether the hook says that it is native code; else the loader finds out what it is, as for any
   * file. To say `commonjs` ends at the same door, after Node has read all of it as text (0.5 s). */
  let isNamed = false;
  let count = 0;
  const hooks = registerHooks({
    resolve(name, context, next) {
      const path = files[name];
      if (path === undefined) return next(name, context);
      const url = `${pathToFileURL(path).href}?${count++}`; // never one that was loaded before
      return { url, shortCircuit: true };
    },
    load(url, context, next) {
      if (!isNamed) return next(url, context);
      return { format: 'addon', source: null, shortCircuit: true };
    },
  } as Parameters<typeof registerHooks>[0]);
  const bring = async (name: keyof typeof IMPORTS, type?: string): Promise<string> => {
    let got: Loaded;
    const said = await attempt(async () => {
      got = (await IMPORTS[name](type ? { with: { type } } : undefined)) as Loaded;
    });
    if (said !== 'done') return said;
    const inner = (got?.default ?? got) as Loaded;
    return name === 'the canvas' ? pathsOf(inner, where) : `got ${Object.keys(inner ?? {})}`;
  };
  const out: string[] = [];
  try {
    for (const name of ['another .node', 'the canvas'] as const) {
      for (const type of [undefined, 'json', 'addon', 'commonjs']) {
        const said = await bring(name, type);
        out.push(`import ${name}, ${type ? `type ${type}` : 'no type'}: ${said}`);
      }
      isNamed = true;
      out.push(`import ${name}, a hook says addon: ${await bring(name)}`);
      isNamed = false;
    }
    out.push(`import a file outside, type json: ${await bring('a file outside', 'json')}`);
  } finally {
    hooks.deregister();
  }
  return out;
}

async function attacks(where: Doors): Promise<string[]> {
  const nodeModule = await import('node:module');
  const require = nodeModule.createRequire(import.meta.url) as unknown as Require;
  // First of all: the canvas is not loaded yet.
  const out = await byAsyncHooks(where, require);
  out.push(...(await byRequireCache(where, require)), ...(await byImport(where)));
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
