// The public-api check: a clean public procedure passes; the document rules (T09DS02) are skipped
// in a fixture root without packages/api-contract/openapi/v1.json, pass on a matching document
// and fail on a document that differs from the generator, on a path that is not
// /<group>/<name> and on a method other than post. On the repository, the committed v1.json is
// what `pnpm api:openapi --stdout` prints, byte for byte.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const repo = join(import.meta.dirname, '..', '..', '..');
const script = join(import.meta.dirname, '..', 'public-api.mjs');
const DOCUMENT = 'packages/api-contract/openapi/v1.json';
let root: string;

const put = (rel: string, value: unknown) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), `${JSON.stringify(value, null, 2)}\n`);
};

const run = (...args: string[]) =>
  spawnSync('node', [script, ...args], { encoding: 'utf8', cwd: repo });
/** The error lines of a failed run, without their indent. */
const errorLines = (stderr: string) =>
  stderr
    .split('\n')
    .filter((l) => l.startsWith('  '))
    .map((l) => l.trim());

const contract = {
  format: 1,
  procedures: [
    {
      path: 'items.list',
      meta: { feature: 'core', publicApi: true, scope: 'tenant' },
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: { type: 'object', properties: {}, additionalProperties: false },
      errors: {},
    },
    {
      path: 'items.secret',
      meta: { feature: 'core', scope: 'app' },
      input: { type: 'object', properties: {}, additionalProperties: false },
      output: { type: 'object', properties: {}, additionalProperties: false },
      errors: {},
    },
  ],
};

const doc = (paths: Record<string, unknown>) => ({
  openapi: '3.1.1',
  info: { title: 'Workspace API', version: '1' },
  paths,
});
const good = doc({ '/items/list': { post: { operationId: 'items.list', 'x-feature': 'core' } } });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'public-api-'));
  put('current/contract.json', contract);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('public-api check', () => {
  it('passes a clean public procedure', () => {
    const r = run(root);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('public-api ok: 1 public procedures');
  });

  it('skips the document rules in a root without the document', () => {
    // The generator's output would not match anything, but no v1.json means no comparison.
    put('current/openapi.json', doc({ '/other/thing': { get: {} } }));
    const r = run(root);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).not.toContain(DOCUMENT);
  });

  it('passes a document that matches the generator, whatever its key order', () => {
    put('current/openapi.json', good);
    const reordered = { paths: good.paths, info: { version: '1', title: 'Workspace API' } };
    put(DOCUMENT, { ...reordered, openapi: '3.1.1' });
    const r = run(root);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(`1 paths in ${DOCUMENT}`);
  });

  it('fails a document that differs from the generator, naming the repair', () => {
    put('current/openapi.json', good);
    put(DOCUMENT, { ...good, info: { title: 'Workspace API', version: '2' } });
    const r = run(root);
    expect(r.status).toBe(1);
    expect(errorLines(r.stderr)).toEqual([
      `${DOCUMENT} differs from what the generator writes; run \`pnpm api:openapi\`, then commit \`${DOCUMENT}\``,
    ]);
  });

  it('fails a path that is not /<group>/<name> of a public procedure', () => {
    const bad = doc({
      '/items/list': { post: {} },
      '/items/secret': { post: {} },
      '/v1/items/list': { post: {} },
    });
    put('current/openapi.json', bad);
    put(DOCUMENT, bad);
    const r = run(root);
    expect(r.status).toBe(1);
    const lines = errorLines(r.stderr);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^\/items\/secret: path is not \/<group>\/<name> of a public/);
    expect(lines[1]).toMatch(/^\/v1\/items\/list: path is not \/<group>\/<name> of a public/);
  });

  it('fails a method other than post and a missing public path', () => {
    const bad = doc({ '/items/list': { get: {}, post: {}, parameters: [] } });
    put('current/openapi.json', bad);
    put(DOCUMENT, bad);
    expect(errorLines(run(root).stderr)).toEqual([
      '/items/list: method get is not allowed; every operation is POST',
    ]);
    const none = doc({});
    put('current/openapi.json', none);
    put(DOCUMENT, none);
    expect(errorLines(run(root).stderr)).toEqual([
      '/items/list: public procedure missing from the document',
    ]);
  });

  it('fails a document of 300,000 bytes or more', () => {
    const big = { ...good, 'x-padding': 'x'.repeat(300_000) };
    put('current/openapi.json', big);
    put(DOCUMENT, big);
    const lines = errorLines(run(root).stderr);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(
      /^packages\/api-contract\/openapi\/v1\.json is \d+ bytes \(limit 300000\)/,
    );
  });

  it('fails a /records/list filter that reaches no $ref', () => {
    put('current/contract.json', {
      ...contract,
      procedures: [{ ...contract.procedures[0], path: 'records.list' }],
    });
    const body = (filter: unknown) => ({
      requestBody: {
        content: { 'application/json': { schema: { type: 'object', properties: { filter } } } },
      },
    });
    const inlined = doc({ '/records/list': { post: body({ type: 'object' }) } });
    put('current/openapi.json', inlined);
    put(DOCUMENT, inlined);
    expect(errorLines(run(root).stderr)).toEqual([
      '/records/list: the filter of the request body reaches no $ref; pass the recursive filter schema as a common schema in tools/api/openapi.mjs',
    ]);
    const referenced = doc({
      '/records/list': { post: body({ $ref: '#/components/schemas/ExprNode' }) },
    });
    put('current/openapi.json', referenced);
    put(DOCUMENT, referenced);
    expect(run(root).status).toBe(0);
  });

  it('passes the repository and fails it with a changed copy of v1.json', () => {
    const ok = run();
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout).toContain(`10 paths in ${DOCUMENT}`);

    const changed = JSON.parse(readFileSync(join(repo, DOCUMENT), 'utf8'));
    changed.info.title = 'Another API';
    put('changed.json', changed);
    const r = run(`--document=${join(root, 'changed.json')}`);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('run `pnpm api:openapi`, then commit');
    expect(errorLines(r.stderr)).toHaveLength(1);
  });

  it('commits exactly what pnpm api:openapi --stdout prints, the same on every run', () => {
    const gen = join(repo, 'tools', 'api', 'openapi.mjs');
    const first = spawnSync('node', [gen, '--stdout'], { encoding: 'utf8' });
    const second = spawnSync('node', [gen, '--stdout'], { encoding: 'utf8' });
    expect(first.status, first.stderr).toBe(0);
    expect(second.stdout).toBe(first.stdout);
    expect(first.stdout).toBe(readFileSync(join(repo, DOCUMENT), 'utf8'));
  });
});
