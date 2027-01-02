// `trials.*` of the staff API (step T06BS04b, docs/design/part-06.md 3.3 and 4.3): the offers
// (scopes, checks, the one-plan-offer rule, end), `trials.extend` of a running and of a just-ended
// card-less trial, its refusals (paid tenant, ended subscription, closed tenant, past time, reason),
// the audit rows, and the permissions. Plans and offers made here have unique keys and are removed.

import type { TrialOffer } from '@erp/api-contract-admin';
import { TRIAL_DEFAULTS } from '@erp/config';
import { platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyTrial } from '../../../server/src/middleware/allowance.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { removeTestRows } from '../plans/support.ts';
import {
  addSubscription,
  DAY,
  issuesOf,
  newTenant,
  removeOffers,
  setTrialEnd,
  setTrialOffer,
  sql,
  staffAuditRows,
  testKey,
  trialRow,
} from './support.ts';

const staff = staffApp();
const offers: string[] = [];
const plans: string[] = [];
let owner: StaffTestSession;
let support: StaffTestSession;

beforeAll(async () => {
  [owner, support] = await Promise.all([signInStaff('owner'), signInStaff('support')]);
});
afterAll(async () => {
  await removeOffers(offers);
  await removeTestRows(plans, []);
});

const call = (name: string, input: unknown, as = owner) => staff.call(name, input, as.cookie);

/** A plan of this file's own, so a `plan` offer cannot meet another file's. */
async function newPlan(status = 'active'): Promise<string> {
  const key = testKey('t6o');
  plans.push(key);
  await sql(`insert into platform.plans (key, name, status) values ($1, 'Offer plan', $2)`, [
    key,
    status,
  ]);
  return key;
}

const campaign = (planKey: string, over: Record<string, unknown> = {}) => ({
  scope: 'campaign',
  code: testKey('spring'),
  planKey,
  days: 14,
  cardRequired: false,
  ...over,
});

