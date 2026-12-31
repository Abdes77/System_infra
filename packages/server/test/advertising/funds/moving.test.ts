/**
 * An event of Stripe about advertising money while the tenant is being moved (docs/design/part-30.md
 * 2.4), through the whole app: the answer every write of such a tenant gets, reported to nobody, and
 * nothing recorded, so that Stripe sends the event again and it is applied then.
 */
import { closeConnections } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { signature } from '../../../../../tools/stripe-mock/server.mjs';
import { ensureInvoice } from '../../../src/advertising/funds/invoice.ts';
import { createAuth } from '../../../src/auth/index.ts';
import { testApp } from '../../../src/testing.ts';
import { recorded } from '../../billing/support.ts';
import { setHosting } from '../../hosting/support.ts';
import { APP_HOST } from '../../request-path/support.ts';
import { claimedCharge, type FundsRig, fund, fundsRig, ledgerRows, withCall } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const MEDIA = 100_000;

let rig: FundsRig;
let app: ReturnType<typeof testApp>;
const reported: unknown[] = [];
let moving: string | null = null;
beforeAll(async () => {
  rig = await fundsRig();
  app = testApp({
    auth: createAuth({ billing: rig.appDeps }),
    reportError: (error) => void reported.push(error),
  });
}, 60_000);
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  if (moving) await setHosting(moving, null);
  moving = null;
  reported.length = 0;
});
afterAll(() => rig.close());

const send = (event: Stripe.Event): Promise<Response> => {
  const body = JSON.stringify(event);
  const headers = {
    'content-type': 'application/json',
    'stripe-signature': signature(body, rig.mock.secret),
  };
  const url = `https://${APP_HOST}/api/auth/stripe/webhook`;
  return app.fetch(new Request(url, { method: 'POST', headers, body }));
};

/** A tenant whose invoice was paid at Stripe, and the event of it, which nobody was sent yet. */
async function paidInvoice() {
  const { tenantId, db, currency } = await rig.tenant();
  await fund(db, { renew: true, agreedBudgetMinor: MEDIA, wantedMinor: MEDIA });
  const charge = await claimedCharge({ db, currency }, rig.now());
  const { id } = (await ensureInvoice(db, charge, rig.deps())) as Stripe.Invoice;
  await rig.control('/mock/events', { mode: 'hold' });
  await rig.control(`/mock/invoices/${id}/pay`);
  const held = (await (await fetch(`${rig.mock.url}/mock/events/held`)).json()) as Stripe.Event[];
  const event = held.find(
    (one) => one.type === 'invoice.paid' && (one.data.object as Stripe.Invoice).id === id,
  );
  if (!event) throw new Error('no invoice.paid was made');
  return { tenantId, db, id, event };
}

describe('an event about advertising money in the window of a move', () => {
  it.each([
    ['read_only', 'TENANT_MOVING'],
    ['incoming', 'TENANT_NOT_HOSTED'],
  ] as const)(
    '%s: is answered 503 without a report, with one log line a minute, and applied when it is sent again',
    async (state, code) => {
      const { tenantId, db, id, event } = await paidInvoice();
      moving = tenantId;
      await setHosting(tenantId, state);
      const warn = vi.spyOn(console, 'warn').mockReturnValue();
      const waits = () =>
        warn.mock.calls
          .map((args) => args.join(' '))
          .filter((line) => line.startsWith('billing.webhook_waits '));
      // The clock stands still, so that both deliveries are in one minute.
      vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
      for (let delivery = 0; delivery < 2; delivery += 1) {
        const answer = await send(event);
        const text = await answer.text();
        expect(answer.status, text).toBe(503);
        expect(answer.headers.get('retry-after')).toBe('30');
        expect(JSON.parse(text)).toMatchObject({ json: { code: 'TENANT_MOVING' } });
      }
      expect(reported).toEqual([]);
      expect(await recorded(event.id)).toBe(false);
      const line = `billing.webhook_waits ${JSON.stringify({ tenantId, databaseId: 'main', code })}`;
      expect(waits()).toEqual([line]);
      vi.setSystemTime(Date.now() + 60_000);
      expect((await send(event)).status).toBe(503);
      expect(waits()).toEqual([line, line]);
      vi.useRealTimers();

      await setHosting(tenantId, null);
      expect(await ledgerRows(db)).toEqual([]);
      expect((await send(event)).status).toBe(200);
      const booked = (await ledgerRows(db)).map((row) => row.slice(0, 3));
      expect(booked).toEqual([['received', `paid:${id}`, MEDIA]]);
      expect(reported).toEqual([]);
      expect(waits()).toHaveLength(2);
    },
  );

  it('any other failure of such an event stays a 500', async () => {
    const { db, event } = await paidInvoice();
    const failure = new Error('Stripe gave no answer');
    rig.appDeps.stripe = withCall(rig.stripe, 'invoices.retrieve', () => Promise.reject(failure));
    try {
      const answer = await send(event);
      expect(answer.status).toBe(500);
      expect(answer.headers.has('retry-after')).toBe(false);
    } finally {
      rig.appDeps.stripe = rig.stripe;
    }
    expect(await ledgerRows(db)).toEqual([]);
  });
});
