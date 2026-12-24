// K1, the dated log tables of part 11 (T11A; docs/design/part-11.md section 5; tenancy §1.4,
// §1.5, §1.7, §2.3, §5): every way the track could let one tenant reach another's rows, or an app
// role reach more than the contract allows, on the shared test databases. The cases are numbered
// `T11A case <n>:` so the acceptance and later tracks find them. The generated table cases of
// `audit_log_v2` and `outbox_v2` are in tables.test.ts (case 1 holds that they are made), the case
// `tenant job lifecycle.sweep: …` in jobs.test.ts (its entry is isolation-jobs/lifecycle.ts). The
// cases that need a scratch database (the owner runs that keep, move and fail; the switch) are in
// packages/db/test/dated/isolation.slow.test.ts. Rows are planted by plain SQL as the migrator with
// the tenant set (the forced policy binds it too); the local superuser is never used here.
import './faults.ts';
import type { DbTarget, SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  createTestTenant,
  newTenantId,
  purgeTenant,
  type TestTenant,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import { DatedPartsError, maintainDatedPartsOn } from '../../../db/src/dated-parts.ts';
import { openTenantPool } from '../../../db/src/tenant-db.ts';
import { countOrCode, DENIED, inTenant } from '../../../db/test/contract/support.ts';
import { adminTestApp } from '../../../server-admin/src/testing.ts';
import { tenantRows } from './registry.ts';

const DBS = tenantDatabases();
const SET = `select set_config('app.tenant_id', $1, true)`;
const PARENTS = ['tenant.audit_log_v2', 'tenant.outbox_v2'] as const;
const APP_ROLES = ['client', 'admin'] as const;
/** An id of UUID version 4 that sorts before every dated part: it lands in the default part. */
const EARLY = (): string => `00000000-0001-4000-8000-${newId().replaceAll('-', '').slice(-12)}`;

const created: string[] = [];
afterAll(async () => {
  for (const id of created) await purgeTenant(id);
}, 120_000);

/** A tenant id whose rows this file plants; purged after the file. */
function plantedTenant(): string {
  const id = newTenantId();
  created.push(id);
  return id;
}

const asMigrator = <T = Record<string, unknown>>(
  target: DbTarget,
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> => withConn('migrator', target, (c) => c.query(text, params) as Promise<T[]>);

/** Runs `fn` as the migrator in a committed transaction of `tenantId`. */
const plantAs = (target: DbTarget, tenantId: string, fn: (c: SqlRunner) => Promise<unknown>) =>
  inTenant('migrator', target, tenantId, fn, true);

/** An audit row and an outbox row of `tenantId` with the given ids, in the dated tables. */
async function plantDated(
  target: DbTarget,
  tenantId: string,
  ids: { audit: string; outbox: string },
  mark: string,
): Promise<void> {
  await plantAs(target, tenantId, async (c) => {
    await c.query(
      `insert into tenant.audit_log_v2 (tenant_id, id, action, object_kind, object_id)
       values ($1::uuid, $2::uuid, 'k1logs.plant', 'k1logs', $3)`,
      [tenantId, ids.audit, mark],
    );
    await c.query(
      `insert into tenant.outbox_v2 (tenant_id, id, topic, payload)
       values ($1::uuid, $2::uuid, 'k1logs.plant', jsonb_build_object('mark', $3::text))`,
      [tenantId, ids.outbox, mark],
    );
  });
}

/** The part a row of a dated table is held in, read by the migrator with its tenant set. */
async function partOf(target: DbTarget, tenantId: string, parent: string, id: string) {
  return inTenant('migrator', target, tenantId, async (c) => {
    const [row] = await c.query(
      `select tableoid::regclass::text as part from ${parent} where id = $1`,
      [id],
    );
    return String(row?.part ?? '');
  });
}

/** Every table of schema `tenant_time` (the parts and default parts) and the parent of each. */
async function partsOf(target: DbTarget): Promise<{ name: string; parent: string | null }[]> {
  const rows = await asMigrator<{ name: string; parent: string | null }>(
    target,
    `select c.oid::regclass::text as name, i.inhparent::regclass::text as parent
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       left join pg_inherits i on i.inhrelid = c.oid
      where n.nspname = 'tenant_time' and c.relkind in ('r', 'p')
      order by 1`,
  );
  return rows.map((r) => ({
    name: String(r.name),
    parent: r.parent === null ? null : String(r.parent),
  }));
}

/** Statements that answer `n`, the rows they reached. */
const counted = (dml: string) => `with x as (${dml} returning 1) select count(*)::int as n from x`;

/** The codes of each statement, run in savepoints of one transaction of `role` with `tenantId` set. */
async function codesOf(
  role: (typeof APP_ROLES)[number],
  target: DbTarget,
  tenantId: string | null,
  statements: readonly string[],
): Promise<Record<string, number | string>> {
  return inTenant(role, target, tenantId, async (c) => {
    const out: Record<string, number | string> = {};
    for (const text of statements) out[text] = await countOrCode(c, text);
    return out;
  });
}

/** The statements of `codes` that were not refused with 42501. */
const notDenied = (codes: Record<string, number | string>) =>
  Object.entries(codes)
    .filter(([, code]) => code !== DENIED)
    .map(([text, code]) => `${text.replace(/\s+/g, ' ')} -> ${code}`);

/** What the owner run could change: the tables of `tenant_time`, their protection and grants, the registry, the flag. */
const OWNER_STATE = `
  select (select json_agg(json_build_object(
            'name', c.oid::regclass::text, 'kind', c.relkind, 'rls', c.relrowsecurity,
            'forced', c.relforcerowsecurity, 'acl', c.relacl::text,
            'parent', (select i.inhparent::regclass::text from pg_inherits i where i.inhrelid = c.oid),
            'policies', (select count(*) from pg_policy p where p.polrelid = c.oid)) order by c.relname)
            from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'tenant_time')::text as parts,
         (select json_agg(d order by d.parent) from lifecycle.dated_tables d)::text as registry,
         (select json_agg(json_build_object('key', s.key, 'value', s.value, 'at', s.updated_at)
                          order by s.key) from lifecycle.settings s)::text as settings`;

describe.each(DBS)(
  'the dated log tables of tenant database $id (T11A)',
  ({ id: databaseId, target }) => {
    it("T11A case 1: the table cases of audit_log_v2 and outbox_v2 are made by tables.test.ts, and B's rows held in a dated part and in the default part stay out of A's reach through either parent", async () => {
      // tables.test.ts makes its four `tenant table <name>: …` cases for every table of its catalog
      // query that has a row factory; both parents are in that query and have one.
      for (const name of ['audit_log_v2', 'outbox_v2']) {
        expect(tenantRows[name], `row factory of ${name}`).toBeTypeOf('function');
      }
      const listed = await asMigrator<{ name: string; kind: string }>(
        target,
        `select c.relname::text as name, c.relkind::text as kind
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relname in ('audit_log_v2', 'outbox_v2') order by 1`,
      );
      expect(listed).toEqual([
        { name: 'audit_log_v2', kind: 'p' },
        { name: 'outbox_v2', kind: 'p' },
      ]);

      const a = plantedTenant();
      const b = plantedTenant();
      const recent = { audit: newId(), outbox: newId() };
      const early = { audit: EARLY(), outbox: EARLY() };
      await plantDated(target, b, recent, 'k1logs-b');
      await plantDated(target, b, early, 'k1logs-b');
      await plantDated(target, a, { audit: newId(), outbox: newId() }, 'k1logs-a');
      // Where B's rows are: the parts of this month and day, and the default parts.
      expect(await partOf(target, b, 'tenant.audit_log_v2', recent.audit)).toMatch(
        /^tenant_time\.audit_log_v2_y\d{4}m\d{2}$/,
      );
      expect(await partOf(target, b, 'tenant.outbox_v2', recent.outbox)).toMatch(
        /^tenant_time\.outbox_v2_d\d{8}$/,
      );
      expect(await partOf(target, b, 'tenant.audit_log_v2', early.audit)).toBe(
        'tenant_time.audit_log_v2_default',
      );
      expect(await partOf(target, b, 'tenant.outbox_v2', early.outbox)).toBe(
        'tenant_time.outbox_v2_default',
      );

      const found: string[] = [];
      for (const role of APP_ROLES) {
        for (const own of [a, null]) {
          const statements: string[] = [];
          for (const parent of PARENTS) {
            statements.push(
              `select count(*)::int as n from ${parent} where tenant_id is distinct from ${own ? `'${own}'::uuid` : 'null'}`,
            );
            for (const rowId of parent === 'tenant.audit_log_v2'
              ? [recent.audit, early.audit]
              : [recent.outbox, early.outbox]) {
              const row = `tenant_id = '${b}'::uuid and id = '${rowId}'::uuid`;
              statements.push(
                `select count(*)::int as n from ${parent} where ${row}`,
                counted(`update ${parent} set tenant_id = tenant_id where ${row}`),
                counted(`delete from ${parent} where ${row}`),
              );
            }
          }
          statements.push(
            counted(`insert into tenant.audit_log_v2 (tenant_id, id, action, object_kind, object_id)
                   values ('${b}', '${newId()}', 'k1logs.plant', 'k1logs', 'k1logs-x')`),
            counted(`insert into tenant.audit_log_v2 (tenant_id, id, action, object_kind, object_id)
                   values ('${b}', '${EARLY()}', 'k1logs.plant', 'k1logs', 'k1logs-x')`),
            counted(`insert into tenant.outbox_v2 (tenant_id, id, topic, payload)
                   values ('${b}', '${newId()}', 'k1logs.plant', '{}')`),
            counted(`insert into tenant.outbox_v2 (tenant_id, id, topic, payload)
                   values ('${b}', '${EARLY()}', 'k1logs.plant', '{}')`),
          );
          const codes = await codesOf(role, target, own, statements);
          for (const [text, code] of Object.entries(codes)) {
            const insert = text.includes('insert into');
            // A read or a change reaches no row of B (or is refused); an insert for B is refused.
            if (insert ? code !== DENIED : code !== 0 && code !== DENIED) {
              found.push(
                `${databaseId} ${role} ${own ? 'with A set' : 'with no tenant set'}: ${text.replace(/\s+/g, ' ')} -> ${code}`,
              );
            }
          }
        }
      }
      expect(found).toEqual([]);
      // B's four rows are all still there, unchanged, for B.
      const left = await inTenant('migrator', target, b, (c) =>
        c.query(
          `select (select count(*) from tenant.audit_log_v2 where object_id = 'k1logs-b')::int as audit,
                (select count(*) from tenant.outbox_v2 where payload->>'mark' = 'k1logs-b')::int as outbox`,
        ),
      );
      expect(left).toEqual([{ audit: 2, outbox: 2 }]);
    });

    it('T11A case 2: erp_client and erp_admin get permission denied (42501) on every table of tenant_time', async () => {
      const parts = await partsOf(target);
      // 25 months and 46 days ahead (docs/DECISIONS.md "T11A (orchestrator, rescue of T11AS02)") and
      // the two default parts.
      expect(parts.length).toBeGreaterThan(70);
      expect(parts.map((p) => p.name)).toEqual(
        expect.arrayContaining([
          'tenant_time.audit_log_v2_default',
          'tenant_time.outbox_v2_default',
        ]),
      );
      const a = newTenantId();
      const statements = parts.flatMap(({ name }) => [
        `select count(*)::int as n from ${name}`,
        counted(`insert into ${name} (tenant_id, id) values ('${a}', '${newId()}')`),
        counted(`update ${name} set tenant_id = tenant_id`),
        counted(`delete from ${name}`),
        `truncate ${name}`,
      ]);
      for (const role of APP_ROLES) {
        for (const own of [a, null]) {
          expect(
            notDenied(await codesOf(role, target, own, statements)),
            `${databaseId} ${role}`,
          ).toEqual([]);
        }
      }
    });

    it('T11A case 3: the migrator reading a part directly with no tenant set gets no row', async () => {
      const t = plantedTenant();
      const recent = { audit: newId(), outbox: newId() };
      const early = { audit: EARLY(), outbox: EARLY() };
      await plantDated(target, t, recent, 'k1logs-t');
      await plantDated(target, t, early, 'k1logs-t');
      const holding = [
        await partOf(target, t, 'tenant.audit_log_v2', recent.audit),
        await partOf(target, t, 'tenant.outbox_v2', recent.outbox),
        'tenant_time.audit_log_v2_default',
        'tenant_time.outbox_v2_default',
      ];
      const parts = (await partsOf(target)).map((p) => p.name);
      expect(parts).toEqual(expect.arrayContaining(holding));
      const read = (c: SqlRunner, name: string) =>
        countOrCode(c, `select count(*)::int as n from ${name} where tenant_id = $1::uuid`, [t]);
      const anyRow = (c: SqlRunner, name: string) =>
        countOrCode(c, `select count(*)::int as n from (select 1 from ${name} limit 1) x`);

      // With the tenant set, the migrator reads its rows in the parts that hold them.
      const mine = await inTenant('migrator', target, t, async (c) => {
        const out: number[] = [];
        for (const name of holding) out.push(Number(await read(c, name)));
        return out;
      });
      expect(mine).toEqual([1, 1, 1, 1]);

      const found: string[] = [];
      // No tenant set; the empty setting an earlier transaction left; another tenant set.
      const setups: [string, (c: SqlRunner) => Promise<void>][] = [
        ['no tenant set', async (c) => void (await c.query('begin'))],
        [
          'the empty setting',
          async (c) => {
            for (const text of ['begin', SET, 'commit', 'begin']) {
              await c.query(text, text === SET ? [t] : []);
            }
          },
        ],
        [
          'another tenant set',
          async (c) => {
            await c.query('begin');
            await c.query(SET, [newTenantId()]);
          },
        ],
      ];
      for (const [label, setup] of setups) {
        await withConn('migrator', target, async (c) => {
          await setup(c);
          for (const name of holding) {
            const n = await read(c, name);
            if (n !== 0) found.push(`${label}: ${name} gave ${n} of the planted rows`);
          }
          for (const name of parts) {
            const n = await anyRow(c, name);
            if (n !== 0) found.push(`${label}: ${name} gave a row`);
          }
          await c.query('rollback');
        });
      }
      expect(found).toEqual([]);
    });

    it('T11A case 4: erp_client reads 0 rows of the audit_log_v2 of another tenant, cannot update or delete it, cannot write lifecycle.settings or read lifecycle.dated_tables, cannot execute dated_parts_status', async () => {
      const a = plantedTenant();
      const b = plantedTenant();
      await plantDated(target, b, { audit: newId(), outbox: newId() }, 'k1logs-b');
      // The client may read the log (tenancy §1.4, T12GS03a), but only the rows of its tenant.
      const reads = await codesOf('client', target, a, [
        'select count(*)::int as n from tenant.audit_log_v2',
        `select count(*)::int as n from tenant.audit_log_v2 where tenant_id = '${b}'`,
      ]);
      expect(Object.values(reads), databaseId).toEqual([0, 0]);
      const refused = [
        counted('update tenant.audit_log_v2 set action = action'),
        counted('delete from tenant.audit_log_v2'),
        'truncate tenant.audit_log_v2',
        counted(`insert into lifecycle.settings (key, value) values ('k1logs', 'v2')`),
        counted(`update lifecycle.settings set value = 'legacy'`),
        counted(`update lifecycle.settings set value = 'v2'`),
        counted('delete from lifecycle.settings'),
        'truncate lifecycle.settings',
        'select count(*)::int as n from lifecycle.dated_tables',
        counted('update lifecycle.dated_tables set ahead = 1'),
        counted(`insert into lifecycle.dated_tables (parent, unit, ahead, retention)
               values ('tenant.records', 'day', 1, 'drop')`),
        'select count(*)::int as n from tenant_fn.dated_parts_status()',
        'select count(*)::int as n from tenant_fn.uuid7_floor(now())',
        `select count(*)::int as n from tenant_fn.uuid7_time('${newId()}')`,
      ];
      const codes = await codesOf('client', target, a, refused);
      expect(notDenied(codes), databaseId).toEqual([]);
      // What §1.4 grants still works: the client reads the flag and appends its own audit row.
      const granted = await codesOf('client', target, a, [
        `select count(*)::int as n from lifecycle.settings where key = 'logs'`,
        counted(`insert into tenant.audit_log_v2 (tenant_id, id, action, object_kind, object_id)
               values ('${a}', '${newId()}', 'k1logs.plant', 'k1logs', 'k1logs-a')`),
      ]);
      expect(Object.values(granted)).toEqual([1, 1]);
    });

    it('T11A case 5: erp_admin cannot update, delete or truncate audit_log_v2, nor write lifecycle.settings or lifecycle.dated_tables', async () => {
      const a = plantedTenant();
      await plantDated(target, a, { audit: newId(), outbox: newId() }, 'k1logs-a');
      const codes = await codesOf('admin', target, a, [
        counted('update tenant.audit_log_v2 set action = action'),
        counted('delete from tenant.audit_log_v2'),
        'truncate tenant.audit_log_v2',
        counted(`insert into lifecycle.settings (key, value) values ('k1logs', 'v2')`),
        counted(`update lifecycle.settings set value = 'legacy'`),
        counted('delete from lifecycle.settings'),
        counted('update lifecycle.dated_tables set ahead = 1'),
        counted('delete from lifecycle.dated_tables'),
        counted(`insert into lifecycle.dated_tables (parent, unit, ahead, retention)
               values ('tenant.records', 'day', 1, 'drop')`),
      ]);
      expect(notDenied(codes), databaseId).toEqual([]);
      // What §1.7 grants still works: its tenant's audit rows, the registry and the status.
      const granted = await codesOf('admin', target, a, [
        `select count(*)::int as n from tenant.audit_log_v2 where object_id = 'k1logs-a'`,
        `select count(*)::int as n from lifecycle.dated_tables`,
        `select least(count(*), 1)::int as n from tenant_fn.dated_parts_status()`,
      ]);
      expect(Object.values(granted)).toEqual([1, 2, 1]);
    });

    it('T11A case 6: erp_client and erp_admin get 42501 creating a table in tenant_time, attaching or detaching a partition of either parent, and dropping a part', async () => {
      const parts = await partsOf(target);
      const month = parts.find((p) => /audit_log_v2_y\d{4}m\d{2}$/.test(p.name))?.name ?? '';
      const day = parts.find((p) => /outbox_v2_d\d{8}$/.test(p.name))?.name ?? '';
      expect(month).not.toBe('');
      expect(day).not.toBe('');
      const statements = ['create table tenant_time.k1logs_probe (n int)'];
      for (const parent of PARENTS) {
        const table = parent.replace('tenant.', '');
        statements.push(
          `create table tenant_time.k1logs_${table} (like ${parent})`,
          `create table tenant_time.k1logs_${table}_part partition of ${parent}
           for values from ('00000000-0000-7000-8000-000000000000')
                        to ('00000000-0001-7000-8000-000000000000')`,
          `create table tenant.k1logs_${table}_part partition of ${parent}
           for values from ('00000000-0000-7000-8000-000000000000')
                        to ('00000000-0001-7000-8000-000000000000')`,
          `alter table ${parent} attach partition tenant_time.${table}_default default`,
          `alter table ${parent} attach partition ${parent === 'tenant.audit_log_v2' ? day : month}
           for values from ('00000000-0000-7000-8000-000000000000')
                        to ('00000000-0001-7000-8000-000000000000')`,
          `alter table ${parent} detach partition tenant_time.${table}_default`,
          `alter table ${parent} detach partition ${parent === 'tenant.audit_log_v2' ? month : day}`,
          `alter table ${parent} detach partition ${parent === 'tenant.audit_log_v2' ? month : day} concurrently`,
          `alter table ${parent} no force row level security`,
        );
      }
      for (const part of [
        month,
        day,
        'tenant_time.audit_log_v2_default',
        'tenant_time.outbox_v2_default',
      ]) {
        statements.push(
          `drop table ${part}`,
          `alter table ${part} no force row level security`,
          `alter table ${part} disable row level security`,
          `drop policy tenant_isolation on ${part}`,
          `alter table ${part} rename to k1logs_renamed`,
          `alter table ${part} set schema tenant`,
        );
      }
      for (const role of APP_ROLES) {
        // `detach … concurrently` cannot run inside a transaction block: it is tried on its own.
        const inBlock = statements.filter((s) => !s.endsWith('concurrently'));
        const codes = await codesOf(role, target, null, inBlock);
        expect(notDenied(codes), `${databaseId} ${role}`).toEqual([]);
        for (const text of statements.filter((s) => s.endsWith('concurrently'))) {
          const code = await withConn(role, target, (c) =>
            c.query(text).then(
              () => 'ok',
              (e: { code?: string }) => String(e.code ?? e),
            ),
          );
          expect(code, `${databaseId} ${role}: ${text}`).toBe(DENIED);
        }
      }
      // Nothing was made, detached or dropped.
      expect(await partsOf(target)).toEqual(parts);
    });

    it('T11A case 7: the owner-side maintenance run on an app-role connection is refused (owner_required) and changes nothing', async () => {
      const before = await asMigrator(target, OWNER_STATE);
      for (const role of APP_ROLES) {
        // The pool `getTenantDb` uses for the role: an app process holds nothing else.
        const pool = await openTenantPool(databaseId, role);
        for (const from of [
          undefined,
          new Date('2020-01-01T00:00:00Z'),
          new Date(Date.now() + 400 * 86_400_000),
        ]) {
          const refusal = await maintainDatedPartsOn(pool, { from }).then(
            (done) => done,
            (e: unknown) => e,
          );
          expect(refusal, `${role} ${from?.toISOString() ?? 'now'}`).toBeInstanceOf(
            DatedPartsError,
          );
          expect(refusal).toMatchObject({ code: 'owner_required' });
        }
      }
      expect(await asMigrator(target, OWNER_STATE)).toEqual(before);
    });

    it('T11A case 8: no function in pg_proc creates, attaches or drops a part', async () => {
      const fns = await asMigrator<{
        name: string;
        schema: string;
        ddl: boolean;
        dated: boolean;
        tenant: boolean;
        executors: string[];
      }>(
        target,
        `select f.oid::regprocedure::text as name, n.nspname::text as schema,
              f.prosrc ~* '\\m(create|drop)\\s+table\\M|\\m(attach|detach)\\s+partition\\M|\\mpartition\\s+of\\M' as ddl,
              f.prosrc ~* 'tenant_time|audit_log_v2|outbox_v2' as dated,
              f.prosrc ~* 'tenant' as tenant,
              array(select r.rolname::text from pg_roles r
                     where r.rolname like 'erp\\_%' and r.oid <> f.proowner
                       and has_function_privilege(r.oid, f.oid, 'EXECUTE') order by 1) as executors
         from pg_proc f join pg_namespace n on n.oid = f.pronamespace
        where n.nspname not in ('pg_catalog', 'information_schema')
          and (f.prosrc ~* '\\m(create|drop)\\s+table\\M|\\m(attach|detach)\\s+partition\\M|\\mpartition\\s+of\\M'
               or f.prosrc ~* 'tenant_time|audit_log_v2|outbox_v2'
               or f.proname ~ 'dated_part')
        order by 1`,
      );
      // The one function that names the dated tables' schema only reads where the parts stand.
      expect(fns.filter((f) => f.dated || /dated_part/.test(f.name)).map((f) => f.name)).toEqual(
        fns.filter((f) => /dated_part/.test(f.name)).map((f) => f.name),
      );
      expect(fns.filter((f) => /dated_part/.test(f.name)).map((f) => [f.name, f.ddl])).toEqual([
        ['tenant_fn.dated_parts_status()', false],
      ]);
      // The only functions that make or drop tables are pg-boss's queue partitions in its own schema
      // (`pgboss`, or a test's scratch queue `pgboss_t_…`, whose grants may still be on their way),
      // executable by erp_dispatch alone; none of them names a tenant object.
      for (const f of fns.filter((x) => x.ddl)) {
        expect(f.schema, f.name).toMatch(/^pgboss(_t_\d+_[0-9a-f]+)?$/);
        expect(f.tenant, f.name).toBe(false);
        expect(
          f.executors.filter((r) => r !== 'erp_dispatch'),
          f.name,
        ).toEqual([]);
      }
      expect(
        fns.filter((x) => x.ddl && x.schema === 'pgboss').length,
        'the functions of pg-boss that make queue tables',
      ).toBeGreaterThan(0);
    });
  },
);

describe('the staff audit list of part 11 (T11A)', () => {
  const tenants: TestTenant[] = [];
  afterAll(async () => {
    for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
  }, 60_000);

  it('T11A case 9: the staff audit list of tenant A shows no row of tenant B from either table', async () => {
    const a = await createTestTenant();
    const b = await createTestTenant();
    tenants.push(a, b);
    const ids = { old: newId(), oldV4: crypto.randomUUID(), v2: newId(), early: EARLY() };
    /** One audit row of `t` in `table`, its object marked with whose it is. */
    const row = (t: TestTenant, table: string, id: string, mark: string) =>
      plantAs(t.target, t.tenantId, (c) =>
        c.query(
          `insert into ${table} (tenant_id, id, action, object_kind, object_id)
           values ($1::uuid, $2::uuid, 'k1logs.audit', 'k1logs', $3)`,
          [t.tenantId, id, mark],
        ),
      );
    // A: two rows of the old table (one with an id of version 4), one of the new, one of the new
    // copied from the old (the same id in both: listed once).
    await row(a, 'tenant.audit_log', ids.old, 'k1logs-a');
    await row(a, 'tenant.audit_log', ids.oldV4, 'k1logs-a');
    await row(a, 'tenant.audit_log_v2', ids.v2, 'k1logs-a');
    await row(a, 'tenant.audit_log_v2', ids.old, 'k1logs-a');
    // B: rows with A's very ids in both tables, in a dated part and in the default part, and
    // rows of its own.
    for (const table of ['tenant.audit_log', 'tenant.audit_log_v2']) {
      for (const id of [ids.old, ids.oldV4, ids.v2, newId()]) await row(b, table, id, 'k1logs-b');
    }
    await row(b, 'tenant.audit_log_v2', ids.early, 'k1logs-b');
    await row(b, 'tenant.audit_log', EARLY(), 'k1logs-b');

    const app = adminTestApp({
      session: { staffId: crypto.randomUUID(), roleKey: 'owner', secondFactor: true },
    });
    type Item = { id: string; objectId: string; action: string };
    /** The action of the row each staff read of a tenant's log writes there first (T12GS02). */
    const READ = 'staff_access.audit_read';
    /** Every page of A's list with `filter`, `limit` rows a page. */
    async function listOf(filter: Record<string, string> | undefined, limit: number) {
      const items: Item[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 50; page++) {
        const res = await app.call('audit.list', {
          tenantId: a.tenantId,
          limit,
          ...(filter ? { filter } : {}),
          ...(cursor ? { cursor } : {}),
        });
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        const data = res.data as { items: Item[]; nextCursor: string | null };
        items.push(...data.items);
        if (!data.nextCursor) return items;
        cursor = data.nextCursor;
      }
      throw new Error('audit.list did not end in 50 pages');
    }
    const day = 86_400_000;
    for (const [filter, limit] of [
      [undefined, 100],
      [undefined, 2],
      [{ action: 'k1logs.audit' }, 100],
      [
        {
          from: new Date(Date.now() - day).toISOString(),
          to: new Date(Date.now() + day).toISOString(),
        },
        2,
      ],
      [{ from: '2000-01-01T00:00:00.000Z' }, 100],
    ] as const) {
      const listed = await listOf(filter, limit);
      const label = JSON.stringify({ filter, limit });
      // Each staff read of A's log first logs itself in A's log (T12GS02): those rows are A's
      // own, about tenant A; every other row is a planted row of A.
      const reads = listed.filter((i) => i.action === READ);
      expect(
        reads.filter((i) => i.objectId !== a.tenantId).map((i) => i.objectId),
        label,
      ).toEqual([]);
      const items = listed.filter((i) => i.action !== READ);
      expect(
        items.filter((i) => i.objectId !== 'k1logs-a').map((i) => i.objectId),
        label,
      ).toEqual([]);
      expect(items.map((i) => i.id).sort(), label).toEqual([ids.old, ids.oldV4, ids.v2].sort());
    }
    // And B's own list holds its rows: the planted rows were there to be leaked, and the one row
    // of this read of B's log (T12GS02), about tenant B.
    const theirs = await app.call('audit.list', { tenantId: b.tenantId, limit: 100 });
    const theirItems = (theirs.data as { items: Item[] }).items;
    const theirReads = theirItems.filter((i) => i.action === READ);
    expect(theirReads.map((i) => i.objectId)).toEqual([b.tenantId]);
    const theirRows = theirItems.filter((i) => i.action !== READ);
    expect(theirRows.every((i) => i.objectId === 'k1logs-b')).toBe(true);
    expect(theirRows.length).toBe(7);
  }, 60_000);
});
