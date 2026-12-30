// Shared by the ledger's tests. First what the pure tests need, schemas and rows without a database;
// then a tenant that keeps books: the CRM template, legal entities with a country pack applied, and
// drafts to post.
import { join } from 'node:path';
import { commitVersion } from '@erp/config/server';
import {
  commitChange,
  getTenantDb,
  type TenantDb,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import {
  type AccessPolicy,
  createRecordStore,
  type FieldDef,
  type RecordRow,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
  type Values,
} from '@erp/records';
import { insertSystemRows, type SystemCtx } from '@erp/records/system';
import { readTemplate, seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { inTenant } from '../../../db/test/contract/support.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { accountPackValues } from '../../src/ledger/account-pack.ts';
import {
  type LedgerCallContext,
  type LedgerTypes,
  requireLedgerTypes,
} from '../../src/ledger/context.ts';
import { postManualEntry } from '../../src/ledger/post.ts';
import { createEntity } from '../../src/money/entities.ts';
import { applyPack } from '../../src/packs/index.ts';

export const REQUIRED = {
  ledger_account: ['number', 'name', 'kind', 'report_line', 'active', 'pack'],
  ledger_entry: (
    'kind status number legal_entity entry_date description source source_id source_ref ' +
    'reverses reversed_by currency total posted_at posted_by'
  ).split(' '),
  ledger_line: (
    'entry position account description debit credit cost_center project partner vat_number ' +
    'tax_code legal_entity entry_date entry_kind entry_number posted balance vat_role'
  ).split(' '),
} as const;

const field = (key: string): FieldDef => ({ id: newId(), key, type: 'text' });

function type(key: string, fields: readonly string[], table?: string): RecordTypeDef {
  return {
    id: newId(),
    key,
    storage: table ? 'table' : 'json',
    ...(table ? { table } : {}),
    fields: fields.map(field),
  };
}

export function ledgerSchema(): SchemaView {
  return {
    types: [
      type(
        'ledger_account',
        [...REQUIRED.ledger_account, 'sru_code', 'tax_code', 'note'],
        'rt_ledger_account',
      ),
      type('ledger_entry', [...REQUIRED.ledger_entry, 'reference'], 'rt_ledger_entry'),
      type('ledger_line', [...REQUIRED.ledger_line, 'amount_currency'], 'rt_ledger_line'),
      type('ledger_cost_center', ['name', 'code', 'active']),
      type('ledger_project', ['name', 'code', 'active']),
    ],
  };
}

export const ledgerFixture = (): LedgerTypes => requireLedgerTypes(ledgerSchema());

export function row(typeId: string, values: Values): RecordRow {
  return {
    id: newId(),
    typeId,
    ownerId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    createdBy: null,
    updatedAt: '2026-01-01T00:00:00.000Z',
    updatedBy: null,
    version: 1,
    values,
  };
}

// ---------- a tenant that keeps books ----------

const seedActor = { userId: null, staffId: null, requestId: 'test.ledger.seed' };
const ALLOW = { allow: true };
/** Every action on a type, the ledger's `post` too, and no field hidden. */
export const MAY: TypePolicy = {
  ...{ read: ALLOW, create: ALLOW, update: ALLOW, delete: ALLOW, hidden: [], readonly: [] },
  actions: { post: ALLOW },
};

let seeded: Promise<{ id: string; version: number }> | undefined;
/** Seeds the CRM template once for the file. */
function crmTemplate(): Promise<{ id: string; version: number }> {
  seeded ??= (async () => {
    const dir = join(templatesDir, 'crm');
    const { id } = readTemplate(dir) as { id: string };
    const { version } = await withConn('admin', 'platform', (conn) =>
      seedTemplate(conn, seedActor, dir),
    );
    return { id, version };
  })();
  return seeded;
}

export interface LedgerWorld {
  t: TestTenant;
  db: TenantDb;
  types: LedgerTypes;
  /** The calls of someone who may do everything. */
  ctx: LedgerCallContext;
  /** The calls of another person, whose rules are `types` by type id; every other type is theirs. */
  as(types: Record<string, Partial<TypePolicy>>): LedgerCallContext;
}

/** A new tenant on the CRM template; it is put in `tenants`, which the test file purges. */
export async function ledgerWorld(tenants: TestTenant[]): Promise<LedgerWorld> {
  const template = await crmTemplate();
  const t = await createTestTenant();
  tenants.push(t);
  const db = getTenantDb(t.tenantId);
  await commitVersion(db, seedActor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId: template.id, version: template.version }],
    doc: { schemaVersion: 1, objects: [] },
  });
  const schema = await publishedSchema(t.tenantId);
  const contextOf = (policy: AccessPolicy): LedgerCallContext => {
    const actor = { userId: newId(), staffId: null, requestId: 'test.ledger' };
    return {
      ...{ db, actor, schema, policy },
      tenant: { id: t.tenantId, name: 'Books Co' },
      limits: { 'money.entities': 200 },
      store: createRecordStore({ db, schema, policy, actor, systemValues: accountPackValues }),
    };
  };
  return {
    ...{ t, db, types: requireLedgerTypes(schema) },
    ctx: contextOf({ types: {}, all: MAY }),
    as: (own) =>
      contextOf({
        types: Object.fromEntries(Object.entries(own).map(([id, p]) => [id, { ...MAY, ...p }])),
        all: MAY,
      }),
  };
}

