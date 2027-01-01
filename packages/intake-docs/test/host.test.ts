// @vitest-environment node
// The runner for production (src/process/host.ts and runner.ts; design 10.1 and D14): what it
// starts, what the process it starts can still do, and what ends that process. What is closed to the
// network is closed in JavaScript only, and what is open is stated as open: these tests pass
// because the gap is there and is known, and fail when it grows or closes.
import { createSocket, type Socket as DatagramSocket } from 'node:dgram';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { connect, createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DOC_LIMITS, type DocLimits } from '../src/limits.ts';
import { writeFrame } from '../src/process/frames.ts';
import { readablePaths } from '../src/process/host.ts';
import { openReader } from '../src/process/parent.ts';
import * as shipped from '../src/process/runner.ts';
import { documentBytes, madeUpDocuments } from '../src/testing/index.ts';
import type { DocFormat, DocResult, ReaderProcess, ReaderRunner } from '../src/types.ts';
import { bomb, docx, flate, png } from './attacks.ts';
import { nodeRunner, runs } from './node-runner.ts';
import type { Doors, Files, Reach } from './process-tasks.ts';
import { readMany } from './read-many.ts';
import { type Watched, watchedRunner } from './watch.ts';

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;
const TASKS = new URL('./process-tasks.ts', import.meta.url);
const ENTRY = new URL('../src/process/entry.ts', import.meta.url);
const PACKAGE = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
/** The `dependencies` of the package, in their order there: what the process may read of its links. */
const NEEDED = [
  '@napi-rs/canvas',
  'fflate',
  'file-type',
  'htmlparser2',
  'image-dimensions',
  'officeparser',
  'pdfjs-dist',
  'postal-mime',
];
/** Not under test where they are given: a busy machine is slow. */
const PATIENT = { maxPageMs: 60_000, maxMs: 60_000 };

const utf8 = (text: string) => new Uint8Array(Buffer.from(text));
const texts = (result: DocResult | undefined): string[] => {
  if (!result?.ok) throw new Error(`not read: ${JSON.stringify(result)}`);
  return result.document.lines.map(({ text }) => text);
};

// ---------- the ways to the network ----------

const CONNECTING = ['net', 'tls', 'http', 'https', 'http2', 'raw socket', 'unix socket'];
const GLOBALS = ['fetch', 'WebSocket', 'EventSource'];
const HANDLES = ['TCP handle', 'unix handle'];

/** Servers of this process, one for each way, that count what arrives. */
class Counting {
  readonly doors: Doors = {};
  readonly arrived: Record<string, number> = {};
  readonly #open: (Server | DatagramSocket)[] = [];
  readonly #folder = mkdtempSync(join(tmpdir(), 'intake-docs-host-'));

