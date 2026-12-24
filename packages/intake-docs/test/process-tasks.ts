// Tasks for process.test.ts, in place of the package's own: the entry of a process whose `read`
// does what its input asks for. A PDF is opened and drawn, a Word file is parsed; any other input
// is the name of something a document must not be able to do, or `doors` with the addresses of the
// servers of host.test.ts. Like the entry it uses the global `process`: `node:process` would be
// loaded before the entry has closed anything.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Emit, type Outcome, serve } from '../src/process/entry.ts';
import type { ReadTaskInput } from '../src/process/protocol.ts';

const FOLDER = fileURLToPath(new URL('.', import.meta.url));
const ROOT = join(FOLDER, '../../..');

/** What an attempt gives: `done`, or the code or name of the error that refused it. */
async function attempt(what: () => unknown): Promise<string> {
  try {
    await what();
    return 'done';
  } catch (error) {
    const { code, name, message } = error as NodeJS.ErrnoException;
    return code ?? (message.includes('is closed in the reading process') ? 'closed' : name);
  }
}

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

interface RawHandle {
  connect(request: object, address: string, port?: number): number;
  shutdown(request: object): number;
}
type RawClass = new (kind: number) => RawHandle;

/** Connects with a handle of Node itself, under the class whose `connect` is closed. The request
 * such a call needs has a class of its own, which a socket shows when it is ended. */
async function connectRaw(Raw: RawClass, ...to: [string, number?]): Promise<void> {
  const { Socket } = await import('node:net');
  const probe = new Raw(0);
  const request = new Promise<object>((given) => {
    probe.shutdown = (one) => {
      given(one);
      return 0;
    };
  });
  new Socket({ handle: probe, readable: false } as object).end();
  const Request = (await request).constructor as new () => { oncomplete?: (code: number) => void };
  const own = new Request();
  const code = new Promise<number>((done) => {
    own.oncomplete = done;
  });
  const failed = new Raw(0).connect(own, ...to) || (await code);
  if (failed) throw new Error(`the raw handle failed with ${failed}`);
}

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

/** The canvas is native code: it opens files itself, and Node's permission model does not see it. */
async function canvasFile(path: string): Promise<string> {
  const { createCanvas, Image } = await import('@napi-rs/canvas');
  // Its types do not name it.
  const canvas = createCanvas(7, 3) as unknown as { savePng(path: string): Promise<void> };
  await canvas.savePng(path);
  const image = new Image();
  const loaded = new Promise<void>((good, bad) => {
    image.onload = () => good();
    image.onerror = bad;
  });
  image.src = path;
  await loaded;
  return `wrote and read ${image.width} by ${image.height}`;
}

/** Tells V8 to write what it compiles to a file, and gives it something to compile. */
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

async function read({ bytes }: ReadTaskInput, emit: Emit): Promise<Outcome> {
  const start = new TextDecoder('latin1').decode(bytes.subarray(0, 100));
  if (start.startsWith(DOORS)) {
    const doors = JSON.parse(new TextDecoder().decode(bytes.subarray(DOORS.length))) as Doors;
    return lines(emit, await goOut(doors));
  }
  const [, file, path = ''] = /^(canvas|v8) (\/.+)$/.exec(start) ?? [];
  if (file) return lines(emit, [await (file === 'canvas' ? canvasFile : v8File)(path)]);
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
    case 'wait':
      await emit.format('text');
      // Not in a loop, and with something to come, so that Node does not end by itself.
      return new Promise(() => setInterval(() => {}, 1_000));
    case 'typed arrays':
      await emit.format('text');
      for (;;) held.push(new Uint8Array(4_000_000).fill(1));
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