/** Rows of the tenant as the database holds them. */
export const sql = <T>(w: { t: TestTenant }, text: string, params: unknown[] = []) =>
  inTenant('admin', w.t.target, w.t.tenantId, (c) => c.query(text, params)) as Promise<T[]>;

export interface Books {
  entity: string;
  /** The id of the live account with this number in the pack of the entity. */
  account(number: string): string;
}

/** A new legal entity with the pack of its country applied. */
export async function openBooks(
  w: LedgerWorld,
  opts: { country?: string; currency?: string; startMonth?: number } = {},
): Promise<Books> {
  const { country = 'SE', currency = 'SEK', startMonth = 1 } = opts;
  const { id } = await createEntity(w.ctx, {
    code: `B${newId().slice(-6).toUpperCase()}`,
    name: 'Books',
    baseCurrency: currency,
    country,
    fiscalYearStartMonth: startMonth,
  });
  const { packId } = await applyPack(w.ctx, { legalEntityId: id });
  const rows = await sql<{ id: string; number: string }>(
    w,
    `select id::text as id, number from tenant.rt_ledger_account
      where pack_id = $1 and deleted_at is null`,
    [packId],
  );
  const ids = new Map(rows.map((r) => [r.number, r.id]));
  return {
    entity: id,
    account: (number) => {
      const found = ids.get(number);
      if (!found) throw new Error(`no account ${number} in ${packId}`);
      return found;
    },
  };
}

/** `values` by field key as values by field id; one without a value is left out. */
export function byKey(type: LedgerTypes['entry' | 'line' | 'account'], values: object): Values {
  const f = type.f as Record<string, string>;
  return Object.fromEntries(
    Object.entries(values)
      .filter(([, value]) => value !== undefined && value !== null)
      .map(([key, value]) => [f[key] as string, value]),
  ) as Values;
}
/** The values of `row` by field key. */
export function keyed(
  type: LedgerTypes['entry' | 'line' | 'account'],
  row: RecordRow,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(type.f).map(([key, id]) => [key, row.values[id as string] ?? null]),
  );
}

export const money = (amount: number, currency = 'SEK') => ({ amount, currency });
/** The day of a draft that names none. */
export const ENTRY_DAY = '2026-03-15';

/** Values of a line by field key; `position` is its place in the list. */
export type DraftLine = Record<string, unknown>;
/** Two lines that balance: `amount` from the bank to the sales account. */
export const twoLines = (books: Books, amount = 12_500, currency = 'SEK'): DraftLine[] => [
  { account: books.account('1930'), debit: money(amount, currency) },
  { account: books.account('3001'), credit: money(amount, currency) },
];

