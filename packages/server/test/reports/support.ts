// Helpers of the report loader suite (step T10BS13; design part 10, 2.22, 2.25, section 5 T10B): a
// print workspace (`printWorkspace` of `../print/support.ts`) with a text field that tags the deals
// of a case and a role that hides a measure field and a grouping field of deals; a record store
// that records every call made through it; a store that only answers `totals`; and the live count
// and costly filter that make the guard of records.md §6.13 stop a total, as
// `packages/records/test/guard/` does.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import type { PrintTotalsNeed } from '@erp/print/walk';
import type { RecordStore, TotalsQuery, TotalsResult } from '@erp/records';
import type { Expr, ExprNode } from '@erp/records/expr';
import { dealField, inTenant, type PrintWorkspace, printWorkspace } from '../print/support.ts';
import { AMOUNT, COMPANY, DEAL, objectOf } from '../procedures/support.ts';

export const CONTACT = objectOf('record_type', 'contact').id;
export const DEAL_CONTACT = objectOf('field', 'contact', DEAL).id;
export const DEAL_COMPANY = objectOf('field', 'company', DEAL).id;
export const DEAL_OWNER = objectOf('field', 'owner', DEAL).id;
export const DESCRIPTION = objectOf('field', 'description', DEAL).id;
export const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
export const CONTACT_LAST = objectOf('field', 'last_name', CONTACT).id;

/** A text field of deals that tags the deals of one case. */
export const TAG = newId();
/** Reads deals, contacts and companies; never sees a deal's amount nor its contact. */
export const REPORT_HIDING_ROLE = newId();

const allow = { allow: true };
const hidingRole = {
  id: REPORT_HIDING_ROLE,
  kind: 'role',
  key: 'x_report_hiding',
  rev: 1,
  body: {
    name: { en: 'Report hiding' },
    grants: {},
    rules: {
      [DEAL]: { read: allow, fields: { [AMOUNT]: 'hidden', [DEAL_CONTACT]: 'hidden' } },
      [CONTACT]: { read: allow },
      [COMPANY]: { read: allow },
    },
  },
} as ConfigObject;

/** A print workspace with `TAG` and `REPORT_HIDING_ROLE`, the role held by the mover alone. */
export async function reportWorkspace(): Promise<PrintWorkspace> {
  const ws = await printWorkspace([dealField(TAG, 'x_report_tag', { type: 'text' }), hidingRole]);
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'report-load-seed' },
    ws.mover.userId,
    [REPORT_HIDING_ROLE],
  );
  return ws;
}

export const expr = (root: ExprNode): Expr => ({ v: 1, root });
/** The deals tagged `tag`. */
export const tagged = (tag: string): Expr =>
  expr({ op: 'eq', left: { field: TAG }, right: { value: tag } });

/**
 * A filter that is costly on every row: `parts` `contains` tests of `field` against words no value
 * holds (the filter of `packages/records/test/guard/support.ts`).
 */
export const costly = (field: string, parts = 90): Expr =>
  expr({
    op: 'or',
    args: Array.from({ length: parts }, (_, i) => ({
      op: 'contains',
      left: { field },
      right: { value: `qx${i}zq` },
    })),
  } as ExprNode);

/** A totals need of deals with `rest`; `report: true` only where `rest` says so. */
export const totalsNeed = (rest: Partial<PrintTotalsNeed>): PrintTotalsNeed => ({
  source: 'records',
  kind: 'totals',
  typeId: DEAL,
  measures: [{ fn: 'count' }],
  ...rest,
});

/** One call made through a spied store. */
export interface StoreCall {
  method: string;
  args: unknown[];
}

/** `store` with every method call recorded in `calls` (the query copied as it was sent). */
export function spyStore(store: RecordStore): { store: RecordStore; calls: StoreCall[] } {
  const calls: StoreCall[] = [];
  const spied = new Proxy(store, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        calls.push({ method: String(prop), args: structuredClone(args) });
        return value.apply(target, args);
      };
    },
  });
  return { store: spied, calls };
}

/** The `totals` queries among `calls`. */
export const totalsCalls = (calls: readonly StoreCall[]): TotalsQuery[] =>
  calls.filter((c) => c.method === 'totals').map((c) => c.args[0] as TotalsQuery);

/** A store that answers `totals` with `answer` and refuses every other method. */
export function totalsStore(answer: (q: TotalsQuery) => Promise<TotalsResult>): RecordStore {
  const refuse = () => {
    throw new Error('not used by this test');
  };
  return {
    totals: answer,
    list: refuse,
    get: refuse,
    labels: refuse,
    getMany: refuse,
    create: refuse,
    update: refuse,
    remove: refuse,
    history: refuse,
  } as unknown as RecordStore;
}

/** Sets the live count of `typeId` as the job `records.counts` writes it; `null` removes it. */
export async function setLiveCount(
  tenantId: string,
  typeId: string,
  count: number | null,
): Promise<void> {
  if (count === null) {
    await inTenant(tenantId, 'delete from tenant.record_counts where type_id = $1::uuid', [typeId]);
    return;
  }
  await inTenant(
    tenantId,
    `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
     values (current_setting('app.tenant_id')::uuid, $1::uuid, $2::bigint, now())
     on conflict (tenant_id, type_id)
     do update set live_count = excluded.live_count, counted_at = excluded.counted_at`,
    [typeId, String(count)],
  );
}
