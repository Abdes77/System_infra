// The track's pieces together, as T19B and T19C use them (design part 19, 4.1): each example of
// `packages/script-sdk/examples/` is compiled with `compileScript`, deployed to the local stand-in
// under `deploymentName(newId())`, run with `effectiveLimits({})` against the fake API, and gives
// the expected output, logs and calls; the fake API sees exactly the expected requests (method,
// path, bearer, body). The same compiled code answers alike through `worker.mjs`. A call to
// another origin, an API answer that is a redirect, a run past its calls and a run past a small
// wall clock end as designed through the whole chain.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Json } from '@erp/script-sdk';
import { runtimeFiles } from '@erp/script-sdk/runtime';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { newId } from '../../script-sdk/runtime/core.mjs';
import { type FakeApi, startFakeApi } from '../../script-sdk/test/fake-api.ts';
import * as main from '../src/index.ts';
import {
  compileScript,
  DEFAULT_LIMITS,
  deploymentName,
  effectiveLimits,
  LIMIT_CEILINGS,
  type RunRequest,
  type RunResult,
  type ScriptLimits,
  type ScriptSandbox,
} from '../src/index.ts';
import * as testingEntry from '../src/testing.ts';
import { createLocalSandbox } from '../src/testing.ts';

const execFileAsync = promisify(execFile);
const TIMEOUT = { timeout: 20_000 };
const TENANT_HEX = '0191f0c2a0b37c4d8e9f00112233aabb';
const TENANT_ID = '0191f0c2-a0b3-7c4d-8e9f-00112233aabb';
const TOKEN = `erps1_${TENANT_HEX}_${'cd'.repeat(16)}_${'B'.repeat(21)}-_${'y'.repeat(20)}`;
const RUN: RunRequest['run'] = {
  id: '0191f0c2-0000-7000-8000-000000000001',
  key: 'examples',
  attempt: 1,
  trigger: 'test',
  readOnly: false,
};
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let base: string;
let sandbox: ScriptSandbox;
/** The platform API the runs may call. */
let api: FakeApi;
/** Another origin: a script may never reach it, neither directly nor through a redirect. */
let elsewhere: FakeApi;

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'script-examples-'));
  sandbox = createLocalSandbox({ dir: join(base, 'sandbox') });
  [api, elsewhere] = await Promise.all([startFakeApi(), startFakeApi()]);
});
beforeEach(() => {
  api.reset();
  elsewhere.reset();
  api.route('/records/list', { json: { rows: [{ id: 'a' }, { id: 'b' }], total: 2 } });
  api.route('/records/create', (req) => ({
    json: { record: { ...(req.body as object), version: 1 } },
  }));
  api.route('/scriptApi/connector', { json: { status: 200, output: { found: true } } });
  elsewhere.route('/records/list', { json: { rows: [{ id: 'stolen' }], total: 1 } });
  elsewhere.route('/x', { json: { secret: true } });
});
afterAll(async () => {
  await Promise.all([api.close(), elsewhere.close()]);
  await rm(base, { recursive: true, force: true });
});

const exampleSource = (name: string): Promise<string> =>
  readFile(new URL(`../../script-sdk/examples/${name}.ts`, import.meta.url), 'utf8');

function compiled(source: string): string {
  const result = compileScript(source);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.js;
}

/** Deploys `js` under the name of a fresh version id and runs it once, as T19C will. */
async function deployAndRun(
  js: string,
  input: Json,
  stored: Partial<ScriptLimits> = {},
): Promise<RunResult> {
  const name = deploymentName(newId());
  expect(name).toMatch(/^erp-s-[0-9a-f]{32}$/);
  await sandbox.deploy(name, js);
  try {
    return await sandbox.run({
      name,
      input,
      token: TOKEN,
      apiBase: api.baseUrl,
      limits: effectiveLimits(stored),
      run: RUN,
    });
  } finally {
    await sandbox.remove(name);
  }
}

/** What a fake API saw, in order: method, path, bearer, content type and body. */
const seen = (fake: FakeApi) =>
  fake.requests.map((r) => ({
    method: r.method,
    path: r.path,
    authorization: r.headers.authorization,
    contentType: r.headers['content-type'],
    body: r.body,
  }));

const call = (path: string, body: unknown) => ({
  method: 'POST',
  path,
  authorization: `Bearer ${TOKEN}`,
  contentType: 'application/json',
  body,
});

