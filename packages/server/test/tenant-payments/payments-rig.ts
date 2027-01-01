// The stand-in for Stripe, the whole client app and a test purpose together (track TWS9, from step
// TWS9S05 on): payments that are started, opened and paid as a payer does it, and the events of
// Stripe, which arrive only when a test sends them, in the order and as often as it likes. An
// effect of the purpose is an event `test.effect` in the outbox, written in the transaction of the
// state, so what is counted is what was committed.
import { commitChange, type Json, type TenantWriteTx, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue, QueueJob } from '@erp/db/queue';
import { withConn } from '@erp/db/testing';
import { type RunOutcome, runJob } from '@erp/jobs';
import { signature } from '../../../../tools/stripe-mock/server.mjs';
import type { AppDeps } from '../../src/app.ts';
import { PAYMENTS_HOOK_PATH } from '../../src/routes/payments-hook.ts';
import { preparePayment } from '../../src/tenant-payments/prepare.ts';
import { definePaymentPurpose } from '../../src/tenant-payments/purposes.ts';
import type { PaymentRow, PreparePaymentInput } from '../../src/tenant-payments/types.ts';
import { testApp } from '../../src/testing.ts';
import { asMigrator } from '../schedule/support.ts';
import {
  type Delivered,
  type PayingTenant,
  type PaymentsRig,
  payingTenant,
  paymentInput,
  prepared,
  startRig,
} from './support.ts';

// ---- the purpose ----

export const TEST_PURPOSE = 'test.effect';
export type EffectKind = 'paid' | 'waiting' | 'expired' | 'refunded' | 'disputed' | 'differs';
type InHandler = (tx: TenantWriteTx, p: PaymentRow, kind: EffectKind) => Promise<void> | void;

let inHandler: InHandler | null = null;
/** Runs inside each handler after its effect was written, until it is given null. */
export function onEffect(fn: InHandler | null): void {
  inHandler = fn;
}

async function effect(tx: TenantWriteTx, p: PaymentRow, kind: EffectKind, extra: Json = null) {
  await writeEvent(tx, {
    topic: 'test.effect',
    payload: { paymentId: p.id, kind, state: p.state, extra },
  });
  await inHandler?.(tx, p, kind);
}
definePaymentPurpose({
  key: TEST_PURPOSE,
  paid: (tx, p) => effect(tx, p, 'paid'),
  waiting: (tx, p) => effect(tx, p, 'waiting'),
  expired: (tx, p) => effect(tx, p, 'expired'),
  refunded: (tx, p, amountMinor) => effect(tx, p, 'refunded', { amountMinor }),
  disputed: (tx, p) => effect(tx, p, 'disputed', { dispute: p.dispute }),
  differs: (tx, p) =>
    effect(tx, p, 'differs', { came: p.receivedMinor, currency: p.receivedCurrency }),
});

// ---- what is stored ----

/** A payment that was started, and its pay address. */
export interface Started {
  t: PayingTenant;
  paymentId: string;
  payUrl: string;
  input: PreparePaymentInput;
}

export interface StoredPaymentRow {
  state: string;
  session_id: string | null;
  intent_id: string | null;
  email: string | null;
  paid_at: Date | null;
  waiting_at: Date | null;
  expired_at: Date | null;
  received_minor: number;
  received_currency: string | null;
  refunded_minor: number;
  refund_pending: boolean;
  refunds_listed: number;
  refunds_failed: number;
  refunded_at: Date | null;
  dispute: string | null;
  alarm_code: string | null;
  looked_at: Date | null;
}

export async function storedPayment(p: Started): Promise<StoredPaymentRow> {
  const [row] = await asMigrator<StoredPaymentRow>(
    p.t.tenantId,
    `select state, session_id, intent_id, email, paid_at, waiting_at, expired_at,
            received_minor::float8 as received_minor, received_currency,
            refunded_minor::float8 as refunded_minor, refund_pending, refunds_listed,
            refunds_failed, refunded_at, dispute, alarm_code, looked_at
       from tenant.payments where tenant_id = $1::uuid and id = $2::uuid`,
    [p.t.tenantId, p.paymentId],
  );
  return row as StoredPaymentRow;
}

