// TUI26S03: the billing user ends the subscription for the last paid day and takes that back
// (`billing.cancel`, `billing.resume`; the order is the comment of src/billing/cancel.ts, the rules
// autobuild/SPEC.md D2, D11, D13, D15). Through the whole app and the events of Stripe; Stripe is the
// stand-in, no live call. Days pass by moving back every time known of the workspace (`ended-support.ts`).
import { Socket } from 'node:net';
import { getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { addOrganizationMember, findOrCreateUser } from '../../src/auth/index.ts';
import {
  cancelWorkspace,
  END_ASKED,
  END_TAKEN_BACK,
  endRecorder,
  resumeWorkspace,
  stripeClient,
  subscriptionFields,
} from '../../src/billing/index.ts';
import { saveSubscription } from '../../src/billing/store.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import { platformSql } from './advance-support.ts';
import {
  atStripe,
  clockOf,
  DAY,
  daysPass,
  endOf,
  holdOf,
  inFourteenDays,
  rowOf,
  stateOf,
} from './ended-support.ts';
import { auditOf } from './once-support.ts';
import {
  type BillingRig,
  billingRig,
  ensureStandardPlan,
  paidTenant,
  supportCookie,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: BillingRig;
beforeAll(async () => {
  rig = await billingRig();
  // The shared client of the process (used by the procedures) talks to this stand-in.
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
}, 60_000);
afterEach(() => {
  vi.restoreAllMocks();
  rig.held.splice(0);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
});

type Status = Record<string, unknown> & { cancelEndsAt?: string; endsAt?: string };
interface Answer {
  status: number;
  data: unknown;
}
const now = () => Math.floor(Date.now() / 1000);
const isoOf = (seconds: number) => new Date(seconds * 1000).toISOString();
const plus = (iso: string, days: number) => new Date(Date.parse(iso) + days * DAY).toISOString();

/** The refusal's code, or the status when it is none. */
function heard({ status, data }: Answer): string | number {
  if (status === 200) return 'done';
  const issues = (data as { data?: { issues?: { code: string }[] } }).data?.issues;
  return issues?.[0]?.code ?? status;
}

/** A workspace that pays for 2 seats, and its billing user. */
async function workspace() {
  const t = await paidTenant(rig, 2);
  const owner = await signInAs(t.ownerEmail, t.host);
  const ids = [t.subscriptionId];
  const call = (procedure: string, input?: unknown): Promise<Answer> =>
    testApp().as(owner, t.host).call(procedure, input);
  const status = async (): Promise<Status> => {
    const res = await call('billing.status');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data as Status;
  };
  return {
    ...t,
    id: t.subscriptionId,
    call,
    status,
    cancel: (endsAt: string) => call('billing.cancel', { endsAt }),
    resume: () => call('billing.resume'),
    /** Another subscription of the workspace, a copy of the first with `change`, with its row. */
    beside: async (
      change: Partial<Stripe.Subscription>,
      periodEnd = atStripe(rig, t.subscriptionId).items.data[0]?.current_period_end as number,
    ) => {
      const id = `sub_${unique('beside')}`;
      const sub = structuredClone(atStripe(rig, t.subscriptionId));
      Object.assign(sub, { id, latest_invoice: null, ...change });
      const [item] = sub.items.data;
      Object.assign(item ?? {}, { id: `si_${id}`, current_period_end: periodEnd });
      rig.mock.state.subscriptions.set(id, sub);
      await saveSubscription(t.tenantId, 'standard', subscriptionFields(sub as never));
      ids.push(id);
      return id;
    },
    passes: (days: number) => daysPass(rig, t.tenantId, ids, days),
    /** The audit rows of the two procedures, ordered by action. */
    audits: async () =>
      (await auditOf(t.tenantId)).filter((r) =>
        ['billing.cancel', 'billing.resume'].includes(r.action),
      ) as { action: string; detail: Record<string, unknown> }[],
  };
}
type Workspace = Awaited<ReturnType<typeof workspace>>;

/** Its period ends in `days`, here and at Stripe. */
async function endsIn(ws: Workspace, days: number): Promise<void> {
  const end = now() + days * 86_400;
  Object.assign(atStripe(rig, ws.id).items.data[0] ?? {}, { current_period_end: end });
  await rig.mock.setQuantity(ws.id, 2);
}
const periodEnd = (id: string) => atStripe(rig, id).items.data[0]?.current_period_end as number;
/** The day `billing.status` offers. */
async function offered(ws: Workspace): Promise<string> {
  const { cancelEndsAt } = await ws.status();
  expect(cancelEndsAt).toEqual(expect.any(String));
  return cancelEndsAt as string;
}
/** Delivers the events the stand-in sent while they were held back. */
async function deliverHeld(): Promise<number> {
  const events = rig.held.splice(0);
  for (const event of events) expect((await rig.post(JSON.parse(event))).status).toBe(200);
  return events.length;
}

/**
 * The last day comes, `day` as the customer read it: open until then, and in that moment it is shut, for
 * nothing but the end he asked for.
 */
async function endsOn(
  ws: Workspace,
  day: string,
  running: string[],
  late?: () => Promise<unknown>,
) {
  const left = (Date.parse(day) - Date.now()) / DAY;
  await ws.passes(left - 0.01);
  expect(await stateOf(ws.tenantId)).toMatchObject({ stage: 'ok' });
  await ws.passes(0.011);
  for (const id of running) await rig.mock.endPeriod(id);
  await late?.();
  expect(await stateOf(ws.tenantId)).toMatchObject({ state: 'shut', stage: 'shut' });
  const end = await endOf(ws.tenantId);
  expect(end).toMatchObject({ cancelled: true, held: false });
  // The day of now is the day he read, but for the two minutes this went past it.
  expect(Math.abs((end.openUntil?.getTime() ?? 0) - Date.now())).toBeLessThan(5 * 60_000);
  expect(end.openUntil).toEqual(end.endedAt);
}

/** Replaces one call of the shared Stripe client; `real` makes it. */
function onStripe(
  which: 'update' | 'cancel' | 'retrieve',
  instead: (real: () => Promise<unknown>, id: string) => Promise<unknown>,
) {
  const { subscriptions } = stripeClient();
  const real = (subscriptions[which] as (...args: unknown[]) => Promise<unknown>).bind(
    subscriptions,
  );
  return vi
    .spyOn(subscriptions, which)
    .mockImplementation(((...args: unknown[]) =>
      instead(() => real(...args), String(args[0]))) as never);
}
const noAnswer = () => {
  const { errors } = stripeClient();
  return new errors.StripeConnectionError({ message: 'no answer', type: 'api_error' } as never);
};
/**
 * How often each function of the platform about the state of a workspace is asked for while `work` runs, by
 * the statements this process sends: the first function each one names.
 */
async function platformCalls(work: () => Promise<void>): Promise<Record<string, number>> {
  const proto = Socket.prototype as unknown as { write: (...args: unknown[]) => boolean };
  const own = Object.getOwnPropertyDescriptor(proto, 'write');
  const write = proto.write;
  const calls: Record<string, number> = {};
  proto.write = function sent(this: Socket, ...args: unknown[]): boolean {
    const text = args[0] instanceof Uint8Array ? Buffer.from(args[0]).toString('latin1') : '';
    // The text of a statement ends with a zero byte.
    for (const statement of text.split('\0')) {
      const name = /platform_api\.(\w+)/.exec(statement)?.[1];
      if (name && /runtime|billing|subscription|workspace_end/.test(name)) {
        calls[name] = (calls[name] ?? 0) + 1;
      }
    }
    return write.apply(this, args);
  };
  try {
    await work();
  } finally {
    if (own) Object.defineProperty(proto, 'write', own);
    else delete (proto as { write?: unknown }).write;
  }
  return calls;
}
const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});

