// The cases of the ledger's permission matrix (docs/design/part-18.md section 5, K2 cases 1 to 4;
// autobuild/SPEC.md Q18.33; step T18LS15; KPI K2 beside the frozen `../contract/matrix.test.ts`) and
// what each must answer. Written from the rules as they are stated, not from the contract, the
// handlers, the template or the tables, and it imports nothing. The rules, and where they stand:
//
//   - the procedures belong to the feature `ledger.core`: without it they are not there, for anybody,
//     an admin included (case 1);
//   - `chart.install` and `settings.set` are an admin's: the grant `customize`, and no other grant in
//     its place; installing also makes accounts, so it needs `create` on them (4.2);
//   - the settings name accounts, so nobody gets them who reads no account (docs/DECISIONS.md, T18LS14);
//   - posting and reversing are the named action `post` on the entry type, not the right to change an
//     entry (D12); the admin and the finance role of the template have it with every right on the
//     ledger, the sales and the viewer role have nothing of it;
//   - a person who may read no record of a type is refused (`FORBIDDEN`), one who may not read this
//     record gets the answer of a record that is not there (`NOT_FOUND`), and that comes first
//     (permissions.md 3.1, 3.2, 4.3);
//   - an entry made from a source is corrected there (D13);
//   - the values the system writes are nobody's to send: they are ignored (records.md 6.8, 6.9), and a
//     posted entry and its lines never change (D4), nor what a used account is (3.1);
//   - the monthly balances answer only who could add up every line themselves (D9, D10).

// ---------- case 1: who calls what ----------

export const PROCEDURES = [
  'ledger.chart.install',
  'ledger.settings.get',
  'ledger.settings.set',
  'ledger.entries.check',
  'ledger.entries.post',
  'ledger.entries.reverse',
] as const;
export type LedgerProcedure = (typeof PROCEDURES)[number];

/** What a role holds of the ledger, as the four of the template are meant and the others are made. */
interface Rights {
  customize: boolean;
  /** Reads and makes accounts, entries and lines. */
  books: boolean;
  post: boolean;
}
const rights = (customize: boolean, books: boolean, post: boolean): Rights => ({
  ...{ customize, books, post },
});
export const ROLES = {
  // Of the template.
  admin: rights(true, true, true),
  finance: rights(false, true, true),
  sales: rights(false, false, false),
  viewer: rights(false, false, false),
  /** Every right on the ledger's records without a condition, but not the action. */
  clerk: rights(false, true, false),
  /** `customize` and nothing of the ledger. */
  designer: rights(true, false, false),
  /** Every grant there is but `customize`, and all of the ledger. */
  builder: rights(false, true, true),
} as const satisfies Record<string, Rights>;
export type RoleName = keyof typeof ROLES;
export const ROLE_NAMES = Object.keys(ROLES) as RoleName[];

export interface CallCase {
  procedure: LedgerProcedure;
  role: RoleName;
  feature: 'on' | 'off';
}
/** `ok`, or the code of the refusal. */
export type CallOutcome = 'ok' | 'NOT_FOUND' | 'FORBIDDEN';

export const callCases = (): CallCase[] =>
  (['on', 'off'] as const).flatMap((feature) =>
    ROLE_NAMES.flatMap((role) => PROCEDURES.map((procedure) => ({ procedure, role, feature }))),
  );

export function expectedCall({ procedure, role, feature }: CallCase): CallOutcome {
  if (feature === 'off') return 'NOT_FOUND';
  const { customize, books, post }: Rights = ROLES[role];
  const admins = procedure === 'ledger.chart.install' || procedure === 'ledger.settings.set';
  if (admins && !customize) return 'FORBIDDEN';
  // Without the books: no account to read or make, and no entry to read.
  if (!books) return 'FORBIDDEN';
  const posts = procedure === 'ledger.entries.post' || procedure === 'ledger.entries.reverse';
  return posts && !post ? 'FORBIDDEN' : 'ok';
}

