// The rows outside schema `tenant` that name a tenant are all classified (design part 38, 2.4,
// 2.6 to 2.8): the platform database and every tenant database of this run, every schema but
// `tenant` and the system schemas, every table with a column `tenant_id`, `organization_id` or
// `reference_id` (plus `platform.tenants` and `auth.organization`) has an entry in
// `RESTORE_OUTSIDE`, and every entry has a table. The list is read from the catalog.
//
// Left out besides the system schemas:
// - the scratch queue schemas of tests (`SCRATCH_QUEUE_PREFIX`), made and dropped by other files;
// - `tenant_selftest`: packages/db/test/isolation-probe.test.ts commits that schema, with
//   `tenant_id` tables, while other files run; it is a test's fixture, not product data.
// - the scratch bookkeeping schemas of the migration tests (`meta_t_<8 hex>`, made and dropped by
//   packages/db/test/migrate): since TS10AS06 they hold a ledger `generated_migrations`, whose
//   `tenant_id` the real one, `meta.generated_migrations`, has an entry for.
import { SCRATCH_QUEUE_PREFIX, tenantDatabases, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import {
  OUTSIDE_TENANT_COLUMNS,
  type OutsideTable,
  outsideIssues,
  RESTORE_OUTSIDE,
} from '../../src/restore/outside.ts';

const TABLES = `
  select n.nspname::text || '.' || c.relname::text as name,
         exists (select 1 from pg_attribute a
                  where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                    and a.attname = any ($1::text[])) as "namesTenant"
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind in ('r', 'p') and not c.relispartition
     and n.nspname not in ('tenant', 'pg_catalog', 'information_schema', 'pg_toast',
                           'tenant_selftest')
     and n.nspname not like 'pg\\_temp\\_%' and n.nspname not like 'pg\\_toast\\_temp\\_%'
     and left(n.nspname, length($2)) <> $2
     and n.nspname !~ '^meta_t_[0-9a-f]{8}$'
   order by 1`;

async function catalog(): Promise<OutsideTable[]> {
  const targets = ['platform' as const, ...tenantDatabases().map((d) => d.target)];
  const out: OutsideTable[] = [];
  for (const target of targets) {
    const rows = await withConn('migrator', target, (c) =>
      c.query<{ name: string; namesTenant: boolean }>(TABLES, [
        OUTSIDE_TENANT_COLUMNS,
        SCRATCH_QUEUE_PREFIX,
      ]),
    );
    out.push(...rows.map((r) => ({ name: r.name, namesTenant: r.namesTenant })));
  }
  return out;
}

describe('RESTORE_OUTSIDE matches the catalog', () => {
  it('every table outside schema tenant that names a tenant has an entry, every entry a table', async () => {
    const found = await catalog();
    expect(found.some((t) => t.name === 'platform.tenants')).toBe(true);
    expect(outsideIssues(found, RESTORE_OUTSIDE)).toEqual([]);
  });

  // TAB4S02a: a restore of a tenant looks at none of the three, because none names a tenant.
  it('the platform tables of the proposals of the AI name no tenant and have no entry', async () => {
    const tables = ['experiment_ai_settings', 'experiment_ai_use', 'experiment_proposals'];
    const names = tables.map((t) => `platform.${t}`);
    // A database that is the platform's and a tenant's is read twice.
    const found = (await catalog()).filter((t) => names.includes(t.name));
    expect([...new Set(found.map((t) => t.name))]).toEqual(names);
    expect(found.filter((t) => t.namesTenant)).toEqual([]);
    expect(names.filter((name) => name in RESTORE_OUTSIDE)).toEqual([]);
    // Under no other name either: every column that holds an id is one of these.
    const ids = await withConn('migrator', 'platform', (c) =>
      c.query<{ name: string }>(
        `select c.relname::text || '.' || a.attname::text as name
           from pg_attribute a join pg_class c on c.oid = a.attrelid
          where c.relnamespace = 'platform'::regnamespace and c.relname = any ($1::text[])
            and a.attnum > 0 and not a.attisdropped
            and (a.atttypid = 'uuid'::regtype or a.attname ~ 'tenant|organi|company|_id$')
          order by c.relname, a.attnum`,
        [tables],
      ),
    );
    expect(ids.map((r) => r.name)).toEqual(
      ['id', 'test_id', 'holder', 'decided_by'].map((c) => `experiment_proposals.${c}`),
    );
  });

  it('every entry has a treatment and a reason', () => {
    for (const [name, info] of Object.entries(RESTORE_OUTSIDE)) {
      expect(['keep', 'auth_restore', 'sessions_end', 'pointers'], name).toContain(info.treatment);
      expect(info.reason.trim().length, name).toBeGreaterThan(10);
    }
    expect(RESTORE_OUTSIDE['auth.member']?.treatment).toBe('auth_restore');
    expect(RESTORE_OUTSIDE['auth.invitation']?.treatment).toBe('auth_restore');
    expect(RESTORE_OUTSIDE['auth.session']?.treatment).toBe('sessions_end');
    expect(RESTORE_OUTSIDE['jobs.due']?.treatment).toBe('pointers');
    expect(RESTORE_OUTSIDE['jobs.failures']?.treatment).toBe('keep');
    expect(RESTORE_OUTSIDE['platform.tenant_restore_runs']?.treatment).toBe('keep');
    expect(RESTORE_OUTSIDE['platform.tenants']?.treatment).toBe('keep');
    expect(RESTORE_OUTSIDE['auth.organization']?.treatment).toBe('keep');
  });
});

describe('outsideIssues', () => {
  const listed = {
    'platform.tenants': { treatment: 'keep', reason: 'platform decisions' },
    'auth.organization': { treatment: 'keep', reason: 'the Stripe customer' },
    'jobs.due': { treatment: 'pointers', reason: 'rebuilt from the outbox' },
  } as const;
  const base: OutsideTable[] = [
    { name: 'platform.tenants', namesTenant: false },
    { name: 'auth.organization', namesTenant: false },
    { name: 'jobs.due', namesTenant: true },
    { name: 'platform.plans', namesTenant: false },
  ];

  it('reports nothing when the list matches, and ignores tables that name no tenant', () => {
    expect(outsideIssues(base, listed)).toEqual([]);
  });

  it('reports an unlisted table with a tenant column, by name', () => {
    const issues = outsideIssues(
      [...base, { name: 'platform.new_rows', namesTenant: true }],
      listed,
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('platform.new_rows');
  });

  it('reports platform.tenants when it is not listed', () => {
    const { 'platform.tenants': _gone, ...rest } = listed;
    const issues = outsideIssues(base, rest);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('platform.tenants');
  });

  it('reports a listed table that does not exist, by name', () => {
    const issues = outsideIssues(base, {
      ...listed,
      'platform.gone': { treatment: 'keep', reason: 'was here once' },
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('platform.gone');
    expect(issues[0]).toContain('without a table');
  });

  it('reports an entry without a reason', () => {
    const issues = outsideIssues(base, {
      ...listed,
      'jobs.due': { treatment: 'pointers', reason: ' ' },
    });
    expect(issues).toEqual(['jobs.due: no reason']);
  });

  it('a table found in a second database counts once, naming a tenant if it does anywhere', () => {
    const issues = outsideIssues(
      [...base, { name: 'jobs.due', namesTenant: false }, { name: 'meta.x', namesTenant: false }],
      listed,
    );
    expect(issues).toEqual([]);
  });
});