describe('one subscription', () => {
  it('cancel, read, take it back, cancel again; each on record once', async () => {
    const ws = await workspace();
    const day = await offered(ws);
    expect(day).toBe(isoOf(periodEnd(ws.id)));
    const before = await ws.status();
    // What the page says before he confirms.
    expect(before).toMatchObject({ keptUntil: plus(day, 90), keepDays: 90 });
    expect(before).not.toHaveProperty('endsAt');

    const cancelled = await ws.cancel(day);
    expect(cancelled.data).toEqual({ endsAt: day, keptUntil: plus(day, 90) });
    expect(atStripe(rig, ws.id)).toMatchObject({ status: 'active', cancel_at_period_end: true });
    expect(await rowOf(ws.id)).toMatchObject({ status: 'active', cancel_at_period_end: true });
    const read = await ws.status();
    expect(read).toMatchObject({ endsAt: day, stage: 'ok', state: 'active', subscribed: true });
    for (const key of ['cancelEndsAt', 'endedAt', 'openUntil', 'endedDayUnknown', 'payOpensDays']) {
      expect(read).not.toHaveProperty(key);
    }
    // Nothing is given twice, and nobody waits 14 days for it.
    expect(await holdOf(ws.tenantId)).toBeNull();
    expect(await endOf(ws.tenantId)).toMatchObject({ openUntil: new Date(day), cancelled: false });

    // Pressed again: it is done.
    expect((await ws.cancel(day)).data).toEqual(cancelled.data);
    expect(await ws.audits()).toHaveLength(1);

    const resumed = await ws.resume();
    expect([resumed.status, resumed.data]).toEqual([200, {}]);
    expect(atStripe(rig, ws.id)).toMatchObject({ cancel_at_period_end: false, cancel_at: null });
    expect(await ws.status()).toEqual(before);
    expect(heard(await ws.resume())).toBe('done');

    expect((await ws.cancel(day)).data).toEqual(cancelled.data);
    expect(await ws.status()).toEqual(read);

    const of = (from: string | null, to: string | null) => ({
      before: { endsAt: from },
      after: { endsAt: to },
      subscriptionIds: [ws.id],
      endedSubscriptionIds: [],
    });
    expect((await ws.audits()).map((r) => [r.action, r.detail])).toEqual([
      ['billing.cancel', of(null, day)],
      ['billing.cancel', of(null, day)],
      ['billing.resume', of(day, null)],
    ]);
    await endsOn(ws, day, [ws.id]);
    // After the end there is nothing to take back, and nothing left to cancel.
    expect(heard(await ws.resume())).toBe('already_ended');
    expect(heard(await ws.cancel(day))).toBe('done');
    expect(await ws.audits()).toHaveLength(3);
  });

  it('another day than the one of now is refused, and Stripe is asked for nothing', async () => {
    const ws = await workspace();
    const day = await offered(ws);
    const [update, cancel] = [onStripe('update', (r) => r()), onStripe('cancel', (r) => r())];
    expect(heard(await ws.cancel(plus(day, 1)))).toBe('changed_meanwhile');
    // Renewed at Stripe a moment ago, and we have not heard of it: he read the day of the old period.
    const later = periodEnd(ws.id) + 30 * 86_400;
    Object.assign(atStripe(rig, ws.id).items.data[0] ?? {}, { current_period_end: later });
    expect(heard(await ws.cancel(day))).toBe('changed_meanwhile');
    expect(update).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(atStripe(rig, ws.id)).toMatchObject({ cancel_at_period_end: false, cancel_at: null });
    expect(await ws.audits()).toEqual([]);
    // Read again, the page has the new day, and that one is taken.
    expect(await offered(ws)).toBe(isoOf(later));
    expect(heard(await ws.cancel(isoOf(later)))).toBe('done');
    // Cancelled to it: the old day is no answer to it either.
    expect(heard(await ws.cancel(day))).toBe('changed_meanwhile');
    expect((await ws.call('billing.cancel', { endsAt: 'tomorrow' })).status).toBe(400);
    expect((await ws.call('billing.cancel', { endsAt: day, id: ws.id })).status).toBe(400);
  });

  it('it was renewed between the look and the cancellation: cancelled, and told that the day is another', async () => {
    const ws = await workspace();
    const day = await offered(ws);
    onStripe('update', async (real) => {
      Object.assign(atStripe(rig, ws.id).items.data[0] ?? {}, {
        current_period_end: periodEnd(ws.id) + 30 * 86_400,
      });
      return real();
    });
    expect(heard(await ws.cancel(day))).toBe('changed_meanwhile');
    expect((await ws.status()).endsAt).toBe(plus(day, 30));
    expect((await ws.audits()).map((r) => r.detail.after)).toEqual([{ endsAt: plus(day, 30) }]);
  });

  it('a trial with a card ends on its last day, before the first charge', async () => {
    const ws = await workspace();
    const end = now() + 9 * 86_400;
    Object.assign(atStripe(rig, ws.id), { status: 'trialing', trial_end: end });
    Object.assign(atStripe(rig, ws.id).items.data[0] ?? {}, { current_period_end: end });
    await rig.mock.setQuantity(ws.id, 2);
    const day = await offered(ws);
    expect(day).toBe(isoOf(end));
    expect(heard(await ws.cancel(day))).toBe('done');
    expect(await ws.status()).toMatchObject({ state: 'trialing', trialEndsAt: day, endsAt: day });
    await endsOn(ws, day, [ws.id]);
  });

  it('a debt stays owed: its clock runs on, and the end does not settle it', async () => {
    const ws = await workspace();
    await rig.mock.renew(ws.id, 'failed');
    const since = await clockOf(ws.tenantId);
    expect(since).not.toBeNull();
    const day = await offered(ws);
    expect(heard(await ws.cancel(day))).toBe('done');
    expect(await clockOf(ws.tenantId)).toEqual(since);
    expect(await ws.status()).toMatchObject({
      endsAt: day,
      state: 'past_due',
      pastDueSince: since?.toISOString(),
    });
    await ws.passes((Date.parse(day) - Date.now()) / DAY + 0.01);
    await rig.mock.endPeriod(ws.id);
    expect(await clockOf(ws.tenantId)).not.toBeNull();
    // The stages of the debt, and what paying it would bring.
    const after = await ws.status();
    expect(after).toMatchObject({ payOpensDays: 14, pastDueSince: expect.any(String) });
    expect(after).not.toHaveProperty('endedAt');
    expect(await endOf(ws.tenantId)).toMatchObject({ cancelled: true, goneAt: null });
    expect(heard(await ws.resume())).toBe('already_ended');
    expect(heard(await ws.cancel(day))).toBe('no_subscription');
  });

  it.each([
    ['a day of its own', (id: string) => ({ cancel_at: periodEnd(id) + 40 * 86_400 })],
    ['the end of the period as a day', (id: string) => ({ cancel_at: periodEnd(id) })],
  ])('staff cancelled it to %s: read, taken back by one press', async (_, set) => {
    const ws = await workspace();
    const { cancel_at } = set(ws.id);
    await rig.stripe.subscriptions.update(ws.id, { cancel_at });
    expect((await ws.status()).endsAt).toBe(isoOf(cancel_at));
    expect(heard(await ws.resume())).toBe('done');
    expect(atStripe(rig, ws.id)).toMatchObject({ cancel_at: null, cancel_at_period_end: false });
    const read = await ws.status();
    expect(read).not.toHaveProperty('endsAt');
    expect(read.cancelEndsAt).toBe(isoOf(periodEnd(ws.id)));
    expect((await ws.audits()).map((r) => r.detail.before)).toEqual([{ endsAt: isoOf(cancel_at) }]);
  });

  it('without a subscription there is nothing to cancel and nothing to take back', async () => {
    const ws = await workspace();
    await platformSql('delete from auth.subscription where reference_id = $1::uuid', [ws.tenantId]);
    const read = await ws.status();
    for (const key of ['cancelEndsAt', 'endsAt', 'keptUntil']) expect(read).not.toHaveProperty(key);
    expect(heard(await ws.cancel(isoOf(now())))).toBe('no_subscription');
    expect(heard(await ws.resume())).toBe('no_subscription');
    expect(await ws.audits()).toEqual([]);
  });
});

