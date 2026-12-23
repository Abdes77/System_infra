// The ledger's record types in a tenant's published schema, and what a ledger call needs of its
// caller (docs/design/part-18.md 3.1, 4.2 "Server"). Found by type key, the first three also by
// table; never by a label. Server only.
import type { AccessPolicy, RecordStore, RecordTypeDef, SchemaView } from '@erp/records';
import type { MoneyCallContext } from '../money/entities.ts';

/** What a ledger procedure needs of its caller: the caller's own store, schema and policy. */
export interface LedgerCallContext extends MoneyCallContext {
  store: RecordStore;
  schema: SchemaView;
  policy: AccessPolicy;
}

/** Per type: its type key, its storage and the field keys the ledger needs or may use. */
const SPECS = {
  account: {
    key: 'ledger_account',
    table: 'rt_ledger_account',
    required: ['number', 'name', 'kind', 'report_line', 'active', 'pack'],
    optional: ['sru_code', 'tax_code', 'note'],
  },
  entry: {
    key: 'ledger_entry',
    table: 'rt_ledger_entry',
    required: [
      'kind',
      'status',
      'number',
      'legal_entity',
      'entry_date',
      'description',
      'source',
      'source_id',
      'source_ref',
      'reverses',
      'reversed_by',
      'currency',
      'total',
      'posted_at',
      'posted_by',
    ],
    optional: ['reference'],
  },
  line: {
    key: 'ledger_line',
    table: 'rt_ledger_line',
    required: [
      'entry',
      'position',
      'account',
      'description',
      'debit',
      'credit',
      'cost_center',
      'project',
      'partner',
      'vat_number',
      'tax_code',
      'legal_entity',
      'entry_date',
      'entry_kind',
      'entry_number',
      'posted',
      'balance',
      'vat_role',
    ],
    optional: ['amount_currency'],
  },
  // The dimensions live in the shared `records` table (design D14): no table of their own.
  costCenter: {
    key: 'ledger_cost_center',
    table: null,
    required: [],
    optional: ['name', 'code', 'active'],
  },
  project: {
    key: 'ledger_project',
    table: null,
    required: [],
    optional: ['name', 'code', 'active'],
  },
} as const;

type Specs = typeof SPECS;
type TypeName = keyof Specs;

/** One type and the ids of its fields by key; an optional field may be absent. */
export interface LedgerType<N extends TypeName> {
  type: RecordTypeDef;
  f: Record<Specs[N]['required'][number], string> &
    Partial<Record<Specs[N]['optional'][number], string>>;
}

export interface LedgerTypes {
  account: LedgerType<'account'>;
  entry: LedgerType<'entry'>;
  line: LedgerType<'line'>;
  costCenter: LedgerType<'costCenter'> | null;
  project: LedgerType<'project'> | null;
}

function findType<N extends TypeName>(schema: SchemaView, name: N): LedgerType<N> | null {
  const spec = SPECS[name];
  const type = schema.types.find((t) => t.key === spec.key);
  if (!type) return null;
  const onStorage =
    spec.table === null
      ? type.storage === 'json'
      : type.storage === 'table' && type.table === spec.table;
  if (!onStorage) return null;
  const f: Record<string, string> = {};
  for (const key of [...spec.required, ...spec.optional]) {
    const field = type.fields.find((x) => x.key === key);
    if (field) f[key] = field.id;
  }
  if (spec.required.some((key) => !Object.hasOwn(f, key))) return null;
  return { type, f: f as LedgerType<N>['f'] };
}

/**
 * The ledger's types in `schema`, or `null` when the account, entry or line type, or a field the
 * ledger needs, is missing. A type of the right key on another storage counts as missing. The two
 * dimension types are `null` when absent.
 */
export function ledgerTypes(schema: SchemaView): LedgerTypes | null {
  const account = findType(schema, 'account');
  const entry = findType(schema, 'entry');
  const line = findType(schema, 'line');
  if (!account || !entry || !line) return null;
  return {
    account,
    entry,
    line,
    costCenter: findType(schema, 'costCenter'),
    project: findType(schema, 'project'),
  };
}

/** The tenant's configuration does not carry the ledger. */
export class LedgerNotInstalled extends Error {
  readonly code = 'NOT_FOUND';
  readonly reason = 'ledger_not_installed';
  constructor() {
    super('ledger not installed');
    this.name = 'LedgerNotInstalled';
  }
}

/** `ledgerTypes`, or `NOT_FOUND` with the reason `ledger_not_installed`. */
export function requireLedgerTypes(schema: SchemaView): LedgerTypes {
  const types = ledgerTypes(schema);
  if (!types) throw new LedgerNotInstalled();
  return types;
}
