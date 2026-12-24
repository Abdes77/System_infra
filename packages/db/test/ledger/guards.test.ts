// KL2 (track T18L, docs/design/part-18.md D4 and D5): every attack with plain SQL on the promises of
// migrations 1800 to 1804 is refused, for both app roles, with the code it is due. An attack is one
// statement in a transaction of its own, with the setting of the system's own writes on (the
// strongest position an app role has), and is rolled back; the rows are compared with a copy taken
// before it. What must still pass stands beside the attacks, so a table that refuses everything fails
// here as well.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbRole, DbTarget, JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import {
  newTenantId,
  pollUntil,
  purgeTenant,
  tenantDatabases,
  withConn,
} from '../../src/testing.ts';
import { inTenant } from '../contract/support.ts';
import {
  columnsOf,
  documentWrite,
  lockPeriod,
  must,
  OK,
  otherValue,
  outcome,
  put,
  setTenant,
} from '../documents/support.ts';
import {
  ACCOUNTS,
  type Books,
  balances,
  type Draft,
  type DraftLine,
  draftEntry,
  draftRows,
  ENTRIES,
  ENTRY_DAY,
  LINES,
  mustPost,
  newAccount,
  newBooksEntity,
  openBooks,
  POST,
  postEntry,
  sale,
  summedLines,
} from './support.ts';

/** A time for columns that only need one. */
const now = '2026-03-15T10:00:00Z';

/** What was attacked, over all databases and roles; the last case judges it. */
const total = { tried: 0, passed: [] as string[] };
const judge = (name: string, got: string, code: string): void => {
  total.tried += 1;
  if (got !== code) total.passed.push(`${name}: ${got}, not ${code}`);
};

const TABLES = [ACCOUNTS, ENTRIES, LINES, 'ledger_balances'];

/** A missing grant, a missing ownership, or a right only a superuser has. */
const DENIED = 'DENIED';
const ROW_SECURITY = 'ROW_SECURITY';
/**
 * The refusal of 1515, whose guards of an entry and its lines run before every other trigger. So no
 * app role reaches the trigger of 1804 on the lines; the case of the owner below proves that one.
 */
const staysWithTenant = (table: string) => `42501 a row of ${table} stays with its tenant`;

/**
 * What refused a statement. SQLSTATE 42501 has three causes here, told apart by the message: a guard
 * (its code is the message), row security, and a missing right.
 */
function refusal(e: unknown): string {
  const { code, message } = e as { code?: unknown; message?: unknown };
  const text = String(message);
  if (code === 'P0001') return text;
  if (code !== '42501') return String(code ?? e);
  if (/^[A-Z_]+$/.test(text)) return text;
  if (text.includes('row-level security')) return ROW_SECURITY;
  return /^(permission denied|must be owner)/.test(text) ? DENIED : `42501 ${text}`;
}

/** Committed rows the attacks start from. */
interface World {
  tenant: string;
  /** Another tenant, with an account of its own. */
  other: string;
  foreign: string;
  books: Books;
  posted: Draft;
  reversed: Draft;
  /** Right as it is: `POST` posts it. */
  draft: Draft;
  /** Accounts no line uses. */
  unused: string;
  deleted: string;
  inactive: string;
  american: string;
  /** Entities: without a pack, with another pack than the accounts, with a closed period. */
  noPack: string;
  otherPack: string;
  ledgerLocked: string;
  allLocked: string;
}

interface Attack {
  name: string;
  statement: string;
  /** What refuses it with the setting `erp.document_write` on. */
  code: string;
  /** What refuses it with the setting off; left out: only tried with the setting on. */
  off?: string;
  /** The parameters, after writing what the attack needs besides the world. */
  given?: (c: SqlRunner, w: World) => unknown[] | Promise<unknown[]>;
  isolation?: string;
}

/** Leaves the tenant inside a statement, for the tenant of the parameter. */
const leave = (param: string) => `set_config('app.tenant_id', ${param}::text, true)`;

// ---------- 1. posting ----------

const pair = (w: World, over: JsonObject = {}): DraftLine[] => [
  { account: w.books.bank, debit: 100 },
  { account: w.books.sales, credit: 100, over },
];
/** Posting a draft made of these lines and header columns. */
const posting = (
  name: string,
  code: string,
  lines: (w: World) => DraftLine[],
  header: (w: World) => JsonObject = () => ({}),
): Attack => ({
  name: `post: ${name}`,
  statement: POST,
  code,
  given: async (c, w) => {
    const draft = await draftEntry(c, w.books, lines(w), header(w));
    return [draft.id, draft.number];
  },
});
/** Posting two right lines of which the second differs in these columns. */
const spoiled = (name: string, over: (w: World) => JsonObject, code = 'LEDGER_LINE'): Attack =>
  posting(name, code, (w) => pair(w, over(w)));
const headed = (name: string, code: string, header: (w: World) => JsonObject): Attack =>
  posting(name, code, (w) => pair(w), header);
/** Posting the right draft of the world with another statement than `POST`. */
const postDraft = `update tenant.${ENTRIES} set status = 'posted', number = $2::text, posted_at = now()`;
const theDraft = (_: SqlRunner, w: World) => [w.draft.id, w.draft.number];
const theDraftAndOther = (_: SqlRunner, w: World) => [w.draft.id, w.draft.number, w.other];

const born = (status: string): Attack => ({
  name: `an entry inserted as ${status}`,
  statement: `insert into tenant.${ENTRIES} (tenant_id, id, type_id, status, number, legal_entity_id,
      entry_date, currency, total, total_currency, posted_at)
    select tenant_id, $2::uuid, type_id, '${status}', $3::text, legal_entity_id,
           entry_date, currency, total, total_currency, posted_at
      from tenant.${ENTRIES} where id = $1::uuid`,
  code: 'DOCUMENT_TRANSITION',
  off: 'DOCUMENT_TRANSITION',
  given: (_, w) => [w.posted.id, newId(), `JE-${newId()}`],
});

