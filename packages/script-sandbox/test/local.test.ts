// The local stand-in (design part 19, 2.8 and 4.1): a separate Node process with Node's
// permission model, a wall-clock kill, an output cap, a 128 MB heap and an empty environment.
// Each case deploys into a temporary folder under the system's temporary directory.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type FakeApi, startFakeApi } from '../../script-sdk/test/fake-api.ts';
import { compileScript } from '../src/compile.ts';
import { LOCAL_OUTPUT_CAP } from '../src/local.ts';
import { createLocalSandbox } from '../src/testing.ts';
import type { RunRequest, ScriptSandbox } from '../src/types.ts';

const TIMEOUT = { timeout: 20_000 };
const TENANT_HEX = '0191f0c2a0b37c4d8e9f00112233aabb';
const TOKEN = `erps1_${TENANT_HEX}_${'ab'.repeat(16)}_${'A'.repeat(21)}-_${'z'.repeat(20)}`;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const mask = (value: unknown): unknown => JSON.parse(JSON.stringify(value).replace(UUID, '<id>'));

let base: string;
let dir: string;
let sandbox: ScriptSandbox;
let api: FakeApi;

const newName = () => `erp-s-${randomBytes(16).toString('hex')}`;

function request(name: string, extra: Partial<RunRequest> = {}): RunRequest {
  return {
    name,
    input: null,
    token: TOKEN,
    apiBase: api.baseUrl,
    limits: { cpuMs: 200, wallMs: 10_000, calls: 50 },
    run: { id: 'run-1', key: 'k-1', attempt: 1, trigger: 'test', readOnly: false },
    ...extra,
  };
}

/** Deploys `js` under a fresh name and runs it once. */
async function deployAndRun(js: string, extra: Partial<RunRequest> = {}) {
  const name = newName();
  await sandbox.deploy(name, js);
  return sandbox.run(request(name, extra));
}

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'script-local-'));
  dir = join(base, 'sandbox');
  sandbox = createLocalSandbox({ dir });
  api = await startFakeApi();
  api.route('/records/list', { json: { rows: [{ id: 'a' }, { id: 'b' }], total: 2 } });
  api.route('/records/create', (req) => ({
    json: { record: { ...(req.body as object), version: 1 } },
  }));
  api.route('/scriptApi/connector', { json: { status: 200, output: { found: true } } });
});
afterAll(async () => {
  await api.close();
  await rm(base, { recursive: true, force: true });
});

