// The next offer as a page and a mail name it (TOF1S09b): `billing.status` tells it the billing user alone,
// with the feature, while it can be taken; the mails before the end and at the read-only date name it by
// its title, and without one they are as they were, letter for letter.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { billingNoticeMessage } from '../../src/emails/index.ts';
import { testApp } from '../../src/testing.ts';
import { supportCookie } from '../billing/support.ts';
import type { Workspace } from '../procedures/support.ts';
import {
  as,
  audited,
  companyBefore,
  offer,
  planOf,
  putOnOffer,
  sql,
  staffSay,
} from './next-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

const sent = vi.hoisted(() => [] as { to: string; text: string; subject: string }[]);
vi.mock('../../src/adapters/email.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/adapters/email.ts')>();
  return {
    ...real,
    sendEmail: async (...args: Parameters<typeof real.sendEmail>) => {
      sent.push(args[0] as (typeof sent)[number]);
      return real.sendEmail(...args);
    },
  };
});
/** While it is set the next offer cannot be read. */
const away = vi.hoisted(() => ({ now: false }));
vi.mock('../../src/billing/next-offer.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/billing/next-offer.ts')>();
  return {
    ...real,
    nextOfferOf: async (...args: Parameters<typeof real.nextOfferOf>) => {
      if (away.now) throw new Error('the platform did not answer');
      return real.nextOfferOf(...args);
    },
  };
});
/** While it is set the audit row of an offer cannot be written. */
const log = vi.hoisted(() => ({ closed: false }));
vi.mock('../../src/billing/take-offer.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/billing/take-offer.ts')>();
  return {
    ...real,
    recordOffer: async (...args: Parameters<typeof real.recordOffer>) => {
      if (log.closed) throw new Error('the company did not answer');
      return real.recordOffer(...args);
    },
  };
});
const { sendBillingNotice } = await import('../../src/jobs/billing-notice.ts');

const TIMEOUT = 120_000;
let ws: Workspace;
let present = '';
let next = '';
const nextOf = async (role: 'admin' | 'sales' = 'admin') => {
  const res = await as(ws, role).call('billing.status');
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { nextOffer?: Record<string, unknown> }).nextOffer;
};
const on = (offerId: string, ends: number | null) =>
  putOnOffer(ws.tenantId, ws.members.admin.userId, offerId, ends);

beforeAll(async () => {
  const plan = await planOf(['core', 'records.csv', 'records.search'], {
    seats: 30,
    'records.count': 500,
  });
  next = await offer({
    planKey: plan,
    days: null,
    seats: 5,
    kinds: ['contact'],
    featuresOff: ['records.csv'],
    title: { en: 'Small and steady' },
  });
  present = await offer({
    planKey: await planOf(['core', 'billing.offers'], { seats: 40 }),
    days: 14,
    next,
  });
  ws = await companyBefore(present, 10);
}, TIMEOUT);
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

describe('`nextOffer` of `billing.status`', () => {
  it(
    'says what would hold, and whether the people here fit',
    async () => {
      const shown = {
        id: next,
        title: { en: 'Small and steady' },
        features: ['core', 'records.search'],
        featuresOff: ['records.csv'],
        limits: { seats: 5, records: 500 },
        kinds: ['contact'],
        fits: true,
      };
      expect(await nextOf()).toEqual(shown);
      const invited = await as(ws).call('members.invite', {
        email: 'one.more@example.test',
        roleIds: [],
      });
      expect(invited.status).toBe(200);
      expect(await nextOf()).toEqual({ ...shown, fits: false });
      await sql('delete from auth.invitation where organization_id = $1::uuid', [ws.tenantId]);
      await on(present, -1);
      expect(await nextOf()).toEqual(shown);
    },
    TIMEOUT,
  );

  it(
    'is absent for everybody else, without the feature, and while none can be taken',
    async () => {
      await on(present, 10);
      expect(await nextOf('sales')).toBeUndefined();
      await staffSay(ws.tenantId, false);
      expect(await nextOf()).toBeUndefined();
      await staffSay(ws.tenantId, null);
      await on(await offer({ planKey: await planOf(['core'], {}), days: 14 }), 10);
      expect(await nextOf()).toBeUndefined();
      await on(present, 10);
      await sql(`update platform.trial_offers set status = 'ended' where id = $1`, [next]);
      expect(await nextOf()).toBeUndefined();
      await sql(`update platform.trial_offers set status = 'active' where id = $1`, [next]);
      expect(await nextOf()).toMatchObject({ id: next });
    },
    TIMEOUT,
  );

  it(
    'when it cannot be read, the rest is answered without it',
    async () => {
      await on(present, 10);
      const said = vi.spyOn(console, 'error').mockImplementation(() => {});
      away.now = true;
      try {
        expect(await nextOf()).toBeUndefined();
        expect(said).toHaveBeenCalled();
      } finally {
        away.now = false;
        said.mockRestore();
      }
    },
    TIMEOUT,
  );
});

describe('a support session in the name of the billing user', () => {
  it(
    'is not told of it, for it can never take it',
    async () => {
      await on(present, 10);
      const support = await supportCookie(ws.members.admin.userId, ws.tenantId);
      const res = await testApp().as(support, ws.host).call('billing.status');
      expect(res.status).toBe(200);
      expect(res.data).toMatchObject({ billingUser: true });
      expect(res.data).not.toHaveProperty('nextOffer');
    },
    TIMEOUT,
  );
});

