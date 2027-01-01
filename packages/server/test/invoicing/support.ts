// Helpers of the invoicing tests: a CRM workspace of the calling file with the invoicing features
// granted, legal entities made in it, and reads of what a change left behind. Each file makes its
// own workspace; nothing here is shared between files.
import { type ConfigObject, effectiveConfig } from '@erp/config';
import { loadConfigInput, toSchemaView } from '@erp/config/server';
import { ForbiddenError, type TenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { buildAccessPolicy, type RoleDef } from '@erp/permissions';
import { createRecordStore, type RecordRow, type ValuesPatch } from '@erp/records';
import type { LegalEntity } from '@erp/records/entities';
import { expect } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import type { ViesAdapter, ViesAnswer, ViesQuery } from '../../src/adapters/vies.ts';
import { checkVatNumber, type VatDeps } from '../../src/finance/vat.ts';
import type { InvoicingContext } from '../../src/invoicing/context.ts';
import { InvoicingConflict, InvoicingNotFound } from '../../src/invoicing/errors.ts';
import { type PostInput, postInvoice } from '../../src/invoicing/post.ts';
import {
  createEntity,
  type EntityInput,
  type MoneyCallContext,
  MoneyEntityNotFound,
} from '../../src/money/entities.ts';
import { applyPack } from '../../src/packs/index.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, objectOf, type Workspace } from '../procedures/support.ts';

/** A page of the CRM template: published through the pinned template. */
export const TEMPLATE_PAGE = objectOf('page', 'dashboard').id;
/** A page of the tenant's own, published with the workspace. */
export const TENANT_PAGE = '0190f300-0000-7000-8000-000000152101';

const tenantPage = {
  id: TENANT_PAGE,
  kind: 'page',
  key: 'x_invoice_print',
  rev: 1,
  body: {
    title: { en: 'Invoice' },
    params: [],
    vars: [],
    root: {
      id: '0190f300-0000-7000-8000-000000152102',
      type: 'text',
      v: 1,
      settings: { text: { en: 'Invoice' } },
    },
  },
} as ConfigObject;

export interface InvoicingWorkspace {
  ws: Workspace;
  /** What the functions of `src/invoicing` and `src/money` are called with; the admin acts. */
  ctx: MoneyCallContext;
  /** The first entity, the default one: it can never be archived. */
  entity: LegalEntity;
  /** One more entity, Swedish unless `over` says otherwise. */
  addEntity: (over?: Partial<EntityInput>) => Promise<LegalEntity>;
}

/**
 * A workspace with `invoicing.core` and `money.entities` on, and one legal entity; `extra` objects
 * of the tenant's own are published with it.
 */
export async function invoicingWorkspace(extra: ConfigObject[] = []): Promise<InvoicingWorkspace> {
  const ws = await crmWorkspace('standard', [tenantPage, ...extra]);
  await overrideFeatures(ws.tenantId, { 'invoicing.core': true, 'money.entities': true });
  const ctx: MoneyCallContext = {
    db: ws.db,
    actor: { userId: ws.members.admin.userId, staffId: null, requestId: 'test.invoicing' },
    tenant: { id: ws.tenantId, name: 'Workspace AB' },
    limits: {},
  };
  let made = 0;
  const addEntity: InvoicingWorkspace['addEntity'] = (over = {}) => {
    made += 1;
    return createEntity(ctx, {
      code: `E${made}`,
      name: `Entity ${made}`,
      baseCurrency: 'SEK',
      country: 'SE',
      ...over,
    });
  };
  return { ws, ctx, entity: await addEntity(), addEntity };
}

// ---------- documents ----------

/** The invoice types of the CRM template and the two types an invoice points at. */
export const TYPES = {
  invoice: objectOf('record_type', 'invoice').id,
  line: objectOf('record_type', 'invoice_line').id,
  tax: objectOf('record_type', 'invoice_tax').id,
  product: objectOf('record_type', 'product').id,
  company: objectOf('record_type', 'company').id,
};
export type TypeName = keyof typeof TYPES;
/** The id of a field of the template by its key. */
export const fieldId = (type: TypeName, key: string): string =>
  objectOf('field', key, TYPES[type]).id;
/** Values by field key as the store takes them, by field id. */
export const valuesOf = (type: TypeName, values: ValuesPatch): ValuesPatch =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [fieldId(type, key), value]));