// ---------- case 2: what a person's save cannot do ----------

export const TYPES = ['ledger_account', 'ledger_entry', 'ledger_line'] as const;
export type TypeKey = (typeof TYPES)[number];

/** The fields a person fills in, and those only the system writes (3.1, L3; the number a line shows). */
export const FIELDS: Record<TypeKey, { person: readonly string[]; system: readonly string[] }> = {
  ledger_account: {
    person: ['number', 'name', 'kind', 'report_line', 'sru_code', 'tax_code', 'active', 'note'],
    system: ['pack'],
  },
  ledger_entry: {
    person: ['legal_entity', 'entry_date', 'description', 'reference', 'attachments'],
    system: [
      ...['kind', 'status', 'number', 'source', 'source_id', 'source_ref', 'reverses'],
      ...['reversed_by', 'currency', 'total', 'posted_at', 'posted_by'],
    ],
  },
  ledger_line: {
    person: [
      ...['entry', 'position', 'account', 'description', 'debit', 'credit', 'amount_currency'],
      ...['cost_center', 'project', 'partner', 'vat_number', 'tax_code'],
    ],
    system: [
      ...['legal_entity', 'entry_date', 'entry_kind', 'entry_number', 'posted', 'balance'],
      'vat_role',
    ],
  },
};

/** A posted entry, one that was reversed, and the reversal. */
export const CLOSED = ['posted', 'reversed', 'reversal'] as const;
export type ClosedState = (typeof CLOSED)[number];
export const CLOSED_WRITES = [
  'update the entry',
  'remove the entry',
  'update a line',
  'remove a line',
  'add a line',
  "move a draft's line into it",
] as const;
export type ClosedWrite = (typeof CLOSED_WRITES)[number];
/** Who may change records of the ledger; `clerk` alone holds `update` and `delete` without condition. */
export const WRITERS = ['admin', 'finance', 'clerk'] as const satisfies readonly RoleName[];
export type Writer = (typeof WRITERS)[number];

export interface ClosedCase {
  role: Writer;
  state: ClosedState;
  write: ClosedWrite;
}
export const closedCases = (): ClosedCase[] =>
  WRITERS.flatMap((role) =>
    CLOSED.flatMap((state) => CLOSED_WRITES.map((write) => ({ role, state, write }))),
  );

/** The refusal: `FORBIDDEN`, or `document_posted` at the field that was sent (`id` for a removal). */
export function expectedClosed({ role, write }: ClosedCase): 'FORBIDDEN' | { path: string } {
  switch (write) {
    // `create` has no condition, and a draft's line passes the one on `update`.
    case 'add a line':
    case "move a draft's line into it":
      return { path: 'entry' };
    default:
      // The template's roles change and remove drafts only, and that is judged before the document.
      if (role !== 'clerk') return 'FORBIDDEN';
      return { path: write.startsWith('update') ? 'description' : 'id' };
  }
}

/** Changes of an asset account of the cash line, and the fields that are refused once it is used. */
export const ACCOUNT_CHANGES = {
  number: { values: { number: 'K2-18' }, held: ['number'] },
  kind: { values: { kind: 'liability' }, held: ['kind'] },
  'number and kind': { values: { number: 'K2-19', kind: 'liability' }, held: ['number', 'kind'] },
  statement: {
    values: { kind: 'income', report_line: 'pl.revenue' },
    held: ['kind', 'report_line'],
  },
  removal: { values: null, held: ['id'] },
  name: { values: { name: 'Renamed' }, held: [] },
  'line of the same statement': { values: { report_line: 'bs.assets.receivables' }, held: [] },
  inactive: { values: { active: false }, held: [] },
} as const satisfies Record<string, { values: object | null; held: readonly string[] }>;
export type AccountChange = keyof typeof ACCOUNT_CHANGES;

// ---------- case 3: the action on one entry ----------

