// The events of the provider (autobuild/SPEC.md Q45.905). A signed event only says which payment to
// look at: what happened is read from the provider and merged into the row (./apply.ts). So an event
// that is late, repeated or swapped takes nothing back, and one that is forged with a leaked
// secret can only cause a look.
//
// Three matches lead to a payment, and none is the word of the event alone: the account names the
// tenant (our own table), the payment is one of that tenant, and it was made on that account. What
// the provider then says of the session must name the payment too.
import {
  type Actor,
  commitChange,
  getTenantDb,
  platformApi,
  TenantBusyError,
  type TenantDb,
} from '@erp/db';
import { scrubError } from '../adapters/scrub.ts';
import { type ErrorReporter, reportError } from '../middleware/report.ts';
import { refreshAccount } from './accounts.ts';
import { applySnapshot } from './apply.ts';
import { PaymentProviderError } from './errors.ts';
import type { PaymentProvider } from './provider/index.ts';
import type { ProviderEvent } from './types.ts';

export interface PaymentEventOptions {
  requestId: string;
  /** Where alarms and unexpected errors go; default `reportError`. */
  report?: ErrorReporter;
}

/** `failed`: nothing was stored, and the provider has to send the event again. */
export type PaymentEventResult = 'ignored' | 'done' | 'failed';

/** Our ids, as they become known, for the log line of a failure. */
interface Trace {
  tenantId?: string;
  paymentId?: string;
}

const PAYMENT_EVENT = /^((checkout\.session|charge\.dispute)\.|refund\.(created|updated|failed)$)/;

/**
 * An id and a type as the provider writes them. The type goes into a log line, and both into the
 * table of events (the id into the audit row too): a signed event with anything else in their
 * place was made with a leaked secret, and nothing of it is kept.
 */
const EVENT_ID = /^[\w-]{1,255}$/;
const EVENT_TYPE = /^[a-z0-9_.]{1,100}$/;
const plain = (text: unknown, shape: RegExp): boolean =>
  typeof text === 'string' && shape.test(text);

/** The payment an event may be about. */
interface FoundPayment {
  id: string;
  accountId: string;
  sessionId: string | null;
}

/** What names a payment: its intent, its session, or, while it has no session, its own id. */
interface Claim {
  intentId?: string | null;
  sessionId?: string | null;
  paymentRef?: string | null;
}

async function findPayment(db: TenantDb, claim: Claim): Promise<FoundPayment | null> {
  const [row] = await db.read((tx) =>
    tx.query<{ id: string; account_id: string; session_id: string | null }>(
      `select id, account_id, session_id from tenant.payments
        where tenant_id = $1::uuid
          and (intent_id = $2 or session_id = $3 or (id = $4::uuid and session_id is null))
        order by session_id is null
        limit 1`,
      [tx.tenantId, claim.intentId ?? null, claim.sessionId ?? null, claim.paymentRef ?? null],
    ),
  );
  return row ? { id: row.id, accountId: row.account_id, sessionId: row.session_id } : null;
}

const workedOff = async (db: TenantDb, eventId: string): Promise<boolean> => {
  const rows = await db.read((tx) =>
    tx.query(`select 1 from tenant.payment_events where tenant_id = $1::uuid and event_id = $2`, [
      tx.tenantId,
      eventId,
    ]),
  );
  return rows.length > 0;
};

async function workOff(
  event: ProviderEvent,
  provider: PaymentProvider,
  options: PaymentEventOptions,
  trace: Trace,
): Promise<'ignored' | 'done'> {
  const { accountId, about, type } = event;
  // A live endpoint also gets the test events of connected accounts: a test card pays nothing.
  if (event.livemode !== provider.livemode || accountId === null) return 'ignored';
  const owner = await platformApi().payment_account_find(accountId);
  if (owner === null) return 'ignored';
  const { tenantId } = owner;
  trace.tenantId = tenantId;

  const deauthorized = type === 'account.application.deauthorized';
  if (type === 'account.updated' || deauthorized) {
    const { report } = options;
    const looked = { provider, deauthorized, ...(report ? { report } : {}) };
    await refreshAccount(tenantId, accountId, looked);
    return 'done';
  }
  if (!PAYMENT_EVENT.test(type) || about.id === null) return 'ignored';

  const db = getTenantDb(tenantId);
  // First of all, because finding the payment of a dispute or refund may need a call to the provider.
  if (await workedOff(db, event.id)) return 'done';
  let claim: Claim;
  let payment: FoundPayment | null = null;
  if (about.kind === 'session') {
    claim = { sessionId: about.id, paymentRef: about.paymentRef };
  } else if (about.kind === 'intent') {
    payment = await findPayment(db, { intentId: about.id });
    claim =
      payment === null ? await provider.paymentOfIntent({ accountId, intentId: about.id }) : {};
  } else return 'ignored';
  payment ??= await findPayment(db, claim);
  // The tenant may sell elsewhere with the same account, and may have had another one before.
  if (payment === null || payment.accountId !== accountId) return 'ignored';
  trace.paymentId = payment.id;
  const sessionId = payment.sessionId ?? claim.sessionId ?? null;
  if (sessionId === null) return 'ignored';

  const snapshot = await provider.readPayment({ accountId: payment.accountId, sessionId });
  const actor: Actor = { userId: null, staffId: null, requestId: options.requestId };
  await applySnapshot({
    commit: (change) => commitChange(db, change),
    actor,
    paymentId: payment.id,
    snapshot,
    event: { id: event.id, type },
    ...(options.report ? { report: options.report } : {}),
  });
  return 'done';
}

/**
 * Works off a verified event. Never throws: a failure is logged with the type of the event and our
 * ids, and one that is neither the provider's nor a busy database goes to the operators. An event
 * whose id or type is not the provider's kind of text is ignored before anything is read.
 */
export async function receivePaymentEvent(
  event: ProviderEvent,
  provider: PaymentProvider,
  options: PaymentEventOptions,
): Promise<PaymentEventResult> {
  if (!plain(event.id, EVENT_ID) || !plain(event.type, EVENT_TYPE)) return 'ignored';
  const trace: Trace = {};
  try {
    return await workOff(event, provider, options, trace);
  } catch (error) {
    const { requestId, report = reportError } = options;
    const ids = JSON.stringify({ ...trace, requestId });
    console.error(`payments hook: ${event.type} ${ids}: ${scrubError(error)}`);
    if (!(error instanceof PaymentProviderError || error instanceof TenantBusyError)) {
      try {
        await report(error, { requestId });
      } catch (failure) {
        console.error('payments hook: the error could not be sent', scrubError(failure));
      }
    }
    return 'failed';
  }
}