const POSTING: Attack[] = [
  born('posted'),
  born('reversed'),
  {
    name: 'a draft made reversed',
    statement: `update tenant.${ENTRIES} set status = 'reversed', number = $2::text,
      posted_at = now() where id = $1::uuid`,
    code: 'DOCUMENT_TRANSITION',
    off: 'DOCUMENT_TRANSITION',
    given: theDraft,
  },
  {
    name: 'an empty draft posted by an upsert',
    statement: `insert into tenant.${ENTRIES} (tenant_id, id, type_id)
      values ($1::uuid, $2::uuid, $2::uuid)
      on conflict (tenant_id, id) do update
        set status = 'posted', number = 'JE-1', posted_at = now()`,
    code: 'LEDGER_UNBALANCED',
    given: async (c, w) => [w.tenant, (await draftEntry(c, w.books, [])).id],
  },
  {
    name: 'an empty draft posted by a merge',
    statement: `merge into tenant.${ENTRIES} e using (select $1::uuid as id) s on e.id = s.id
      when matched then update set status = 'posted', number = 'JE-1', posted_at = now()`,
    code: 'LEDGER_UNBALANCED',
    given: async (c, w) => [(await draftEntry(c, w.books, [])).id],
  },
  {
    name: 'a draft posted without the setting',
    statement: `with s as materialized (select set_config('erp.document_write', 'off', true) as v)
      ${postDraft} from s where id = $1::uuid and s.v = 'off'`,
    code: 'DOCUMENT_SYSTEM_COLUMN',
    given: theDraft,
  },

  posting('no line', 'LEDGER_UNBALANCED', () => []),
  posting('one line', 'LEDGER_UNBALANCED', (w) => [{ account: w.books.bank, debit: 100 }]),
  posting('1,001 lines', 'LEDGER_UNBALANCED', (w) => [
    ...Array.from({ length: 1000 }, () => ({ account: w.books.bank, debit: 1 })),
    { account: w.books.sales, credit: 1000 },
  ]),
  spoiled('a second line that is deleted', () => ({ deleted_at: now }), 'LEDGER_UNBALANCED'),
  posting('debits above credits', 'LEDGER_UNBALANCED', (w) => [
    { account: w.books.bank, debit: 100 },
    { account: w.books.sales, credit: 99 },
  ]),
  posting('credits above debits', 'LEDGER_UNBALANCED', (w) => [
    { account: w.books.bank, debit: 100 },
    { account: w.books.sales, credit: 101 },
  ]),
  headed('another total', 'LEDGER_UNBALANCED', () => ({ total: 99 })),
  headed('no total', 'LEDGER_UNBALANCED', () => ({ total: null, total_currency: null })),

  spoiled('both sides', () => ({ debit: 100, debit_currency: 'SEK', balance: 0 })),
  spoiled('no side', () => ({ credit: null, credit_currency: null, balance: 0 })),
  spoiled('two sides of zero', () => ({
    ...{ debit: 0, debit_currency: 'SEK', credit: 0, balance: 0 },
  })),
  spoiled('a negative credit', () => ({ credit: -100, balance: 100 })),
  posting('a negative debit in place of the credit', 'LEDGER_LINE', (w) => [
    { account: w.books.bank, debit: 100 },
    { account: w.books.sales, debit: -100 },
  ]),

  spoiled('another currency of the credit', () => ({ credit_currency: 'EUR' })),
  spoiled('another currency of a debit of zero', () => ({ debit: 0, debit_currency: 'EUR' })),
  spoiled('another currency of the balance', () => ({ balance_currency: 'EUR' })),
  headed('another currency of the header', 'LEDGER_LINE', () => ({
    ...{ currency: 'EUR', total_currency: 'EUR' },
  })),
  headed('another currency of the total', 'LEDGER_UNBALANCED', () => ({ total_currency: 'EUR' })),
  headed('no currency', 'LEDGER_LINE', () => ({ currency: null })),

  spoiled('another entity on a line', (w) => ({ legal_entity_id: w.noPack })),
  spoiled('no entity on a line', () => ({ legal_entity_id: null })),
  spoiled('another day on a line', () => ({ entry_date: '2026-03-16' })),
  spoiled('no day on a line', () => ({ entry_date: null })),
  spoiled('another kind on a line', () => ({ entry_kind: 'opening' })),
  spoiled('no kind on a line', () => ({ entry_kind: null })),
  spoiled('another number on a line', () => ({ entry_number: 'JE-0' })),
  spoiled('no number on a line', () => ({ entry_number: null })),
  spoiled('a line not marked posted', () => ({ posted: false })),
  spoiled('another balance', () => ({ balance: 100 })),
  spoiled('no balance', () => ({ balance: null, balance_currency: null })),

  {
    name: 'post: a header without a number',
    statement: POST,
    code: 'DOCUMENT_TRANSITION',
    given: (_, w) => [w.draft.id, null],
  },
  {
    name: 'post: a header without a time of posting',
    statement: `update tenant.${ENTRIES} set status = 'posted', number = $2::text where id = $1::uuid`,
    code: 'DOCUMENT_TRANSITION',
    given: theDraft,
  },
  headed('no entity', 'DOCUMENT_TRANSITION', () => ({ legal_entity_id: null })),
  headed('an unknown entity', 'DOCUMENT_TRANSITION', () => ({ legal_entity_id: newId() })),
  headed('no day', 'DOCUMENT_TRANSITION', () => ({ entry_date: null })),
  headed('an endless day', 'DOCUMENT_TRANSITION', () => ({ entry_date: 'infinity' })),
  headed('a deleted entry', 'DOCUMENT_TRANSITION', () => ({ deleted_at: now })),

  spoiled('no account', () => ({ account_id: null })),
  spoiled('an unknown account', () => ({ account_id: newId() }), 'LEDGER_ACCOUNT'),
  spoiled('the account of another tenant', (w) => ({ account_id: w.foreign }), 'LEDGER_ACCOUNT'),
  spoiled('a deleted account', (w) => ({ account_id: w.deleted }), 'LEDGER_ACCOUNT'),
  spoiled('an inactive account', (w) => ({ account_id: w.inactive }), 'LEDGER_ACCOUNT'),
  spoiled('an account of another pack', (w) => ({ account_id: w.american }), 'LEDGER_ACCOUNT_PACK'),
  headed('an entity without a pack', 'LEDGER_ACCOUNT_PACK', (w) => ({ legal_entity_id: w.noPack })),
  headed('an entity of another pack', 'LEDGER_ACCOUNT_PACK', (w) => ({
    legal_entity_id: w.otherPack,
  })),
  headed('a closed ledger period', 'PERIOD_LOCKED', (w) => ({ legal_entity_id: w.ledgerLocked })),
  headed('a period closed for all', 'PERIOD_LOCKED', (w) => ({ legal_entity_id: w.allLocked })),
  ...['repeatable read', 'serializable'].map(
    (isolation): Attack => ({
      name: `post: under ${isolation}, where a new lock is not seen`,
      statement: POST,
      code: 'PERIOD_LOCKED',
      isolation,
      given: theDraft,
    }),
  ),

  // The balances are written at the end of the statement: what its other parts do by then.
  {
    name: 'post: a RETURNING that leaves for another tenant',
    statement: `${postDraft} where id = $1::uuid returning ${leave('$3')}`,
    code: 'LEDGER_BALANCE_WRITE',
    given: theDraftAndOther,
  },
  {
    name: 'post: a RETURNING that leaves for no tenant',
    statement: `${postDraft} where id = $1::uuid returning ${leave(`''`)}`,
    code: 'LEDGER_BALANCE_WRITE',
    given: theDraft,
  },
  {
    name: 'post: an outer query that leaves for another tenant',
    statement: `with p as (${postDraft} where id = $1::uuid returning id)
      select ${leave('$3')} from p`,
    code: 'LEDGER_BALANCE_WRITE',
    given: theDraftAndOther,
  },
  {
    name: 'post: a RETURNING that switches row security off',
    statement: `${postDraft} where id = $1::uuid returning set_config('row_security', 'off', true)`,
    code: ROW_SECURITY,
    given: theDraft,
  },
  {
    name: 'post: a SET that leaves for another tenant',
    statement: `${postDraft}, description = ${leave('$3')} where id = $1::uuid`,
    code: 'LEDGER_UNBALANCED',
    given: theDraftAndOther,
  },
  {
    name: 'post: one statement that posts and adds a line',
    statement: `with p as (${postDraft} where id = $1::uuid returning tenant_id, id)
      insert into tenant.${LINES} (tenant_id, id, type_id, entry_id)
      select p.tenant_id, $3::uuid, $3::uuid, p.id from p`,
    code: 'DOCUMENT_POSTED',
    given: (_, w) => [w.draft.id, w.draft.number, newId()],
  },
  {
    name: 'post: one statement that posts and changes a line',
    statement: `with p as (${postDraft} where id = $1::uuid returning id)
      update tenant.${LINES} l set debit = 1, balance = 1 from p
       where l.entry_id = p.id and l.debit is not null`,
    code: 'DOCUMENT_POSTED',
    given: theDraft,
  },
  {
    name: 'post: one statement that changes a line and posts',
    statement: `with l as (update tenant.${LINES} set debit = 1, balance = 1
        where entry_id = $1::uuid and debit is not null returning entry_id)
      ${postDraft} from l where id = l.entry_id`,
    code: 'LEDGER_UNBALANCED',
    given: theDraft,
  },
];

