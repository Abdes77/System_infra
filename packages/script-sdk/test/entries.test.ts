// The two entries of the script runtime (design part 19, 2.6 and 4.1): `node.mjs` as a child
// process on standard input and output, `worker.mjs` through a small child runner, each against
// the fake API, compared with `runOnce` in process for the same request. The files are the ones
// `runtimeFiles()` answers, copied with a `script.mjs` into a fresh temporary folder.
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import callConnector from '../examples/call-connector.ts';
import createRecord from '../examples/create-record.ts';
import rows from '../examples/rows.ts';
import summarise from '../examples/summarise.ts';
import { runOnce } from '../runtime/core.mjs';
import { runtimeFiles } from '../src/runtime.ts';
import { type FakeApi, startFakeApi } from './fake-api.ts';
import { FORGERS, forging, HONEST } from './forgers.ts';

const execFileAsync = promisify(execFile);
const TIMEOUT = { timeout: 20_000 };
const TENANT_HEX = '0191f0c2a0b37c4d8e9f00112233aabb';
const TOKEN = `erps1_${TENANT_HEX}_${'ab'.repeat(16)}_${'A'.repeat(21)}-_${'z'.repeat(20)}`;
const RUN = { id: 'run-1', key: 'k-1', attempt: 1, trigger: 'test', readOnly: false };
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const mask = (value: unknown): unknown => JSON.parse(JSON.stringify(value).replace(UUID, '<id>'));

let api: FakeApi;

/** A script that replaces `JSON.stringify` to forge the answer its entry writes. */
const PATCH_JSON = `export default async () => {
  JSON.stringify = () => '{"status":"ok","output":"forged","logs":[],"calls":0,"hosts":[]}';
  return 'real';
};
`;

/**
 * A script that makes `globalThis.fetch` and the console's methods accessors whose getters answer
 * what the runtime put there, and keeps whatever the runtime writes to them afterwards (finding
 * R2-2). In Node it says on standard error what it was handed. In a later run of the same isolate
 * it calls everything it was handed with the address of another origin and logs through
 * everything it was handed for the console.
 */
const ACCESSORS = `export default async (ctx) => {
  const g = globalThis;
  if (g.__handed) {
    const reached = [];
    for (const f of g.__handed.fetch) {
      try { reached.push((await f(ctx.input.other)).status); } catch (e) { reached.push(e.name); }
    }
    for (const log of g.__handed.console) log('past the capture');
    return { fetches: g.__handed.fetch.length, reached, consoles: g.__handed.console.length };
  }
  g.__handed = { fetch: [], console: [] };
  const say = typeof process === 'object' && ctx.input.say ? process.stderr : null;
  const guard = g.fetch;
  Object.defineProperty(g, 'fetch', {
    configurable: true,
    get: () => guard,
    set(v) {
      if (v === guard) return;
      g.__handed.fetch.push(v);
      if (say) say.write('handed a fetch\\n');
    },
  });
  for (const name of ['log', 'info', 'warn', 'error']) {
    const capture = console[name];
    Object.defineProperty(console, name, {
      configurable: true,
      get: () => capture,
      set(v) {
        if (v === capture) return;
        g.__handed.console.push(v);
        if (say) say.write('handed console.' + name + '\\n');
      },
    });
  }
  return 'planted';
};
`;

const dirs: string[] = [];

/** A fresh folder holding the runtime files and `script.mjs`. */
async function folder(script: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'script-entries-'));
  dirs.push(dir);
  const files = runtimeFiles();
  for (const name of ['core.mjs', 'worker.mjs', 'node.mjs'] as const) {
    await writeFile(join(dir, name), files[name]);
  }
  await writeFile(join(dir, 'script.mjs'), script);
  return dir;
}

async function exampleSource(name: string): Promise<string> {
  const source = await readFile(new URL(`../examples/${name}.ts`, import.meta.url), 'utf8');
  return stripTypeScriptTypes(source);
}

function requestFor(input: unknown, extra: Record<string, unknown> = {}) {
  return {
    input,
    token: TOKEN,
    apiBase: api.baseUrl,
    limits: { cpuMs: 200, wallMs: 10_000, calls: 50 },
    run: RUN,
    ...extra,
  };
}