describe('the examples, compiled, deployed and run end to end', () => {
  it('runs call-connector', TIMEOUT, async () => {
    const res = await deployAndRun(compiled(await exampleSource('call-connector')), null);
    expect(res).toMatchObject({
      status: 'ok',
      output: { status: 200, output: { found: true } },
      logs: [],
      calls: 1,
      cpuMs: null,
    });
    expect(seen(api)).toEqual([
      call('/scriptApi/connector', {
        connection: 'crm',
        operation: 'contacts.find',
        input: { email: 'ada@example.com' },
      }),
    ]);
    expect(seen(elsewhere)).toEqual([]);
  });

  it('runs create-record with an id the platform recorded', TIMEOUT, async () => {
    const res = await deployAndRun(compiled(await exampleSource('create-record')), null);
    const recorded = seen(api);
    expect(recorded).toHaveLength(1);
    const id = String((recorded[0]?.body as { id?: unknown } | undefined)?.id);
    expect(id).toMatch(UUID_V7);
    expect(recorded).toEqual([
      call('/records/create', {
        typeId: 'note',
        values: { title: 'From a script', body: 'Hello' },
        id,
      }),
    ]);
    expect(res).toMatchObject({
      status: 'ok',
      output: {
        id,
        created: {
          record: {
            typeId: 'note',
            values: { title: 'From a script', body: 'Hello' },
            id,
            version: 1,
          },
        },
      },
      logs: [],
      calls: 1,
    });
  });

  it('runs rows without a call', TIMEOUT, async () => {
    const res = await deployAndRun(compiled(await exampleSource('rows')), { count: 2 });
    expect(res).toMatchObject({
      status: 'ok',
      output: {
        rows: [
          { n: 1, label: 'Row 1' },
          { n: 2, label: 'Row 2' },
        ],
      },
      logs: [],
      calls: 0,
    });
    expect(seen(api)).toEqual([]);
  });

  it('runs summarise with the tenant of its token', TIMEOUT, async () => {
    const res = await deployAndRun(compiled(await exampleSource('summarise')), 'invoice');
    expect(res).toMatchObject({
      status: 'ok',
      output: { typeId: 'invoice', count: 2, tenant: TENANT_ID },
      logs: ['listed invoice 2'],
      calls: 1,
    });
    expect(seen(api)).toEqual([call('/records/list', { limit: 50, typeId: 'invoice' })]);
  });

  it('answers the same compiled code alike through worker.mjs', TIMEOUT, async () => {
    const js = compiled(await exampleSource('summarise'));
    const local = await deployAndRun(js, 'invoice');
    const localSeen = seen(api);
    api.requests.length = 0;

    const dir = await mkdtemp(join(base, 'worker-'));
    const files = runtimeFiles();
    await writeFile(join(dir, 'core.mjs'), files['core.mjs']);
    await writeFile(join(dir, 'worker.mjs'), files['worker.mjs']);
    await writeFile(join(dir, 'script.mjs'), js);
    await writeFile(
      join(dir, 'runner.mjs'),
      `import process from 'node:process';
import worker from './worker.mjs';
const stringify = JSON.stringify;
const res = await worker.fetch(
  new Request('https://runner.invalid/run', { method: 'POST', body: process.argv[2] }),
);
const text = await res.text();
process.stdout.write(stringify({ status: res.status, body: text }) + '\\n', () => process.exit(0));
`,
    );
    const body = JSON.stringify({
      input: 'invoice',
      token: TOKEN,
      apiBase: api.baseUrl,
      limits: effectiveLimits({}),
      run: RUN,
    });
    const { stdout } = await execFileAsync(process.execPath, ['runner.mjs', body], { cwd: dir });
    const answer = JSON.parse(stdout) as { status: number; body: string };
    expect(answer.status).toBe(200);
    const worker = JSON.parse(answer.body) as Record<string, unknown>;
    const { cpuMs: _cpu, wallMs: _wall, ...rest } = local;
    expect(worker).toEqual({ ...rest, hosts: [] });
    expect(seen(api)).toEqual(localSeen);
  });
});

