// The limit of records a company has is one number, whoever asks (`limits/record-room.ts`): the inbox, the
// schedule and the job of an import, which ask with no request behind them, get the number a member's
// request goes by (`runtimeReader`). The file reads the limits without the seats of the subscription, so
// each way a company comes by its limit stands here beside what the request path says. Plans, offers and
// companies of this file only.
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  askForRecords,
  isRecordsFull,
  needImportRoom,
  needRecordRoom,
  roomForRecords,
  setRecordRoomLimits,
} from '../../src/limits/record-room.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { seedTenant } from '../../src/testing.ts';
import { keepWhenReadOnly, removeOffers, unpaidFor } from '../inbox/billing-support.ts';
import { setLimits } from '../portal/limits-support.ts';
import { platformSql, setTenantStatus } from '../sites/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

const tenants: string[] = [];
const offers: string[] = [];
beforeEach(() => setRecordRoomLimits(null));
afterAll(async () => {
  setRecordRoomLimits(null);
  await removeOffers();
  for (const tenantId of tenants) await purgeTenant(tenantId);
  await platformSql(
    `update platform.tenant_billing set trial_offer_id = null, trial_ends_at = null
      where trial_offer_id = any($1::uuid[])`,
    [offers],
  );
  await platformSql('delete from platform.trial_offers where id = any($1::uuid[])', [offers]);
  await closeConnections();
  vi.resetModules();
});

type Limits = Record<string, number>;
const records = (count: number): Limits => ({ 'records.count': count });

/** A company without a record, on a plan of its own that holds its amounts and allows 40 and 9 users. */
async function company(): Promise<string> {
  const name = `room${newId().slice(-12)}`;
  const { tenantId } = await seedTenant({
    subdomain: name,
    plan: name,
    users: [`${name}@example.test`],
  });
  tenants.push(tenantId);
  await platformSql('update platform.plans set limits = $2::text::jsonb where key = $1', [
    name,
    JSON.stringify({ ...records(40), 'limits.enforce_quotas': 1, seats: 9 }),
  ]);
  return tenantId;
}