/** Changes the row as its owner, past the guard: what the clock or an earlier crash would do. */
export const setStored = (p: Started, change: string) =>
  asMigrator(
    p.t.tenantId,
    `update tenant.payments set ${change} where tenant_id = $1::uuid and id = $2::uuid`,
    [p.t.tenantId, p.paymentId],
  );

/** The ids of the events worked off for a payment, with their outcome, by id. */
export const eventsOf = async (p: Started): Promise<Record<string, string>> => {
  const rows = await asMigrator<{ event_id: string; outcome: string }>(
    p.t.tenantId,
    `select event_id, outcome from tenant.payment_events
      where tenant_id = $1::uuid and payment_id = $2::uuid`,
    [p.t.tenantId, p.paymentId],
  );
  return Object.fromEntries(rows.map((row) => [row.event_id, row.outcome]));
};

export interface OutboxEvent {
  topic: string;
  payload: Record<string, unknown>;
}
const JOB_TOPICS = ['job.payments.look', 'job.payments.tell'];
/** What the payment left in the outbox after it was opened, its queued looks and notices aside. */
export const outboxOf = async (p: Started): Promise<OutboxEvent[]> =>
  (await allOf(p)).filter((e) => !JOB_TOPICS.includes(e.topic));
/** What the admins are to be told of the payment: `[code, day]`, in order. */
export const toldOf = async (p: Started) =>
  (await allOf(p))
    .filter((e) => e.topic === 'job.payments.tell')
    .map(({ payload }) => {
      const { paymentId, code, day, ...more } = payload;
      if (paymentId !== p.paymentId || Object.keys(more).length > 0) throw new Error('told more');
      return [code, day];
    });
const allOf = (p: Started): Promise<OutboxEvent[]> =>
  asMigrator<OutboxEvent>(
    p.t.tenantId,
    `select topic, payload from (
       select id, topic, payload from tenant.outbox where tenant_id = $1::uuid
       union all
       select id, topic, payload from tenant.outbox_v2 where tenant_id = $1::uuid) o
      where payload->>'paymentId' = $2
        and topic not in ('payments.started', 'payments.opened')
      order by id`,
    [p.t.tenantId, p.paymentId],
  );
export const topicsOf = async (p: Started) => (await outboxOf(p)).map((e) => e.topic);
/** The effects of the purpose that were committed: `[kind, state the handler saw]`. */
export const effectsOf = async (p: Started) =>
  (await outboxOf(p))
    .filter((e) => e.topic === 'test.effect')
    .map((e) => [e.payload.kind, e.payload.state]);

/** The differences the purpose was told of what was given back, in order. */
export const refundEffectsOf = async (p: Started) =>
  (await outboxOf(p))
    .filter((e) => e.topic === 'test.effect' && e.payload.kind === 'refunded')
    .map((e) => (e.payload.extra as { amountMinor: number }).amountMinor);

export interface StoredRefundRow {
  id: string;
  command_id: string;
  amount_minor: number;
  state: string;
  provider_refund_id: string | null;
  error_code: string | null;
  created_by: string | null;
}
/** Our refunds of a payment as they are stored, the oldest first. */
export const refundRowsOf = (p: Started) =>
  asMigrator<StoredRefundRow>(
    p.t.tenantId,
    `select id, command_id, amount_minor::int, state, provider_refund_id, error_code, created_by
       from tenant.payment_refunds where tenant_id = $1::uuid and payment_id = $2::uuid
      order by created_at, id`,
    [p.t.tenantId, p.paymentId],
  );

/** The audit details of the events of a payment, in order. */
export const auditOf = async (p: Started) => {
  const rows = await asMigrator<{ detail: Record<string, unknown> }>(
    p.t.tenantId,
    `select detail from (
       select id, action, object_id, detail from tenant.audit_log where tenant_id = $1::uuid
       union all
       select id, action, object_id, detail from tenant.audit_log_v2 where tenant_id = $1::uuid) a
      where action = 'payments.event' and object_id = $2
      order by id`,
    [p.t.tenantId, p.paymentId],
  );
  return rows.map((row) => row.detail);
};