/** A role of the template, by its key. */
export function templateRole(key: 'admin' | 'sales' | 'viewer' | 'finance'): RoleDef {
  const { id, body } = objectOf('role', key);
  const { grants, rules } = body as Pick<RoleDef, 'grants' | 'rules'>;
  return { id, grants, rules };
}
/**
 * The template's role `admin` as a role of its own that hides fields (by type and key) and, with
 * `rules`, has another rule on a type; null takes the rule away.
 */
export function adminWithout(
  hidden: Partial<Record<TypeName, string[]>>,
  rules: Partial<Record<TypeName, RoleDef['rules'][string] | null>> = {},
): RoleDef {
  const role = structuredClone(templateRole('admin'));
  for (const [type, rule] of Object.entries(rules) as [TypeName, RoleDef['rules'][string]][]) {
    if (rule === null) delete role.rules[TYPES[type]];
    else role.rules[TYPES[type]] = rule;
  }
  for (const [type, keys] of Object.entries(hidden) as [TypeName, string[]][]) {
    const rule = role.rules[TYPES[type]];
    if (!rule) throw new Error(`the role has no rule on ${type}`);
    rule.fields = {
      ...rule.fields,
      ...Object.fromEntries(keys.map((key) => [fieldId(type, key), 'hidden' as const])),
    };
  }
  return { ...role, id: newId() };
}

/** What a member who holds `role` calls the functions of `src/invoicing` with. */
export async function memberOf(
  w: InvoicingWorkspace,
  role: RoleDef,
  db: TenantDb = w.ws.db,
): Promise<InvoicingContext> {
  const schema = toSchemaView(effectiveConfig(await loadConfigInput(w.ws.tenantId)));
  const { actor } = w.ctx;
  const policy = buildAccessPolicy([role], { id: actor.userId });
  return { ...w.ctx, db, schema, policy, store: createRecordStore({ db, schema, policy, actor }) };
}

/** The issue date of the invoices of `documentMaker`. */
export const ISSUED = '2026-06-15';
export const SEK = (amount: number) => ({ amount, currency: 'SEK' });

export interface DocumentMaker {
  /** A Swedish entity with the shipped pack applied; answers its id. */
  sweden: (over?: Partial<EntityInput>) => Promise<string>;
  make: (type: TypeName, values: ValuesPatch) => Promise<string>;
  company: (values?: ValuesPatch) => Promise<string>;
  product: (values?: ValuesPatch) => Promise<string>;
  /** A line of the invoice `invoice`: one piece of 100.00 SEK unless `values` say otherwise. */
  line: (invoice: string, values?: ValuesPatch) => Promise<string>;
  /** A draft of the entity `seller` with these lines, in this order; answers the ids. */
  draft: (header: ValuesPatch, lines?: ValuesPatch[]) => Promise<{ id: string; lines: string[] }>;
  /** Changes values of a record as it stands. */
  change: (type: TypeName, id: string, values: ValuesPatch) => Promise<void>;
  remove: (type: TypeName, id: string) => Promise<void>;
}