describe('more than one subscription', () => {
  it('two that run: both end with their periods, the later day is the last one, one press takes both back', async () => {
    const ws = await workspace();
    const second = await ws.beside({}, periodEnd(ws.id) + 5 * 86_400);
    const day = await offered(ws);
    expect(day).toBe(isoOf(periodEnd(second)));
    const cancel = onStripe('cancel', (real) => real());
    expect(heard(await ws.cancel(day))).toBe('done');
    for (const id of [ws.id, second]) {
      expect(atStripe(rig, id)).toMatchObject({ status: 'active', cancel_at_period_end: true });
    }
    expect((await ws.status()).endsAt).toBe(day);
    expect(heard(await ws.resume())).toBe('done');
    for (const id of [ws.id, second]) {
      expect(atStripe(rig, id)).toMatchObject({ status: 'active', cancel_at_period_end: false });
    }
    expect(await offered(ws)).toBe(day);
    expect(cancel).not.toHaveBeenCalled();
    expect(heard(await ws.cancel(day))).toBe('done');
    await ws.passes(26);
    await rig.mock.endPeriod(ws.id);
    expect(await stateOf(ws.tenantId)).toMatchObject({ stage: 'ok' });
    await endsOn(ws, plus(day, -26), [second]);
  });

  it('the second one fails: nothing is said to be done, and the next press does the rest', async () => {
    const ws = await workspace();
    const second = await ws.beside({}, periodEnd(ws.id) + 5 * 86_400);
    const day = await offered(ws);
    quiet();
    let broken = true;
    onStripe('update', async (real, id) => {
      if (broken && id === second) throw noAnswer();
      return real();
    });
    expect((await ws.cancel(day)).status).toBe(500);
    const read = await ws.status();
    expect(read).not.toHaveProperty('endsAt');
    expect(read.cancelEndsAt).toBe(day);
    broken = false;
    expect(heard(await ws.cancel(day))).toBe('done');
    expect((await ws.status()).endsAt).toBe(day);
    // What the first press did is on record too.
    const rows = (await ws.audits()).map((r) => [r.detail.subscriptionIds, r.detail.after]);
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining([
        [[ws.id], { endsAt: null }],
        [[second], { endsAt: day }],
      ]),
    );
  });

  describe.each(['unpaid', 'paused'] as const)('one left behind, `%s`, of a year', (status) => {
    it.each([
      ['its event told at once', false],
      ['its event told only after the last day', true],
    ])(
      '%s: ended at once without an invoice, and access ends on the day he read',
      async (_, late) => {
        const ws = await workspace();
        const old = await ws.beside({ status }, now() + 300 * 86_400);
        const day = await offered(ws);
        expect(day).toBe(isoOf(periodEnd(ws.id)));
        const [invoices, pending] = [rig.mock.state.invoices.size, rig.mock.state.pending.size];
        const cancel = onStripe('cancel', (real) => real());
        const press = () => ws.cancel(day);
        const res = late ? await rig.hold(press) : await press();
        expect(res.data).toEqual({ endsAt: day, keptUntil: plus(day, 90) });
        expect(atStripe(rig, old).status).toBe('canceled');
        expect(atStripe(rig, ws.id)).toMatchObject({
          status: 'active',
          cancel_at_period_end: true,
        });
        expect(cancel.mock.calls.map((args) => [args[0], args[1]])).toEqual([[old, {}]]);
        expect([rig.mock.state.invoices.size, rig.mock.state.pending.size]).toEqual([
          invoices,
          pending,
        ]);
        expect((await ws.status()).endsAt).toBe(day);
        expect(await holdOf(ws.tenantId)).toBeNull();
        const [note] = await platformSql(
          `select end_asked, period_unpaid from platform.billing_end_checks
          where stripe_subscription_id = $1`,
          [old],
        );
        expect(note).toEqual({ end_asked: true, period_unpaid: true });
        expect((await ws.audits())[0]?.detail).toMatchObject({
          subscriptionIds: [ws.id],
          endedSubscriptionIds: [old],
        });
        await endsOn(ws, day, [ws.id], late ? deliverHeld : undefined);
      },
    );
  });

  it('the one left behind cannot be ended: nothing else was asked for, and the next press does it all', async () => {
    const ws = await workspace();
    const old = await ws.beside({ status: 'unpaid' }, now() + 300 * 86_400);
    const day = await offered(ws);
    quiet();
    const broken = onStripe('cancel', async () => {
      throw noAnswer();
    });
    expect((await ws.cancel(day)).status).toBe(500);
    expect(atStripe(rig, old).status).toBe('unpaid');
    expect(atStripe(rig, ws.id).cancel_at_period_end).toBe(false);
    expect(await ws.audits()).toEqual([]);
    expect(await offered(ws)).toBe(day);
    broken.mockRestore();
    expect(heard(await ws.cancel(day))).toBe('done');
    expect(atStripe(rig, old).status).toBe('canceled');
    await endsOn(ws, day, [ws.id]);
  });

  it('the server dies after Stripe ended it: the event finds that the end was asked for', async () => {
    const ws = await workspace();
    const old = await ws.beside({ status: 'unpaid' }, now() + 300 * 86_400);
    const day = await offered(ws);
    quiet();
    // Ended, but no answer, and nothing can be read from then on.
    let dead = false;
    onStripe('retrieve', (real) => (dead ? Promise.reject(noAnswer()) : real()));
    onStripe('cancel', async (real) => {
      await rig.hold(real);
      dead = true;
      throw noAnswer();
    });
    expect((await ws.cancel(day)).status).toBe(500);
    expect(await rowOf(old)).toMatchObject({ status: 'unpaid' });
    vi.restoreAllMocks();
    expect(await deliverHeld()).toBe(1);
    expect(await rowOf(old)).toMatchObject({ status: 'canceled' });
    expect(heard(await ws.cancel(day))).toBe('done');
    expect(await holdOf(ws.tenantId)).toBeNull();
    await endsOn(ws, day, [ws.id]);
  });

  it('the one left behind was paid at Stripe a moment ago: it is not ended at once', async () => {
    const ws = await workspace();
    const old = await ws.beside({ status: 'unpaid' });
    const day = await offered(ws);
    Object.assign(atStripe(rig, old), { status: 'active' });
    const cancel = onStripe('cancel', (real) => real());
    // (Told of it, `events.ts` ends it as a second one that charges, with its trace for staff.)
    expect(heard(await rig.hold(() => ws.cancel(day)))).toBe('done');
    expect(cancel).not.toHaveBeenCalled();
    expect(atStripe(rig, old)).toMatchObject({ status: 'active', cancel_at_period_end: true });
  });
});

