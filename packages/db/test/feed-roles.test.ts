// T06AS01: the tables of the change feed and what the database itself refuses (migration 0600;
// docs/design/part-06.md 2.3, 2.4, 3.1, 5.1; docs/contracts/tenancy.md §1.9). Runs in every
// tenant database of the run (`pnpm test:split` has two). The parts of the ring are shared by
// every tenant of a database and any file may empty the two slots ahead at any moment, so rows
// there are asserted only for this file's own tenant, right after its own `feed.expire()` call
// in the same transaction. Statements go on one held connection per role and database.
import { afterAll, describe, expect, it } from 'vitest';
import type { DbRole, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, purgeTenant, tenantDatabases } from '../src/testing.ts';
import { countOrCode, DENIED } from './contract/support.ts';
import { pastFeedReaders } from './feed-lock.ts';
import { type HeldConn, heldConn } from './held-conn.ts';

const DBS = tenantDatabases();
const SET = `select set_config('app.tenant_id', $1, true)`;
const POLICY = `tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid`;
const plain = (sql: unknown): string =>
  String(sql)
    .toLowerCase()
    .replace(/::text|[\s()]/g, '');
const pad = (n: number): string => String(n).padStart(2, '0');
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

const held = new Map<string, HeldConn>();
const conn = (role: DbRole, db: (typeof DBS)[number]): HeldConn => {
  const key = `${role} ${db.id}`;
  let h = held.get(key);
  if (!h) {
    h = heldConn(role, db.target);
    held.set(key, h);
  }
  return h;
};
const tenants: string[] = [];
const tenant = (): string => {
  const t = newTenantId();
  tenants.push(t);
  return t;
};

afterAll(async () => {
  for (const h of held.values()) h.close();
  for (const t of tenants) await purgeTenant(t);
});

/** One transaction on `c` with `tenantId` set (null: none); rolled back unless `commit`. */
async function inTx<T>(
  c: HeldConn,
  tenantId: string | null,
  fn: (q: SqlRunner) => Promise<T>,
  commit = false,
): Promise<T> {
  return c.run(async (q) => {
    await q.query('begin');
    try {
      if (tenantId !== null) await q.query(SET, [tenantId]);
      const out = await fn(q);
      await q.query(commit ? 'commit' : 'rollback');
      return out;
    } catch (e) {
      await q.query('rollback');
      throw e;
    }
  });
}

/** The answer of one statement in a savepoint: the rows it reached, or its SQLSTATE. */
const attempt = (q: SqlRunner, dml: string, params: unknown[] = []): Promise<number | string> =>
  countOrCode(q, `with x as (${dml} returning 1) select count(*)::int as n from x`, params);
/** 'ok', or the SQLSTATE of a statement that returns no rows, in a savepoint. */
const codeOf = async (q: SqlRunner, text: string): Promise<string> => {
  const r = await countOrCode(q, text);
  return typeof r === 'string' ? r : 'ok';
};
const reading = (q: SqlRunner, text: string): Promise<number | string> =>
  countOrCode(q, `select count(*)::int as n from (${text}) x`);

const recordRow = `insert into tenant.change_log (tenant_id, id, type_id, record_id, kind)
  values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'created')`;