describe('the local sandbox: limits', () => {
  it('is kind local', () => {
    expect(sandbox.kind).toBe('local');
  });

  it('kills an endless loop at the wall clock', TIMEOUT, async () => {
    const started = Date.now();
    const res = await deployAndRun('export default () => { for (;;) {} };\n', {
      limits: { cpuMs: 200, wallMs: 1_500, calls: 50 },
    });
    const took = Date.now() - started;
    expect(res.status).toBe('timeout');
    expect(res.cpuMs).toBeNull();
    expect(res.wallMs).toBeGreaterThanOrEqual(1_400);
    expect(took).toBeLessThan(1_500 + 5_000);
  });

  it('refuses a file write, inside and outside its folder', TIMEOUT, async () => {
    const outside = join(base, 'escaped.txt');
    const name = newName();
    const inside = join(dir, name, 'own.txt');
    await sandbox.deploy(
      name,
      `import { writeFileSync } from 'node:fs';
export default () => {
  try { writeFileSync(${JSON.stringify(inside)}, 'x'); } catch {}
  writeFileSync(${JSON.stringify(outside)}, 'x');
  return 'written';
};
`,
    );
    const res = await sandbox.run(request(name));
    expect(res.status).toBe('error');
    expect(res.output).toBeUndefined();
    expect(existsSync(outside)).toBe(false);
    expect(existsSync(inside)).toBe(false);
  });

  it('ends a script past the 128 MB heap', TIMEOUT, async () => {
    const res = await deployAndRun(
      `export default () => {
  const keep = [];
  for (let i = 0; i < 200; i++) keep.push(Array.from({ length: 1_000_000 }, (_, j) => ({ j, s: 'v' + j })));
  return keep.length;
};
`,
    );
    expect(['limit', 'error']).toContain(res.status);
    expect(res.output).toBeUndefined();
    if (res.status === 'limit') expect(res.errorCode).toBe('limit_memory');
  });

  it('kills a script writing 2 MB straight to standard output', TIMEOUT, async () => {
    const res = await deployAndRun(
      `export default async () => {
  process.stdout.write('x'.repeat(2 * 1024 * 1024));
  await new Promise((r) => setTimeout(r, 2000));
  return 1;
};
`,
    );
    expect(res.status).toBe('limit');
    expect(res.errorCode).toBe('output_too_large');
    expect(LOCAL_OUTPUT_CAP).toBe(1_153_434);
  });

  it('returns an output of exactly 1,048,576 bytes', TIMEOUT, async () => {
    const res = await deployAndRun("export default () => 'x'.repeat(1_048_574);\n");
    expect(res.status).toBe('ok');
    expect(JSON.stringify(res.output)).toHaveLength(1_048_576);
  });

  it('refuses an output one byte over 1 MB (core.mjs)', TIMEOUT, async () => {
    const res = await deployAndRun("export default () => 'x'.repeat(1_048_575);\n");
    expect(res.status).toBe('limit');
    expect(res.errorCode).toBe('output_too_large');
  });

  it('gives the child an empty environment', TIMEOUT, async () => {
    expect(Object.keys(process.env).length).toBeGreaterThan(0);
    const res = await deployAndRun(
      `export default () => {
  console.log(Object.keys(process.env).length);
  return Object.keys(process.env);
};
`,
    );
    expect(res.status).toBe('ok');
    expect(res.logs).toEqual(['0']);
    expect(res.output).toEqual([]);
  });

  it('answers crashed when the process exits without an answer', TIMEOUT, async () => {
    const res = await deployAndRun('export default () => { process.exit(3); };\n');
    expect(res.status).toBe('error');
    expect(res.errorCode).toBe('crashed');
  });
});

describe('the local sandbox: deployments', () => {
  // The answer line is the script's own: it wrote it and left before the runtime could.
  const writing = (answer: string) => `export default () => new Promise(() => {
  process.stdout.write(JSON.stringify(${answer}) + '\\n', () => process.exit(0));
});
`;

  it('keeps its own limits for an answer the script wrote itself', TIMEOUT, async () => {
    const limits = { cpuMs: 200, wallMs: 10_000, calls: 2 };
    const res = await deployAndRun(
      writing(`{ status: 'ok', output: 1, calls: 999, cpuMs: 1, wallMs: 1,
        errorCode: 'x', logs: Array.from({ length: 450 }, () => 'L'.repeat(2000)) }`),
      { limits },
    );
    expect(res).toMatchObject({ status: 'ok', output: 1, calls: 2, cpuMs: null });
    expect(res.errorCode).toBeUndefined();
    expect(res.logs.at(-1)).toBe('[log truncated]');
    expect(res.logs).toHaveLength(9);
    const long = await deployAndRun(
      writing(`{ status: 'error', output: 1, errorCode: 'E'.repeat(9000),
        errorMessage: 'M'.repeat(9000), calls: 0, logs: ['é'.repeat(3000), 'next'] }`),
    );
    expect(long.output).toBeUndefined();
    expect(long.errorCode).toBe('script_error');
    expect(long.errorMessage).toBe('M'.repeat(500));
    expect(long.logs).toEqual(['é'.repeat(1024), 'next']);
  });

  it('refuses an output over 1 MB that the script wrote itself', TIMEOUT, async () => {
    const res = await deployAndRun(
      writing(`{ status: 'ok', output: 'x'.repeat(1_048_576), calls: 0, logs: [] }`),
    );
    expect(res).toMatchObject({ status: 'limit', errorCode: 'output_too_large' });
    expect(res.output).toBeUndefined();
  });

  it('writes the three files and does not rewrite the same code', TIMEOUT, async () => {
    const name = newName();
    await sandbox.deploy(name, 'export default () => 1;\n');
    expect((await readdir(join(dir, name))).sort()).toEqual(['core.mjs', 'node.mjs', 'script.mjs']);
    const before = await stat(join(dir, name, 'script.mjs'));
    const coreBefore = await stat(join(dir, name, 'core.mjs'));
    await new Promise((r) => setTimeout(r, 50));
    await sandbox.deploy(name, 'export default () => 1;\n');
    expect((await stat(join(dir, name, 'script.mjs'))).mtimeMs).toBe(before.mtimeMs);
    expect((await stat(join(dir, name, 'core.mjs'))).mtimeMs).toBe(coreBefore.mtimeMs);
    await sandbox.deploy(name, 'export default () => 2;\n');
    const after = await stat(join(dir, name, 'script.mjs'));
    expect(after.mtimeMs).not.toBe(before.mtimeMs);
    expect(await readFile(join(dir, name, 'script.mjs'), 'utf8')).toBe('export default () => 2;\n');
    expect((await sandbox.run(request(name))).output).toBe(2);
  });

  it('answers script_missing for an unknown name and removes a deployment', TIMEOUT, async () => {
    const missing = await sandbox.run(request(newName()));
    expect(missing).toMatchObject({ status: 'error', errorCode: 'script_missing' });
    const name = newName();
    await sandbox.deploy(name, 'export default () => 1;\n');
    await sandbox.remove(name);
    expect(existsSync(join(dir, name))).toBe(false);
    await expect(sandbox.remove(name)).resolves.toBeUndefined();
    expect((await sandbox.run(request(name))).errorCode).toBe('script_missing');
  });

  it('refuses a name that is not a deployment name and touches nothing', async () => {
    const sentinel = join(base, 'sentinel.txt');
    await writeFile(sentinel, 'keep');
    const name = newName();
    await sandbox.deploy(name, 'export default () => 1;\n');
    const listing = async () => [(await readdir(base)).sort(), (await readdir(dir)).sort()];
    const before = await listing();
    await expect(sandbox.run(request('../..'))).rejects.toThrow(TypeError);
    await expect(sandbox.remove('../..')).rejects.toThrow(TypeError);
    await expect(sandbox.deploy('x', 'export default () => 1;\n')).rejects.toThrow(TypeError);
    await expect(sandbox.remove(`../${name}`)).rejects.toThrow(TypeError);
    await expect(sandbox.deploy(`${name}/..`, 'x')).rejects.toThrow(TypeError);
    expect(await listing()).toEqual(before);
    expect(await readFile(sentinel, 'utf8')).toBe('keep');
    expect(existsSync(join(dir, name, 'script.mjs'))).toBe(true);
  });
});