// ---------- 2. after posting ----------

/** The bank's line of the posted entry. */
const itsLine = (w: World) => w.posted.lines[0];
const change = (table: string, what: string) =>
  `update tenant.${table} set ${what} where id = $1::uuid`;
const thePosted = (_: SqlRunner, w: World) => [w.posted.id];
const theReversed = (_: SqlRunner, w: World) => [w.reversed.id];
const thePostedLine = (_: SqlRunner, w: World) => [itsLine(w)];

/** The other tenant gets a draft with the id of an entry of the world: the posted one. */
const twin = async (c: SqlRunner, w: World, id = w.posted.id) => {
  await setTenant(c, w.other);
  const { entry } = draftRows(w.books, []);
  await put(c, ENTRIES, {
    ...{ tenant_id: w.other, id, type_id: entry.type_id },
  });
  await setTenant(c, w.tenant);
};

const POSTED: Attack[] = [
  {
    name: 'a posted entry made a draft',
    statement: change(ENTRIES, `status = 'draft'`),
    code: 'DOCUMENT_TRANSITION',
    off: 'DOCUMENT_SYSTEM_COLUMN',
    given: thePosted,
  },
  {
    name: 'a posted entry without a state',
    statement: change(ENTRIES, 'status = null'),
    code: 'DOCUMENT_TRANSITION',
    off: 'DOCUMENT_SYSTEM_COLUMN',
    given: thePosted,
  },
  ...['posted', 'draft'].map(
    (status): Attack => ({
      name: `a reversed entry made ${status}`,
      statement: change(ENTRIES, `status = '${status}'`),
      code: 'DOCUMENT_TRANSITION',
      off: 'DOCUMENT_SYSTEM_COLUMN',
      given: theReversed,
    }),
  ),
  {
    name: 'a posted entry changed while it is reversed',
    statement: change(ENTRIES, `status = 'reversed', total = 1`),
    code: 'DOCUMENT_POSTED',
    off: 'DOCUMENT_POSTED',
    given: thePosted,
  },
  {
    name: 'a posted entry posted again',
    statement: POST,
    code: 'DOCUMENT_POSTED',
    off: 'DOCUMENT_POSTED',
    given: (_, w) => [w.posted.id, 'JE-1'],
  },
  {
    name: 'a posted entry taken to another tenant',
    statement: change(ENTRIES, `tenant_id = $2::text::uuid, description = ${leave('$2')}`),
    code: staysWithTenant(ENTRIES),
    off: staysWithTenant(ENTRIES),
    given: (_, w) => [w.posted.id, w.other],
  },
  {
    name: 'a line added',
    statement: `insert into tenant.${LINES} (tenant_id, id, type_id, entry_id)
      select tenant_id, $2::uuid, type_id, id from tenant.${ENTRIES} where id = $1::uuid`,
    code: 'DOCUMENT_POSTED',
    off: 'DOCUMENT_POSTED',
    given: (_, w) => [w.posted.id, newId()],
  },
  {
    name: 'a line moved out to a draft',
    statement: change(LINES, 'entry_id = $2::uuid'),
    code: 'DOCUMENT_POSTED',
    off: 'DOCUMENT_POSTED',
    given: (_, w) => [itsLine(w), w.draft.id],
  },
  {
    name: 'a line moved in from a draft',
    statement: change(LINES, 'entry_id = $2::uuid'),
    code: 'DOCUMENT_POSTED',
    off: 'DOCUMENT_POSTED',
    given: (_, w) => [w.draft.lines[0], w.posted.id],
  },
  {
    name: 'a line taken to another tenant',
    statement: change(LINES, `tenant_id = $2::text::uuid, description = ${leave('$2')}`),
    code: staysWithTenant(LINES),
    off: staysWithTenant(LINES),
    given: (_, w) => [itsLine(w), w.other],
  },
  {
    name: 'a line taken to another tenant that has a draft of the same id',
    statement: change(LINES, `tenant_id = $2::text::uuid, description = ${leave('$2')}`),
    code: staysWithTenant(LINES),
    off: staysWithTenant(LINES),
    given: async (c, w) => {
      await twin(c, w);
      return [itsLine(w), w.other];
    },
  },
  {
    name: 'a line of a draft taken to another tenant that has a draft of the same id',
    statement: change(LINES, `tenant_id = $2::text::uuid, description = ${leave('$2')}`),
    code: staysWithTenant(LINES),
    off: staysWithTenant(LINES),
    given: async (c, w) => {
      await twin(c, w, w.draft.id);
      return [w.draft.lines[0], w.other];
    },
  },
  {
    name: 'a line changed while the statement leaves for another tenant',
    statement: change(LINES, `debit = 1, description = ${leave('$2')}`),
    code: ROW_SECURITY,
    off: ROW_SECURITY,
    given: (_, w) => [itsLine(w), w.other],
  },
  {
    name: 'a line removed',
    statement: change(LINES, 'deleted_at = now()'),
    code: 'DOCUMENT_POSTED',
    off: 'DOCUMENT_POSTED',
    given: thePostedLine,
  },
  {
    name: 'a line changed by an upsert',
    statement: `insert into tenant.${LINES} (tenant_id, id, type_id, entry_id)
      select tenant_id, $1::uuid, type_id, $2::uuid from tenant.${ENTRIES} where id = $2::uuid
      on conflict (tenant_id, id) do update set debit = 1`,
    code: 'DOCUMENT_POSTED',
    off: 'DOCUMENT_POSTED',
    // Offered as a line of the draft, so the insert itself is allowed.
    given: (_, w) => [itsLine(w), w.draft.id],
  },
  {
    name: 'the entry removed',
    statement: change(ENTRIES, 'deleted_at = now()'),
    code: 'DOCUMENT_POSTED',
    off: 'DOCUMENT_POSTED',
    given: thePosted,
  },
  ...[ENTRIES, LINES].flatMap((table): Attack[] => [
    {
      name: `${table}: the row deleted`,
      statement: `delete from tenant.${table} where id = $1::uuid`,
      code: DENIED,
      off: DENIED,
      given: table === ENTRIES ? thePosted : thePostedLine,
    },
    { name: `${table} emptied`, statement: `truncate tenant.${table}`, code: DENIED, off: DENIED },
  ]),
  {
    name: 'the reversing entry noted without the setting',
    statement: `with s as materialized (select set_config('erp.document_write', 'off', true) as v)
      update tenant.${ENTRIES} set reversed_by_id = $1::uuid from s where id = $1::uuid and s.v = 'off'`,
    code: 'DOCUMENT_SYSTEM_COLUMN',
    given: thePosted,
  },
];

