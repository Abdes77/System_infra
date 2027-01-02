// `plans.save` names what a company can go on with once the plan has ended (TOF3S10, Q42.306): which offers it may
// name, each refusal with nothing changed, its part in the version of the plan, and what an older page leaves as
// it is. What a company is then given is packages/server/test/billing/offer-after-plan.test.ts.
import type { Plan } from '@erp/api-contract-admin';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { removeOffers } from '../trials/support.ts';
import { issuesOf, removeTestRows, sql, staffAuditRows, testKey } from './support.ts';

const staff = staffApp();
const plans: string[] = [];
const offers: string[] = [];
let owner: StaffTestSession;
/** The plan the offers are on. */
let base = '';

const call = (name: string, input: unknown, cookie = owner.cookie) =>
  staff.call(name, input, cookie);
const newKey = (): string => {
  const key = testKey('nxf');
  plans.push(key);
  return key;
};
const input = (key: string, over: Record<string, unknown> = {}) => ({
  key,
  name: 'Next offer',
  description: {},
  public: false,
  sort: 50,
  seatMin: 1,
  seatMax: null,
  billingPolicy: null,
  status: 'active',
  ...over,
});
const save = async (value: Record<string, unknown>): Promise<Plan> => {
  const res = await call('plans.save', value);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Plan;
};
const get = async (key: string): Promise<Plan> => (await call('plans.get', { key })).data as Plan;

interface OfferOfTest {
  days?: number | null;
  card?: boolean;
  status?: 'draft' | 'active' | 'ended';
  offered?: boolean;
  /** Days from now until it can no longer be taken. */
  valid?: number;
  /** The plan it is on; the one of this file unless said otherwise. */
  plan?: string;
}
/** One version of an offer, without an end and without a card unless said otherwise: its family, which is its id. */
async function offer({
  days = null,
  card = false,
  status = 'active',
  offered = true,
  valid,
  plan = base,
}: OfferOfTest = {}): Promise<string> {
  const id = newId();
  offers.push(id);
  await sql(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, days, card_required, status, offered, valid_until, created_by)
     values ($1::uuid, 'campaign', $2, $3, $4::int, $5, $6, $7, now() + $8::int * interval '1 day', $1::uuid)`,
    [id, `nxf-${id.slice(-12)}`, plan, days, card, status, offered, valid ?? null],
  );
  return id;
}

beforeAll(async () => {
  owner = await signInStaff('owner');
  base = newKey();
  await save(input(base));
});
afterAll(async () => {
  await removeOffers(offers);
  await removeTestRows(plans, []);
});

describe('the offer after a plan', () => {
  it('is none at first; named, answered, read again and logged; taken off again', async () => {
    const key = newKey();
    expect((await save(input(key))).nextFamily ?? null).toBeNull();
    const family = await offer();
    expect((await save(input(key, { nextFamily: family }))).nextFamily).toBe(family);
    expect((await get(key)).nextFamily).toBe(family);
    const { plans: listed } = (await call('plans.list', {})).data as { plans: Plan[] };
    expect(listed.find((p) => p.key === key)?.nextFamily).toBe(family);
    const log = await staffAuditRows(owner.staffId, `plan:${key}`);
    expect(JSON.stringify(log.at(-1))).toContain(family);
    expect((await save(input(key, { nextFamily: null }))).nextFamily ?? null).toBeNull();
  });

  it('can be named from the start', async () => {
    const family = await offer();
    const made = await save(input(newKey(), { nextFamily: family, expectedVersion: 'new' }));
    expect(made.nextFamily).toBe(family);
  });

  it.each([
    ['one that is not there', 'unknown_offer', () => Promise.resolve(newId())],
    ['no id at all', 'unknown_offer', () => Promise.resolve('small')],
    ['a draft', 'offer_not_offered', () => offer({ status: 'draft' })],
    ['one that was ended', 'offer_not_offered', () => offer({ status: 'ended' })],
    ['one whose version is not offered', 'offer_not_offered', () => offer({ offered: false })],
    ['one that ran out', 'offer_not_offered', () => offer({ valid: -1 })],
    ['one with an end', 'offer_has_end', () => offer({ days: 14 })],
    ['one that needs a card', 'offer_needs_card', () => offer({ days: 14, card: true })],
  ])('%s is refused: %s', async (_name, code, make) => {
    const key = newKey();
    const before = await save(input(key));
    const res = await call('plans.save', input(key, { name: 'Changed', nextFamily: await make() }));
    expect(issuesOf(res)).toEqual([{ path: 'nextFamily', code }]);
    expect(await get(key)).toEqual(before);
  });

  it('one whose own plan is retired is refused: nobody could take it', async () => {
    const [retired, key] = [newKey(), newKey()];
    await save(input(retired));
    await save(input(key));
    const family = await offer({ plan: retired });
    await save(input(retired, { status: 'retired' }));
    const res = await call('plans.save', input(key, { nextFamily: family }));
    expect(issuesOf(res)).toEqual([{ path: 'nextFamily', code: 'offer_not_offered' }]);
  });

  it('two that make the plan at once, one of which leaves it out: it stays', async () => {
    for (let round = 0; round < 12; round += 1) {
      const key = newKey();
      const family = await offer();
      await Promise.all([save(input(key, { nextFamily: family })), save(input(key))]);
      expect((await get(key)).nextFamily, `round ${round}`).toBe(family);
    }
  });

  it('is part of the version: a page that was opened before is stale', async () => {
    const key = newKey();
    const opened = await save(input(key));
    const named = await save(
      input(key, { nextFamily: await offer(), expectedVersion: opened.version }),
    );
    expect(named.version).not.toBe(opened.version);
    const late = await call('plans.save', input(key, { expectedVersion: opened.version }));
    expect(late.status).toBe(409);
    expect((late.data as { data: { reason: string } }).data.reason).toBe('stale');
    expect((await get(key)).nextFamily).toBe(named.nextFamily);
  });

  it('left out, as an older page does: it stays; and a plan can be edited after staff ended that offer', async () => {
    const key = newKey();
    const family = await offer();
    await save(input(key, { nextFamily: family }));
    expect((await save(input(key, { name: 'Older page' }))).nextFamily).toBe(family);
    await sql(`update platform.trial_offers set status = 'ended' where id = $1::uuid`, [family]);
    expect(await save(input(key, { name: 'Edited', nextFamily: family }))).toMatchObject({
      name: 'Edited',
      nextFamily: family,
    });
    // Taken off, it cannot be named again.
    await save(input(key, { nextFamily: null }));
    expect(issuesOf(await call('plans.save', input(key, { nextFamily: family })))).toEqual([
      { path: 'nextFamily', code: 'offer_not_offered' },
    ]);
  });
});