// The payment clock is one for the workspace, and beside a subscription that was paid the debt of one that is
// over counts no more (`nothingOwed`): so one that may hold the debt is not ended at once.
describe('a debt of one left behind, while the workspace runs on another that is paid', () => {
  /** Shut for the debt of `old`, whose payment failed 40 days ago. */
  async function shutForDebt(oldPeriodEnd?: number) {
    const ws = await workspace();
    const old = await ws.beside({});
    await rig.hold(() => rig.mock.renew(old, 'failed'));
    rig.held.splice(0);
    const sub = Object.assign(atStripe(rig, old), { status: 'unpaid' });
    if (oldPeriodEnd) {
      Object.assign(sub.items.data[0] ?? {}, { current_period_end: oldPeriodEnd });
    }
    await saveSubscription(ws.tenantId, 'standard', subscriptionFields(sub as never));
    await platformApi('migrator').billing_set_past_due(
      ws.tenantId,
      new Date(Date.now() - 40 * DAY),
    );
    expect(await stateOf(ws.tenantId)).toMatchObject({ stage: 'shut' });
    return { ws, old, day: await offered(ws), since: await clockOf(ws.tenantId) };
  }
  const invoiceOf = (id: string) =>
    [...rig.mock.state.invoices.values()].find(
      (i) => i.parent?.subscription_details?.subscription === id && i.status === 'open',
    );

  it('cancelling and taking it back opens nothing: the debt stays, and both are as they were', async () => {
    const { ws, old, day, since } = await shutForDebt();
    const cancel = onStripe('cancel', (real) => real());
    expect(heard(await ws.cancel(day))).toBe('done');
    expect(cancel).not.toHaveBeenCalled();
    // It ends after the last day, so that whoever pays it then is not charged every month again.
    const after = Date.parse(day) / 1000 + 3600;
    expect(atStripe(rig, old)).toMatchObject({ status: 'unpaid', cancel_at: after });
    expect((await ws.status()).endsAt).toBe(day);
    // The cancellation is on record before the older one is asked for, which has a row of its own.
    const named = (await ws.audits()).map((r) => r.detail);
    expect(named.map((d) => d.subscriptionIds)).toEqual(expect.arrayContaining([[ws.id], [old]]));
    expect(named).toHaveLength(2);
    expect(named.flatMap((d) => d.endedSubscriptionIds)).toEqual([]);
    for (const press of [() => ws.resume(), () => ws.cancel(day), () => ws.resume()]) {
      expect(await clockOf(ws.tenantId)).toEqual(since);
      expect(await stateOf(ws.tenantId)).toMatchObject({ stage: 'shut' });
      expect(heard(await press())).toBe('done');
    }
    for (const id of [ws.id, old]) {
      expect(atStripe(rig, id)).toMatchObject({ cancel_at: null, cancel_at_period_end: false });
    }
    expect(await clockOf(ws.tenantId)).toEqual(since);
    expect(invoiceOf(old)).toBeDefined();
  });

  it('after the last day it is still owed, also once the one left behind ends', async () => {
    const { ws, old, day } = await shutForDebt();
    await ws.cancel(day);
    await ws.passes((Date.parse(day) - Date.now()) / DAY + 0.01);
    for (const id of [ws.id, old]) await rig.mock.endPeriod(id);
    expect(await clockOf(ws.tenantId)).not.toBeNull();
    expect(await stateOf(ws.tenantId)).toMatchObject({ stage: 'shut' });
    expect(await ws.status()).toMatchObject({ payOpensDays: 14 });
    expect(await endOf(ws.tenantId)).toMatchObject({ cancelled: true, goneAt: null });
  });

  it('one of a longer period keeps it: who pays that debt has what he paid for', async () => {
    const { ws, old, day } = await shutForDebt(now() + 300 * 86_400);
    const end = periodEnd(old);
    expect(heard(await ws.cancel(day))).toBe('done');
    expect(atStripe(rig, old)).toMatchObject({ status: 'unpaid', cancel_at_period_end: true });
    expect(periodEnd(old)).toBe(end);
  });

  it('it is asked last, and taken back first: it never ends beside one that goes on', async () => {
    const { ws, old, day } = await shutForDebt();
    quiet();
    const asked: string[] = [];
    let broken = ws.id;
    onStripe('update', async (real, id) => {
      asked.push(id);
      if (id === broken) throw noAnswer();
      return real();
    });
    expect((await ws.cancel(day)).status).toBe(500);
    expect(asked).toEqual([ws.id]);
    broken = old;
    // The workspace is cancelled by then: what is left is ours (end-refused.test.ts).
    expect(heard(await ws.cancel(day))).toBe('done');
    broken = '';
    expect(heard(await ws.cancel(day))).toBe('done');
    expect(asked.slice(1)).toEqual([ws.id, old, old]);
    expect(heard(await ws.resume())).toBe('done');
    expect(asked.slice(4)).toEqual([old, ws.id]);
  });
});

