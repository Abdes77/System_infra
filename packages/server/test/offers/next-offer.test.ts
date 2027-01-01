// The next offer as a page and a mail name it (TOF1S09b): `billing.status` tells it the billing user alone,
// with the feature, while it can be taken; the mails before the end and at the read-only date name it by
// its title, and without one they are as they were, letter for letter.
import { platformApi } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { billingNoticeMessage } from '../../src/emails/index.ts';
import type { Workspace } from '../procedures/support.ts';
import { as, companyBefore, grantOffers, offer, planOf, putOnOffer, sql } from './next-support.ts';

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
        // `billing.offers` is given to this company by staff, so it stays.
        features: ['billing.offers', 'core', 'records.search'],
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
      await grantOffers(ws.tenantId, false);
      expect(await nextOf()).toBeUndefined();
      await grantOffers(ws.tenantId);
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
      await grantOffers(ws.tenantId, false);
      const without = await mailed(kind);
      await grantOffers(ws.tenantId);
      expect(without).not.toContain('Small and steady');
      const words = (text: string) => text.split('\n\n');
      expect(words(named).filter((p) => !p.includes('Small and steady'))).toEqual(words(without));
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
