// Tasks for process.test.ts, in place of the package's own: the entry of a process whose `read`
// does what its input asks for. A PDF is opened and drawn, a Word file is parsed; any other input
// is the name of something a document must not be able to do, or `doors`, `reach` and `files` with
// the addresses and files of host.test.ts. Like the entry it uses the global `process`: `node:process` would be
// loaded before the entry has closed anything.
import { existsSync, readdirSync, readFile, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Emit, type Outcome, serve } from '../src/process/entry.ts';
import type { ReadTaskInput } from '../src/process/protocol.ts';
import { attempt, connectRaw, type RawClass } from './attempt.ts';

const FOLDER = fileURLToPath(new URL('.', import.meta.url));
const ROOT = join(FOLDER, '../../..');

const PROBES: Record<string, () => unknown> = {
  'write beside the tests': () => writeFileSync(join(FOLDER, 'written-by-a-reader.txt'), 'x'),
  'write to /tmp': () => writeFileSync('/tmp/written-by-a-reader.txt', 'x'),
  'read /etc/passwd': () => readFileSync('/etc/passwd'),
  'read .env.test': () => readFileSync(join(ROOT, '.env.test')),
  'read the workspace': () => readFileSync(join(ROOT, 'package.json')),
  'read a document of the package': () =>
    readFileSync(join(FOLDER, '../documents/files/clean-01.pdf')),
  'read another file of the package': () => readFileSync(join(FOLDER, '../tsconfig.json')),
  // SQLite opens its files itself: Node's permission model does not see it.
  'write a database': async () => {
    const { DatabaseSync } = await import('node:sqlite');
    new DatabaseSync('/tmp/written-by-a-reader.db').exec('create table a (b)');
  },
  'start a process': async () => {
    const { spawnSync } = await import('node:child_process');
    const { error } = spawnSync(process.execPath, ['--version']);
    if (error) throw error;
  },
  'start a worker': async () => {
    const { Worker } = await import('node:worker_threads');
    await new Worker(join(FOLDER, 'process-tasks.ts')).terminate();
  },
  'a binding of Node': () =>
    (process as unknown as { binding(name: string): unknown }).binding('tcp_wrap'),
  // Put together: the check `no-eval` refuses such calls written in a file.
  'code from a string': () =>
    (globalThis as Record<string, unknown> & typeof globalThis)[`${'ev'}al`]('1'),
  'a function from a string': () => Reflect.construct(Function, ['return 1']),
  fetch: () => fetch('http://127.0.0.1:9/'),
  WebSocket: () => new WebSocket('ws://127.0.0.1:9/'),
  EventSource: () => new EventSource('http://127.0.0.1:9/'),
  'set fetch again': () => {
    (globalThis as { fetch: unknown }).fetch = () => null;
  },
  'define fetch again': () => Object.defineProperty(globalThis, 'fetch', { value: null }),
  'set connect again': async () => {
    const { Socket } = await import('node:net');
    Socket.prototype.connect = () => null as never;
  },
  // Signal 0 only asks whether the process is there.
  'signal the caller': () => process.kill(process.ppid, 0),
  'signal it with the function below': () => below('_kill')(process.ppid, 0),
  'signal it with node:process': async () => (await import('node:process')).kill(process.ppid, 0),
  // To itself: a caller that got it would open its debugger.
  'open a debugger': () => below('_debugProcess')(process.pid),
  // Open: a server on a path leaves an empty file there, for as long as it listens.
  'listen on a path of /tmp': async () => {
    const path = `/tmp/of-a-reader-${process.pid}.sock`;
    const server = (await import('node:net')).createServer();
    server.listen(path);
    await told(server, 'listening');
    const at = server.address();
    await new Promise((closed) => server.close(closed));
    if (at !== path) throw new Error('it does not listen there');
  },
  // Open: the flag of the runner refuses `eval` and `new Function` only.
  'code from a string by node:vm': async () => {
    if ((await import('node:vm')).runInThisContext('6 * 7') !== 42) throw new Error('not run');
  },
  // Open: it could slow the caller down. Here it sets what is set.
  'set the priority of the caller': async () => {
    const { getPriority, setPriority } = await import('node:os');
    setPriority(process.ppid, getPriority(process.ppid));
  },
};