describe('the change feed tables, as erp_client (design 5.1)', () => {
  it('reaches no part of feed_part directly', async () => {
    for (const db of DBS) {
      const got = await inTx(conn('client', db), tenant(), async (q) => ({
        changeLog: await reading(q, 'select 1 from feed_part.change_log_s00'),
        ticks: await reading(q, 'select 1 from feed_part.ticks_s0'),
        insert: await attempt(
          q,
          `insert into feed_part.ticks_s0 (slot, txid, tenant_id) values (0, 1, $1::uuid)`,
          [newTenantId()],
        ),
      }));
      expect(got, db.id).toEqual({ changeLog: DENIED, ticks: DENIED, insert: DENIED });
    }
  });

  it('may not update, delete or truncate tenant.change_log and feed.ticks', async () => {
    for (const db of DBS) {
      const t = tenant();
      const got = await inTx(conn('client', db), t, async (q) => ({
        logInsert: await attempt(q, recordRow, [t, newId(), newId(), newId()]),
        logUpdate: await attempt(q, 'update tenant.change_log set kind = kind'),
        logDelete: await attempt(q, 'delete from tenant.change_log'),
        logTruncate: await codeOf(q, 'truncate tenant.change_log'),
        tickInsert: await attempt(q, 'insert into feed.ticks (tenant_id) values ($1::uuid)', [t]),
        tickUpdate: await attempt(q, 'update feed.ticks set at = at'),
        tickDelete: await attempt(q, 'delete from feed.ticks'),
        tickTruncate: await codeOf(q, 'truncate feed.ticks'),
      }));
      expect(got, db.id).toEqual({
        logInsert: 1,
        logUpdate: DENIED,
        logDelete: DENIED,
        logTruncate: DENIED,
        tickInsert: 1,
        tickUpdate: DENIED,
        tickDelete: DENIED,
        tickTruncate: DENIED,
      });
    }
  });

  it('may only read tenant.change_feed_epoch', async () => {
    for (const db of DBS) {
      const t = tenant();
      const got = await inTx(conn('client', db), t, async (q) => ({
        select: await reading(q, 'select 1 from tenant.change_feed_epoch'),
        insert: await attempt(q, 'insert into tenant.change_feed_epoch (tenant_id) values ($1)', [
          t,
        ]),
        update: await attempt(q, 'update tenant.change_feed_epoch set epoch = epoch + 1'),
        delete: await attempt(q, 'delete from tenant.change_feed_epoch'),
      }));
      expect(got, db.id).toEqual({ select: 0, insert: DENIED, update: DENIED, delete: DENIED });
    }
  });

  it('sees exactly the four columns of feed.ticks', async () => {
    for (const db of DBS) {
      const rows = await inTx(conn('client', db), null, (q) =>
        q.query<{ name: string; type: string }>(
          `select a.attname::text as name, format_type(a.atttypid, a.atttypmod) as type
             from pg_attribute a
            where a.attrelid = 'feed.ticks'::regclass and a.attnum > 0 and not a.attisdropped
            order by a.attnum`,
        ),
      );
      expect(rows, db.id).toEqual([
        { name: 'slot', type: 'smallint' },
        { name: 'txid', type: 'bigint' },
        { name: 'tenant_id', type: 'uuid' },
        { name: 'at', type: 'timestamp with time zone' },
      ]);
    }
  });

  it.each(['client', 'admin'] as const)(
    'as erp_%s, inserts no tick of another tenant, another transaction or another slot',
    async (role) => {
      const INSERT = `insert into feed.ticks (tenant_id, txid, slot)
        values ($1::uuid, $2::bigint, $3::smallint)`;
      const OWN_TX = 'pg_current_xact_id()::text::bigint';
      const SLOT = '((extract(epoch from now())::bigint / 3600) % 4)::smallint';
      for (const db of DBS) {
        const a = tenant();
        const got = await inTx(conn(role, db), a, async (q) => {
          const [own] = await q.query<{ txid: string; slot: number }>(
            `select ${OWN_TX}::text as txid, ${SLOT}::int as slot`,
          );
          const txid = BigInt(own?.txid ?? '0');
          const slot = own?.slot ?? 0;
          const forged = (tenantId: string, tx: bigint, s: number) =>
            attempt(q, INSERT, [tenantId, tx.toString(), s]);
          return {
            otherTenant: await forged(newTenantId(), txid, slot),
            earlierTx: await forged(a, txid - 1n, slot),
            laterTx: await forged(a, txid + 1n, slot),
            zeroTx: await forged(a, 0n, slot),
            otherSlot: await forged(a, txid, (slot + 1) % 4),
            own: await forged(a, txid, slot),
            otherTenantByDefaults: await attempt(
              q,
              'insert into feed.ticks (tenant_id) values ($1::uuid)',
              [newTenantId()],
            ),
          };
        });
        expect(got, db.id).toEqual({
          otherTenant: DENIED,
          earlierTx: DENIED,
          laterTx: DENIED,
          zeroTx: DENIED,
          otherSlot: DENIED,
          own: 1,
          otherTenantByDefaults: DENIED,
        });
        // With no tenant set, no tick at all.
        const none = await inTx(conn(role, db), null, (q) =>
          attempt(q, 'insert into feed.ticks (tenant_id) values ($1::uuid)', [a]),
        );
        expect(none, db.id).toBe(DENIED);
      }
    },
  );

  it('does not see a change-log row of tenant A with tenant B set', async () => {
    for (const db of DBS) {
      const a = tenant();
      const b = tenant();
      const id = newId();
      await inTx(
        conn('migrator', db),
        a,
        (q) => q.query(recordRow, [a, id, newId(), newId()]),
        true,
      );
      const seen = async (t: string | null) =>
        inTx(conn('client', db), t, (q) =>
          reading(q, `select 1 from tenant.change_log where id = '${id}'`),
        );
      expect([await seen(a), await seen(b), await seen(null)], db.id).toEqual([1, 0, 0]);
    }
  });
});

