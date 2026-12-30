// The system's own writes (store/documents.ts, step T15DS08) on the tables of the ledger, where the
// work of two tracks meets: an empty result of a stored formula on a column that takes no null is
// the default of the column (records.md §6.9), and a posting written this way passes every guard of
// the migrations 1510, 1515, 1802 and 1804 and leaves its balances. Each case has a tenant of its own.
//
// Today no formula stands on such a column of a document: `kind` of an entry, `not null default
// 'manual'`, is the system's. In the registry of this file it is a person's and names its default, as
// each such column must (store/documents triggers.test.ts holds the registry to the catalog).
import type { TestTenant } from '@erp/db';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { balances, openBooks, summedLines } from '../../../db/test/ledger/support.ts';
import type { FieldDef } from '../../src/contract.ts';
import { schemaIssues, type TypedTableDef } from '../../src/model/index.ts';
import {
  insertSystemRows,
  lockDocument,
  takePostingNumber,
  writeSystemColumns,
} from '../../src/system.ts';
import {
  actor,
  asSystem,
  autoNumberOf,
  byId,
  documentWorld,
  fieldOf,
  ISSUED,
  typeByKey,
} from '../documents/support.ts';
import { LEDGER_IDS, ledgerSchema } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

vi.mock('../../src/model/typed-tables/ledger.ts', async (original) => {
  const { LEDGER_TABLES } = await original<{ LEDGER_TABLES: TypedTableDef[] }>();
  return {
    LEDGER_TABLES: LEDGER_TABLES.map((t) =>
      t.table === 'rt_ledger_entry'
        ? { ...t, columns: { ...t.columns, kind: { kind: 'text', default: 'manual' } } }
        : t,
    ),
  };
});

const tenants: TestTenant[] = [];
afterEach(async () => {
  for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
});

/** The world of the documents with the ledger's types beside them; `kind` of an entry is computed. */
async function world() {
  const w = await documentWorld(tenants, (schema) => {
    const { types } = ledgerSchema({ ...LEDGER_IDS, company: typeByKey(schema, 'company').id });
    schema.types.push(...types.filter((t) => t.key !== 'company'));
    const entry = typeByKey(schema, 'ledger_entry');
    const kind = fieldOf(entry, 'kind') as FieldDef;
    kind.type = 'text';
    delete kind.options;
    kind.computed = { formula: 'IF(source_ref = "first", "opening", "")' };
    fieldOf(entry, 'number').autoNumber = autoNumberOf(entry, {
      ...{ at: 'post', pattern: 'JE-{YYYY}-{seq:4}' },
      ...{ date: 'entry_date', per: 'legal_entity' },
    });
  });
  expect(schemaIssues(w.schema)).toEqual([]);
  return {
    ...w,
    entry: typeByKey(w.schema, 'ledger_entry'),
    entryLine: typeByKey(w.schema, 'ledger_line'),
  };
}

describe('an empty result of a stored formula, on a column that takes no null', () => {
  it('ledger system write: the default of the column, in an insert, an update and the history', async () => {
    const w = await world();
    const { entry } = w;
    const [none, first] = (await asSystem(w, (c) =>
      insertSystemRows(
        c,
        entry.id,
        [{}, { source_ref: 'first' }].map((v) => ({ values: byId(entry, v) })),
      ),
    )) as [string, string];
    const stateOf = async (id: string) => {
      const { row, history } = await w.everything(entry, id);
      return [row?.kind, history.at(-1)?.changes];
    };
    const [kind, ref] = [fieldOf(entry, 'kind').id, fieldOf(entry, 'source_ref').id];
    expect(await stateOf(none)).toEqual([
      'manual',
      expect.objectContaining({ [kind]: [null, 'manual'] }),
    ]);
    expect(await stateOf(first)).toEqual([
      'opening',
      expect.objectContaining({ [kind]: [null, 'opening'] }),
    ]);
    const write = (id: string, source_ref: string | null) =>
      asSystem(w, (c) => writeSystemColumns(c, entry.id, id, byId(entry, { source_ref })));
    // The write that empties the result, and one that leaves it empty: no change of the column.
    expect((await write(first, null)).values[kind]).toBe('manual');
    expect(await stateOf(first)).toEqual([
      'manual',
      { [ref]: ['first', null], [kind]: ['opening', 'manual'] },
    ]);
    expect((await write(none, 'second')).values[kind]).toBe('manual');
    expect(await stateOf(none)).toEqual(['manual', { [ref]: [null, 'second'] }]);
  });
});

describe('a posting of the ledger through the system writes', () => {
  it('ledger system write: numbered, posted, with its balances', async () => {
    const w = await world();
    const { entry, entryLine } = w;
    const books = await w.owner((c) => openBooks(c, w.tenant.tenantId));
    const sek = (amount: number) => ({ amount, currency: 'SEK' });
    const id = await asSystem(w, async (c) => {
      const [made] = await insertSystemRows(c, entry.id, [
        {
          values: byId(entry, {
            ...{ legal_entity: books.entity, entry_date: ISSUED, description: 'Sale' },
            ...{ currency: 'SEK', total: sek(100) },
          }),
        },
      ]);
      const row = await lockDocument(c, entry.id, made as string);
      if (!row) throw new Error('no entry');
      const number = await takePostingNumber(c, entry.id, row);
      const line = (account: string, side: 'debit' | 'credit') => ({
        values: byId(entryLine, {
          ...{ entry: row.id, account, [side]: sek(100) },
          ...{ balance: sek(side === 'debit' ? 100 : -100), posted: true },
          ...{ legal_entity: books.entity, entry_date: ISSUED },
          ...{ entry_kind: 'manual', entry_number: number.value },
        }),
      });
      await insertSystemRows(c, entryLine.id, [
        line(books.bank, 'debit'),
        line(books.sales, 'credit'),
      ]);
      await writeSystemColumns(c, entry.id, row.id, {
        ...byId(entry, {
          status: 'posted',
          posted_at: `${ISSUED}T10:00:00.000Z`,
          posted_by: actor.userId,
        }),
        [number.fieldId]: number.value,
      });
      return row.id;
    });
    const { row } = await w.everything(entry, id);
    expect(row).toMatchObject({
      status: 'posted',
      number: 'JE-2026-0001',
      kind: 'manual',
      version: 2,
    });
    await w.owner(async (c) => {
      const sums = await balances(c);
      expect(sums.map((b) => [b.debit, b.credit, b.lines]).sort()).toEqual([
        ['0', '100', 1],
        ['100', '0', 1],
      ]);
      expect(sums).toEqual(await summedLines(c));
    });
  });
});
