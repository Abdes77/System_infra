// The advertising money of one tenant as staff tasks (T12HS08c): `advertisingFunds.fees.setTenant` and
// `funds.get`, `list`, `adjust` and `refund`, over the ledger, the stand-in for Stripe and both logs, in a
// database in state B, where the runner opens the tenant as `erp_ops`. Nothing is booked or paid back
// twice: two presses, one press sent twice, a lost answer, a runner that died at each point, a Stripe that
// is slow. What the staff API answers else is in `../advertising/funds.test.ts`, what the engine books in
// `packages/server/test/advertising/funds/staff.test.ts`.
import { AUDIT_LOG_SOURCE, withTickReach } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createStripeClient, type StripeClient } from '@erp/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type StripeMock, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { unsettledVoids } from '../../../server/src/advertising/funds/charges.ts';
import {
  dropDeletions,
  LINE,
  plantDeletion,
} from '../../../server/test/tenant-payments/closing.ts';
import { runStaffTasks } from '../../src/staff-tasks/index.ts';
import { staffTaskKind } from '../../src/staff-tasks/kinds.ts';
import { passesEnded } from '../../src/staff-tasks/start.ts';
import { queueTask } from '../../src/staff-tasks/store.ts';
import { ADMIN_TEST_HOST } from '../../src/testing.ts';
import { book, change, eurTenant, stoppedTenant, unpaidTenant } from '../advertising/support.ts';
import { inTenant } from '../lifecycle/delete-support.ts';
import { adminTestApp, useOwnDatabase } from './beside.ts';
import { type StripeDoor, startStripeDoor } from './stripe-door.ts';
import { type Answer, gate, lines } from './tasks.ts';

/** A runner that hangs at one of these is as good as dead, and may come back to life. */
const seams = vi.hoisted(() => ({
  /** The work may begin, and has not. */
  beforeWork: null as null | (() => Promise<void>),
  /** The work is done, and its end is not written. */
  beforeEnd: null as null | (() => Promise<void>),
  /** How many requests made or joined a task. */
  queued: 0,
  /** The time each refund was given to begin new work in. */
  slices: [] as (number | undefined)[],
}));
vi.mock('../../src/staff-tasks/store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/staff-tasks/store.ts')>();
  return {
    ...real,
    queueTask: (async (...args) => {
      const id = await real.queueTask(...args);
      seams.queued += 1;
      return id;
    }) as typeof real.queueTask,
    holdTask: (async (task) => {
      const held = await real.holdTask(task);
      await seams.beforeWork?.();
      return held;
    }) as typeof real.holdTask,
    endTask: (async (...args) => {
      await seams.beforeEnd?.();
      return real.endTask(...args);
    }) as typeof real.endTask,
  };
});
vi.mock('../../../server/src/advertising/funds/staff.ts', async (importOriginal) => {
  const real =
    await importOriginal<typeof import('../../../server/src/advertising/funds/staff.ts')>();
  return {
    ...real,
    staffRefund: (async (...args) => {
      seams.slices.push(args[3]?.sliceMs);
      return real.staffRefund(...args);
    }) as typeof real.staffRefund,
  };
});
// The process keeps its client; here each use reads the environment again, for the host without a key.
vi.mock('../../../server/src/billing/stripe.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../server/src/billing/stripe.ts')>();
  return { ...real, stripeClient: () => real.createStripeClient() };
});

useOwnDatabase('B');

const CASE_MS = 40_000;
const NOTE = 'POST /v1/credit_notes';
const SET = 'fees.setTenant';
const GET = 'funds.get';
const LIST = 'funds.list';
const ADJUST = 'funds.adjust';
const REFUND = 'funds.refund';
const owner = newId();
const other = newId();

let mock: StripeMock;
let door: StripeDoor;
/** Asks the stand-in itself. */
let stripe: StripeClient;

