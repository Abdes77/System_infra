// K1, the record storage of design part-02 (T02B, docs/design/part-02.md section 5): every way the
// new record tables could let one tenant reach another's rows has a case here, numbered
// `T02B attack <n>:` so the acceptance and later tracks can find them. They run in the layout of
// the run (`split`, or `legacy` under `pnpm test:legacy`); attacks 4 to 6 set the layouts they
// need themselves. Rows are written by plain SQL as the migrator (the guard never refuses it), or
// through the API; the local superuser only looks across tenants (packages/db/test/superuser.ts).
import './faults.ts';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type Json, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import {
  createTestTenant,
  newTenantId,
  purgeTenant,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { splitRecords } from '../../../db/src/records-split.ts';
import { countOrCode, DENIED, insertSql, inTenant } from '../../../db/test/contract/support.ts';
import { superuserQuery } from '../../../db/test/superuser.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { withoutChance } from '../without-ids.ts';
import { tenantRows } from './registry.ts';
import { PLAN } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const DBS = tenantDatabases();
const SET = `select set_config('app.tenant_id', $1, true)`;
const MOVED = 'records of this tenant moved to the split table';
const actor = { userId: null, staffId: null, requestId: 'k1-record-storage' };
const hex = (n: number): string => newId().replaceAll('-', '').slice(-n);

const created: string[] = [];
afterAll(async () => {
  for (const id of created) await purgeTenant(id);
}, 120_000);

/** A test tenant in the given database, purged after the file. */
async function tenantIn(databaseId: string) {
  const t = await createTestTenant({ database: databaseId });
  created.push(t.tenantId);
  return t;
}

/** Runs `text` in a savepoint of the open transaction: `ok`, or the SQLSTATE it failed with. */
async function codeOf(c: SqlRunner, text: string, params: readonly unknown[] = []) {
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'ok';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    return String((e as { code?: unknown }).code ?? e);
  }
}

/** Plain SQL as the migrator with the tenant set, committed. */
function asMigrator<T = Record<string, unknown>>(
  t: { tenantId: string; target: Parameters<typeof withConn>[1] },
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  return inTenant(
    'migrator',
    t.target,
    t.tenantId,
    async (c) => (await c.query(text, params)) as unknown as T[],
    true,
  );
}

// ---------- attack 1 ----------

const STORAGE_TABLES = [
  'records_v2',
  'record_index_v2',
  'storage_state',
  'records_copy_dirty',
  'record_counts',
];
// The catalog query of tables.test.ts, which makes the `tenant table <name>: …` cases.
const TENANT_TABLES = `
  select c.relname::text as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relkind in ('r', 'p') order by c.relname`;
const PROTECTION = `
  select c.relrowsecurity as rls, c.relforcerowsecurity as forced,
         (select array_agg(p.polname::text order by p.polname) from pg_policy p
           where p.polrelid = c.oid) as policies,
         (select a.attname::text from pg_index i
            join pg_attribute a on a.attrelid = c.oid and a.attnum = i.indkey[0]
           where i.indrelid = c.oid and i.indisprimary) as first_key
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relname = $1`;

describe('the record storage tables of T02B', () => {
  it('T02B attack 1: records_v2, record_index_v2, storage_state, records_copy_dirty and record_counts are protected in every tenant database and have the row factories from which tables.test.ts generates their "tenant table <name>: …" cases', async () => {
    // tables.test.ts makes four cases for every table its catalog query lists with a row factory,
    // and a failing one for a table without; here each of the five is in that list, protected
    // like a tenant table, and its factory's row of B is out of reach of erp_client with A set.
    for (const name of STORAGE_TABLES) {
      expect(tenantRows[name], `row factory of ${name}`).toBeTypeOf('function');
    }
    for (const db of DBS) {
      const listed = await withConn('migrator', db.target, (c) => c.query(TENANT_TABLES));
      expect(
        listed.map((r) => String(r.name)),
        db.id,
      ).toEqual(expect.arrayContaining(STORAGE_TABLES));
      const a = newTenantId();
      const b = newTenantId();
      for (const name of STORAGE_TABLES) {
        const [table] = await withConn('migrator', db.target, (c) => c.query(PROTECTION, [name]));
        expect(table, `${db.id} ${name}`).toEqual({
          rls: true,
          forced: true,
          policies: ['tenant_isolation'],
          first_key: 'tenant_id',
        });
        const theirs = tenantRows[name]?.(b).row ?? {};
        const { text, params } = insertSql(name, theirs);
        await inTenant('migrator', db.target, b, (c) => c.query(text, params), true);
        try {
          const seen = await inTenant('client', db.target, a, async (c) => ({
            others: await countOrCode(
              c,
              `select count(*)::int as n from tenant.${name} where tenant_id is distinct from $1::uuid`,
              [a],
            ),
            insert: await codeOf(c, text, params),
          }));
          expect([0, DENIED], `${db.id} ${name}: rows of B read`).toContain(seen.others);
          expect(seen.insert, `${db.id} ${name}: a row inserted for B`).toBe(DENIED);
          // The row is there: the migrator with B set reads it.
          const [mine] = await asMigrator(
            { tenantId: b, target: db.target },
            `select count(*)::int as n from tenant.${name} where tenant_id = $1::uuid`,
            [b],
          );
          expect(Number(mine?.n), `${db.id} ${name}: B's row`).toBeGreaterThan(0);
        } finally {
          await purgeTenant(b);
        }
      }
    }
  }, 60_000);
});