/** Saves an offer, expects success and remembers it for the clean-up. */
async function saveOffer(input: Record<string, unknown>): Promise<TrialOffer> {
  const res = await call('trials.offers.save', input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  const offer = res.data as TrialOffer;
  offers.push(offer.id);
  return offer;
}

/**
 * A row as a server of before left it, which no save of today makes: `limits` as given, guards or not
 * (a text is stored as one JSON string), and a code of any length. Answers it as the list does.
 */
async function storedOffer(
  planKey: string,
  limits: Record<string, number> | string,
  code = testKey('old'),
): Promise<TrialOffer> {
  const id = crypto.randomUUID();
  offers.push(id);
  await sql(
    `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, limits, created_by)
     values ($1::uuid, 'campaign', $2, $3, 14, false, $4::text::jsonb, $5::uuid)`,
    [id, code, planKey, JSON.stringify(limits), owner.staffId],
  );
  const listed = (await call('trials.offers.list', { planKey })).data as { offers: TrialOffer[] };
  return listed.offers.find((o) => o.id === id) as TrialOffer;
}

describe('trials.offers.save', () => {
  it('makes a campaign offer: the code lower-cased, the column defaults, the staff id, an audit row', async () => {
    const planKey = await newPlan();
    const code = testKey('Spring').toUpperCase();
    const offer = await saveOffer(campaign(planKey, { code, maxUses: 5 }));
    expect(offer).toEqual({
      id: offer.id,
      scope: 'campaign',
      code: code.toLowerCase(),
      planKey,
      email: null,
      days: 14,
      cardRequired: false,
      featuresOff: ['domains.custom'],
      limits: {
        'email.external': 0,
        'ai.tokens_month': 200000,
        'storage.bytes': 1073741824,
        'rate.key': 60,
      },
      maxUses: 5,
      uses: 0,
      validUntil: null,
      status: 'active',
      createdBy: owner.staffId,
      createdAt: expect.any(String),
      family: offer.id,
      offered: true,
      recordTypes: null,
      price: null,
      priceId: null,
      nextFamily: null,
      perPerson: 1,
      title: null,
      description: null,
      version: expect.stringMatching(/^[0-9a-f]{16}$/),
    });
    const [row] = await staffAuditRows(owner.staffId, `trial_offer:${offer.id}`);
    expect(row?.action).toBe('trials.offers.save');
  });

  it('makes a prospect offer (address lower-cased) and a plan offer, with its own features and limits', async () => {
    const planKey = await newPlan();
    const prospect = await saveOffer({
      scope: 'prospect',
      email: ' Jo.Smith@Example.TEST ',
      planKey,
      days: 30,
      cardRequired: true,
      featuresOff: ['domains.custom', 'ai.chat', 'ai.chat'],
      limits: { 'email.external': 5 },
      validUntil: '2099-01-01T00:00:00Z',
    });
    expect(prospect).toMatchObject({
      scope: 'prospect',
      email: 'jo.smith@example.test',
      code: null,
      days: 30,
      cardRequired: true,
      featuresOff: ['ai.chat', 'domains.custom'],
      limits: { 'email.external': 5 },
      validUntil: '2099-01-01T00:00:00.000Z',
    });
    const plan = await saveOffer({ scope: 'plan', planKey, days: 7, cardRequired: false });
    expect(plan).toMatchObject({ scope: 'plan', code: null, email: null, days: 7 });
  });

  it('refuses what 3.3 refuses, each with its path and code', async () => {
    const planKey = await newPlan();
    const retired = await newPlan('retired');
    const issue = async (
      over: Record<string, unknown>,
      base: Record<string, unknown> = campaign(planKey),
    ) => issuesOf(await call('trials.offers.save', { ...base, ...over }));
    expect(await issue({ code: undefined })).toEqual([{ path: 'code', code: 'required' }]);
    expect(await issue({ code: 'ab' })).toEqual([{ path: 'code', code: 'invalid_code' }]);
    expect(await issue({ code: 'has space' })).toEqual([{ path: 'code', code: 'invalid_code' }]);
    // Too short for a new code, though the column takes it.
    expect(await issue({ code: 'spring7' })).toEqual([{ path: 'code', code: 'invalid_code' }]);
    expect(await issue({ email: 'a@example.test' })).toEqual([
      { path: 'email', code: 'not_allowed' },
    ]);
    const plan = { scope: 'plan', planKey, days: 7, cardRequired: false };
    expect(await issue({ code: 'abcd' }, plan)).toEqual([{ path: 'code', code: 'not_allowed' }]);
    expect(await issue({ email: 'a@example.test' }, plan)).toEqual([
      { path: 'email', code: 'not_allowed' },
    ]);
    const prospect = { scope: 'prospect', planKey, days: 7, cardRequired: false };
    expect(await issue({}, prospect)).toEqual([{ path: 'email', code: 'required' }]);
    expect(await issue({ email: 'not-an-address' }, prospect)).toEqual([
      { path: 'email', code: 'invalid_email' },
    ]);
    for (const days of [0, 91, -1]) {
      expect(await issue({ days })).toEqual([{ path: 'days', code: 'out_of_range' }]);
    }
    expect(await issue({ featuresOff: ['no.such.feature'] })).toEqual([
      { path: 'featuresOff', code: 'unknown_feature' },
    ]);
    expect(await issue({ featuresOff: ['admin.core'] })).toEqual([
      { path: 'featuresOff', code: 'unknown_feature' },
    ]);
    expect(await issue({ limits: { 'Bad Key': 1 } })).toEqual([
      { path: 'limits.Bad Key', code: 'invalid_key' },
    ]);
    expect(await issue({ limits: { 'rate.key': -1 } })).toEqual([
      { path: 'limits.rate.key', code: 'out_of_range' },
    ]);
    expect(await issue({ maxUses: 0 })).toEqual([{ path: 'maxUses', code: 'out_of_range' }]);
    expect(await issue({ validUntil: 'soon' })).toEqual([
      { path: 'validUntil', code: 'invalid_date' },
    ]);
    expect(await issue({ planKey: 'no-such-plan-xx' })).toEqual([
      { path: 'planKey', code: 'unknown_plan' },
    ]);
    expect(await issue({ planKey: retired })).toEqual([{ path: 'planKey', code: 'plan_retired' }]);
    expect(await issue({ planKey: 'Bad Key' })).toEqual([
      { path: 'planKey', code: 'unknown_plan' },
    ]);
    expect(await issue({ id: 'nope' })).toEqual([{ path: 'id', code: 'invalid_id' }]);
    const missing = await call('trials.offers.save', {
      ...campaign(planKey),
      id: crypto.randomUUID(),
    });
    expect(issuesOf(missing)).toEqual([{ path: 'id', code: 'unknown_offer' }]);
  });

  it('a code that is taken is CONFLICT code_taken; an edit may keep its own code', async () => {
    const planKey = await newPlan();
    const offer = await saveOffer(campaign(planKey));
    const again = await call(
      'trials.offers.save',
      campaign(planKey, { code: offer.code?.toUpperCase() }),
    );
    expect(again.status).toBe(409);
    expect(again.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'code_taken' } });
    const edit = await call('trials.offers.save', {
      ...campaign(planKey),
      id: offer.id,
      code: offer.code,
      days: 21,
    });
    expect(edit.status, JSON.stringify(edit.data)).toBe(200);
    expect(edit.data).toMatchObject({ family: offer.id, days: 21, code: offer.code });
    // One stored before the minimum of eight stays too, but no offer changes to a short one.
    const short = `s${Date.now().toString(36).slice(-6)}`;
    const old = await storedOffer(planKey, {}, short);
    const change = (code: string, id = old.id) =>
      call('trials.offers.save', { ...campaign(planKey), id, code, days: 22 });
    const changed = (await change(short)).data as TrialOffer;
    expect(changed).toMatchObject({ family: old.id, code: short, days: 22 });
    expect(issuesOf(await change('spring7'))).toEqual([{ path: 'code', code: 'immutable' }]);
    const draft = await saveOffer(campaign(planKey, { status: 'draft' }));
    expect(issuesOf(await change('spring7', draft.id))).toEqual([
      { path: 'code', code: 'invalid_code' },
    ]);
    expect((await change(short, changed.id)).data).toMatchObject({ id: changed.id });
    // It is taken at sign-up until staff end it.
    const found = () =>
      sql('select id from platform_api.trial_offer_resolve($1, $2, null)', [planKey, short]);
    expect(await found()).toEqual([{ id: changed.id }]);
    expect((await call('trials.offers.end', { id: changed.id })).status).toBe(200);
    expect(await found()).toEqual([]);
  });

  it('at most one active plan offer per plan: a second is CONFLICT, an ended one makes room', async () => {
    const planKey = await newPlan();
    const other = await newPlan();
    const input = { scope: 'plan', planKey, days: 10, cardRequired: false };
    const first = await saveOffer(input);
    const second = await call('trials.offers.save', input);
    expect(second.status).toBe(409);
    expect(second.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'plan_offer_exists' } });
    // Another plan, and another scope on the same plan, are not affected.
    await saveOffer({ ...input, planKey: other });
    await saveOffer(campaign(planKey));
    // Editing the one offer is fine; ending it makes room; bringing it back then conflicts.
    expect((await call('trials.offers.save', { ...input, id: first.id, days: 12 })).status).toBe(
      200,
    );
    expect((await call('trials.offers.end', { id: first.id })).status).toBe(200);
    const third = await saveOffer(input);
    const back = await call('trials.offers.save', { ...input, id: first.id, status: 'active' });
    expect(back.status).toBe(409);
    expect(back.data).toMatchObject({ data: { reason: 'plan_offer_exists' } });
    expect(third.status).toBe('active');
  });

  it('two plan offers for one plan saved at the same time: one is made, the other is CONFLICT', async () => {
    const planKey = await newPlan();
    const input = { scope: 'plan', planKey, days: 10, cardRequired: false };
    const answers = await Promise.all([1, 2, 3].map(() => call('trials.offers.save', input)));
    for (const res of answers) if (res.status === 200) offers.push((res.data as TrialOffer).id);
    expect(answers.map((res) => res.status).sort()).toEqual([200, 409, 409]);
    for (const res of answers.filter((r) => r.status === 409)) {
      expect(res.data).toMatchObject({ data: { reason: 'plan_offer_exists' } });
    }
  });

  it('an edit cannot change the scope and never writes uses; omitted columns stay', async () => {
    const planKey = await newPlan();
    const offer = await saveOffer(
      campaign(planKey, { featuresOff: ['ai.chat'], limits: { 'rate.key': 9 } }),
    );
    await sql('update platform.trial_offers set uses = 3 where id = $1::uuid', [offer.id]);
    const edit = await call('trials.offers.save', {
      ...campaign(planKey),
      id: offer.id,
      code: offer.code,
      days: 20,
      uses: 99,
    });
    expect(edit.status, JSON.stringify(edit.data)).toBe(200);
    expect(edit.data).toMatchObject({
      days: 20,
      uses: 3,
      featuresOff: ['ai.chat'],
      limits: { 'rate.key': 9 },
      createdBy: owner.staffId,
    });
    const scope = await call('trials.offers.save', {
      scope: 'plan',
      planKey,
      days: 5,
      cardRequired: false,
      id: offer.id,
    });
    expect(issuesOf(scope)).toEqual([{ path: 'scope', code: 'immutable' }]);
  });

  it('a refusal leaves no offer and no audit row', async () => {
    const planKey = await newPlan();
    const code = testKey('refused');
    const res = await call('trials.offers.save', campaign(planKey, { code, days: 0 }));
    expect(res.status).toBe(422);
    expect(await sql('select 1 from platform.trial_offers where code = $1', [code])).toEqual([]);
  });
});

