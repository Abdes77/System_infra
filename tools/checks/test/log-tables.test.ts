// The log-tables check: a log table named outside the log seam fails it with the path, the line
// and the table; the allowed places, comments and other names (tenant.outbox_id) pass.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = join(import.meta.dirname, '..', 'log-tables.mjs');
let root: string;

const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};

const run = (at = root) => spawnSync('node', [script, at], { encoding: 'utf8' });
const fixtures = join(import.meta.dirname, '..', 'fixtures', 'log-tables');
const errorLines = (stderr: string) =>
  stderr
    .split('\n')
    .filter((l) => l.startsWith('  '))
    .map((l) => l.trim());

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'log-tables-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('log-tables check', () => {
  it('passes a tree whose only hits are comments, other names or allowed places', () => {
    put(
      'packages/server/src/s.ts',
      '// reads tenant.audit_log and tenant.outbox_v2\n' +
        "export const a = 'select tenant.outbox_id from t';\n" +
        "export const b = 'select * from tenant.outbox_dead';\n",
    );
    put('packages/server/src/c.sql', '-- tenant.outbox\nselect 1;\n');
    const q = "export const q = 'select 1 from tenant.outbox';\n";
    put('packages/db/src/logs.ts', q);
    put('packages/db/migrations/0001.sql', 'create table tenant.audit_log_v2 (id text);\n');
    put('packages/db/online/0300_x.ts', q);
    put('tools/kpi/logs.mjs', q);
    put('tools/perf/x.ts', q);
    put('tools/rehearse/x.ts', q);
    put('packages/server/test/a.ts', q);
    put('packages/server/src/x.test.ts', q);
    put('packages/server/test/src/helper.ts', q);
    put('tools/checks/fixtures/x/packages/demo/test/a.ts', q);
    const r = run();
    expect(r.stderr).toBe('');
    expect(r.stdout).toMatch(/^log-tables ok: \d+ files/);
    expect(r.status).toBe(0);
  });

  it('fails a hit outside the seam with its path, line and table', () => {
    put(
      'packages/server/src/bad.ts',
      'export const a = 1;\n\nexport const q = `\n  select 1 from tenant.audit_log\n`;\n',
    );
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('log-tables check failed');
    expect(r.stderr).toContain(
      'packages/server/src/bad.ts:4: names audit_log outside the log seam (use the helpers of logs.ts in @erp/db)',
    );
  });

  it('fails near misses of the allowed places', () => {
    const q = "export const q = 'select 1 from tenant.outbox';\n";
    const misses = [
      'packages/dbx/src/x.ts',
      'packages/db/lib/x.ts',
      'tools/kpix/x.ts',
      'packages/server/src/testing.ts',
      'packages/server/src/inbox/channels/test/adapter.ts',
      'apps/web/src/e2e/x.ts',
    ];
    for (const rel of misses) put(rel, q);
    const r = run();
    expect(r.status).toBe(1);
    expect(
      errorLines(r.stderr)
        .map((l) => l.split(':')[0])
        .sort(),
    ).toEqual([...misses].sort());
  });

  it('fails each fixture for its expected hit only', () => {
    const cases = readdirSync(fixtures, { withFileTypes: true }).filter((e) => e.isDirectory());
    expect(cases.map((c) => c.name).sort()).toEqual(['audit-v2', 'server-outbox', 'sql']);
    for (const c of cases) {
      const r = run(join(fixtures, c.name));
      expect(r.status, c.name).toBe(1);
      const expected = readFileSync(join(fixtures, c.name, 'expect.txt'), 'utf8').trim();
      expect(errorLines(r.stderr), c.name).toEqual([expected]);
    }
  });
});
