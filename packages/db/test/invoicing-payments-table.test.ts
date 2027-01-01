// Payments of invoices (T15IS02b, docs/design/part-15.md 3.3, tenant migration 1520), as the app
// roles inside a tenant context: the defaults, one case per check, and what its two triggers hold: a
// payment is added and voided once, never changed or deleted, and never dated in a locked period.
// Then the owner functions of a purge and of a tenant restore. Every case builds its own tenant;
// most run in a transaction that is rolled back. The table-driven suites (K1, the restore manifest)
// read the table from the catalog and cover the rest.
import { getTableConfig } from 'drizzle-orm/pg-core';
import { afterAll, describe, expect, it } from 'vitest';
import type { DbRole, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { invoicingPayments } from '../src/schema/tenant.ts';
import { newTenantId, pollUntil, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { DENIED, insertSql, inTenant } from './contract/support.ts';
import {
  type Column,
  codeOf,
  columnsOf,
  documentWrite,
  lockPeriod,
  must,
  newEntity,
  OK,
  otherValue,
  outcome,
  put,
  putOutcome,
  setTenant,
} from './documents/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const NOT_NULL = '23502';
const UNIQUE = '23505';
const CHANGE = 'PAYMENT_CHANGE';
const LOCKED = 'PERIOD_LOCKED';
const TABLE = 'invoicing_payments';
const T = `tenant.${TABLE}`;
/** The only columns an update may change, all of them by the one void. */
const VOID_COLUMNS = ['voided_at', 'voided_by', 'void_reason'];
const VOID = `voided_at = now(), void_reason = 'Entered twice'`;
const ROLES = ['client', 'admin'] as const;

/** The factory's row for `tenant` as a payment of `entity`, with `over` on top. */
const rowOf = (tenant: string, entity: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[TABLE];
  if (make === undefined) throw new Error(`no row factory for ${TABLE}`);
  return { ...make(tenant).row, legal_entity_id: entity, ...over };
};
const voidOf = (id: string) => `update ${T} set ${VOID} where id = '${id}'`;
const reopen = (c: SqlRunner, day: string) =>
  must(c, `update tenant.period_locks set locked_through = $1::date, version = version + 1`, [day]);
/** The rows the transaction sees, as the database writes them, by id. */
const seen = async (c: SqlRunner): Promise<string> => {
  const [r] = await c.query<{ rows: string }>(
    `select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]')::text as rows from ${T} t`,
  );
  return String(r?.rows);
};

const BAD: [string, JsonObject, string][] = [
  ['amount 0', { amount: 0 }, 'amount_check'],
  ['a lower-case currency', { currency: 'sek' }, 'currency_check'],
  ['a currency of two letters', { currency: 'SE' }, 'currency_check'],
  ['a currency of four letters', { currency: 'SEKK' }, 'currency_check'],
  ['an unknown method', { method: 'cheque' }, 'method_check'],
  ['an empty method', { method: '' }, 'method_check'],
  ['a method in capitals', { method: 'Bank' }, 'method_check'],
  ['a reference of 501 characters', { reference: 'x'.repeat(501) }, 'reference_length'],
  ['a note of 501 characters', { note: 'x'.repeat(501) }, 'note_length'],
  [
    'a void reason of 501 characters',
    { voided_at: '2026-03-16T10:00:00Z', void_reason: 'x'.repeat(501) },
    'void_reason_length',
  ],
  ['a void without a reason', { voided_at: '2026-03-16T10:00:00Z' }, 'void_check'],
  ['a void reason without a void', { void_reason: 'Entered twice' }, 'void_check'],
  ['a person who voided without a void', { voided_by: newId() }, 'void_check'],
];

/** Tenants with committed rows. */
const made: string[] = [];
afterAll(async () => {
  for (const tenant of made) await purgeTenant(tenant);
});

for (const db of tenantDatabases()) {
  interface World {
    c: SqlRunner;
    tenant: string;
    entity: string;
  }
  /** A new tenant with a legal entity, in a transaction that is rolled back. */
  const as = (role: DbRole, fn: (w: World) => Promise<void>): Promise<void> => {
    const tenant = newTenantId();
    return inTenant(role, db.target, tenant, async (c) =>
      fn({ c, tenant, entity: await newEntity(c, tenant) }),
    );
  };
  /** A payment that must be accepted; its id. */
  const pay = async (w: World, over: JsonObject = {}): Promise<string> => {
    const row = rowOf(w.tenant, w.entity, over);
    await put(w.c, TABLE, row);
    return String(row.id);
  };

  describe(`tenant.invoicing_payments: its form (${db.id})`, () => {
    it('has the defaults of design 3.3', () =>
      as('client', async (w) => {
        const row = rowOf(w.tenant, w.entity);
        expect(Object.keys(row).sort()).toEqual(
          ['tenant_id', 'id', 'document_id', 'legal_entity_id', 'paid_on', 'amount']
            .concat(['currency', 'method'])
            .sort(),
        );
        await put(w.c, TABLE, row);
        const [got] = await w.c.query<Record<string, unknown>>(
          `select to_jsonb(t) - 'created_at' as row, created_at = now() as fresh from ${T} t`,
        );
        expect(got).toEqual({
          row: {
            ...row,
            reference: '',
            note: '',
            voided_at: null,
            voided_by: null,
            void_reason: '',
            created_by: null,
          },
          fresh: true,
        });
      }));

    it('accepts the edges of each check', () =>
      as('client', async (w) => {
        for (const over of [
          { amount: 1, method: 'bank' },
          { amount: -1, method: 'card' },
          { amount: '9223372036854775807', method: 'cash', currency: 'JPY' },
          { method: 'other', reference: 'å'.repeat(500), note: 'å'.repeat(500) },
          { created_by: newId() },
        ]) {
          expect(await putOutcome(w.c, TABLE, rowOf(w.tenant, w.entity, over))).toBe(OK);
        }
        const id = await pay(w);
        const reason = `update ${T} set voided_at = now(), void_reason = $2 where id = $1::uuid`;
        expect(await outcome(w.c, reason, [id, 'å'.repeat(501)])).toBe(CHECK);
        expect(await outcome(w.c, reason, [id, 'å'.repeat(500)])).toBe(OK);
      }));

    it.each(BAD)('refuses %s', (_name, over, constraint) =>
      as('client', async (w) => {
        const row = rowOf(w.tenant, w.entity, over);
        expect(await putOutcome(w.c, TABLE, row)).toBe(CHECK);
        // The check that refuses is the one of this rule, not another one by accident.
        const { text, params } = insertSql(TABLE, row);
        await expect(w.c.query(text, params)).rejects.toMatchObject({
          constraint_name: `${TABLE}_${constraint}`,
        });
      }),
    );

    it('refuses a missing value and a second payment with the same id', () =>
      as('client', async (w) => {
        const required = ['document_id', 'amount', 'currency', 'method', 'reference', 'note'];
        for (const column of [...required, 'void_reason', 'created_at']) {
          const row = rowOf(w.tenant, w.entity, { [column]: null });
          expect(await putOutcome(w.c, TABLE, row), column).toBe(NOT_NULL);
        }
        // Without a day or an entity no period can be open: the guard answers first.
        for (const column of ['paid_on', 'legal_entity_id']) {
          const row = rowOf(w.tenant, w.entity, { [column]: null });
          expect(await putOutcome(w.c, TABLE, row), column).toBe(LOCKED);
        }
        const id = await pay(w);
        expect(await putOutcome(w.c, TABLE, rowOf(w.tenant, w.entity, { id }))).toBe(UNIQUE);
      }));

    it('the Drizzle table names the columns, the checks, the key and the index of the catalog', () =>
      as('client', async ({ c }) => {
        const table = getTableConfig(invoicingPayments);
        const columns = await c.query<{ name: string; required: boolean }>(
          `select attname::text as name, attnotnull as required from pg_attribute
            where attrelid = $1::regclass and attnum > 0 and not attisdropped order by attnum`,
          [T],
        );
        expect(table.columns.map((x) => ({ name: x.name, required: x.notNull }))).toEqual(
          columns.map((x) => ({ ...x })),
        );
        const checks = await c.query<{ name: string }>(
          `select conname::text as name from pg_constraint
            where conrelid = $1::regclass and contype = 'c' order by conname`,
          [T],
        );
        expect(table.checks.map((x) => x.name).sort()).toEqual(checks.map((x) => x.name).sort());
        const indexes = await c.query<{ def: string }>(
          `select regexp_replace(indexdef, '^.* INDEX ', '') as def from pg_indexes
            where schemaname = 'tenant' and tablename = $1 order by indexname`,
          [TABLE],
        );
        expect(indexes.map((x) => x.def)).toEqual([
          `${TABLE}_document_idx ON ${T} USING btree (tenant_id, document_id)`,
          `${TABLE}_pkey ON ${T} USING btree (tenant_id, id)`,
        ]);
        expect(table.indexes.map((x) => x.config.name)).toEqual([`${TABLE}_document_idx`]);
        const [k] = table.primaryKeys;
        expect(k?.columns.map((x) => x.name)).toEqual(['tenant_id', 'id']);
      }));

    // Whole, so that a check that takes more than design 3.3 is seen (a fifth method), and a foreign
    // key too: what it cascades is written by the owner, which passes the guards.
    it('has these constraints and no other: no foreign key', () =>
      as('client', async ({ c }) => {
        const constraints = await c.query<{ name: string; def: string }>(
          `select conname::text as name, pg_get_constraintdef(oid) as def from pg_constraint
            where conrelid = $1::regclass or confrelid = $1::regclass`,
          [T],
        );
        expect(Object.fromEntries(constraints.map((x) => [x.name, x.def]))).toEqual({
          [`${TABLE}_pkey`]: 'PRIMARY KEY (tenant_id, id)',
          [`${TABLE}_amount_check`]: 'CHECK ((amount <> 0))',
          [`${TABLE}_currency_check`]: "CHECK ((currency ~ '^[A-Z]{3}$'::text))",
          [`${TABLE}_method_check`]:
            "CHECK ((method = ANY (ARRAY['bank'::text, 'card'::text, 'cash'::text, 'other'::text])))",
          [`${TABLE}_reference_length`]: 'CHECK ((char_length(reference) <= 500))',
          [`${TABLE}_note_length`]: 'CHECK ((char_length(note) <= 500))',
          [`${TABLE}_void_reason_length`]: 'CHECK ((char_length(void_reason) <= 500))',
          [`${TABLE}_void_check`]:
            "CHECK ((((voided_at IS NULL) = (void_reason = ''::text)) AND ((voided_by IS NULL) OR (voided_at IS NOT NULL))))",
        });
      }));

    it('has its two guards, and the function of the first runs as the caller with a fixed path', () =>
      as('client', async ({ c }) => {
        const triggers = await c.query<{ def: string; on: string }>(
          `select regexp_replace(pg_get_triggerdef(t.oid), '^CREATE TRIGGER ', '') as def,
                  t.tgenabled::text as on
             from pg_trigger t where t.tgrelid = $1::regclass and not t.tgisinternal
            order by t.tgname`,
          [T],
        );
        const each = `${T} FOR EACH ROW EXECUTE FUNCTION tenant_fn`;
        expect(triggers.map((t) => ({ ...t }))).toEqual([
          {
            def: `${TABLE}_change BEFORE UPDATE ON ${each}.invoicing_payment_change()`,
            on: 'O',
          },
          {
            def: `${TABLE}_period BEFORE INSERT OR UPDATE ON ${each}.period_guard('sales', 'paid_on', 'legal_entity_id')`,
            on: 'O',
          },
        ]);
        const [fn] = await c.query<Record<string, unknown>>(
          `select p.prosecdef as definer, p.proconfig as config,
                  pg_get_userbyid(p.proowner)::text as owner
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'tenant_fn' and p.proname = 'invoicing_payment_change'`,
        );
        expect(fn).toEqual({
          definer: false,
          config: ['search_path=pg_catalog, pg_temp', 'extra_float_digits=1'],
          owner: 'erp_migrator',
        });
      }));
  });

  describe(`tenant.invoicing_payments: added and voided, never changed (${db.id})`, () => {
    /** What changing one column alone answers: read from the catalog, so a later column counts. */
    const alone = ({ name }: Column) =>
      name === 'tenant_id' ? DENIED : VOID_COLUMNS.includes(name) ? CHECK : CHANGE;

    it.each(ROLES)('erp_%s changes no column, alone or together with a void', (role) =>
      as(role, async (w) => {
        const { c } = w;
        const id = await pay(w, { reference: 'OCR 1', created_by: newId() });
        const before = await seen(c);
        const columns = await columnsOf(c, TABLE);
        expect(columns.length).toBeGreaterThanOrEqual(15);
        // The setting of the system's own document writes changes nothing here.
        for (const setting of [false, true]) {
          await documentWrite(c, setting);
          for (const column of columns) {
            const change = `"${column.name}" = ${otherValue(column)}`;
            const say = `${column.name}, setting ${setting}`;
            const text = `update ${T} set ${change} where id = '${id}'`;
            expect(await outcome(c, text), say).toBe(alone(column));
            if (VOID_COLUMNS.includes(column.name)) continue;
            const both = `update ${T} set ${VOID}, ${change} where id = '${id}'`;
            expect(await outcome(c, both), `${say}, with a void`).toBe(alone(column));
          }
        }
        expect(await seen(c)).toBe(before);
      }),
    );

    it.each(ROLES)('erp_%s voids a payment once: no un-void, no second void', (role) =>
      as(role, async (w) => {
        const { c } = w;
        await documentWrite(c, true);
        for (const by of [null, newId()]) {
          const id = await pay(w);
          const text = `update ${T} set voided_at = now(), voided_by = $2::uuid,
            void_reason = 'Entered twice' where id = $1::uuid`;
          expect(await outcome(c, text, [id, by])).toBe(OK);
          const voided = await seen(c);
          const [row] = await c.query<Record<string, unknown>>(
            `select voided_at = now() as now, voided_by, void_reason, amount::int as amount
               from ${T} where id = $1::uuid`,
            [id],
          );
          expect({ ...row }).toEqual({
            now: true,
            voided_by: by,
            void_reason: 'Entered twice',
            amount: 12_500,
          });
          for (const change of [
            `voided_at = null, voided_by = null, void_reason = ''`,
            `voided_at = null`,
            // The same void again writes the same values and is refused all the same.
            VOID,
            `voided_at = now() + interval '1 day'`,
            `voided_by = '${newId()}'`,
            `void_reason = 'Another reason'`,
            `note = 'x'`,
          ]) {
            const again = `update ${T} set ${change} where id = '${id}'`;
            expect(await outcome(c, again), change).toBe(CHANGE);
          }
          expect(await seen(c)).toBe(voided);
        }
      }),
    );

    it('an upsert and a merge are held like an update', () =>
      as('client', async (w) => {
        const row = rowOf(w.tenant, w.entity);
        await put(w.c, TABLE, row);
        const { text, params } = insertSql(TABLE, row);
        const upsert = `${text} on conflict (tenant_id, id) do update set`;
        expect(await outcome(w.c, `${upsert} amount = 1`, params)).toBe(CHANGE);
        // On its own key: PostgreSQL refuses a merge that also matches another tenant's row.
        const own = `t.tenant_id = '${w.tenant}' and t.id = '${row.id}'`;
        const merge = `merge into ${T} t using (select 1) s on ${own} when matched then`;
        expect(await outcome(w.c, `${merge} update set paid_on = '2026-04-01'`)).toBe(CHANGE);
        expect(await outcome(w.c, `${merge} delete`)).toBe(DENIED);
      }));

    it.each(ROLES)('erp_%s deletes no payment, voided or not', (role) =>
      as(role, async (w) => {
        await pay(w);
        const id = await pay(w);
        await must(w.c, voidOf(id));
        for (const text of [`delete from ${T}`, `truncate ${T}`]) {
          expect(await outcome(w.c, text), text).toBe(DENIED);
        }
        expect(JSON.parse(await seen(w.c))).toHaveLength(2);
      }),
    );

    it('of two voids at the same time the second is refused', async () => {
      const tenant = newTenantId();
      made.push(tenant);
      const id = await inTenant(
        'client',
        db.target,
        tenant,
        async (c) => pay({ c, tenant, entity: await newEntity(c, tenant) }),
        true,
      );
      let second: Promise<string> | undefined;
      await inTenant(
        'client',
        db.target,
        tenant,
        async (c) => {
          await must(c, voidOf(id));
          second = inTenant(
            'client',
            db.target,
            tenant,
            (other) => outcome(other, voidOf(id)),
            true,
          ).catch(codeOf);
          await pollUntil(async () => {
            const [row] = await c.query<{ n: number }>(
              // Not pg_stat_activity: a transaction reads that once and keeps what it saw.
              `select count(*)::int as n from pg_locks
                where not granted and pg_backend_pid() = any (pg_blocking_pids(pid))`,
            );
            return Number(row?.n) > 0;
          });
        },
        true,
      );
      expect(await second).toBe(CHANGE);
    });
  });

  describe(`tenant.invoicing_payments: locked periods (${db.id})`, () => {
    it.each(ROLES)('erp_%s adds and voids no payment of a locked day until it is open', (role) =>
      as(role, async (w) => {
        const { c, tenant, entity } = w;
        const add = (paid_on: string, over: JsonObject = {}) =>
          putOutcome(c, TABLE, rowOf(tenant, entity, { paid_on, ...over }));
        await documentWrite(c, true);
        for (const area of ['sales', 'all']) {
          const early = await pay(w, { paid_on: '2026-02-28' });
          const late = await pay(w, { paid_on: '2026-03-01' });
          await lockPeriod(c, tenant, entity, '2026-02-28', area);
          expect(await add('2026-02-28'), area).toBe(LOCKED);
          expect(await add('2026-01-01', { amount: -500 }), area).toBe(LOCKED);
          expect(await add('2026-03-01'), area).toBe(OK);
          expect(await outcome(c, voidOf(early)), area).toBe(LOCKED);
          expect(await outcome(c, voidOf(late)), area).toBe(OK);
          // A payment is not moved out of the locked days either, and a change says so first.
          const move = `update ${T} set paid_on = '2026-03-02' where id = '${early}'`;
          expect(await outcome(c, move), area).toBe(CHANGE);
          await reopen(c, '2026-02-27');
          expect(await add('2026-02-28'), area).toBe(OK);
          expect(await outcome(c, voidOf(early)), area).toBe(OK);
          expect(await add('2026-02-27'), area).toBe(LOCKED);
          await reopen(c, '2025-12-31');
        }
      }),
    );

    it('the lock of another area or of another entity holds no payment', () =>
      as('client', async (w) => {
        await lockPeriod(w.c, w.tenant, w.entity, '2026-12-31', 'purchases');
        await lockPeriod(w.c, w.tenant, await newEntity(w.c, w.tenant), '2026-12-31', 'all');
        await must(w.c, voidOf(await pay(w)));
      }));

    it('a payment of an entity the tenant does not have is refused', () =>
      as('client', async (w) => {
        expect(await putOutcome(w.c, TABLE, rowOf(w.tenant, newId()))).toBe(LOCKED);
      }));
  });

  describe(`tenant.invoicing_payments: two tenants (${db.id})`, () => {
    it("tenant A neither reads, changes nor voids B's payment, and adds none for B", () =>
      as('client', async (b) => {
        const { c } = b;
        const id = await pay(b);
        const before = await seen(c);
        const a = newTenantId();
        await setTenant(c, a);
        const entity = await newEntity(c, a);
        expect(await seen(c)).toBe('[]');
        const reached = await c.query(`${voidOf(id)} returning id`);
        expect(reached).toEqual([]);
        expect(await c.query(`update ${T} set amount = 1 returning id`)).toEqual([]);
        expect(await putOutcome(c, TABLE, rowOf(b.tenant, b.entity))).toBe(DENIED);
        // An entity of B is none of A, and A hands no payment of its own to B.
        expect(await putOutcome(c, TABLE, rowOf(a, b.entity))).toBe(LOCKED);
        await pay({ c, tenant: a, entity });
        const give = `update ${T} set tenant_id = $1::uuid, legal_entity_id = $2::uuid`;
        expect(await outcome(c, give, [b.tenant, b.entity])).toBe(DENIED);
        await setTenant(c, b.tenant);
        expect(await seen(c)).toBe(before);
      }));

    it('a lock of B does not hold A, also when both have an entity with the same id', () =>
      as('client', async (b) => {
        const { c, entity } = b;
        await lockPeriod(c, b.tenant, entity, '2026-12-31', 'all');
        expect(await putOutcome(c, TABLE, rowOf(b.tenant, entity))).toBe(LOCKED);
        const a = newTenantId();
        await setTenant(c, a);
        await put(c, 'legal_entities', {
          ...(tenantRows.legal_entities?.(a).row as JsonObject),
          id: entity,
        });
        await must(c, voidOf(await pay({ c, tenant: a, entity })));
      }));
  });

  describe(`tenant.invoicing_payments: a purge and a restore (${db.id})`, () => {
    /** Every payment of the tenant, read by the owner. */
    const rowsOf = (tenant: string) => inTenant('migrator', db.target, tenant, seen);

    it('tenant_fn.restore_swap compares payments and never writes them, purge_tenant removes them', async () => {
      const tenant = newTenantId();
      made.push(tenant);
      const ids = await inTenant(
        'client',
        db.target,
        tenant,
        async (c) => {
          const w = { c, tenant, entity: await newEntity(c, tenant) };
          const over = { reference: 'OCR 1', note: 'First part', created_by: newId() };
          const kept = await pay(w, over);
          const voided = await pay(w, { amount: -500 });
          await must(c, voidOf(voided));
          await lockPeriod(c, tenant, w.entity, '2026-12-31', 'sales');
          return { kept, voided };
        },
        true,
      );
      const before = await rowsOf(tenant);
      expect(JSON.parse(before)).toHaveLength(2);
      /** What the client role is refused on the rows, then what it still may: nothing. */
      const attacks = () =>
        inTenant('client', db.target, tenant, async (c) => [
          await outcome(c, `update ${T} set amount = 1 where id = $1::uuid`, [ids.kept]),
          await outcome(c, voidOf(ids.kept)),
          await outcome(c, voidOf(ids.voided)),
          await outcome(c, `delete from ${T}`),
        ]);
      const refused = [CHANGE, LOCKED, CHANGE, DENIED];
      expect(await attacks()).toEqual(refused);

      // Damaged as only the owner can: one changed, one gone.
      await inTenant(
        'migrator',
        db.target,
        tenant,
        async (c) => {
          await must(c, `update ${T} set amount = 1 where id = $1::uuid`, [ids.kept]);
          await must(c, `delete from ${T} where id = $1::uuid`, [ids.voided]);
        },
        true,
      );
      const damaged = await rowsOf(tenant);
      expect(damaged).not.toBe(before);
      /** The rows of `before` staged and swapped in, as a restore does it; everything in one transaction. */
      const swap = () =>
        withConn('admin', db.target, async (c) => {
          const run = newId();
          const columns = (await columnsOf(c, TABLE)).map((x) => x.name);
          await c.query('begin');
          try {
            await c.query(
              `select tenant_fn.restore_stage_put($1::uuid, $2::uuid, $3, 0, $4::text[], $5::jsonb)`,
              [tenant, run, TABLE, columns, before],
            );
            const [r] = await c.query<{ r: JsonObject }>(
              `select tenant_fn.restore_swap($1::uuid, $2::uuid, $3::text[], '{}'::jsonb) as r`,
              [tenant, run, [TABLE]],
            );
            await c.query('commit');
            return r?.r;
          } catch (error) {
            await c.query('rollback');
            throw error;
          }
        });
      // Kept money rows are compared, never written: other rows than those of the snapshot refuse it.
      await expect(swap()).rejects.toThrow(`changed_since:${TABLE}`);
      expect(await rowsOf(tenant)).toBe(damaged);

      // The owner puts the rows right; then the swap goes on and leaves them alone.
      await inTenant(
        'migrator',
        db.target,
        tenant,
        async (c) => {
          await must(c, `delete from ${T}`);
          await must(
            c,
            `insert into ${T} select * from jsonb_populate_recordset(null::${T}, $1::text::jsonb)`,
            [before],
          );
        },
        true,
      );
      expect(await rowsOf(tenant)).toBe(before);
      expect(await swap()).toEqual({ [TABLE]: { deleted: 0, inserted: 0 } });
      expect(await rowsOf(tenant)).toBe(before);
      expect(await attacks()).toEqual(refused);

      await purgeTenant(tenant);
      expect(await rowsOf(tenant)).toBe('[]');
    });
  });
}
