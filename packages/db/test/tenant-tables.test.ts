// The restore manifest covers the catalog (design part 38, 2.4, KR3): in every tenant database of
// this run (`main`, and `b` under `pnpm test:split`), every table of schema `tenant` (tables and
// partitioned tables, never a partition) has an entry in `TENANT_TABLES`, and every entry has a
// table. The list is read from the catalog, never written here.
import { TENANT_TABLES, TRANSIENT_TABLES, tenantTableIssues } from '@erp/db';
import { tenantDatabases, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';

const TABLES = `
  select c.relname::text as name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
   order by c.relname`;

describe('TENANT_TABLES matches the catalog', () => {
  for (const db of tenantDatabases()) {
    it(`every table of schema tenant in database ${db.id} has an entry, every entry a table`, async () => {
      const rows = await withConn('migrator', db.target, (c) => c.query<{ name: string }>(TABLES));
      const names = rows.map((r) => r.name);
      expect(names.length, db.id).toBeGreaterThan(0);
      expect(tenantTableIssues(names, TENANT_TABLES), db.id).toEqual([]);
    });
  }

  it('TRANSIENT_TABLES are the entries of kind transient', () => {
    expect(TRANSIENT_TABLES).toEqual(['restore_stage']);
  });
});

describe('tenantTableIssues', () => {
  const manifest = {
    a: { restore: 'restore' },
    b: { restore: 'keep' },
    n: { restore: 'counter', columns: ['next_value'] },
  } as const;

  it('reports nothing when catalog and manifest match', () => {
    expect(tenantTableIssues(['a', 'b', 'n'], manifest)).toEqual([]);
  });

  it('reports a catalog table without an entry, by name', () => {
    const issues = tenantTableIssues(['a', 'b', 'n', 'new_table'], manifest);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('tenant.new_table');
    expect(issues[0]).toContain('no entry');
  });

  it('reports an entry without a table, by name', () => {
    const issues = tenantTableIssues(['a', 'n'], manifest);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('tenant.b');
    expect(issues[0]).toContain('without a table');
  });

  it('reports a counter without columns and a pageRows that is not a positive whole number', () => {
    const issues = tenantTableIssues(['c', 'p0', 'p1', 'p2', 'ok'], {
      c: { restore: 'counter' },
      p0: { restore: 'restore', pageRows: 0 },
      p1: { restore: 'restore', pageRows: 2.5 },
      p2: { restore: 'restore', pageRows: -3 },
      ok: { restore: 'restore', pageRows: 20 },
    });
    expect(issues).toHaveLength(4);
    expect(issues.join('\n')).toMatch(/tenant\.c: .*no columns/);
    for (const name of ['p0', 'p1', 'p2']) {
      expect(issues.join('\n')).toMatch(new RegExp(`tenant\\.${name}: pageRows`));
    }
  });
});

describe('the kinds of design part 38, 2.4', () => {
  const of = (kind: string) =>
    Object.entries(TENANT_TABLES)
      .filter(([, info]) => info.restore === kind)
      .map(([name]) => name);

  it('has 25 restore, 13 keep, one counter, one transient and no guard', () => {
    expect(of('restore')).toHaveLength(25);
    expect(of('keep')).toHaveLength(13);
    expect(of('counter')).toEqual(['record_counters']);
    expect(TENANT_TABLES.record_counters?.columns).toEqual(['next_value']);
    expect(of('transient')).toEqual(['restore_stage']);
    expect(of('guard')).toEqual([]);
    expect(TENANT_TABLES.files?.pageRows).toBe(20);
    expect(
      ['audit_log', 'outbox', 'jobs_done', 'staff_access'].map((t) => TENANT_TABLES[t]?.restore),
    ).toEqual(['keep', 'keep', 'keep', 'keep']);
  });
});