describe('less than 14 days before the last day: nobody gets 14 days for his own press', () => {
  it('Stripe did it and its answer was lost', async () => {
    const ws = await workspace();
    await endsIn(ws, 5);
    const day = await offered(ws);
    onStripe('update', async (real) => {
      await rig.hold(real);
      throw noAnswer();
    });
    expect(heard(await ws.cancel(day))).toBe('done');
    expect(await holdOf(ws.tenantId)).toBeNull();
    expect(await ws.status()).not.toHaveProperty('openUntil');
    await endsOn(ws, day, [ws.id]);
  });

  it('another press finds it at Stripe before the first one saved it', async () => {
    const ws = await workspace();
    await endsIn(ws, 5);
    const day = await offered(ws);
    let second: Answer | undefined;
    onStripe('update', async (real) => {
      const answer = await rig.hold(real);
      second ??= await ws.cancel(day);
      return answer;
    });
    expect(heard(await ws.cancel(day))).toBe('done');
    expect(heard(second as Answer)).toBe('done');
    expect(await ws.audits()).toHaveLength(1);
    expect(await holdOf(ws.tenantId)).toBeNull();
    await endsOn(ws, day, [ws.id]);
  });

  it('but one that ended at Stripe, which nobody told him, gives them', async () => {
    const ws = await workspace();
    await endsIn(ws, 5);
    const day = await offered(ws);
    await rig.hold(() => rig.mock.cancel(ws.id));
    expect(heard(await ws.cancel(day))).toBe('done');
    expect(inFourteenDays(await holdOf(ws.tenantId))).toBe(true);
  });
});

