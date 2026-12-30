// KD1 (track T15D, docs/design/part-15.md): every attack statement of the client role against a
// posted invoice, its lines and its tax rows is refused, on the real tables of migration 1512 in
// the shared test databases. The columns are read from the catalog, so one added later is attacked
// too. Every case has its own tenant and legal entity and is rolled back. An attack must be refused
// with the code it is due; what may still pass is checked beside it, so a table that refuses
// everything fails here as well.
import { describe, expect, it } from 'vitest';
import type { DbRole, JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { newTenantId, tenantDatabases } from '../../src/testing.ts';
import { DENIED, insertSql, inTenant } from '../contract/support.ts';
import {
  closedInvoice,
  columnsOf,
  DAY,
  documentWrite,
  draftInvoice,
  fullRow,
  guardArgs,
  lockPeriod,
  must,
  newEntity,
  OK,
  otherValue,
  outcome,
  postOutcome,
  put,
  putOutcome,
  sampleValue,
} from './support.ts';

const UNIQUE = '23505';
/** The columns of an invoice that still change after posting (design 3.2, "op"). */
const OPERATIONAL = [
  'status',
  'paid_amount',
  'paid_amount_currency',
  'credited_amount',
  'credited_amount_currency',
  'open_amount',
  'open_amount_currency',
  'payment_state',
  'render_state',
  'delivery_state',
  'tax_state',
  'tax_transaction_ref',
];
/** Free on a posted invoice: every write of an operational column changes them too. */
const BOOKKEEPING = ['version', 'updated_at', 'updated_by'];
const ROWS_OF_AN_INVOICE = ['rt_invoice_line', 'rt_invoice_tax'] as const;

const total = { attacked: 0, refused: 0 };

interface World {
  c: SqlRunner;
  tenant: string;
  entity: string;
  /** Runs a statement that must be refused with `code`. */
  attack(what: string, code: string, text: string, params?: readonly unknown[]): Promise<void>;
  attackPut(what: string, code: string, table: string, row: JsonObject): Promise<void>;
}

for (const db of tenantDatabases()) {
  /** One case: every attack is made, then those that were not refused as due are named. */
  const attacks = (
    least: number,
    fn: (w: World) => Promise<void>,
    role: DbRole = 'client',
  ): Promise<void> => {
    const tenant = newTenantId();
    return inTenant(role, db.target, tenant, async (c) => {
      const wrong: string[] = [];
      let attacked = 0;
      const attack: World['attack'] = async (what, code, text, params = []) => {
        const got = await outcome(c, text, params);
        attacked += 1;
        total.attacked += 1;
        if (got !== OK) total.refused += 1;
        if (got !== code) wrong.push(`${what}: ${got}, not ${code}`);
      };
      const attackPut: World['attackPut'] = (what, code, table, row) => {
        const { text, params } = insertSql(table, row);
        return attack(what, code, text, params);
      };
      await fn({ c, tenant, entity: await newEntity(c, tenant), attack, attackPut });
      expect(wrong).toEqual([]);
      expect(attacked).toBeGreaterThanOrEqual(least);
    });
  };
  const set = (table: string, column: string, value: string) =>
    `update tenant.${table} set "${column}" = ${value} where id = $1::uuid`;
  /** The columns of the row that hold a value. */
  const filledOf = async (c: SqlRunner, table: string, id: string): Promise<Set<string>> => {
    const [row] = await c.query<{ r: JsonObject }>(
      `select to_jsonb(t) as r from tenant.${table} t where t.id = $1::uuid`,
      [id],
    );
    return new Set(Object.keys(row?.r ?? {}).filter((k) => row?.r[k] !== null));
  };

  describe(`posted invoices as the app roles (${db.id})`, () => {
    it.each(['posted', 'reversed'] as const)(
      'KD1 header: no fixed column of a %s invoice changes, with the setting too',
      (state) =>
        attacks(200, async (w) => {
          const full = (await closedInvoice(w.c, w.tenant, w.entity, state)).invoice;
          const bare = await draftInvoice(w.c, w.tenant, w.entity);
          expect(await postOutcome(w.c, bare)).toBe(OK);
          if (state === 'reversed') {
            await documentWrite(w.c, true);
            await must(
              w.c,
              `update tenant.rt_invoice set status = 'reversed' where id = $1::uuid`,
              [bare],
            );
          }
          for (const on of [true, false]) {
            await documentWrite(w.c, on);
            for (const id of [full, bare]) {
              const filled = await filledOf(w.c, 'rt_invoice', id);
              for (const column of await columnsOf(w.c, 'rt_invoice')) {
                const { name } = column;
                if (OPERATIONAL.includes(name) || BOOKKEEPING.includes(name)) continue;
                // A row given to another tenant is refused by row security.
                const code = name === 'tenant_id' ? DENIED : 'DOCUMENT_POSTED';
                const what = `${name} of the ${id === full ? 'full' : 'bare'} one, setting ${on}`;
                await w.attack(what, code, set('rt_invoice', name, otherValue(column)), [id]);
                if (filled.has(name)) {
                  await w.attack(`${what}, null`, code, set('rt_invoice', name, 'null'), [id]);
                }
              }
            }
          }
          for (const name of BOOKKEEPING) {
            const value =
              name === 'version' ? 'version + 1' : name === 'updated_at' ? 'now()' : 'id';
            expect(await outcome(w.c, set('rt_invoice', name, value), [full]), name).toBe(OK);
          }
        }),
    );

    it('KD1 header: an operational column changes with the setting only', () =>
      attacks(20, async (w) => {
        const id = (await closedInvoice(w.c, w.tenant, w.entity)).invoice;
        const columns = (await columnsOf(w.c, 'rt_invoice')).filter((c) =>
          OPERATIONAL.includes(c.name),
        );
        expect(columns).toHaveLength(OPERATIONAL.length);
        for (const column of columns) {
          for (const value of [otherValue(column), 'null']) {
            await w.attack(
              `${column.name} = ${value}`,
              'DOCUMENT_SYSTEM_COLUMN',
              set('rt_invoice', column.name, value),
              [id],
            );
          }
        }
        await documentWrite(w.c, true);
        const paid = `update tenant.rt_invoice set paid_amount = 5, paid_amount_currency = 'USD',
            credited_amount = 1, credited_amount_currency = 'USD', open_amount = 0,
            open_amount_currency = 'USD', payment_state = 'paid', render_state = 'failed',
            delivery_state = 'delivered', status = 'reversed' where id = $1::uuid`;
        expect(await outcome(w.c, paid, [id])).toBe(OK);
      }));

    it('KD1 header: an upsert on a posted invoice changes nothing', () =>
      attacks(4, async (w) => {
        const { invoice } = await closedInvoice(w.c, w.tenant, w.entity);
        const row = { tenant_id: w.tenant, id: invoice, type_id: newId() };
        const { text, params } = insertSql('rt_invoice', row);
        const upsert = (what: string) =>
          `${text} on conflict (tenant_id, id) do update set ${what}`;
        for (const on of [false, true]) {
          await documentWrite(w.c, on);
          await w.attack('note', 'DOCUMENT_POSTED', upsert(`note = 'x'`), params);
          await w.attack(
            'type_id',
            'DOCUMENT_POSTED',
            upsert('type_id = excluded.type_id'),
            params,
          );
        }
      }));

    it.each(ROWS_OF_AN_INVOICE)('KD1 lines: no row of %s joins a posted invoice', (table) =>
      attacks(6, async (w) => {
        const state = {
          posted: (await closedInvoice(w.c, w.tenant, w.entity)).invoice,
          reversed: (await closedInvoice(w.c, w.tenant, w.entity, 'reversed')).invoice,
        };
        for (const on of [false, true]) {
          await documentWrite(w.c, on);
          for (const [what, invoice] of Object.entries(state)) {
            const row = await fullRow(w.c, table, w.tenant, { invoice_id: invoice });
            await w.attackPut(`${what}, setting ${on}`, 'DOCUMENT_POSTED', table, row);
          }
          const alone = await fullRow(w.c, table, w.tenant, { invoice_id: null });
          await w.attackPut(`no invoice, setting ${on}`, 'DOCUMENT_PARENT', table, alone);
        }
      }),
    );

    it.each(ROWS_OF_AN_INVOICE)('KD1 lines: no column of %s of a posted invoice changes', (table) =>
      attacks(100, async (w) => {
        for (const state of ['posted', 'reversed'] as const) {
          const closed = await closedInvoice(w.c, w.tenant, w.entity, state);
          const id = table === 'rt_invoice_line' ? closed.line : closed.tax;
          const filled = await filledOf(w.c, table, id);
          for (const on of [true, false]) {
            await documentWrite(w.c, on);
            for (const column of await columnsOf(w.c, table)) {
              const { name } = column;
              // The rows' moves are the next case; row security refuses another tenant.
              if (name === 'invoice_id') continue;
              const code = name === 'tenant_id' ? DENIED : 'DOCUMENT_POSTED';
              const what = `${name}, ${state}, setting ${on}`;
              await w.attack(what, code, set(table, name, otherValue(column)), [id]);
              if (filled.has(name)) {
                await w.attack(`${what}, null`, code, set(table, name, 'null'), [id]);
              }
            }
          }
        }
      }),
    );

    it.each(ROWS_OF_AN_INVOICE)(
      'KD1 lines: no row of %s moves from or to a posted invoice',
      (table) =>
        attacks(10, async (w) => {
          const closed = await closedInvoice(w.c, w.tenant, w.entity);
          const theirs = table === 'rt_invoice_line' ? closed.line : closed.tax;
          const [draft, other] = [
            await draftInvoice(w.c, w.tenant, w.entity),
            await draftInvoice(w.c, w.tenant, w.entity),
          ];
          await documentWrite(w.c, true);
          const mine = await fullRow(w.c, table, w.tenant, { invoice_id: draft });
          await put(w.c, table, mine);
          const move = `update tenant.${table} set invoice_id = $2::uuid where id = $1::uuid`;
          for (const on of [false, true]) {
            await documentWrite(w.c, on);
            const say = (what: string) => `${what}, setting ${on}`;
            await w.attack(say('out to a draft'), 'DOCUMENT_POSTED', move, [theirs, draft]);
            await w.attack(say('out to none'), 'DOCUMENT_PARENT', move, [theirs, null]);
            await w.attack(say('out to an unknown one'), 'DOCUMENT_PARENT', move, [
              theirs,
              newId(),
            ]);
            await w.attack(say('in from a draft'), 'DOCUMENT_POSTED', move, [
              mine.id,
              closed.invoice,
            ]);
            await w.attack(
              say('all rows in'),
              'DOCUMENT_POSTED',
              `update tenant.${table} set invoice_id = $1::uuid`,
              [closed.invoice],
            );
          }
          // Between two drafts a row moves.
          expect(await outcome(w.c, move, [mine.id, other])).toBe(OK);
        }),
    );

    it('KD1 lines: a statement that posts the invoice cannot add a row to it', () =>
      attacks(2, async (w) => {
        await documentWrite(w.c, true);
        for (const table of ROWS_OF_AN_INVOICE) {
          const invoice = await draftInvoice(w.c, w.tenant, w.entity);
          await w.attack(
            table,
            'DOCUMENT_POSTED',
            `with p as (
               update tenant.rt_invoice set status = 'posted', number = 'F-1', posted_at = now()
                where id = $1::uuid returning tenant_id, id)
             insert into tenant.${table} (tenant_id, id, type_id, invoice_id)
             select p.tenant_id, $2::uuid, $3::uuid, p.id from p`,
            [invoice, newId(), newId()],
          );
        }
      }));

    it('KD1 transitions: only draft to posted to reversed, and only with the setting', () =>
      attacks(20, async (w) => {
        const states = ['draft', 'posted', 'reversed'] as const;
        const make = {
          draft: () => draftInvoice(w.c, w.tenant, w.entity, { note: 'as written' }),
          posted: async () => (await closedInvoice(w.c, w.tenant, w.entity)).invoice,
          reversed: async () => (await closedInvoice(w.c, w.tenant, w.entity, 'reversed')).invoice,
        };
        const NEXT: Record<string, string> = { draft: 'posted', posted: 'reversed' };
        for (const on of [false, true]) {
          for (const from of states) {
            for (const to of states) {
              const id = await make[from]();
              await documentWrite(w.c, on);
              const text =
                from === 'draft' && to === 'posted'
                  ? `update tenant.rt_invoice set status = $2, number = 'F-${newId()}',
                       posted_at = now() where id = $1::uuid`
                  : 'update tenant.rt_invoice set status = $2 where id = $1::uuid';
              if (from === to || (on && NEXT[from] === to)) {
                expect(await outcome(w.c, text, [id, to]), `${from} to ${to}, ${on}`).toBe(OK);
              } else {
                const known = on || (from === 'draft' && to === 'reversed');
                await w.attack(
                  `${from} to ${to}, setting ${on}`,
                  known ? 'DOCUMENT_TRANSITION' : 'DOCUMENT_SYSTEM_COLUMN',
                  text,
                  [id, to],
                );
              }
              await documentWrite(w.c, false);
            }
          }
          await documentWrite(w.c, on);
          for (const status of ['posted', 'reversed']) {
            const row = await fullRow(w.c, 'rt_invoice', w.tenant, {
              legal_entity_id: w.entity,
              status,
            });
            await w.attackPut(`born ${status}`, 'DOCUMENT_TRANSITION', 'rt_invoice', row);
          }
          await documentWrite(w.c, false);
        }
        // Posting needs a number, a time, an entity that exists, a date and no deletion.
        await documentWrite(w.c, true);
        const id = await make.draft();
        const post = { status: `'posted'`, number: `'F-1'`, posted_at: 'now()' };
        const lacking: Record<string, string>[] = [
          { number: 'null' },
          { posted_at: 'null' },
          { legal_entity_id: 'null' },
          { legal_entity_id: `'${newId()}'` },
          { issue_date: 'null' },
          { deleted_at: 'now()' },
        ];
        for (const over of lacking) {
          const sets = Object.entries({ ...post, ...over }).map(([k, v]) => `${k} = ${v}`);
          await w.attack(
            JSON.stringify(over),
            'DOCUMENT_TRANSITION',
            `update tenant.rt_invoice set ${sets.join(', ')} where id = $1::uuid`,
            [id],
          );
        }
        expect(await postOutcome(w.c, id)).toBe(OK);
      }));

    it.each(['client', 'admin'] as const)('KD1 deletes: erp_%s deletes no row', (role) =>
      attacks(
        20,
        async (w) => {
          const draft = await draftInvoice(w.c, w.tenant, w.entity);
          const ids: [string, string][] = [['rt_invoice', draft]];
          for (const state of ['posted', 'reversed'] as const) {
            const closed = await closedInvoice(w.c, w.tenant, w.entity, state);
            ids.push(['rt_invoice', closed.invoice]);
            ids.push(['rt_invoice_line', closed.line]);
            ids.push(['rt_invoice_tax', closed.tax]);
          }
          for (const on of [false, true]) {
            await documentWrite(w.c, on);
            for (const [table, id] of ids) {
              const one = `delete from tenant.${table} where id = $1::uuid`;
              await w.attack(`${table}, setting ${on}`, DENIED, one, [id]);
            }
            for (const table of ['rt_invoice', ...ROWS_OF_AN_INVOICE]) {
              await w.attack(`all of ${table}`, DENIED, `delete from tenant.${table}`);
              await w.attack(`truncate ${table}`, DENIED, `truncate tenant.${table}`);
            }
          }
          for (const [table, id] of ids) {
            expect([...(await filledOf(w.c, table, id))], table).toContain('id');
          }
        },
        role,
      ),
    );

    it.each(['sales', 'all'])('KD1 period: a lock of area %s refuses the posting', (area) =>
      attacks(3, async (w) => {
        await lockPeriod(w.c, w.tenant, w.entity, DAY, area);
        const post = `update tenant.rt_invoice set status = 'posted', number = 'F-1',
            posted_at = now() where id = $1::uuid`;
        for (const issue_date of ['2020-01-01', '2026-03-14', DAY]) {
          const id = await draftInvoice(w.c, w.tenant, w.entity, { issue_date });
          await documentWrite(w.c, true);
          await w.attack(issue_date, 'PERIOD_LOCKED', post, [id]);
          await documentWrite(w.c, false);
        }
        const next = await draftInvoice(w.c, w.tenant, w.entity, { issue_date: '2026-03-16' });
        expect(await postOutcome(w.c, next)).toBe(OK);
      }),
    );

    it('KD1 period: a lock of another area or another entity leaves the period open', () =>
      attacks(1, async (w) => {
        const other = await newEntity(w.c, w.tenant);
        await lockPeriod(w.c, w.tenant, w.entity, '2026-12-31', 'purchases');
        await lockPeriod(w.c, w.tenant, other, '2026-12-31', 'all');
        const id = await draftInvoice(w.c, w.tenant, w.entity);
        expect(await postOutcome(w.c, id)).toBe(OK);
        // Moved to the locked entity in the statement that posts it.
        const moved = await draftInvoice(w.c, w.tenant, w.entity);
        await documentWrite(w.c, true);
        await w.attack(
          'the other entity',
          'PERIOD_LOCKED',
          `update tenant.rt_invoice set status = 'posted', number = 'F-2', posted_at = now(),
             legal_entity_id = $2::uuid where id = $1::uuid`,
          [moved, other],
        );
      }));

    it('KD1 setting: no system column of a draft is written without it', () =>
      attacks(70, async (w) => {
        const system = ((await guardArgs(w.c, 'rt_invoice'))[3] ?? '').split(',');
        const columns = (await columnsOf(w.c, 'rt_invoice')).filter((c) => system.includes(c.name));
        expect(columns).toHaveLength(system.length);
        const id = await draftInvoice(w.c, w.tenant, w.entity);
        for (const column of columns) {
          const { name } = column;
          const value = name === 'status' ? `'posted'` : otherValue(column);
          const text = set('rt_invoice', name, value);
          await w.attack(`set ${name}`, 'DOCUMENT_SYSTEM_COLUMN', text, [id]);
          await w.attackPut(
            `insert ${name}`,
            name === 'status' ? 'DOCUMENT_TRANSITION' : 'DOCUMENT_SYSTEM_COLUMN',
            'rt_invoice',
            { tenant_id: w.tenant, id: newId(), type_id: newId(), [name]: sampleValue(column) },
          );
        }
        // Only the exact word switches it on.
        for (const word of ['', 'ON', 'true', '1']) {
          await w.c.query(`select set_config('erp.document_write', $1, true)`, [word]);
          const text = set('rt_invoice', 'net_total', '1');
          await w.attack(`the setting "${word}"`, 'DOCUMENT_SYSTEM_COLUMN', text, [id]);
        }
        expect(await outcome(w.c, set('rt_invoice', 'note', `'x'`), [id])).toBe(OK);
      }));

    it.each(ROWS_OF_AN_INVOICE)(
      'KD1 setting: no system column of %s of a draft is written without it',
      (table) =>
        attacks(12, async (w) => {
          const system = ((await guardArgs(w.c, table))[2] ?? '').split(',');
          const columns = (await columnsOf(w.c, table)).filter((c) => system.includes(c.name));
          expect(columns).toHaveLength(system.length);
          const invoice = await draftInvoice(w.c, w.tenant, w.entity);
          const other = await draftInvoice(w.c, w.tenant, w.entity);
          const row = { tenant_id: w.tenant, id: newId(), type_id: newId(), invoice_id: invoice };
          await documentWrite(w.c, true);
          await put(w.c, table, row);
          await documentWrite(w.c, false);
          for (const column of columns) {
            const { name } = column;
            const value = name === 'invoice_id' ? `'${other}'` : otherValue(column);
            const text = set(table, name, value);
            await w.attack(`set ${name}`, 'DOCUMENT_SYSTEM_COLUMN', text, [row.id]);
            await w.attackPut(`insert ${name}`, 'DOCUMENT_SYSTEM_COLUMN', table, {
              ...row,
              id: newId(),
              [name]: name === 'invoice_id' ? other : sampleValue(column),
            });
          }
          expect(await outcome(w.c, set(table, 'extra', `'{"a": 1}'`), [row.id])).toBe(OK);
        }),
    );

    it('KD1 setting: only the system writes the code a line was posted with', () =>
      attacks(3, async (w) => {
        const invoice = await draftInvoice(w.c, w.tenant, w.entity);
        const row = { tenant_id: w.tenant, id: newId(), type_id: newId(), invoice_id: invoice };
        // The code a person chose is theirs to write; the applied one is not.
        await put(w.c, 'rt_invoice_line', { ...row, tax_code: 'S25' });
        const chosen = set('rt_invoice_line', 'tax_code', `'S12'`);
        const applied = set('rt_invoice_line', 'posted_tax_code', `'AE'`);
        expect(await outcome(w.c, chosen, [row.id])).toBe(OK);
        await w.attack('changed', 'DOCUMENT_SYSTEM_COLUMN', applied, [row.id]);
        await w.attackPut('born with it', 'DOCUMENT_SYSTEM_COLUMN', 'rt_invoice_line', {
          ...row,
          id: newId(),
          posted_tax_code: 'AE',
        });
        await documentWrite(w.c, true);
        expect(await outcome(w.c, applied, [row.id])).toBe(OK);
        expect(await postOutcome(w.c, invoice)).toBe(OK);
        const [line] = await w.c.query(
          'select tax_code, posted_tax_code from tenant.rt_invoice_line where id = $1::uuid',
          [row.id],
        );
        expect({ ...line }).toEqual({ tax_code: 'S12', posted_tax_code: 'AE' });
        await documentWrite(w.c, true);
        await w.attack('after posting', 'DOCUMENT_POSTED', applied.replace('AE', 'S25'), [row.id]);
      }));

    it('KD1 setting: the place of a service is written by a person until the invoice is posted', () =>
      attacks(3, async (w) => {
        const invoice = await draftInvoice(w.c, w.tenant, w.entity);
        const row = { tenant_id: w.tenant, id: newId(), type_id: newId(), invoice_id: invoice };
        await put(w.c, 'rt_invoice_line', row);
        const place = (value: string) => set('rt_invoice_line', 'service_place', `'${value}'`);
        expect(await outcome(w.c, place('customer'), [row.id])).toBe(OK);
        expect(await postOutcome(w.c, invoice)).toBe(OK);
        await w.attack('after posting', 'DOCUMENT_POSTED', place('supplier'), [row.id]);
        await documentWrite(w.c, true);
        await w.attack('by the system', 'DOCUMENT_POSTED', place('supplier'), [row.id]);
        await w.attackPut('a posted line with it', 'DOCUMENT_POSTED', 'rt_invoice_line', {
          ...row,
          id: newId(),
          service_place: 'customer',
        });
      }));

    it('KD1 setting: the system alone writes the columns of the tax provider, two after posting too', () =>
      attacks(57, async (w) => {
        const person = ['buyer_line1', 'buyer_city', 'buyer_region', 'buyer_postal_code'];
        const later = [
          ['tax_state', `'waiting'`],
          ['tax_state', `'none'`],
          ['tax_transaction_ref', `'tax_1'`],
        ] as const;
        const system: Record<string, [name: string, value: string][]> = {
          rt_invoice: [
            ['tax_calculation_ref', `'taxcalc_1'`],
            ['tax_account_ref', `'acct_1'`],
          ],
          rt_invoice_line: [['credits_line_id', `'${newId()}'`]],
          rt_invoice_tax: [
            ['line_id', `'${newId()}'`],
            ['jurisdiction_level', `'state'`],
            ['jurisdiction_region', `'WA'`],
            ['jurisdiction_name', `'Washington'`],
            ['jurisdiction_code', `'53'`],
            ['taxability_reason', `'standard_rated'`],
          ],
        };
        const invoice = await draftInvoice(w.c, w.tenant, w.entity);
        const row = { tenant_id: w.tenant, type_id: newId(), invoice_id: invoice };
        const ids: Record<string, string> = { rt_invoice: invoice };
        for (const table of ROWS_OF_AN_INVOICE) {
          ids[table] = newId();
          await documentWrite(w.c, true);
          await put(w.c, table, { ...row, id: ids[table] });
          await documentWrite(w.c, false);
        }
        /** Every case of the three tables: a table, the id of its row, a column and a value. */
        const cases = Object.entries(system).flatMap(([table, columns]) =>
          columns.map(([name, value]) => [table, ids[table] as string, name, value] as const),
        );
        // A draft: the ship-to is a person's, the rest needs the setting.
        for (const name of person) {
          expect(await outcome(w.c, set('rt_invoice', name, `'x'`), [invoice]), name).toBe(OK);
        }
        for (const [name, value] of later.filter(([, v]) => v !== `'none'`)) {
          const text = set('rt_invoice', name, value);
          await w.attack(`${name} of a draft`, 'DOCUMENT_SYSTEM_COLUMN', text, [invoice]);
        }
        for (const [table, id, name, value] of cases) {
          await w.attack(`${name} of a draft`, 'DOCUMENT_SYSTEM_COLUMN', set(table, name, value), [
            id,
          ]);
        }
        await documentWrite(w.c, true);
        for (const [table, id, name, value] of cases) {
          expect(await outcome(w.c, set(table, name, value), [id]), name).toBe(OK);
        }
        expect(await postOutcome(w.c, invoice)).toBe(OK);
        // Posted: the state and the transaction, and only by the system.
        for (const on of [false, true]) {
          await documentWrite(w.c, on);
          for (const name of person) {
            const text = set('rt_invoice', name, `'y'`);
            await w.attack(`${name} posted, setting ${on}`, 'DOCUMENT_POSTED', text, [invoice]);
          }
          for (const [table, id, name, value] of cases) {
            for (const [what, other] of [
              ['changed', name.endsWith('line_id') ? `'${newId()}'` : `${value} || 'x'`],
              ['cleared', 'null'],
            ] as const) {
              const text = set(table, name, other);
              await w.attack(`${name} ${what}, setting ${on}`, 'DOCUMENT_POSTED', text, [id]);
            }
          }
          for (const [name, value] of later) {
            const text = set('rt_invoice', name, value);
            if (on) {
              expect(await outcome(w.c, text, [invoice]), `${name} ${value}`).toBe(OK);
            } else if (value !== `'none'`) {
              await w.attack(`${name} posted`, 'DOCUMENT_SYSTEM_COLUMN', text, [invoice]);
            }
          }
        }
      }));

    it('KD1 numbers: a number is used once per legal entity', () =>
      attacks(5, async (w) => {
        const post = `update tenant.rt_invoice set status = 'posted', number = $2,
            posted_at = now() where id = $1::uuid`;
        const first = await draftInvoice(w.c, w.tenant, w.entity);
        const other = await newEntity(w.c, w.tenant);
        expect(await postOutcome(w.c, first, 'F-1')).toBe(OK);
        await documentWrite(w.c, true);
        const again = async (what: string) => {
          const draft = await draftInvoice(w.c, w.tenant, w.entity);
          await w.attack(`posting, ${what}`, UNIQUE, post, [draft, 'F-1']);
          const row = await fullRow(w.c, 'rt_invoice', w.tenant, {
            legal_entity_id: w.entity,
            status: 'draft',
            kind: 'credit_note',
            number: 'F-1',
          });
          await w.attackPut(`a credit note, ${what}`, UNIQUE, 'rt_invoice', row);
        };
        await again('posted');
        await must(w.c, `update tenant.rt_invoice set status = 'reversed' where id = $1::uuid`, [
          first,
        ]);
        await again('reversed');
        // Drafts without a number do not meet, and another entity has its own series.
        const theirs = await draftInvoice(w.c, w.tenant, other);
        expect(await postOutcome(w.c, theirs, 'F-1')).toBe(OK);
        await documentWrite(w.c, true);
        const moved = `update tenant.rt_invoice set legal_entity_id = $2::uuid where id = $1::uuid`;
        await w.attack('its entity changed', 'DOCUMENT_POSTED', moved, [theirs, w.entity]);
        const free = await fullRow(w.c, 'rt_invoice', w.tenant, {
          legal_entity_id: w.entity,
          status: 'draft',
          number: 'F-2',
        });
        expect(await putOutcome(w.c, 'rt_invoice', free)).toBe(OK);
      }));
  });
}

it('KD1 total: every attack of the cases above was refused', () => {
  console.log(`KD1: attacked ${total.attacked}, refused ${total.refused}`);
  expect(total.refused).toBe(total.attacked);
});