describe('the guards of a trial (limits against its abuse)', () => {
  /** What the server sets where staff set nothing, written out: a change of it is a decision. */
  const GUARDS = {
    'email.external': 0,
    'ai.tokens_month': 200_000,
    'storage.bytes': 1_073_741_824,
    'rate.key': 60,
  };

  const change = (offer: TrialOffer, over: Record<string, unknown> = {}) =>
    saveOffer(campaign(offer.planKey, { id: offer.id, code: offer.code, ...over }));
  const storedLimits = async (id: string): Promise<unknown> => {
    const [row] = await sql(
      `select limits::text as limits, jsonb_typeof(limits) as kind
         from platform.trial_offers where id = $1::uuid`,
      [id],
    );
    expect((row as { kind: string }).kind).toBe('object');
    return JSON.parse((row as { limits: string }).limits);
  };

  it('the shared defaults are those of the columns in the database', async () => {
    const planKey = await newPlan();
    const id = crypto.randomUUID();
    offers.push(id);
    await sql(
      `insert into platform.trial_offers (id, scope, plan_key, days, card_required, created_by)
       values ($1::uuid, 'plan', $2, 7, false, $3::uuid)`,
      [id, planKey, owner.staffId],
    );
    const [row] = await sql(
      `select limits::text as limits, array_to_json(features_off)::text as off
         from platform.trial_offers where id = $1::uuid`,
      [id],
    );
    const { limits, off } = row as { limits: string; off: string };
    expect({ limits: JSON.parse(limits), featuresOff: JSON.parse(off) }).toEqual(TRIAL_DEFAULTS);
    expect(TRIAL_DEFAULTS).toEqual({ limits: GUARDS, featuresOff: ['domains.custom'] });
  });

  it.each([
    ['none', undefined, GUARDS],
    ['{}', {}, GUARDS],
    ['one that is no guard', { 'records.count': 100 }, { ...GUARDS, 'records.count': 100 }],
    [
      'a lower and a higher guard',
      { 'rate.key': 5, 'email.external': 25 },
      { ...GUARDS, 'rate.key': 5, 'email.external': 25 },
    ],
    ['a guard of 0', { 'ai.tokens_month': 0 }, { ...GUARDS, 'ai.tokens_month': 0 }],
  ] as [string, Record<string, number> | undefined, Record<string, number>][])(
    'a new offer with the limits: %s',
    async (_name, limits, stored) => {
      const offer = await saveOffer(campaign(await newPlan(), { limits }));
      expect(offer.limits).toEqual(stored);
      expect(await storedLimits(offer.id)).toEqual(stored);
    },
  );

  it.each([
    // Left out: the stored ones stay, an explicit value of staff among them.
    ['none', undefined, { ...GUARDS, 'email.external': 25, 'records.count': 100 }],
    ['{}', {}, GUARDS],
    ['one that is no guard', { 'records.count': 7 }, { ...GUARDS, 'records.count': 7 }],
    [
      'a higher guard',
      { 'storage.bytes': 5_000_000_000 },
      { ...GUARDS, 'storage.bytes': 5_000_000_000 },
    ],
  ] as [string, Record<string, number> | undefined, Record<string, number>][])(
    'a change with the limits: %s',
    async (_name, limits, stored) => {
      const offer = await saveOffer(
        campaign(await newPlan(), { limits: { 'email.external': 25, 'records.count': 100 } }),
      );
      const changed = await change(offer, { limits, days: 21 });
      expect(changed.limits).toEqual(stored);
      expect(await storedLimits(changed.id)).toEqual(stored);
    },
  );

  it('an old offer without guards gets them at its next save, as a version; the trials on it keep what they have', async () => {
    const offer = await storedOffer(await newPlan(), { 'rate.key': 500 });
    const tenantId = await newTenant();
    await setTrialEnd(tenantId, 5);
    await setTrialOffer(tenantId, offer.id);
    const limits = async () => (await platformApi('admin').billing_state(tenantId)).trialLimits;
    expect(await limits()).toEqual({ 'rate.key': 500 });
    // Nothing but the guards differs, and that is a difference.
    const saved = await change(offer);
    expect(saved).toMatchObject({ family: offer.id, limits: { ...GUARDS, 'rate.key': 500 } });
    expect(saved.id).not.toBe(offer.id);
    expect(await storedLimits(saved.id)).toEqual({ ...GUARDS, 'rate.key': 500 });
    expect(await limits()).toEqual({ 'rate.key': 500 });
  });

  it('limits that staff set hold in the trial, also those once stored as one JSON string', async () => {
    const own = { 'email.external': 25, 'rate.key': 5 };
    const sound = await saveOffer(campaign(await newPlan(), { limits: own }));
    const tenantId = await newTenant();
    await setTrialEnd(tenantId, 5);
    await setTrialOffer(tenantId, sound.id);
    // As every reader of the server takes them: `applyTrial` mends a string.
    const limits = async () =>
      applyTrial({ features: [], limits: {} }, await platformApi('admin').billing_state(tenantId))
        .limits;
    expect(await limits()).toEqual({ ...GUARDS, ...own });
    // What the save stored before this repair, and before the one JSON encoding (packages/db/src/json-types.ts).
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const offer = await storedOffer(await newPlan(), JSON.stringify(own));
    await setTrialOffer(tenantId, offer.id);
    log.mockClear();
    // The staff page shows such an offer with the limits its trial has, and the fault is logged.
    const listed = (await call('trials.offers.list', { planKey: offer.planKey })).data as {
      offers: TrialOffer[];
    };
    expect(listed.offers[0]?.limits).toEqual({ ...GUARDS, ...own });
    expect(log).toHaveBeenCalledWith(
      `platform.not_a_map ${JSON.stringify({ column: 'trial_offers.limits', row: offer.id })}`,
    );
    const changed = await change(offer, { days: 21 });
    expect(changed.limits).toEqual({ ...GUARDS, ...own });
    expect(await storedLimits(changed.id)).toEqual({ ...GUARDS, ...own });
    expect(await limits()).toEqual({ ...GUARDS, ...own });
    log.mockRestore();
  });

  it('the features off: the default when a new offer leaves them out, an empty list stands', async () => {
    const planKey = await newPlan();
    expect((await saveOffer(campaign(planKey, { limits: {} }))).featuresOff).toEqual([
      'domains.custom',
    ]);
    const none = await saveOffer(campaign(planKey, { featuresOff: [] }));
    expect(none.featuresOff).toEqual([]);
    expect((await change(none)).featuresOff).toEqual([]);
  });

  it('the audit row says what was stored, not only what was sent', async () => {
    const offer = await saveOffer(campaign(await newPlan(), { limits: { 'records.count': 100 } }));
    const changed = await change(offer, { featuresOff: [], limits: { 'email.external': 25 } });
    const rows = [
      ...(await staffAuditRows(owner.staffId, `trial_offer:${offer.id}`)),
      ...(await staffAuditRows(owner.staffId, `trial_offer:${changed.id}`)),
    ];
    expect(rows.map((row) => JSON.parse(row.detail as string).stored)).toEqual([
      { featuresOff: ['domains.custom'], limits: { ...GUARDS, 'records.count': 100 } },
      { featuresOff: [], limits: { ...GUARDS, 'email.external': 25 } },
    ]);
  });
});