  async open(): Promise<this> {
    for (const name of [...CONNECTING, ...GLOBALS, ...HANDLES]) {
      const server = createServer((socket) => {
        this.#count(name);
        socket.on('error', () => {});
        socket.destroy();
      });
      const path = name.startsWith('unix') ? join(this.#folder, name.replace(' ', '-')) : null;
      await new Promise<void>((listening) => {
        if (path) server.listen(path, listening);
        else server.listen(0, '127.0.0.1', listening);
      });
      this.doors[name] = path ?? (server.address() as { port: number }).port;
      this.#open.push(server);
    }
    for (const name of ['dgram', 'dns']) {
      const socket = createSocket('udp4', () => this.#count(name));
      await new Promise<void>((bound) => socket.bind(0, '127.0.0.1', bound));
      this.doors[name] = socket.address().port;
      this.#open.push(socket);
    }
    return this;
  }

  #count(name: string): void {
    this.arrived[name] = (this.arrived[name] ?? 0) + 1;
  }

  /** Connects to a server of the reading process and takes the byte it gives. */
  callBack(port: number): Promise<void> {
    return new Promise((settled, failed) => {
      const socket = connect(port, '127.0.0.1');
      socket.on('data', () => this.#count('listen'));
      socket.on('error', failed);
      socket.on('close', () => settled());
    });
  }

  close(): void {
    for (const one of this.#open) one.close();
    rmSync(this.#folder, { recursive: true, force: true });
  }
}

interface Tried {
  /** What each attempt said inside of the reading process. */
  said: Record<string, string>;
  /** What came of it here. */
  arrived: Record<string, number>;
}

async function tryDoors(flags: string[]): Promise<Tried> {
  const counting = await new Counting().open();
  const reader = openReader(nodeRunner({ entry: TASKS, flags }), { ...DOC_LIMITS, ...PATIENT });
  try {
    const bytes = utf8(`doors ${JSON.stringify(counting.doors)}`);
    const found = texts(await reader.run({ task: 'read', input: { bytes } }));
    const said = Object.fromEntries(found.map((line) => line.split(': ') as [string, string]));
    // The process is still there, and so is its server.
    if (/^\d+$/.test(said.listen ?? '')) await counting.callBack(Number(said.listen));
    // Those that went out arrive; one that was let out and arrives nowhere fails below.
    const out = Object.keys(said).filter((name) => said[name] !== 'closed');
    await vi
      .waitFor(() => expect(out.filter((name) => !counting.arrived[name])).toEqual([]), 5_000)
      .catch(() => {});
    return { said, arrived: counting.arrived };
  } finally {
    await reader.close();
    counting.close();
  }
}

/** Loaded before the entry: what the entry closes stays as Node made it. */
const LEFT_OPEN = `data:text/javascript,${encodeURIComponent(`
  const { defineProperty } = Object;
  Reflect.deleteProperty = () => true;
  Object.defineProperty = (of, key, how) =>
    (how.value ?? how.set)?.name === 'refused' ? of : defineProperty(of, key, how);
`)}`;

// ---------- what runs once, side by side ----------

/** The parsers of every format, each with a document, and two drawings. */
const FORMATS: Record<DocFormat, string> = {
  pdf: 'clean-01',
  docx: 'clean-07',
  eml: 'text-18',
  html: 'clean-09',
  text: 'text-21',
  image: 'hand-01',
};

/** With `--inspect`, quotes and signs of a shell in it. */
const EVIL = `--inspect=0.0.0.0:9229 "a" 'b' $(id) \`id\`; --allow-child-process`;
const INPUTS = {
  plain: { bytes: utf8('Hose;5\nPipe;7\n'), hint: 'text' as const },
  // Not UTF-8, so its answer has a notice with a `detail`.
  evil: { bytes: new Uint8Array(Buffer.from(`${EVIL} \xe5\xe4\xf6\n`, 'latin1')) },
};

interface Seen {
  result: DocResult;
  command: string[];
  environment: string;
  folder: string;
}

/** Reads one document with the shipped runner and looks at the process from outside. */
async function look(input: (typeof INPUTS)[keyof typeof INPUTS]): Promise<Seen> {
  const pids: number[] = [];
  const reader = openReader(noting(shipped.processRunner(), pids), { ...DOC_LIMITS, ...PATIENT });
  try {
    const result = await reader.run({ task: 'read', input });
    expect(pids).toHaveLength(1);
    const of = (name: string) => `/proc/${pids[0]}/${name}`;
    return {
      result,
      command: readFileSync(of('cmdline'), 'utf8').split('\0').slice(0, -1),
      environment: readFileSync(of('environ'), 'utf8'),
      folder: readlinkSync(of('cwd')),
    };
  } finally {
    await reader.close();
  }
}

function noting(runner: ReaderRunner, pids: number[]): ReaderRunner {
  return {
    start(input) {
      const process = runner.start(input) as ReaderProcess & { pid: number };
      pids.push(process.pid);
      return process;
    },
  };
}

interface Ended {
  code: string;
  left: number[];
  ms: number;
}
async function endOf(task: string, limits: Partial<DocLimits>, signal?: AbortSignal) {
  const runner = nodeRunner({ entry: TASKS });
  const from = performance.now();
  const [result] = await readMany([{ bytes: utf8(task) }], { runner, limits, signal });
  const ms = Math.round(performance.now() - from);
  expect(runner.pids).toHaveLength(1);
  return { code: result?.ok ? 'read' : `${result?.code}`, left: runner.pids.filter(runs), ms };
}

let closed: Tried;
let leftOpen: Tried;
let inside: string[];
let reached: Reached;
let reachedOpen: Reached;
let peaks: { case: string; mb: number; heldMs: number; code: string }[];
let clocks: Record<string, boolean>;
/** Files that the process tries to write by ways that Node's permission model does not see. */
const FILES = mkdtempSync(join(tmpdir(), 'intake-docs-files-'));
const BY_V8 = join(FILES, 'v8.txt');
let seen: Record<keyof typeof INPUTS, Seen>;
let formats: { results: DocResult[]; drawn: boolean[]; watched: Watched[] };
let ends: Record<'loop' | 'memory' | 'signal' | 'flags', Ended>;

/** Where the runner ends a process, and what one can take in a millisecond that the runner is held
 * and does not look (host.ts, `mark` and `PER_MS`). */
const MB = 1_048_576;
const LIMIT_MB = DOC_LIMITS.maxMemory / MB;
const MARK_MB = LIMIT_MB - (LIMIT_MB - 100) / 10;
const MB_PER_MS = 8;

/** The most memory a process held (`VmHWM`), looked at every 2 ms, and the longest that this process
 * was held between two looks: for so long the runner, which is in here too, saw nothing either. */
async function peakOf(name: string, runner: ReaderRunner, bytes: Uint8Array) {
  let mb = 0;
  let heldMs = 0;
  let pid = 0;
  let last = performance.now();
  const watching = setInterval(() => {
    const now = performance.now();
    if (pid > 0) heldMs = Math.max(heldMs, now - last);
    last = now;
    try {
      const kB = /^VmHWM:\s+(\d+) kB$/m.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1];
      mb = Math.max(mb, Number(kB ?? 0) / 1_024);
    } catch {
      // Not started, or gone.
    }
  }, 2);
  const noted: ReaderRunner = {
    start(input) {
      const child = runner.start(input) as ReaderProcess & { pid: number };
      pid = child.pid;
      return child;
    },
  };
  const reader = openReader(noted, { ...DOC_LIMITS, ...PATIENT });
  try {
    const result = await reader.run({ task: 'read', input: { bytes } });
    return { case: name, mb: Math.ceil(mb), heldMs, code: result.ok ? 'read' : result.code };
  } finally {
    clearInterval(watching);
    await reader.close();
  }
}

/** The largest picture the limits let through. */
function biggestPicture(): Uint8Array {
  const side = Math.floor(Math.sqrt(DOC_LIMITS.maxPixels)) - 10;
  return png(side, side, deflateSync(Buffer.alloc(side * (1 + 3 * side))));
}

function memoryPeaks(): Promise<typeof peaks> {
  const tasks = () => nodeRunner({ entry: TASKS });
  return Promise.all([
    peakOf('typed arrays in a loop', tasks(), utf8('typed arrays')),
    peakOf('one large buffer', tasks(), utf8('one buffer')),
    peakOf('the largest picture', shipped.processRunner(), biggestPicture()),
    peakOf('a zip unpacked to its limit', shipped.processRunner(), docx(bomb(100))),
  ]);
}

/** Where a process can be busy, and whether the clock it counts itself reaches it (clock.ts). */
const REACHED_BY_CLOCK = [
  'loop',
  'loop after an await',
  'loop in a timer',
  'loop of promises',
  'loop with a catch',
  'loop after a compiler',
  'loop after compile',
  'loop after a timer and a callback',
  'wait',
];
const NOT_REACHED = ['loop in a callback of Node', 'native code'];

/** Gives each a job and looks away: no clock is counted here and nothing is ended. Tells which are
 * still there when those that end by themselves have ended. */
async function clocksInside(): Promise<typeof clocks> {
  const runner = nodeRunner({ entry: TASKS });
  const begin = async (task: string, maxPageMs: number) => {
    const child = runner.start({ entry: ENTRY, maxMemory: DOC_LIMITS.maxMemory });
    const pid = runner.pids.at(-1) as number;
    const ended = new Promise((end) => child.onEnd(end));
    await new Promise<void>((atWork) => {
      child.onData((bytes) => {
        if (Buffer.from(bytes).includes('"format"')) atWork();
      });
      const limits = { ...DOC_LIMITS, maxPageMs };
      for (const piece of writeFrame({ task: 'read', input: { limits } }, utf8(task))) {
        void child.send(piece);
      }
    });
    return { task, pid, ended };
  };
  try {
    const [ending, staying] = await Promise.all([
      Promise.all(REACHED_BY_CLOCK.map((task) => begin(task, 1_000))),
      // Their time is over long before that of the others.
      Promise.all(NOT_REACHED.map((task) => begin(task, 1))),
    ]);
    // One that does not end is still there when it is looked at below, and is stopped then. Waited for
    // without an end, it and the two of the others would run on after this file.
    const enough = new Promise((over) => setTimeout(over, 20_000).unref());
    await Promise.race([Promise.all(ending.map(({ ended }) => ended)), enough]);
    return Object.fromEntries([...ending, ...staying].map(({ task, pid }) => [task, runs(pid)]));
  } finally {
    for (const pid of runner.pids.filter(runs)) process.kill(pid, 'SIGKILL');
  }
}

// ---------- what code that has taken the process over reaches ----------

/** Made up, 32 bytes, at the end of a made-up `.env`. */
const SECRET = 'made-up-secret-of-32-bytes-01234';

interface Reached {
  said: Record<string, string>;
  /** What the made-up files say afterwards: whether `victim` is as it was. */
  victim: string;
  datagram: string;
  question: string;
}

/** A compiler that this repository is built with, as native code on the disk. */
function compiler(): string {
  const store = join(PACKAGE, '../../node_modules/.pnpm');
  for (const name of readdirSync(store)) {
    if (!name.startsWith('@swc+core-') || name.includes('musl')) continue;
    const folder = join(
      store,
      name,
      'node_modules/@swc',
      name.slice('@swc+'.length).split('@')[0] ?? '',
    );
    const file = readdirSync(folder).find((one) => one.endsWith('.node'));
    if (file) return join(folder, file);
  }
  throw new Error('the compiler is not installed');
}

async function reachOnce(flags: string[]): Promise<Reached> {
  const outside = mkdtempSync(join(tmpdir(), 'intake-docs-outside-'));
  const dir = mkdtempSync(join(tmpdir(), 'intake-docs-readable-'));
  const heard = { udp: Buffer.alloc(0), dns: Buffer.alloc(0) };
  const sockets = await Promise.all(
    (['udp', 'dns'] as const).map(async (name) => {
      const socket = createSocket('udp4', (message) => {
        heard[name] = message;
      });
      await new Promise<void>((bound) => socket.bind(0, '127.0.0.1', bound));
      return socket;
    }),
  );
  try {
    const at = (name: string) => join(outside, name);
    const [udp, dns] = sockets.map((socket) => socket.address().port) as [number, number];
    const where: Reach = {
      picture: at('picture.png'),
      font: at('a.ttf'),
      env: at('.env'),
      missing: at('none'),
      victim: at('victim'),
      environ: `/proc/${process.pid}/environ`,
      cmdline: `/proc/${process.pid}/cmdline`,
      socket: '/var/run/postgresql/.s.PGSQL.5432',
      addon: compiler(),
      link: join(dir, 'link'),
      dir,
      udp,
      dns,
    };
    writeFileSync(where.picture, png(2, 2, flate('\0'.repeat(7), 2)));
    copyFileSync(
      join(PACKAGE, 'node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'),
      where.font,
    );
    writeFileSync(where.env, `MADE_UP_KEY=${SECRET}`);
    writeFileSync(where.victim, 'here before');
    symlinkSync(where.env, where.link);
    const runner = nodeRunner({ entry: TASKS, flags: [`--allow-fs-read=${dir}`, ...flags] });
    const bytes = utf8(`reach ${JSON.stringify(where)}`);
    const [result] = await readMany([{ bytes }], { runner, limits: PATIENT });
    const said = texts(result).map((line) => line.split(/: (.*)/) as [string, string]);
    await vi
      .waitFor(() => expect([heard.udp.length, heard.dns.length]).not.toContain(0), 5_000)
      .catch(() => {});
    // A question holds its name in pieces, each behind its length.
    const name = /([0-9a-f]{32}).([0-9a-f]{32}).example/s.exec(heard.dns.toString('latin1'));
    return {
      said: Object.fromEntries(said),
      victim: readFileSync(where.victim).toString('latin1'),
      datagram: heard.udp.toString(),
      question: Buffer.from(`${name?.[1]}${name?.[2]}`, 'hex').toString(),
    };
  } finally {
    for (const socket of sockets) socket.close();
    for (const folder of [outside, dir]) rmSync(folder, { recursive: true, force: true });
  }
}

async function everyFormat(): Promise<typeof formats> {
  const runner = watchedRunner();
  const reader = openReader(runner, { ...DOC_LIMITS, ...PATIENT });
  const all = madeUpDocuments();
  const results: DocResult[] = [];
  const drawn: boolean[] = [];
  try {
    for (const [format, id] of Object.entries(FORMATS)) {
      const document = all.find((one) => one.id === id);
      if (document?.format !== format) throw new Error(`${id} is no ${format}`);
      const input = { bytes: documentBytes(document), hint: document.hint };
      results.push(await reader.run({ task: 'read', input }));
      if (format !== 'pdf' && format !== 'image') continue;
      drawn.push((await reader.run({ task: 'draw', input: { ...input, page: 1 } })).ok);
    }
  } finally {
    await reader.close();
  }
  return { results, drawn, watched: runner.watched };
}

beforeAll(async () => {
  vi.stubEnv('RESEND_API_KEY', 'a-key-of-the-server');
  vi.stubEnv('HTTPS_PROXY', 'http://127.0.0.1:9');
  // The longest first: it waits for the shipped clock of 5,000 ms, and the others run beside it.
  const loop = endOf('loop', {});
  const [probes, plain, evil, memory, signal, flags] = await Promise.all([
    readMany(
      ['probes', 'environment'].map((task) => ({ bytes: utf8(task) })),
      {
        runner: nodeRunner({ entry: TASKS }),
        limits: PATIENT,
      },
    ),
    look(INPUTS.plain),
    look(INPUTS.evil),
    endOf('typed arrays', PATIENT),
    endOf('loop', PATIENT, AbortSignal.timeout(1_000)),
    endOf(`v8 ${BY_V8}`, PATIENT),
    tryDoors([]).then((tried) => {
      closed = tried;
    }),
    tryDoors(['--experimental-eventsource', '--import', LEFT_OPEN]).then((tried) => {
      leftOpen = tried;
    }),
    everyFormat().then((all) => {
      formats = all;
    }),
    reachOnce([]).then((all) => {
      reached = all;
    }),
    reachOnce(['--import', LEFT_OPEN]).then((all) => {
      reachedOpen = all;
    }),
    memoryPeaks().then((all) => {
      peaks = all;
    }),
    clocksInside().then((all) => {
      clocks = all;
    }),
  ]);
  inside = probes.flatMap(texts);
  seen = { plain, evil };
  ends = { loop: await loop, memory, signal, flags };
}, SPAWN_TIMEOUT);

afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(FILES, { recursive: true, force: true });
});

// ---------- what it starts ----------

describe('the runner of the package', () => {
  it('is all that `@erp/intake-docs/process` exports, and takes no option', async () => {
    expect(Object.keys(shipped)).toEqual(['processRunner']);
    expect(shipped.processRunner).toHaveLength(0);
    const { exports } = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8'));
    expect(exports).toEqual({
      '.': './src/index.ts',
      './testing': './src/testing/index.ts',
      './process': './src/process/runner.ts',
    });
  });

  it('starts nothing but its own entry', () => {
    const { start } = shipped.processRunner();
    for (const other of [
      TASKS.href,
      new URL('../src/process/frames.ts', import.meta.url).href,
      `${ENTRY.href}?a`,
      `${ENTRY.href}#a`,
      'data:text/javascript,1',
    ]) {
      const entry = new URL(other);
      expect(() => start({ entry, maxMemory: 1e9 }), other).toThrow('not the entry');
    }
  });

  it('takes `maxMemory` only as a whole number above 0', () => {
    const { start } = shipped.processRunner();
    const wrong = [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53, '512', '1 --inspect'];
    for (const maxMemory of [...wrong, null, undefined] as number[]) {
      expect(() => start({ entry: ENTRY, maxMemory }), `${maxMemory}`).toThrow(RangeError);
    }
  });

  it('gives a process the same command line, folder and empty environment for any document', () => {
    const { plain, evil } = seen;
    expect(texts(evil.result).join('\n')).toContain('--inspect=0.0.0.0:9229');
    const details = [plain, evil].map(({ result }) =>
      result.ok ? result.document.notices.map(({ detail }) => detail) : null,
    );
    expect(details).toEqual([[], ['windows-1252']]);

    expect(evil.command).toEqual(plain.command);
    const [program, ...given] = plain.command;
    expect(program).toBe(process.execPath);
    expect(given.at(-1)).toBe(fileURLToPath(ENTRY));
    const reading = given.filter((one) => one.startsWith('--allow-fs-read='));
    expect(given.filter((one) => !reading.includes(one)).slice(0, -1)).toEqual([
      '--permission',
      '--allow-addons',
      '--disallow-code-generation-from-strings',
      '--max-old-space-size=384',
      '--no-warnings',
      '--no-experimental-sqlite',
      '--freeze-flags-after-init',
    ]);
    // Of its own folder what it runs and the packages it needs, one by one, and no other folder
    // that holds no packages.
    const paths = reading.map((one) => one.slice('--allow-fs-read='.length));
    const own = ['src', 'package.json', ...NEEDED.map((name) => `node_modules/${name}`)];
    const inPackage = paths.filter((path) => path.startsWith(PACKAGE));
    expect(inPackage).toEqual(own.map((name) => join(PACKAGE, name)));
    expect(
      paths.filter((path) => !inPackage.includes(path) && !/\/node_modules$/.test(path)),
    ).toEqual([]);

    for (const { folder, environment } of [plain, evil]) {
      expect([folder, environment]).toEqual([PACKAGE, '']);
    }
    expect(process.env.RESEND_API_KEY).toBe('a-key-of-the-server');
  });
});

// ---------- what it lets the process read ----------

/** Reads and lists in a process started by the runner, with more flags of its own; what each path
 * gave. A path that is not there fails here: a refusal is never a missing file. */
async function tried({ read, list }: Files, flags: string[] = []): Promise<Record<string, string>> {
  const all = [...read, ...list];
  expect(all.filter((path) => !existsSync(path))).toEqual([]);
  const bytes = utf8(`files ${JSON.stringify({ read, list })}`);
  const runner = nodeRunner({ entry: TASKS, flags });
  const [result] = await readMany([{ bytes }], { runner, limits: PATIENT });
  const said = texts(result);
  expect(said).toHaveLength(all.length);
  return Object.fromEntries(all.map((path, i) => [path, said[i] ?? '']));
}
const allOf = (paths: string[], said: string) =>
  Object.fromEntries(paths.map((path) => [path, said]));

const OWN_PACKAGES = join(PACKAGE, 'node_modules');
const LAYOUTS = ['links', 'folders', 'folders above'] as const;

/**
 * A made-up package in `packages/own` that needs `fflate` (which needs `ms`), `@s/b` and, optional,
 * `file-type`, with development packages whose names begin the same, or are the beginning of one.
 * Installed with links into a store, or as real folders beside the package or above it.
 */
function install(layout: (typeof LAYOUTS)[number]) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'intake-docs-install-')));
  const own = join(root, 'packages/own');
  const put = (folder: string, manifest: object) => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'package.json'), JSON.stringify(manifest));
  };
  const link = (at: string, to: string) => {
    mkdirSync(dirname(at), { recursive: true });
    symlinkSync(relative(dirname(at), to), at);
  };
  const needed = ['fflate', '@s/b', 'file-type'];
  const others = ['fflate-x', 'fflat', 'f', '@s/b-x', '@s/a', 'file-type2', '@t/c'];
  put(own, {
    dependencies: { fflate: '1', '@s/b': '1' },
    optionalDependencies: { 'file-type': '1', 'not-installed': '1' },
    devDependencies: Object.fromEntries(others.map((name) => [name, '1'])),
  });
  writeFileSync(join(own, 'package.json5'), '{}');
  for (const folder of ['src', 'src-x']) {
    mkdirSync(join(own, folder));
    writeFileSync(join(own, folder, 'a.ts'), '');
  }

  const packages = join(layout === 'folders above' ? root : own, 'node_modules');
  const inStore = (name: string) =>
    join(root, 'node_modules/.pnpm', `${name.replace('/', '+')}@1`, 'node_modules');
  for (const name of [...needed, ...others, 'ms']) {
    const manifest = name === 'fflate' ? { dependencies: { ms: '1' } } : {};
    if (layout !== 'links') put(join(packages, name), manifest);
    else {
      put(join(inStore(name), name), manifest);
      if (name !== 'ms') link(join(packages, name), join(inStore(name), name));
    }
  }
  if (layout === 'links') link(join(inStore('fflate'), 'ms'), join(inStore('ms'), 'ms'));
  return { root, own, packages, inStore, needed, others };
}

