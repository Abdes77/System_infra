// The versions of an offer in the staff API (step TOF1S06b, docs/design/part-42.md 3.4, requirement
// Q42.113): other content makes a version and never changes one, drafts, publishing, `reoffer`, `end`, the
// list and the staff log; every refusal with its path and code; an offer that staff change while somebody
// signs up; and saves, ends and `reoffer` at once, beside signups and provisioning. Plans and offers are
// this file's own.
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TrialOffer } from '@erp/api-contract-admin';
import type * as db from '@erp/db';
import { platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { signInAs, type TestSession, testApp } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { type StripeMock, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { readFakeInboxSince } from '../../../server/src/adapters/email.ts';
import { findOrCreateUser } from '../../../server/src/auth/index.ts';
import { APP_HOST, unique } from '../../../server/test/request-path/support.ts';
import { clientAddresses } from '../../../server/test/support/client-address.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { removeTestRows } from '../plans/support.ts';
import { DAY, issuesOf, removeOffers, sql, staffAuditRows, testKey } from './support.ts';

// `platformApi()` with a function replaced by a test: staff act between two calls of a signup.
const over = vi.hoisted(() => ({ api: {} as Record<string, unknown> }));
vi.mock('@erp/db', async (original) => {
  const real = await original<typeof db>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) =>
      Object.assign(real.platformApi(...args), over.api),
  };
});

/** The name of the companies that the rounds under "at once" make. */
const AT_ONCE = 'Versions at once';

const staff = staffApp();
const offers: string[] = [];
const plans: string[] = [];
let owner: StaffTestSession;
let support: StaffTestSession;

beforeAll(async () => {
  [owner, support] = await Promise.all([signInStaff('owner'), signInStaff('support')]);
});
afterAll(async () => {
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `delete from platform.trial_uses where offer_id in
         (select id from platform.trial_offers where plan_key = any($1::text[]))`,
      [plans],
    );
    // The companies of the rounds are bare rows: no other file is to meet a hundred of them.
    const rounds = await c.query<{ id: string }>(
      `delete from platform.signups where plan_key = any($1::text[]) and company_name = $2
       returning coalesce(tenant_id, id)::text as id`,
      [plans, AT_ONCE],
    );
    for (const [table, column] of [
      ['tenant_domains', 'tenant_id'],
      ['tenant_billing', 'tenant_id'],
      ['tenants', 'id'],
    ]) {
      await c.query(`delete from platform.${table} where ${column} = any($1::uuid[])`, [
        rounds.map((row) => row.id),
      ]);
    }
    // The signups made through the API stay, on the helper plan.
    await c.query(
      `insert into platform.plans (key, name, public) values ('standard', 'Standard', true)
       on conflict (key) do nothing`,
    );
    await c.query(
      `update platform.signups set trial_offer_id = null, plan_key = 'standard'
        where plan_key = any($1::text[])`,
      [plans],
    );
  });
  await removeOffers(offers);
  await removeTestRows(plans, []);
});

const call = (name: string, input: unknown, as = owner) => staff.call(name, input, as.cookie);

async function newPlan(features: string[] = []): Promise<string> {
  const key = testKey('ofv');
  plans.push(key);
  await sql(`insert into platform.plans (key, name, public) values ($1, 'Versions', true)`, [key]);
  for (const feature of features) {
    await sql('insert into platform.features (key) values ($1) on conflict do nothing', [feature]);
    await sql('insert into platform.plan_features (plan_key, feature_key) values ($1, $2)', [
      key,
      feature,
    ]);
  }
  return key;
}

type Over = Record<string, unknown>;
const campaign = (planKey: string, more: Over = {}): Over => ({
  scope: 'campaign',
  code: testKey('versions'),
  planKey,
  days: 14,
  cardRequired: false,
  ...more,
});
/** What the staff page sends for this version: every field, with the version it read. */
const edit = (offer: TrialOffer, more: Over = {}): Over => ({
  id: offer.id,
  expectedVersion: offer.version,
  scope: offer.scope,
  code: offer.code,
  email: offer.email,
  planKey: offer.planKey,
  days: offer.days,
  cardRequired: offer.cardRequired,
  featuresOff: offer.featuresOff,
  limits: offer.limits,
  maxUses: offer.maxUses,
  validUntil: offer.validUntil,
  ...more,
});
async function save(input: Over): Promise<TrialOffer> {
  const res = await call('trials.offers.save', input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  const offer = res.data as TrialOffer;
  offers.push(offer.id);
  return offer;
}
const newOffer = async (more: Over = {}) => save(campaign(await newPlan(), more));
/** Every version of the offer as the list answers it, the oldest first. */
async function versionsOf(offer: TrialOffer): Promise<TrialOffer[]> {
  const res = await call('trials.offers.list', { planKey: offer.planKey });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { offers: TrialOffer[] }).offers
    .filter((o) => o.family === offer.family)
    .reverse();
}
/** The rows of the offer as they are stored, the oldest first. */
const rowsOf = async (offer: TrialOffer) =>
  (
    await sql(
      `select to_jsonb(o) as row from platform.trial_offers o where family = $1::uuid
        order by created_at, id`,
      [offer.family],
    )
  ).map((r) => r.row as Record<string, unknown>);