/** Makes the documents of a test as the member `admin` through their own store. */
export function documentMaker(w: InvoicingWorkspace, admin: InvoicingContext): DocumentMaker {
  const { store } = admin;
  const make: DocumentMaker['make'] = async (type, values) =>
    (await store.create(TYPES[type], { values: valuesOf(type, values) })).id;
  const versionOf = async (type: TypeName, id: string): Promise<number> => {
    const row = await store.get(TYPES[type], id);
    if (row === null) throw new Error(`${type} ${id} is gone`);
    return row.version;
  };
  const line: DocumentMaker['line'] = (invoice, values = {}) =>
    make('line', { invoice, description: 'Line', quantity: 1, unit_price: SEK(10_000), ...values });
  return {
    make,
    line,
    company: (values = {}) => make('company', { name: 'Buyer AB', ...values }),
    product: (values = {}) => make('product', { name: 'Thing', ...values }),
    sweden: async (over = {}) => {
      const { id } = await w.addEntity({ vatNumber: 'SE556677889901', ...over });
      await applyPack(w.ctx, { legalEntityId: id });
      return id;
    },
    draft: async (header, lines = [{}]) => {
      const id = await make('invoice', { issue_date: ISSUED, ...header });
      const made: string[] = [];
      for (const [i, values] of lines.entries()) {
        made.push(await line(id, { position: i + 1, ...values }));
      }
      return { id, lines: made };
    },
    change: async (type, id, values) => {
      const expectedVersion = await versionOf(type, id);
      await store.update(TYPES[type], id, { expectedVersion, values: valuesOf(type, values) });
    },
    remove: async (type, id) => {
      await store.remove(TYPES[type], id, { expectedVersion: await versionOf(type, id) });
    },
  };
}

/** An adapter that answers `status` and records what it was asked. */
export function vies(status: ViesAnswer['status'] = 'valid'): ViesAdapter & { calls: ViesQuery[] } {
  const calls: ViesQuery[] = [];
  return {
    source: 'vies',
    calls,
    check: async (query) => {
      calls.push(query);
      return { status, checkedAt: new Date().toISOString() };
    },
  };
}

/** Stores what VIES says of `vatNumber` to the entity `legalEntityId` now. */
export const checked = (
  w: InvoicingWorkspace,
  legalEntityId: string,
  vatNumber: string,
  status: 'valid' | 'invalid' = 'valid',
) =>
  checkVatNumber(
    w.ctx,
    { vatNumber, requester: { legalEntityId }, maxAgeDays: 0 },
    { adapter: vies(status) },
  );

/**
 * An answer as text to look for an amount in, with every UUID taken out: the digits of an amount come
 * up in a random id by chance. Every other value and every name stays, so a leak still shows.
 */
export const textWithoutIds = (answer: unknown): string =>
  JSON.stringify(answer).replace(
    /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
    '<id>',
  );

/** The stored columns of a row, and of the live lines or tax rows of an invoice, oldest first. */
export type Stored = Record<string, unknown> & { id: string; version: number };
export const storedInvoice = async (tenantId: string, id: string): Promise<Stored> => {
  const [row] = await sql<{ row: Stored }>(
    tenantId,
    'select to_jsonb(r) as row from tenant.rt_invoice r where r.id = $1::uuid',
    [id],
  );
  if (!row) throw new Error(`no invoice ${id}`);
  return row.row;
};
export const storedRows = async (
  tenantId: string,
  table: 'rt_invoice_line' | 'rt_invoice_tax',
  id: string,
): Promise<Stored[]> => {
  const order = table === 'rt_invoice_line' ? 'r.position, r.id' : 'r.category, r.rate';
  const rows = await sql<{ row: Stored }>(
    tenantId,
    `select to_jsonb(r) as row from tenant.${table} r
      where r.invoice_id = $1::uuid and r.deleted_at is null order by ${order}`,
    [id],
  );
  return rows.map(({ row }) => row);
};

/**
 * Every version of the invoice, its lines and its tax rows in the history has exactly one
 * `record.*` event, and no event tells of another version.
 */
export async function expectEventPerVersion(tenantId: string, id: string): Promise<void> {
  const rows = await sql<{ record: string; history: string[]; events: string[] }>(
    tenantId,
    `with r as (
       select i.id from tenant.rt_invoice i where i.id = $1::uuid
       union all select l.id from tenant.rt_invoice_line l where l.invoice_id = $1::uuid
       union all select t.id from tenant.rt_invoice_tax t where t.invoice_id = $1::uuid
     ), o as (
       select topic, payload from tenant.outbox union all select topic, payload from tenant.outbox_v2
     )
     select r.id::text as record,
            array(select v.action || 'd ' || v.version from tenant.record_versions v
                   where v.record_id = r.id order by v.version) as history,
            array(select substr(o.topic, 8) || ' ' || (o.payload ->> 'version')
                    from o where o.topic like 'record.%' and o.payload ->> 'id' = r.id::text
                   order by (o.payload ->> 'version')::int) as events
       from r order by r.id`,
    [id],
  );
  expect(rows.length).toBeGreaterThan(0);
  for (const { record, history, events } of rows) expect(events, record).toEqual(history);
}