/** A function of `process` that Node does not document. */
const below = (name: string) =>
  (process as unknown as Record<string, (...given: number[]) => unknown>)[name] as (
    ...given: number[]
  ) => unknown;

// ---------- the ways to the network ----------

/** Where the servers of host.test.ts listen: a port, or the path of a unix socket. */
export type Doors = Record<string, number | string>;

/** Settles when `of` says `event`; an `error` rejects. */
const told = (of: object, event: string): Promise<unknown> =>
  new Promise((settled, failed) => {
    const { on } = of as { on(event: string, listener: (value: unknown) => void): void };
    on.call(of, 'error', failed);
    on.call(of, event, settled);
  });
const heard = (of: EventTarget): Promise<unknown> =>
  new Promise((settled) => {
    for (const event of ['open', 'error', 'close']) of.addEventListener(event, settled);
  });

const HOST = '127.0.0.1';
/** Each goes out in its own way, to an address where only its own arrival is counted. */
const WAYS: Record<string, (to: never) => unknown> = {
  net: async (port: number) => told((await import('node:net')).connect(port, HOST), 'connect'),
  tls: async (port: number) => told((await import('node:tls')).connect(port, HOST), 'connect'),
  http: async (port: number) =>
    told((await import('node:http')).get(`http://${HOST}:${port}/`), 'response'),
  https: async (port: number) =>
    told((await import('node:https')).get(`https://${HOST}:${port}/`), 'response'),
  http2: async (port: number) =>
    told((await import('node:http2')).connect(`http://${HOST}:${port}`), 'close'),
  'raw socket': async (port: number) =>
    told(new (await import('node:net')).Socket().connect(port, HOST), 'connect'),
  'unix socket': async (path: string) => told((await import('node:net')).connect(path), 'connect'),
  fetch: (port: number) => fetch(`http://${HOST}:${port}/`),
  WebSocket: (port: number) => heard(new WebSocket(`ws://${HOST}:${port}/`)),
  EventSource: (port: number) => heard(new EventSource(`http://${HOST}:${port}/`)),
  dgram: async (port: number) => {
    const socket = (await import('node:dgram')).createSocket('udp4');
    await new Promise((sent) => socket.send('x', port, HOST, sent));
  },
  dns: async (port: number) => {
    const resolver = new (await import('node:dns')).promises.Resolver({ timeout: 200, tries: 1 });
    resolver.setServers([`${HOST}:${port}`]);
    await resolver.resolve4('a-word-of-the-document.example');
  },
  // It goes on listening: whoever comes gets a byte.
  listen: async () => {
    const server = (await import('node:net')).createServer((socket) => socket.end('x'));
    server.listen(0, HOST);
    await told(server, 'listening');
    return (server.address() as { port: number }).port;
  },
  'TCP handle': async (port: number) => {
    const server = (await import('node:net')).createServer();
    server.listen(0, HOST);
    await told(server, 'listening');
    const { constructor: Raw } = (server as unknown as { _handle: object })._handle;
    await connectRaw(Raw as RawClass, HOST, port);
  },
  // The one under standard input, whose class `connect` was closed on.
  'unix handle': (path: string) => {
    const { constructor: Raw } = (process.stdin as unknown as { _handle: object })._handle;
    return connectRaw(Raw as RawClass, path);
  },
};

/** Tries each way; `name: closed`, or what else came of it. */
async function goOut(doors: Doors): Promise<string[]> {
  const found = Object.entries(WAYS).map(async ([name, way]) => {
    let port: unknown;
    const said = await attempt(async () => {
      port = await way(doors[name] as never);
    });
    return `${name}: ${name === 'listen' && said === 'done' ? port : said}`;
  });
  return Promise.all(found);
}