describe('the local sandbox: the examples, compiled', () => {
  const examples = [
    {
      name: 'call-connector',
      input: null,
      output: { status: 200, output: { found: true } },
      logs: [],
      calls: 1,
    },
    {
      name: 'create-record',
      input: null,
      output: {
        id: '<id>',
        created: {
          record: {
            typeId: 'note',
            values: { title: 'From a script', body: 'Hello' },
            id: '<id>',
            version: 1,
          },
        },
      },
      logs: [],
      calls: 1,
    },
    {
      name: 'rows',
      input: { count: 3 },
      output: {
        rows: [
          { n: 1, label: 'Row 1' },
          { n: 2, label: 'Row 2' },
          { n: 3, label: 'Row 3' },
        ],
      },
      logs: [],
      calls: 0,
    },
    {
      name: 'summarise',
      input: 'invoice',
      output: { typeId: 'invoice', count: 2, tenant: '<id>' },
      logs: ['listed invoice 2'],
      calls: 1,
    },
  ] as const;

  for (const example of examples) {
    it(`runs ${example.name}`, TIMEOUT, async () => {
      const source = await readFile(
        new URL(`../../script-sdk/examples/${example.name}.ts`, import.meta.url),
        'utf8',
      );
      const compiled = compileScript(source);
      if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics));
      const res = await deployAndRun(compiled.js, { input: example.input });
      expect(res.status).toBe('ok');
      expect(mask(res.output)).toEqual(example.output);
      expect(res.logs).toEqual(example.logs);
      expect(res.calls).toBe(example.calls);
      expect(res.cpuMs).toBeNull();
      if (example.name === 'summarise') {
        expect((res.output as { tenant: string }).tenant).toBe(
          '0191f0c2-a0b3-7c4d-8e9f-00112233aabb',
        );
      }
      if (example.name === 'create-record') {
        const out = res.output as { id: string; created: { record: { id: string } } };
        expect(out.created.record.id).toBe(out.id);
      }
    });
  }
});
