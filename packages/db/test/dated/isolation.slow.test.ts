// T11AS09: the isolation cases of part 11 that need a scratch database (docs/design/part-11.md
// section 5, track T11A): the owner runs of the dated parts that keep an outbox day, move overflow
// and fail, and the switch of one tenant. The cases on the shared test databases are in
// packages/server/test/isolation/logs.test.ts (K1). Both cases here look at every row of every
// tenant as the local superuser (`db.psql`, which sees past row security), so a row that changed
// its tenant, or a row written for another tenant, is seen whatever the policy lets through.
// Every case runs on one scratch database of `./scratch.ts`, in order.
import type postgres from 'postgres';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Json } from '../../src/contract.ts';
import { maintainDatedPartsOn } from '../../src/dated-parts.ts';
import { newId } from '../../src/id.ts';
import { switchLogs } from '../../src/logs-switch.ts';
import { dayName, expectAllForced, idAt } from './parts-support.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from './scratch.ts';

const dbs = scratchDatabases('erp_t11a_iso_');
const DAY_MS = 86_400_000;
const PLAN = 't11a_iso';
const LOG_TABLES = [
  'tenant.audit_log',
  'tenant.audit_log_v2',
  'tenant.outbox',
  'tenant.outbox_v2',
] as const;

let db: ScratchDb;
let mig: postgres.Sql;
let now: Date;

beforeAll(async () => {
  db = await dbs.createMigrated();
  mig = db.connect('migrator');
  const [row] = await mig.unsafe('select now() as now');
  now = new Date(row?.now as string | Date);
  // A template made on an earlier day is brought up to today.
  await maintainDatedPartsOn(mig);
}, SCRATCH_TIMEOUT_MS);

// ---------- fixtures ----------

const monthStart = (k: number) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + k, 1));
const monthName = (t: Date) =>
  `tenant_time.audit_log_v2_y${t.getUTCFullYear()}m${String(t.getUTCMonth() + 1).padStart(2, '0')}`;
const dayStart = (k: number) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + k));

const forced = () => expectAllForced((text) => mig.unsafe(text) as Promise<unknown[]>);

/** Every row of the four log tables, of every tenant: `tenant table md5(row)`, sorted. */
function everyRow(): string[] {
  return db
    .psql(
      LOG_TABLES.map(
        (t) => `select x.tenant_id::text || ' ${t} ' || md5(x::text) from ${t} x`,
      ).join(' union all ') + ' order by 1',
    )
    .split('\n')
    .filter(Boolean);
}

/** What the app roles hold on schema `tenant_time` and every table in it (none is allowed). */
function appRoleGrants(): string {
  return db.psql(
    `select string_agg(r.rolname || ' ' || p || ' ' || c.oid::regclass::text, ', ')
       from pg_roles r, pg_class c join pg_namespace n on n.oid = c.relnamespace,
            unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES',
                         'TRIGGER']) p
      where r.rolname in ('erp_client', 'erp_admin', 'erp_dispatch')
        and n.nspname = 'tenant_time' and has_table_privilege(r.oid, c.oid, p)
     having count(*) > 0
     union all
     select string_agg(r.rolname || ' ' || p || ' schema tenant_time', ', ')
       from pg_roles r, unnest(array['USAGE', 'CREATE']) p
      where r.rolname in ('erp_client', 'erp_admin', 'erp_dispatch')
        and has_schema_privilege(r.oid, 'tenant_time', p)
     having count(*) > 0`,
  );
}

/** After an owner run: every part forced with its one policy, no grant, every row as before. */
async function unchangedAndForced(rowsBefore: string[]): Promise<void> {
  await forced();
  expect(appRoleGrants()).toBe('');
  expect(everyRow()).toEqual(rowsBefore);
}

/** Rows of `tenantId` made at `at` in a dated table, inserted as the migrator with it set. */
async function plant(
  table: 'tenant.audit_log_v2' | 'tenant.outbox_v2',
  tenantId: string,
  at: Date,
  count = 1,
): Promise<void> {
  await mig.begin(async (tx) => {
    await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await tx.unsafe(
      table === 'tenant.audit_log_v2'
        ? `insert into tenant.audit_log_v2 (tenant_id, id, at, action, object_kind, object_id)
           select $1::uuid, ${idAt('$2::timestamptz')}, $2::timestamptz, 'test.iso', 'test', g::text
             from generate_series(1, $3::int) g`
        : `insert into tenant.outbox_v2 (tenant_id, id, topic, payload, created_at)
           select $1::uuid, ${idAt('$2::timestamptz')}, 'test.iso', '{}'::jsonb, $2::timestamptz
             from generate_series(1, $3::int) g`,
      [tenantId, at.toISOString(), count],
    );
  });
}