describe('`offer` of `billing.status`, the one in force', () => {
  const offerOf = async (role: 'admin' | 'sales') =>
    ((await as(ws, role).call('billing.status')).data as { offer?: unknown }).offer;

  it(
    'says to everybody what it is called, and what holds',
    async () => {
      const plan = await planOf(['core', 'records.csv'], { seats: 30, 'records.count': 500 });
      const running = await offer({
        planKey: plan,
        days: 14,
        seats: 9,
        kinds: ['contact'],
        featuresOff: ['records.csv'],
        title: { en: 'Two weeks' },
      });
      const endless = await offer({ planKey: plan, days: null, title: { en: 'Goes on' } });
      await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
        ws.tenantId,
        plan,
      ]);
      await on(running, 10);
      for (const role of ['admin', 'sales'] as const) {
        expect(await offerOf(role)).toEqual({
          title: { en: 'Two weeks' },
          days: 14,
          featuresOff: ['records.csv'],
          limits: { seats: 9, records: 500 },
          kinds: ['contact'],
        });
      }
      await on(endless, null);
      expect(await offerOf('admin')).toEqual({
        title: { en: 'Goes on' },
        featuresOff: [],
        limits: { seats: 30, records: 500 },
      });
      // After its end none is in force.
      await on(running, -1);
      expect(await offerOf('admin')).toBeUndefined();
      const [was] = await sql('select plan_key from platform.trial_offers where id = $1', [
        present,
      ]);
      await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
        ws.tenantId,
        was?.plan_key,
      ]);
    },
    TIMEOUT,
  );
});

describe('the audit row of an offer that was taken', () => {
  const rows = async () => (await audited(ws.tenantId, 'billing.offer')).length;

  it(
    'cannot be written: the customer is told that it is done, and the page writes it later, for 30 days',
    async () => {
      await on(present, 10);
      const before = await rows();
      const said = vi.spyOn(console, 'error').mockImplementation(() => {});
      log.closed = true;
      try {
        const taken = await as(ws).call('billing.takeOffer', { offerId: next });
        expect(taken.status, JSON.stringify(taken.data)).toBe(200);
        // Nor does the page fail for it.
        expect((await as(ws).call('billing.status')).status).toBe(200);
        expect(said).toHaveBeenCalled();
      } finally {
        log.closed = false;
        said.mockRestore();
      }
      expect(await rows()).toBe(before);
      const taken = (ago: string) =>
        sql(
          `update platform.tenant_billing set offer_taken_at = now() - $2::interval where tenant_id = $1::uuid`,
          [ws.tenantId, ago],
        );
      await taken('31 days');
      expect((await as(ws).call('billing.status')).status).toBe(200);
      expect(await rows()).toBe(before);
      await taken('29 days');
      for (let n = 0; n < 2; n += 1) expect((await as(ws).call('billing.status')).status).toBe(200);
      expect(await rows()).toBe(before + 1);
      const [was] = await sql('select plan_key from platform.trial_offers where id = $1', [
        present,
      ]);
      await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
        ws.tenantId,
        was?.plan_key,
      ]);
    },
    TIMEOUT,
  );
});

describe('the mails', () => {
  const day = (at: Date) => at.toISOString().slice(0, 10);
  async function mailed(kind: 'trial_ending' | 'restricted'): Promise<string> {
    sent.length = 0;
    const state = await platformApi().billing_state(ws.tenantId);
    const at = kind === 'trial_ending' ? state.trialEndsAt : state.restrictedAt;
    if (!at) throw new Error(`no day for ${kind}`);
    const key = kind === 'trial_ending' ? `trial:${day(at)}:b7` : `restricted:${day(at)}`;
    await sendBillingNotice(ws.tenantId, { kind, key });
    expect(sent.map((m) => m.to)).toEqual([ws.members.admin.email]);
    return sent[0]?.text ?? '';
  }

  it.each([
    ['trial_ending', 10],
    ['restricted', -1],
  ] as const)(
    '%s names it, and is otherwise the mail of before',
    async (kind, ends) => {
      await on(present, ends);
      const named = await mailed(kind);
      expect(named).toContain('Small and steady');
      await staffSay(ws.tenantId, false);
      const without = await mailed(kind);
      await staffSay(ws.tenantId, null);
      expect(without).not.toContain('Small and steady');
      const words = (text: string) => text.split('\n\n');
      expect(words(named).filter((p) => !p.includes('Small and steady'))).toEqual(words(without));
    },
    TIMEOUT,
  );

  it(
    'an administrator who gets it in place of a billing user is not told of an offer they cannot take',
    async () => {
      await on(present, 10);
      await sql(
        'update platform.tenant_billing set billing_user_id = $2::uuid where tenant_id = $1',
        [ws.tenantId, newId()],
      );
      expect(await mailed('trial_ending')).not.toContain('Small and steady');
    },
    TIMEOUT,
  );

  it('a mail of another kind never names one', async () => {
    const message = await billingNoticeMessage('a@example.test', {
      kind: 'payment_failed',
      workspace: 'W',
      link: null,
      nextOffer: 'Small and steady',
    });
    expect(message.text).not.toContain('Small and steady');
  });
});
