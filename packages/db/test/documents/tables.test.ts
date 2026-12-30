// The invoice tables and `tenant.document_renders` (migrations 1512 and 1513,
// docs/design/part-15.md 3.2) on the shared test databases: their form, their checks, the
// arguments of their guards, and what a purge and a restore do with posted documents. What the
// guards refuse is guards.test.ts; the cross-tenant proof is the table-driven isolation suite (K1).
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import {
  documentRenders,
  rtInvoice,
  rtInvoiceLine,
  rtInvoiceTax,
} from '../../src/schema/tenant.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../../src/testing.ts';
import { DENIED, insertSql, inTenant } from '../contract/support.ts';
import { tenantRows } from '../tenant-rows.ts';
import {
  closedInvoice,
  columnsOf,
  documentWrite,
  draftInvoice,
  guardArgs,
  type InvoiceIds,
  lockPeriod,
  must,
  newEntity,
  OK,
  outcome,
  postOutcome,
  put,
  putOutcome,
} from './support.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const INVOICE_TABLES = ['rt_invoice', 'rt_invoice_line', 'rt_invoice_tax'] as const;
const TABLES = [...INVOICE_TABLES, 'document_renders'] as const;
const DESCRIBED: Record<string, PgTable> = {
  rt_invoice: rtInvoice,
  rt_invoice_line: rtInvoiceLine,
  rt_invoice_tax: rtInvoiceTax,
  document_renders: documentRenders,
};

const MONEY: Record<string, string[]> = {
  rt_invoice: [
    ...['net_total', 'tax_total', 'total', 'net_total_base', 'tax_total_base', 'total_base'],
    ...['paid_amount', 'credited_amount', 'open_amount'],
  ],
  rt_invoice_line: ['unit_price', 'net_amount', 'net_base'],
  rt_invoice_tax: ['taxable', 'tax', 'taxable_base', 'tax_base'],
};
const withCurrency = (columns: string[]) => columns.flatMap((c) => [c, `${c}_currency`]);
/** The system and the operational columns of design 3.2; a later migration may add some. */
const OPERATIONAL = [
  'status',
  ...withCurrency(['paid_amount', 'credited_amount', 'open_amount']),
  ...['payment_state', 'render_state', 'delivery_state', 'tax_state', 'tax_transaction_ref'],
];
const SYSTEM: Record<string, string[]> = {
  rt_invoice: [
    ...['kind', 'number', 'credits_id', 'posted_at', 'posted_by', 'exchange_rate'],
    ...['seller_name', 'seller_vat_number', 'seller_registration_number', 'seller_country'],
    ...['seller_peppol_id', 'payment_account', 'payment_reference', 'seller_address'],
    ...['tax_calculation_ref', 'tax_account_ref'],
    ...withCurrency((MONEY.rt_invoice ?? []).slice(0, 6)),
    ...OPERATIONAL,
  ],
  rt_invoice_line: [
    ...withCurrency(['net_amount', 'net_base']),
    ...['tax_category', 'tax_rate', 'posted_tax_code', 'credits_line_id'],
  ],
  rt_invoice_tax: [
    ...['invoice_id', 'tax_code', 'category', 'rate', 'exemption_code', 'exemption_text'],
    ...withCurrency(MONEY.rt_invoice_tax ?? []),
    ...['line_id', 'jurisdiction_level', 'jurisdiction_region', 'jurisdiction_name'],
    ...['jurisdiction_code', 'taxability_reason'],
  ],
};
/** What a user writes: never in the argument of a trigger. */
const FREE: Record<string, string[]> = {
  rt_invoice: [
    ...['legal_entity_id', 'customer_id', 'issue_date', 'delivery_date', 'due_date', 'currency'],
    ...['buyer_reference', 'order_reference', 'note', 'buyer_name', 'buyer_vat_number'],
    ...['buyer_registration_number', 'buyer_country', 'buyer_peppol_id', 'buyer_address'],
    ...['buyer_email', 'buyer_line1', 'buyer_city', 'buyer_region', 'buyer_postal_code'],
  ],
  rt_invoice_line: [
    ...['invoice_id', 'position', 'product_id', 'description', 'quantity', 'unit', 'unit_price'],
    ...['unit_price_currency', 'discount_percent', 'tax_code', 'supply', 'service_place'],
  ],
  rt_invoice_tax: [],
};