/**
 * A draft of the entity with `lines`, by default two that balance. The rows go in as the system, so
 * that a test can make a line the record store would refuse, and a thousand of them at once.
 */
export async function draft(
  w: LedgerWorld,
  books: Books,
  lines: readonly DraftLine[] = twoLines(books),
  header: Record<string, unknown> = {},
): Promise<{ id: string; lineIds: string[] }> {
  const { entry, line } = w.types;
  const { actor, schema } = w.ctx;
  return commitChange(w.db, {
    actor,
    action: 'test.ledger.draft',
    object: { kind: 'test', id: w.t.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const c = { tx, schema, actor };
      const values = {
        ...{ legal_entity: books.entity, entry_date: ENTRY_DAY, description: 'A draft' },
        ...header,
      };
      const [id] = (await insertSystemRows(c, entry.type.id, [
        { values: byKey(entry, values) },
      ])) as [string];
      const lineIds = await insertSystemRows(
        c,
        line.type.id,
        lines.map((l, i) => ({ values: byKey(line, { entry: id, position: i + 1, ...l }) })),
      );
      return { id, lineIds };
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.ledger.drafted', payload: {} }],
  });
}

/** Posts the draft `id` at its first version as the person of `ctx`. */
export const post = (
  ctx: LedgerCallContext,
  id: string,
  commandId = newId(),
  expectedVersion = 1,
) => postManualEntry(ctx, { id, expectedVersion, commandId });

/** Numbers from a fixed start, so a failure comes again. */
export function randomFrom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}

// ---------- what a test asks of a refusal ----------

export const errorOf = (run: Promise<unknown>): Promise<unknown> =>
  run.then(
    () => 'not refused',
    (e: unknown) => e,
  );
/** The issues `run` is refused with; any other error is thrown on. */
export async function issuesOf(run: Promise<unknown>): Promise<{ path: string; code: string }[]> {
  const e = await errorOf(run);
  if (!(e instanceof ValidationError)) throw e;
  return e.issues.map(({ path, code }) => ({ path, code }));
}
export const issue = (path: string, code: string) => [{ path, code }];

/** Everything a posting may write in the tenant. */
export const traceOf = async (world: LedgerWorld) =>
  (
    await sql<Record<string, unknown>>(
      world,
      `select (select json_agg(e order by e.id) from tenant.rt_ledger_entry e) as entries,
              (select json_agg(l order by l.id) from tenant.rt_ledger_line l) as lines,
              (select json_agg(b order by b.legal_entity_id, b.account_id, b.month)
                 from tenant.ledger_balances b) as balances,
              (select json_agg(s order by s.field_id, s.scope)
                 from tenant.record_counter_scopes s) as counters,
              (select json_agg(m order by m.id) from tenant.legal_entities m) as entities,
              (select count(*) from tenant.record_versions)::int as history,
              (select count(*) from tenant.command_log)::int as commands,
              (select count(*) from tenant.change_log)::int as feed,
              ((select count(*) from tenant.audit_log)
                + (select count(*) from tenant.audit_log_v2))::int as audit,
              ((select count(*) from tenant.outbox)
                + (select count(*) from tenant.outbox_v2))::int as outbox`,
    )
  )[0];

/** Switches the account `id` on or off, as a person with every right does. */
export const setAccountActive = async (w: LedgerWorld, id: string, active: boolean) => {
  const { type, f } = w.types.account;
  const row = await w.ctx.store.get(type.id, id);
  return w.ctx.store.update(type.id, id, {
    expectedVersion: row?.version ?? 0,
    values: { [f.active]: active },
  });
};

/** Runs `apply` in a change of the system, as the automatic posting will. */
export const systemChange = <T>(w: LedgerWorld, apply: (c: SystemCtx) => Promise<T>): Promise<T> =>
  commitChange(w.db, {
    actor: w.ctx.actor,
    action: 'test.ledger.system',
    object: { kind: 'test', id: w.t.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => apply({ tx, schema: w.ctx.schema, actor: w.ctx.actor }),
    audit: () => ({}),
    events: () => [{ topic: 'test.ledger.done', payload: {} }],
  });