// ---------- 3. balances ----------

const newMonth = `insert into tenant.ledger_balances
  (tenant_id, legal_entity_id, account_id, month, debit, lines)
  values ($1::uuid, $2::uuid, $3::uuid, $4::date, 1, 1)`;
const aMonth = (month: string) => (_: SqlRunner, w: World) => [
  w.tenant,
  w.books.entity,
  w.books.bank,
  month,
];
const BALANCES: Attack[] = [false, true].flatMap((on): Attack[] => {
  const attack = (
    name: string,
    statement: string,
    code = 'LEDGER_BALANCE_WRITE',
    given: Attack['given'] = () => [],
  ): Attack => ({
    name: `balances: ${name}, erp.ledger_balance ${on ? 'on' : 'not set'}`,
    statement,
    code,
    off: code,
    given: async (c, w) => {
      if (on) await c.query(`select set_config('erp.ledger_balance', 'on', true)`);
      return given(c, w);
    },
  });
  return [
    attack('a sum changed', 'update tenant.ledger_balances set debit = debit + 1'),
    attack('a row added', newMonth, undefined, aMonth('2026-07-01')),
    attack(
      'a row upserted',
      `${newMonth} on conflict (tenant_id, legal_entity_id, account_id, month)
         do update set debit = excluded.debit`,
      undefined,
      aMonth('2026-03-01'),
    ),
    attack(
      'a row merged',
      `merge into tenant.ledger_balances b using (select 1) s on true
         when matched then update set credit = b.credit + 1`,
    ),
    attack(
      'a row taken to another tenant',
      `update tenant.ledger_balances set tenant_id = ${leave('$1')}::uuid`,
      undefined,
      (_, w) => [w.other],
    ),
    attack('the rows deleted', 'delete from tenant.ledger_balances', DENIED),
    attack('the table emptied', 'truncate tenant.ledger_balances', DENIED),
    attack(
      'a sum changed in a block of code',
      `do $$ begin
         perform set_config('erp.ledger_balance', '${on ? 'on' : 'off'}', true);
         update tenant.ledger_balances set debit = 0;
       end $$`,
    ),
  ];
});
BALANCES.push({
  name: 'balances: a sum changed right after a posting',
  statement: 'update tenant.ledger_balances set debit = debit + 1',
  code: 'LEDGER_BALANCE_WRITE',
  given: async (c, w) => {
    await mustPost(c, w.draft);
    return [];
  },
});