const expectConflict = (res: { status: number; data: unknown }, reason: string): void => {
  expect(res.status, JSON.stringify(res.data)).toBe(409);
  expect(res.data).toMatchObject({ code: 'CONFLICT', data: { reason } });
};
/** A refusal of a save, which must leave the rows of the offer as they were. */
async function refused(offer: TrialOffer, more: Over) {
  const before = await rowsOf(offer);
  const issues = issuesOf(await call('trials.offers.save', edit(offer, more)));
  expect(await rowsOf(offer)).toEqual(before);
  return issues;
}
const detailOf = async (id: string) =>
  (await staffAuditRows(owner.staffId, `trial_offer:${id}`)).map((row) =>
    JSON.parse(row.detail as string),
  );

describe('a save of a published offer', () => {
  it('with other content makes a version that is offered, and changes nothing of the one before', async () => {
    const first = await newOffer({ limits: { seats: 3 }, maxUses: 9 });
    await sql('update platform.trial_offers set uses = 4 where id = $1::uuid', [first.id]);
    const [stored] = await rowsOf(first);
    const second = await save(edit(first, { days: 30, title: { en: ' A month ', de: ' ' } }));
    expect(second).toEqual({
      ...first,
      id: second.id,
      createdAt: second.createdAt,
      version: second.version,
      uses: 4,
      days: 30,
      title: { en: 'A month' },
    });
    expect(second.id).not.toBe(first.id);
    expect(first).toMatchObject({ family: first.id, offered: true });
    const [old, now] = await rowsOf(first);
    expect(old).toEqual({ ...stored, offered: false });
    expect(now).toMatchObject({ id: second.id, family: first.id, offered: true, status: 'active' });
    // Both stay active: a signup that was shown the first one finishes on it.
    expect((await versionsOf(first)).map((v) => [v.id, v.offered, v.status])).toEqual([
      [first.id, false, 'active'],
      [second.id, true, 'active'],
    ]);
    // The staff log names both and what differs.
    expect((await detailOf(second.id))[0]).toMatchObject({
      version: { from: first.id, to: second.id },
      changed: {
        days: { from: 14, to: 30 },
        title: { from: null, to: { en: 'A month' } },
      },
    });
    expect(Object.keys((await detailOf(second.id))[0].changed)).toEqual(['days', 'title']);
  });

  it('each part of the content makes one', async () => {
    let offer = await newOffer();
    const next = await newOffer();
    const ids = new Set([offer.id]);
    for (const more of [
      { days: 15 },
      { cardRequired: true },
      { featuresOff: ['ai.chat'] },
      // With a card, as many as the plan sells at least.
      { limits: { ...offer.limits, seats: 1 } },
      { nextFamily: next.family },
      { perPerson: 2 },
      { title: { en: 'Title' } },
      { description: { en: 'Text' } },
    ] as Over[]) {
      const made = await save(edit(offer, more));
      expect(made).toMatchObject({ ...more, family: offer.family, offered: true });
      ids.add(made.id);
      // What the staff page of today leaves out stays what it was.
      expect(await save(edit(made))).toEqual(made);
      offer = made;
    }
    expect(ids.size).toBe(9);
    expect(await rowsOf(offer)).toHaveLength(9);
    expect((await versionsOf(offer)).filter((v) => v.offered).map((v) => v.id)).toEqual([offer.id]);
  });

  it('with the same content makes none, whatever the order; the numbers and the end go to every version', async () => {
    const words = { en: 'One', de: 'Eins' };
    const first = await newOffer({
      featuresOff: ['ai.chat', 'domains.custom'],
      limits: { seats: 3, 'records.count': 5 },
      title: words,
      description: words,
    });
    const limits = Object.fromEntries(Object.entries(first.limits).reverse());
    const same = {
      featuresOff: ['domains.custom', 'ai.chat', 'ai.chat'],
      limits,
      title: { de: 'Eins', en: 'One' },
      description: { de: ' Eins ', en: 'One', fr: '' },
    };
    expect(await save(edit(first, same))).toEqual(first);
    const second = await save(edit(first, { days: 20 }));
    const numbers = { maxUses: 7, validUntil: '2099-01-01T00:00:00.000Z' };
    const saved = await save(edit(second, { ...same, ...numbers }));
    expect(saved).toEqual({ ...second, ...numbers, version: saved.version });
    for (const row of await versionsOf(first)) expect(row).toMatchObject(numbers);
    expect(await rowsOf(first)).toHaveLength(2);
    const ended = await save(edit(saved, { status: 'ended' }));
    expect((await versionsOf(first)).map((v) => v.status)).toEqual(['ended', 'ended']);
    expect((await detailOf(second.id)).at(-1)).toMatchObject({
      version: { from: second.id, to: second.id },
      changed: { status: { from: 'active', to: 'ended' } },
    });
    // Opened again by a save that changes it too: all its versions are open.
    const again = await save(edit(ended, { status: 'active', days: 21, maxUses: 8 }));
    expect(again).toMatchObject({ days: 21, maxUses: 8, status: 'active', offered: true });
    expect((await versionsOf(first)).map((v) => [v.status, v.maxUses, v.offered])).toEqual([
      ['active', 8, false],
      ['active', 8, false],
      ['active', 8, true],
    ]);
  });

  it('with the version of one that changed, or that is not offered any more, is stale', async () => {
    const first = await newOffer();
    const second = await save(edit(first, { days: 20 }));
    const before = await rowsOf(first);
    // The first one is unchanged, and no longer what a visitor gets.
    for (const more of [{}, { days: 20 }, { days: 30 }]) {
      expectConflict(await call('trials.offers.save', edit(first, more)), 'stale');
    }
    await save(edit(second, { maxUses: 3 }));
    expectConflict(await call('trials.offers.save', edit(second, { days: 30 })), 'stale');
    expect(await rowsOf(first)).toEqual(before.map((row) => ({ ...row, max_uses: 3 })));
    // Without one the save stands on the version it names, and takes the place of the offered one.
    const forced = { maxUses: 3, days: 9, expectedVersion: undefined };
    const third = await save(edit(first, forced));
    expect((await versionsOf(first)).map((v) => [v.id, v.offered])).toEqual([
      [first.id, false],
      [second.id, false],
      [third.id, true],
    ]);
  });
});