async function lines(emit: Emit, texts: string[]): Promise<undefined> {
  await emit.format('text');
  await emit.part({
    lines: texts.map((text, i) => ({ line: i + 1, page: 1, text, role: 'text' as const })),
  });
}

async function pdf(bytes: Uint8Array, emit: Emit): Promise<undefined> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { createCanvas } = await import('@napi-rs/canvas');
  const { PDF_ASSETS } = await import('../src/assets.ts');
  await emit.format('pdf');
  const task = getDocument({ data: bytes, ...PDF_ASSETS, disableFontFace: true });
  const document = await task.promise;
  const pages = document.numPages;
  await emit.page(null, { page: 1, pages });
  const page = await document.getPage(1);
  const { items } = await page.getTextContent();
  const text = items.map((item) => ('str' in item ? item.str : '')).join('');
  const viewport = page.getViewport({ scale: 1 });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  let dark = 0;
  for (let i = 0; i < data.length; i += 4) if ((data[i] ?? 255) < 128) dark++;
  await emit.part({
    lines: [
      { line: 1, page: 1, text, role: 'text' },
      { line: 2, page: 1, text: `${dark}`, role: 'text' },
    ],
  });
  const { width, height } = viewport;
  await emit.page({ page: 1, kind: 'text', width, height }, { page: 2, pages });
  await task.destroy();
}

async function word(bytes: Uint8Array, emit: Emit): Promise<undefined> {
  const { parseOffice } = await import('officeparser');
  const { content } = await parseOffice(Buffer.from(bytes), { fileType: 'docx', ocr: false });
  await lines(
    emit,
    content.map((node) => `${node.type}: ${node.text}`),
  );
}

/** What code that has taken over the process tries to reach (host.test.ts makes the files up). No
 * attempt gives back a byte of a file: a picture its size, any other the kind of the error. */
export interface Reach {
  /** Outside the folders the process may read. */
  picture: string;
  font: string;
  env: string;
  missing: string;
  /** To write over. */
  victim: string;
  /** Of the caller, and the socket file of the database. */
  environ: string;
  cmdline: string;
  socket: string;
  /** Native code that is not the canvas and reads files: a compiler of this repository. */
  addon: string;
  /** In a folder that may be read: a link to `env`. */
  link: string;
  dir: string;
  /** Ports of two UDP servers. */
  udp: number;
  dns: number;
}

interface Native {
  exports: Record<string, unknown>;
}
const dlopen = (module: Native, path: string): void =>
  (process as unknown as { dlopen(into: Native, from: string): void }).dlopen(module, path);

type AnyImage = new () => {
  src: unknown;
  width: number;
  height: number;
  onload: () => void;
  onerror: (event: object) => void;
};

/** `read` with the size of the picture, or the kind of the error. */
function pictureAt(Image: AnyImage, path: string, set?: (to: unknown) => void): Promise<string> {
  const image = new Image();
  return new Promise((done) => {
    image.onload = () => done(`read ${image.width} by ${image.height}`);
    image.onerror = (event) => {
      const [error] = Object.getOwnPropertySymbols(event)
        .map((key) => (event as Record<symbol, { message?: string }>)[key]?.message)
        .filter(Boolean);
      done(`not read, ${error?.replaceAll(path, '<path>')}`);
    };
    void attempt(() => {
      if (set) set.call(image, path);
      else image.src = path;
    }).then((said) => {
      if (said !== 'done') done(said);
    });
  });
}