export const ENTRY_KINDS = [
  ...['manual', 'opening', 'invoice', 'credit_note', 'payment', 'payment_void', 'reversal'],
] as const;
export const ACCESS = {
  'the action': 'may',
  'the action on entries like this one': 'may',
  'the action on other entries only': 'may not',
  'every right but the action': 'may not',
  'the action, and read of other entries only': 'unseen',
  'no action, and read of other entries only': 'unseen',
  'the action, and read of no entry': 'may not',
} as const;
export type Access = keyof typeof ACCESS;
export const ACCESSES = Object.keys(ACCESS) as Access[];

export interface EntryCase {
  procedure: 'post' | 'reverse';
  kind: (typeof ENTRY_KINDS)[number];
  access: Access;
}
export type EntryOutcome = 'ok' | 'FORBIDDEN' | 'NOT_FOUND' | 'use_source' | 'not_reversible';

/** A reversal is never a draft, so nobody can ask to post one. */
export const entryCases = (): EntryCase[] =>
  (['post', 'reverse'] as const).flatMap((procedure) =>
    ENTRY_KINDS.filter((kind) => procedure === 'reverse' || kind !== 'reversal').flatMap((kind) =>
      ACCESSES.map((access) => ({ procedure, kind, access })),
    ),
  );

export function expectedEntry({ kind, access }: EntryCase): EntryOutcome {
  if (ACCESS[access] === 'unseen') return 'NOT_FOUND';
  if (ACCESS[access] === 'may not') return 'FORBIDDEN';
  if (kind === 'reversal') return 'not_reversible';
  return kind === 'manual' || kind === 'opening' ? 'ok' : 'use_source';
}

// ---------- case 4: which engine answers ----------

/** What a role is told of the sums: by which engine and of which lines, or why it is refused. */
export type SumsOutcome =
  | { engine: 'balances' | 'records'; lines: 'every line' | 'of the cost centre' }
  | { refused: 'ledger_fields_hidden' | null };

const FULL: SumsOutcome = { engine: 'balances', lines: 'every line' };
const ADDED_UP: SumsOutcome = { engine: 'records', lines: 'every line' };
const HIDDEN: SumsOutcome = { refused: 'ledger_fields_hidden' };

/** How a role reads the ledger, and what it gets for whole months without a dimension. */
export const READERS = {
  'the admin role': FULL,
  'the finance role': FULL,
  'every line, without the action': FULL,
  'the lines of one cost centre': { engine: 'records', lines: 'of the cost centre' },
  'no line': { refused: null },
  'no account': ADDED_UP,
  'the active accounts': ADDED_UP,
  'debit hidden': HIDDEN,
  'credit hidden': HIDDEN,
  'the account of a line hidden': HIDDEN,
  'debit hidden, the lines of one cost centre': HIDDEN,
  /** What every sum filters by: hidden, no engine may answer (D9; docs/DECISIONS.md, T18LS12b). */
  'whether a line is posted hidden': HIDDEN,
  'the day of a line hidden': HIDDEN,
  'the legal entity of a line hidden': HIDDEN,
  /** A field the balances show the sum of, but no sum is made of. */
  'balance hidden': ADDED_UP,
  /** A field no report uses. */
  'the text of a line hidden': FULL,
  "an account's name hidden": ADDED_UP,
  "an account's number hidden": ADDED_UP,
  "an account's kind hidden": ADDED_UP,
  "an account's report line hidden": ADDED_UP,
  /** A chart belongs to a country pack (L3). */
  "an account's country pack hidden": ADDED_UP,
  "an account's note hidden": FULL,
} as const satisfies Record<string, SumsOutcome>;
export type Reader = keyof typeof READERS;
export const READER_NAMES = Object.keys(READERS) as Reader[];

/** The same with the cost centre in the query: the balances do not know it. */
export function expectedOfCentre(reader: Reader): SumsOutcome {
  const whole: SumsOutcome = READERS[reader];
  return 'refused' in whole ? whole : { engine: 'records', lines: 'of the cost centre' };
}