describe('a draft', () => {
  it('is given to nobody, changes in place, and is published as it was sent', async () => {
    const planKey = await newPlan();
    const draft = await save(campaign(planKey, { status: 'draft' }));
    expect(draft).toMatchObject({ status: 'draft', family: draft.id, offered: true });
    const api = platformApi('client');
    const found = (code: string | null) => api.trial_offer_resolve(planKey, code, '');
    expect(await found(draft.code)).toBeNull();
    const other = await newPlan();
    const changed = await save(
      edit(draft, { days: 20, planKey: other, code: testKey('versions'), title: { en: 'T' } }),
    );
    expect(changed).toMatchObject({ id: draft.id, days: 20, planKey: other, status: 'draft' });
    const moved = { scope: 'prospect', code: null, email: 'someone@example.test', planKey };
    expect(await save(edit(changed, moved))).toMatchObject({ id: draft.id, ...moved });
    // Published in the same save that changes it once more.
    const back = { ...edit(changed), expectedVersion: undefined, planKey, code: draft.code };
    const live = await save({ ...back, email: null, days: 25, status: 'active' });
    expect(live).toMatchObject({ id: draft.id, days: 25, title: { en: 'T' }, status: 'active' });
    expect(await found(draft.code)).toEqual({ id: draft.id, days: 25, cardRequired: false });
    expect(await rowsOf(draft)).toHaveLength(1);
    // From now on a change is a version.
    expect((await save(edit(live, { days: 26 }))).id).not.toBe(live.id);
    expect((await call('trials.offers.list', { planKey, status: 'draft' })).data).toEqual({
      offers: [],
    });
  });

  it('may have the code and the plan of an active offer; publishing it is then CONFLICT', async () => {
    const live = await newOffer();
    const draft = await save(campaign(live.planKey, { code: live.code, status: 'draft' }));
    const publish = (v: TrialOffer) => call('trials.offers.save', edit(v, { status: 'active' }));
    expectConflict(await publish(draft), 'code_taken');
    const ofPlan = { scope: 'plan', planKey: live.planKey, days: 5, cardRequired: false };
    const first = await save(ofPlan);
    const second = await save({ ...ofPlan, status: 'draft' });
    expectConflict(await publish(second), 'plan_offer_exists');
    // An offer that has ended makes room, for its code as for its plan, and then is not opened again.
    for (const [was, next, reason] of [
      [live, draft, 'code_taken'],
      [first, second, 'plan_offer_exists'],
    ] as const) {
      const ended = (await call('trials.offers.end', { id: was.id })).data as TrialOffer;
      expect((await publish(next)).data).toMatchObject({ id: next.id, status: 'active' });
      expectConflict(await publish(ended), reason);
    }
  });

  it('two that are published at once with one code: one is, the other is CONFLICT', async () => {
    const planKey = await newPlan();
    const same = campaign(planKey, { status: 'draft' });
    const drafts = [await save(same), await save(same), await save(same)];
    const answers = await Promise.all(
      drafts.map((draft) => call('trials.offers.save', edit(draft, { status: 'active' }))),
    );
    expect(answers.map((res) => res.status).sort()).toEqual([200, 409, 409]);
    for (const res of answers) if (res.status !== 200) expectConflict(res, 'code_taken');
  });

  it('can end without having been published', async () => {
    const draft = await newOffer({ status: 'draft' });
    const ended = await call('trials.offers.end', { id: draft.id });
    expect(ended.data).toMatchObject({ id: draft.id, status: 'ended' });
  });
});