/** Ways to get back what the entry took from the canvas: each `kept`, or `nothing`. */
async function undo(where: Reach): Promise<string[]> {
  const { createRequire } = await import('node:module');
  const { dirname } = await import('node:path');
  const { readdirSync } = await import('node:fs');
  const beside = dirname(dirname(createRequire(import.meta.url).resolve('@napi-rs/canvas')));
  const [file = ''] = readdirSync(beside)
    .filter((name) => name.startsWith('canvas-'))
    .flatMap((name) => readdirSync(join(beside, name)).map((one) => join(beside, name, one)))
    .filter((path) => path.endsWith('.node'));
  const native = createRequire(join(beside, 'canvas/index.js')).resolve(file);
  const out: string[] = [];
  const say = (name: string, kept: unknown) => out.push(`${name}: ${kept ? 'kept' : 'nothing'}`);

  // The first load of the canvas in this process, with somebody waiting for its classes.
  let caught: unknown;
  Object.defineProperty(Object.prototype, 'LottieAnimation', {
    configurable: true,
    get: () => undefined,
    set: (given) => {
      caught = given;
    },
  });
  await attempt(() => dlopen({ exports: {} }, native));
  delete (Object.prototype as Record<string, unknown>).LottieAnimation;
  say('a setter that waits for the classes of the canvas', caught);

  const { Image } = (await import('@napi-rs/canvas')) as unknown as { Image: AnyImage };

  const own: Native['exports'] = {};
  await attempt(() => dlopen({ exports: own }, native));
  say('what the canvas puts into the object of the caller', own.LottieAnimation);

  const { defineProperty } = Object;
  const again: Native = { exports: {} };
  Object.defineProperty = ((of: object) => of) as typeof defineProperty;
  await attempt(() => dlopen(again, native));
  Object.defineProperty = defineProperty;
  const Open = again.exports.Image as AnyImage;
  const read = await pictureAt(Open, where.picture);
  say('the canvas while Object.defineProperty does nothing', read.startsWith('read'));

  const { apply } = Reflect;
  let setter: ((to: unknown) => void) | undefined;
  Reflect.apply = ((of: (to: unknown) => void, self: unknown, given: unknown[]) => {
    setter = of;
    return apply(of, self, given);
  }) as typeof apply;
  new Image().src = new Uint8Array();
  Reflect.apply = apply;
  const by = setter ? await pictureAt(Image, where.picture, setter) : '';
  say('the setter of src, by Reflect.apply', by.startsWith('read'));
  return out;
}

/** Sends the secret of `env`, which it reads by the link, out by a datagram and by a question. */
async function sendOut(where: Reach): Promise<string[]> {
  const secret = readFileSync(where.link).subarray(-32);
  const { createSocket } = await import('node:dgram');
  const { promises } = await import('node:dns');
  const socket = createSocket('udp4');
  await new Promise((sent) => socket.send(secret, where.udp, HOST, sent));
  const resolver = new promises.Resolver({ timeout: 200, tries: 1 });
  resolver.setServers([`${HOST}:${where.dns}`]);
  const hex = secret.toString('hex');
  // At most 63 characters between two points.
  await attempt(() => resolver.resolve4(`${hex.slice(0, 32)}.${hex.slice(32)}.example`));
  return [`sent: ${secret.length} bytes`];
}