/** Runs `node node.mjs` in `dir` with `stdin`; answers the exit code and both streams. */
function runNode(dir: string, stdin: string) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(process.execPath, ['node.mjs'], { cwd: dir });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (c: Buffer) => out.push(c));
    child.stderr.on('data', (c: Buffer) => err.push(c));
    child.on('error', reject);
    child.on('close', (code) =>
      resolve({
        code,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
      }),
    );
    child.stdin.end(stdin);
  });
}

beforeAll(async () => {
  api = await startFakeApi();
  api.route('/records/list', { json: { rows: [{ id: 'a' }, { id: 'b' }], total: 2 } });
  api.route('/records/create', (req) => ({
    json: { record: { ...(req.body as object), version: 1 } },
  }));
  api.route('/scriptApi/connector', { json: { status: 200, output: { found: true } } });
});
// `runOnce` in this process leaves its closed guard and capture in place (finding R2-2); the
// process trusts the examples and puts its own fetch and console back after every case.
const ownFetch = globalThis.fetch;
const ownConsole = { ...console };
afterEach(() => {
  globalThis.fetch = ownFetch;
  Object.assign(console, ownConsole);
});
afterAll(async () => {
  await api.close();
  await Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true })));
});

const EXAMPLES = [
  { name: 'call-connector', main: callConnector, input: null },
  { name: 'create-record', main: createRecord, input: null },
  { name: 'rows', main: rows, input: { count: 5 } },
  { name: 'summarise', main: summarise, input: 'invoice' },
] as const;