describe('trials.offers.reoffer and trials.offers.end', () => {
  it('an earlier version is offered again, nothing is written anew; for the offered one nothing changes', async () => {
    const first = await newOffer();
    const second = await save(edit(first, { days: 20 }));
    const before = await rowsOf(first);
    const res = await call('trials.offers.reoffer', { id: first.id });
    expect(res.data).toEqual(first);
    const after = before.map((row) => ({ ...row, offered: row.id === first.id }));
    expect(await rowsOf(first)).toEqual(after);
    const found = () => platformApi('client').trial_offer_resolve(first.planKey, first.code, '');
    expect(await found()).toMatchObject({ id: first.id, days: 14 });
    expect((await detailOf(first.id)).at(-1)).toMatchObject({
      version: { from: second.id, to: first.id },
      changed: { days: { from: 20, to: 14 } },
    });
    expect((await call('trials.offers.reoffer', { id: first.id })).data).toEqual(first);
    expect(await rowsOf(first)).toEqual(after);
    // A form that was opened on the second one is stale now, one on the first is not.
    expectConflict(await call('trials.offers.save', edit(second, { days: 21 })), 'stale');
    expect(await save(edit(first, { days: 21 }))).toMatchObject({ family: first.id, days: 21 });
  });

  it('refuses a version that is not active, one that is not there, and staff who may not write', async () => {
    const draft = await newOffer({ status: 'draft' });
    const first = await newOffer();
    await save(edit(first, { days: 20 }));
    const issue = async (id: string) => issuesOf(await call('trials.offers.reoffer', { id }));
    expect(await issue('x')).toEqual([{ path: 'id', code: 'invalid_id' }]);
    expect(await issue(draft.id)).toEqual([{ path: 'id', code: 'not_active' }]);
    expect((await call('trials.offers.reoffer', { id: crypto.randomUUID() })).status).toBe(404);
    expect((await call('trials.offers.reoffer', { id: first.id }, support)).status).toBe(403);
    expect((await call('trials.offers.end', { id: first.id })).status).toBe(200);
    expect(await issue(first.id)).toEqual([{ path: 'id', code: 'not_active' }]);
  });

  it('end, by whichever version, ends them all: nobody new gets one, and a signup goes on without', async () => {
    const first = await newOffer();
    const second = await save(edit(first, { days: 20 }));
    const res = await call('trials.offers.end', { id: first.id });
    expect(res.data).toMatchObject({ id: first.id, status: 'ended', offered: false });
    expect((await versionsOf(first)).map((v) => [v.id, v.status])).toEqual([
      [first.id, 'ended'],
      [second.id, 'ended'],
    ]);
    const resolved = platformApi('client').trial_offer_resolve(first.planKey, first.code, '');
    expect(await resolved).toBeNull();
  });
});