/** The values each value check takes and some that it refuses. */
const VALUES: [table: string, column: string, good: unknown[], bad: unknown[]][] = [
  ['rt_invoice', 'kind', ['invoice', 'credit_note'], ['', 'Invoice', 'debit_note']],
  ['rt_invoice', 'status', ['draft', 'posted', 'reversed'], ['', 'Draft', 'paid']],
  ['rt_invoice', 'currency', ['SEK', 'USD', null], ['', 'sek', 'SE', 'SEKR', 'SEK\n', 'S3K']],
  ['rt_invoice', 'payment_state', ['open', 'partial', 'paid', null], ['', 'closed']],
  ['rt_invoice', 'render_state', ['pending', 'done', 'failed', null], ['', 'open']],
  ['rt_invoice', 'delivery_state', ['sending', 'sent', 'delivered', 'failed', null], ['', 'done']],
  ['rt_invoice', 'tax_state', ['none', 'waiting', 'failed'], ['', 'None', 'done']],
  [
    'rt_invoice_tax',
    'jurisdiction_level',
    ['country', 'state', 'county', 'city', 'district', null],
    ['', 'State', 'special'],
  ],
  [
    'rt_invoice_line',
    'unit',
    ['C62', 'HUR', 'DAY', 'MON', 'KGM', 'MTR', 'LTR', 'KWH', null],
    ['', 'c62', 'PCE'],
  ],
  ['rt_invoice_line', 'supply', ['goods', 'services', null], ['', 'service']],
  ['rt_invoice_line', 'service_place', ['supplier', 'customer'], ['', 'Customer', 'buyer']],
  ['document_renders', 'kind', ['pdf', 'a', 'x_1', 'a'.repeat(20)], ['', 'Pdf', '1a', '_a', 'a-b']],
  ['document_renders', 'kind', ['ubl'], ['a'.repeat(21)]],
  ['document_renders', 'bytes', [0, 9_000_000_000], [-1]],
  ...INVOICE_TABLES.map((t): [string, string, unknown[], unknown[]] => [t, 'version', [1], [0]]),
  ...INVOICE_TABLES.map((t): [string, string, unknown[], unknown[]] => [
    t,
    'extra',
    [{}, { a: 1 }],
    [[], 'x', 1],
  ]),
];
/** The two checks every typed table has under the names of `rt_sample`. */
const checkOf = (table: string, column: string) =>
  ({ version: `${table}_version_min`, extra: `${table}_extra_object` })[column] ??
  `${table}_${column}_check`;

