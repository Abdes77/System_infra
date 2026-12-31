// A closed workspace settles its payments until its deletion began to remove rows (step TWS9F1S01;
// autobuild/archive/TWS9F1/SPEC.md Q45.913, Q45.914, Q45.918, Q45.920): the refund that was asked for is
// sent, what happens at Stripe is stored once, and from the line of the deletion on nothing is
// written, also by an event or a run that began before it (two connections: ours and the deletion's).
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type Actor,
  closeTenantToChanges,
  platformApi,
  purgeTenantBatch,
  tenantRowsLeft,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import {
  PAYMENTS_DAILY_JOB,
  PAYMENTS_LOOK_JOB,
  PAYMENTS_REFUND_JOB,
} from '../../src/tenant-payments/jobs.ts';
import { refundPayment } from '../../src/tenant-payments/refunds.ts';
import { asMigrator } from '../schedule/support.ts';
import { dropDeletions, LINE, plantDeletion, setStatus } from './closing.ts';
import {
  type AppRig,
  effectsOf,
  eventsOf,
  idOf,
  onEffect,
  type Paid,
  plannedTenant,
  refundEffectsOf,
  refundRowsOf,
  runOnce,
  runRefundJob,
  type Started,
  setStored,
  startPaymentsRig,
  storedPayment,
  toldOf,
  triesOf,
} from './payments-rig.ts';
import type { Delivered, PayingTenant } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const root = fileURLToPath(new URL('../../../..', import.meta.url));
const childFile = fileURLToPath(new URL('./refund-child.ts', import.meta.url));

const ALL = 24_950;
const HALF = ALL / 2;
const admin: Actor = { userId: newId(), staffId: null, requestId: 'payments-closed-test' };
const PAID_ONCE = [['paid', 'paid']];
/** The rows of a tenant that payments write. */
const TABLES = ['payment_events', 'payment_refunds', 'payments'];

let rig: AppRig;
beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  rig = await startPaymentsRig();
  rig.use();
});
afterAll(async () => {
  await rig.close();
  await closeJobsHarness();
  resetJobs();
});
beforeEach(() => {
  rig.use();
  for (const name of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, name).mockImplementation(() => {});
  }
});
afterEach(async () => {
  onEffect(null);
  vi.restoreAllMocks();
  rig.connect.clearFaults();
  await rig.connect.idle();
});

const close = (t: PayingTenant) => setStatus(t.tenantId, 'closed');
const one = async (step: () => Promise<unknown>) => (await rig.during(step)) as Delivered[];
/** Sends an event: the answer, and how many calls to Stripe it took. */
async function sent(event: Delivered) {
  rig.sent.length = 0;
  return { status: await rig.send(event), calls: rig.sent.length };
}
const IGNORED = { status: 200, calls: 0 };
/** `[amount, state]` of each refund of the payment at Stripe. */
const atStripe = (p: Paid) => rig.refundsAt(p.intentId).map((r) => [r.amount, r.status]);
const refund = (p: Paid, amountMinor: number) =>
  refundPayment(p.t.db, admin, { paymentId: p.paymentId, amountMinor, commandId: newId() });