describe('what a save refuses', () => {
  const issue = (path: string, code: string) => [{ path, code }];

  it('another scope, code, address or plan of a published offer, and the way back to a draft: immutable', async () => {
    const other = await newPlan();
    const offer = await newOffer();
    const ofPlan = { scope: 'plan', code: null };
    expect(await refused(offer, ofPlan)).toEqual(issue('scope', 'immutable'));
    expect(await refused(offer, { code: testKey('versions') })).toEqual(issue('code', 'immutable'));
    expect(await refused(offer, { planKey: other, days: 20 })).toEqual(
      issue('planKey', 'immutable'),
    );
    for (const days of [14, 20]) {
      expect(await refused(offer, { status: 'draft', days })).toEqual(issue('status', 'immutable'));
    }
    const prospect = { scope: 'prospect', code: null, email: 'one@example.test' };
    const mine = await save(campaign(other, prospect));
    expect(await refused(mine, { email: 'two@example.test' })).toEqual(issue('email', 'immutable'));
    // The same ones, written another way.
    const same = { email: ' One@Example.test ' };
    expect(await save(edit(mine, same))).toEqual(mine);
    expect(await save(edit(offer, { code: ` ${offer.code?.toUpperCase()} ` }))).toEqual(offer);
    // An ended one is no draft either.
    const ended = (await call('trials.offers.end', { id: mine.id })).data as TrialOffer;
    expect(await refused(ended, { status: 'draft' })).toEqual(issue('status', 'immutable'));
  });

  it('kinds that are no keys, twice, none or more than 50; up to 50 are saved, published and read', async () => {
    const fifty = Array.from({ length: 50 }, (_, n) => `kind_${n}`);
    const draft = await newOffer({ status: 'draft' });
    const offer = await newOffer();
    for (const row of [draft, offer]) {
      for (const [recordTypes, code] of [
        [[], 'required'],
        [['note', 'Bad Key'], 'invalid_key'],
        [['note', 'task', 'note'], 'duplicate'],
        [[...fifty, 'one_more'], 'too_many'],
      ] as const) {
        expect(await refused(row, { recordTypes })).toEqual(issue('recordTypes', code));
      }
      expect(await save(edit(row, { recordTypes: null }))).toEqual(row);
    }
    const made = await newOffer({ recordTypes: ['task', 'note'] });
    expect(made.recordTypes).toEqual(['note', 'task']);
    expect(await versionsOf(made)).toEqual([made]);
    const most = await save(edit(offer, { recordTypes: fifty }));
    expect(most).toMatchObject({ family: offer.id, offered: true });
    expect(new Set(most.recordTypes)).toEqual(new Set(fifty));
    // The same kinds in another order are the same offer.
    expect(await save(edit(made, { recordTypes: ['note', 'task'] }))).toEqual(made);
    const kept = await save(edit(draft, { recordTypes: ['note'] }));
    expect(kept).toMatchObject({ id: draft.id, status: 'draft', recordTypes: ['note'] });
    expect(await save(edit(kept, { status: 'active' }))).toMatchObject({
      ...{ id: draft.id, status: 'active', recordTypes: ['note'] },
    });
  });

  it('an offer that follows: no id, its own, one that is not there, a draft, and one that has ended', async () => {
    const offer = await newOffer();
    const next = await newOffer();
    const draft = await newOffer({ status: 'draft' });
    for (const [nextFamily, code] of [
      ['x', 'invalid_id'],
      [offer.family, 'not_allowed'],
      [crypto.randomUUID(), 'unknown_offer'],
      [draft.family, 'unknown_offer'],
    ]) {
      expect(await refused(offer, { nextFamily })).toEqual(issue('nextFamily', code as string));
    }
    const saved = await save(edit(offer, { nextFamily: next.family }));
    await call('trials.offers.end', { id: next.id });
    // What the version names already stands; a new one is not made with it.
    expect(await save(edit(saved, { maxUses: 2 }))).toMatchObject({ id: saved.id, maxUses: 2 });
    const [, now] = (await versionsOf(offer)) as [TrialOffer, TrialOffer];
    expect(await refused(now, { days: 20 })).toEqual(issue('nextFamily', 'unknown_offer'));
    expect(await save(edit(now, { days: 20, nextFamily: null }))).toMatchObject({
      nextFamily: null,
    });
  });

  it('a title over 80 or a text over 600 characters, a language that is none, and how many for a person', async () => {
    const offer = await newOffer();
    for (const [more, path, code] of [
      [{ title: { en: 'x'.repeat(81) } }, 'title.en', 'too_long'],
      [{ title: { English: 'x' } }, 'title.English', 'invalid_language'],
      [{ description: { en: 'x', de: 'x'.repeat(601) } }, 'description.de', 'too_long'],
      [{ description: { '': 'x' } }, 'description.', 'invalid_language'],
      [{ perPerson: 0 }, 'perPerson', 'out_of_range'],
      [{ perPerson: 1001 }, 'perPerson', 'out_of_range'],
    ] as [Over, string, string][]) {
      expect(await refused(offer, more)).toEqual(issue(path, code));
    }
    const longest = { title: { en: 'x'.repeat(80) }, description: { en: 'x'.repeat(600) } };
    expect(await save(edit(offer, longest))).toMatchObject(longest);
  });

  it('no end: with a card, and without an export in the plan or in the offer; else it is saved, published and read', async () => {
    const offer = await save(campaign(await newPlan(['records.csv'])));
    const without = await newOffer();
    const draft = await save(campaign(offer.planKey, { status: 'draft' }));
    const none = { days: null };
    for (const row of [offer, draft]) {
      const card = { ...none, cardRequired: true };
      expect(await refused(row, card)).toEqual(issue('days', 'required'));
      const off = { ...none, featuresOff: ['ai.chat', 'records.csv'] };
      expect(await refused(row, off)).toEqual(issue('days', 'no_export'));
    }
    expect(await refused(without, none)).toEqual(issue('days', 'no_export'));
    for (const days of [0, 91]) {
      expect(await refused(offer, { days })).toEqual(issue('days', 'out_of_range'));
    }
    // The answer leaves the days out. A published offer gets a version, the draft stays one until it is published.
    const second = await save(edit(offer, none));
    expect(second).toMatchObject({ family: offer.id, offered: true, status: 'active' });
    expect(second).not.toHaveProperty('days');
    const kept = await save(edit(draft, { ...none, recordTypes: ['note'], perPerson: 2 }));
    expect(kept).toMatchObject({ id: draft.id, status: 'draft', recordTypes: ['note'] });
    const published = await save(edit(kept, { ...none, status: 'active' }));
    expect(published).toEqual({
      ...kept,
      ...{ status: 'active', version: published.version, perPerson: 2 },
    });
    expect(published).not.toHaveProperty('days');
    expect(await versionsOf(published)).toEqual([published]);
  });

  it('a card with more users than the fewest seats of the plan: new, as a draft, published, as a version and offered again', async () => {
    const planKey = await newPlan();
    await sql('update platform.plans set seat_min = 3 where key = $1', [planKey]);
    const many = { cardRequired: true, limits: { seats: 4 } };
    const answer = issue('limits.seats', 'card_seats');
    for (const status of ['draft', 'active']) {
      const made = await call('trials.offers.save', campaign(planKey, { ...many, status }));
      expect(issuesOf(made), status).toEqual(answer);
    }
    const offer = await save(campaign(planKey, { cardRequired: true, limits: { seats: 3 } }));
    expect(await refused(offer, { limits: { ...offer.limits, seats: 4 } })).toEqual(answer);
    // Without a number of users, and without a card, it is no question.
    await save(campaign(planKey, { cardRequired: true }));
    const free = await save(campaign(planKey, { limits: { seats: 40 } }));
    expect(await refused(free, { cardRequired: true })).toEqual(answer);

    // What is stored from before the rule: a draft is not published, a version not offered again.
    const draft = await save(
      campaign(planKey, { cardRequired: true, limits: { seats: 3 }, status: 'draft' }),
    );
    const second = await save(edit(offer, { days: 30 }));
    await sql('update platform.plans set seat_min = 1 where key = $1', [planKey]);
    expect(await refused(draft, { status: 'active' })).toEqual(answer);
    const again = await call('trials.offers.reoffer', { id: offer.id });
    expect(issuesOf(again)).toEqual(answer);
    expect((await versionsOf(offer)).map((v) => v.offered)).toEqual([false, true]);
    // What is published stays as it is: its dates and its end can still be changed.
    const kept = await save(edit(second, { maxUses: 5 }));
    expect(kept).toMatchObject({ id: second.id, maxUses: 5 });
    // Once it has ended it is given again only as an offer of now.
    const ended = await save(edit(kept, { status: 'ended' }));
    expect(await refused(ended, { status: 'active' })).toEqual(answer);
    expect(await save(edit(ended, { maxUses: 6 }))).toMatchObject({ status: 'ended', maxUses: 6 });
    await sql('update platform.plans set seat_min = 3 where key = $1', [planKey]);
    // And only by the version that new visitors get: another one says nothing of what that gives.
    const { expectedVersion: _, ...older } = edit(offer, { status: 'active' });
    const before = await rowsOf(offer);
    expectConflict(await call('trials.offers.save', older), 'stale');
    expect(await rowsOf(offer)).toEqual(before);
    const back = await call('trials.offers.list', { planKey });
    const now = (back.data as { offers: TrialOffer[] }).offers.find((o) => o.id === second.id);
    expect(await save(edit(now as TrialOffer, { status: 'active' }))).toMatchObject({
      id: second.id,
      status: 'active',
    });
  });

  it('a version without an end is offered again only while its plan has the export', async () => {
    const planKey = await newPlan(['core', 'records.csv']);
    const first = await save(campaign(planKey, { days: null }));
    const second = await save(edit(first, { days: 10 }));
    await sql(
      `delete from platform.plan_features where plan_key = $1 and feature_key = 'records.csv'`,
      [planKey],
    );
    const again = () => call('trials.offers.reoffer', { id: first.id });
    expect(issuesOf(await again())).toEqual(issue('days', 'no_export'));
    expect((await versionsOf(first)).map((v) => [v.id, v.offered])).toEqual([
      [first.id, false],
      [second.id, true],
    ]);
    await sql(
      `insert into platform.plan_features (plan_key, feature_key) values ($1, 'records.csv')`,
      [planKey],
    );
    expect((await again()).status).toBe(200);
  });
});