// ---------- 4. the used account, and the guards themselves ----------

const onAccount = (name: string, what: string, code = 'ACCOUNT_IN_USE'): Attack => ({
  name: `a used account: ${name}`,
  statement: change(ACCOUNTS, what),
  code,
  off: code,
  given: (_, w) => [w.books.bank],
});
const ACCOUNT: Attack[] = [
  onAccount('its number', `number = 'X1'`),
  onAccount('its kind', `kind = 'liability'`),
  onAccount('its kind and statement', `kind = 'expense', report_line = 'pl.goods'`),
  onAccount('its statement', `report_line = 'pl.goods'`),
  onAccount('its pack', `pack_id = 'us'`),
  onAccount('its id', `id = '${newId()}'`),
  onAccount('removed', 'deleted_at = now()'),
  {
    ...onAccount('of an entry that is reversed', `number = 'X1'`),
    given: (_, w) => [w.books.vat],
  },
  ...['repeatable read', 'serializable'].map(
    (isolation): Attack => ({
      ...onAccount(`removed under ${isolation}`, 'deleted_at = now()'),
      isolation,
    }),
  ),
  {
    ...onAccount('its number, by an upsert', ''),
    statement: `insert into tenant.${ACCOUNTS}
        (tenant_id, id, type_id, number, name, kind, report_line, pack_id)
      select tenant_id, id, type_id, 'X1', name, kind, report_line, pack_id
        from tenant.${ACCOUNTS} where id = $1::uuid
      on conflict (tenant_id, id) do update set number = excluded.number`,
  },
  {
    ...onAccount(
      'taken to another tenant',
      `tenant_id = $2::text::uuid, note = ${leave('$2')}`,
      'LEDGER_TENANT',
    ),
    given: (_, w) => [w.books.bank, w.other],
  },
  {
    ...onAccount(
      'its number, while the statement leaves for another tenant',
      `number = 'X1', note = ${leave('$2')}`,
      ROW_SECURITY,
    ),
    given: (_, w) => [w.books.bank, w.other],
  },
  ...(['books', 'unused'] as const).map(
    (which): Attack => ({
      name: `${which === 'books' ? 'a used' : 'an unused'} account deleted`,
      statement: `delete from tenant.${ACCOUNTS} where id = $1::uuid`,
      code: DENIED,
      off: DENIED,
      given: (_, w) => [which === 'books' ? w.books.bank : w.unused],
    }),
  ),
  { name: 'the accounts emptied', statement: `truncate tenant.${ACCOUNTS}`, code: DENIED },
];

/** Several writes in one statement, and other ways to write than a plain statement. */
const COMBINED: Attack[] = [
  {
    name: 'one statement that deactivates an account and posts to it',
    statement: `with a as (update tenant.${ACCOUNTS} set active = false where id = $3::uuid returning id)
      ${postDraft} from a where ${ENTRIES}.id = $1::uuid`,
    code: 'LEDGER_ACCOUNT',
    given: (_, w) => [w.draft.id, w.draft.number, w.books.bank],
  },
  {
    name: 'one statement that posts and removes an account only it uses',
    statement: `with p as (${postDraft} where id = $1::uuid returning id)
      update tenant.${ACCOUNTS} a set deleted_at = now() from p where a.id = $3::uuid`,
    code: 'ACCOUNT_IN_USE',
    given: async (c, w) => {
      const bank = await newAccount(c, w.tenant);
      const draft = await sale(c, { ...w.books, bank }, 10);
      return [draft.id, draft.number, bank];
    },
  },
  {
    name: 'one statement that posts and writes a balance of its own',
    statement: `with p as (${postDraft} where id = $1::uuid
        returning tenant_id, legal_entity_id, set_config('erp.ledger_balance', 'on', true))
      insert into tenant.ledger_balances (tenant_id, legal_entity_id, account_id, month, debit, lines)
      select p.tenant_id, p.legal_entity_id, $3::uuid, '2026-07-01', 1, 1 from p`,
    code: 'LEDGER_BALANCE_WRITE',
    given: (_, w) => [w.draft.id, w.draft.number, w.books.bank],
  },
  {
    name: 'one statement that posts a right entry and an empty one',
    statement: `update tenant.${ENTRIES} set status = 'posted', posted_at = now(),
        number = case when id = $1::uuid then $2::text else 'JE-1' end
      where id in ($1::uuid, $3::uuid)`,
    code: 'LEDGER_UNBALANCED',
    given: async (c, w) => [w.draft.id, w.draft.number, (await draftEntry(c, w.books, [])).id],
  },
  {
    name: 'a draft posted under another id, away from its lines',
    statement: `${postDraft}, id = $3::uuid where id = $1::uuid`,
    code: 'LEDGER_UNBALANCED',
    given: (_, w) => [w.draft.id, w.draft.number, newId()],
  },
  {
    name: 'a draft posted into another tenant',
    statement: `${postDraft}, tenant_id = $3::text::uuid, description = ${leave('$3')}
      where id = $1::uuid`,
    code: staysWithTenant(ENTRIES),
    given: theDraftAndOther,
  },
  {
    name: 'an entry inserted as posted by a merge',
    statement: `merge into tenant.${ENTRIES} e using (select $1::uuid as id) s on e.id = s.id
      when not matched then insert (tenant_id, id, type_id, status, number, posted_at)
        values ($2::uuid, s.id, s.id, 'posted', 'JE-1', now())`,
    code: 'DOCUMENT_TRANSITION',
    off: 'DOCUMENT_TRANSITION',
    given: (_, w) => [newId(), w.tenant],
  },
  {
    name: 'an entry inserted as posted while the statement leaves for another tenant',
    statement: `insert into tenant.${ENTRIES} (tenant_id, id, type_id, status, number, posted_at, description)
      values ($1::uuid, $2::uuid, $2::uuid, 'posted', 'JE-1', now(), ${leave('$3')})`,
    code: 'DOCUMENT_TRANSITION',
    off: 'DOCUMENT_TRANSITION',
    given: (_, w) => [w.tenant, newId(), w.other],
  },
  {
    name: 'a posting with the number of another entry',
    statement: POST,
    code: '23505',
    given: async (c, w) => {
      const draft = await draftEntry(
        c,
        w.books,
        pair(w).map((l) => ({ ...l, over: { entry_number: w.posted.number } })),
      );
      return [draft.id, w.posted.number];
    },
  },
  {
    name: 'a posting that takes a balance past the largest number',
    statement: POST,
    code: '22003',
    given: async (c, w) => {
      const books = { ...w.books, bank: await newAccount(c, w.tenant) };
      await mustPost(c, await sale(c, books, '9223372036854775000'));
      const draft = await sale(c, books, 1000);
      return [draft.id, draft.number];
    },
  },
  {
    name: 'a line added while the statement leaves for another tenant',
    statement: `insert into tenant.${LINES} (tenant_id, id, type_id, entry_id, description)
      values ($1::uuid, $2::uuid, $2::uuid, $3::uuid, ${leave('$4')})`,
    code: ROW_SECURITY,
    off: ROW_SECURITY,
    given: (_, w) => [w.tenant, newId(), w.posted.id, w.other],
  },
  {
    name: 'a line deleted by a merge',
    statement: `merge into tenant.${LINES} l using (select $1::uuid as id) s on l.id = s.id
      when matched then delete`,
    code: DENIED,
    off: DENIED,
    given: thePostedLine,
  },
  {
    name: 'a line changed by a query inside a function of the server',
    statement: `select query_to_xml('update tenant.${LINES} set debit = 1', true, false, '')`,
    code: '0A000',
    off: '0A000',
  },
  ...TABLES.map(
    (table): Attack => ({
      name: `${table} filled by copy`,
      statement: `copy tenant.${table} from stdin`,
      code: '0A000',
      off: '0A000',
    }),
  ),
];