/** The rows of `tenantId` in `part`, as the migrator with the tenant set. */
async function rowsIn(part: string, tenantId: string): Promise<number> {
  return mig.begin(async (tx) => {
    await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const [row] = await tx.unsafe(`select count(*)::int as n from ${part}`);
    return Number(row?.n);
  });
}

/** A tenant of the scratch database's platform. */
function tenant(): string {
  const id = newId();
  db.psql(`insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
           values ('${id}', 'Iso', 'i${id.replaceAll('-', '').slice(-14)}', 'active', 'eu', 'main',
                   '${PLAN}')`);
  return id;
}

/** A UUID version 7 id of the time `ts` (an SQL expression), salted by `salt`. */
const v7 = (ts: string, salt: string): string =>
  `(lpad(to_hex((extract(epoch from ${ts}) * 1000)::bigint), 12, '0') || '7'
    || substr(md5(${salt}), 1, 3) || '8' || substr(md5(${salt}), 4, 15))::uuid`;

/** `n` old audit rows of `t` in `table`, one every `minutes` from `start`, ids of their time. */
function seedAudit(t: string, n: number, start: string, minutes: number, table: string): void {
  db.psql(`insert into ${table} (tenant_id, id, at, action, object_kind, object_id, detail)
    select '${t}'::uuid, ${v7('x.ts', `'${t}' || g || '${table}'`)}, x.ts, 'test.seed', 'test',
           g::text, jsonb_build_object('n', g)
      from generate_series(1, ${n}) g,
           lateral (select timestamptz '${start}' + g * interval '${minutes} minutes' as ts) x`);
}

function seedOutbox(t: string, n: number, table: string): void {
  db.psql(`insert into ${table} (tenant_id, id, topic, payload)
           select '${t}', gen_random_uuid(), 'test.event', jsonb_build_object('n', g)
             from generate_series(1, ${n}) g`);
}

// ---------- cases ----------

