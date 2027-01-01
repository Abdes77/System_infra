// The customer cancels, or takes that back, while the end of a closing by staff still stands on his open
// workspace (TUI26 joined with chain E's repairs 18: src/billing/closing.ts, cancel.ts; migration 5997): the
// undoing of a refused closing failed, or Stripe gave no answer at the opening. What he asked for is his and stays.
// And what becomes of the end of an older subscription with a debt (D17, D18). Stripe is the stand-in.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PRESSED_MARK } from '../../src/billing/closing.ts';
import {
  CLOSING_MARK,
  cancelWorkspace,
  endForClosing,
  goOnAfterOpening,
} from '../../src/billing/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { holdSweep, narrowedPlatform, platformSql } from './advance-support.ts';
import { atStripe, clockOf, endOf, rowOf, stateOf } from './ended-support.ts';
import {
  forget,
  isOwed,
  noAnswer,
  type Owing,
  owing as olderOwing,
  onStripe,
  quiet,
  requests,
  saysNo,
} from './older-support.ts';
import { auditOf } from './once-support.ts';
import { type BillingRig, billingRig, ensureStandardPlan, paidTenant } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

let rig: BillingRig;
let release: (() => Promise<void>) | undefined;
const all: string[] = [];
beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
}, 60_000);
beforeAll(async () => {
  release = await holdSweep();
}, 120_000);
afterEach(() => {
  vi.restoreAllMocks();
  rig.held.splice(0);
  rig.mock.state.refuseUnpaidEnd = false;
});
afterAll(async () => {
  try {
    await forget(all);
  } finally {
    await release?.();
  }
  vi.unstubAllEnvs();
  await rig?.close();
  await closeConnections();
  vi.resetModules();
}, 30_000);

/** The note of the staff app that a closing asked for the ends, or that nothing of it is left. */
const noted = (tenantId: string, what: 'closing_end' | 'closing_end_settled') =>
  platformSql(
    `insert into platform.staff_audit (id, action, target) values ($1::uuid, $2, 'tenant:' || $3::text)`,
    [newId(), `billing.${what}`, tenantId],
  );
const setStatus = (tenantId: string, status: 'active' | 'closed') =>
  platformSql(
    `update platform.tenants set status = $2, closed_at = case when $2 = 'closed' then now() end
      where id = $1::uuid`,
    [tenantId, status],
  );
// (The stand-in keeps a key that was emptied, where Stripe drops it.)
const markOf = (id: string) => atStripe(rig, id).metadata[CLOSING_MARK] || undefined;
const periodEnd = (id: string) => atStripe(rig, id).items.data[0]?.current_period_end as number;
const endAt = (id: string) => atStripe(rig, id).cancel_at;

async function workspace() {
  const t = await paidTenant(rig, 2);
  all.push(t.tenantId);
  const owner = await signInAs(t.ownerEmail, t.host);
  const call = (procedure: string, input?: unknown) =>
    testApp().as(owner, t.host).call(procedure, input);
  const id = t.subscriptionId;
  const day = new Date(periodEnd(id) * 1000).toISOString();
  const done = async (answer: ReturnType<typeof call>) => {
    const { status, data } = await answer;
    expect(status, JSON.stringify(data)).toBe(200);
  };
  return {
    ...t,
    id,
    day,
    cancel: () => done(call('billing.cancel', { endsAt: day })),
    resume: () => done(call('billing.resume')),
    /** Staff wanted to close it, and that is not undone: the end and its mark stand on the open workspace. */
    refusedClosing: async () => {
      await noted(t.tenantId, 'closing_end');
      await endForClosing(t.tenantId, [id]);
      expect(markOf(id)).toBe('none');
      expect((await endOf(t.tenantId)).endsAt).not.toBeNull();
    },
    /** The hourly part. */
    hourly: async () => {
      await goOnAfterOpening(t.tenantId, [id]);
      await noted(t.tenantId, 'closing_end_settled');
    },
    audits: async () =>
      (await auditOf(t.tenantId))
        .filter((r) => r.action.startsWith('billing.'))
        .map(({ action, detail }) => ({ action, ...(detail as Record<string, unknown>) })),
  };
}
const mailed = async (tenantId: string) =>
  (await narrowedPlatform([tenantId]).billing_notices_claim(200)).map((n) => n.kind);

