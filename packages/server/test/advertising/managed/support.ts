// A tenant with requests for managed accounts, for the tests of this folder: rows written as they
// are given (past the transitions), and what the database holds afterwards, column by column.
import { type Actor, commitChange, getTenantDb, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { insertSql, inTenant } from '../../../../db/test/contract/support.ts';
import type { RequestPlatform } from '../../../src/advertising/managed/request.ts';

/** The clock of the attack cases (attacks/cases.ts). */
export const NOW = '2027-03-01T10:00:00.000Z';
/** `NOW` and this many minutes. */
export const later = (minutes: number): string =>
  new Date(Date.parse(NOW) + minutes * 60_000).toISOString();

export const actor: Actor = { userId: newId(), staffId: null, requestId: 'test.ads.managed' };

/** Members with the names of the columns. */
export type RawRequest = Record<string, unknown>;

export interface ManagedTenant {
  id: string;
  db: TenantDb;
  /** Writes one request; what is not given is a request in `ready` that was never sent. */
  put(platform: RequestPlatform, over?: RawRequest): Promise<void>;
  /** The row as the database gives it, instants as ISO texts; undefined: there is none. */
  raw(platform: RequestPlatform): Promise<RawRequest | undefined>;
  /** The audit rows and events of requests, oldest first. */
  audit(): Promise<{ action: string; object_id: string; detail: unknown }[]>;
  events(): Promise<unknown[]>;
}

const made: TestTenant[] = [];

export async function managedTenant(): Promise<ManagedTenant> {
  const t = await createTestTenant();
  made.push(t);
  const admin = <R extends RawRequest>(text: string, params: unknown[] = []) =>
    inTenant('admin', t.target, t.tenantId, (c) => c.query<R>(text, params));
  return {
    id: t.tenantId,
    db: getTenantDb(t.tenantId),
    async put(platform, over = {}) {
      const row = {
        tenant_id: t.tenantId,
        platform,
        account_id: newId(),
        marker: 'abcdefgh2345',
        state: 'ready',
        wanted_by: 'choice',
        ...over,
      };
      const { text, params } = insertSql('ads_account_requests', row as never);
      await inTenant('client', t.target, t.tenantId, (c) => c.query(text, params), true);
    },
    async raw(platform) {
      const [row] = await admin<RawRequest>(
        'select * from tenant.ads_account_requests where platform = $1',
        [platform],
      );
      if (row === undefined) return undefined;
      const plain = Object.entries(row).map(([k, v]) => [
        k,
        v instanceof Date ? v.toISOString() : v,
      ]);
      return Object.fromEntries(plain);
    },
    audit: () =>
      admin(
        `select action, object_id, detail from tenant.audit_log
          where action like 'advertising.request.%' order by at, id`,
      ),
    async events() {
      const rows = await admin<{ payload: unknown }>(
        `select payload from tenant.outbox where topic = 'advertising.request.changed'
          order by created_at, id`,
      );
      return rows.map((row) => row.payload);
    },
  };
}

/** For `afterAll`: every row of the tenants made here. */
export async function purgeManagedTenants(): Promise<void> {
  for (const t of made.splice(0)) await purgeTenant(t.tenantId);
}

/** `fn` in one committed write transaction of the tenant, as a caller with writes of its own. */
export const inTx = <T>(db: TenantDb, fn: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange(db, {
    actor,
    action: 'test.ads_managed',
    object: { kind: 'test', id: 'ads_managed' },
    authorize: async () => {},
    validate: async () => {},
    apply: fn,
    audit: () => ({}),
    events: () => [{ topic: 'test.ads_managed', payload: {} }],
  });