// ---------- attack 2 ----------

const RELATIONS = `
  select format('%I.%I', n.nspname, c.relname) as name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = $1 and c.relkind in ('r', 'p', 'v', 'm', 'f') order by 1`;

describe('the schema tenant_part', () => {
  it('T02B attack 2: erp_client and erp_admin get "permission denied" on every table of tenant_part in every tenant database; the migrator reading a part directly with no tenant set gets no row although the part holds rows', async () => {
    for (const db of DBS) {
      const parts = (
        await withConn('migrator', db.target, (c) => c.query(RELATIONS, ['tenant_part']))
      ).map((r) => String(r.name));
      expect(parts, db.id).toContain('tenant_part.records_v2_p00');
      expect(parts, db.id).toContain('tenant_part.record_index_v2_p31');
      const t = await tenantIn(db.id);
      // Rows of the tenant in both split tables, spread over several parts.
      const type = newId();
      const field = newId();
      const ids = Array.from({ length: 40 }, () => newId());
      await asMigrator(
        t,
        `insert into tenant.records_v2 (tenant_id, id, type_id, data)
         select $1::uuid, x, $2::uuid, '{}'::jsonb from unnest($3::uuid[]) as x`,
        [t.tenantId, type, ids],
      );
      await asMigrator(
        t,
        `insert into tenant.record_index_v2 (tenant_id, type_id, record_id, field_id, v_num)
         select $1::uuid, $2::uuid, x, $3::uuid, 1 from unnest($4::uuid[]) as x`,
        [t.tenantId, type, field, ids],
      );

      for (const role of ['client', 'admin'] as const) {
        const found: string[] = [];
        await inTenant(role, db.target, t.tenantId, async (c) => {
          for (const part of parts) {
            for (const text of [
              `select 1 from ${part} limit 1`,
              `update ${part} set tenant_id = tenant_id where false`,
              `delete from ${part} where false`,
              `insert into ${part} default values`,
            ]) {
              const code = await codeOf(c, text);
              if (code !== DENIED) found.push(`${db.id} ${role}: ${text} answered ${code}`);
            }
          }
        });
        expect(found).toEqual([]);
      }

      // The parts that hold the tenant's rows, as the migrator with the tenant set.
      const holding = await asMigrator<{ part: string; n: number }>(
        t,
        `select tableoid::regclass::text as part, count(*)::int as n from tenant.records_v2
          where tenant_id = $1::uuid group by 1
         union all
         select tableoid::regclass::text, count(*)::int from tenant.record_index_v2
          where tenant_id = $1::uuid group by 1`,
        [t.tenantId],
      );
      // The parts are by tenant: one part of each parent holds all of the tenant's rows.
      expect(holding.map((h) => h.part.replace(/_p\d+$/, '')).sort(), db.id).toEqual([
        'tenant_part.record_index_v2',
        'tenant_part.records_v2',
      ]);
      expect(holding.reduce((n, h) => n + h.n, 0)).toBe(80);
      for (const { part, n } of holding) {
        const count = `select count(*)::int as n from ${part}`;
        // The part holds the rows: read directly with the tenant set, and by the superuser.
        const [direct] = await asMigrator(t, count);
        expect(direct?.n, `${part} with the tenant set`).toBe(n);
        const [all] = await superuserQuery(
          db.id,
          `select count(*)::int as n from ${part} where tenant_id = $1::uuid`,
          [t.tenantId],
        );
        expect(all?.n, `${part} as the superuser`).toBe(n);
        // With no tenant set, with the empty setting and with another tenant: no row.
        const unset = await withConn('migrator', db.target, async (c) => {
          const none = (await c.query(count))[0]?.n;
          await c.query('begin');
          await c.query(SET, ['']);
          const empty = (await c.query(count))[0]?.n;
          await c.query(SET, [newTenantId()]);
          const other = (await c.query(count))[0]?.n;
          await c.query('rollback');
          return { none, empty, other };
        });
        expect(unset, part).toEqual({ none: 0, empty: 0, other: 0 });
      }
    }
  }, 120_000);
});