describe('trials.offers.list and trials.offers.end', () => {
  it('lists with the filters scope, status and plan', async () => {
    const planKey = await newPlan();
    const a = await saveOffer(campaign(planKey));
    const b = await saveOffer({ scope: 'plan', planKey, days: 5, cardRequired: true });
    await call('trials.offers.end', { id: b.id });
    const list = async (filter: Record<string, unknown>) =>
      (
        (await call('trials.offers.list', { planKey, ...filter })).data as { offers: TrialOffer[] }
      ).offers.map((o) => o.id);
    expect((await list({})).sort()).toEqual([a.id, b.id].sort());
    expect(await list({ scope: 'campaign' })).toEqual([a.id]);
    expect(await list({ status: 'ended' })).toEqual([b.id]);
    expect(await list({ scope: 'plan', status: 'active' })).toEqual([]);
    const all = await call('trials.offers.list', {});
    expect(all.status).toBe(200);
  });

  it('end sets status ended; again changes nothing and raises nothing; unknown is NOT_FOUND', async () => {
    const planKey = await newPlan();
    const offer = await saveOffer(campaign(planKey));
    const ended = await call('trials.offers.end', { id: offer.id });
    // The status is a field of the form, so the version changes with it.
    expect(ended.data).toEqual({ ...offer, status: 'ended', version: expect.any(String) });
    expect((ended.data as TrialOffer).version).not.toBe(offer.version);
    const again = await call('trials.offers.end', { id: offer.id });
    expect(again.status).toBe(200);
    expect(again.data).toEqual(ended.data);
    expect((await call('trials.offers.end', { id: crypto.randomUUID() })).status).toBe(404);
    expect(issuesOf(await call('trials.offers.end', { id: 'x' }))).toEqual([
      { path: 'id', code: 'invalid_id' },
    ]);
    const rows = await staffAuditRows(owner.staffId, `trial_offer:${offer.id}`);
    expect(rows.map((r) => r.action)).toEqual([
      'trials.offers.save',
      'trials.offers.end',
      'trials.offers.end',
    ]);
  });
});

