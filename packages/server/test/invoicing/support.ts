// Helpers of the invoicing tests: a CRM workspace of the calling file with the invoicing features
// granted, legal entities made in it, and reads of what a change left behind. Each file makes its
// own workspace; nothing here is shared between files.
import { type ConfigObject, effectiveConfig } from '@erp/config';
import { loadConfigInput, toSchemaView } from '@erp/config/server';
import { ForbiddenError, type TenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { buildAccessPolicy, type RoleDef } from '@erp/permissions';
import { createRecordStore, type ValuesPatch } from '@erp/records';
import type { LegalEntity } from '@erp/records/entities';
import { inTenant } from '../../../db/test/contract/support.ts';
import type { InvoicingContext } from '../../src/invoicing/context.ts';
import { InvoicingConflict, InvoicingNotFound } from '../../src/invoicing/errors.ts';
import {
  createEntity,
  type EntityInput,
  type MoneyCallContext,
  MoneyEntityNotFound,
} from '../../src/money/entities.ts';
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
