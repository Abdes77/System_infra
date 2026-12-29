// The events of the provider (autobuild/SPEC.md Q45.905). A signed event only says which payment to
// look at: what happened is read from the provider and merged into the row (./apply.ts). So an event
// that is late, repeated or swapped takes nothing back, and one that is forged with a leaked
// secret can only cause a look.
//
// Three matches lead to a payment, and none is the word of the event alone: the account names the
// tenant (our own table), the payment is one of that tenant, and it was made on that account. What
// the provider then says of the session must name the payment too.
//
// An event of any other type is noted when it is about a payment our own tables can name, and it
// changes nothing. One about something else leaves no trace: the tenant may sell elsewhere with the
// same account, and every one of those sales would leave rows that nobody can delete.
//
// The provider sends the events of every connected account to each address it knows, so with an
// address per region (docs/design/part-31.md 2.18) each deployment also gets those of the other's
// tenants. They are dropped before anything of the tenant is read, and answered as taken: an error
// would bring them again for days, and the provider switches off an address that keeps failing.
//
// A closed workspace settles its payments (Q45.914): its events are worked off like those of an open
// one until its deletion began to remove rows, and from then on they are ignored. The gate is asked
// before the provider and holds no lock: the tenant's rows are in another database. What keeps an
// event that passed it just before from writing beside the deletion is that database: after its line
// the deletion waits for the writes under way, whose rows it then removes with the others, and lets
// in none any more (`tenant_fn.close_tenant_writes`). Such an event is refused, asks the gate again
// and is ignored too.
import {
  type Actor,
  type Change,
  commitChange,
  getTenantDb,
  platformApi,
  TenantBusyError,
  type TenantDb,
} from '@erp/db';
import { scrubError } from '../adapters/scrub.ts';
import { hostingRefusal } from '../middleware/hosting.ts';
import { type ErrorReporter, reportError } from '../middleware/report.ts';
import { databaseElsewhere } from '../regions/guard.ts';
import { refreshAccount } from './accounts.ts';
import { applySnapshot, noteEvent, readLook } from './apply.ts';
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
  /** It is about a payment and passed the gate: `takesEvents` was true. */
  passed?: boolean;
}

/** Whether what happens to the payments of a tenant is stored: open, or closed and still settling. */
async function takesEvents(tenantId: string): Promise<boolean> {
  const api = platformApi();
  const status = (await api.tenant_runtime(tenantId))?.status;
  return status === 'active' || (status === 'closed' && (await api.tenant_settles(tenantId)));
}

/** The types that cause a look. */
const PAYMENT_EVENT =
  /^((checkout\.session|charge\.dispute)\.|charge\.refunded$|refund\.(created|updated|failed)$)/;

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

/**
 * The payment an event of another type is about, as far as our own rows tell. A reference is anybody's
 * who has the account, so it does not count against a session or an intent that we know.
 */
async function findNamed(
  db: TenantDb,
  accountId: string,
  about: ProviderEvent['about'],
): Promise<string | null> {
  const intentId = about.kind === 'intent' ? about.id : null;
  const sessionId = about.kind === 'session' ? about.id : null;
  const [row] = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select id from tenant.payments
        where tenant_id = $1::uuid and account_id = $2
          and (intent_id = $3::text or session_id = $4::text
               or (id = $5::uuid and ($3::text is null or intent_id is null)
                   and ($4::text is null or session_id is null)))
        order by coalesce(intent_id = $3::text or session_id = $4::text, false) desc
        limit 1`,
      [tx.tenantId, accountId, intentId, sessionId, about.paymentRef],
    ),
  );
  return row?.id ?? null;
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
  const runtime = await platformApi().tenant_runtime(tenantId);
  if (runtime !== null && (await databaseElsewhere(runtime.databaseId))) return 'ignored';

  const deauthorized = type === 'account.application.deauthorized';
  if (type === 'account.updated' || deauthorized) {
    const { report } = options;
    const looked = { provider, deauthorized, ...(report ? { report } : {}) };
    await refreshAccount(tenantId, accountId, looked);
    return 'done';
  }
  // What else happens to the account is no payment.
  if (type.startsWith('account.')) return 'ignored';
  // The account events above write in the platform database only, where the deletion locks the
  // tenant first.
  if (!(await takesEvents(tenantId))) return 'ignored';
  trace.passed = true;

  const db = getTenantDb(tenantId);
  const actor: Actor = { userId: null, staffId: null, requestId: options.requestId };
  const commit = <T>(change: Change<T>) => commitChange(db, change);
  // First of all, because finding the payment of a dispute or refund may need a call to the provider.
  if (await workedOff(db, event.id)) return 'done';
  if (!PAYMENT_EVENT.test(type)) {
    const paymentId = await findNamed(db, accountId, about);
    if (paymentId === null) return 'ignored';
    trace.paymentId = paymentId;
    await noteEvent({ commit, actor, paymentId, event: { id: event.id, type } });
    return 'done';
  }
  if (about.id === null) return 'ignored';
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

  await applySnapshot({
    commit,
    actor,
    paymentId: payment.id,
    look: await readLook(db, provider, { accountId, sessionId }),
    event: { id: event.id, type },
    ...(options.report ? { report: options.report } : {}),
  });
  return 'done';
}

/** Whether the deletion of the tenant began while its event was worked off: a repeat is ignored too. */
const isOver = async (tenantId: string): Promise<boolean> => {
  try {
    return !(await takesEvents(tenantId));
  } catch {
    // Nobody knows: the provider sends it again.
    return false;
  }
};

/**
 * Works off a verified event. One about a tenant another region serves is ignored before anything of
 * the tenant is read. A failure is logged with the type of the event and our ids, and one that is neither the provider's, nor a busy database, nor a tenant whose database is
 * being moved (as everywhere, no alarm: the provider sends the event again) goes to the operators.
 * An event whose id or type is not the provider's kind of text is ignored before anything is read.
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
    const { passed, ...known } = trace;
    if (passed && known.tenantId !== undefined && (await isOver(known.tenantId))) return 'ignored';
    const { requestId, report = reportError } = options;
    const ids = JSON.stringify({ ...known, requestId });
    console.error(`payments hook: ${event.type} ${ids}: ${scrubError(error)}`);
    const passes = error instanceof TenantBusyError || hostingRefusal(error) !== null;
    if (!(error instanceof PaymentProviderError || passes)) {
      try {
        await report(error, { requestId });
      } catch (failure) {
        console.error('payments hook: the error could not be sent', scrubError(failure));
      }
    }
    return 'failed';
  }
}