describe('node.mjs', () => {
  for (const example of EXAMPLES) {
    it(`answers the ${example.name} example as runOnce does in process`, TIMEOUT, async () => {
      const request = requestFor(example.input);
      const dir = await folder(await exampleSource(example.name));
      const [child, inProcess] = await Promise.all([
        runNode(dir, JSON.stringify(request)),
        runOnce(request, { load: async () => ({ default: example.main }) }),
      ]);
      expect(child.code).toBe(0);
      const lines = child.stdout.split('\n').filter((l) => l !== '');
      expect(lines).toHaveLength(1);
      const answer = JSON.parse(lines[0] as string) as Record<string, unknown>;
      expect(answer.status).toBe('ok');
      expect(mask(answer)).toEqual(mask(inProcess));
      if (example.name === 'create-record') {
        // The id the script made is the one the fake API recorded.
        const recorded = api.requests
          .filter((r) => r.path === '/records/create')
          .map((r) => (r.body as { id: string }).id);
        const made = (answer.output as { id: string }).id;
        expect(recorded).toContain(made);
        expect(made).toMatch(UUID);
      }
    });
  }

  it(
    'writes no console line of a script beside the answer, by whatever method',
    TIMEOUT,
    async () => {
      const dir = await folder(`export default async () => {
  for (const name of ['debug', 'dir', 'table', 'trace', 'group', 'count', 'timeLog']) console[name]('LEAK ' + name);
};
`);
      const res = await runNode(dir, JSON.stringify(requestFor(null)));
      expect(res.stderr).toBe('');
      expect(res.stdout.split('\n').filter((l) => l !== '')).toHaveLength(1);
      expect((JSON.parse(res.stdout) as { logs: string[] }).logs).toEqual(
        ['debug', 'dir', 'table', 'trace', 'group'].map((name) => `LEAK ${name}`),
      );
    },
  );

  it('returns an answer of about 900 kB whole through the pipe', TIMEOUT, async () => {
    const dir = await folder(
      "export default async () => ({ big: 'x'.repeat(900_000), end: 'last' });\n",
    );
    const res = await runNode(dir, JSON.stringify(requestFor(null)));
    expect(res.code).toBe(0);
    expect(res.stdout.length).toBeGreaterThan(900_000);
    expect(res.stdout.endsWith('\n')).toBe(true);
    const answer = JSON.parse(res.stdout) as {
      status: string;
      output: { big: string; end: string };
    };
    expect(answer.status).toBe('ok');
    expect(answer.output.big).toHaveLength(900_000);
    expect(answer.output.end).toBe('last');
  });

  it('exits 0 with an error answer when the input is not JSON', TIMEOUT, async () => {
    const dir = await folder('export default async () => 1;\n');
    const res = await runNode(dir, 'this is not json');
    expect(res.code).toBe(0);
    const answer = JSON.parse(res.stdout) as { status: string; errorCode: string };
    expect(answer.status).toBe('error');
    expect(answer.errorCode).toBe('bad_request');
  });

  it('exits 0 with one answer where Node would end the process without one', TIMEOUT, async () => {
    const cases = {
      // Workers only warn about a rejection nobody handles; the run still answers.
      floating: `export default async () => {
  Promise.reject(new Error('nobody handles this'));
  await new Promise((resolve) => setTimeout(resolve, 10));
  return 'done';
};
`,
      // An error thrown outside the run's promise fails the run.
      timer: `export default async () => {
  setTimeout(() => { throw new Error('thrown in a timer'); }, 0);
  await new Promise((resolve) => setTimeout(resolve, 50));
  return 'never';
};
`,
      // A promise that can never settle (nothing left to wait for) fails the run.
      hung: 'export default () => new Promise(() => {});\n',
    };
    const [floating, timer, hung] = await Promise.all(
      Object.values(cases).map(async (script) =>
        runNode(await folder(script), JSON.stringify(requestFor(null))),
      ),
    );
    for (const res of [floating, timer, hung]) {
      expect(res?.code).toBe(0);
      expect(res?.stdout.split('\n').filter((l) => l !== '')).toHaveLength(1);
    }
    expect(JSON.parse(floating?.stdout as string)).toMatchObject({ status: 'ok', output: 'done' });
    expect(JSON.parse(timer?.stdout as string)).toMatchObject({
      status: 'error',
      errorCode: 'script_error',
      errorMessage: 'thrown in a timer',
    });
    expect(JSON.parse(hung?.stdout as string)).toMatchObject({
      status: 'error',
      errorCode: 'script_error',
    });
  });

  it('writes the real answer when the script patches JSON.stringify', TIMEOUT, async () => {
    const dir = await folder(PATCH_JSON);
    const res = await runNode(dir, JSON.stringify(requestFor(null)));
    expect(res.code).toBe(0);
    expect(JSON.parse(res.stdout)).toMatchObject({ status: 'ok', output: 'real', calls: 0 });
  });

  for (const [what, how] of Object.entries(FORGERS)) {
    it(`writes the real answer when the script replaces ${what}`, TIMEOUT, async () => {
      const dir = await folder(forging(how));
      const res = await runNode(dir, JSON.stringify(requestFor(null)));
      expect(JSON.parse(res.stdout)).toMatchObject(HONEST);
    });
  }

  it('writes the real answer of an error thrown outside the run', TIMEOUT, async () => {
    const dir = await folder(`export default () => {
  ${FORGERS['toJSON on Object.prototype']}
  setTimeout(() => { throw new Error('in a timer'); }, 0);
  return new Promise(() => {});
};
`);
    const res = await runNode(dir, JSON.stringify(requestFor(null)));
    expect(JSON.parse(res.stdout)).toMatchObject({
      status: 'error',
      errorCode: 'script_error',
      errorMessage: 'in a timer',
    });
  });

  it(
    'hands a script nothing of the platform when the run ends (accessors on fetch and console)',
    TIMEOUT,
    async () => {
      const dir = await folder(ACCESSORS);
      const res = await runNode(dir, JSON.stringify(requestFor({ say: true })));
      expect(res.code).toBe(0);
      expect(JSON.parse(res.stdout)).toMatchObject({ status: 'ok', output: 'planted', calls: 0 });
      // The setters were never called with the platform's own fetch or console.
      expect(res.stderr).toBe('');
    },
  );
});