// ---------- attack 3 ----------

describe('the state tables', () => {
  it('T02B attack 3: app roles cannot insert, update or delete tenant.storage_state or storage.defaults, and cannot select or delete tenant.records_copy_dirty', async () => {
    for (const db of DBS) {
      const t = await tenantIn(db.id);
      await setRecordStorage(t.tenantId, 'copying');
      await asMigrator(
        t,
        'insert into tenant.records_copy_dirty (tenant_id, id) values ($1::uuid, $2::uuid)',
        [t.tenantId, newId()],
      );
      // Not on empty tables: the state row, a noted id and the default are there.
      const [there] = await asMigrator(
        t,
        `select (select count(*)::int from tenant.storage_state where tenant_id = $1::uuid) as states,
                (select count(*)::int from tenant.records_copy_dirty where tenant_id = $1::uuid) as notes,
                (select count(*)::int from storage.defaults where key = 'records') as defaults`,
        [t.tenantId],
      );
      expect(there, db.id).toEqual({ states: 1, notes: 1, defaults: 1 });

      const refused = [
        `insert into tenant.storage_state (tenant_id, key, value) values ($1::uuid, 'k1.probe', 'x')`,
        `insert into tenant.storage_state (tenant_id, key, value) values ($1::uuid, 'records', 'split')
           on conflict (tenant_id, key) do update set value = excluded.value`,
        `update tenant.storage_state set value = 'split' where tenant_id = $1::uuid`,
        `delete from tenant.storage_state where tenant_id = $1::uuid`,
        `insert into storage.defaults (key, value) select 'k1.' || $1, 'x'`,
        `update storage.defaults set value = 'legacy' where key = 'records' and $1::text is not null`,
        `delete from storage.defaults where key = 'records' and $1::text is not null`,
        `select count(*) from tenant.records_copy_dirty where tenant_id = $1::uuid`,
        `select count(*) from tenant.records_copy_dirty where $1::text is not null`,
        `delete from tenant.records_copy_dirty where tenant_id = $1::uuid`,
        `delete from tenant.records_copy_dirty where $1::text is not null`,
      ];
      for (const role of ['client', 'admin'] as const) {
        const found: string[] = [];
        await inTenant(role, db.target, t.tenantId, async (c) => {
          for (const text of refused) {
            const code = await codeOf(c, text, [t.tenantId]);
            if (code !== DENIED) found.push(`${db.id} ${role}: ${text} answered ${code}`);
          }
        });
        expect(found).toEqual([]);
      }
      const [after] = await asMigrator(
        t,
        `select (select value from tenant.storage_state where tenant_id = $1::uuid and key = 'records') as state,
                (select count(*)::int from tenant.records_copy_dirty where tenant_id = $1::uuid) as notes`,
        [t.tenantId],
      );
      expect(after, db.id).toEqual({ state: 'copying', notes: 1 });
    }
  }, 60_000);
});

// ---------- attack 4 ----------

const ROW_OF = (table: string, order: string) =>
  `select to_jsonb(t) as r from tenant.${table} t where t.tenant_id = $1::uuid order by ${order}`;
const RECORD_ORDER = 't.id';
const INDEX_ORDER = 't.type_id, t.record_id, t.field_id';