/** Puts the company on an offer: for some days more, without an end, or one that is over. */
async function onOffer(
  tenantId: string,
  limits: Limits,
  how: { ends?: 'in 10 days' | 'never' | 'yesterday'; card?: boolean } = {},
): Promise<void> {
  const { ends = 'in 10 days', card = false } = how;
  const offer = newId();
  offers.push(offer);
  await platformSql(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, days, card_required, features_off, limits, created_by)
     select $1::uuid, 'campaign', $2, t.plan_key, $3::int, $4, '{}', $5::text::jsonb, $1::uuid
       from platform.tenants t where t.id = $6::uuid`,
    [
      offer,
      `room-${offer.slice(-12)}`,
      ends === 'never' ? null : 14,
      card,
      JSON.stringify(limits),
      tenantId,
    ],
  );
  await platformSql(
    `insert into platform.tenant_billing (tenant_id, trial_ends_at, trial_offer_id, updated_at)
     values ($1::uuid, now() + $3::int * '1 day'::interval, $2::uuid, now())
     on conflict (tenant_id) do update
       set trial_ends_at = excluded.trial_ends_at, trial_offer_id = excluded.trial_offer_id`,
    [tenantId, offer, { 'in 10 days': 10, never: null, yesterday: -1 }[ends]],
  );
}

/** A subscription with so many users, paid or in its trial with a card. */
const bought = (tenantId: string, seats: number, status: 'active' | 'trialing') =>
  platformSql(
    `insert into auth.subscription (id, plan, reference_id, stripe_customer_id,
       stripe_subscription_id, status, seats, period_start, trial_start, trial_end)
     values ($1::uuid, 'standard', $2::uuid, $3, $4, $5::text, $6::int, now() - interval '1 day',
       case when $5::text = 'trialing' then now() - interval '1 day' end,
       case when $5::text = 'trialing' then now() + interval '10 days' end)`,
    [newId(), tenantId, `cus_${newId()}`, `sub_${newId()}`, status, seats],
  );

/** What a member's request of this company goes by. */
const inRequest = async (tenantId: string) => (await runtimeReader().get(tenantId))?.limits;

const full = async (asked: Promise<void>): Promise<boolean> =>
  asked.then(
    () => false,
    (error) => {
      if (isRecordsFull(error)) return true;
      throw error;
    },
  );

interface Case {
  how: string;
  limit: number;
  /** The users of the request path, where the company bought them: what this reader leaves out. */
  seats?: number;
  make(tenantId: string): Promise<unknown>;
}
const cases: Case[] = [
  { how: 'its plan', limit: 40, seats: 9, make: async () => {} },
  {
    how: 'its plan, with fewer users bought than the plan allows',
    limit: 40,
    seats: 2,
    make: (t) => bought(t, 2, 'active'),
  },
  { how: 'what staff gave it', limit: 70, make: (t) => setLimits(t, records(70)) },
  { how: 'a running trial', limit: 20, seats: 9, make: (t) => onOffer(t, records(20)) },
  { how: 'a trial that allows more', limit: 60, make: (t) => onOffer(t, records(60)) },
  {
    how: 'a trial, over what staff gave it',
    limit: 20,
    make: async (t) => {
      await setLimits(t, records(70));
      await onOffer(t, records(20));
    },
  },
  {
    how: 'a trial with a card, whose users were bought',
    limit: 20,
    seats: 3,
    make: async (t) => {
      await bought(t, 3, 'trialing');
      await onOffer(t, { ...records(20), seats: 5 }, { card: true });
    },
  },
  {
    how: 'an offer without an end',
    limit: 15,
    make: (t) => onOffer(t, records(15), { ends: 'never' }),
  },
  { how: 'its plan, for its offer names none', limit: 40, make: (t) => onOffer(t, { seats: 2 }) },
  {
    how: 'its plan, for its trial is over',
    limit: 40,
    make: (t) => onOffer(t, records(20), { ends: 'yesterday' }),
  },
  {
    how: 'its plan, while it is read-only and keeps few features',
    limit: 40,
    make: async (t) => {
      await keepWhenReadOnly(t, ['core']);
      await unpaidFor(t, 15);
    },
  },
  { how: 'its plan, while it is shut', limit: 40, make: (t) => unpaidFor(t, 31) },
  { how: 'its plan, when it is closed', limit: 40, make: (t) => setTenantStatus(t, 'closed') },
];

describe('the limit of records without a request is the one of the request path', () => {
  it.each(cases)('from $how: $limit', async ({ limit, seats, make }) => {
    const tenantId = await company();
    await make(tenantId);
    const told = await inRequest(tenantId);
    expect(told?.['records.count']).toBe(limit);
    if (seats !== undefined) expect(told?.seats).toBe(seats);
    // It has no record: as many as its limit fit at once, and one more does not.
    expect(await roomForRecords(tenantId, limit)).toBe(true);
    expect(await roomForRecords(tenantId, limit + 1)).toBe(false);
  });

  it('a company nobody knows has none', async () => {
    const nobody = newId();
    expect(await inRequest(nobody)).toBeUndefined();
    expect(await roomForRecords(nobody, 1_000_000)).toBe(true);
    await askForRecords(nobody);
    await needRecordRoom(nobody);
    await needImportRoom(nobody, undefined);
  });

  it('each question goes by it: of a plan, and of an offer', async () => {
    const [onPlan, onTrial] = [await company(), await company()];
    await setLimits(onPlan, records(0));
    await onOffer(onTrial, records(0));
    const free = await company();
    for (const [tenantId, refuses] of [
      [onPlan, true],
      [onTrial, true],
      [free, false],
    ] as const) {
      expect(await full(askForRecords(tenantId))).toBe(refuses);
      expect(await full(needRecordRoom(tenantId))).toBe(refuses);
      expect(await full(needImportRoom(tenantId, newId()))).toBe(refuses);
      expect(await roomForRecords(tenantId)).toBe(!refuses);
    }
  });
});