describe('presses that meet', () => {
  it('each did a part: both parts are on record', async () => {
    const ws = await workspace();
    const other = await ws.beside({}, periodEnd(ws.id) + 5 * 86_400);
    const day = await offered(ws);
    let second: Answer | undefined;
    let updates = 0;
    onStripe('update', async (real) => {
      updates += 1;
      const first = updates === 1;
      const answer = await real();
      if (first) second = await ws.cancel(day);
      return answer;
    });
    expect(heard(await ws.cancel(day))).toBe('done');
    expect(heard(second as Answer)).toBe('done');
    const ids = (await ws.audits()).flatMap((r) => r.detail.subscriptionIds as string[]);
    expect([...new Set(ids)].sort()).toEqual([ws.id, other].sort());
  });

  it('two at once: both hear that it is done, Stripe did it once, and it is on record once', async () => {
    const ws = await workspace();
    const day = await offered(ws);
    const updates = () =>
      (rig.mock.state.events as { type: string; event: { data: { object: { id: string } } } }[])
        .filter((e) => e.type === 'customer.subscription.updated')
        .filter((e) => e.event.data.object.id === ws.id).length;
    const sent = updates();
    const both = await Promise.all([ws.cancel(day), ws.cancel(day)]);
    expect(both.map(heard)).toEqual(['done', 'done']);
    expect(updates() - sent).toBe(1);
    expect(await ws.audits()).toHaveLength(1);
    const back = await Promise.all([ws.resume(), ws.resume()]);
    expect(back.map(heard)).toEqual(['done', 'done']);
    expect(updates() - sent).toBe(2);
    expect(await ws.audits()).toHaveLength(2);
    expect(await offered(ws)).toBe(day);
  });

  it.each([
    ['cancels', END_ASKED, 0],
    ['takes it back', END_TAKEN_BACK, 1],
  ] as const)(
    'one %s between the look of the other and its request: Stripe does it once, once on record',
    async (_, action, rows) => {
      const ws = await workspace();
      const day = await offered(ws);
      const takesBack = action === END_TAKEN_BACK;
      if (takesBack) expect(heard(await ws.cancel(day))).toBe('done');
      const updates = onStripe('update', (real) => real());
      let looked = false;
      onStripe('retrieve', async (real) => {
        const sub = await real();
        looked = true;
        return sub;
      });
      // The late one has read Stripe; before it reads anything more, the other press does it all.
      const real = platformApi();
      let other: Answer | undefined;
      const platform = {
        ...real,
        billing_event_state: async (...args: Parameters<typeof real.billing_event_state>) => {
          if (looked && !other) {
            other = { status: 0, data: null };
            other = await (takesBack ? ws.resume() : ws.cancel(day));
          }
          return real.billing_event_state(...args);
        },
      };
      const actor = { userId: null, staffId: null, requestId: newId() };
      const record = await endRecorder(getTenantDb(ws.tenantId), actor, action);
      if (takesBack) await resumeWorkspace(ws.tenantId, record, { platform });
      else await cancelWorkspace(ws.tenantId, new Date(day), record, { platform });
      expect(heard(other as Answer)).toBe('done');
      expect(updates).toHaveBeenCalledTimes(1);
      expect(await ws.audits()).toHaveLength(rows + 1);
      expect(atStripe(rig, ws.id).cancel_at_period_end).toBe(!takesBack);
    },
  );

  it('it is taken back right after Stripe cancelled it: nobody hears that it is cancelled', async () => {
    const ws = await workspace();
    const day = await offered(ws);
    onStripe('update', async (real) => {
      const answer = await real();
      vi.restoreAllMocks();
      await rig.stripe.subscriptions.update(ws.id, { cancel_at_period_end: false });
      return answer;
    });
    const res = heard(await ws.cancel(day));
    // Done anew by this press, or refused; never "done" while the subscription goes on.
    const { endsAt } = await ws.status();
    expect([res, endsAt]).toEqual(
      res === 'done' ? ['done', day] : ['changed_meanwhile', undefined],
    );
    expect(atStripe(rig, ws.id).cancel_at_period_end).toBe(res === 'done');
  });

  it('it ended while it was taken back: that is said, and nothing runs', async () => {
    const ws = await workspace();
    const day = await offered(ws);
    await ws.cancel(day);
    onStripe('update', async (real) => {
      await rig.hold(() => rig.mock.endPeriod(ws.id));
      return real();
    });
    expect(heard(await ws.resume())).toBe('already_ended');
    expect(await rowOf(ws.id)).toMatchObject({ status: 'canceled' });
    expect((await ws.audits()).map((r) => r.action)).toEqual(['billing.cancel']);
  });
});