describe('while the end of a refused closing stands', () => {
  it('he cancels: the end is his, on record as his, mailed, and nothing takes it back', async () => {
    const ws = await workspace();
    await ws.refusedClosing();
    expect(await mailed(ws.tenantId)).toEqual([]);
    await ws.cancel();
    expect(markOf(ws.id)).toBeUndefined();
    const his = [
      {
        action: 'billing.cancel',
        before: { endsAt: null },
        after: { endsAt: ws.day },
        subscriptionIds: [ws.id],
        endedSubscriptionIds: [],
      },
    ];
    expect(await ws.audits()).toEqual(his);
    expect(await mailed(ws.tenantId)).toEqual(['ending']);
    await ws.hourly();
    expect(atStripe(rig, ws.id).cancel_at_period_end).toBe(true);
    expect((await endOf(ws.tenantId)).endsAt?.toISOString()).toBe(ws.day);
    // Pressed once more it is done already, and still on record once.
    await ws.cancel();
    expect(await ws.audits()).toEqual(his);
  });

  it('he goes on, and then cancels: that is not taken back either', async () => {
    const ws = await workspace();
    await ws.refusedClosing();
    await ws.resume();
    expect(markOf(ws.id)).toBeUndefined();
    expect((await endOf(ws.tenantId)).endsAt).toBeNull();
    await ws.cancel();
    await ws.hourly();
    expect(atStripe(rig, ws.id).cancel_at_period_end).toBe(true);
    expect((await ws.audits()).map((a) => a.action).sort()).toEqual([
      'billing.cancel',
      'billing.resume',
    ]);
  });

  it('he does nothing: the hourly part takes it back, and he gets no mail', async () => {
    const ws = await workspace();
    await ws.refusedClosing();
    await ws.hourly();
    expect(endAt(ws.id)).toBeNull();
    expect(await mailed(ws.tenantId)).toEqual([]);
    await ws.cancel();
    expect(await mailed(ws.tenantId)).toEqual(['ending']);
  });

  it('Stripe fails at the mark: he hears that it is not done, and the next press does it', async () => {
    const ws = await workspace();
    await ws.refusedClosing();
    quiet();
    const fails = onStripe('update', () => Promise.reject(noAnswer()));
    await expect(cancelWorkspace(ws.tenantId, new Date(ws.day), async () => {})).rejects.toThrow();
    fails.mockRestore();
    expect(await ws.audits()).toEqual([]);
    expect(await mailed(ws.tenantId)).toEqual([]);
    await ws.cancel();
    await ws.hourly();
    expect(atStripe(rig, ws.id).cancel_at_period_end).toBe(true);
    expect(await mailed(ws.tenantId)).toEqual(['ending']);
  });

  /** It had a later day of its own before the closing. */
  const laterDay = async () => {
    const ws = await workspace();
    const own = periodEnd(ws.id) + 40 * 86_400;
    await rig.stripe.subscriptions.update(ws.id, { cancel_at: own });
    await noted(ws.tenantId, 'closing_end');
    await endForClosing(ws.tenantId, [ws.id]);
    expect(markOf(ws.id)).toBe(String(own));
    return { ws, own };
  };

  it('a later day was set before: the opening puts it back', async () => {
    const { ws, own } = await laterDay();
    const goes = await goOnAfterOpening(ws.tenantId, [ws.id]);
    expect(goes).toMatchObject({ takenBack: [ws.id], ending: [ws.id], running: [] });
    expect(endAt(ws.id)).toBe(own);
    expect(markOf(ws.id)).toBeUndefined();
  });

  it('a later day was set before, and he cancels: the day he confirmed stands, and nothing is charged past it', async () => {
    const { ws, own } = await laterDay();
    await ws.cancel();
    expect(await ws.audits()).toMatchObject([
      { before: { endsAt: new Date(own * 1000).toISOString() }, after: { endsAt: ws.day } },
    ]);
    await ws.hourly();
    expect(atStripe(rig, ws.id).cancel_at_period_end).toBe(true);
    expect((await endOf(ws.tenantId)).endsAt?.toISOString()).toBe(ws.day);
    expect(await mailed(ws.tenantId)).toEqual(['ending']);
  });

  /** The hourly part asks Stripe to take the end back, and `meanwhile` comes before its request arrives. */
  const crossed = async (
    ws: Awaited<ReturnType<typeof workspace>>,
    meanwhile: () => Promise<void>,
  ) => {
    let first = true;
    const spy = onStripe('update', async (real) => {
      if (first) {
        first = false;
        await meanwhile();
      }
      return real();
    });
    const goes = await goOnAfterOpening(ws.tenantId, [ws.id]);
    spy.mockRestore();
    return goes;
  };

  it('he cancels at the very moment in which the hourly part takes it back: his end stands', async () => {
    const ws = await workspace();
    await ws.refusedClosing();
    expect(await crossed(ws, ws.cancel)).toMatchObject({ ending: [ws.id], running: [] });
    expect(atStripe(rig, ws.id).cancel_at_period_end).toBe(true);
    expect((await endOf(ws.tenantId)).endsAt?.toISOString()).toBe(ws.day);
  });

  it('and Stripe is silent when his end is put back: it is asked once more', async () => {
    const ws = await workspace();
    await ws.refusedClosing();
    quiet();
    let asked = 0;
    const spy = onStripe('update', async (real) => {
      asked += 1;
      // 1: the hourly part, 2: his own press before it arrives, 3 and 4: his end is put back.
      if (asked === 1) await ws.cancel();
      return asked === 3 ? Promise.reject(noAnswer()) : real();
    });
    const goes = await goOnAfterOpening(ws.tenantId, [ws.id]);
    spy.mockRestore();
    expect(asked).toBe(4);
    expect(goes).toMatchObject({ ending: [ws.id], running: [] });
    expect(atStripe(rig, ws.id).cancel_at_period_end).toBe(true);
  });

  it('in that moment he goes on and cancels: his end stands; he cancels and goes on: none is set', async () => {
    const ws = await workspace();
    await ws.refusedClosing();
    const both = async () => {
      await ws.resume();
      await ws.cancel();
    };
    expect(await crossed(ws, both)).toMatchObject({ ending: [ws.id] });
    expect(atStripe(rig, ws.id).cancel_at_period_end).toBe(true);
    await ws.resume();
    expect(atStripe(rig, ws.id).metadata[PRESSED_MARK]).toBeFalsy();
    await ws.refusedClosing();
    const back = async () => {
      await ws.cancel();
      await ws.resume();
    };
    expect(await crossed(ws, back)).toMatchObject({ running: [ws.id], ending: [] });
    expect(atStripe(rig, ws.id).cancel_at_period_end).toBe(false);
  });
});

