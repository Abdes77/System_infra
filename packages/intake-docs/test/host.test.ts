// @vitest-environment node
// The runner for production (src/process/host.ts and runner.ts; design 10.1 and D14): what it
// starts, what the process it starts can still do, and what ends that process. What is closed to the
// network is closed in JavaScript only, and what is open is stated as open: these tests pass
// because the gap is there and is known, and fail when it grows or closes.
import { createSocket, type Socket as DatagramSocket } from 'node:dgram';
import { existsSync, mkdtempSync, readFileSync, readlinkSync, rmSync } from 'node:fs';
import { connect, createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DOC_LIMITS, type DocLimits } from '../src/limits.ts';
import { openReader } from '../src/process/parent.ts';
import * as shipped from '../src/process/runner.ts';
import { documentBytes, madeUpDocuments } from '../src/testing/index.ts';
import type { DocFormat, DocResult, ReaderProcess, ReaderRunner } from '../src/types.ts';
import { nodeRunner, runs } from './node-runner.ts';
import type { Doors } from './process-tasks.ts';
import { readMany } from './read-many.ts';
import { type Watched, watchedRunner } from './watch.ts';

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;
const TASKS = new URL('./process-tasks.ts', import.meta.url);
const ENTRY = new URL('../src/process/entry.ts', import.meta.url);
const PACKAGE = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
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
  Object.defineProperty = (of, key, how) =>
    how.value?.name === 'refused' ? of : defineProperty(of, key, how);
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
/** Files that the process tries to write by ways that Node's permission model does not see. */
const FILES = mkdtempSync(join(tmpdir(), 'intake-docs-files-'));
const BY_CANVAS = join(FILES, 'canvas.png');
const BY_V8 = join(FILES, 'v8.txt');
let seen: Record<keyof typeof INPUTS, Seen>;
let formats: { results: DocResult[]; drawn: boolean[]; watched: Watched[] };
let ends: Record<'loop' | 'memory' | 'signal' | 'flags', Ended>;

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
      ['probes', `canvas ${BY_CANVAS}`, 'environment'].map((task) => ({ bytes: utf8(task) })),
      { runner: nodeRunner({ entry: TASKS }), limits: PATIENT },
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
    // Of its own folder what it runs, and no other folder that holds no packages.
    const paths = reading.map((one) => one.slice('--allow-fs-read='.length));
    const own = ['src', 'package.json', 'node_modules'].map((name) => join(PACKAGE, name));
    expect(paths.slice(0, 3)).toEqual(own);
    expect(paths.filter((path) => !own.includes(path) && !/\/node_modules$/.test(path))).toEqual(
      [],
    );

    for (const { folder, environment } of [plain, evil]) {
      expect([folder, environment]).toEqual([PACKAGE, '']);
    }
    expect(process.env.RESEND_API_KEY).toBe('a-key-of-the-server');
  });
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

  it('the canvas, native code, writes and reads files anywhere, and node:vm runs text: OPEN', () => {
    // The known gap: the canvas needs `--allow-addons`. No file of `src` names these functions
    // (imports.test.ts), and a picture is given to it as bytes only.
    expect(inside).toContain('wrote and read 7 by 3');
    expect(existsSync(BY_CANVAS)).toBe(true);
    expect(inside).toContain('code from a string by node:vm: done');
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