/** Every row of one tenant in the four record tables, as the migrator with the tenant set. */
async function fourTables(t: { tenantId: string; target: Parameters<typeof withConn>[1] }) {
  return inTenant('migrator', t.target, t.tenantId, async (c) => ({
    records: await c.query(ROW_OF('records', RECORD_ORDER), [t.tenantId]),
    records_v2: await c.query(ROW_OF('records_v2', RECORD_ORDER), [t.tenantId]),
    record_index: await c.query(ROW_OF('record_index', INDEX_ORDER), [t.tenantId]),
    record_index_v2: await c.query(ROW_OF('record_index_v2', INDEX_ORDER), [t.tenantId]),
  }));
}

describe('the split engine', () => {
  it('T02B attack 4: the split of tenant A leaves every row of tenant B unchanged in all four record tables, and no row of records_v2 carries a tenant id other than the one it was copied for', async () => {
    for (const db of DBS) {
      const a = await tenantIn(db.id);
      const b = await tenantIn(db.id);
      await setRecordStorage(a.tenantId, 'legacy');
      // B waits in the old layout too, so a walk that strayed would find it ready to move.
      await setRecordStorage(b.tenantId, 'legacy');
      // B's records carry the same ids, type and fields as A's, and B also holds v2 rows of
      // those ids (and of ids A has not): a copy that lost its tenant would land on them.
      const type = newId();
      const fields = [newId(), newId()];
      const shared = Array.from({ length: 30 }, () => newId());
      const onlyB = Array.from({ length: 5 }, () => newId());
      const seed = async (
        t: typeof a,
        table: 'records' | 'records_v2',
        index: 'record_index' | 'record_index_v2',
        ids: string[],
        sign: number,
      ) => {
        await asMigrator(
          t,
          `insert into tenant.${table} (tenant_id, id, type_id, data, deleted_at)
           select $1::uuid, x.id, $2::uuid, jsonb_build_object('who', $1::text, 'n', x.n),
                  case when x.n % 7 = 0 then now() end
             from unnest($3::uuid[]) with ordinality as x(id, n)`,
          [t.tenantId, type, ids],
        );
        await asMigrator(
          t,
          `insert into tenant.${index} (tenant_id, type_id, record_id, field_id, v_num)
           select $1::uuid, $2::uuid, x.id, f.id, $5::int * x.n
             from unnest($3::uuid[]) with ordinality as x(id, n)
            cross join unnest($4::uuid[]) as f(id)
            where x.n % 7 <> 0`,
          [t.tenantId, type, ids, fields, sign],
        );
      };
      await seed(a, 'records', 'record_index', shared, 1);
      await seed(b, 'records', 'record_index', [...shared, ...onlyB], -1);
      await seed(b, 'records_v2', 'record_index_v2', [...onlyB, ...shared.slice(0, 10)], -1);
      const before = await fourTables(b);
      // Live records have two index rows each; every seventh record is soft deleted.
      expect(before.records).toHaveLength(35);
      expect(before.records_v2).toHaveLength(15);
      expect(before.record_index).toHaveLength(60);
      expect(before.record_index_v2).toHaveLength(26);

      // The engine of packages/db/src/records-split.ts, walking A alone, with defaults in memory
      // (the shared `storage.defaults` stays as it is).
      const defaults = new Map(DBS.map((d) => [d.id, 'legacy' as 'legacy' | 'split']));
      let state: Json | null = null;
      const result = await splitRecords({
        env: process.env,
        databases: DBS.map((d) => d.id),
        async walk(fn) {
          await fn(a.tenantId);
        },
        async databaseOf(id) {
          return id === a.tenantId ? a.databaseId : null;
        },
        defaults: {
          async get(id) {
            return defaults.get(id) ?? 'legacy';
          },
          async set(id, value) {
            defaults.set(id, value);
          },
        },
        state,
        async saveState(next) {
          state = next;
        },
        log: () => {},
      });
      expect(result.tenants.map((x) => x.tenantId)).toEqual([a.tenantId]);

      // A moved: its state is split and its v2 rows are its old rows.
      const moved = await fourTables(a);
      const [stateOfA] = await asMigrator(
        a,
        `select value from tenant.storage_state where tenant_id = $1::uuid and key = 'records'`,
        [a.tenantId],
      );
      expect(stateOfA?.value).toBe('split');
      expect(moved.records_v2).toHaveLength(30);
      expect(moved.record_index).toHaveLength(52);
      expect(moved.record_index_v2).toHaveLength(52);

      // B: every row of the four tables as it was, its state too.
      expect(await fourTables(b)).toEqual(before);
      const [stateOfB] = await asMigrator(
        b,
        `select value from tenant.storage_state where tenant_id = $1::uuid and key = 'records'`,
        [b.tenantId],
      );
      expect(stateOfB?.value).toBe('legacy');

      // Across every tenant: each v2 row of these ids carries the tenant whose row it copies.
      const ids = [...shared, ...onlyB];
      const wrong = await superuserQuery(
        db.id,
        `select tenant_id::text as tenant_id, id::text as id, data->>'who' as who
           from tenant.records_v2 where id = any($1::uuid[]) and tenant_id::text <> data->>'who'`,
        [ids],
      );
      expect(wrong).toEqual([]);
      const byTenant = await superuserQuery(
        db.id,
        `select tenant_id::text as tenant_id, count(*)::int as n from tenant.records_v2
          where id = any($1::uuid[]) group by 1 order by 1`,
        [ids],
      );
      expect(byTenant).toEqual(
        [
          { tenant_id: a.tenantId, n: 30 },
          { tenant_id: b.tenantId, n: 15 },
        ].sort((x, y) => (x.tenant_id < y.tenant_id ? -1 : 1)),
      );
      // A's index rows are positive, B's negative: none crossed over.
      const crossed = await superuserQuery(
        db.id,
        `select tenant_id::text as tenant_id, count(*)::int as n from tenant.record_index_v2
          where record_id = any($1::uuid[])
            and ((tenant_id = $2::uuid and v_num < 0) or (tenant_id <> $2::uuid and v_num > 0))
          group by 1`,
        [ids, a.tenantId],
      );
      expect(crossed).toEqual([]);
      const indexTenants = await superuserQuery(
        db.id,
        `select distinct tenant_id::text as tenant_id from tenant.record_index_v2
          where record_id = any($1::uuid[]) order by 1`,
        [ids],
      );
      expect(indexTenants.map((r) => r.tenant_id)).toEqual([a.tenantId, b.tenantId].sort());
    }
  }, 120_000);
});