/** A refund whose caller died before it was sent, or right after. */
async function killedRefund(p: Paid, killed: 'reserved' | 'sent'): Promise<string> {
  const { STRIPE_CONNECT_SECRET_KEY: _key, ...env } = process.env;
  const input = {
    ...{ tenantId: p.t.tenantId, paymentId: p.paymentId, amountMinor: HALF },
    ...{ commandId: newId(), userId: admin.userId, killed },
  };
  const child = spawn(process.execPath, ['--import', 'tsx', childFile, JSON.stringify(input)], {
    cwd: root,
    env: {
      ...env,
      STRIPE_MOCK_URL: rig.mock.url,
      TSX_TSCONFIG_PATH: join(root, 'tools/dev/tsconfig.json'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let text = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (chunk: Buffer) => {
      text += chunk.toString('utf8');
    });
  }
  const signal = await new Promise((resolve) => child.once('close', (_code, by) => resolve(by)));
  expect(signal, text).toBe('SIGKILL');
  const [row] = await refundRowsOf(p);
  expect(row).toMatchObject({ state: 'asked', provider_refund_id: null });
  return row?.id as string;
}

/** Everything the payment left behind. */
const stateOf = async (p: Started) => [
  await storedPayment(p),
  await refundRowsOf(p),
  await eventsOf(p),
  await toldOf(p),
  await effectsOf(p),
];

describe('a refund asked for before the closing', () => {
  it.each([
    ['reserved', 0],
    ['sent', 1],
  ] as const)(
    'is sent after it, once: the caller died with it %s',
    { timeout: 60_000 },
    async (killed, made) => {
      const t = await plannedTenant(rig);
      const p = await rig.paid(t);
      const refundId = await killedRefund(p, killed);
      expect(atStripe(p)).toHaveLength(made);
      await close(t);
      expect(await runRefundJob(t, refundId)).toBe('done');
      expect(atStripe(p)).toEqual([[HALF, 'succeeded']]);
      expect(await refundRowsOf(p)).toMatchObject([{ state: 'done', error_code: null }]);
      expect(await storedPayment(p)).toMatchObject({ refunded_minor: HALF });
      expect(await refundEffectsOf(p)).toEqual([HALF]);
      expect(await triesOf(t, refundId)).toEqual([]);
    },
  );

  it('whose job is lost is found by the daily run of the closed workspace', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.paid(t);
    rig.connect.fail('refunds.create', 503, { times: 5 });
    await refund(p, HALF);
    rig.connect.clearFaults();
    await asMigrator(
      t.tenantId,
      `update tenant.payment_refunds set updated_at = now() - interval '3 hours'
        where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    await close(t);
    expect(atStripe(p)).toEqual([]);
    expect(await runOnce(t, PAYMENTS_DAILY_JOB, null)).toBe('done');
    const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(ran.filter((r) => r.job === PAYMENTS_REFUND_JOB).map((r) => r.outcome)).toContain(
      'done',
    );
    expect(atStripe(p)).toEqual([[HALF, 'succeeded']]);
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'done' }]);
    expect(await refundEffectsOf(p)).toEqual([HALF]);
  });

  it('that failed here although its money left becomes done, and holds its amount again', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.paid(t);
    const refundId = await killedRefund(p, 'sent');
    await close(t);
    // As a cancel by staff leaves it while a sending is under way.
    await asMigrator(
      t.tenantId,
      `update tenant.payment_refunds set state = 'failed', error_code = 'cancelled_by_staff'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [t.tenantId, refundId],
    );
    expect((await sent(rig.another(p))).status).toBe(200);
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'done', error_code: null }]);
    expect(await refundEffectsOf(p)).toEqual([HALF]);
    await setStatus(t.tenantId, 'active');
    // Never more goes back than came in.
    await expect(refund(p, HALF + 1)).rejects.toMatchObject({
      issues: [{ code: 'refund_too_large' }],
    });
    await refund(p, HALF);
    expect(atStripe(p)).toEqual([
      [HALF, 'succeeded'],
      [HALF, 'succeeded'],
    ]);
  }, 60_000);
});

describe('an event of a closed workspace', () => {
  it('a payment that arrives late is stored', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.opened(t);
    await close(t);
    const [event] = await one(() => rig.connect.paySession(p.sessionId));
    expect((await sent(event as Delivered)).status).toBe(200);
    expect(await sent(event as Delivered)).toEqual(IGNORED);
    expect(await storedPayment(p)).toMatchObject({ state: 'paid', received_minor: ALL });
    expect(await eventsOf(p)).toEqual({ [idOf(event as Delivered)]: 'changed' });
    expect(await effectsOf(p)).toEqual(PAID_ONCE);
  });

  it('whose event was lost is found by its look', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.opened(t);
    await close(t);
    await one(() => rig.connect.paySession(p.sessionId));
    await setStored(p, `look_at = now() - interval '2 hours'`);
    expect(await runOnce(t, PAYMENTS_DAILY_JOB, null)).toBe('done');
    await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(await storedPayment(p)).toMatchObject({ state: 'paid' });
    expect(await effectsOf(p)).toEqual(PAID_ONCE);
  });

  it('a dispute and its end are stored, once each', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.paid(t);
    await close(t);
    let id = '';
    const [opened] = await one(async () => {
      ({ id } = await rig.connect.openDispute(p.intentId, { dueBy: 1_800_000_000 }));
    });
    for (const _ of [1, 2]) expect((await sent(opened as Delivered)).status).toBe(200);
    expect(await storedPayment(p)).toMatchObject({ state: 'paid', dispute: 'open' });
    const [closed] = await one(() => rig.connect.closeDispute(id, 'lost'));
    for (const _ of [1, 2]) expect((await sent(closed as Delivered)).status).toBe(200);
    expect(await storedPayment(p)).toMatchObject({ dispute: 'lost' });
    expect(Object.keys(await eventsOf(p))).toHaveLength(3);
    expect(await effectsOf(p)).toEqual([...PAID_ONCE, ['disputed', 'paid'], ['disputed', 'paid']]);
    expect((await toldOf(p)).map(([code]) => code)).toEqual(['dispute_open', 'dispute_lost']);
  });

  it('a returned refund is stored, and the money counts as ours again', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.paid(t);
    await refund(p, HALF);
    const [made] = rig.refundsAt(p.intentId);
    await close(t);
    const events = await one(() => rig.connect.setRefund(made?.id as string, 'failed'));
    for (const event of [...events, ...events]) expect((await sent(event)).status).toBe(200);
    expect(await refundRowsOf(p)).toMatchObject([{ state: 'failed' }]);
    expect(await storedPayment(p)).toMatchObject({ refunded_minor: 0 });
    expect(await refundEffectsOf(p)).toEqual([HALF, -HALF]);
    expect((await toldOf(p)).map(([code]) => code)).toEqual(['refund_failed']);
  });

  it('opened again, an older payment knows the dispute of the closing', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.paid(t);
    // Older than anything the daily run compares.
    const at = `now() - interval '60 days'`;
    await setStored(p, `created_at = ${at}, looked_at = ${at}`);
    await close(t);
    const events = await one(() => rig.connect.openDispute(p.intentId));
    for (const event of events) expect((await sent(event)).status).toBe(200);
    await setStatus(t.tenantId, 'active');
    expect(await runOnce(t, PAYMENTS_DAILY_JOB, null)).toBe('done');
    expect(await storedPayment(p)).toMatchObject({ state: 'paid', dispute: 'open' });
    expect((await toldOf(p)).map(([code]) => code)).toEqual(['dispute_open']);
    await expect(refund(p, 1)).rejects.toMatchObject({ issues: [{ code: 'payment_disputed' }] });
  });
});

