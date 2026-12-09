// The record-tables check: a record table named outside the record seam fails it with the path and
// the line; the allowed places (tests, tools/perf, migrations, comments, other tables) pass.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = join(import.meta.dirname, '..', 'record-tables.mjs');
let root: string;

const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};

const run = () => spawnSync('node', [script, root], { encoding: 'utf8' });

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
});