// ---------- attack 5 ----------

describe('a plain-SQL write to tenant.records', () => {
  it('T02B attack 5: as erp_client, a write for a tenant in split is refused, in copying it is noted in records_copy_dirty under that tenant, in legacy nothing is noted', async () => {
    for (const db of DBS) {
      const type = newId();
      for (const layout of ['split', 'copying', 'legacy'] as const) {
        const t = await tenantIn(db.id);
        const [kept, gone, added] = [newId(), newId(), newId()];
        // Seeded before the state is set: in copying the migrator's writes are noted too.
        await asMigrator(
          t,
          `insert into tenant.records (tenant_id, id, type_id)
           select $1::uuid, x, $2::uuid from unnest($3::uuid[]) as x`,
          [t.tenantId, type, [kept, gone]],
        );
        await setRecordStorage(t.tenantId, layout);
        const writes: [string, unknown[]][] = [
          [
            `insert into tenant.records (tenant_id, id, type_id) values ($1::uuid, $2::uuid, $3::uuid)`,
            [t.tenantId, added, type],
          ],
          [
            `update tenant.records set version = version + 1 where tenant_id = $1::uuid and id = $2::uuid`,
            [t.tenantId, kept],
          ],
          [
            `delete from tenant.records where tenant_id = $1::uuid and id = $2::uuid`,
            [t.tenantId, gone],
          ],
        ];
        const answers: string[] = [];
        for (const [text, params] of writes) {
          answers.push(
            await inTenant(
              'client',
              db.target,
              t.tenantId,
              (c) => c.query(text, params),
              true,
            ).then(
              () => 'accepted',
              (e: Error) => e.message,
            ),
          );
        }
        const rows = await asMigrator<{ id: string; version: number }>(
          t,
          `select id::text as id, version from tenant.records where tenant_id = $1::uuid order by id`,
          [t.tenantId],
        );
        const notes = await superuserQuery(
          db.id,
          `select tenant_id::text as tenant_id, id::text as id from tenant.records_copy_dirty
            where id = any($1::uuid[]) order by seq`,
          [[kept, gone, added]],
        );
        const where = `${db.id} ${layout}`;
        if (layout === 'split') {
          expect(answers, where).toEqual([MOVED, MOVED, MOVED]);
          expect(rows, where).toEqual(
            [
              { id: kept, version: 1 },
              { id: gone, version: 1 },
            ].sort((x, y) => (x.id < y.id ? -1 : 1)),
          );
          expect(notes, where).toEqual([]);
        } else {
          expect(answers, where).toEqual(['accepted', 'accepted', 'accepted']);
          expect(rows, where).toEqual(
            [
              { id: kept, version: 2 },
              { id: added, version: 1 },
            ].sort((x, y) => (x.id < y.id ? -1 : 1)),
          );
          expect(notes, where).toEqual(
            layout === 'copying'
              ? [
                  { tenant_id: t.tenantId, id: added },
                  { tenant_id: t.tenantId, id: kept },
                  { tenant_id: t.tenantId, id: gone },
                ]
              : [],
          );
        }
      }
    }
  }, 60_000);
});