/** One statement in a workspace's tenant as the database's admin; kept with `commit`. */
export const sql = <T = Record<string, unknown>>(
  tenantId: string,
  text: string,
  params: unknown[] = [],
  commit = false,
): Promise<T[]> =>
  inTenant('admin', 'tenant', tenantId, (c) => c.query(text, params), commit) as Promise<T[]>;

/** The error `fn` rejects with, or a text that says it did not. */
export const errorOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );

/**
 * The issues of a `ValidationError`, the reason of a conflict, `FORBIDDEN`, `NOT_FOUND` with its
 * reason when it has one, else the error.
 */
export const refusal = (e: unknown): unknown => {
  if (e instanceof ValidationError) return e.issues.map(({ path, code }) => ({ path, code }));
  if (e instanceof InvoicingConflict) return { conflict: e.reason };
  if (e instanceof ForbiddenError) return 'FORBIDDEN';
  if (e instanceof InvoicingNotFound && e.reason) return { notFound: e.reason };
  if (e instanceof InvoicingNotFound || e instanceof MoneyEntityNotFound) return 'NOT_FOUND';
  return e;
};

/** Waits until exactly `count` backends wait for a lock the backend `pid` holds. */
async function untilBlocked(
  query: (text: string, params: unknown[]) => Promise<unknown[]>,
  pid: number,
  count: number,
): Promise<number[]> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const rows = (await query(
      'select pid from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
      [pid],
    )) as { pid: number }[];
    if (rows.length === count) return rows.map((r) => Number(r.pid));
    if (Date.now() > deadline) throw new Error(`${rows.length} waited for ${pid}, not ${count}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

export interface Held {
  /** Waits until one backend waits for this held lock; resolves to its pid. */
  waiter: () => Promise<number>;
  /** Waits until one backend waits for a lock the backend `pid` holds; resolves to its pid. */
  waiterOf: (pid: number) => Promise<number>;
}

/**
 * Runs `text` (a statement that takes a row lock) in a transaction of its own and holds the lock
 * while `fn` runs, then rolls back (commits with `commit`): what waits goes on in the order it came.
 */
export async function whileHeld<T>(
  tenantId: string,
  text: string,
  params: unknown[],
  fn: (held: Held) => Promise<T>,
  commit = false,
): Promise<T> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    let done = false;
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const locked = await c.query(text, params);
      if (locked.length === 0) throw new Error('nothing was locked');
      const [own] = (await c.query('select pg_backend_pid() as pid')) as { pid: number }[];
      const waiterOf = async (pid: number) =>
        (await untilBlocked((t, p) => c.query(t, p), pid, 1))[0] as number;
      const out = await fn({ waiter: () => waiterOf(Number(own?.pid)), waiterOf });
      done = commit;
      return out;
    } finally {
      await c.query(done ? 'commit' : 'rollback');
    }
  });
}

/** A clock that is at a second before midnight in Stockholm at its first reading, and past it later. */
export function pastMidnight(): () => Date {
  let read = 0;
  return () => {
    read += 1;
    return new Date(read === 1 ? '2026-06-15T21:59:59Z' : '2026-06-15T22:00:01Z');
  };
}

// ---------- posting ----------

export interface PostOutcome {
  /** The record as the poster may see it; null for a refusal. */
  row: RecordRow | null;
  /** What `refusal` says of the error; null for a posting. */
  refused: unknown;
  /** Milliseconds of the call alone. */
  ms: number;
}

/**
 * Posts an invoice as `client`: the one way of every test in this folder, refusals and timed calls
 * too. The version is the stored one and the command a new one unless `input` names them. VIES is
 * never there unless `deps` brings an adapter. After each posting the base amounts must balance
 * (KI2).
 */
export async function post(
  client: InvoicingContext,
  input: Pick<PostInput, 'id'> & Partial<PostInput>,
  deps: VatDeps = { adapter: null },
): Promise<PostOutcome> {
  const { tenantId } = client.db;
  const expectedVersion =
    input.expectedVersion ?? (await storedInvoice(tenantId, input.id)).version;
  const call = { commandId: newId(), ...input, expectedVersion };
  const from = performance.now();
  const timed = (row: RecordRow | null, refused: unknown): PostOutcome => ({
    row,
    refused,
    ms: performance.now() - from,
  });
  const outcome = await postInvoice(client, call, deps).then(
    (row) => timed(row, null),
    (error: unknown) => timed(null, refusal(error)),
  );
  // Outside the call's own answer: what is wrong here must never read as a refusal.
  if (outcome.row !== null) await expectBalanced(tenantId, input.id);
  return outcome;
}

/**
 * Sends a posting to the procedure itself, for the tests of what it answers; one that went through
 * is checked as `post` checks it.
 */
export async function postByCall<T extends { status: number }>(
  tenantId: string,
  client: { call: (path: string, input: unknown) => Promise<T> },
  input: { id: string },
): Promise<T> {
  const answer = await client.call('invoicing.documents.post', input);
  if (answer.status === 200) await expectBalanced(tenantId, input.id);
  return answer;
}

/**
 * KI2: of each tax row Σ `net_base` of its lines is `taxable_base`, and Σ of the rows `total_base`;
 * the same of the amounts in the currency of the document, and every line has its tax row.
 */
export async function expectBalanced(tenantId: string, id: string): Promise<void> {
  // One question, so one connection: tests post many invoices at once.
  const [stored] = await sql<{ header: Stored; lines: Stored[]; taxes: Stored[] }>(
    tenantId,
    `select to_jsonb(r) as header,
            (select coalesce(jsonb_agg(to_jsonb(l)), '[]') from tenant.rt_invoice_line l
              where l.invoice_id = r.id and l.deleted_at is null) as lines,
            (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from tenant.rt_invoice_tax x
              where x.invoice_id = r.id and x.deleted_at is null) as taxes
       from tenant.rt_invoice r where r.id = $1::uuid`,
    [id],
  );
  if (!stored) throw new Error(`no invoice ${id}`);
  const { header, lines, taxes } = stored;
  const sum = (rows: Stored[], column: string) =>
    rows.reduce((total, row) => total + BigInt(row[column] as number), 0n);
  expect(taxes.length).toBeGreaterThan(0);
  for (const { net, taxable, tax, totals } of [
    {
      net: 'net_base',
      taxable: 'taxable_base',
      tax: 'tax_base',
      totals: ['net_total_base', 'tax_total_base', 'total_base'],
    },
    {
      net: 'net_amount',
      taxable: 'taxable',
      tax: 'tax',
      totals: ['net_total', 'tax_total', 'total'],
    },
  ]) {
    for (const row of taxes) {
      const own = lines.filter((l) => l.tax_category === row.category && l.tax_rate === row.rate);
      expect(sum(own, net), `${net} ${row.category} ${row.rate}`).toBe(sum([row], taxable));
    }
    const [sumNet, sumTax] = [sum(taxes, taxable), sum(taxes, tax)];
    expect(sum(lines, net)).toBe(sumNet);
    expect(totals.map((column) => sum([header], column))).toEqual([
      sumNet,
      sumTax,
      sumNet + sumTax,
    ]);
  }
}

/** Waits until one backend waits for a lock the backend `pid` holds. */
export async function untilWaiting(pid: number): Promise<void> {
  await withConn('admin', 'tenant', (c) => untilBlocked((t, p) => c.query(t, p), pid, 1));
}