beforeAll(async () => {
  mock = await startStripeMock({ port: 0 });
  door = await startStripeDoor(mock.url);
  stripe = createStripeClient({ mockUrl: mock.url });
});
afterAll(async () => {
  await passesEnded();
  await door.close();
  await mock.close();
});
const local = () => {
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', door.url);
  vi.stubEnv('APP_ENV', 'test');
};
beforeAll(local);
afterEach(async () => {
  seams.beforeWork = null;
  seams.beforeEnd = null;
  door.before = null;
  await passesEnded();
  await sql('delete from platform.staff_tenant_tasks');
  door.calls.length = 0;
  local();
  vi.restoreAllMocks();
});

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<Record<string, unknown>>(text, params));

interface By {
  /** The id the page gives its request; without one the server makes it. */
  requestId?: string;
  /** The task a repeated call waits for. */
  task?: string;
  staffId?: string;
}
async function ask(
  name: string,
  input: object,
  { requestId, task, staffId = owner }: By = {},
): Promise<Pick<Answer, 'status' | 'data'>> {
  const app = adminTestApp({
    session: { staffId, roleKey: 'owner', secondFactor: true, signedInAt: new Date() },
  });
  const path = `advertisingFunds/${name.replace('.', '/')}`;
  const res = await app.fetch(
    new Request(`https://${ADMIN_TEST_HOST}/api/rpc/${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(requestId === undefined ? {} : { 'x-request-id': requestId }),
        ...(task === undefined ? {} : { 'x-staff-task': task }),
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const { json } = (await res.json()) as { json: Answer['data'] };
  return { status: res.status, data: json };
}
const ok = (data: object) => ({ status: 200, data });
const conflict = (reason: string, fields?: string[]) => ({
  status: 409,
  data: { code: 'CONFLICT', data: { reason, ...(fields ? { fields } : {}) } },
});
const NOT_FOUND = { status: 404, data: { code: 'NOT_FOUND' } };

/** The ledger, oldest first. */
const ledger = (tenantId: string) =>
  inTenant(tenantId, (q) =>
    q(
      `select source_key as key, kind, media_minor::int as media from tenant.ads_funds
        where tenant_id = $1::uuid order by id`,
      [tenantId],
    ),
  );
const kinds = async (tenantId: string) =>
  (await ledger(tenantId)).map(({ kind, media }) => [kind, media]);
const refunds = async (tenantId: string) =>
  (
    await inTenant(tenantId, (q) =>
      q('select state from tenant.ads_refunds where tenant_id = $1::uuid order by id', [tenantId]),
    )
  ).map(({ state }) => state);
const notesOf = async (invoice: string) => (await stripe.creditNotes.list({ invoice })).data.length;
/** What staff left in the log of the tenant, oldest first. */
const logOf = async (tenantId: string) =>
  (
    await inTenant(tenantId, (q) =>
      q(
        `select l.action from ${AUDIT_LOG_SOURCE} l
          where l.tenant_id = $1::uuid and l.actor_staff_id = any($2::uuid[]) order by l.id`,
        [tenantId, [owner, other]],
      ),
    )
  ).map(({ action }) => action);
/** The rows of the requests about the tenant in the staff audit log. */
const audits = async (tenantId: string) =>
  (
    await sql('select action from platform.staff_audit where target = $1 order by at, id', [
      `tenant:${tenantId}`,
    ])
  ).map(({ action }) => action);
const tasks = async () =>
  (await sql('select id::text as id from platform.staff_tenant_tasks order by created_at, id')).map(
    ({ id }) => String(id),
  );
const stateOf = async (id: string) =>
  (await sql('select state, error from platform.staff_tenant_tasks where id = $1::uuid', [id]))[0];

const ACCESS = 'staff_access.config_write';
const BOOKED = 'advertising.funds.adjusted';
const correction = (tenantId: string, mediaMinor = 500) => ({
  tenantId,
  mediaMinor,
  reason: 'Goodwill',
});
const paidTenant = () => stoppedTenant(stripe, mock.url, { stoppedDays: 8 });

/** Sends these at the same moment: no task ends before every one of them has made or joined its own. */
async function atOnce(sent: (() => ReturnType<typeof ask>)[]) {
  const all = gate();
  seams.beforeWork = () => all.passed;
  const from = seams.queued;
  const answers = Promise.all(sent.map((send) => send()));
  try {
    await vi.waitFor(() => expect(seams.queued - from).toBe(sent.length), { timeout: 10_000 });
  } finally {
    all.open();
  }
  return answers;
}

describe('once', () => {
  it('two equal corrections at once, by two presses: two tasks, two bookings', async () => {
    const { tenantId } = await eurTenant();
    const ids = [newId(), newId()];
    const answers = await atOnce(
      ids.map((requestId) => () => ask(ADJUST, correction(tenantId), { requestId })),
    );
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    expect(await tasks()).toHaveLength(2);
    const booked = await ledger(tenantId);
    expect(booked.map(({ key }) => key).sort()).toEqual(ids.map((id) => `adjust:${id}`).sort());
    expect(booked.map(({ media }) => media)).toEqual([500, 500]);
    expect((await logOf(tenantId)).sort()).toEqual([BOOKED, BOOKED, ACCESS, ACCESS]);
  });

  it('one press sent twice at once: one task, one booking', async () => {
    const { tenantId } = await eurTenant();
    const requestId = newId();
    const send = () => ask(ADJUST, correction(tenantId), { requestId });
    expect(await atOnce([send, send])).toEqual([ok({ leftMinor: 500 }), ok({ leftMinor: 500 })]);
    expect(await tasks()).toHaveLength(1);
    expect(await ledger(tenantId)).toEqual([
      { key: `adjust:${requestId}`, kind: 'adjusted', media: 500 },
    ]);
    expect(await logOf(tenantId)).toEqual([ACCESS, BOOKED]);
  });

  it('the same press again after the end, its answer lost: one booking, the same answer', async () => {
    const { tenantId } = await eurTenant();
    const requestId = newId();
    const first = await ask(ADJUST, correction(tenantId), { requestId });
    expect(first).toEqual(ok({ leftMinor: 500 }));
    expect(await ask(ADJUST, correction(tenantId), { requestId })).toEqual(first);
    // A task of its own: the first one had ended.
    expect(await tasks()).toHaveLength(2);
    expect(await kinds(tenantId)).toEqual([['adjusted', 500]]);
  });

  it('a repeat that names its task and gives no request id: the answer of that task, one booking', async () => {
    const { tenantId, db } = await eurTenant();
    const first = await ask(ADJUST, correction(tenantId));
    const [task = ''] = await tasks();
    // What is left is another amount by now; the answer is still the first one's.
    await book(db, 'adjust:later', 70);
    for (const by of [{ task }, { task, requestId: newId() }]) {
      expect(await ask(ADJUST, correction(tenantId), by)).toEqual(first);
    }
    expect(await tasks()).toEqual([task]);
    expect(await kinds(tenantId)).toEqual([
      ['adjusted', 500],
      ['adjusted', 70],
    ]);
  });

  it('a repeat that names a task of another person, tenant, amount or kind, or none: not found', async () => {
    const [{ tenantId }, elsewhere] = [await eurTenant(), await eurTenant()];
    const requestId = newId();
    expect((await ask(ADJUST, correction(tenantId), { requestId })).status).toBe(200);
    const [task = ''] = await tasks();
    for (const [name, input, by] of [
      [ADJUST, correction(tenantId), { task, staffId: other }],
      [ADJUST, correction(elsewhere.tenantId), { task }],
      [ADJUST, correction(tenantId, 501), { task }],
      [ADJUST, { ...correction(tenantId), reason: 'Another one' }, { task }],
      [REFUND, { tenantId }, { task }],
      [ADJUST, correction(tenantId), { task: newId() }],
      [ADJUST, correction(tenantId), { task: 'x' }],
    ] as const) {
      // Also with the very request id of the task.
      for (const more of [{}, { requestId }]) {
        const res = await ask(name, input, { ...by, ...more });
        expect(res, JSON.stringify([name, input, by])).toMatchObject(NOT_FOUND);
      }
    }
    expect(await tasks()).toEqual([task]);
    expect(await kinds(tenantId)).toEqual([['adjusted', 500]]);
    expect(await ledger(elsewhere.tenantId)).toEqual([]);
    expect(await logOf(elsewhere.tenantId)).toEqual([]);
  });

  it('books under the request of the row, whatever id the input holds', async () => {
    const { tenantId } = await eurTenant();
    // The staff member is there once somebody asked in the name.
    expect((await ask(GET, { tenantId })).status).toBe(200);
    const [requestId, foreign] = [newId(), newId()];
    const input = JSON.stringify({ ...correction(tenantId), requestId: foreign });
    await queueTask(
      { kind: `advertisingFunds.${ADJUST}`, tenantId, staffId: owner, input },
      requestId,
    );
    await runStaffTasks({ budgetMs: 20_000 });
    expect(await ledger(tenantId)).toMatchObject([{ key: `adjust:${requestId}` }]);
  });

  it('a refund and a fee asked for at once by two presses are one task', async () => {
    const { tenantId, mediaMinor, invoiceId } = await paidTenant();
    const twice = (name: string, input: object) =>
      atOnce([1, 2].map(() => () => ask(name, input, { requestId: newId() })));
    const back = ok({ refundMinor: mediaMinor });
    expect(await twice(REFUND, { tenantId })).toEqual([back, back]);
    expect(await tasks()).toHaveLength(1);
    expect(await notesOf(invoiceId)).toBe(1);
    const fee = { tenantId, feeBp: 900 };
    expect(await twice(SET, fee)).toEqual([ok(fee), ok(fee)]);
    expect(await tasks()).toHaveLength(2);
  });
});

describe('interrupted', () => {
  /** The runner is never heard of again: its lease ends, and a later pass finds the task. */
  async function interrupted(): Promise<void> {
    await sql(
      `update platform.staff_tenant_tasks set lease_until = now() - interval '1 second'
        where state = 'running'`,
    );
    for (const _ of [1, 2]) await runStaffTasks({ budgetMs: 20_000 });
  }

  it.each([
    ['after its booking', 'beforeEnd', [['adjusted', 500]]],
    ['before its booking', 'beforeWork', []],
  ] as const)(
    'a correction killed %s: task_interrupted, run by no later pass; the same press again: one booking',
    async (_, seam, there) => {
      const { tenantId } = await eurTenant();
      const requestId = newId();
      const begun = gate();
      const late = gate();
      seams[seam] = async () => {
        begun.open();
        await late.passed;
      };
      try {
        const first = ask(ADJUST, correction(tenantId), { requestId });
        await begun.passed;
        await interrupted();
        expect(await first).toMatchObject(conflict('task_interrupted'));
        const [task = ''] = await tasks();
        expect(await stateOf(task)).toEqual({ state: 'failed', error: { type: 'interrupted' } });
        expect(await kinds(tenantId)).toEqual(there);
        expect(await audits(tenantId)).toEqual([]);

        seams[seam] = null;
        const again = await ask(ADJUST, correction(tenantId), { requestId });
        expect(again).toEqual(ok({ leftMinor: 500 }));
        expect(await ledger(tenantId)).toEqual([
          { key: `adjust:${requestId}`, kind: 'adjusted', media: 500 },
        ]);
      } finally {
        late.open();
      }
      // The runner was alive after all: it books nothing more and ends no task.
      await passesEnded();
      expect(await kinds(tenantId)).toEqual([['adjusted', 500]]);
      expect(await audits(tenantId)).toEqual(['advertisingFunds.funds.adjust']);
    },
    CASE_MS,
  );

  it(
    'a refund killed between the ledger and Stripe: task_interrupted, and asked again one credit note in all',
    async () => {
      const { tenantId, mediaMinor, invoiceId } = await paidTenant();
      const begun = gate();
      const late = gate();
      door.before = async (call) => {
        if (call !== NOTE) return;
        begun.open();
        await late.passed;
      };
      const before = await kinds(tenantId);
      const after = [...before, ['refunded', -mediaMinor]];
      try {
        const first = ask(REFUND, { tenantId }, { requestId: newId() });
        await begun.passed;
        await interrupted();
        expect(await first).toMatchObject(conflict('task_interrupted'));
        // The money is off the ledger, and Stripe knows nothing of it.
        expect(await kinds(tenantId)).toEqual(after);
        expect(await refunds(tenantId)).toEqual(['sending']);
        expect(await notesOf(invoiceId)).toBe(0);
        expect(await audits(tenantId)).toEqual([]);

        door.before = null;
        // The money was taken off by the first one, so this one answers that it took none.
        expect(await ask(REFUND, { tenantId })).toEqual(ok({ refundMinor: 0 }));
        expect(await notesOf(invoiceId)).toBe(1);
      } finally {
        late.open();
      }
      // The call of the first one still reaches Stripe.
      await passesEnded();
      await vi.waitFor(() => expect(door.calls.filter((call) => call === NOTE)).toHaveLength(2));
      expect(await ask(GET, { tenantId })).toMatchObject(
        ok({ refundableMinor: 0, ledger: { leftMinor: 0 }, refunds: [] }),
      );
      expect(await notesOf(invoiceId)).toBe(1);
      expect(await refunds(tenantId)).toEqual(['done']);
      expect(await kinds(tenantId)).toEqual(after);
    },
    CASE_MS,
  );
});

describe('a Stripe that is slow', () => {
  it(
    'longer than a request waits: task_pending, and the repeat gets the one answer',
    async () => {
      const { tenantId, mediaMinor, invoiceId } = await paidTenant();
      // Two of its calls, each answered before the client gives it up (8 s).
      door.before = async (call) => {
        if (call !== NOTE && !call.endsWith('/v1/credit_notes/preview')) return;
        await new Promise((done) => setTimeout(done, 5_000));
      };
      const from = performance.now();
      const first = await ask(REFUND, { tenantId });
      expect(performance.now() - from).toBeGreaterThan(7_900);
      const [task = ''] = await tasks();
      expect(first).toMatchObject(conflict('task_pending', [task]));
      expect(await audits(tenantId)).toEqual([]);
      expect(await notesOf(invoiceId)).toBe(0);

      expect(await ask(REFUND, { tenantId }, { task })).toEqual(ok({ refundMinor: mediaMinor }));
      expect(await tasks()).toEqual([task]);
      expect(await notesOf(invoiceId)).toBe(1);
      expect(await audits(tenantId)).toEqual(['advertisingFunds.funds.refund']);
      expect(await logOf(tenantId)).toEqual([ACCESS, 'advertising.funds.refund_booked']);
    },
    CASE_MS,
  );
});

describe('the time of a refund', () => {
  it('leaves what is under way its 2.5 seconds of the 15, and of less when less is left', async () => {
    const { tenantId, mediaMinor, invoiceId } = await paidTenant();
    const kind = staffTaskKind(`advertisingFunds.${REFUND}`);
    const run = (left: number) =>
      withTickReach(async () =>
        kind?.run(
          { tenantId },
          { taskId: newId(), tenantId, staffId: owner, requestId: newId(), left: () => left },
        ),
      );
    seams.slices.length = 0;
    // No time to begin anything: nothing is taken off the ledger.
    expect(await run(2_500)).toEqual({ output: { refundMinor: 0 } });
    expect(await refunds(tenantId)).toEqual([]);
    expect(await notesOf(invoiceId)).toBe(0);
    expect(await run(9_000)).toEqual({ output: { refundMinor: mediaMinor } });
    await run(60_000);
    expect(seams.slices).toEqual([0, 6_500, 12_500]);
  });
});

describe('a deletion of the tenant', () => {
  const all = (tenantId: string) =>
    [
      [SET, { tenantId, feeBp: 100 }],
      [GET, { tenantId }],
      [LIST, { tenantId }],
      [ADJUST, correction(tenantId)],
      [REFUND, { tenantId }],
    ] as const;

  it('that waits for this money: staff end the wait by a refund and a correction', async () => {
    const { tenantId, mediaMinor, invoiceId } = await paidTenant();
    await plantDeletion(tenantId, 'queued', {});
    try {
      expect(await ask(REFUND, { tenantId })).toEqual(ok({ refundMinor: mediaMinor }));
      expect(await ask(ADJUST, correction(tenantId))).toEqual(ok({ leftMinor: 500 }));
      expect(await ask(ADJUST, correction(tenantId, -500))).toEqual(ok({ leftMinor: 0 }));
    } finally {
      await dropDeletions(tenantId);
    }
    expect(await notesOf(invoiceId)).toBe(1);
  });

  it('that runs: deletion_running, no task and no row', async () => {
    const { tenantId } = await paidTenant();
    const before = await ledger(tenantId);
    await plantDeletion(tenantId, 'running', {});
    door.calls.length = 0;
    try {
      for (const [name, input] of all(tenantId)) {
        expect(await ask(name, input), name).toMatchObject(conflict('deletion_running'));
      }
    } finally {
      await dropDeletions(tenantId);
    }
    expect(await tasks()).toEqual([]);
    expect(await logOf(tenantId)).toEqual([]);
    expect(await ledger(tenantId)).toEqual(before);
    expect(door.calls).toEqual([]);
  });

  it('past its line: deletion_begun, Stripe not asked and no row', async () => {
    const { tenantId } = await paidTenant();
    const before = await ledger(tenantId);
    const setHosting = (state: string) =>
      withConn('migrator', 'tenant', (c) =>
        c.query('select hosting.set_state($1::uuid, $2, null)', [tenantId, state]),
      );
    await plantDeletion(tenantId, 'failed', { ...LINE, phase: 'purge' });
    await setHosting('read_only');
    door.calls.length = 0;
    try {
      for (const [name, input] of all(tenantId)) {
        expect(await ask(name, input), name).toMatchObject(conflict('deletion_begun'));
      }
    } finally {
      await setHosting('active');
      await dropDeletions(tenantId);
    }
    expect(await logOf(tenantId)).toEqual([]);
    expect(await audits(tenantId)).toEqual([]);
    expect(await ledger(tenantId)).toEqual(before);
    expect(door.calls).toEqual([]);
  });
});

describe('a hosted process without STRIPE_SECRET_KEY', () => {
  const hosted = () => {
    vi.stubEnv('APP_ENV', 'preview');
    vi.stubEnv('STRIPE_MOCK_URL', undefined);
  };

  it('a refund is a 500 with nothing taken off the ledger, and is paid back where the key is', async () => {
    const { tenantId, mediaMinor, invoiceId } = await paidTenant();
    const before = await ledger(tenantId);
    const said = lines();
    hosted();
    const res = await ask(REFUND, { tenantId });
    expect(res.status).toBe(500);
    await passesEnded();
    expect(said()).toContain('staff task: advertisingFunds.funds.refund failed');
    expect(await ledger(tenantId)).toEqual(before);
    expect(await refunds(tenantId)).toEqual([]);
    expect(await audits(tenantId)).toEqual([]);
    local();
    expect(await ask(REFUND, { tenantId })).toEqual(ok({ refundMinor: mediaMinor }));
    expect(await notesOf(invoiceId)).toBe(1);
  });

  it('a correction is booked, and the invoice it replaced is left to the job', async () => {
    const { tenantId, db } = await unpaidTenant(stripe, mock.url);
    await change(db, (tx) =>
      tx.query(
        `update tenant.ads_charges set state = 'open', stripe_invoice_id = 'in_replaced'
          where tenant_id = $1::uuid and purpose = 'renewal'`,
        [tx.tenantId],
      ),
    );
    hosted();
    expect(await ask(ADJUST, correction(tenantId, 70_000))).toMatchObject({ status: 200 });
    expect(await kinds(tenantId)).toContainEqual(['adjusted', 70_000]);
    expect(await db.read(unsettledVoids)).toMatchObject([
      { state: 'void', stripeInvoiceId: 'in_replaced' },
    ]);
    expect(door.calls).toEqual([]);
  });
});