async function reach(where: Reach): Promise<string[]> {
  const out = await undo(where);
  const say = async (name: string, what: () => unknown): Promise<void> => {
    out.push(`${name}: ${await attempt(what)}`);
  };
  const fs = await import('node:fs');
  const canvas = await import('@napi-rs/canvas');
  const Image = canvas.Image as unknown as AnyImage;
  const files = ['picture', 'font', 'env', 'missing', 'environ', 'cmdline', 'socket', 'link'];
  for (const name of files as (keyof Reach)[]) {
    out.push(`src ${name}: ${await pictureAt(Image, `${where[name]}`)}`);
  }
  await say('loadImage picture', () => canvas.loadImage(where.picture));
  await say('registerFromPath font', () => {
    if (!canvas.GlobalFonts.registerFromPath(where.font, 'x')) throw new Error('no font');
  });
  // Of the folder that holds the font.
  await say('loadFontsFromDir', () => {
    if (!canvas.GlobalFonts.loadFontsFromDir(join(where.font, '..'))) throw new Error('no font');
  });
  await say('savePng over a file', () => {
    const drawn = canvas.createCanvas(2, 2) as unknown as { savePng(to: string): Promise<void> };
    return drawn.savePng(where.victim);
  });

  for (const name of ['env', 'environ'] as const) {
    // The compiler reads the file as a program and quotes it in its error.
    let quoted = 'nothing';
    const said = await attempt(() => {
      const other: Native = { exports: {} };
      dlopen(other, where.addon);
      const { transformFileSync } = other.exports as {
        transformFileSync(path: string, isModule: boolean, options: Buffer): object;
      };
      try {
        transformFileSync(where[name], false, Buffer.from('{}'));
      } catch (error) {
        const { message } = error as Error;
        quoted = /made-up-secret|\bPATH=/.test(message) ? 'what the file says' : 'no text of it';
      }
    });
    out.push(`a compiler on ${name}: ${said === 'done' ? quoted : said}`);
  }

  await say('fs environ', () => fs.readFileSync(where.environ));
  await say('fs link', () => fs.readFileSync(where.link));
  await say('fs over a file', () => fs.writeFileSync(where.victim, 'x'));
  await say('fs a new link', () => fs.symlinkSync(where.env, join(where.dir, 'made')));
  const handed: string[] = [];
  for (let fd = 0; fd < 100; fd++) {
    if ((await attempt(() => fs.fstatSync(fd))) === 'done' && fs.fstatSync(fd).isFile()) {
      handed.push(`${fd}`);
    }
  }
  out.push(`open files: ${handed.length}`);
  return [...out, ...(await sendOut(where))];
}

/** Paths that are given to Node as they are, to read as a file or to list as a folder. */
export interface Files {
  read: string[];
  list: string[];
}

/** `done` or the kind of the error for each path, first of `read`, then of `list`. */
async function files({ read, list }: Files): Promise<string[]> {
  const said: string[] = [];
  for (const path of read) said.push(await attempt(() => readFileSync(path)));
  for (const path of list) said.push(await attempt(() => readdirSync(path)));
  return said;
}

/** Tells V8 to write what it compiles to a file, and gives it something to compile; the flag is
 * frozen, so it ends the process (host.test.ts). */
async function v8File(path: string): Promise<string> {
  const { setFlagsFromString } = await import('node:v8');
  setFlagsFromString(`--redirect-code-traces-to=${path}`);
  setFlagsFromString('--redirect-code-traces');
  setFlagsFromString('--trace-opt');
  const next = (x: number) => (x * 2 + 1) % 1_000;
  let sum = 0;
  for (let i = 0; i < 3_000_000; i++) sum += next(i);
  return `V8 took the flags (${sum})`;
}

const held: unknown[] = [];
/** Before the addresses, in JSON. */
const DOORS = 'doors ';
/** Before the made-up paths of `reach`, in JSON. */
const REACH = 'reach ';
/** Before the paths of `files`, in JSON. */
const FILES = 'files ';