// ---- jobs ----

/** A tenant that takes payments, of a plan: with the feature `core`, as every plan has it. */
export async function plannedTenant(rig: PaymentsRig): Promise<PayingTenant> {
  const t = await payingTenant(rig);
  await withConn('migrator', 'platform', async (c) => {
    await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
    await c.query(
      `update platform.tenant_overrides set features = features || '{"core": true}'
        where tenant_id = $1::uuid`,
      [t.tenantId],
    );
  });
  return t;
}

/** One run by the real runner; the queue under it only takes the answer. */
export async function runOnce(
  t: PayingTenant,
  job: string,
  ref: string | null,
  lastAttempt = false,
): Promise<RunOutcome> {
  const fetched: QueueJob = {
    id: newId(),
    queue: 'automation',
    data: { v: 1, job, tenantId: t.tenantId, ref, n: 0 },
    attempt: lastAttempt ? 5 : 1,
    lastAttempt,
    createdOn: new Date(),
  };
  const queue = {
    databaseId: 'main',
    send: async () => newId(),
    complete: async () => {},
    fail: async () => {},
  };
  return runJob(fetched, { queue: queue as unknown as Queue });
}

/** The tries to come of a refund: what the dispatcher will make a run of, and when. */
export async function triesOf(
  t: PayingTenant,
  refundId: string,
): Promise<{ outboxId: string; at: Date }[]> {
  const queued = await asMigrator<{ id: string }>(
    t.tenantId,
    `select id from (
       select id, topic, payload from tenant.outbox where tenant_id = $1::uuid
       union all
       select id, topic, payload from tenant.outbox_v2 where tenant_id = $1::uuid) o
      where topic = 'job.payments.refund.send' and payload->>'refundId' = $2`,
    [t.tenantId, refundId],
  );
  return withConn('dispatch', 'tenant', async (c) => {
    const rows = await c.query<{ outbox_id: string; run_at: Date }>(
      'select outbox_id, run_at from jobs.due where outbox_id = any($1::uuid[]) order by run_at',
      [queued.map((row) => row.id)],
    );
    return rows.map((row) => ({ outboxId: row.outbox_id, at: row.run_at }));
  });
}

/** The try to come of a refund, now; its pointer goes, as the dispatcher takes it. */
export async function runRefundJob(
  t: PayingTenant,
  refundId: string,
  lastAttempt = false,
): Promise<RunOutcome> {
  const [next, ...more] = await triesOf(t, refundId);
  if (next === undefined || more.length > 0) throw new Error(`${more.length} tries more, or none`);
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.due where outbox_id = $1::uuid', [next.outboxId]),
  );
  return runOnce(t, 'payments.refund.send', next.outboxId, lastAttempt);
}

// ---- the rig ----