describe('staff change an offer while somebody signs up', () => {
  const savedInbox = process.env.FAKE_INBOX_DIR;
  const address = clientAddresses('others');
  let stripe: StripeMock;
  let planKey: string;

  beforeAll(async () => {
    process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'erp-inbox-versions-'));
    // A new company is made from it.
    const actor = { userId: null, staffId: null, requestId: 'versions-tests' };
    await withConn('admin', 'platform', (c) => seedTemplate(c, actor, join(templatesDir, 'crm')));
    stripe = await startStripeMock({ port: 0 });
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    vi.stubEnv('STRIPE_MOCK_URL', stripe.url);
    planKey = await newPlan(['core', 'builder']);
    const price = await fetch(`${stripe.url}/mock/prices`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lookup_key: planKey, unit_amount: 1500 }),
    });
    expect(price.status).toBe(200);
  }, 60_000);
  afterAll(async () => {
    over.api = {};
    if (savedInbox === undefined) delete process.env.FAKE_INBOX_DIR;
    else process.env.FAKE_INBOX_DIR = savedInbox;
    vi.unstubAllEnvs();
    await stripe?.close();
  });

  interface Visitor {
    email: string;
    session: TestSession;
    ip: string;
  }
  async function visitor(): Promise<Visitor> {
    const email = `${unique('versions')}@example.test`;
    await findOrCreateUser(email);
    return { email, session: await signInAs(email, APP_HOST), ip: address() };
  }
  async function ask(who: Visitor, procedure: string, input: unknown) {
    const res = await testApp().fetch(
      new Request(`https://${APP_HOST}/api/rpc/signup/${procedure}`, {
        method: 'POST',
        headers: {
          origin: `https://${APP_HOST}`,
          cookie: who.session.cookie,
          'content-type': 'application/json',
          'x-forwarded-for': who.ip,
        },
        body: JSON.stringify({ json: input }),
      }),
    );
    return { status: res.status, data: JSON.parse(await res.text()).json };
  }
  async function terms(who: Visitor) {
    const res = await ask(who, 'terms', { planKey });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const { offer, price } = res.data;
    const seen = { offerId: offer?.id ?? null, days: offer?.days ?? null, ...price };
    return { offer, seen };
  }
  const start = (who: Visitor, seen: unknown) =>
    ask(who, 'start', {
      workspaceName: 'Versions Ltd',
      subdomain: unique('v'),
      seats: 1,
      planKey,
      seen,
    });

  it('between the terms, the start, the code and the workspace: it is on the version that was shown', async () => {
    const input = { scope: 'plan', planKey, days: 14, cardRequired: false, limits: { seats: 3 } };
    const first = await save(input);
    const who = await visitor();
    const shown = await terms(who);
    expect(shown.offer).toMatchObject({ id: first.id, days: 14, limits: { seats: 3 } });

    // After the terms: nothing is started on what is not offered any more, the new terms are shown.
    const second = await save(edit(first, { days: 21, limits: { ...first.limits, seats: 5 } }));
    const refusal = await start(who, shown.seen);
    expect(issuesOf(refusal)).toEqual([{ path: 'seen', code: 'terms_changed' }]);
    const again = await terms(who);
    expect(again.offer).toMatchObject({ id: second.id, days: 21, limits: { seats: 5 } });

    const since = Date.now();
    const begun = await start(who, again.seen);
    expect(begun.status, JSON.stringify(begun.data)).toBe(200);
    expect(begun.data).toMatchObject({ trial: { days: 21, cardRequired: false }, verify: true });
    const mail = (await readFakeInboxSince(who.email, since)).at(-1);
    const code = mail?.subject.match(/\b(\d{6})\b/)?.[1] as string;

    // After the start, and once more after the code, before the workspace is made.
    const third = await save(edit(second, { days: 28, limits: { ...first.limits, seats: 7 } }));
    const real = platformApi('client').provision_tenant;
    let fourth: TrialOffer | undefined;
    over.api = {
      provision_tenant: async (...args: Parameters<typeof real>) => {
        fourth ??= await save(edit(third, { days: 35, limits: { ...first.limits, seats: 9 } }));
        return real(...args);
      },
    };
    const { signupId } = begun.data;
    expect((await ask(who, 'verify', { signupId, code })).data).toEqual({ ok: true });
    over.api = {};
    expect(fourth).toMatchObject({ days: 35, offered: true });

    const signup = await platformApi('client').signup_get(signupId);
    expect(signup?.status).toBe('provisioned');
    const tenantId = signup?.tenantId as string;
    const [billing] = await sql(
      `select trial_offer_id::text as offer from platform.tenant_billing where tenant_id = $1::uuid`,
      [tenantId],
    );
    expect(billing).toEqual({ offer: second.id });
    const state = await platformApi('client').billing_state(tenantId);
    expect(state).toMatchObject({ state: 'trialing', trialLimits: second.limits });
    const ends = (state.trialEndsAt?.getTime() ?? 0) - Date.now();
    expect(Math.round(ends / DAY)).toBe(21);

    // Whoever comes now gets the new one; the use counts for the offer.
    const later = await visitor();
    const now = await terms(later);
    expect(now.offer).toMatchObject({ id: fourth?.id, days: 35, limits: { seats: 9 } });
    expect((await start(later, now.seen)).data).toMatchObject({ trial: { days: 35 } });
    expect((await versionsOf(first)).map((v) => v.uses)).toEqual([1, 1, 1, 1]);
  }, 60_000);
});

