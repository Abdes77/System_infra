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
      'v2-column-default',
      'v2-column-type',
    ]);
    for (const c of cases) {
      const r = run(join(fixtures, c.name));
      expect(r.status, c.name).toBe(1);
      const expected = readFileSync(join(fixtures, c.name, 'expect.txt'), 'utf8').trim();
      expect(errorLines(r.stderr), c.name).toEqual([expected]);
    }
  });

  // Parity copies a system column onto every generated table (tenancy.md 8.4): one the renderer
  // does not hold would fail it for every tenant while the release goes on (TS10AS17, review S11).
  describe('a column added to a json records table', () => {
    const migration = (sql: string) => put('packages/db/migrations/tenant/9001_x.sql', sql);
    const WHERE = 'packages/db/migrations/tenant/9001_x.sql';
    const END =
      'which the renderer of generated tables does not hold (packages/db/src/generated/render.ts)';

    it('passes with a type and a default the renderer holds, in every way they are written', () => {
      migration(
        [
          'alter table tenant.records_v2 add column a uuid;',
          'alter table tenant.records add column b int8 not null default 0;',
          "ALTER TABLE ONLY tenant.records_v2 ADD c TEXT NOT NULL DEFAULT '', add column if not exists d bool default false not null;",
          'alter table if exists "tenant"."records_v2" add column "e" timestamp with time zone default now(),',
          "  add column f jsonb not null default '{}'::jsonb, add column g boolean default true, add h date null,",
          '  add constraint x check (length(c) < 9), alter column a set not null;',
          'alter table tenant.records_v2 add constraint y check (a is not null) not valid;',
          'alter table tenant.records_v2_other add column k smallint;',
          'alter table tenant.other add column l smallint;',
          '-- alter table tenant.records_v2 add column m smallint;',
          "/* it's not: alter table tenant.records_v2 add column n smallint; */",
          "alter table tenant.records_v2 add column o text default ''::text;",
          '',
        ].join('\n'),
      );
      const r = run();
      expect(r.stderr).toBe('');
      expect(r.status).toBe(0);
    });

    it.each([
      ['smallint', 'the type "smallint"'],
      ['varchar(10)', 'the type "varchar(10)"'],
      ['numeric(12,2)', 'the type "numeric(12,2)"'],
      ['text[]', 'the type "text[]"'],
      ["text not null default 'x'", 'the default "\'x\'"'],
      ['integer default -1', 'the default "-1"'],
      // The catalog writes a literal past int4 as '…'::bigint.
      ['bigint default 5000000000', 'the default "5000000000"'],
      ['timestamptz default current_timestamp', 'the default "current_timestamp"'],
      ["text default lower('A')", 'the default "lower(\'A\')"'],
      ['text not null', 'the default "none" beside not null'],
      ['uuid references platform.x (id)', 'the clause "references platform.x (id)"'],
      ['bigint generated always as identity', 'the clause "generated always as identity"'],
      ['text collate "C"', 'the clause "collate "C""'],
    ])('refuses %s', (definition, what) => {
      migration(
        `create table tenant.z (id uuid);\nalter table tenant.records_v2 add column a uuid,\n  add column zz ${definition};\n`,
      );
      const r = run();
      expect(r.status).toBe(1);
      expect(errorLines(r.stderr)).toEqual([
        `${WHERE}:3: adds zz to tenant.records_v2 with ${what}, ${END}`,
      ]);
    });

    it('reads a statement inside a do block or a string too', () => {
      migration(
        "do $x$ begin\n  execute 'alter table tenant.records add column zz smallint';\nend $x$;\n",
      );
      const r = run();
      expect(r.status).toBe(1);
      expect(errorLines(r.stderr)).toEqual([
        `${WHERE}:2: adds zz to tenant.records with the type "smallint", ${END}`,
      ]);
    });
  });
});
