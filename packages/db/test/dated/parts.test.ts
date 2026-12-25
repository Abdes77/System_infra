// T11AS02a: the dated parts on the shared test databases (docs/design/part-11.md 2.5, section 3.1
// `1123_dated_parts.sql`, 4.1; tenancy.md §1.5, §1.7; docs/DECISIONS.md "T11A (orchestrator,
// rescue of T11AS02)"). The parts are made only by the owner, from TypeScript on a migrator
// connection: after `pnpm db:migrate` (the global setup's) the months from the current one to 24
// ahead and the days from today to 45 ahead exist, a second run creates nothing, every part is
// forced with its one policy; the app roles hold nothing on `tenant_time` and cannot create a
// table there nor attach a partition to either parent; the run on an `erp_admin` connection is
// refused with `owner_required` and changes nothing; no function `dated_parts_maintain` exists, and
// only `erp_admin` (beside the owner) executes `dated_parts_status`. The cases that plant rows,
// locks and failures run on a scratch database (`../dated-parts.slow.test.ts`).
import postgres from 'postgres';
import { afterAll, describe, expect, inject, it } from 'vitest';
import {
  DatedPartsError,
  datedPartsStatus,
  maintainDatedParts,
  maintainDatedPartsOn,
} from '../../src/dated-parts.ts';
import { commandEnv, loadDbEnv } from '../../src/env.ts';
import { tenantDatabases, withConn } from '../../src/testing.ts';
import { countOrCode, DENIED, inTenant } from '../contract/support.ts';
import { expectAllForced, expectedParts, madeTooLate } from './parts-support.ts';

const DBS = tenantDatabases();
const ROLES = ['erp_client', 'erp_admin', 'erp_dispatch'] as const;
const PARENTS = ['tenant.audit_log_v2', 'tenant.outbox_v2'];
const conns: postgres.Sql[] = [];

afterAll(async () => {
  for (const sql of conns.splice(0)) await sql.end({ timeout: 5 });
});

/** A connection of `role` to the tenant database `id` (closed after the file). */
function connect(role: 'admin' | 'client', id: string): postgres.Sql {
  const url = loadDbEnv(role, commandEnv(undefined)).tenantUrls[id];
  if (!url) throw new Error(`no URL of ${role} for tenant database ${id}`);
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  conns.push(sql);
  return sql;
}

/** Runs the owner run until no lock was refused (another file may hold one for a moment). */
async function maintainSettled(databaseId: string) {
  for (let i = 0; ; i++) {
    const rows = await maintainDatedParts(databaseId);
    if (!rows.some((r) => r.action === 'skipped') || i >= 10) return rows;
  }
}