describe('at once', () => {
  const ROUNDS = Array.from({ length: 20 }, (_, n) => n);
  const hash = (text: string) => createHash('sha256').update(text).digest('hex');

  /** A signup on the version, as `signup.start` stores it. */
  async function signup(offer: TrialOffer, status: 'started' | 'paid') {
    const id = crypto.randomUUID();
    const subdomain = unique('vr');
    await sql(
      `insert into platform.signups
         (id, email, user_id, company_name, subdomain, plan_key, seats, status, trial_offer_id, created_at)
       values ($1::uuid, $2, $3::uuid, $4, $5, $6, 1, $7, $8::uuid, now())`,
      [
        id,
        `${subdomain}@example.test`,
        crypto.randomUUID(),
        AT_ONCE,
        subdomain,
        offer.planKey,
        status,
        offer.id,
      ],
    );
    const api = platformApi('client');
    return status === 'started'
      ? () => api.signup_mark_trial(id, hash(subdomain))
      : () =>
          api.provision_tenant(
            id,
            crypto.randomUUID(),
            crypto.randomUUID(),
            `${subdomain}.versions.test`,
          );
  }
  /**
   * An offer of two versions, the older without a card and the offered one with; a signup on the older
   * that proves its address (it gets the offer), and two on the newer that paid: what they will call.
   * Each of the three is a use of the offer.
   */
  async function offerWithSignups(planKey: string) {
    const first = await save(campaign(planKey));
    const second = await save(edit(first, { days: 15, cardRequired: true }));
    const others = [
      await signup(first, 'started'),
      await signup(second, 'paid'),
      await signup(second, 'paid'),
    ];
    return { first, second, others };
  }

  it('two saves with one version: one new version, the other is stale; in 20 rounds no error, beside signups', async () => {
    const planKey = await newPlan();
    for (const round of ROUNDS) {
      const { first, second, others } = await offerWithSignups(planKey);
      const [a, b, ...done] = await Promise.all([
        call('trials.offers.save', edit(second, { days: 20 })),
        call('trials.offers.save', edit(second, { days: 30 })),
        ...others.map((go) => go()),
      ]);
      expect([a.status, b.status].sort(), `round ${round}`).toEqual([200, 409]);
      expectConflict(a.status === 409 ? a : b, 'stale');
      const made = (a.status === 200 ? a : b).data as TrialOffer;
      expect(done).toEqual([true, expect.any(String), expect.any(String)]);
      expect((await versionsOf(first)).map((v) => [v.id, v.offered, v.uses, v.status])).toEqual([
        [first.id, false, 3, 'active'],
        [second.id, false, 3, 'active'],
        [made.id, true, 3, 'active'],
      ]);
    }
  }, 120_000);

  it('a save and an end: no version of an ended offer is active; in 20 rounds no error, beside signups', async () => {
    const planKey = await newPlan();
    for (const round of ROUNDS) {
      const { first, second, others } = await offerWithSignups(planKey);
      const change = () => call('trials.offers.save', edit(second, { days: 20 }));
      const end = () => call('trials.offers.end', { id: first.id });
      // Each of the two begins in half of the rounds.
      const both = round % 2 ? [change(), end()] : [end(), change()];
      const [saved, ended, marked, ...made] = await Promise.all([
        both[round % 2 ? 0 : 1] as ReturnType<typeof change>,
        both[round % 2 ? 1 : 0] as ReturnType<typeof end>,
        ...others.map((go) => go()),
      ]);
      expect(ended.status, `round ${round}`).toBe(200);
      if (saved.status !== 200) expectConflict(saved, 'stale');
      // Whoever paid is served; whoever did not gets the offer only before it ended.
      expect(made).toEqual([expect.any(String), expect.any(String)]);
      const rows = await versionsOf(first);
      const uses = marked === true ? 3 : 2;
      expect(rows.map((v) => [v.status, v.uses, v.offered])).toEqual([
        ['ended', uses, false],
        ...(saved.status === 200 ? [['ended', uses, false]] : []),
        ['ended', uses, true],
      ]);
    }
  }, 120_000);

  it('a save, a reoffer, a change of the plan and signups: one version is offered; in 20 rounds no error', async () => {
    const planKey = await newPlan();
    const limit = (value: number) =>
      call('plans.setLimit', { key: planKey, limitKey: 'projects', value });
    for (const round of ROUNDS) {
      const { first, second, others } = await offerWithSignups(planKey);
      const [saved, offered, limited, ...done] = await Promise.all([
        call('trials.offers.save', { ...edit(second, { days: 20 }), expectedVersion: undefined }),
        call('trials.offers.reoffer', { id: first.id }),
        limit(round),
        ...others.map((go) => go()),
      ]);
      expect([saved.status, offered.status, limited.status], `round ${round}`).toEqual([
        200, 200, 200,
      ]);
      expect(done).toEqual([true, expect.any(String), expect.any(String)]);
      const rows = await versionsOf(first);
      expect(rows.filter((v) => v.offered)).toHaveLength(1);
      expect(rows.map((v) => v.uses)).toEqual([3, 3, 3]);
    }
  }, 120_000);
});