describe('trials.extend', () => {
  const future = (days: number) => new Date(Date.now() + days * DAY).toISOString();
  const extend = (tenantId: string, over: Record<string, unknown> = {}, as = owner) =>
    call(
      'trials.extend',
      { tenantId, until: future(30), reason: 'Waiting for their purchase order', ...over },
      as,
    );

  it('extends a running trial: the end, the override columns, the answer and the audit row', async () => {
    const tenantId = await newTenant();
    await setTrialEnd(tenantId, 5);
    const until = future(20);
    const res = await extend(tenantId, { until, reason: '  Needs more time  ' });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({
      tenantId,
      billing: {
        billingState: 'trialing',
        trialEndsAt: until,
        override: { reason: 'Needs more time', by: owner.staffId, at: expect.any(String) },
      },
    });
    const row = await trialRow(tenantId);
    expect(row.trial_ends_at?.toISOString()).toBe(until);
    expect(row).toMatchObject({ override_reason: 'Needs more time', override_by: owner.staffId });
    expect(row.override_at).toBeInstanceOf(Date);
    const audit = await staffAuditRows(owner.staffId, `tenant:${tenantId}`);
    expect(audit).toHaveLength(1);
    expect(audit[0]?.action).toBe('trials.extend');
    expect(JSON.parse(audit[0]?.detail as string)).toMatchObject({
      reason: 'Needs more time',
      until,
    });
  });

  it('never to an earlier end, nor further than 365 days from now; nothing is written then', async () => {
    const tenantId = await newTenant();
    await setTrialEnd(tenantId, 20);
    const end = (await trialRow(tenantId)).trial_ends_at as Date;
    for (const [until, code] of [
      [future(19), 'before_end'],
      [new Date(end.getTime() - 1).toISOString(), 'before_end'],
      [new Date(Date.now() + 365 * DAY + 60_000).toISOString(), 'too_far'],
      ['9999-12-31T00:00:00.000Z', 'too_far'],
    ] as const) {
      const res = await extend(tenantId, { until });
      expect(issuesOf(res), until).toEqual([{ path: 'until', code }]);
    }
    expect((await trialRow(tenantId)).trial_ends_at).toEqual(end);
    expect(await staffAuditRows(owner.staffId, `tenant:${tenantId}`)).toEqual([]);
    for (const until of [end.toISOString(), future(365)]) {
      expect((await extend(tenantId, { until })).status, until).toBe(200);
    }
  });

  it('keeps the reason of each change in its audit row, whatever is changed later', async () => {
    const tenantId = await newTenant();
    await setTrialEnd(tenantId, 5);
    const reason = `Waiting for their order ${'x'.repeat(400)}`;
    expect((await extend(tenantId, { reason })).status).toBe(200);
    expect((await call('overrides.setStage', { tenantId, graceDays: 20 })).status).toBe(200);
    expect((await trialRow(tenantId)).override_reason).toBeNull();
    const rows = await staffAuditRows(owner.staffId, `tenant:${tenantId}`);
    const kept = rows.find((r) => r.action === 'trials.extend');
    expect(JSON.parse(kept?.detail as string).reason).toBe(reason);
  });

  it('extends a trial that just ended: restricted becomes trialing again', async () => {
    const tenantId = await newTenant();
    await setTrialEnd(tenantId, -2);
    const before = await call('overrides.get', { tenantId });
    expect(before.data).toMatchObject({ billing: { billingState: 'restricted' } });
    const res = await extend(tenantId);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ billing: { billingState: 'trialing' } });
  });

  it('past a stored shut date: that one is cleared and the audit row names it; a later one stays', async () => {
    const until = future(20);
    const [same, early, late] = [until, future(10), future(40)];
    for (const [shut, stays, trialEnd] of [
      [early, false, 5],
      [same, false, 5],
      // Ended, and read-only until that date.
      [early, false, -1],
      [late, true, 5],
    ] as const) {
      const tenantId = await newTenant();
      await setTrialEnd(tenantId, trialEnd);
      await sql(
        `insert into platform.tenant_overrides (tenant_id, shut_until)
         values ($1::uuid, $2::timestamptz)
         on conflict (tenant_id) do update set shut_until = excluded.shut_until`,
        [tenantId, shut],
      );
      const res = await extend(tenantId, { until });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data).toMatchObject({
        billing: { billingState: 'trialing', trialEndsAt: until, shutUntil: stays ? shut : null },
      });
      const [audit] = await staffAuditRows(owner.staffId, `tenant:${tenantId}`);
      const detail = JSON.parse(audit?.detail as string);
      expect(detail.clearedShutUntil).toBe(stays ? undefined : shut);
      expect(detail).toMatchObject({ reason: 'Waiting for their purchase order', until });
      // One second after the new end it is read-only, not closed: the days of the policy count.
      await setTrialEnd(tenantId, -1);
      expect((await call('overrides.get', { tenantId })).data).toMatchObject({
        billing: { billingState: 'restricted' },
      });
    }
  });

  it('refuses a tenant without a card-less trial: none, closed, paid, or paid and ended', async () => {
    const noTrial = await newTenant();
    const closed = await newTenant();
    await setTrialEnd(closed, 5);
    await sql(
      `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
      [closed],
    );
    const paid = await newTenant();
    await setTrialEnd(paid, 5);
    await addSubscription(paid, 'active');
    const ended = await newTenant();
    await setTrialEnd(ended, -3);
    await addSubscription(ended, 'canceled');
    const past = await newTenant();
    await setTrialEnd(past, -60);
    for (const tenantId of [noTrial, closed, paid, ended, past]) {
      const res = await extend(tenantId);
      expect([tenantId, issuesOf(res)]).toEqual([
        tenantId,
        [{ path: 'tenantId', code: 'no_trial' }],
      ]);
    }
    expect(await staffAuditRows(owner.staffId, `tenant:${ended}`)).toEqual([]);
    expect((await trialRow(ended)).trial_ends_at).not.toBeNull();
    expect((await trialRow(paid)).override_reason).toBeNull();
  });

  it('a subscription whose first payment never came does not end the card-less trial', async () => {
    const tenantId = await newTenant();
    await setTrialEnd(tenantId, -1);
    await addSubscription(tenantId, 'incomplete_expired');
    expect((await extend(tenantId)).status).toBe(200);
  });

  it('at once with a changed limit of the same tenant, both noted by the AI meter: neither ends as the victim of a deadlock (T06DR03)', async () => {
    // The meter (migration 0670) notes a tenant that is billed beyond its allowance at each change of
    // its limits and of its trial, under one lock for all tenants that is held to the end of the
    // transaction. So `trials.extend` takes it last. Since every staff change locks the tenant first
    // (src/tenant-lock.ts) the two go one after the other; lock-order.test.ts has a pass beside them.
    const tenantId = await newTenant();
    const planKey = testKey('t6m');
    plans.push(planKey);
    await sql(
      `insert into platform.plans (key, name, limits)
       values ($1, 'Billed beyond', '{"ai.overage": 1, "ai.tokens_month": 100}')`,
      [planKey],
    );
    await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [tenantId, planKey]);
    await setTrialEnd(tenantId, 5);
    await sql('insert into platform.tenant_overrides (tenant_id) values ($1::uuid)', [tenantId]);
    /** The backend that waits for a lock one of `pids` holds, and is none of `not` (at most 10 s). */
    const waitsFor = (pids: number[], not: number[] = []): Promise<number> =>
      withConn('migrator', 'platform', async (c) => {
        for (let i = 0; i < 500; i += 1) {
          const [row] = await c.query<{ pid: number }>(
            `select a.pid from pg_stat_activity a
              where pg_blocking_pids(a.pid) && $1::int4[] and a.pid <> all ($2::int4[]) limit 1`,
            [pids, not],
          );
          if (row) return Number(row.pid);
          await new Promise((r) => setTimeout(r, 20));
        }
        throw new Error('no statement came to wait for the lock');
      });
    const [limit, extended] = await withConn('migrator', 'platform', async (holder) => {
      await holder.query('begin');
      const [me] = await holder.query<{ pid: number }>('select pg_backend_pid() as pid');
      const pid = Number(me?.pid);
      await holder.query(
        'select 1 from platform.tenant_overrides where tenant_id = $1::uuid for update',
        [tenantId],
      );
      // First in the queue for the row: it gets it when the holder ends, and then asks for the meter's lock.
      const limiting = call('overrides.setLimit', { tenantId, key: 'ai.tokens_month', value: 500 });
      const first = await waitsFor([pid]);
      const extending = extend(tenantId);
      await waitsFor([pid, first], [first]);
      await holder.query('commit');
      return Promise.all([limiting, extending]);
    });
    expect(limit.status, JSON.stringify(limit.data)).toBe(200);
    expect(extended.status, JSON.stringify(extended.data)).toBe(200);
    // Both changes are there.
    expect(extended.data).toMatchObject({ billing: { billingState: 'trialing' } });
    const [row] = await sql<{ limits: unknown; override_reason: string | null }>(
      'select limits, override_reason from platform.tenant_overrides where tenant_id = $1::uuid',
      [tenantId],
    );
    expect(row).toEqual({
      limits: { 'ai.tokens_month': 500 },
      override_reason: 'Waiting for their purchase order',
    });
  });

  it('refuses a time that is not in the future, a bad time, and a missing or long reason', async () => {
    const tenantId = await newTenant();
    await setTrialEnd(tenantId, 5);
    expect(issuesOf(await extend(tenantId, { until: future(-1) }))).toEqual([
      { path: 'until', code: 'not_future' },
    ]);
    expect(issuesOf(await extend(tenantId, { until: 'tomorrow' }))).toEqual([
      { path: 'until', code: 'invalid_date' },
    ]);
    expect(issuesOf(await extend(tenantId, { reason: '   ' }))).toEqual([
      { path: 'reason', code: 'required' },
    ]);
    expect(issuesOf(await extend(tenantId, { reason: 'x'.repeat(501) }))).toEqual([
      { path: 'reason', code: 'too_long' },
    ]);
    expect((await extend(tenantId, { reason: 'x'.repeat(500) })).status).toBe(200);
    expect(issuesOf(await extend('not-an-id'))).toEqual([{ path: 'tenantId', code: 'invalid_id' }]);
    expect((await extend(crypto.randomUUID())).status).toBe(404);
  });

  it('and the first save of staff for that customer at the same moment: both are made', async () => {
    const tenantId = await newTenant();
    await setTrialEnd(tenantId, 5);
    await sql('delete from platform.tenant_overrides where tenant_id = $1::uuid', [tenantId]);
    const until = future(20);
    const answers = await withConn('migrator', 'platform', async (c) => {
      // Holds the billing row: the extension stops half-way, and the save begins meanwhile.
      await c.query('begin');
      await c.query('select 1 from platform.tenant_billing where tenant_id = $1::uuid for update', [
        tenantId,
      ]);
      const extended = extend(tenantId, { until });
      await new Promise((go) => setTimeout(go, 400));
      const saved = call('overrides.setGrace', { tenantId, graceDays: 21 });
      await new Promise((go) => setTimeout(go, 400));
      await c.query('commit');
      return Promise.all([extended, saved]);
    });
    expect(answers.map((res) => res.status)).toEqual([200, 200]);
    expect((await call('overrides.get', { tenantId })).data).toMatchObject({
      billing: { trialEndsAt: until, graceDays: 21 },
    });
  });

  it('support holds billing.override, so it may extend (its staff id is stored), but not save or end offers', async () => {
    const tenantId = await newTenant();
    await setTrialEnd(tenantId, 5);
    const planKey = await newPlan();
    expect((await call('trials.offers.save', campaign(planKey), support)).status).toBe(403);
    expect((await call('trials.offers.end', { id: crypto.randomUUID() }, support)).status).toBe(
      403,
    );
    expect((await call('trials.offers.list', {}, support)).status).toBe(200);
    expect(await sql('select 1 from platform.trial_offers where plan_key = $1', [planKey])).toEqual(
      [],
    );
    expect((await extend(tenantId, {}, support)).status).toBe(200);
    expect((await trialRow(tenantId)).override_by).toBe(support.staffId);
    expect(await staffAuditRows(support.staffId, `tenant:${tenantId}`)).toHaveLength(1);
  });
});
