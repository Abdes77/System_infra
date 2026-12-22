// The record-tables check: a record table named outside the record seam fails it with the path and
// the line; the allowed places (tests, tools/perf, migrations, comments, other tables) pass.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = join(import.meta.dirname, '..', 'record-tables.mjs');
let root: string;

const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};

const run = (at = root) => spawnSync('node', [script, at], { encoding: 'utf8' });
const fixtures = join(import.meta.dirname, '..', 'fixtures', 'record-tables');
/** The error lines of a failed run, without their indent. */
const errorLines = (stderr: string) =>
  stderr
    .split('\n')
    .filter((l) => l.startsWith('  '))
    .map((l) => l.trim());

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'record-tables-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('record-tables check', () => {
  it('passes a tree whose only hits are in allowed places', () => {
    put('packages/server/test/a.test.ts', "export const q = 'select 1 from tenant.records';\n");
    put('tools/perf/x.ts', "export const q = 'select 1 from tenant.record_index';\n");
    put('packages/db/migrations/0001_init.sql', 'create table tenant.records_v2 (id text);\n');
    put(
      'packages/db/online/0101_fill.ts',
      '// the fill reads tenant.records and tenant.record_index_v2\nexport const ok = 1;\n',
    );
    put(
      'packages/server/src/s.ts',
      "export const a = 'select * from tenant.record_index_fields';\n" +
        "export const b = 'select * from tenant.records_copy_dirty';\n",
    );
    const r = run();
    expect(r.stderr).toBe('');
    expect(r.stdout).toMatch(/^record-tables ok: \d+ files/);
    expect(r.status).toBe(0);
  });

  it('fails a hit outside the seam with its path and line', () => {
    put(
      'packages/server/src/bad.ts',
      'export const a = 1;\n\nexport const q = `\n  select 1 from tenant.records_v2\n`;\n',
    );
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('record-tables check failed');
    expect(r.stderr).toContain(
      'packages/server/src/bad.ts:4: names records_v2 outside the record seam (use tableOf / indexTableOf of @erp/records)',
    );
  });
  // The allowed places of the brief (T02BS06, and the move list of TS6DS02), exactly: each one passes, and a near miss of each
  // (a sibling file or folder) fails, so the list can neither grow nor shrink unnoticed.
  it('allows exactly the places of its brief', () => {
    const q = "export const q = 'select 1 from tenant.records';\n";
    const allowed = [
      'packages/records/src/store/x.ts',
      'packages/db/src/records-split.ts',
      'packages/db/src/copy/policies.ts',
      'packages/db/migrations/tenant/9999_x.sql',
      'tools/perf/x.ts',
      'tools/records/x.ts',
      'tools/rehearse/x.mjs',
      'tools/kpi/k1-selftest.mjs',
      'tools/checks/x.mjs',
      'packages/server/test/x.ts',
      'packages/server/tests/x.ts',
      'apps/client/e2e/x.ts',
      'apps/client/src/__tests__/x.ts',
      'packages/server/src/x.test.ts',
      'apps/client/src/x.spec.tsx',
    ];
    for (const rel of allowed)
      put(rel, rel.endsWith('.sql') ? 'select 1 from tenant.records;\n' : q);
    const ok = run();
    expect(ok.stderr).toBe('');
    expect(ok.status).toBe(0);

    const nearMisses = [
      'packages/records/test-support.ts',
      'packages/db/src/records-split-extra.ts',
      'packages/db/src/copy/policies-extra.ts',
      'packages/db/src/copy/bulk.ts',
      'packages/db/src/policies.ts',
      'packages/db/src/tenant-db.ts',
      'packages/db/online/0250_x.ts',
      'tools/perfx/x.ts',
      'tools/kpi/k1.mjs',
      'tools/search/x.ts',
      'packages/server/src/testing.ts',
      'packages/server/src/x.tests.ts',
    ];
    for (const rel of nearMisses) put(rel, q);
    const bad = run();
    expect(bad.status).toBe(1);
    expect(
      errorLines(bad.stderr)
        .map((l) => l.split(':')[0])
        .sort(),
    ).toEqual([...nearMisses].sort());
  });

  // Each fixture of the self-test fails with its own hit and nothing else: the self-test only
  // checks that the report contains the fixture's `expect.txt`.
  it('fails each fixture for its expected hit only', () => {
    const cases = readdirSync(fixtures, { withFileTypes: true }).filter((e) => e.isDirectory());
    expect(cases.map((c) => c.name).sort()).toEqual([
      'db-src',
      'index-v2',
      'mixed',
      'server-src',
      'sql',
      'tools-src',
    ]);
    for (const c of cases) {
      const r = run(join(fixtures, c.name));
      expect(r.status, c.name).toBe(1);
      const expected = readFileSync(join(fixtures, c.name, 'expect.txt'), 'utf8').trim();
      expect(errorLines(r.stderr), c.name).toEqual([expected]);
    }
  });
});