describe('Stripe fails', () => {
  it('before it did the work: nothing is said to be done, and the next press does it', async () => {
    const ws = await workspace();
    const day = await offered(ws);
    quiet();
    const broken = onStripe('update', async () => {
      throw noAnswer();
    });
    expect((await ws.cancel(day)).status).toBe(500);
    expect(broken).toHaveBeenCalledTimes(1);
    expect(await ws.status()).toMatchObject({ cancelEndsAt: day });
    expect(await ws.audits()).toEqual([]);
    broken.mockRestore();
    expect(heard(await ws.cancel(day))).toBe('done');
    const again = onStripe('update', async () => {
      throw noAnswer();
    });
    expect((await ws.resume()).status).toBe(500);
    expect(await ws.status()).toMatchObject({ endsAt: day });
    again.mockRestore();
    expect(heard(await ws.resume())).toBe('done');
    expect((await ws.audits()).map((r) => r.action)).toEqual(['billing.cancel', 'billing.resume']);
  });

  it('after it did the work: it is done, and on record', async () => {
    const ws = await workspace();
    const day = await offered(ws);
    onStripe('update', async (real) => {
      await rig.hold(real);
      throw noAnswer();
    });
    expect(heard(await ws.cancel(day))).toBe('done');
    expect((await ws.status()).endsAt).toBe(day);
    expect(heard(await ws.resume())).toBe('done');
    expect(await offered(ws)).toBe(day);
    expect((await ws.audits()).map((r) => r.action)).toEqual(['billing.cancel', 'billing.resume']);
  });

  it('after the work, and it stays away: the next press finds it done and puts it on record', async () => {
    const ws = await workspace();
    const day = await offered(ws);
    quiet();
    let away = false;
    onStripe('retrieve', (real) => (away ? Promise.reject(noAnswer()) : real()));
    onStripe('update', async (real) => {
      await rig.hold(real);
      away = true;
      throw noAnswer();
    });
    expect((await ws.cancel(day)).status).toBe(500);
    expect(await ws.audits()).toEqual([]);
    vi.restoreAllMocks();
    // Whichever comes first, the event or he: here the event.
    expect(await deliverHeld()).toBe(1);
    const update = onStripe('update', (real) => real());
    expect(heard(await ws.cancel(day))).toBe('done');
    expect(update).not.toHaveBeenCalled();
    expect((await ws.audits()).map((r) => r.detail.after)).toEqual([{ endsAt: day }]);
  });

  it('it gives the failure of the last press again for the same key: another key is taken', async () => {
    const ws = await workspace();
    const day = await offered(ws);
    quiet();
    const keys: string[] = [];
    const { subscriptions } = stripeClient();
    const real = subscriptions.update.bind(subscriptions) as (...a: unknown[]) => Promise<unknown>;
    vi.spyOn(subscriptions, 'update').mockImplementation((async (...args: unknown[]) => {
      keys.push((args[2] as { idempotencyKey: string }).idempotencyKey);
      if (keys.length > 1) return real(...args);
      throw new (stripeClient().errors.StripeAPIError)({
        message: 'failed',
        type: 'api_error',
        headers: { 'idempotent-replayed': 'true' },
      } as never);
    }) as never);
    expect(heard(await ws.cancel(day))).toBe('done');
    expect(new Set(keys).size).toBe(2);
  });
});