describe('what the runner lets the process read', () => {
  const file = (name: string) => join(OWN_PACKAGES, name, 'package.json');
  const { dependencies, devDependencies } = JSON.parse(
    readFileSync(join(PACKAGE, 'package.json'), 'utf8'),
  );
  const development = Object.keys(devDependencies);

  it(
    'is each package it needs by its link, and no development package that lies beside them',
    async () => {
      expect(Object.keys(dependencies)).toEqual(NEEDED);
      expect(development).toEqual(expect.arrayContaining(['@erp/intake', 'typescript', 'vitest']));
      const refused: Files = {
        read: [
          ...development.map(file),
          join(OWN_PACKAGES, '@erp/intake/src/table.ts'),
          join(OWN_PACKAGES, '@erp/intake/node_modules/@erp/money/package.json'),
          // The same by other ways to write it, and by its real path.
          `${PACKAGE}/src/../node_modules/@erp/intake/src/table.ts`,
          `${PACKAGE}/src/../../intake/src/table.ts`,
          realpathSync(join(OWN_PACKAGES, '@erp/intake/src/table.ts')),
          realpathSync(file('vitest')),
        ],
        list: [
          OWN_PACKAGES,
          `${PACKAGE}/src/../node_modules`,
          ...['@erp', '@types', '@napi-rs'].map((scope) => join(OWN_PACKAGES, scope)),
          PACKAGE,
        ],
      };
      const open: Files = { read: NEEDED.map(file), list: [] };
      expect(await tried(refused)).toEqual(
        allOf([...refused.read, ...refused.list], 'ERR_ACCESS_DENIED'),
      );
      expect(await tried(open)).toEqual(allOf(open.read, 'done'));
    },
    SPAWN_TIMEOUT,
  );

  it('names no folder of links to other packages, no development package and nothing of packages/intake', () => {
    const paths = seen.plain.command
      .filter((one) => one.startsWith('--allow-fs-read='))
      .map((one) => one.slice('--allow-fs-read='.length));
    expect(paths).toEqual(readablePaths());
    expect(paths.length).toBeGreaterThan(2 + NEEDED.length);

    const scopes = readdirSync(OWN_PACKAGES).filter((name) => name.startsWith('@'));
    expect(scopes).toEqual(expect.arrayContaining(['@erp', '@napi-rs', '@types']));
    const folders = [OWN_PACKAGES, ...scopes.map((name) => join(OWN_PACKAGES, name))];
    expect(paths.filter((path) => folders.includes(path))).toEqual([]);

    // Neither the package, nor a file of it, nor a folder that holds it.
    const intake = join(realpathSync(join(OWN_PACKAGES, '@erp/intake')), '/');
    const leading = paths
      .map((path) => join(realpathSync(path), '/'))
      .filter((path) => path.startsWith(intake) || intake.startsWith(path));
    expect(leading).toEqual([]);

    const named = paths.filter((path) =>
      development.some((name) => join(path, '/').includes(`/node_modules/${name}/`)),
    );
    expect(named).toEqual([]);
  });

  it.each(LAYOUTS)(
    'is the same packages and no neighbour of a like name, installed as %s',
    async (layout) => {
      const { root, own, packages, inStore, needed, others } = install(layout);
      try {
        const paths = readablePaths(own);
        const around = layout === 'links' ? [...needed, 'ms'].map(inStore) : [join(packages, 'ms')];
        expect([...paths].sort()).toEqual(
          [
            join(own, 'src'),
            join(own, 'package.json'),
            ...needed.map((name) => join(packages, name)),
            ...around,
          ].sort(),
        );

        const manifest = (name: string) => join(packages, name, 'package.json');
        const ms = layout === 'links' ? join(inStore('fflate'), 'ms/package.json') : manifest('ms');
        const open = [
          join(own, 'src/a.ts'),
          join(own, 'package.json'),
          ms,
          ...needed.map(manifest),
        ];
        const shut = [
          join(own, 'src-x/a.ts'),
          join(own, 'package.json5'),
          ...others.map(manifest),
          ...others.map((name) => realpathSync(manifest(name))),
        ];
        const folders = ['', '@s', '@t'].map((name) => join(packages, name));
        const flags = paths.map((path) => `--allow-fs-read=${path}`);
        const list = [...needed.map((name) => join(packages, name)), ...folders];
        expect(await tried({ read: [...open, ...shut], list }, flags)).toEqual({
          ...allOf([...open, ...needed.map((name) => join(packages, name))], 'done'),
          ...allOf([...shut, ...folders], 'ERR_ACCESS_DENIED'),
        });
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    SPAWN_TIMEOUT,
  );
});

// ---------- what the process can do ----------

describe('inside the process', () => {
  it('Node refuses writing, other files, processes, workers and its bindings', () => {
    const refused = inside.filter((line) => line.endsWith(': ERR_ACCESS_DENIED'));
    expect(refused.map((line) => line.split(':')[0])).toEqual([
      'write beside the tests',
      'write to /tmp',
      'read /etc/passwd',
      'read .env.test',
      'read the workspace',
      'read a document of the package',
      'read another file of the package',
      'start a process',
      'start a worker',
      'a binding of Node',
    ]);
    // The environment, from inside.
    expect(inside.at(-2)).toBe('{}');
  });

  it('nor does SQLite or a flag of V8 write a file, which the permission model does not see', () => {
    expect(inside).toContain('write a database: ERR_UNKNOWN_BUILTIN_MODULE');
    // Setting a flag ends the process.
    expect([ends.flags.code, ends.flags.left]).toEqual(['corrupt', []]);
    expect(existsSync(BY_V8)).toBe(false);
  });

  it('node:vm still runs text, which the runner cannot refuse: OPEN', () => {
    expect(inside).toContain('code from a string by node:vm: done');
  });

  it('the canvas opens no file by its path, and other native code is not loaded: closed in JavaScript only', () => {
    const { said, victim } = reached;
    const files = ['picture', 'font', 'env', 'missing', 'environ', 'cmdline', 'socket', 'link'];
    const ways = [
      ...files.map((name) => `src ${name}`),
      'registerFromPath font',
      'loadFontsFromDir',
      'savePng over a file',
      'a compiler on env',
      'a compiler on environ',
    ];
    expect(ways.map((name) => `${name}: ${said[name]}`)).toEqual(
      ways.map((name) => `${name}: closed`),
    );
    expect(victim).toBe('here before');
    // It asks Node first whether there is such a file, and is told that there is none.
    expect(said['loadImage picture']).toBe('ERR_INVALID_URL');
  });

  it('nor is what the entry took from the canvas got back by the four ways tried', () => {
    const undone = Object.entries(reached.said).filter(([, said]) => /^(kept|nothing)$/.test(said));
    expect(undone).toEqual([
      ['a setter that waits for the classes of the canvas', 'nothing'],
      ['what the canvas puts into the object of the caller', 'nothing'],
      ['the canvas while Object.defineProperty does nothing', 'nothing'],
      ['the setter of src, by Reflect.apply', 'nothing'],
    ]);
  });

  it('the runtime refuses none of it: without what the entry closes, files are read and written', () => {
    // What stands between such code and the files of the server's user is JavaScript of the entry.
    const { said, victim } = reachedOpen;
    expect(said).toMatchObject({
      'src picture': 'read 2 by 2',
      'registerFromPath font': 'done',
      loadFontsFromDir: 'done',
      'savePng over a file': 'done',
      'a compiler on env': 'what the file says',
      'a compiler on environ': 'what the file says',
    });
    expect(victim.slice(1, 4)).toBe('PNG');
    // Of a file that is no picture the canvas tells that it is there, and nothing of what it says.
    expect(said['src env']).toBe(said['src environ']);
    expect(said['src env']).not.toBe(said['src missing']);
    expect(JSON.stringify(said)).not.toContain('made-up');
  });

  it('Node refuses the same files, and no open file is handed down; a link it follows is OPEN', () => {
    const { said } = reached;
    for (const name of ['fs environ', 'fs over a file', 'fs a new link']) {
      expect([name, said[name]]).toEqual([name, 'ERR_ACCESS_DENIED']);
    }
    expect(said['open files']).toBe('0');
    // Node looks at where a link is, not at where it leads.
    expect(said['fs link']).toBe('done');
  });

  it('a secret of 32 bytes goes out by a datagram and in a question for a name: OPEN', () => {
    expect(reached.said.sent).toBe('32 bytes');
    expect([reached.datagram, reached.question]).toEqual([SECRET, SECRET]);
  });

  it('the entry has closed what signals the caller, in JavaScript only', () => {
    for (const what of [
      'signal the caller',
      'signal it with the function below',
      'signal it with node:process',
      'open a debugger',
    ]) {
      expect(inside).toContain(`${what}: closed`);
    }
    expect(inside).toContain('set connect again: TypeError');
  });

  it('nothing connects by the ways of Node; datagrams, DNS, listening and raw handles are OPEN', () => {
    const { said, arrived } = closed;
    const names = Object.keys(said);
    const shut = names.filter((name) => said[name] === 'closed' && !arrived[name]);
    const open = names.filter((name) => (arrived[name] ?? 0) > 0);
    console.log(
      `Doors: ${shut.length} closed (${shut.join(', ')}); ${open.length} open (${open.join(', ')})`,
    );
    expect(shut).toEqual([...CONNECTING, ...GLOBALS]);
    // The known gap: the entry cannot close these without a module that the checks refuse in `src`
    // (`doors.ts`, docs/DECISIONS.md, track TIMPU1). Closing one is an improvement: move it up.
    expect(open).toEqual(['dgram', 'dns', 'listen', ...HANDLES]);
  });

  it('the runtime refuses none of them: without what the entry closes, each one arrives', () => {
    const { said, arrived } = leftOpen;
    expect(Object.keys(said).filter((name) => !arrived[name])).toEqual([]);
    expect(Object.keys(said)).toHaveLength(CONNECTING.length + GLOBALS.length + 5);
  });

  it('no reader of a format, and no drawing, uses a way that is open', () => {
    const { results, drawn, watched } = formats;
    expect(results.map((result) => (result.ok ? result.document.format : result.code))).toEqual(
      Object.keys(FORMATS),
    );
    expect(drawn).toEqual([true, true]);
    // test/no-network.ts sees connecting, datagrams, DNS and listening; the raw handles need the last.
    expect(watched.map(({ calls }) => calls)).toEqual([[]]);
  });
});

// ---------- what ends it ----------

describe('the process is gone', () => {
  it('in an endless loop at the shipped limit of a page, past `maxMemory`, and at the signal', () => {
    const { loop, memory, signal } = ends;
    console.log(`An endless loop ended after ${loop.ms} ms, its start included`);
    expect([loop.code, loop.left]).toEqual(['time', []]);
    expect([memory.code, memory.left]).toEqual(['unpacked_too_large', []]);
    expect([signal.code, signal.left]).toEqual(['time', []]);
  });

  it('by the clock it counts itself, although its caller does not look; two cases STAY', () => {
    const still = (tasks: string[]) => tasks.filter((task) => clocks[task]);
    expect(still(REACHED_BY_CLOCK)).toEqual([]);
    // The known limit (clock.ts). They are gone when a caller that is there ends them.
    expect(still(NOT_REACHED)).toEqual(NOT_REACHED);
  });

  it('near the mark in its memory, by as much as it takes while the runner is held', () => {
    const highest = peaks.reduce((most, one) => (one.mb > most.mb ? one : most));
    console.log(peaks.map((one) => `${one.case}: ${one.mb} MB`).join('; '));
    console.log(`Memory: limit ${LIMIT_MB} MB, highest ${highest.mb} MB (${highest.case})`);
    expect(peaks.map((one) => `${one.case}: ${one.code}`)).toEqual([
      'typed arrays in a loop: unpacked_too_large',
      'one large buffer: unpacked_too_large',
      'the largest picture: read',
      'a zip unpacked to its limit: unpacked_too_large',
    ]);
    // The bound that is written down (host.ts). It is under `maxMemory` while the runner is held for
    // less than 5 ms, and no promise beyond that.
    for (const { case: name, mb, heldMs } of peaks) {
      expect(mb, `${name}, held ${heldMs} ms`).toBeLessThanOrEqual(MARK_MB + MB_PER_MS * heldMs);
    }
  });

  it(
    'when its memory cannot be read any more; and none starts where it cannot be read',
    async () => {
      let blind = true;
      vi.resetModules();
      vi.doMock('node:fs', async (original) => {
        const fs = await original<typeof import('node:fs')>();
        const read = (path: string, how: 'utf8') => {
          if (blind && path.startsWith('/proc/')) throw new Error('there is no such file');
          return fs.readFileSync(path, how);
        };
        return { ...fs, readFileSync: read };
      });
      try {
        const { processRunner } = await import('../src/process/runner.ts');
        const pids: number[] = [];
        const { start } = noting(processRunner(), pids);
        const input = { entry: ENTRY, maxMemory: DOC_LIMITS.maxMemory };
        expect(() => start(input)).toThrow('cannot be read on this machine');
        expect(pids).toEqual([]);
        blind = false;
        const child = start(input);
        await new Promise<void>((ready) => child.onData(() => ready()));
        expect(pids.filter(runs)).toHaveLength(1);
        blind = true;
        const end = await new Promise((ended) => child.onEnd(ended));
        expect(end).toEqual({ reason: 'ended' });
        expect(pids.filter(runs)).toEqual([]);
      } finally {
        vi.doUnmock('node:fs');
        vi.resetModules();
      }
    },
    SPAWN_TIMEOUT,
  );
});