// ---------- attacks 6 and 7: through the API ----------

const app = testApp();
const en = (text: string) => ({ en: text });
type Rule = { allow: boolean; when?: unknown };

interface ApiTenant {
  tenantId: string;
  host: string;
  target: Parameters<typeof withConn>[1];
  owner: TestSession;
  member: TestSession;
  sentinel: string;
}

/**
 * A tenant with one record type (`name`, `secret`), a role that may do everything, and a role
 * `limited` that never sees `secret` and may read only the records whose `secret` is a value no
 * record holds. The owner has the first role, a member the second.
 */
async function apiTenant(ids: {
  type: string;
  name: string;
  secret: string;
  full: string;
  limited: string;
}): Promise<ApiTenant> {
  const sentinel = `k1rs${hex(10)}`;
  const owner = `owner.${sentinel}@example.test`;
  const member = `member.${sentinel}@example.test`;
  const seeded = await seedTenant({ subdomain: sentinel, plan: PLAN, users: [owner, member] });
  created.push(seeded.tenantId);
  const all = { allow: true };
  const none: Rule = {
    allow: true,
    when: { v: 1, root: { op: 'eq', left: { field: ids.secret }, right: { value: 'no record' } } },
  };
  const db = getTenantDb(seeded.tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: {
      schemaVersion: 1,
      objects: [
        {
          id: ids.type,
          kind: 'record_type',
          key: 'x_stored',
          rev: 1,
          body: {
            name: en('Stored'),
            pluralName: en('Stored'),
            storage: 'json',
            labelFieldId: ids.name,
          },
        },
        {
          id: ids.name,
          kind: 'field',
          key: 'x_name',
          rev: 1,
          body: { typeId: ids.type, type: 'text', name: en('Name'), order: 10 },
        },
        {
          id: ids.secret,
          kind: 'field',
          key: 'x_secret',
          rev: 1,
          body: { typeId: ids.type, type: 'text', name: en('Secret'), order: 20 },
        },
        {
          id: ids.full,
          kind: 'role',
          key: 'x_full',
          rev: 1,
          body: {
            name: en('Full'),
            grants: {},
            rules: { [ids.type]: { read: all, create: all, update: all, delete: all } },
          },
        },
        {
          id: ids.limited,
          kind: 'role',
          key: 'x_limited',
          rev: 1,
          body: {
            name: en('Limited'),
            grants: {},
            rules: { [ids.type]: { read: none, fields: { [ids.secret]: 'hidden' } } },
          },
        },
      ],
    } as never,
  });
  await setUserRoles(db, actor, seeded.users[owner] as string, [ids.full]);
  await setUserRoles(db, actor, seeded.users[member] as string, [ids.limited]);
  return {
    tenantId: seeded.tenantId,
    host: seeded.host,
    // seedTenant makes its tenants in the database `main`.
    target: 'tenant',
    owner: await signInAs(owner, seeded.host),
    member: await signInAs(member, seeded.host),
    sentinel,
  };
}

const newTypeIds = () => ({
  type: newId(),
  name: newId(),
  secret: newId(),
  full: newId(),
  limited: newId(),
});

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}

