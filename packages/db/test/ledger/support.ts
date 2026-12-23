// Shared by the tests of the journal (track T18L, docs/design/part-18.md 3.1, migration 1802): an
// entity that keeps books by the Swedish pack, its accounts, and drafts that can be posted by plain
// SQL as an app role. Every draft is right as it is made; a test spoils one part of it.
import type { JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { documentWrite, must, newEntity, outcome, put } from '../documents/support.ts';
import { tenantRows } from '../tenant-rows.ts';

export const ENTRIES = 'rt_ledger_entry';
export const LINES = 'rt_ledger_line';
export const ACCOUNTS = 'rt_ledger_account';
/** The day of a draft that names none. */
export const ENTRY_DAY = '2026-03-15';

export interface Books {
  tenant: string;
  entity: string;
  /** Three accounts of the entity's pack: an asset, an income and a liability. */
  bank: string;
  sales: string;
  vat: string;
}

/** A new account of the pack `se`; answers its id. */
export async function newAccount(
  c: SqlRunner,
  tenantId: string,
  over: JsonObject = {},
): Promise<string> {
  const row = { ...(tenantRows.rt_ledger_account?.(tenantId).row as JsonObject), ...over };
  await put(c, ACCOUNTS, row);
  return String(row.id);
}

/** A new legal entity with the pack applied (null: without one); answers its id. */
export async function newBooksEntity(
  c: SqlRunner,
  tenantId: string,
  pack: string | null = 'se',
): Promise<string> {
  const entity = await newEntity(c, tenantId);
  if (pack !== null) {
    await put(c, 'country_pack_entities', {
      tenant_id: tenantId,
      legal_entity_id: entity,
      pack_id: pack,
      pack_version: '2026-01-01',
    });
  }
  return entity;
}

/** An entity with its pack and three accounts. */
export async function openBooks(c: SqlRunner, tenantId: string): Promise<Books> {
  return {
    tenant: tenantId,
    entity: await newBooksEntity(c, tenantId),
    bank: await newAccount(c, tenantId),
    sales: await newAccount(c, tenantId, { kind: 'income', report_line: 'pl.revenue' }),
    vat: await newAccount(c, tenantId, { kind: 'liability', report_line: 'bs.vat.output' }),
  };
}

/** One line of a draft; a side left out stays null. Amounts above 2^53 are written as text. */
export interface DraftLine {
  account: string;
  debit?: number | string;
  credit?: number | string;
  /** Columns that differ from the right line. */
  over?: JsonObject;
}

export interface Draft {
  id: string;
  /** The number its lines carry; `postEntry` gives it to the entry. */
  number: string;
  lines: string[];
}

/** The rows of a draft whose lines already carry the copies of the entry they need to be posted. */
export function draftRows(
  books: Books,
  lines: readonly DraftLine[],
  over: JsonObject = {},
): { entry: JsonObject & { id: string }; lines: (JsonObject & { id: string })[]; number: string } {
  const number = `JE-${newId()}`;
  const total = lines.reduce((sum, l) => sum + BigInt(l.debit ?? 0), 0n);
  const entry = {
    tenant_id: books.tenant,
    id: newId(),
    type_id: newId(),
    kind: 'manual',
    legal_entity_id: books.entity,
    entry_date: ENTRY_DAY,
    currency: 'SEK',
    total: String(total),
    total_currency: 'SEK',
    ...over,
  };
  const type = newId();
  const side = (name: 'debit' | 'credit', amount: number | string | undefined): JsonObject =>
    amount === undefined ? {} : { [name]: String(amount), [`${name}_currency`]: 'SEK' };
  return {
    entry,
    number,
    lines: lines.map((l, i) => ({
      tenant_id: books.tenant,
      id: newId(),
      type_id: type,
      entry_id: entry.id,
      position: i + 1,
      account_id: l.account,
      ...side('debit', l.debit),
      ...side('credit', l.credit),
      legal_entity_id: entry.legal_entity_id,
      entry_date: entry.entry_date,
      entry_kind: entry.kind,
      entry_number: number,
      posted: true,
      balance: String(BigInt(l.debit ?? 0) - BigInt(l.credit ?? 0)),
      balance_currency: 'SEK',
      ...l.over,
    })),
  };
}

/** Writes a draft with its lines as the system does; it leaves the setting off. */
export async function draftEntry(
  c: SqlRunner,
  books: Books,
  lines: readonly DraftLine[],
  over: JsonObject = {},
): Promise<Draft> {
  const rows = draftRows(books, lines, over);
  await documentWrite(c, true);
  await put(c, ENTRIES, rows.entry);
  if (rows.lines.length > 0) {
    // One statement, so a draft of a thousand lines is quick too. A column no line names keeps its
    // default; one that only some name is null in the others.
    const columns = [...new Set(rows.lines.flatMap((l) => Object.keys(l)))].join(', ');
    await c.query(
      `insert into tenant.${LINES} (${columns}) select ${columns}
         from jsonb_populate_recordset(null::tenant.${LINES}, $1::text::jsonb)`,
      [JSON.stringify(rows.lines)],
    );
  }
  await documentWrite(c, false);
  return { id: rows.entry.id, number: rows.number, lines: rows.lines.map((l) => l.id) };
}

/** Bank against sales: the smallest entry there is. */
export function sale(
  c: SqlRunner,
  books: Books,
  amount: number | string,
  over: JsonObject = {},
): Promise<Draft> {
  return draftEntry(
    c,
    books,
    [
      { account: books.bank, debit: amount },
      { account: books.sales, credit: amount },
    ],
    over,
  );
}

/** The statement of a posting: `$1` the entry's id, `$2` its number. */
export const POST = `update tenant.${ENTRIES}
  set status = 'posted', number = $2, posted_at = now() where id = $1::uuid`;

/** What posting the draft answers, `ok` or the code; it leaves the setting off. */
export async function postEntry(c: SqlRunner, draft: Draft): Promise<string> {
  await documentWrite(c, true);
  const got = await outcome(c, POST, [draft.id, draft.number]);
  await documentWrite(c, false);
  return got;
}

/** Posts a draft that must pass. */
export async function mustPost(c: SqlRunner, draft: Draft): Promise<void> {
  await documentWrite(c, true);
  await must(c, POST, [draft.id, draft.number]);
  await documentWrite(c, false);
}

export interface Balance {
  account: string;
  month: string;
  debit: string;
  credit: string;
  lines: number;
}

/** The balances the transaction's tenant sees, by account and month; amounts as text. */
export function balances(c: SqlRunner): Promise<Balance[]> {
  return c.query<Balance & Record<string, unknown>>(
    `select account_id::text as account, month::text as month, debit::text as debit,
            credit::text as credit, lines
       from tenant.ledger_balances order by account_id, month`,
  );
}

/** The balances as the lines of the entries that are no draft add up to them. */
export function summedLines(c: SqlRunner): Promise<Balance[]> {
  return c.query<Balance & Record<string, unknown>>(
    `select l.account_id::text as account, to_char(e.entry_date, 'YYYY-MM-01') as month,
            coalesce(sum(l.debit), 0)::text as debit, coalesce(sum(l.credit), 0)::text as credit,
            count(*)::int as lines
       from tenant.${LINES} l
       join tenant.${ENTRIES} e on e.tenant_id = l.tenant_id and e.id = l.entry_id
      where e.status <> 'draft' and l.deleted_at is null
      group by l.account_id, 2 order by l.account_id, 2`,
  );
}