describe('the deletion', () => {
  it('before its line changes nothing: queued, looking, keeping the audit log, cancelled', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.paid(t);
    await close(t);
    for (const [state, cursor] of [
      ['queued', {}],
      ['running', { phase: 'check' }],
      ['running', { phase: 'retain', removalStartedAt: null, filesRemoved: null }],
      ['running', { phase: 'objects' }],
      ['cancelled', { phase: 'objects' }],
    ] as const) {
      await plantDeletion(t.tenantId, state, cursor);
      const event = rig.another(p);
      expect((await sent(event)).status, `${state} ${JSON.stringify(cursor)}`).toBe(200);
      expect(Object.keys(await eventsOf(p))).toContain(idOf(event));
      expect(await runOnce(t, PAYMENTS_DAILY_JOB, null)).toBe('done');
      await dropDeletions(t.tenantId);
    }
  });

  it('from the purge on an event writes nothing, and no job runs', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.paid(t);
    const waiting = await killedRefund(p, 'reserved');
    const late = await rig.opened(t);
    const [paid] = await one(() => rig.connect.paySession(late.sessionId));
    const [disputed] = await one(() => rig.connect.openDispute(p.intentId));
    const charge = { object: 'charge', id: 'ch_1', payment_intent: p.intentId };
    const noted = rig.forged(paid as Delivered, { type: 'charge.updated' }, charge);
    await close(t);
    const before = [await stateOf(p), await stateOf(late)];
    const [next] = await triesOf(t, waiting);
    for (const [state, cursor] of [
      ['running', { phase: 'purge' }],
      ['failed', { phase: 'purge' }],
      ['running', LINE],
      ['failed', LINE],
      ['running', { phase: 'objects', filesRemoved: 0 }],
      ['queued', { phase: 'platform' }],
    ] as const) {
      const what = `${state} ${JSON.stringify(cursor)}`;
      await plantDeletion(t.tenantId, state, cursor);
      for (const event of [paid, disputed, noted] as Delivered[]) {
        expect(await sent(event), what).toEqual(IGNORED);
      }
      rig.sent.length = 0;
      expect(await runOnce(t, PAYMENTS_REFUND_JOB, next?.outboxId as string), what).toBe('skipped');
      expect(await runOnce(t, PAYMENTS_DAILY_JOB, null), what).toBe('skipped');
      expect(rig.sent, what).toEqual([]);
      expect([await stateOf(p), await stateOf(late)], what).toEqual(before);
      await dropDeletions(t.tenantId);
    }
    expect(atStripe(p)).toEqual([]);
  }, 60_000);

  it('events of the account go on as before', async () => {
    const t = await plannedTenant(rig);
    await close(t);
    await plantDeletion(t.tenantId, 'running', LINE);
    const [limited] = await one(() => rig.connect.setAccount(t.accountId, { cardPayments: false }));
    expect((await sent(limited as Delivered)).status).toBe(200);
    expect((await platformApi().payment_account_get(t.tenantId))?.state).toBe('limited');
    // One that cannot be worked off is not taken for an event the deletion overtook.
    rig.connect.fail('accounts.read', 400);
    expect((await sent(limited as Delivered)).status).toBe(500);
  });

  /** What the deletion does from its line on, over its own connection. */
  async function remove(t: PayingTenant): Promise<void> {
    await plantDeletion(t.tenantId, 'running', LINE);
    await closeTenantToChanges(t.tenantId);
    for (const table of TABLES) {
      while ((await purgeTenantBatch(t.tenantId, table, 1_000)) > 0);
    }
  }
  const left = (t: PayingTenant) => tenantRowsLeft(t.tenantId, TABLES);

  it('begins while an event that passed the gate asks Stripe: 200, no row, no alarm', async () => {
    const t = await plannedTenant(rig);
    const [p, disputed] = [await rig.opened(t), await rig.paid(t)];
    const [paid] = await one(() => rig.connect.paySession(p.sessionId));
    const [dispute] = await one(() => rig.connect.openDispute(disputed.intentId));
    await close(t);
    const reported = vi.mocked(console.error);
    reported.mockClear();
    let removed: Promise<void> | undefined;
    const stop = rig.connect.onRequest(async ({ op, phase }) => {
      if (op !== 'sessions.read' || phase !== 'done') return;
      // Both have passed the gate, and neither has written.
      removed ??= remove(t);
      await removed;
    });
    const answers = await Promise.all([paid, dispute].map((e) => rig.send(e as Delivered)));
    stop();
    expect(answers).toEqual([200, 200]);
    expect(removed).toBeDefined();
    expect(await left(t)).toEqual([]);
    expect(reported).not.toHaveBeenCalled();
  });

  it('waits for an event that is writing, and takes its row with the others', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.opened(t);
    const [paid] = await one(() => rig.connect.paySession(p.sessionId));
    await close(t);
    let removed: Promise<void> | undefined;
    let over = false;
    onEffect(async () => {
      // In the transaction of the event, with its rows written and not committed.
      removed = remove(t).then(() => {
        over = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(over).toBe(false);
    });
    expect(await rig.send(paid as Delivered)).toBe(200);
    await removed;
    expect(over).toBe(true);
    expect(await left(t)).toEqual([]);
    // The repeat finds the gate shut.
    expect(await sent(paid as Delivered)).toEqual(IGNORED);
  });

  it('begins while a refund is sent: one refund, a quiet end, no second try', async () => {
    const t = await plannedTenant(rig);
    const p = await rig.paid(t);
    const refundId = await killedRefund(p, 'reserved');
    await close(t);
    const [next] = await triesOf(t, refundId);
    const stop = rig.connect.onRequest(async ({ op, phase }) => {
      if (op === 'refunds.create' && phase === 'done') await remove(t);
    });
    expect(await runOnce(t, PAYMENTS_REFUND_JOB, next?.outboxId as string)).toBe('skipped');
    stop();
    expect(await left(t)).toEqual([]);
    expect(await runOnce(t, PAYMENTS_REFUND_JOB, next?.outboxId as string)).toBe('skipped');
    expect(atStripe(p)).toEqual([[HALF, 'succeeded']]);
  }, 60_000);

  it('of one workspace leaves the events and jobs of another closed one alone', async () => {
    const [a, b] = [await plannedTenant(rig), await plannedTenant(rig)];
    const p = await rig.opened(b);
    const [paid] = await one(() => rig.connect.paySession(p.sessionId));
    await close(a);
    await close(b);
    await remove(a);
    expect((await sent(paid as Delivered)).status).toBe(200);
    expect(await effectsOf(p)).toEqual(PAID_ONCE);
    expect(await runOnce(b, PAYMENTS_DAILY_JOB, null)).toBe('done');
  });
});

it('a closed workspace that is being moved is no deletion: 500, and the repeat works', async () => {
  const t = await plannedTenant(rig);
  const p = await rig.opened(t);
  const [paid] = await one(() => rig.connect.paySession(p.sessionId));
  await close(t);
  const setState = (state: string | null) =>
    asMigrator(t.tenantId, 'select hosting.set_state($1::uuid, $2::text, null)', [
      t.tenantId,
      state,
    ]);
  await setState('read_only');
  expect((await sent(paid as Delivered)).status).toBe(500);
  expect(await runOnce(t, PAYMENTS_LOOK_JOB, null)).toBe('done');
  await setState(null);
  expect((await sent(paid as Delivered)).status).toBe(200);
  expect(await effectsOf(p)).toEqual(PAID_ONCE);
});
