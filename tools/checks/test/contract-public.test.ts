// The 365-day rule of `pnpm check:contract` for `-public` exports (docs/design/part-09.md 2.6):
// the cases that must pass, which the self-test (failing fixtures only) cannot show, and the two
// failing rules with their messages. Each case is a temp root with `current/` and `contracts/`.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = join(import.meta.dirname, '..', 'contract.mjs');
const TODAY = '2026-12-17';
let root: string;

const procedure = (path: string, fields: string[], publicApi: boolean) => ({
  path,
  meta: { feature: 'core', ...(publicApi ? { publicApi: true } : {}) },
  input: {
    type: 'object',
    properties: { limit: { type: 'integer' } },
    additionalProperties: false,
  },
  output: {
    type: 'object',
    properties: Object.fromEntries(fields.map((f) => [f, { type: 'string' }])),
    required: fields,
    additionalProperties: false,
  },
  errors: {},
});
const doc = (...procedures: unknown[]) => ({ format: 1, procedures });

const put = (rel: string, json: unknown) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), JSON.stringify(json));
};
/** The date `days` before TODAY. */
const ago = (days: number) =>
  new Date(Date.parse(`${TODAY}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
/** Today's contracts: the tenant one, and the staff one. */
const today = (tenant: unknown, admin: unknown = doc()) => {
  put('current/contract.json', tenant);
  put('current/contract-admin.json', admin);
};
const exportFile = (days: number, suffix: string, json: unknown) =>
  put(`contracts/${ago(days)}-20260101T000000Z-abcdef0${suffix}.json`, json);

const run = () => spawnSync('node', [script, root, `--today=${TODAY}`], { encoding: 'utf8' });
const errorLines = (stderr: string) =>
  stderr
    .split('\n')
    .filter((l) => l.startsWith('  '))
    .map((l) => l.trim());

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'contract-public-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const before = procedure('records.list', ['id', 'name'], true);
const broken = procedure('records.list', ['id'], true);

describe('check:contract, -public exports', () => {
  it('passes a -public export 200 days old, unchanged today', () => {
    exportFile(200, '-public', doc(before));
    today(doc(before));
    const r = run();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('1 exports in range');
    expect(r.stdout).toContain('1 procedures compared');
  });

  it('passes a tenant export 200 days old with a breaking change: tenant exports keep 30 days', () => {
    exportFile(200, '', doc(before));
    today(doc(broken));
    const r = run();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('nothing to compare');
  });

  it('passes a -public export 400 days old with a breaking change: outside 365 days', () => {
    exportFile(400, '-public', doc(before));
    today(doc(broken));
    const r = run();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('nothing to compare');
  });

  it('fails a breaking change against a -public export inside 365 days', () => {
    exportFile(364, '-public', doc(before));
    today(doc(broken));
    const r = run();
    expect(r.status).toBe(1);
    expect(errorLines(r.stderr).join('\n')).toContain(
      'records.list: output.name: output field removed',
    );
  });

  it('still compares an -admin export with the staff contract', () => {
    exportFile(10, '-admin', doc(procedure('admin.tenants.list', ['id', 'name'], false)));
    today(doc(before), doc(procedure('admin.tenants.list', ['id'], false)));
    const r = run();
    expect(r.status).toBe(1);
    expect(errorLines(r.stderr).join('\n')).toContain(
      'admin.tenants.list: output.name: output field removed',
    );
  });

  it('does not read `…-public.json` as a tenant export with a build id ending in -public', () => {
    // A 100-day-old file would be out of range as a tenant export (30 days) and so pass; as a
    // -public export it is in range, so the breaking change must be found.
    exportFile(100, '-public', doc(before));
    today(doc(broken));
    expect(run().status).toBe(1);
  });

  it('fails a procedure that lost the publicApi mark but is still in the tenant contract', () => {
    exportFile(30, '-public', doc(before));
    today(doc(procedure('records.list', ['id', 'name'], false)));
    const r = run();
    expect(r.status).toBe(1);
    expect(errorLines(r.stderr).join('\n')).toContain('records.list: lost the publicApi mark');
  });

  it('fails a procedure that is gone from the tenant contract as missing', () => {
    exportFile(30, '-public', doc(before));
    today(doc(procedure('records.get', ['id'], true)));
    const r = run();
    expect(r.status).toBe(1);
    const lines = errorLines(r.stderr).join('\n');
    expect(lines).toContain('records.list: procedure missing');
    expect(lines).not.toContain('lost the publicApi mark');
  });
});
