/**
 * What the functions of this folder are given, the errors they throw, and the one way they write
 * (track TADY, contract section 5). Every decision about time uses `deps.now`, never the clock of
 * the database. Stripe is never called inside a transaction.
 */
import {
  type Actor,
  commitChange,
  type Json,
  type OutboxEvent,
  platformApi,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { ClientAuth } from '../../auth/index.ts';
import type { BillingDeps } from '../../billing/types.ts';

/** The feature key of prepaid advertising money. */
export const FUNDS_FEATURE = 'advertising.funds';

/**
 * The moments at which a process can die or another one can come in between: after Stripe answered
 * (`draft`, `line_*`, `finalized`, `paid`, `voided`, `credit_restored`, `credit_note`) or after a
 * commit (`claimed`, `stored`, `opened`, `void_marked`, `refund_booked`), before the next step.
 * `credit_note` is also the moment after `refunds.create`, by which a failed refund is tried again.
 */
export type FundsPoint =
  | 'claimed'
  | 'draft'
  | 'stored'
  | 'line_advertising'
  | 'line_fee'
  | 'finalized'
  | 'opened'
  | 'paid'
  | 'void_marked'
  | 'voided'
  | 'credit_restored'
  | 'refund_booked'
  | 'credit_note';

export interface FundsDeps extends BillingDeps {
  /** Default: the real time. */
  now?: () => Date;
  /** The sign-in instance that names the members to tell; default: the process's. */
  auth?: ClientAuth;
  /** Called and awaited at each point, outside any transaction. Tests and the measure crash or wait here. */
  at?: (point: FundsPoint) => void | Promise<void>;
}

export type FundsErrorCode =
  | 'feature_off'
  | 'agreement_missing'
  | 'below_zero'
  | 'spend_open'
  | 'bad_input';

/** A call this track refuses because of what was asked or by whom. */
export class FundsError extends Error {
  /** `path`: with `bad_input`, the member of the input that is wrong. */
  constructor(
    readonly code: FundsErrorCode,
    readonly path?: string,
  ) {
    super(`advertising funds: ${code}`);
    this.name = 'FundsError';
  }
}

/** The system as the author of a change: jobs, webhooks. */
export function fundsActor(): Actor {
  return { userId: null, staffId: null, requestId: newId() };
}

/** Whether the tenant may use prepaid advertising money now: it has the key and is not closed. */
export async function fundsOn(
  tenantId: string,
  deps: Pick<FundsDeps, 'platform'> = {},
): Promise<boolean> {
  const runtime = await (deps.platform ?? platformApi()).tenant_runtime(tenantId);
  return runtime?.status === 'active' && runtime.features.includes(FUNDS_FEATURE);
}

/**
 * `commitChange` on the tenant's advertising money. A change that gives no event writes
 * `advertising.funds.updated` with its action, since every change needs one.
 */
export function changeFunds<T>(
  db: TenantDb,
  actor: Actor,
  change: {
    action: string;
    apply(tx: TenantWriteTx): Promise<T>;
    audit?(result: T): Json;
    events?(result: T): OutboxEvent[];
  },
): Promise<T> {
  return commitChange(db, {
    actor,
    action: change.action,
    object: { kind: 'advertising_funds', id: db.tenantId },
    // The callers decide who may ask, before they read anything.
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => change.apply(tx),
    audit: (result) => change.audit?.(result) ?? {},
    events: (result) => {
      const events = change.events?.(result) ?? [];
      if (events.length > 0) return events;
      return [{ topic: 'advertising.funds.updated', payload: { what: change.action } }];
    },
  });
}