describe('isolation of the dated tables on a scratch database (T11AS09)', () => {
  it(
    'T11A: after an owner run that kept an outbox day (planted pending row), one that moved overflow and one that failed, every part and default part is forced with its one policy, the app roles hold nothing in tenant_time, and every row of every tenant is unchanged',
    async () => {
      const a = newId();
      const b = newId();

      // Kept: an outbox day over 14 days old, made as an older run would have, holding a row of
      // B still to deliver.
      const keptDay = dayStart(-20);
      const kept = `tenant_time.outbox_v2_d${dayName(keptDay)}`;
      await mig.unsafe(
        `create table ${kept} partition of tenant.outbox_v2
           for values from (tenant_fn.uuid7_floor('${keptDay.toISOString()}'))
                        to (tenant_fn.uuid7_floor('${dayStart(-19).toISOString()}'))`,
      );
      await mig.unsafe(`select tenant_fn.protect('${kept}')`);
      await plant('tenant.outbox_v2', b, new Date(keptDay.getTime() + 1000));
      await plant('tenant.outbox_v2', a, new Date(keptDay.getTime() + 2000));
      let rows = everyRow();
      const first = await maintainDatedPartsOn(mig);
      expect(first.filter((r) => r.action === 'kept').map((r) => r.part)).toEqual([kept]);
      await unchangedAndForced(rows);
      expect([await rowsIn(kept, a), await rowsIn(kept, b)]).toEqual([1, 1]);

      // Moved: rows of A and B in the default part of a month without a part, moved into the
      // part the run makes, each with its own tenant.
      const month = monthStart(-30);
      await plant('tenant.audit_log_v2', a, new Date(month.getTime() + 3 * DAY_MS), 5);
      await plant('tenant.audit_log_v2', b, new Date(month.getTime() + 4 * DAY_MS), 3);
      expect(await rowsIn('tenant_time.audit_log_v2_default', b)).toBe(3);
      rows = everyRow();
      const second = await maintainDatedPartsOn(mig, { from: month });
      expect(second.filter((r) => r.action === 'moved').map((r) => [r.part, r.detail])).toEqual([
        [monthName(month), '8 row(s) from the default part'],
      ]);
      await unchangedAndForced(rows);
      expect([await rowsIn(monthName(month), a), await rowsIn(monthName(month), b)]).toEqual([
        5, 3,
      ]);
      expect(await rowsIn('tenant_time.audit_log_v2_default', b)).toBe(0);

      // Failed: the name of a part to make is taken by a table that is not a part; the run fails
      // after it moved rows into the part before it, and everything rolls back.
      const early = monthStart(-40);
      const taken = monthName(monthStart(-39));
      await plant('tenant.audit_log_v2', a, new Date(early.getTime() + DAY_MS), 2);
      await plant('tenant.audit_log_v2', b, new Date(early.getTime() + DAY_MS), 2);
      await mig.unsafe(`create table ${taken} (like tenant.audit_log_v2)`);
      rows = everyRow();
      try {
        await expect(maintainDatedPartsOn(mig, { from: early })).rejects.toMatchObject({
          name: 'DatedPartsError',
          code: 'part_name_taken',
          detail: taken,
        });
        await unchangedAndForced(rows);
        expect(await rowsIn('tenant_time.audit_log_v2_default', b)).toBe(2);
        expect(db.psql(`select to_regclass('${monthName(early)}') is null`)).toBe('t');
      } finally {
        await mig.unsafe(`drop table ${taken}`);
      }
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'T11A: the switch of tenant A leaves every row of tenant B unchanged in all four tables and never writes a row with another tenant id',
    async () => {
      db.psql(`insert into platform.plans (key, name) values ('${PLAN}', 'Testing')
               on conflict (key) do nothing`);
      db.psql(
        `update lifecycle.settings set value = 'legacy', updated_at = now() where key = 'logs'`,
      );
      const a = tenant();
      const b = tenant();
      const c = tenant();
      // Old audit rows of all three, B's and C's in the new table too (some in the default part:
      // their months have no part until the run makes them), and outbox rows of all three in both
      // outbox tables. B's ids of the new table are A's ids of the old one: the copy must still
      // never meet them.
      seedAudit(a, 30, '2023-05-02 00:00:00+00', 120, 'tenant.audit_log');
      seedAudit(b, 20, '2023-05-03 00:00:00+00', 90, 'tenant.audit_log');
      seedAudit(c, 10, '2023-06-03 00:00:00+00', 60, 'tenant.audit_log');
      seedAudit(b, 12, '2023-05-20 00:00:00+00', 30, 'tenant.audit_log_v2');
      seedAudit(c, 4, '2023-07-20 00:00:00+00', 30, 'tenant.audit_log_v2');
      db.psql(`insert into tenant.audit_log_v2
                 (tenant_id, id, at, actor_user_id, actor_staff_id, action, object_kind, object_id,
                  detail, request_id)
               select '${b}', id, at, actor_user_id, actor_staff_id, 'test.other', object_kind,
                      object_id, detail, request_id
                 from tenant.audit_log where tenant_id = '${a}' limit 5`);
      for (const t of [a, b, c]) {
        seedOutbox(t, 3, 'tenant.outbox');
        seedOutbox(t, 3, 'tenant.outbox_v2');
      }
      const before = everyRow();
      const tenantsBefore = new Set(before.map((r) => r.split(' ')[0]));
      // The rows of the case before are there too: tenants of no platform row, left alone as well.
      expect([...tenantsBefore]).toEqual(expect.arrayContaining([a, b, c]));

      let saved: Json | null = null;
      let clock = Date.now();
      const result = await switchLogs({
        env: db.env,
        databases: ['main'],
        walk: (fn) => fn(a),
        databaseOf: async () => 'main',
        state: null,
        saveState: async (s) => {
          saved = s;
        },
        clock: () => clock,
        wait: async (ms) => {
          clock += ms;
        },
        log: () => {},
      });
      expect(result.tenants.map((t) => t.tenantId)).toEqual([a]);
      expect(result).toMatchObject({ flipped: ['main'], copied: 30, deleted: 30, mismatched: 0 });
      expect(saved).toMatchObject({ tenants: 1 });

      const after = everyRow();
      const gone = before.filter((r) => !after.includes(r));
      const added = after.filter((r) => !before.includes(r));
      // Every row that left or came is A's; B's and C's rows are the very same rows as before.
      expect(gone.filter((r) => !r.startsWith(`${a} `))).toEqual([]);
      expect(added.filter((r) => !r.startsWith(`${a} `))).toEqual([]);
      for (const t of [...tenantsBefore].filter((x) => x !== a)) {
        expect(after.filter((r) => r.startsWith(`${t} `))).toEqual(
          before.filter((r) => r.startsWith(`${t} `)),
        );
      }
      expect(new Set(after.map((r) => r.split(' ')[0]))).toEqual(tenantsBefore);
      // A's 30 old rows left the old table and are in the new one, and nothing was proven by
      // accident: the run did move rows.
      expect(gone.filter((r) => r.includes(' tenant.audit_log ')).length).toBe(30);
      expect(
        added.filter((r) => r.includes(' tenant.audit_log_v2 ')).length,
      ).toBeGreaterThanOrEqual(30);
      await forced();
      expect(appRoleGrants()).toBe('');
    },
    SCRATCH_TIMEOUT_MS,
  );
});