describe('who may', () => {
  it('a member, an administrator who does not pay and a support session are refused, and nothing moves', async () => {
    const ws = await workspace();
    const day = await offered(ws);
    const email = `${unique('other')}@example.test`;
    const other = await findOrCreateUser(email);
    await addOrganizationMember(ws.tenantId, other);
    const member = await signInAs(email, ws.host);
    const owner = await signInAs(ws.ownerEmail, ws.host);
    const support = await supportCookie(ws.ownerId, ws.tenantId);
    const [update, cancel] = [onStripe('update', (r) => r()), onStripe('cancel', (r) => r())];
    const refused = async (who: { cookie: string }) => {
      for (const [procedure, input] of [
        ['billing.cancel', { endsAt: day }],
        ['billing.resume', undefined],
      ] as const) {
        const res = await testApp().as(who, ws.host).call(procedure, input);
        expect([res.status, (res.data as { code: string }).code]).toEqual([403, 'FORBIDDEN']);
      }
    };
    const told = async (who: { cookie: string }) =>
      (await testApp().as(who, ws.host).call('billing.status')).data as Status;
    await refused(member);
    await refused(support);
    // What a cancellation would come to is told only who can make one.
    for (const key of ['cancelEndsAt', 'keptUntil', 'keepDays']) {
      expect(await told(member)).not.toHaveProperty(key);
    }
    const payer = (userId: string) =>
      platformSql(
        'update platform.tenant_billing set billing_user_id = $2::uuid where tenant_id = $1::uuid',
        [ws.tenantId, userId],
      );
    // The owner, an administrator, while somebody else pays.
    await payer(other);
    await refused(owner);
    await payer(ws.ownerId);
    expect(update).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(await ws.audits()).toEqual([]);
    expect(heard(await ws.cancel(day))).toBe('done');
    expect(await told(member)).toMatchObject({ endsAt: day, keptUntil: plus(day, 90) });
  });
});

describe('what the shell is told (`me.get`)', () => {
  it('the last day: the billing user from the cancellation on, everybody in the last 7 days', async () => {
    const ws = await workspace();
    const email = `${unique('member')}@example.test`;
    await addOrganizationMember(ws.tenantId, await findOrCreateUser(email));
    const member = await signInAs(email, ws.host);
    const me = async (who?: { cookie: string }) => {
      const res = who ? await testApp().as(who, ws.host).call('me.get') : await ws.call('me.get');
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data as Record<string, unknown>;
    };
    const day = await offered(ws);
    expect(await me()).not.toHaveProperty('subscriptionEndsAt');
    await ws.cancel(day);
    expect((await me()).subscriptionEndsAt).toBe(day);
    expect(await me(member)).not.toHaveProperty('subscriptionEndsAt');
    await ws.passes((Date.parse(day) - Date.now()) / DAY - 6.9);
    const near = (await ws.status()).endsAt;
    for (const who of [undefined, member]) {
      expect(await me(who)).toMatchObject({ subscriptionEndsAt: near, billingAlert: null });
      expect(await me(who)).not.toHaveProperty('ended');
    }
    await ws.resume();
    expect(await me()).not.toHaveProperty('subscriptionEndsAt');
  });

  it('a workspace that pays and stays is asked about no more than before; the end is read once in 30 s', async () => {
    const ws = await workspace();
    const day = await offered(ws);
    const owner = await signInAs(ws.ownerEmail, ws.host);
    /** The platform's functions two requests of one server call, each by the first name of its statement. */
    const asked = async () => {
      const app = testApp().as(owner, ws.host);
      const calls: Record<string, number>[] = [];
      for (let n = 0; n < 2; n += 1) {
        calls.push(
          await platformCalls(async () => {
            expect((await app.call('me.get')).status).toBe(200);
          }),
        );
      }
      return calls;
    };
    // The state of the workspace is three questions, as it was, and none while it is cached.
    const state = { tenant_runtime: 1, billing_state: 1, auth_subscription_seats: 1 };
    expect(await asked()).toEqual([state, {}]);
    await ws.cancel(day);
    expect(await asked()).toEqual([{ ...state, workspace_end: 1 }, {}]);
    await ws.resume();
    expect(await asked()).toEqual([state, {}]);
  });
});

// Last: it loads the module anew.
it('a database without `workspace_end` answers as if nothing had ended; another failure is thrown', async () => {
  let code = '42883';
  vi.resetModules();
  vi.doMock('@erp/db', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@erp/db')>()),
    platformApi: () => ({
      workspace_end: () => Promise.reject(Object.assign(new Error('refused'), { code })),
    }),
  }));
  try {
    const { workspaceEndOf } = await import('../../src/billing/end.ts');
    expect(await workspaceEndOf(newId())).toBeNull();
    code = '42501';
    await expect(workspaceEndOf(newId())).rejects.toThrow('refused');
  } finally {
    vi.doUnmock('@erp/db');
  }
});