describe('schema feed_part and the other roles (tenancy §1.9)', () => {
  it('no app role holds a privilege on schema feed_part or on one of its parts', async () => {
    for (const db of DBS) {
      const held = await conn('migrator', db).run((q) =>
        q.query<{ role: string; what: string }>(
          `select r.role, x.what
             from unnest(array['erp_client', 'erp_admin', 'erp_dispatch']) as r(role)
             cross join lateral (
               select 'schema feed_part' as what where has_schema_privilege(r.role, 'feed_part', 'usage, create')
               union all
               select c.relname::text from pg_class c
                where c.relnamespace = 'feed_part'::regnamespace and c.relkind in ('r', 'p')
                  and has_table_privilege(r.role, c.oid,
                        'select, insert, update, delete, truncate, references, trigger')
               union all
               select 'schema feed' where r.role = 'erp_dispatch'
                  and has_schema_privilege(r.role, 'feed', 'usage, create')
             ) x
            order by 1, 2`,
        ),
      );
      expect(held, db.id).toEqual([]);
    }
  });
});

describe('the parts of the ring (design 2.4)', () => {
  const PARTS = `
    select c.relname::text as name, n.nspname::text as schema, pc.relname::text as parent,
           pg_get_expr(c.relpartbound, c.oid) as bound,
           c.relrowsecurity and c.relforcerowsecurity as secured,
           coalesce((select json_agg(json_build_object('name', p.polname, 'cmd', p.polcmd,
                       'permissive', p.polpermissive, 'roles', p.polroles::oid[]::text,
                       'using', pg_get_expr(p.polqual, p.polrelid),
                       'check', pg_get_expr(p.polwithcheck, p.polrelid)))
                       from pg_policy p where p.polrelid = c.oid), '[]'::json)::text as policies
      from pg_inherits i
      join pg_class c on c.oid = i.inhrelid
      join pg_namespace n on n.oid = c.relnamespace
      join pg_class pc on pc.oid = i.inhparent
     where i.inhparent in ('tenant.change_log'::regclass, 'feed.ticks'::regclass)
       and c.relkind in ('r', 'p')
     order by pc.relname, c.relname`;
  type Part = {
    name: string;
    schema: string;
    parent: string;
    bound: string;
    secured: boolean;
    policies: string;
  };

  it('are 16 protected change-log parts and 4 tick parts, all in feed_part', async () => {
    for (const db of DBS) {
      const parts = await conn('migrator', db).run((q) => q.query<Part>(PARTS));
      const log = parts.filter((p) => p.parent === 'change_log');
      const ticks = parts.filter((p) => p.parent === 'ticks');
      expect(
        log.map((p) => [p.schema, p.name, p.bound]),
        db.id,
      ).toEqual(
        range(16).map((n) => ['feed_part', `change_log_s${pad(n)}`, `FOR VALUES IN ('${n}')`]),
      );
      expect(
        ticks.map((p) => [p.schema, p.name, p.bound]),
        db.id,
      ).toEqual(range(4).map((n) => ['feed_part', `ticks_s${n}`, `FOR VALUES IN ('${n}')`]));
      for (const p of log) {
        const [policy, ...more] = JSON.parse(p.policies) as Record<string, unknown>[];
        expect(p.secured, `${db.id}: ${p.name} forced row-level security`).toBe(true);
        expect(more, `${db.id}: ${p.name} one policy`).toEqual([]);
        expect(
          {
            name: policy?.name,
            cmd: policy?.cmd,
            roles: policy?.roles,
            using: plain(policy?.using),
            check: plain(policy?.check),
          },
          `${db.id}: ${p.name}`,
        ).toEqual({
          name: 'tenant_isolation',
          cmd: '*',
          roles: '{0}',
          using: plain(POLICY),
          check: plain(POLICY),
        });
      }
    }
  });

  it('feed.expire() as erp_client keeps today and the 13 days before, empties the two slots ahead, and changes nothing when called again', async () => {
    const began = performance.now();
    for (const db of DBS) {
      const t = tenant();
      // One change-log row in every slot and one tick in every part, as the migrator (the ticks
      // straight into the parts: the guard of feed.ticks takes only this hour's slot).
      await inTx(
        conn('migrator', db),
        t,
        async (q) => {
          const ids = range(16).map(() => newId());
          await q.query(
            `insert into tenant.change_log (tenant_id, slot, id, type_id, record_id, kind)
             select $1::uuid, s.n - 1, s.id, s.id, s.id, 'created'
               from unnest($2::uuid[]) with ordinality as s(id, n)`,
            [t, ids],
          );
          for (const n of range(4)) {
            await q.query(
              `insert into feed_part.ticks_s${n} (slot, txid, tenant_id)
               values (${n}, $1::bigint, $2::uuid)`,
              [String(2 ** 50 + Math.floor(Math.random() * 2 ** 40)), t],
            );
          }
        },
        true,
      );
      const got = await inTx(
        conn('client', db),
        t,
        async (q) => {
          const [now] = await q.query<{ d: number; h: number }>(
            `select (extract(epoch from now())::bigint / 86400 % 16)::int as d,
                    (extract(epoch from now())::bigint / 3600 % 4)::int as h`,
          );
          // This tenant's rows per slot of both tables, and the storage of every part (a truncate
          // gives a part a new file): one statement, so the locks below are held for a few
          // round trips only, which every other file's `feed.expire()` waits for.
          const counts = (table: string, size: number) =>
            `(select json_agg(coalesce(c.n, 0) order by s.slot)
                from generate_series(0, ${size - 1}) as s(slot)
                left join (select slot::int as slot, count(*)::int as n from ${table}
                            where tenant_id = $1::uuid group by slot) c on c.slot = s.slot)`;
          const state = async () => {
            const [row] = await q.query<{
              log: number[];
              ticks: number[];
              files: { name: string; file: string }[];
            }>(
              `select ${counts('tenant.change_log', 16)} as log, ${counts('feed.ticks', 4)} as ticks,
                      (select json_agg(json_build_object('name', c.relname::text,
                                'file', pg_relation_filenode(c.oid)::text) order by c.relname::text)
                         from pg_class c join pg_namespace n on n.oid = c.relnamespace
                        where n.nspname = 'feed_part' and c.relkind = 'r') as files`,
              [t],
            );
            if (!row) throw new Error('no state');
            return { rows: { log: row.log, ticks: row.ticks }, files: row.files };
          };
          // The first read locks every part for the rest of the transaction: from here no other
          // file's `feed.expire()` can empty one, so a part ahead that still holds this tenant's
          // row is truncated by this transaction's own call (its file changes). Before it, any
          // file may already have emptied the two slots ahead (T06A tests, rule 2).
          // While a copy of the database is made, this call cannot lock a part (feed-lock.ts): the
          // try is undone, its own locks with it, and both the read and the call are made again.
          const [stateBefore, stateFirst] = await pastFeedReaders(async () => {
            await q.query('savepoint turn');
            try {
              const read = await state();
              await q.query('select feed.expire()');
              return [read, await state()] as const;
            } catch (e) {
              await q.query('rollback to savepoint turn');
              throw e;
            }
          }, began);
          await q.query('select feed.expire()');
          const stateSecond = await state();
          const { rows: before, files: filesBefore } = stateBefore;
          const { rows: first, files: filesFirst } = stateFirst;
          const { rows: second, files: filesSecond } = stateSecond;
          return {
            d: now?.d ?? -1,
            h: now?.h ?? -1,
            before,
            first,
            second,
            filesBefore,
            filesFirst,
            filesSecond,
          };
        },
        true,
      );
      const ahead = (x: number, size: number) => [(x + 1) % size, (x + 2) % size];
      const logAhead = ahead(got.d, 16);
      const ticksAhead = ahead(got.h, 4);
      // The slots that are not ahead hold the seeded row; a slot ahead holds it unless another
      // file's expiry ran between the seeding and this transaction.
      const notAhead = (counts: number[], aheadOf: number[]) =>
        counts.filter((_, s) => !aheadOf.includes(s));
      expect(notAhead(got.before.log, logAhead), db.id).toEqual(range(14).map(() => 1));
      expect(notAhead(got.before.ticks, ticksAhead), db.id).toEqual([1, 1]);
      expect(Math.max(...got.before.log, ...got.before.ticks), db.id).toBe(1);
      // The first call truncated every part ahead that still held the row (its file changed),
      // and no part that is not ahead. A part ahead without this tenant's row may hold another's.
      const fileBefore = new Map(got.filesBefore.map((f) => [f.name, f.file]));
      const wrong = got.filesFirst.flatMap((f) => {
        const log = /^change_log_s(\d\d)$/.exec(f.name);
        const s = Number(log?.[1] ?? /^ticks_s(\d)$/.exec(f.name)?.[1] ?? -1);
        const isAhead = (log ? logAhead : ticksAhead).includes(s);
        const held = (log ? got.before.log : got.before.ticks)[s] ?? 0;
        const changed = f.file !== fileBefore.get(f.name);
        if (!isAhead && changed) return [`${f.name} truncated`];
        if (isAhead && held > 0 && !changed) return [`${f.name} not truncated`];
        return [];
      });
      expect(wrong, `${db.id}: the parts the first call truncated`).toEqual([]);
      expect(
        got.filesBefore.map((f) => f.name),
        db.id,
      ).toEqual(got.filesFirst.map((f) => f.name));
      expect(got.first, db.id).toEqual({
        log: range(16).map((s) => (ahead(got.d, 16).includes(s) ? 0 : 1)),
        ticks: range(4).map((s) => (ahead(got.h, 4).includes(s) ? 0 : 1)),
      });
      expect(got.second, `${db.id}: the second call`).toEqual(got.first);
      expect(got.filesFirst.length, db.id).toBe(20);
      expect(got.filesSecond, `${db.id}: the second call truncates nothing`).toEqual(
        got.filesFirst,
      );
    }
  });
});