/** Ways around the triggers. */
const GUARDS: Attack[] = [
  `alter table tenant.${ENTRIES} disable trigger rt_ledger_entry_check`,
  `alter table tenant.ledger_balances disable trigger all`,
  `drop trigger rt_ledger_line_guard on tenant.${LINES}`,
  `alter table tenant.${ENTRIES} no force row level security`,
  `create rule r as on update to tenant.${ENTRIES} do instead nothing`,
  `create trigger t before insert on tenant.${LINES}
     for each row execute function pg_catalog.suppress_redundant_updates_trigger()`,
  `create or replace function tenant_fn.ledger_entry_check() returns trigger
     language plpgsql as 'begin return new; end'`,
  // A trigger of the session's own would write the balances from the depth the guard asks for.
  'create temporary table t (id int)',
  `create function pg_temp.f() returns trigger language plpgsql as 'begin return new; end'`,
  `create function tenant.f() returns trigger language plpgsql as 'begin return new; end'`,
  `create table public.t (id int)`,
  'set local session_replication_role = replica',
  'set local role erp_migrator',
  'set session authorization erp_migrator',
  'grant erp_migrator to current_user',
  `alter table tenant.${LINES} owner to current_user`,
  `create policy p on tenant.${LINES} using (true)`,
  `create view tenant.v as select 1 as one`,
  `alter function tenant_fn.ledger_balances_guard() security definer`,
  `update pg_catalog.pg_trigger set tgenabled = 'D'`,
].map((statement) => ({
  name: `guards: ${statement.replace(/\s+/g, ' ').slice(0, 70)}`,
  statement,
  code: DENIED,
}));

const ATTACKS: Attack[] = [...POSTING, ...POSTED, ...BALANCES, ...ACCOUNT, ...COMBINED, ...GUARDS];
const ROLES: DbRole[] = ['client', 'admin'];

/** Every row of the ledger that the transaction's tenant sees, as text. */
async function ledgerRows(c: SqlRunner): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const table of TABLES) {
    const rows = await c.query<{ row: string }>(
      `select t::text as row from tenant.${table} t order by 1`,
    );
    out[table] = rows.map((r) => r.row);
  }
  return out;
}

/** Tries an attack once in a transaction of its own that is rolled back, and counts it. */
async function tryAttack(c: SqlRunner, w: World, role: DbRole, a: Attack, on: boolean) {
  const name = `${a.name} (erp_${role}, setting ${on ? 'on' : 'off'})`;
  const code = on ? a.code : (a.off ?? a.code);
  await c.query(`begin isolation level ${a.isolation ?? 'read committed'}`);
  await setTenant(c, w.tenant);
  const params = (await a.given?.(c, w)) ?? [];
  const before = await ledgerRows(c);
  await documentWrite(c, on);
  await c.query('savepoint attack');
  let got = OK;
  try {
    await c.query(a.statement, params);
  } catch (e) {
    got = refusal(e);
    await c.query('rollback to savepoint attack');
  }
  // Only a statement that passed can have left the tenant.
  await setTenant(c, w.tenant);
  const after = await ledgerRows(c);
  await c.query('rollback');
  judge(name, got, code);
  expect(got, name).toBe(code);
  expect(after, name).toEqual(before);
}
const settings = (a: Attack) => (a.off === undefined ? [true] : [true, false]);

async function newWorld(target: DbTarget): Promise<World> {
  const [tenant, other] = [newTenantId(), newTenantId()];
  const foreign = await inTenant('client', target, other, (c) => newAccount(c, other), true);
  return inTenant(
    'client',
    target,
    tenant,
    async (c) => {
      const books = await openBooks(c, tenant);
      const posted = await sale(c, books, 100);
      await mustPost(c, posted);
      const reversed = await draftEntry(c, books, [
        { account: books.bank, debit: 50 },
        { account: books.vat, credit: 50 },
      ]);
      await mustPost(c, reversed);
      await documentWrite(c, true);
      await must(c, change(ENTRIES, `status = 'reversed'`), [reversed.id]);
      await documentWrite(c, false);
      const locked = async (area: string) => {
        const entity = await newBooksEntity(c, tenant);
        await lockPeriod(c, tenant, entity, ENTRY_DAY, area);
        return entity;
      };
      return {
        ...{ tenant, other, foreign, books, posted, reversed },
        draft: await sale(c, books, 10),
        unused: await newAccount(c, tenant),
        deleted: await newAccount(c, tenant, { deleted_at: now }),
        inactive: await newAccount(c, tenant, { active: false }),
        american: await newAccount(c, tenant, { pack_id: 'us' }),
        noPack: await newBooksEntity(c, tenant, null),
        otherPack: await newBooksEntity(c, tenant, 'us'),
        ledgerLocked: await locked('ledger'),
        allLocked: await locked('all'),
      };
    },
    true,
  );
}