describe('a closing beside an older subscription with a debt', () => {
  /** The older one's own period is over in three days, long before that of the one that runs. */
  async function owing(): Promise<Owing> {
    const ws = await olderOwing(rig, all);
    const old = atStripe(rig, ws.old);
    Object.assign(old.items.data[0] ?? {}, { current_period_end: soon() });
    await platformSql(
      'update auth.subscription set period_end = to_timestamp($2) where stripe_subscription_id = $1',
      [ws.old, periodEnd(ws.old)],
    );
    return ws;
  }
  const soon = () => Math.floor(Date.now() / 1000) + 3 * 86_400;
  const close = async (ws: Owing, ids = [ws.old, ws.id]) => {
    await noted(ws.tenantId, 'closing_end');
    const done = await endForClosing(ws.tenantId, ids);
    await setStatus(ws.tenantId, 'closed');
    return done;
  };
  const open = async (ws: Owing) => {
    await noted(ws.tenantId, 'closing_end');
    await setStatus(ws.tenantId, 'active');
    const goes = await goOnAfterOpening(ws.tenantId, [ws.old, ws.id]);
    await noted(ws.tenantId, 'closing_end_settled');
    return goes;
  };
  const followed = async (ws: Owing) =>
    (
      await platformSql(
        `select ours, set_end, under_way from platform.billing_end_wishes where stripe_subscription_id = $1`,
        [ws.old],
      )
    )[0] ?? null;
  const NO_END = { cancel_at: null, cancel_at_period_end: false };

  it('the older one ends after the one that runs, whichever is asked first, and is free again after it', async () => {
    for (const first of ['old', 'id'] as const) {
      const ws = await owing();
      const day = periodEnd(ws.id) + 3600;
      const done = await close(ws, first === 'old' ? [ws.old, ws.id] : [ws.id, ws.old]);
      expect(done.ending.map((e) => e.ours)).toEqual([true, true]);
      expect(atStripe(rig, ws.old)).toMatchObject({ status: 'unpaid', cancel_at: day });
      expect(markOf(ws.old)).toBe(`none@${day}`);
      expect(atStripe(rig, ws.id).cancel_at_period_end).toBe(true);
      // Its own period passes while the workspace is closed; the debt is there when it is opened.
      expect(await open(ws)).toMatchObject({ running: [ws.id], closed: false });
      for (const id of [ws.id, ws.old]) {
        expect(atStripe(rig, id)).toMatchObject(NO_END);
        expect(markOf(id)).toBeUndefined();
      }
      await isOwed(ws);
      expect(await rowOf(ws.old)).toMatchObject({ cancel_at: null });
    }
  });

  it('another day that staff gave it meanwhile stays, and a mark of before this repair is read', async () => {
    const ws = await owing();
    await close(ws);
    const other = periodEnd(ws.id) + 20 * 86_400;
    await rig.stripe.subscriptions.update(ws.old, { cancel_at: other });
    await open(ws);
    expect(endAt(ws.old)).toBe(other);
    expect(markOf(ws.old)).toBeUndefined();
    await rig.stripe.subscriptions.update(ws.old, {
      cancel_at_period_end: true,
      metadata: { [CLOSING_MARK]: 'none' },
    });
    await open(ws);
    expect(atStripe(rig, ws.old)).toMatchObject(NO_END);
  });

  it('closed again when the last day has moved: it is set after that one, and nothing of before is lost', async () => {
    const ws = await owing();
    await close(ws);
    await rig.hold(() => rig.stripe.subscriptions.update(ws.id, { cancel_at_period_end: false }));
    const item = atStripe(rig, ws.id).items.data[0] as Stripe.SubscriptionItem;
    item.current_period_end += 30 * 86_400;
    await close(ws);
    expect(markOf(ws.old)).toBe(`none@${item.current_period_end + 3600}`);
    await open(ws);
    expect(atStripe(rig, ws.old)).toMatchObject(NO_END);
  });

  it('Stripe takes no end for it: left as it is, and the one that runs ends', async () => {
    const ws = await owing();
    rig.mock.state.refuseUnpaidEnd = true;
    quiet();
    onStripe('update', (real, id) => (id === ws.old ? Promise.reject(saysNo()) : real()));
    expect(await close(ws)).toEqual({
      ending: [{ subscriptionId: ws.id, ours: true }],
      left: [ws.old],
    });
  });

  it('its end was ours before the closing: a sweep while it is closed changes nothing, and it is ours after', async () => {
    const ws = await owing();
    expect((await ws.cancel()).status).toBe(200);
    const ours = endAt(ws.old);
    const before = await followed(ws);
    expect(before).toMatchObject({ ours: true, under_way: false });
    await close(ws);
    // It is late enough already, so the closing leaves it.
    expect(endAt(ws.old)).toBe(ours);
    expect(markOf(ws.old)).toBeUndefined();
    await ws.sweep();
    await open(ws);
    await ws.sweep();
    expect(await followed(ws)).toEqual(before);
    expect(await ws.alerts()).toEqual([]);
    expect((await ws.resume()).status).toBe(200);
    expect(atStripe(rig, ws.old)).toMatchObject(NO_END);
  });

  it('its end was refused before the closing: it is asked for again after the opening', async () => {
    const ws = await owing();
    rig.mock.state.refuseUnpaidEnd = true;
    quiet();
    expect((await ws.cancel()).status).toBe(200);
    expect(await ws.alerts()).toMatchObject([{ resolved: false }]);
    rig.mock.state.refuseUnpaidEnd = false;
    await close(ws);
    expect(markOf(ws.old)).toBe(`none@${endAt(ws.old)}`);
    await platformSql(
      `update platform.billing_end_wishes set tried_at = tried_at - interval '2 days' where stripe_subscription_id = $1`,
      [ws.old],
    );
    expect(await requests(ws.old, () => ws.sweep())).toEqual({ retrieve: 0, update: 0 });
    await open(ws);
    expect(atStripe(rig, ws.old)).toMatchObject(NO_END);
    expect(await ws.alerts()).toMatchObject([{ resolved: false }]);
    await ws.sweep();
    expect(endAt(ws.old)).toBe(periodEnd(ws.id) + 3600);
    expect(await ws.alerts()).toMatchObject([{ resolved: true }]);
  });

  it('he cancels while the closing waits: both ends are his, and go with him when he goes on', async () => {
    const ws = await owing();
    await noted(ws.tenantId, 'closing_end');
    await endForClosing(ws.tenantId, [ws.old, ws.id]);
    expect((await ws.cancel()).status).toBe(200);
    for (const id of [ws.id, ws.old]) expect(markOf(id)).toBeUndefined();
    expect(endAt(ws.old)).toBe(periodEnd(ws.id) + 3600);
    expect(await followed(ws)).toMatchObject({ ours: true, under_way: false });
    await goOnAfterOpening(ws.tenantId, [ws.old, ws.id]);
    await noted(ws.tenantId, 'closing_end_settled');
    expect(atStripe(rig, ws.id).cancel_at_period_end).toBe(true);
    expect(endAt(ws.old)).toBe(periodEnd(ws.id) + 3600);
    expect((await ws.resume()).status).toBe(200);
    for (const id of [ws.id, ws.old]) expect(atStripe(rig, id)).toMatchObject(NO_END);
    expect(await clockOf(ws.tenantId)).not.toBeNull();
    expect(await stateOf(ws.tenantId)).toMatchObject({ stage: 'shut' });
  });

  it('a request that was under way when it was closed is known as ours after the opening', async () => {
    const ws = await owing();
    expect((await ws.cancel()).status).toBe(200);
    await platformSql(
      `update platform.billing_end_wishes
          set asked_end = set_end, set_end = null, set_for = null, ours = false, under_way = true,
              tried_at = now() - interval '1 hour'
        where stripe_subscription_id = $1`,
      [ws.old],
    );
    await close(ws);
    await platformApi().billing_end_wish_settled(ws.old, true);
    await open(ws);
    await ws.sweep();
    expect(await followed(ws)).toMatchObject({ ours: true, under_way: false });
  });
});