describe('runs that end as designed through the whole chain', () => {
  it('refuses a call to another origin and sends nothing there', TIMEOUT, async () => {
    const res = await deployAndRun(
      compiled(`import type { Json, ScriptContext } from '@erp/script-sdk';
export default async (ctx: ScriptContext): Promise<Json> => {
  const answer = await fetch(String(ctx.input));
  return answer.status;
};
`),
      `${elsewhere.baseUrl}/x`,
    );
    expect(res).toMatchObject({
      status: 'error',
      errorCode: 'script_error',
      errorMessage: 'fetch refused: only the platform API may be called',
      calls: 0,
    });
    expect(res.output).toBeUndefined();
    expect(seen(elsewhere)).toEqual([]);
    expect(seen(api)).toEqual([]);
  });

  it('refuses an API answer that is a redirect and never follows it', TIMEOUT, async () => {
    api.route('/records/list', {
      status: 302,
      headers: { location: `${elsewhere.baseUrl}/records/list` },
    });
    const res = await deployAndRun(
      compiled(`import type { Json, ScriptContext } from '@erp/script-sdk';
export default async (ctx: ScriptContext): Promise<Json> => {
  try {
    await fetch(String(ctx.input) + '/records/list', { method: 'POST', redirect: 'follow' });
  } catch (err) {
    ctx.log('raw', (err as Error).message);
  }
  await ctx.records.list('invoice');
  return 'followed';
};
`),
      api.baseUrl,
    );
    expect(res).toMatchObject({
      status: 'error',
      errorCode: 'script_error',
      errorMessage: 'fetch refused: redirects are not followed',
      logs: ['raw fetch refused: redirects are not followed'],
      calls: 2,
    });
    expect(res.output).toBeUndefined();
    expect(seen(api).map((r) => r.path)).toEqual(['/records/list', '/records/list']);
    expect(seen(api)[1]).toEqual(call('/records/list', { typeId: 'invoice' }));
    expect(seen(elsewhere)).toEqual([]);
  });

  it(
    'ends a run that passes its calls as limit_calls, even when the script catches it',
    TIMEOUT,
    async () => {
      const res = await deployAndRun(
        compiled(`import type { Json, ScriptContext } from '@erp/script-sdk';
export default async (ctx: ScriptContext): Promise<Json> => {
  for (let page = 0; page < 5; page++) {
    try {
      await ctx.records.list('invoice', { page });
    } catch (err) {
      ctx.log((err as Error).message);
    }
  }
  return 'all pages';
};
`),
        null,
        { calls: 3 },
      );
      expect(res).toMatchObject({
        status: 'limit',
        errorCode: 'limit_calls',
        calls: 3,
        logs: ['script limit reached: calls', 'script limit reached: calls'],
      });
      expect(res.output).toBeUndefined();
      expect(seen(api)).toEqual(
        [0, 1, 2].map((page) => call('/records/list', { page, typeId: 'invoice' })),
      );
    },
  );

  it('kills a run past a small wall clock', TIMEOUT, async () => {
    const started = Date.now();
    const res = await deployAndRun(compiled('export default () => {\n  for (;;) {}\n};\n'), null, {
      wallMs: 1_000,
    });
    expect(res).toMatchObject({ status: 'timeout', calls: 0, logs: [] });
    expect(res.output).toBeUndefined();
    expect(res.wallMs).toBeGreaterThanOrEqual(950);
    expect(Date.now() - started).toBeLessThan(1_000 + 5_000);
    expect(seen(api)).toEqual([]);
  });

  it('clamps a stored wall clock to the ceiling', () => {
    expect(effectiveLimits({ wallMs: 99_999 })).toEqual({ ...DEFAULT_LIMITS, wallMs: 15_000 });
    expect(LIMIT_CEILINGS.wallMs).toBe(15_000);
  });
});

describe('the seams of the track', () => {
  it('main entry has the names of design 4.1 and nothing of ./testing', () => {
    expect(Object.keys(main).sort()).toEqual([
      'DEFAULT_LIMITS',
      'FIXED_LIMITS',
      'LIMIT_CEILINGS',
      'SandboxUnavailableError',
      'ScriptSandboxConfigError',
      'compileScript',
      'deploymentName',
      'effectiveLimits',
      'sandboxFromEnv',
    ]);
    const testingNames = Object.keys(testingEntry);
    expect(testingNames).toEqual(['createLocalSandbox']);
    for (const name of testingNames) expect(Object.keys(main)).not.toContain(name);
  });

  it('runtime files read no environment', () => {
    const files = runtimeFiles();
    const code = (text: string) => text.replace(/\/\/.*$/gm, '');
    for (const name of ['core.mjs', 'worker.mjs'] as const) {
      expect([name, /\bprocess\b|\benv\b/.test(code(files[name]))]).toEqual([name, false]);
    }
    expect(/\bprocess\.env\b|\benv\b/.test(code(files['node.mjs']))).toBe(false);
  });
});