/** A call of the tenant API, with its body as sent: status and raw text. */
async function rawCall(session: TestSession, host: string, procedure: string, input: unknown) {
  const res = await app.fetch(
    new Request(`https://${host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${host}`,
        cookie: session.cookie,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  return { status: res.status, text: await res.text() };
}

describe('two tenants in different layouts, in one process', () => {
  it('T02B attack 6: used in turn through the API (list, get, create, update, totals), a legacy and a split tenant each see only their own records, and the rows land in their own table', async () => {
    // The same type and field ids in both tenants, as two tenants on one template have.
    const ids = newTypeIds();
    const legacy = await apiTenant(ids);
    const split = await apiTenant(ids);
    await setRecordStorage(legacy.tenantId, 'legacy');
    await setRecordStorage(split.tenantId, 'split');
    const both = [legacy, split];
    const made = new Map<string, Row[]>(both.map((t) => [t.tenantId, []]));
    const call = (t: ApiTenant, procedure: string, input: unknown) =>
      app.as(t.owner, t.host).call(procedure, input);
    const problems: string[] = [];
    const otherOf = (t: ApiTenant) => (t === legacy ? split : legacy);
    const check = (t: ApiTenant, what: string, status: number, data: unknown) => {
      if (status !== 200) problems.push(`${t.sentinel} ${what}: ${status} ${JSON.stringify(data)}`);
      const text = JSON.stringify(data);
      const other = otherOf(t);
      if (text.includes(other.sentinel))
        problems.push(`${t.sentinel} ${what}: holds ${other.sentinel}`);
      for (const r of made.get(other.tenantId) ?? []) {
        if (text.includes(r.id))
          problems.push(`${t.sentinel} ${what}: holds ${other.sentinel}'s ${r.id}`);
      }
    };

    for (let round = 0; round < 4; round += 1) {
      // In turn: one call of the one tenant, then the same of the other.
      for (const t of both) {
        const res = await call(t, 'records.create', {
          typeId: ids.type,
          values: { [ids.name]: `${t.sentinel} ${round}` },
        });
        check(t, 'create', res.status, res.data);
        if (res.status === 200) made.get(t.tenantId)?.push(res.data as Row);
      }
      for (const t of both) {
        const res = await call(t, 'records.list', {
          typeId: ids.type,
          sort: [{ field: 'createdAt', dir: 'asc' }],
        });
        check(t, 'list', res.status, res.data);
        const listed = ((res.data as { rows?: Row[] }).rows ?? []).map((r) => r.id).sort();
        const own = (made.get(t.tenantId) ?? []).map((r) => r.id).sort();
        expect(listed, `${t.sentinel} list in round ${round}`).toEqual(own);
      }
      for (const t of both) {
        const mine = made.get(t.tenantId) ?? [];
        const last = mine[mine.length - 1] as Row;
        const got = await call(t, 'records.get', { typeId: ids.type, id: last.id });
        check(t, 'get', got.status, got.data);
        expect((got.data as Row).values[ids.name]).toBe(`${t.sentinel} ${round}`);
        // The other tenant's record by its id: not found here.
        const theirs = made.get(otherOf(t).tenantId)?.at(-1) as Row;
        const foreign = await call(t, 'records.get', { typeId: ids.type, id: theirs.id });
        expect([200, 404], `${t.sentinel} get of the other's id`).toContain(foreign.status);
        if (foreign.status === 200) expect(foreign.data, t.sentinel).toBeNull();
      }
      for (const t of both) {
        const mine = made.get(t.tenantId) ?? [];
        const first = mine[0] as Row;
        const res = await call(t, 'records.update', {
          typeId: ids.type,
          id: first.id,
          expectedVersion: first.version,
          values: { [ids.name]: `${t.sentinel} changed ${round}` },
        });
        check(t, 'update', res.status, res.data);
        if (res.status === 200) mine[0] = res.data as Row;
        // An update of the other tenant's record reaches nothing.
        const theirs = made.get(otherOf(t).tenantId)?.[0] as Row;
        const foreign = await call(t, 'records.update', {
          typeId: ids.type,
          id: theirs.id,
          expectedVersion: theirs.version,
          values: { [ids.name]: `${t.sentinel} was here` },
        });
        expect(foreign.status, `${t.sentinel} update of the other's record`).toBe(404);
      }
      for (const t of both) {
        const res = await call(t, 'records.totals', {
          typeId: ids.type,
          measures: [{ fn: 'count' }],
        });
        check(t, 'totals', res.status, res.data);
        expect(res.data, `${t.sentinel} totals in round ${round}`).toMatchObject({
          groups: [{ key: null, values: [round + 1] }],
        });
      }
    }
    // The same calls of both tenants at once.
    const together = await Promise.all(
      both.flatMap((t) => [
        call(t, 'records.list', { typeId: ids.type }).then((r) => ({ t, r })),
        call(t, 'records.totals', { typeId: ids.type, measures: [{ fn: 'count' }] }).then((r) => ({
          t,
          r,
        })),
      ]),
    );
    for (const { t, r } of together) check(t, 'at once', r.status, r.data);
    expect(problems).toEqual([]);

    // Each tenant's rows are in the table of its layout, and only there.
    for (const t of both) {
      const own = (made.get(t.tenantId) ?? []).map((r) => r.id);
      const [where] = await asMigrator(
        t,
        `select (select count(*)::int from tenant.records where id = any($1::uuid[])) as old,
                (select count(*)::int from tenant.records_v2 where id = any($1::uuid[])) as v2,
                (select count(*)::int from tenant.records where data::text like '%' || $2 || '%') as old_other,
                (select count(*)::int from tenant.records_v2 where data::text like '%' || $2 || '%') as v2_other`,
        [own, otherOf(t).sentinel],
      );
      expect(where, t.sentinel).toEqual(
        t === legacy
          ? { old: 4, v2: 0, old_other: 0, v2_other: 0 }
          : { old: 0, v2: 4, old_other: 0, v2_other: 0 },
      );
      for (const r of made.get(t.tenantId) ?? []) {
        expect(JSON.stringify(r)).not.toContain(otherOf(t).sentinel);
      }
    }
  }, 120_000);
});

describe('the guard on a large record type', () => {
  it('T02B attack 7: the refusal QUERY_LIMIT names a field and no number, is the same byte for byte for a caller who may read every record and one whose read condition admits none, and never names a hidden field', async () => {
    const ids = newTypeIds();
    const t = await apiTenant(ids);
    for (let i = 0; i < 3; i += 1) {
      const res = await app.as(t.owner, t.host).call('records.create', {
        typeId: ids.type,
        values: { [ids.name]: `${t.sentinel} ${i}`, [ids.secret]: `${t.sentinel} secret ${i}` },
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    }
    // The owner reads the three records; the member none of them.
    const plain = { typeId: ids.type, sort: [{ field: 'createdAt', dir: 'asc' }] };
    const ownerRows = await app.as(t.owner, t.host).call('records.list', plain);
    const memberRows = await app.as(t.member, t.host).call('records.list', plain);
    expect((ownerRows.data as { rows: Row[] }).rows).toHaveLength(3);
    expect((memberRows.data as { rows: Row[] }).rows).toEqual([]);

    // The type is large, as the job `records.counts` would have counted it.
    const COUNT = 61_237;
    await asMigrator(
      t,
      `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
       values ($1::uuid, $2::uuid, $3::bigint, now())
       on conflict (tenant_id, type_id) do update set live_count = excluded.live_count`,
      [t.tenantId, ids.type, String(COUNT)],
    );
    const queries = [
      {
        typeId: ids.type,
        filter: { v: 1, root: { op: 'eq', left: { field: ids.name }, right: { value: 'x' } } },
      },
      {
        typeId: ids.type,
        filter: { v: 1, root: { op: 'eq', left: { field: ids.name }, right: { value: 'y' } } },
        sort: [{ field: ids.name, dir: 'desc' }],
      },
    ];
    for (const q of queries) {
      const all = await rawCall(t.owner, t.host, 'records.list', q);
      const none = await rawCall(t.member, t.host, 'records.list', q);
      expect(all.status, all.text).toBe(422);
      expect(none.status, none.text).toBe(422);
      expect(none.text).toBe(all.text);
      const body = JSON.parse(all.text) as {
        json: { code: string; data: Record<string, unknown> };
      };
      expect(body.json.code).toBe('QUERY_LIMIT');
      expect(body.json.data).toEqual({
        code: 'FILTER_NOT_INDEXED',
        typeId: ids.type,
        field: ids.name,
      });
      // No number in what it names, nor the count in any form; the hidden field is not named.
      expect(Object.values(body.json.data).every((v) => typeof v === 'string')).toBe(true);
      expect(withoutChance(all.text)).not.toMatch(/61[,. ]?237/);
      expect(all.text).not.toContain(ids.secret);
      expect(all.text).not.toContain('x_secret');
    }
  }, 120_000);
});