// The last case judges the others, so the order stays also under `--sequence.shuffle`.
describe('the guarantee of the database', { shuffle: false }, () => {
  for (const db of tenantDatabases()) {
    describe(`attacks on the ledger (${db.id})`, () => {
      let world: World;
      let committed: Record<string, string[]>;
      const read = (tenant: string) => inTenant('client', db.target, tenant, ledgerRows);
      beforeAll(async () => {
        world = await newWorld(db.target);
        committed = await read(world.tenant);
      });
      afterAll(async () => {
        if (!world) return;
        await purgeTenant(world.tenant);
        await purgeTenant(world.other);
      });

      describe.each(ROLES)('as erp_%s', (role) => {
        it.each(ATTACKS)('$name', (a) =>
          withConn(role, db.target, async (c) => {
            for (const on of settings(a)) await tryAttack(c, world, role, a, on);
          }),
        );

        // The columns come from the catalog, so one added later is attacked too.
        it.each([
          ['posted', ENTRIES],
          ['reversed', ENTRIES],
          ['posted', LINES],
          ['reversed', LINES],
        ] as const)('no fixed column of a %s entry changes: %s', (state, table) =>
          withConn(role, db.target, async (c) => {
            const free = ['status', 'reversed_by_id', 'version', 'updated_at', 'updated_by'];
            const id = table === ENTRIES ? world[state].id : world[state].lines[0];
            const [row] = await inTenant(role, db.target, world.tenant, (one) =>
              one.query<{ r: JsonObject }>(
                `select to_jsonb(t) as r from tenant.${table} t where id = $1::uuid`,
                [id],
              ),
            );
            for (const column of await columnsOf(c, table)) {
              const { name } = column;
              if (table === ENTRIES && free.includes(name)) continue;
              const codes: Record<string, string> = {
                tenant_id: staysWithTenant(table),
                entry_id: 'DOCUMENT_PARENT',
              };
              const code = codes[name] ?? 'DOCUMENT_POSTED';
              const values = [otherValue(column), ...(row?.r[name] === null ? [] : ['null'])];
              for (const value of values) {
                const attack: Attack = {
                  name: `${table}.${name} of a ${state} entry = ${value}`,
                  statement: change(table, `"${name}" = ${value}`),
                  code,
                  off: code,
                  given: () => [id],
                };
                for (const on of settings(attack)) await tryAttack(c, world, role, attack, on);
              }
            }
          }),
        );
      });

      // Two fences hold a line in its tenant for an app role: 1515, then 1804. The owner of the tables
      // passes the first one, and so shows that the second one holds without it.
      it('the trigger of 1804 alone keeps a line in its tenant: as the owner', () =>
        inTenant('migrator', db.target, world.tenant, async (c) => {
          await twin(c, world);
          const before = await ledgerRows(c);
          await c.query('savepoint attack');
          const statement = change(
            LINES,
            `tenant_id = $2::text::uuid, description = ${leave('$2')}`,
          );
          const got = await c
            .query(statement, [itsLine(world), world.other])
            .then(() => OK, refusal);
          judge('a line taken to another tenant by the owner', got, 'LEDGER_TENANT');
          expect(got).toBe('LEDGER_TENANT');
          await c.query('rollback to savepoint attack');
          await setTenant(c, world.tenant);
          expect(await ledgerRows(c)).toEqual(before);
        }));

      it('leave every committed row as it was', async () => {
        expect(await read(world.tenant)).toEqual(committed);
      });
    });

    describe(`what stays allowed (${db.id})`, () => {
      const withBooks = (role: DbRole, fn: (c: SqlRunner, books: Books) => Promise<void>) => {
        const tenant = newTenantId();
        return inTenant(role, db.target, tenant, async (c) => fn(c, await openBooks(c, tenant)));
      };

      it.each(ROLES)('erp_%s posts 1,000 lines, reverses, and the balances add up', (role) =>
        withBooks(role, async (c, books) => {
          const lines = Array.from({ length: 1000 }, (_, i) =>
            i % 2 ? { account: books.sales, credit: 5 } : { account: books.bank, debit: 5 },
          );
          const draft = await draftEntry(c, books, lines);
          expect(await postEntry(c, draft)).toBe(OK);
          await documentWrite(c, true);
          const reversed = `status = 'reversed', reversed_by_id = $1::uuid`;
          expect(await outcome(c, change(ENTRIES, reversed), [draft.id])).toBe(OK);
          expect(await balances(c)).toEqual(await summedLines(c));
        }),
      );

      it.each(ROLES)('erp_%s changes an account no posted line uses', (role) =>
        withBooks(role, async (c, books) => {
          await sale(c, { ...books, bank: books.vat }, 5);
          for (const what of [
            `number = 'X1'`,
            `kind = 'expense', report_line = 'pl.goods'`,
            `pack_id = 'us'`,
            'deleted_at = now()',
          ]) {
            expect(await outcome(c, change(ACCOUNTS, what), [books.bank]), what).toBe(OK);
          }
        }),
      );

      it('a finished posting leaves the balance setting off, also one that found it on', () =>
        withBooks('client', async (c, books) => {
          const setting = async () =>
            (await c.query(`select current_setting('erp.ledger_balance', true) as v`))[0]?.v;
          await mustPost(c, await sale(c, books, 1));
          expect(await setting()).toBe('off');
          await c.query(`select set_config('erp.ledger_balance', 'on', true)`);
          await mustPost(c, await sale(c, books, 1));
          expect(await setting()).toBe('off');
        }));
    });

    describe(`two sessions at once (${db.id})`, () => {
      type Act = (c: SqlRunner) => Promise<string>;
      /**
       * `first` keeps its transaction open until `second`, in another session, waits for it; then
       * both commit. A second session that never waits, or answers before that, fails the case.
       */
      const race = async (tenant: string, first: Act, second: Act): Promise<string[]> =>
        withConn('client', db.target, async (one) => {
          await one.query('begin');
          await setTenant(one, tenant);
          const got = await first(one);
          const [me] = await one.query<{ pid: number }>('select pg_backend_pid() as pid');
          const waiting = inTenant('client', db.target, tenant, second, true);
          waiting.catch(() => {});
          // Asked from outside: in a transaction the list of sessions would stay as first read.
          await withConn('migrator', db.target, (watch) =>
            pollUntil(async () => {
              const [row] = await watch.query<{ n: number }>(
                `select count(*)::int as n from pg_stat_activity
                  where $1::int = any (pg_blocking_pids(pid))`,
                [me?.pid],
              );
              return Number(row?.n) > 0;
            }),
          );
          await one.query('commit');
          return [got, await waiting];
        });
      /** Committed books with two drafts on the same accounts, removed afterwards. */
      const withDrafts = async (
        fn: (tenant: string, books: Books, drafts: [Draft, Draft]) => Promise<void>,
        already = 0,
      ) => {
        const tenant = newTenantId();
        const commit = <T>(work: (c: SqlRunner) => Promise<T>) =>
          inTenant('client', db.target, tenant, work, true);
        try {
          const books = await commit((c) => openBooks(c, tenant));
          const drafts = await commit(async (c): Promise<[Draft, Draft]> => {
            for (let i = 0; i < already; i++) await mustPost(c, await sale(c, books, 7));
            return [await sale(c, books, 100), await sale(c, books, 20)];
          });
          await fn(tenant, books, drafts);
        } finally {
          await purgeTenant(tenant);
        }
      };
      const post =
        (draft: Draft): Act =>
        (c) =>
          postEntry(c, draft);
      const ledger = (tenant: string) =>
        inTenant('client', db.target, tenant, async (c) => ({
          sums: (await balances(c)).map((b) => [b.debit, b.credit, b.lines]).sort(),
          same: JSON.stringify(await balances(c)) === JSON.stringify(await summedLines(c)),
        }));

      it.each([
        ['removed', 'deleted_at = now()'],
        ['renumbered', `number = 'X1'`],
      ])('an account is not %s while a posting that uses it is open', (name, what) =>
        withDrafts(async (tenant, books, [draft]) => {
          const [first, second] = await race(tenant, post(draft), (c) =>
            outcome(c, change(ACCOUNTS, what), [books.sales]),
          );
          expect(first).toBe(OK);
          judge(`two sessions: a used account ${name}`, String(second), 'ACCOUNT_IN_USE');
          expect(second).toBe('ACCOUNT_IN_USE');
        }),
      );

      it('a line is not changed while the posting of its entry is open', () =>
        withDrafts(async (tenant, _books, [draft]) => {
          const [first, second] = await race(tenant, post(draft), async (c) => {
            await documentWrite(c, true);
            return outcome(c, change(LINES, 'debit = 1'), [draft.lines[0]]);
          });
          expect(first).toBe(OK);
          judge('two sessions: a line changed', String(second), 'DOCUMENT_POSTED');
          expect(second).toBe('DOCUMENT_POSTED');
          expect((await ledger(tenant)).same).toBe(true);
        }));

      it.each([
        ['line', 'removed', LINES, 'deleted_at = now()', 'LEDGER_UNBALANCED'],
        ['line', 'given another number', LINES, `entry_number = 'JE-0'`, 'LEDGER_LINE'],
        ['entry', 'given another total', ENTRIES, 'total = 1', 'LEDGER_UNBALANCED'],
        ['entry', 'removed', ENTRIES, 'deleted_at = now()', 'DOCUMENT_TRANSITION'],
      ])('a posting waits for a %s that is %s and is refused', (row, name, table, what, code) =>
        withDrafts(async (tenant, _books, [draft]) => {
          const id = table === ENTRIES ? draft.id : draft.lines[0];
          const [first, second] = await race(
            tenant,
            async (c) => {
              await documentWrite(c, true);
              return outcome(c, change(table, what), [id]);
            },
            post(draft),
          );
          expect(first).toBe(OK);
          judge(`two sessions: a posting behind a ${row} ${name}`, String(second), code);
          expect(second).toBe(code);
          expect((await ledger(tenant)).sums).toEqual([]);
        }),
      );

      it.each([0, 1])(
        'two entries on the same accounts are both posted and add up (%i before them)',
        (already) =>
          withDrafts(async (tenant, _books, [a, b]) => {
            expect(await race(tenant, post(a), post(b))).toEqual([OK, OK]);
            const sum = String(120 + 7 * already);
            expect(await ledger(tenant)).toEqual({
              sums: [
                ['0', sum, 2 + already],
                [sum, '0', 2 + already],
              ],
              same: true,
            });
          }, already),
      );

      it('the same entry is posted once', () =>
        withDrafts(async (tenant, _books, [draft]) => {
          const [first, second] = await race(tenant, post(draft), post(draft));
          expect(first).toBe(OK);
          judge('two sessions: the same entry posted', String(second), 'DOCUMENT_POSTED');
          expect(second).toBe('DOCUMENT_POSTED');
          expect(await ledger(tenant)).toEqual({
            sums: [
              ['0', '100', 1],
              ['100', '0', 1],
            ],
            same: true,
          });
        }));
    });
  }

  it('KL2: every attack was refused with its code', () => {
    const refused = total.tried - total.passed.length;
    process.stdout.write(`KL2: ${refused} of ${total.tried} refused\n`);
    expect(total.passed).toEqual([]);
    expect(refused).toBe(total.tried);
    expect(total.tried).toBeGreaterThanOrEqual(60);
  });
});