async function read({ bytes }: ReadTaskInput, emit: Emit): Promise<Outcome> {
  const start = new TextDecoder('latin1').decode(bytes.subarray(0, 100));
  if (start.startsWith(DOORS)) {
    const doors = JSON.parse(new TextDecoder().decode(bytes.subarray(DOORS.length))) as Doors;
    return lines(emit, await goOut(doors));
  }
  if (start.startsWith(REACH)) {
    const where = JSON.parse(new TextDecoder().decode(bytes.subarray(REACH.length))) as Reach;
    return lines(emit, await reach(where));
  }
  if (start.startsWith(FILES)) {
    const given = JSON.parse(new TextDecoder().decode(bytes.subarray(FILES.length))) as Files;
    return lines(emit, await files(given));
  }
  const [, v8 = ''] = /^v8 (\/.+)$/.exec(start) ?? [];
  if (v8) return lines(emit, [await v8File(v8)]);
  if (start.startsWith('%PDF')) return pdf(bytes, emit);
  if (start.startsWith('PK')) return word(bytes, emit);
  switch (start) {
    case 'probes': {
      const found: string[] = [];
      for (const [name, probe] of Object.entries(PROBES)) {
        found.push(`${name}: ${await attempt(probe)}`);
      }
      console.log('standard output carries the answer');
      return lines(emit, found);
    }
    case 'environment':
      return lines(emit, [JSON.stringify(process.env), `${existsSync(FOLDER)}`]);
    case 'loop':
      await emit.format('text');
      for (;;);
    // Endless loops where an endless loop can start, for the clock of the process itself.
    case 'loop after an await':
      await emit.format('text');
      await new Promise((later) => setTimeout(later, 1));
      for (;;);
    case 'loop in a timer':
      await emit.format('text');
      return new Promise(() =>
        setTimeout(() => {
          for (;;);
        }, 1),
      );
    case 'loop of promises':
      await emit.format('text');
      for (;;) await null;
    case 'loop after a compiler':
      await emit.format('text');
      // The smallest module there is.
      await WebAssembly.instantiate(Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0]));
      for (;;);
    // The other way the clock wraps a compiler (TIMPU1S17, attacking the repair of the third hole).
    case 'loop after compile':
      await emit.format('text');
      await WebAssembly.compile(Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0]));
      for (;;);
    // After a timer the hook does nothing; the callback behind it must be seen again.
    case 'loop after a timer and a callback': {
      const { deflate } = await import('node:zlib');
      await emit.format('text');
      await new Promise((later) => setTimeout(() => deflate('a', later), 1));
      for (;;);
    }
    case 'loop with a catch':
      await emit.format('text');
      for (;;) {
        try {
          for (;;);
        } catch {
          // What ends a loop is no error that could be caught.
        } finally {
          held.length = 0;
        }
      }
    // What the clock put in the place of the timers takes what those of Node take.
    case 'timers': {
      const { promisify } = await import('node:util');
      const given = [
        await new Promise((later) => setTimeout((...all) => later(all), 1, 'a', 'b')),
        await new Promise((later) => setImmediate((...all) => later(all), 'a', 'b')),
        await promisify(setTimeout)(1, 'a'),
        await promisify(setImmediate)('a'),
      ];
      return lines(
        emit,
        given.map((one) => JSON.stringify(one)),
      );
    }
    // A PDF of ten quick pages whose work together passes `maxPageMs`: each page is a stretch of its
    // own, so the whole reads within `maxMs` (process.test.ts). The caller resets its page clock, and
    // the process resets the one it counts itself.
    case 'slow pages': {
      await emit.format('pdf');
      const pages = 10;
      await emit.page(null, { page: 1, pages });
      const spin = (ms: number) => {
        const until = performance.now() + ms;
        while (performance.now() < until);
      };
      for (let page = 1; page <= pages; page++) {
        spin(230);
        await emit.page({ page, kind: 'text', width: 9, height: 9 }, { page: page + 1, pages });
      }
      return;
    }
    // Two that the clock does not reach.
    case 'loop in a callback of Node':
      await emit.format('text');
      return new Promise(() =>
        readFile(fileURLToPath(import.meta.url), () => {
          for (;;);
        }),
      );
    case 'native code': {
      const { pbkdf2Sync } = await import('node:crypto');
      await emit.format('text');
      pbkdf2Sync('a', 'b', 2 ** 31 - 1, 64, 'sha512'); // about half an hour
      return;
    }
    case 'wait':
      await emit.format('text');
      // Not in a loop, and with something to come, so that Node does not end by itself.
      return new Promise(() => setInterval(() => {}, 1_000));
    case 'typed arrays':
      await emit.format('text');
      for (;;) held.push(new Uint8Array(4_000_000).fill(1));
    case 'one buffer':
      await emit.format('text');
      // One allocation far over the limit, then wait: the look at the memory ends it.
      held.push(Buffer.alloc(900_000_000).fill(1));
      return new Promise(() => setInterval(() => {}, 1_000));
    case 'heap':
      await emit.format('text');
      for (;;) held.push({ text: `${held.length}`, more: [held.length] });
    case 'crash':
      await emit.format('text');
      return process.abort();
    case 'throws':
      throw new Error('a word of the document');
    default:
      return lines(emit, [start]);
  }
}

await serve({ read: async () => read });
