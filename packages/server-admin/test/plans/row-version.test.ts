// The `version` of a plan and of a trial offer, and `expectedVersion` of `plans.save` and
// `trials.offers.save` (TUI08S02, QU08.14 M5): every editable field changes the version, a feature
// switch, a limit, a tenant or a signup's use does not; two writers at once with one version, of
// whom exactly one succeeds; `new` never overwrites a plan; a refused save changes nothing and
// leaves no audit row; and a save without a version overwrites, as before.
// The races are made certain: another connection holds the row until both saves wait for it, so a
// version compared before the lock would let both pass.
import type { Plan, TrialOffer } from '@erp/api-contract-admin';
import type { SqlRunner } from '@erp/db';
import { createTestTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { offerContent, offerVersion, planVersion } from '../../src/row-version.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { removeOffers } from '../trials/support.ts';
import { issuesOf, removeTestRows, sql, testKey } from './support.ts';

const staff = staffApp();
const plans: string[] = [];
const policies: string[] = [];
const offers: string[] = [];
let owner: StaffTestSession;

beforeAll(async () => {
  owner = await signInStaff('owner');
});
afterAll(async () => {
  await removeOffers(offers);
  await removeTestRows(plans, policies);
});

const call = (name: string, input: unknown) => staff.call(name, input, owner.cookie);
type Answer = Awaited<ReturnType<typeof call>>;

const newKey = (): string => {
  const key = testKey('u8v');
  plans.push(key);
  return key;
};
const planInput = (key: string, over: Record<string, unknown> = {}) => ({
  key,
  name: 'Version plan',
  description: { en: 'For tests', nl: 'Voor tests' },
  public: false,
  sort: 50,
  seatMin: 1,
  seatMax: 10,
  billingPolicy: null,
  status: 'active',
  ...over,
});
const savePlan = async (input: Record<string, unknown>): Promise<Plan> => {
  const res = await call('plans.save', input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Plan;
};
const getPlan = async (key: string): Promise<Plan> => {
  const res = await call('plans.get', { key });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Plan;
};

/** The input that edits `offer` and changes nothing. */
const offerInput = (offer: TrialOffer, over: Record<string, unknown> = {}) => ({
  id: offer.id,
  scope: offer.scope,
  code: offer.code,
  planKey: offer.planKey,
  email: offer.email,
  days: offer.days,
  cardRequired: offer.cardRequired,
  featuresOff: offer.featuresOff,
  limits: offer.limits,
  maxUses: offer.maxUses,
  validUntil: offer.validUntil,
  status: offer.status,
  nextFamily: offer.nextFamily,
  perPerson: offer.perPerson,
  title: offer.title,
  description: offer.description,
  ...over,
});
const saveOffer = async (input: Record<string, unknown>): Promise<TrialOffer> => {
  const res = await call('trials.offers.save', input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  const offer = res.data as TrialOffer;
  if (!offers.includes(offer.id)) offers.push(offer.id);
  return offer;
};
const newOffer = async (over: Record<string, unknown> = {}): Promise<TrialOffer> => {
  const plan = await savePlan(planInput(newKey()));
  return saveOffer({
    scope: 'campaign',
    code: testKey('u8v'),
    planKey: plan.key,
    days: 14,
    cardRequired: false,
    ...over,
  });
};
/** The version of the offer that is offered now. */
const getOffer = async (offer: TrialOffer): Promise<TrialOffer> => {
  const res = await call('trials.offers.list', { planKey: offer.planKey });
  const found = (res.data as { offers: TrialOffer[] }).offers.find(
    (o) => o.family === offer.family && o.offered,
  );
  expect(found).toBeDefined();
  return found as TrialOffer;
};

const expectConflict = (res: Answer | undefined, reason: string): void => {
  expect(res?.status, JSON.stringify(res?.data)).toBe(409);
  expect(res?.data).toMatchObject({ code: 'CONFLICT', data: { reason } });
};
/**
 * The audited actions on `target` (`plan:<key>`, `trial_offer:<id>`), also of a row the app wrote
 * itself: that one has another target (or none) and names the key or the id in its input only.
 */
const audits = async (target: string): Promise<unknown[]> => {
  const rows = await sql(
    `select action from platform.staff_audit
      where staff_id = $1::uuid
        and (target = $2 or detail -> 'input' ->> 'key' = $3 or detail -> 'input' ->> 'id' = $3)
      order by at, id`,
    [owner.staffId, target, target.slice(target.indexOf(':') + 1)],
  );
  return rows.map((row) => row.action);
};

/**
 * Runs `saves` while another connection holds what `hold` locked, lets go of it only once every
 * save waits for it (behind the holder or behind each other), and answers with their results.
 */
function racing(
  hold: (c: SqlRunner) => Promise<unknown>,
  saves: (() => Promise<Answer>)[],
): Promise<Answer[]> {
  return withConn('migrator', 'platform', (holder) =>
    // The look at who waits has a connection of its own: inside the holder's transaction
    // `pg_stat_activity` keeps showing the connections of the first look.
    withConn('migrator', 'platform', async (watcher) => {
      const [held] = await holder.query<{ pid: number }>('select pg_backend_pid() as pid');
      const waiting = async (): Promise<number | undefined> => {
        const [row] = await watcher.query<{ n: number }>(
          `with recursive waiting(pid) as (
             select $1::int
             union
             select a.pid from pg_stat_activity a, waiting w
              where a.datname = current_database() and w.pid = any(pg_blocking_pids(a.pid)))
           select count(*)::int - 1 as n from waiting`,
          [held?.pid],
        );
        return row?.n;
      };
      await holder.query('begin');
      await hold(holder);
      const running = Promise.all(saves.map((save) => save()));
      try {
        await expect.poll(waiting, { timeout: 4_000, interval: 20 }).toBe(saves.length);
      } finally {
        await holder.query('commit');
        await running.catch(() => undefined);
      }
      return running;
    }),
  );
}

describe('the version of a plan', () => {
  it('is the same in the answer of save, get and list, and a save that changes nothing keeps it', async () => {
    const plan = await savePlan(planInput(newKey()));
    expect(plan.version).toMatch(/^[0-9a-f]{16}$/);
    expect((await getPlan(plan.key)).version).toBe(plan.version);
    const list = (await call('plans.list', undefined)).data as { plans: Plan[] };
    expect(list.plans.find((p) => p.key === plan.key)?.version).toBe(plan.version);
    const same = await savePlan(
      planInput(plan.key, { description: { nl: 'Voor tests', en: 'For tests' } }),
    );
    expect(same.version).toBe(plan.version);
  });

  it('every editable field changes it, each to a version of its own', async () => {
    const plan = await savePlan(planInput(newKey()));
    const edits: Record<string, unknown>[] = [
      { name: 'Other name' },
      { description: { en: 'For tests' } },
      { public: true },
      { sort: 51 },
      { seatMin: 2 },
      { seatMax: null },
      { billingPolicy: 'default' },
      { status: 'retired' },
    ];
    const seen = new Set([plan.version]);
    for (const over of edits) {
      const { version } = await savePlan(planInput(plan.key, over));
      expect(seen.has(version), JSON.stringify(over)).toBe(false);
      seen.add(version);
    }
    // Put back, it is the plan the first form was loaded with.
    expect((await savePlan(planInput(plan.key))).version).toBe(plan.version);
  });

  it('a feature switch, a limit and a tenant on the plan leave it as it is', async () => {
    const plan = await savePlan(planInput(newKey()));
    const on = await call('plans.setFeature', { key: plan.key, feature: 'core', on: true });
    expect(on.data).toMatchObject({ features: ['core'], version: plan.version });
    const limited = await call('plans.setLimit', { key: plan.key, limitKey: 'projects', value: 4 });
    expect(limited.data).toMatchObject({ limits: { projects: 4 }, version: plan.version });
    await createTestTenant({ planKey: plan.key });
    expect(await getPlan(plan.key)).toMatchObject({ tenantCount: 1, version: plan.version });
    // So a form loaded before them still saves, and keeps them.
    expect(
      await savePlan(planInput(plan.key, { name: 'Saved', expectedVersion: plan.version })),
    ).toMatchObject({ name: 'Saved', features: ['core'], limits: { projects: 4 } });
  });

  it('ignores fields outside the form', () => {
    const form = {
      name: 'n',
      description: {},
      public: true,
      sort: 1,
      seatMin: 1,
      seatMax: null,
      billingPolicy: null,
      status: 'active' as const,
    };
    expect(planVersion({ ...form, features: ['core'], tenantCount: 3 } as typeof form)).toBe(
      planVersion(form),
    );
  });
});

describe('plans.save with expectedVersion', () => {
  it('saves with the version the plan was read with and refuses the one before it as stale', async () => {
    const plan = await savePlan(planInput(newKey(), { expectedVersion: 'new' }));
    const edited = await savePlan(
      planInput(plan.key, { name: 'First', expectedVersion: plan.version }),
    );
    expect(edited.version).not.toBe(plan.version);
    for (const expectedVersion of [plan.version, '', 'not a version']) {
      expectConflict(
        await call('plans.save', planInput(plan.key, { name: 'Second', expectedVersion })),
        'stale',
      );
    }
    expect(await getPlan(plan.key)).toEqual(edited);
    expect(await audits(`plan:${plan.key}`)).toEqual(['plans.save', 'plans.save']);
    // The answer of a save carries the version for the next one.
    expect(
      (await savePlan(planInput(plan.key, { name: 'Third', expectedVersion: edited.version })))
        .name,
    ).toBe('Third');
  });

  it('two saves at once with the same version: exactly one succeeds', async () => {
    const plan = await savePlan(planInput(newKey()));
    const names = ['Writer one', 'Writer two'];
    const answers = await racing(
      (c) => c.query('select 1 from platform.plans where key = $1 for update', [plan.key]),
      names.map(
        (name) => () =>
          call('plans.save', planInput(plan.key, { name, expectedVersion: plan.version })),
      ),
    );
    expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
    expectConflict(
      answers.find((res) => res.status === 409),
      'stale',
    );
    const won = answers.findIndex((res) => res.status === 200);
    expect(answers[won]?.data).toMatchObject({ name: names[won] });
    expect(await getPlan(plan.key)).toEqual(answers[won]?.data);
    expect(await audits(`plan:${plan.key}`)).toEqual(['plans.save', 'plans.save']);
  });

  it("'new' with a key that exists changes nothing, also when the plan is to be retired", async () => {
    const plan = await savePlan(planInput(newKey()));
    await createTestTenant({ planKey: plan.key });
    const before = await getPlan(plan.key);
    for (const status of ['active', 'retired']) {
      expectConflict(
        await call(
          'plans.save',
          planInput(plan.key, { name: 'Overwritten', status, expectedVersion: 'new' }),
        ),
        'plan_exists',
      );
    }
    expect(await getPlan(plan.key)).toEqual(before);
    expect(await audits(`plan:${plan.key}`)).toEqual(['plans.save']);
  });

  it("two 'new' plans with one key at once: one is made, the other is plan_exists", async () => {
    const key = newKey();
    const names = ['Maker one', 'Maker two'];
    const answers = await Promise.all(
      names.map((name) => call('plans.save', planInput(key, { name, expectedVersion: 'new' }))),
    );
    expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
    expectConflict(
      answers.find((res) => res.status === 409),
      'plan_exists',
    );
    expect(await getPlan(key)).toEqual(answers.find((res) => res.status === 200)?.data);
    expect(await audits(`plan:${key}`)).toEqual(['plans.save']);
  });

  it("'new' waits for a plan of the same key that is not committed yet, and leaves it alone", async () => {
    const key = newKey();
    const [res] = await racing(
      (c) => c.query('insert into platform.plans (key, name) values ($1, $2)', [key, 'Theirs']),
      [() => call('plans.save', planInput(key, { expectedVersion: 'new' }))],
    );
    expectConflict(res, 'plan_exists');
    expect((await getPlan(key)).name).toBe('Theirs');
    expect(await audits(`plan:${key}`)).toEqual([]);
  });

  it('a version of a plan that does not exist is unknown_plan and makes none', async () => {
    const key = newKey();
    const res = await call('plans.save', planInput(key, { expectedVersion: '0123456789abcdef' }));
    expect(issuesOf(res)).toEqual([{ path: 'key', code: 'unknown_plan' }]);
    expect(await sql('select 1 from platform.plans where key = $1', [key])).toEqual([]);
    expect(await audits(`plan:${key}`)).toEqual([]);
  });

  it('without it a save makes and overwrites, as before', async () => {
    const plan = await savePlan(planInput(newKey()));
    await savePlan(planInput(plan.key, { name: 'Theirs' }));
    expect(await savePlan(planInput(plan.key, { name: 'Mine' }))).toMatchObject({ name: 'Mine' });
  });
});

describe('the version of an offer', () => {
  it('is the same in the answer of save and list, and an edit that changes nothing keeps it', async () => {
    const offer = await newOffer({ validUntil: '2099-01-01T00:00:00Z', maxUses: 5 });
    expect(offer.version).toMatch(/^[0-9a-f]{16}$/);
    expect(await getOffer(offer)).toEqual(offer);
    expect((await saveOffer(offerInput(offer))).version).toBe(offer.version);
  });

  it('every editable field changes it, each to a version of its own', async () => {
    // A draft: every field of it can be edited in place, back and forth.
    const offer = await newOffer({ status: 'draft' });
    const other = await savePlan(planInput(newKey()));
    const next = await newOffer();
    const edits: Record<string, unknown>[] = [
      { scope: 'plan', code: null },
      { code: testKey('u8v') },
      { planKey: other.key },
      { days: 15 },
      { cardRequired: true },
      { featuresOff: [] },
      { limits: { projects: 2 } },
      { nextFamily: next.family },
      { perPerson: 2 },
      { title: { en: 'Try it' } },
      { description: { en: 'Try it' } },
      { maxUses: 7 },
      { validUntil: '2099-01-01T00:00:00Z' },
    ];
    const seen = new Set([offer.version]);
    const edit = async (over: Record<string, unknown>) => {
      const { id, version } = await saveOffer(offerInput(offer, over));
      expect(id).toBe(offer.id);
      expect(seen.has(version), JSON.stringify(over)).toBe(false);
      seen.add(version);
    };
    for (const over of edits) await edit(over);
    expect((await saveOffer(offerInput(offer))).version).toBe(offer.version);
    // The status last: what was published or ended is no draft again.
    await edit({ status: 'active' });
    await edit({ status: 'ended' });

    // Only a prospect offer has an address.
    const prospect = await saveOffer({
      scope: 'prospect',
      email: `${testKey('a')}@example.test`,
      planKey: other.key,
      days: 14,
      cardRequired: false,
      status: 'draft',
    });
    const moved = await saveOffer(offerInput(prospect, { email: `${testKey('b')}@example.test` }));
    expect(moved.version).not.toBe(prospect.version);
  });

  it('a use by a signup leaves it as it is, so an open form still saves', async () => {
    const offer = await newOffer({ maxUses: 5 });
    await sql('update platform.trial_offers set uses = uses + 1 where id = $1::uuid', [offer.id]);
    expect(await getOffer(offer)).toEqual({ ...offer, uses: 1 });
    expect(
      await saveOffer(offerInput(offer, { days: 20, expectedVersion: offer.version })),
    ).toMatchObject({ days: 20, uses: 1 });
  });

  it('ignores the order of the features, the limits, the kinds and the languages', () => {
    const form = {
      scope: 'campaign' as const,
      code: 'abcd',
      planKey: 'p',
      email: null,
      days: 1,
      cardRequired: false,
      featuresOff: ['ai.chat', 'domains.custom'],
      limits: { a: 1, b: 2 },
      maxUses: null,
      validUntil: null,
      status: 'active' as const,
      recordTypes: ['note', 'task'],
      title: { de: 'A', en: 'B' },
      description: { de: 'C', en: 'D' },
    };
    const turned = {
      ...form,
      featuresOff: ['domains.custom', 'ai.chat'],
      limits: { b: 2, a: 1 },
      recordTypes: ['task', 'note'],
      title: { en: 'B', de: 'A' },
      description: { en: 'D', de: 'C' },
    };
    expect(offerVersion(turned)).toBe(offerVersion(form));
    expect(offerContent(turned)).toEqual(offerContent(form));
    expect(offerVersion({ ...form, recordTypes: ['note'] })).not.toBe(offerVersion(form));
    // A field that is left out is what it stands for.
    const { recordTypes, title, description, ...bare } = form;
    const nothing = { recordTypes: null, title: null, description: null, nextFamily: null };
    expect(offerVersion({ ...bare, ...nothing, perPerson: 1 })).toBe(offerVersion(bare));
  });
});

describe('trials.offers.save with expectedVersion', () => {
  it('saves with the version the offer was read with and refuses the one before it as stale', async () => {
    const offer = await newOffer();
    const edited = await saveOffer(offerInput(offer, { days: 20, expectedVersion: offer.version }));
    for (const expectedVersion of [offer.version, '', 'new']) {
      expectConflict(
        await call('trials.offers.save', offerInput(offer, { days: 30, expectedVersion })),
        'stale',
      );
    }
    expect(await getOffer(offer)).toEqual(edited);
    expect(await audits(`trial_offer:${offer.id}`)).toEqual([
      'trials.offers.save',
      'trials.offers.save',
    ]);
    // An offer ended meanwhile is not brought back by a form opened before that.
    expect((await call('trials.offers.end', { id: offer.id })).status).toBe(200);
    expectConflict(
      await call('trials.offers.save', offerInput(edited, { expectedVersion: edited.version })),
      'stale',
    );
    expect((await getOffer(offer)).status).toBe('ended');
  });

  it('two saves at once with the same version: exactly one succeeds', async () => {
    const offer = await newOffer();
    const days = [21, 28];
    const answers = await racing(
      (c) =>
        c.query('select 1 from platform.trial_offers where id = $1::uuid for update', [offer.id]),
      days.map(
        (n) => () =>
          call(
            'trials.offers.save',
            offerInput(offer, { days: n, expectedVersion: offer.version }),
          ),
      ),
    );
    expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
    expectConflict(
      answers.find((res) => res.status === 409),
      'stale',
    );
    const won = answers.findIndex((res) => res.status === 200);
    expect(answers[won]?.data).toMatchObject({ days: days[won] });
    expect(await getOffer(offer)).toEqual(answers[won]?.data);
    expect(await audits(`trial_offer:${offer.id}`)).toEqual([
      'trials.offers.save',
      'trials.offers.save',
    ]);
  });

  it('a new offer has no version: one that is sent without an id is refused and makes no offer', async () => {
    const plan = await savePlan(planInput(newKey()));
    const code = testKey('u8v');
    const res = await call('trials.offers.save', {
      scope: 'campaign',
      code,
      planKey: plan.key,
      days: 14,
      cardRequired: false,
      expectedVersion: 'new',
    });
    expect(issuesOf(res)).toEqual([{ path: 'expectedVersion', code: 'not_allowed' }]);
    expect(await sql('select 1 from platform.trial_offers where code = $1', [code])).toEqual([]);
  });

  it('without it an edit overwrites, as before', async () => {
    const offer = await newOffer();
    await saveOffer(offerInput(offer, { days: 20 }));
    expect(await saveOffer(offerInput(offer, { days: 30 }))).toMatchObject({ days: 30 });
  });
});
