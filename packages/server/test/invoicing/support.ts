// Helpers of the invoicing tests: a CRM workspace of the calling file with the invoicing features
// granted, legal entities made in it, and reads of what a change left behind. Each file makes its
// own workspace; nothing here is shared between files.
import type { ConfigObject } from '@erp/config';
import { ValidationError } from '@erp/db';
import { withConn } from '@erp/db/testing';
import type { LegalEntity } from '@erp/records/entities';
import { inTenant } from '../../../db/test/contract/support.ts';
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

/** A workspace with `invoicing.core` and `money.entities` on, and one legal entity. */
export async function invoicingWorkspace(): Promise<InvoicingWorkspace> {
  const ws = await crmWorkspace('standard', [tenantPage]);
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

/** The issues of a `ValidationError`, the reason of a conflict, `NOT_FOUND`, else the error. */
export const refusal = (e: unknown): unknown => {
  if (e instanceof ValidationError) return e.issues.map(({ path, code }) => ({ path, code }));
  if (e instanceof InvoicingConflict) return { conflict: e.reason };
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