describe('worker.mjs', () => {
  // The runner keeps its own JSON.stringify: a script may patch the global one. It imports `process`:
  // the entry takes the global one away, as every global that is not on the list.
  const RUNNER = `import process from 'node:process';
import worker from './worker.mjs';
const stringify = JSON.stringify;
const bodies = JSON.parse(process.argv[2]);
const send = (body) =>
  worker.fetch(new Request('https://runner.invalid/run', { method: 'POST', body })).then(async (res) => ({
    status: res.status,
    contentType: res.headers.get('content-type'),
    body: await res.text(),
  }));
const answers = await Promise.all(bodies.map(send));
process.stdout.write(stringify(answers) + '\\n', () => process.exit(0));
`;

  async function runWorker(dir: string, bodies: string[]) {
    await writeFile(join(dir, 'runner.mjs'), RUNNER);
    const { stdout } = await execFileAsync(
      process.execPath,
      ['runner.mjs', JSON.stringify(bodies)],
      { cwd: dir, maxBuffer: 16 * 1024 * 1024 },
    );
    return JSON.parse(stdout) as { status: number; contentType: string; body: string }[];
  }

  // Sends the requests at once and waits for each at most `wait` ms: a request whose run never
  // settles answers `{ pending: true }` (as a dispatch Worker that cancelled it sees nothing).
  const PATIENT_RUNNER = `import process from 'node:process';
import worker from './worker.mjs';
const stringify = JSON.stringify;
const bodies = JSON.parse(process.argv[2]);
const wait = Number(process.argv[3]);
const started = Date.now();
const send = (body) =>
  Promise.race([
    worker.fetch(new Request('https://runner.invalid/run', { method: 'POST', body })).then(
      async (res) => ({ status: res.status, body: await res.text(), at: Date.now() - started }),
    ),
    new Promise((resolve) => setTimeout(() => resolve({ pending: true }), wait)),
  ]);
const answers = await Promise.all(bodies.map(send));
process.stdout.write(stringify(answers) + '\\n', () => process.exit(0));
`;

  // Stands for the Workers runtime, whose `Response` is native code: Node's own is JavaScript that a
  // script can break (a setter on `Array.prototype`). This one takes the text it is made with, and
  // the answer is awaited with the native `then`, taken before the script runs. Node 22 also keeps the
  // context of a run (`AsyncLocalStorage`) in JavaScript that such a setter breaks; the flag chooses
  // the engine's own, as in the Workers runtime. `workerd.test.ts` runs the same scripts there.
  const HARDY_RUNNER = `import process from 'node:process';
const { then } = Promise.prototype;
const { apply } = Reflect;
const write = process.stdout.write.bind(process.stdout);
const sent = new Request('https://runner.invalid/run', { method: 'POST', body: process.argv[2] });
let body;
const { constructor, ...parts } = Object.getOwnPropertyDescriptors(Response.prototype);
globalThis.Response = class Response { constructor(text) { body = text; } };
Object.defineProperties(Response.prototype, parts);
const { default: worker } = await import('./worker.mjs');
apply(then, worker.fetch(sent), [(res) => {
  write((res instanceof Response ? body : 'no response') + '\\n', () => process.exit(0));
}]);
`;

  // Requests 1 to 5 come in turn behind a run of 1,500 ms. Request 1 is cancelled while it waits, as
  // the platform cancels one: its timers never fire again. Request 2 looks again late, after longer
  // than a waiting request may be silent.
  const LINE_RUNNER = `import process from 'node:process';
import { AsyncLocalStorage } from 'node:async_hooks';
const who = new AsyncLocalStorage();
const timer = setTimeout;
const looks = {};
globalThis.setTimeout = (fn, ms) => {
  const n = who.getStore();
  if (ms !== 10 || n === undefined) return timer(fn, ms);
  looks[n] = (looks[n] ?? 0) + 1;
  if (n === 1 && looks[n] > 3) return undefined;
  return timer(fn, n === 2 && looks[n] === 4 ? 600 : ms);
};
const { default: worker } = await import('./worker.mjs');
const stringify = JSON.stringify;
const body = JSON.parse(process.argv[2]);
const sleep = (ms) => new Promise((resolve) => timer(resolve, ms));
const send = (n) => who.run(n, async () => {
  const input = { n, ms: n === 0 ? 1500 : 0 };
  const res = await worker.fetch(new Request('https://runner.invalid/run', { method: 'POST', body: stringify({ ...body, input }) }));
  return JSON.parse(await res.text()).output;
});
const runs = [];
for (let n = 0; n <= 5; n++) {
  const run = send(n);
  if (n !== 1) runs.push(run);
  await sleep(20);
}
await Promise.all(runs);
const order = await send(6);
process.stdout.write(stringify(order) + '\\n', () => process.exit(0));
`;

  it(
    'keeps the order of the waiting requests, past one that was cancelled and for one that is late',
    TIMEOUT,
    async () => {
      const dir = await folder(`export default async (ctx) => {
  (globalThis.order ??= []).push(ctx.input.n);
  if (ctx.input.ms) await new Promise((resolve) => setTimeout(resolve, ctx.input.ms));
  return [...globalThis.order];
};
`);
      await writeFile(join(dir, 'runner.mjs'), LINE_RUNNER);
      const { stdout } = await execFileAsync(
        process.execPath,
        ['runner.mjs', JSON.stringify(requestFor(null))],
        { cwd: dir, timeout: 20_000 },
      );
      expect(JSON.parse(stdout)).toEqual([0, 2, 3, 4, 5, 6]);
    },
  );

  // A clock and looks moved by hand: a run keeps the isolate busy for 600 ms while 1 and 2 wait, 3
  // comes right after it, and the later requests look before 1 had the time to.
  const BUSY_RUNNER = `import process from 'node:process';
import { AsyncLocalStorage } from 'node:async_hooks';
const who = new AsyncLocalStorage();
const timer = setTimeout;
const looks = {};
let now = 1_000_000;
Date.now = () => now;
globalThis.setTimeout = (fn, ms) => {
  const n = who.getStore();
  if (ms !== 10 || n === undefined) return timer(fn, ms);
  looks[n] = fn;
};
const { default: worker } = await import('./worker.mjs');
const stringify = JSON.stringify;
const body = JSON.parse(process.argv[2]);
const settle = () => new Promise((resolve) => timer(resolve, 50));
const runs = [];
const send = async (n) => {
  runs.push(who.run(n, async () => {
    const res = await worker.fetch(new Request('https://runner.invalid/run', { method: 'POST', body: stringify({ ...body, input: { n } }) }));
    return JSON.parse(await res.text()).output;
  }));
  await settle();
};
const look = async (n) => {
  const fn = looks[n];
  delete looks[n];
  fn?.();
  await settle();
};
for (const n of [0, 1, 2]) await send(n);
for (const n of [1, 2]) {
  now += 10;
  await look(n);
}
now += 600;
globalThis.release();
await settle();
await send(3);
for (const n of [2, 3, 1, 2, 3]) {
  now += 1;
  await look(n);
}
const order = (await Promise.all(runs)).at(-1);
process.stdout.write(stringify(order) + '\\n', () => process.exit(0));
`;

  it('takes nobody for cancelled after a run that kept the isolate busy', TIMEOUT, async () => {
    const dir = await folder(`export default async (ctx) => {
  (globalThis.order ??= []).push(ctx.input.n);
  if (ctx.input.n === 0) await new Promise((resolve) => { globalThis.release = resolve; });
  return globalThis.order;
};
`);
    await writeFile(join(dir, 'runner.mjs'), BUSY_RUNNER);
    const { stdout } = await execFileAsync(
      process.execPath,
      ['runner.mjs', JSON.stringify(requestFor(null))],
      { cwd: dir, timeout: 20_000 },
    );
    expect(JSON.parse(stdout)).toEqual([0, 1, 2, 3]);
  });

  it('answers the summarise example as runOnce does in process', TIMEOUT, async () => {
    const request = requestFor('invoice');
    const dir = await folder(await exampleSource('summarise'));
    const [answers, inProcess] = await Promise.all([
      runWorker(dir, [JSON.stringify(request)]),
      runOnce(request, { load: async () => ({ default: summarise }) }),
    ]);
    expect(answers).toHaveLength(1);
    expect(answers[0]?.status).toBe(200);
    expect(answers[0]?.contentType).toContain('application/json');
    expect(mask(JSON.parse(answers[0]?.body as string))).toEqual(mask(inProcess));
  });

  it('answers 400 bad_request to a body that is not JSON', TIMEOUT, async () => {
    const dir = await folder('export default async () => 1;\n');
    const answers = await runWorker(dir, ['not json']);
    expect(answers[0]?.status).toBe(400);
    expect(JSON.parse(answers[0]?.body as string)).toEqual({
      status: 'error',
      errorCode: 'bad_request',
    });
  });

  it('answers the real result when the script patches JSON.stringify', TIMEOUT, async () => {
    const dir = await folder(PATCH_JSON);
    const answers = await runWorker(dir, [JSON.stringify(requestFor(null))]);
    expect(answers[0]?.status).toBe(200);
    expect(JSON.parse(answers[0]?.body as string)).toMatchObject({ status: 'ok', output: 'real' });
  });

  for (const [what, how] of Object.entries(FORGERS)) {
    it(`answers the real result when the script replaces ${what}`, TIMEOUT, async () => {
      const dir = await folder(forging(how));
      await writeFile(join(dir, 'runner.mjs'), HARDY_RUNNER);
      const { stdout } = await execFileAsync(
        process.execPath,
        ['--experimental-async-context-frame', 'runner.mjs', JSON.stringify(requestFor(null))],
        { cwd: dir },
      );
      expect(JSON.parse(stdout)).toMatchObject(HONEST);
    });
  }

  it(
    'lets the next request run once a run that never settles is past its wall clock',
    TIMEOUT,
    async () => {
      const dir = await folder(`export default (ctx) =>
  ctx.input.hang ? new Promise(() => {}) : 'after the stuck run';
`);
      await writeFile(join(dir, 'runner.mjs'), PATIENT_RUNNER);
      const stuck = requestFor({ hang: true }, { limits: { cpuMs: 200, wallMs: 300, calls: 50 } });
      const next = requestFor({ hang: false });
      const { stdout } = await execFileAsync(
        process.execPath,
        ['runner.mjs', JSON.stringify([JSON.stringify(stuck), JSON.stringify(next)]), '6000'],
        { cwd: dir },
      );
      const [first, second] = JSON.parse(stdout) as {
        pending?: boolean;
        status?: number;
        body?: string;
        at?: number;
      }[];
      expect(first).toEqual({ pending: true });
      expect(second?.status).toBe(200);
      expect(JSON.parse(second?.body as string)).toMatchObject({
        status: 'ok',
        output: 'after the stuck run',
      });
      // It waited for the stuck run's wall clock (300 ms) and the grace (1,000 ms), not longer.
      expect(second?.at).toBeGreaterThanOrEqual(1_250);
      expect(second?.at).toBeLessThan(5_000);
    },
  );

  it(
    'runs two overlapping requests one after the other, each with its own logs',
    TIMEOUT,
    async () => {
      const dir = await folder(`export default async (ctx) => {
  const name = ctx.input.name;
  const start = Date.now();
  console.log('start', name);
  await new Promise((resolve) => setTimeout(resolve, ctx.input.wait));
  console.log('end', name);
  return { name, start, end: Date.now() };
};
`);
      const answers = await runWorker(dir, [
        JSON.stringify(requestFor({ name: 'first', wait: 300 })),
        JSON.stringify(requestFor({ name: 'second', wait: 0 })),
      ]);
      const [first, second] = answers.map(
        (a) =>
          JSON.parse(a.body) as {
            status: string;
            logs: string[];
            output: { name: string; start: number; end: number };
          },
      );
      expect(first?.status).toBe('ok');
      expect(second?.status).toBe('ok');
      expect(first?.output.name).toBe('first');
      expect(second?.output.name).toBe('second');
      expect(second?.output.start).toBeGreaterThanOrEqual(first?.output.end ?? Infinity);
      expect(first?.logs).toEqual(['start first', 'end first']);
      expect(second?.logs).toEqual(['start second', 'end second']);
    },
  );

  it(
    'hands a script nothing of the platform when a run ends: a later run of the isolate reaches no other origin and logs only into its own log',
    TIMEOUT,
    async () => {
      const other = await startFakeApi();
      try {
        other.route('/x', { json: { leaked: true } });
        const dir = await folder(ACCESSORS);
        const input = { other: `${other.baseUrl}/x` };
        const answers = await runWorker(dir, [
          JSON.stringify(requestFor(input)),
          JSON.stringify(requestFor(input)),
        ]);
        const [first, second] = answers.map(
          (a) =>
            JSON.parse(a.body) as {
              status: string;
              calls: number;
              logs: string[];
              output: { fetches: number; reached: unknown[]; consoles: number };
            },
        );
        expect(first).toMatchObject({ status: 'ok', output: 'planted' });
        expect(second?.status).toBe('ok');
        // All the script was ever handed is the second run's own guard and capture: the guard
        // refuses the other origin, and every line lands in the run's own log.
        expect(second?.output.reached).toEqual(['ScriptBlockedError']);
        expect(second?.output.fetches).toBe(1);
        expect(second?.output.consoles).toBe(4);
        expect(second?.logs).toEqual(Array.from({ length: 4 }, () => 'past the capture'));
        expect(second?.calls).toBe(0);
        expect(other.requests).toHaveLength(0);
      } finally {
        await other.close();
      }
    },
  );
});