/** Starts the stand-in and the app; `deps`: those of the app, `options`: those of the stand-in. */
export async function startPaymentsRig(
  client: 'gate' | 'standin' = 'gate',
  deps: AppDeps = {},
  options: Parameters<typeof startRig>[1] = {},
) {
  const rig = await startRig(client, options);
  const app = testApp(deps);
  const { connect } = rig.mock;

  /** What the stand-in delivered since the last call. */
  const taken = (): Delivered[] => rig.delivered.splice(0);

  /** The events a step at Stripe causes, not yet sent to the app. */
  async function during(step: () => Promise<unknown>): Promise<Delivered[]> {
    await connect.idle();
    rig.delivered.length = 0;
    await step();
    await connect.idle();
    return taken();
  }

  /** Starts a payment of the test purpose. */
  async function start(
    t: PayingTenant,
    extra: Partial<PreparePaymentInput> = {},
    purpose = TEST_PURPOSE,
  ): Promise<Started> {
    const input = paymentInput(purpose, extra);
    const made = await commitChange(t.db, {
      actor: { userId: null, staffId: null, requestId: newId() },
      action: 'test.order',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => preparePayment(tx, input),
      audit: () => ({}),
      events: () => [{ topic: 'test.ordered', payload: {} }],
    });
    const { paymentId, payUrl } = prepared(made);
    return { t, paymentId, payUrl, input };
  }

  /** The payer opens the address; answers the session. */
  async function open(p: Started): Promise<string> {
    const res = await app.fetch(new Request(p.payUrl));
    const page = res.headers.get('location') ?? '';
    const { session_id: sessionId } = await storedPayment(p);
    if (res.status !== 303 || sessionId === null || !page.endsWith(sessionId)) {
      throw new Error(`the page did not open: ${res.status}`);
    }
    return sessionId;
  }

  async function opened(t: PayingTenant, extra: Partial<PreparePaymentInput> = {}) {
    const p = await start(t, extra);
    return { ...p, sessionId: await open(p) };
  }

  /** The intent of a session that was paid. */
  const intentOf = (sessionId: string) =>
    connect.state.sessions.get(sessionId)?.object.payment_intent as string;

  /** Posts a body to the hook as Stripe does. */
  const post = (body: BodyInit, headers: Record<string, string> = {}) =>
    app.fetch(
      new Request(`https://app.erp.test${PAYMENTS_HOOK_PATH}`, { method: 'POST', headers, body }),
    );

  /** Sends one event to the app; every answer of the hook has to be empty. */
  async function send(event: Delivered): Promise<number> {
    const res = await post(event.payload, event.headers);
    const text = await res.text();
    if (text !== '') throw new Error(`the hook answered ${res.status} with a body`);
    return res.status;
  }

  /** The event with changes of its envelope and object, and an id of its own, signed rightly. */
  function forged(
    event: Delivered,
    change: Record<string, unknown>,
    object: Record<string, unknown> = {},
    secret = connect.secret,
  ): Delivered {
    const body = JSON.parse(event.payload);
    const id = `evt_forged${newId().replaceAll('-', '')}`;
    const changed = { ...body, id, ...change };
    changed.data = { object: { ...body.data.object, ...object } };
    const payload = JSON.stringify(changed);
    const headers = { ...event.headers, 'stripe-signature': signature(payload, secret) };
    return { payload, headers, type: changed.type };
  }

  /** A payment that was paid, there and here. */
  async function paid(t: PayingTenant, extra: Partial<PreparePaymentInput> = {}) {
    const p = await opened(t, extra);
    for (const event of await during(() => connect.paySession(p.sessionId))) await send(event);
    return { ...p, intentId: intentOf(p.sessionId) };
  }

  /** Stripe's own total of what was given back of an intent. */
  const totalAt = (intentId: string): number =>
    connect.books().charges.find((c) => c.object.payment_intent === intentId)?.object
      .amount_refunded ?? 0;

  /** A true event of a paid session that was not sent before: it causes a look and says nothing. */
  function another(p: { sessionId: string }): Delivered {
    const entry = connect
      .events()
      .find((e) => e.type === 'checkout.session.completed' && e.payload.includes(p.sessionId));
    if (entry === undefined) throw new Error('the session has no event');
    const headers = { 'content-type': 'application/json; charset=utf-8' };
    return forged({ payload: entry.payload, headers, type: entry.type }, {});
  }

  /** The refunds of an intent at the stand-in, the oldest first. */
  const refundsAt = (intentId: string) =>
    connect
      .books()
      .refunds.map((r) => r.object)
      .filter((r) => r.payment_intent === intentId);

  return {
    ...{ ...rig, app, connect, taken, during, start, open, opened, intentOf, post, send, forged },
    ...{ paid, refundsAt, totalAt, another },
  };
}
export type AppRig = Awaited<ReturnType<typeof startPaymentsRig>>;
export type Paid = Awaited<ReturnType<AppRig['paid']>>;

export const idOf = (event: Delivered): string => JSON.parse(event.payload).id;