for (const db of tenantDatabases()) {
  const as = (role: 'client' | 'admin' | 'migrator', fn: (c: SqlRunner, t: string) => unknown) => {
    const tenant = newTenantId();
    return inTenant(role, db.target, tenant, async (c) => {
      await fn(c, tenant);
    });
  };
  const factoryRow = (table: string, tenant: string, over: JsonObject = {}): JsonObject => ({
    ...(tenantRows[table]?.(tenant).row as JsonObject),
    ...over,
  });
  /** The checks of a table with the columns each reads. */
  const checksOf = (c: SqlRunner, table: string) =>
    c.query<{ name: string; columns: string[] }>(
      `select k.conname::text as name,
              array(select a.attname::text from pg_attribute a
                     where a.attrelid = k.conrelid and a.attnum = any (k.conkey)
                     order by a.attnum) as columns
         from pg_constraint k
        where k.conrelid = to_regclass('tenant.' || $1::text) and k.contype = 'c'
        order by 1`,
      [table],
    );
  /** The name of the constraint that refuses the row, or `ok`. */
  const refusedBy = async (c: SqlRunner, table: string, row: JsonObject): Promise<string> => {
    const { text, params } = insertSql(table, row);
    await c.query('savepoint checked');
    try {
      await c.query(text, params);
      await c.query('release savepoint checked');
      return OK;
    } catch (e) {
      await c.query('rollback to savepoint checked');
      const { code, constraint_name: name } = e as { code?: string; constraint_name?: string };
      return code === CHECK ? String(name) : String(code ?? e);
    }
  };

  describe(`the invoice tables (${db.id})`, () => {
    it('invoice tables: the defaults, as a user writes them', () =>
      as('client', async (c, tenant) => {
        const entity = await newEntity(c, tenant);
        const invoice = await draftInvoice(c, tenant, entity);
        const own = { tenant_id: tenant, id: newId(), type_id: newId(), invoice_id: invoice };
        await put(c, 'rt_invoice_line', own);
        await documentWrite(c, true);
        await put(c, 'rt_invoice_tax', own);
        const given = ['tenant_id', 'id', 'type_id', 'legal_entity_id', 'issue_date', 'invoice_id'];
        const both = { version: 1, extra: {} };
        const defaults: Record<string, JsonObject> = {
          rt_invoice: { ...both, kind: 'invoice', status: 'draft', tax_state: 'none' },
          rt_invoice_line: { ...both, supply: 'services', service_place: 'supplier' },
          rt_invoice_tax: both,
        };
        for (const table of INVOICE_TABLES) {
          const [row] = await c.query<{ r: JsonObject; fresh: boolean }>(
            `select jsonb_strip_nulls(to_jsonb(t) - $1::text[] - 'created_at' - 'updated_at') as r,
                    t.created_at = now() and t.updated_at = now() as fresh
               from tenant.${table} t`,
            [given],
          );
          expect(row, table).toEqual({ r: defaults[table], fresh: true });
        }
      }));

    // base-tables.test.ts compares the columns and the checks with the Drizzle description.
    it('invoice tables: the system columns are those of rt_sample, the indexes those described', () =>
      as('migrator', async (c) => {
        const layout = (table: string) =>
          c.query<{ name: string; type: string; required: boolean; value: string | null }>(
            `select a.attname::text as name, format_type(a.atttypid, a.atttypmod) as type,
                    a.attnotnull as required, pg_get_expr(d.adbin, d.adrelid) as value
               from pg_attribute a
               left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
              where a.attrelid = to_regclass('tenant.' || $1::text) and a.attnum > 0
                and not a.attisdropped
              order by a.attnum`,
            [table],
          );
        const indexes = async (table: string) => {
          const rows = await c.query<{ name: string; def: string }>(
            `select indexname::text as name, indexdef as def from pg_indexes
              where schemaname = 'tenant' and tablename = $1 order by 1`,
            [table],
          );
          return new Map(rows.map((r) => [r.name.slice(table.length + 1), r.def]));
        };
        const sample = await layout('rt_sample');
        const sampleIndexes = await indexes('rt_sample');
        expect(sample.length).toBeGreaterThan(10);
        for (const table of TABLES) {
          const described = getTableConfig(DESCRIBED[table] as PgTable);
          const names = [...(await indexes(table)).keys()].filter((n) => n !== 'pkey');
          expect(names.map((n) => `${table}_${n}`).sort()).toEqual(
            [
              ...described.indexes.map((i) => i.config.name),
              ...described.uniqueConstraints.map((u) => u.name),
            ].sort(),
          );
        }
        for (const table of INVOICE_TABLES) {
          const real = await layout(table);
          expect(real.slice(0, 10), table).toEqual(sample.slice(0, 10));
          const extra = (columns: typeof real) => columns.find((x) => x.name === 'extra');
          expect(extra(real), table).toEqual(extra(sample));
          const own = await indexes(table);
          for (const name of ['pkey', 'type_idx', 'owner_idx']) {
            expect(own.get(name), `${table} ${name}`).toBe(
              sampleIndexes.get(name)?.replaceAll('rt_sample', table),
            );
          }
        }
        const more = await indexes('rt_invoice');
        const at = (name: string) => more.get(name)?.replace(/^.* USING btree /, '');
        expect(more.get('number_key')).toMatch(/^CREATE UNIQUE INDEX/);
        expect(at('number_key')).toBe(
          '(tenant_id, legal_entity_id, number) WHERE (number IS NOT NULL)',
        );
        expect(at('credits_idx')).toBe('(tenant_id, credits_id) WHERE (credits_id IS NOT NULL)');
        expect(at('open_idx')).toBe(
          `(tenant_id, legal_entity_id, due_date) WHERE ((status = 'posted'::text) AND (deleted_at IS NULL))`,
        );
        for (const table of ['rt_invoice_line', 'rt_invoice_tax']) {
          expect((await indexes(table)).get('parent_idx')).toMatch(
            /\(tenant_id, invoice_id\) WHERE \(deleted_at IS NULL\)$/,
          );
        }
      }));

    it('invoice tables: each check takes its values and refuses others', () =>
      // As the owner, whom the guards let pass, so that the checks answer.
      as('migrator', async (c, tenant) => {
        for (const [table, column, good, bad] of VALUES) {
          const say = (v: unknown) => `${table}.${column} ${JSON.stringify(v)}`;
          const row = (v: unknown) =>
            factoryRow(table, tenant, { [column]: v as JsonObject[string] });
          for (const v of good) expect(await refusedBy(c, table, row(v)), say(v)).toBe(OK);
          for (const v of bad) {
            expect(await refusedBy(c, table, row(v)), say(v)).toBe(checkOf(table, column));
          }
        }
      }));

    it('invoice tables: a check of one column is named after it, no other check is', () =>
      as('migrator', async (c) => {
        for (const table of TABLES) {
          const checks = await checksOf(c, table);
          const columns = (await columnsOf(c, table)).map((x) => x.name);
          const byColumn = new Set(columns.map((x) => `${table}_${x}_check`));
          const fixed = [`${table}_version_min`, `${table}_extra_object`];
          for (const { name, columns: read } of checks) {
            if (read.length === 1 && !fixed.includes(name)) {
              expect(name, table).toBe(`${table}_${read[0]}_check`);
            } else {
              expect(byColumn.has(name), name).toBe(false);
            }
          }
          // Every value check there is has its values in the case above.
          const tried = VALUES.filter(([t]) => t === table).map(([, column]) =>
            checkOf(table, column),
          );
          expect(checks.filter((k) => k.columns.length === 1).map((k) => k.name)).toEqual(
            [...new Set(tried)].sort(),
          );
        }
      }));

    it('invoice tables: an amount and its currency are set together', () =>
      as('migrator', async (c, tenant) => {
        for (const table of INVOICE_TABLES) {
          const columns = (await columnsOf(c, table)).map((x) => x.name);
          const amounts = columns.filter((x) => columns.includes(`${x}_currency`));
          expect(amounts, table).toEqual(expect.arrayContaining(MONEY[table] ?? []));
          for (const amount of amounts) {
            const put = (over: JsonObject) => refusedBy(c, table, factoryRow(table, tenant, over));
            const pair = `${table}_${amount}_pair`;
            expect(await put({ [amount]: 100 }), amount).toBe(pair);
            expect(await put({ [`${amount}_currency`]: 'SEK' }), amount).toBe(pair);
            expect(await put({ [amount]: 100, [`${amount}_currency`]: 'SEK' }), amount).toBe(OK);
          }
        }
      }));

    it('invoice tables: the arguments of each guard name the columns of its table', () =>
      as('migrator', async (c) => {
        for (const table of INVOICE_TABLES) {
          const args = await guardArgs(c, table);
          const document = table === 'rt_invoice';
          expect(args.slice(0, document ? 3 : 2), table).toEqual(
            document ? ['sales', 'issue_date', 'legal_entity_id'] : ['rt_invoice', 'invoice_id'],
          );
          const lists = args.slice(document ? 3 : 2).map((list) => list.split(','));
          expect(lists, table).toHaveLength(document ? 2 : 1);
          const columns = (await columnsOf(c, table)).map((x) => x.name);
          const [system = [], operational = []] = lists;
          for (const list of lists) {
            expect(new Set(list).size, table).toBe(list.length);
            expect(
              list.filter((x) => !columns.includes(x)),
              table,
            ).toEqual([]);
          }
          expect(system, table).toEqual(expect.arrayContaining(SYSTEM[table] ?? ['?']));
          if (document) {
            expect(operational).toEqual(expect.arrayContaining(OPERATIONAL));
            expect(operational.filter((x) => !system.includes(x))).toEqual([]);
            const fixed = SYSTEM.rt_invoice?.filter((x) => !OPERATIONAL.includes(x));
            expect(operational.filter((x) => fixed?.includes(x))).toEqual([]);
          }
          const free = FREE[table] ?? [];
          expect(columns, table).toEqual(expect.arrayContaining(free));
          expect(
            system.filter((x) => free.includes(x)),
            table,
          ).toEqual([]);
        }
        const events = await c.query<{ name: string; def: string }>(
          `select t.tgrelid::regclass::text as name, pg_get_triggerdef(t.oid) as def
             from pg_trigger t
            where t.tgrelid = any ($1::regclass[]) and not t.tgisinternal and t.tgenabled = 'O'`,
          [INVOICE_TABLES.map((t) => `tenant.${t}`)],
        );
        expect(events).toHaveLength(3);
        for (const { name, def } of events) {
          expect(def, name).toMatch(/ BEFORE INSERT OR DELETE OR UPDATE ON .* FOR EACH ROW /);
        }
      }));
  });

  describe(`tenant.document_renders (${db.id})`, () => {
    it.each(['client', 'admin'] as const)(
      'document renders: erp_%s writes a row once and never changes it',
      (role) =>
        as(role, async (c, tenant) => {
          await put(c, 'document_renders', factoryRow('document_renders', tenant));
          const [row] = await c.query(
            `select pdfa, used_field_ids, issues, rendered_by, created_at = now() as fresh
               from tenant.document_renders`,
          );
          expect({ ...row }).toEqual({
            pdfa: null,
            used_field_ids: [],
            issues: [],
            rendered_by: null,
            fresh: true,
          });
          for (const on of [false, true]) {
            await documentWrite(c, on);
            for (const { name } of await columnsOf(c, 'document_renders')) {
              const change = `update tenant.document_renders set "${name}" = "${name}"`;
              expect(await outcome(c, change), name).toBe(DENIED);
            }
            for (const text of ['delete from', 'truncate']) {
              expect(await outcome(c, `${text} tenant.document_renders`), text).toBe(DENIED);
            }
          }
          expect(await c.query('select id from tenant.document_renders')).toHaveLength(1);
        }),
    );

    it('document renders: one file per document and kind', () =>
      as('client', async (c, tenant) => {
        const row = factoryRow('document_renders', tenant);
        const next = (over: JsonObject) =>
          putOutcome(c, 'document_renders', { ...row, id: newId(), ...over });
        expect(await putOutcome(c, 'document_renders', row)).toBe(OK);
        expect(await next({})).toBe(UNIQUE);
        expect(await next({ type_id: newId(), file_id: newId() })).toBe(UNIQUE);
        expect(await next({ kind: 'ubl' })).toBe(OK);
        expect(await next({ document_id: newId() })).toBe(OK);
        const { text, params } = insertSql('document_renders', row);
        const upsert = `${text} on conflict (tenant_id, document_id, kind) do update set bytes = 1`;
        expect(await outcome(c, upsert, params)).toBe(DENIED);
      }));
  });

  describe(`a purge and a restore of posted invoices (${db.id})`, () => {
    interface Closed {
      tenant: string;
      entity: string;
      posted: InvoiceIds;
      reversed: InvoiceIds;
    }
    /**
     * A committed tenant with a posted, a reversed and a draft invoice, a stored file and locks
     * over all their dates; gone after `fn`.
     */
    const closed = async (fn: (w: Closed) => Promise<void>): Promise<void> => {
      const tenant = newTenantId();
      try {
        const made = await inTenant(
          'client',
          db.target,
          tenant,
          async (c) => {
            const entity = await newEntity(c, tenant);
            const posted = await closedInvoice(c, tenant, entity);
            const reversed = await closedInvoice(c, tenant, entity, 'reversed');
            await draftInvoice(c, tenant, entity);
            const over = {
              document_id: posted.invoice,
              used_field_ids: [newId(), newId()],
              issues: [{ rule: 'BR-01' }],
            };
            await put(c, 'document_renders', factoryRow('document_renders', tenant, over));
            await lockPeriod(c, tenant, entity, '2026-12-31', 'sales');
            await lockPeriod(c, tenant, entity, '2026-12-31', 'all');
            return { tenant, entity, posted, reversed };
          },
          true,
        );
        await fn(made);
      } finally {
        await purgeTenant(tenant);
      }
    };
    /** Every row of the tenant as the database writes it; the locks with their row version. */
    const rowsOf = (tenant: string): Promise<Record<string, string>> =>
      inTenant('migrator', db.target, tenant, async (c) => {
        const out: Record<string, string> = {};
        for (const table of [...TABLES, 'period_locks']) {
          const row =
            table === 'period_locks'
              ? `to_jsonb(t) || jsonb_build_object('x', t.xmin)`
              : 'to_jsonb(t)';
          const [r] = await c.query<{ rows: string }>(
            `select coalesce(jsonb_agg(${row} order by ${row}), '[]')::text as rows
               from tenant.${table} t`,
          );
          out[table] = String(r?.rows);
        }
        return out;
      });
    /**
     * Stages the rows and swaps them in, the tables named in this order, as a restore does; `newer`
     * are the columns the snapshot does not have yet.
     */
    const swap = (
      tenant: string,
      tables: readonly string[],
      rows: Record<string, string>,
      newer: readonly string[] = [],
    ) =>
      withConn('admin', db.target, async (c) => {
        const run = newId();
        for (const table of tables) {
          const columns = (await columnsOf(c, table))
            .map((x) => x.name)
            .filter((x) => !newer.includes(x));
          await c.query(
            `select tenant_fn.restore_stage_put($1::uuid, $2::uuid, $3, 0, $4::text[], $5::jsonb)`,
            [tenant, run, table, columns, rows[table]],
          );
        }
        const [r] = await c.query<{ r: JsonObject }>(
          `select tenant_fn.restore_swap($1::uuid, $2::uuid, $3::text[], '{}'::jsonb) as r`,
          [tenant, run, tables],
        );
        return r?.r;
      });
    /** Damages the live rows as only the owner can: changed, gone and new ones. */
    const damage = (w: Closed) =>
      inTenant(
        'migrator',
        db.target,
        w.tenant,
        async (c) => {
          await must(c, `update tenant.rt_invoice set note = 'damaged', status = 'draft'`);
          await must(c, 'delete from tenant.rt_invoice where id = $1::uuid', [w.reversed.invoice]);
          await must(c, 'delete from tenant.rt_invoice_line');
          await must(c, 'update tenant.rt_invoice_tax set tax = 1');
          await must(c, 'delete from tenant.document_renders');
          await put(c, 'rt_invoice', factoryRow('rt_invoice', w.tenant));
        },
        true,
      );
    const PARENT_LAST = [...TABLES].reverse();

    it('invoice restore: tenant_fn.purge_tenant empties a tenant with posted invoices', () =>
      closed(async (w) => {
        const before = await rowsOf(w.tenant);
        expect(Object.values(before).filter((rows) => rows === '[]')).toEqual([]);
        await withConn('admin', db.target, (c) =>
          c.query('select tenant_fn.purge_tenant($1::uuid)', [w.tenant]),
        );
        const after = await rowsOf(w.tenant);
        expect(Object.values(after)).toEqual(Object.values(before).map(() => '[]'));
      }));

    it('invoice restore: tenant_fn.restore_swap brings every row back into a locked period', () =>
      closed(async (w) => {
        const before = await rowsOf(w.tenant);
        const orders: string[][] = [[...TABLES], PARENT_LAST];
        for (let i = 1; i < TABLES.length; i += 1) {
          orders.push([...TABLES.slice(i), ...TABLES.slice(0, i)]);
        }
        for (const tables of orders) {
          await damage(w);
          expect(await rowsOf(w.tenant)).not.toEqual(before);
          const said = await swap(w.tenant, tables, before);
          expect(said, tables.join()).toEqual({
            rt_invoice: { deleted: 3, inserted: 3 },
            rt_invoice_line: { deleted: 0, inserted: 2 },
            rt_invoice_tax: { deleted: 2, inserted: 2 },
            document_renders: { deleted: 0, inserted: 1 },
          });
          // The locks are of kind `keep`: not in the call, the very same rows.
          expect(await rowsOf(w.tenant), tables.join()).toEqual(before);
        }
      }));

    it('invoice restore: a snapshot from before migration 1516 brings the same lines back', () =>
      closed(async (w) => {
        // The lines as the migration finds them: nobody has chosen a place yet.
        await inTenant(
          'migrator',
          db.target,
          w.tenant,
          (c) => must(c, `update tenant.rt_invoice_line set service_place = 'supplier'`),
          true,
        );
        const before = await rowsOf(w.tenant);
        const older = (before.rt_invoice_line ?? '').replaceAll(
          '"service_place": "supplier", ',
          '',
        );
        expect(older).not.toContain('service_place');
        await swap(w.tenant, TABLES, { ...before, rt_invoice_line: older }, ['service_place']);
        // Row for row the same, or the restore would refuse the tenant (`changed_since`).
        expect(await rowsOf(w.tenant)).toEqual(before);
      }));

    it('invoice restore: a snapshot from before migration 1540 brings the same rows back', () =>
      closed(async (w) => {
        // The rows as the migration finds them: nothing of US sales tax is written yet.
        const added: Record<string, string[]> = {
          rt_invoice: [
            ...['buyer_line1', 'buyer_city', 'buyer_region', 'buyer_postal_code', 'tax_state'],
            ...['tax_calculation_ref', 'tax_account_ref', 'tax_transaction_ref'],
          ],
          rt_invoice_line: ['credits_line_id'],
          rt_invoice_tax: [
            ...['line_id', 'jurisdiction_level', 'jurisdiction_region', 'jurisdiction_name'],
            ...['jurisdiction_code', 'taxability_reason'],
          ],
        };
        await inTenant(
          'migrator',
          db.target,
          w.tenant,
          async (c) => {
            for (const [table, names] of Object.entries(added)) {
              const sets = names.map((n) => `${n} = ${n === 'tax_state' ? `'none'` : 'null'}`);
              await must(c, `update tenant.${table} set ${sets.join(', ')}`);
            }
          },
          true,
        );
        const before = await rowsOf(w.tenant);
        const older = Object.fromEntries(
          Object.entries(before).map(([table, text]) => {
            // In the text: a parsed 12.50 would come back as 12.5.
            const without = (added[table] ?? []).reduce((all, name) => {
              expect(all, name).toContain(`"${name}": `);
              return all.replace(new RegExp(`, "${name}": (?:null|"none")`, 'g'), '');
            }, text);
            for (const name of added[table] ?? []) expect(without).not.toContain(`"${name}"`);
            return [table, without];
          }),
        );
        await swap(w.tenant, TABLES, older, Object.values(added).flat());
        // Row for row the same, or the restore would refuse the tenant (`changed_since`).
        expect(await rowsOf(w.tenant)).toEqual(before);
      }));

    it('invoice restore: the client role is refused on the restored rows as before', () =>
      closed(async (w) => {
        const attacks = () =>
          inTenant('client', db.target, w.tenant, async (c) => {
            await documentWrite(c, true);
            const got: Record<string, string> = {};
            for (const state of ['posted', 'reversed'] as const) {
              const one = [w[state].invoice];
              const change = `update tenant.rt_invoice set note = 'x' where id = $1::uuid`;
              got[state] = await outcome(c, change, one);
              const back = `update tenant.rt_invoice set status = 'draft' where id = $1::uuid`;
              got[`${state} back`] = await outcome(c, back, one);
            }
            for (const table of ['rt_invoice_line', 'rt_invoice_tax']) {
              got[table] = await outcome(c, `update tenant.${table} set extra = '{"a": 2}'`);
              const row = factoryRow(table, w.tenant, { invoice_id: w.posted.invoice });
              got[`${table} added`] = await putOutcome(c, table, row);
            }
            got.render = await outcome(c, 'update tenant.document_renders set bytes = 1');
            for (const table of TABLES) {
              got[`${table} deleted`] = await outcome(c, `delete from tenant.${table}`);
            }
            const draft = await draftInvoice(c, w.tenant, w.entity);
            got['a draft posted'] = await postOutcome(c, draft);
            return got;
          });
        const before = await attacks();
        expect(before).toEqual({
          posted: 'DOCUMENT_POSTED',
          'posted back': 'DOCUMENT_TRANSITION',
          reversed: 'DOCUMENT_POSTED',
          'reversed back': 'DOCUMENT_TRANSITION',
          rt_invoice_line: 'DOCUMENT_POSTED',
          'rt_invoice_line added': 'DOCUMENT_POSTED',
          rt_invoice_tax: 'DOCUMENT_POSTED',
          'rt_invoice_tax added': 'DOCUMENT_POSTED',
          render: DENIED,
          'rt_invoice deleted': DENIED,
          'rt_invoice_line deleted': DENIED,
          'rt_invoice_tax deleted': DENIED,
          'document_renders deleted': DENIED,
          'a draft posted': 'PERIOD_LOCKED',
        });
        const rows = await rowsOf(w.tenant);
        await damage(w);
        await swap(w.tenant, PARENT_LAST, rows);
        expect(await attacks()).toEqual(before);
      }));
  });
}