describe.each(DBS)('the dated parts of tenant database $id', ({ id, target }) => {
  const catalog = <T>(text: string, params: unknown[] = []) =>
    withConn('migrator', target, (c) => c.query(text, params) as Promise<T[]>);

  it('has, after db:migrate, the months from the current one to 24 ahead and the days from today to 45 ahead; a second run creates nothing', async () => {
    // Of the day the migrations ran: a run that has passed midnight UTC since is due one more.
    const migratedAt = new Date(inject('migrationsStartedAt'));
    const status = await datedPartsStatus(id);
    const names = status.map((s) => s.part);
    for (const want of expectedParts(migratedAt)) {
      const got = status.find((s) => s.part === want.part);
      expect(got, want.part).toBeDefined();
      expect(got?.parent).toBe(want.parent);
      expect(got?.lowerAt?.toISOString()).toBe(want.lowerAt.toISOString());
      expect(got?.upperAt?.toISOString()).toBe(want.upperAt.toISOString());
      expect(got?.lowerId, want.part).toMatch(/^[0-9a-f-]{36}$/);
    }
    expect(names).toContain('tenant_time.audit_log_v2_default');
    expect(names).toContain('tenant_time.outbox_v2_default');
    const again = await maintainSettled(id);
    expect(again.filter((r) => r.action === 'moved')).toEqual([]);
    const made = again.filter((r) => r.action === 'created').map((r) => r.part);
    expect(madeTooLate(made, migratedAt, new Date())).toEqual([]);
    await expectAllForced((text) => catalog(text));
  });

  it('refuses a from before 1970 or not a time with invalid_from, before any work', async () => {
    for (const from of [new Date('1969-12-31T23:59:59Z'), new Date(Number.NaN)]) {
      await expect(maintainDatedParts(id, { from })).rejects.toMatchObject({
        name: 'DatedPartsError',
        code: 'invalid_from',
      });
    }
    await expect(
      maintainDatedParts(id, { from: '2026-01-01' as unknown as Date }),
    ).rejects.toBeInstanceOf(TypeError);
  });

  it('refuses the owner run on an erp_admin connection with owner_required and changes nothing', async () => {
    const before = await datedPartsStatus(id);
    const admin = connect('admin', id);
    for (const from of [undefined, new Date('2020-01-01T00:00:00Z')]) {
      const refusal = await maintainDatedPartsOn(admin, { from }).catch((e: unknown) => e);
      expect(refusal).toBeInstanceOf(DatedPartsError);
      expect(refusal).toMatchObject({ code: 'owner_required' });
    }
    expect((await datedPartsStatus(id)).map((s) => s.part)).toEqual(before.map((s) => s.part));
    // The client cannot even read the registry's owner as its own: refused the same way.
    const client = connect('client', id);
    await expect(maintainDatedPartsOn(client)).rejects.toMatchObject({ code: 'owner_required' });
  });

  it('gives the app roles nothing on tenant_time, its parts included', async () => {
    const held = await catalog<{ role: string; what: string }>(
      `select r.rolname::text as role, p || ' on ' || c.oid::regclass::text as what
         from pg_roles r, pg_class c join pg_namespace n on n.oid = c.relnamespace,
              unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES',
                           'TRIGGER']) p
        where r.rolname = any ($1) and n.nspname = 'tenant_time'
          and has_table_privilege(r.oid, c.oid, p)
       union all
       select r.rolname::text, 'schema tenant_time ' || p
         from pg_roles r, unnest(array['USAGE', 'CREATE']) p
        where r.rolname = any ($1) and has_schema_privilege(r.oid, 'tenant_time', p)`,
      [[...ROLES]],
    );
    expect(held).toEqual([]);
    const parts = await catalog<{ n: number }>(
      `select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant_time' and c.relkind = 'r'`,
    );
    expect(parts[0]?.n).toBeGreaterThan(70);
  });

  it('refuses erp_client and erp_admin a table in tenant_time and a partition of either parent (42501)', async () => {
    for (const role of ['client', 'admin'] as const) {
      const got = await inTenant(role, target, null, async (c) => {
        const codes: (number | string)[] = [
          await countOrCode(c, 'create table tenant_time.t11as02a_probe (n int)'),
          await countOrCode(c, 'create table tenant.t11as02a_probe (n int)'),
        ];
        for (const parent of PARENTS) {
          codes.push(
            await countOrCode(
              c,
              `create table tenant_time.t11as02a_part partition of ${parent}
                 for values from ('00000000-0000-7000-8000-000000000000')
                              to ('00000000-0001-7000-8000-000000000000')`,
            ),
            await countOrCode(
              c,
              `alter table ${parent} attach partition tenant_time.audit_log_v2_default default`,
            ),
            await countOrCode(
              c,
              `alter table ${parent} detach partition tenant_time.outbox_v2_default`,
            ),
          );
        }
        return codes;
      });
      expect(got, role).toEqual(Array(2 + 3 * PARENTS.length).fill(DENIED));
    }
  });

  it('has no function dated_parts_maintain; dated_parts_status is definer, owned by erp_migrator, with the path and lock timeout of design 3.1, executable by erp_admin and erp_ops alone', async () => {
    const maintain = await catalog<{ n: number }>(
      `select count(*)::int as n from pg_proc where proname = 'dated_parts_maintain'`,
    );
    expect(maintain[0]?.n).toBe(0);
    const fns = await catalog<{
      name: string;
      definer: boolean;
      owner: string;
      config: string[];
      executors: string[];
      public: boolean;
    }>(
      `select f.oid::regprocedure::text as name, f.prosecdef as definer,
              pg_get_userbyid(f.proowner)::text as owner, f.proconfig::text[] as config,
              array(select r.rolname::text from pg_roles r
                     where r.rolname like 'erp\\_%' and r.oid <> f.proowner
                       and has_function_privilege(r.oid, f.oid, 'EXECUTE') order by 1) as executors,
              has_function_privilege('public', f.oid, 'EXECUTE') as public
         from pg_proc f join pg_namespace n on n.oid = f.pronamespace
        where n.nspname = 'tenant_fn' and f.proname like 'dated\\_part%'
        order by 1`,
    );
    expect(fns.map((f) => f.name)).toEqual(['tenant_fn.dated_parts_status()']);
    for (const f of fns) {
      expect(f.definer, f.name).toBe(true);
      expect(f.owner, f.name).toBe('erp_migrator');
      expect(f.config, f.name).toEqual(['search_path=pg_catalog, pg_temp', 'lock_timeout=500ms']);
      // erp_ops holds what erp_admin holds in state A (T12HS02a).
      expect(f.executors, f.name).toEqual(['erp_admin', 'erp_ops']);
      expect(f.public, f.name).toBe(false);
    }
  });

  it('refuses erp_client dated_parts_status', async () => {
    const got = await inTenant('client', target, null, (c) =>
      countOrCode(c, 'select count(*)::int as n from tenant_fn.dated_parts_status()'),
    );
    expect(got).toBe(DENIED);
  });
});
