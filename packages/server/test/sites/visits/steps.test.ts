// What becomes of somebody after the website (step TWS3S10, packages/server/src/sites/visits/steps.ts;
// autobuild/SPEC.md Q45.315): each kind, the same told of twice and at once, steps before their signup,
// signups without a website, somebody else's visitor or website, what is refused, and what a
// withdrawal leaves. The real visitors of this track, in tenants of this file only.
import { OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { takeBack } from '../../../src/sites/consent/back.ts';
import {
  recordSiteOutcome,
  registerSites,
  type SiteStep,
  type SiteStepKind,
} from '../../../src/sites/index.ts';
import { keepingSite } from '../consent/answers-support.ts';
import { busyVisitor, leftOf, NOTHING, placesOf } from '../consent/back-support.ts';
import { addVisit, addVisitor, dropVisitor } from '../consent/support.ts';
import { inChange, outcome, tracesOf } from '../seams-support.ts';
import { type Online, SITES } from '../serve-support.ts';
import { rowsOf } from '../store-support.ts';
import { makeSite, removeSiteNames } from '../support.ts';
import { visitsIn } from './fold-support.ts';
import { PAID, paymentOf, record, stepOf, stepsIn } from './steps-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

let site: Online;
const sites: Online[] = [];
const newSite = async () => {
  const made = await keepingSite();
  sites.push(made);
  return made;
};
beforeAll(() => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  registerSites();
});
beforeEach(async () => {
  site = await newSite();
});
afterAll(async () => {
  await removeSiteNames();
  for (const { t } of sites) await purgeTenant(t.tenantId);
});

const OTHERS: readonly SiteStepKind[] = ['first_use', 'payment', 'renewal', 'cancelled'];
const NOWHERE = { site_id: null, visitor_id: null, visit_id: null, version_id: null };
const later = (kind: SiteStepKind, subjectId: string, over: Partial<SiteStep> = {}) =>
  paymentOf(subjectId, {
    kind,
    amount: kind === 'payment' || kind === 'renewal' ? PAID : null,
    ...over,
  });
/** A visitor with the visits of 30 and 31 December and the newest of them. */
const known = async (at = site) => {
  const { id } = await addVisitor(at.t, at.siteId);
  await addVisit(at.t, at.siteId, id, '2026-12-30T10:00:00Z', null);
  await addVisit(at.t, at.siteId, id, '2026-12-31T10:00:00Z', null);
  const visits = (await visitsIn(at)).filter((v) => v.visitor_id === id);
  const [first, second] = visits;
  if (!first || !second) throw new Error('no visits');
  return { id, first, second };
};
const signupOf = (visitorId: string | null, over: Partial<SiteStep> = {}) =>
  stepOf({ siteId: site.siteId, visitorId, ...over });
const outcomes = async () =>
  Object.fromEntries((await visitsIn(site)).map((v) => [v.id, v.outcome]));
const eventsIn = async () =>
  (
    await rowsOf<{ payload: unknown }>(
      site.t,
      `select o.payload from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.topic = 'site.step.recorded' order by o.id`,
      [site.t.tenantId],
    )
  ).map(({ payload }) => payload);

describe('each kind', () => {
  it('a signup names the visitor, the newest visit until then and its version', async () => {
    const { id, first, second } = await known();
    await addVisit(site.t, site.siteId, id, '2026-12-31T12:00:00.001Z', null);
    const now = signupOf(id, { at: '2026-12-31T12:00:00.000Z' });
    const before = signupOf(id, { at: '2026-12-31T09:59:59.999Z' });
    const never = signupOf(id, { at: '2026-12-01T00:00:00Z' });
    const made = [];
    for (const step of [now, before, never]) made.push(await record(site.t, step));
    expect(made.map(({ state }) => state)).toEqual(['recorded', 'recorded', 'recorded']);
    const from = { kind: 'signup', site_id: site.siteId, visitor_id: id };
    expect(await stepsIn(site.t)).toEqual([
      expect.objectContaining({
        ...from,
        id: made[0]?.id,
        source_id: now.sourceId,
        subject_id: now.subjectId,
        at: new Date(now.at),
        visit_id: second.id,
        version_id: second.version_id,
        amount_minor: null,
        currency: null,
      }),
      expect.objectContaining({ ...from, visit_id: first.id, version_id: first.version_id }),
      expect.objectContaining({ ...from, visit_id: null, version_id: null }),
    ]);
    expect(Object.values(await outcomes())).toEqual(['signup', 'signup', null]);
    expect(await eventsIn()).toEqual(made.map(({ id: stepId }) => ({ id: stepId })));
  });

  it.each(OTHERS)('%s has the origin of its signup, in any order of time', async (kind) => {
    const { id, second } = await known();
    const signup = signupOf(id);
    await record(site.t, signup);
    // A newer visit, and a step that is older than the signup: both change nothing.
    await addVisit(site.t, site.siteId, id, '2027-01-05T10:00:00Z', null);
    for (const at of ['2027-02-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z']) {
      const step = later(kind, signup.subjectId, { at });
      const made = await record(site.t, step);
      const row = (await stepsIn(site.t)).find((r) => r.id === made.id);
      const paid = step.amount !== null;
      expect(row).toMatchObject({
        kind,
        source_id: step.sourceId,
        subject_id: signup.subjectId,
        site_id: site.siteId,
        visitor_id: id,
        visit_id: second.id,
        version_id: second.version_id,
        at: new Date(at),
        amount_minor: paid ? '49900' : null,
        currency: paid ? 'SEK' : null,
      });
    }
    expect((await outcomes())[second.id]).toBe('signup');
  });

  it('a visit without an outcome gets the kind of a later step; one it has stays', async () => {
    const { id, second } = await known();
    const signup = signupOf(id);
    await record(site.t, signup);
    const set = (value: string | null) =>
      inChange(site.t, (tx) =>
        tx.query(
          'update tenant.site_visits set outcome = $3 where tenant_id = $1::uuid and id = $2::uuid',
          [tx.tenantId, second.id, value],
        ),
      );
    for (const [was, kind, is] of [
      ['lead', 'payment', 'lead'],
      [null, 'renewal', 'renewal'],
      [null, 'cancelled', 'cancelled'],
      [null, 'first_use', 'first_use'],
    ] as const) {
      await set(was);
      await record(site.t, later(kind, signup.subjectId));
      expect((await outcomes())[second.id]).toBe(is);
    }
  });

  it('an outcome before the step whose job has not run yet is what the visit led to first', async () => {
    const day = Date.parse('2026-12-31T10:00:00Z');
    // The visit of `known` has one moment; the step comes 20 minutes after it.
    for (const [minutes, is] of [
      [-1, 'signup'],
      [0, 'booking'],
      [20, 'booking'],
      [21, 'signup'],
    ] as const) {
      const { id, second } = await known();
      const stranger = await known();
      for (const [visitorId, after] of [
        [id, minutes],
        [stranger.id, 1],
      ] as const) {
        const over = { visitorId, consent: 'granted', kind: 'booking', via: 'booking' } as const;
        const at = new Date(day + after * 60_000).toISOString();
        await inChange(site.t, (tx) => recordSiteOutcome(tx, outcome(site, { ...over, at })));
      }
      await record(site.t, signupOf(id, { at: new Date(day + 20 * 60_000).toISOString() }));
      const now = await outcomes();
      expect([now[second.id], now[stranger.second.id]], `${minutes}`).toEqual([is, null]);
    }
    // An hour later it is no outcome of that visit, though the signup names it.
    const { id, second } = await known();
    const over = { visitorId: id, consent: 'granted', at: '2026-12-31T11:00:00Z' } as const;
    await inChange(site.t, (tx) => recordSiteOutcome(tx, outcome(site, over)));
    await record(site.t, signupOf(id));
    expect((await outcomes())[second.id]).toBe('signup');
  });

  it('takes the largest amount, none of a payment, and nought', async () => {
    const signup = stepOf();
    await record(site.t, signup);
    for (const amount of [
      { minor: Number.MAX_SAFE_INTEGER, currency: 'SEK' },
      { minor: 0, currency: 'USD' },
      null,
    ]) {
      await record(site.t, paymentOf(signup.subjectId, { amount }));
    }
    const rows = (await stepsIn(site.t)).slice(1).map((r) => [r.amount_minor, r.currency]);
    expect(rows).toEqual([
      ['9007199254740991', 'SEK'],
      ['0', 'USD'],
      [null, null],
    ]);
  });
});

describe('once', () => {
  it('the same twice, and five times at once, is one row and one event', async () => {
    const { id } = await known();
    const signup = signupOf(id);
    const { subjectId } = signup;
    for (const step of [signup, ...OTHERS.map((kind) => later(kind, subjectId))]) {
      const ended = await Promise.all(
        Array.from({ length: 5 }, () => record(site.t, { ...step, amount: step.amount })),
      );
      expect(ended.map(({ state }) => state).sort()).toEqual([
        'recorded',
        ...Array.from({ length: 4 }, () => 'repeated'),
      ]);
      expect(new Set(ended.map((one) => one.id)).size).toBe(1);
      // Other words with the same source write nothing over.
      const again = { ...step, at: '2027-06-01T00:00:00.000Z' };
      expect(await record(site.t, again)).toEqual({ state: 'repeated', id: ended[0]?.id });
    }
    const rows = await stepsIn(site.t);
    expect(rows.map(({ kind }) => kind)).toEqual(['signup', ...OTHERS]);
    expect(rows.map(({ at }) => at.getUTCMonth())).not.toContain(5);
    expect(await eventsIn()).toHaveLength(5);
  });

  it('one source may be of two kinds, and a subject may pay as often as it does', async () => {
    const signup = stepOf();
    await record(site.t, signup);
    const payment = paymentOf(signup.subjectId, { sourceId: signup.sourceId });
    for (const step of [payment, { ...payment, kind: 'renewal' as const }]) {
      expect(await record(site.t, step)).toMatchObject({ state: 'recorded' });
    }
    expect(await record(site.t, paymentOf(signup.subjectId))).toMatchObject({ state: 'recorded' });
    expect(await stepsIn(site.t)).toHaveLength(4);
  });

  it('one signup a subject, also of two sources at once by two visitors', async () => {
    const people = [await known(), await known()];
    const subjectId = newId();
    for (let round = 0; round < 5; round += 1) {
      const subject = round === 0 ? subjectId : newId();
      const ended = await Promise.all(
        people.map(({ id }) => record(site.t, signupOf(id, { subjectId: subject }))),
      );
      expect(ended.map(({ state }) => state).sort()).toEqual(['recorded', 'repeated']);
      expect(ended[0]?.id).toBe(ended[1]?.id);
      expect(await stepsIn(site.t, subject)).toHaveLength(1);
    }
    // Written in capitals it is the same id.
    const again = signupOf(null, { subjectId: subjectId.toUpperCase() });
    expect(await record(site.t, again)).toMatchObject({ state: 'repeated' });
  });
});

describe('the signup', () => {
  it.each(OTHERS)(
    '%s before it is refused with its word, and recorded when it comes again',
    async (kind) => {
      const { id, second } = await known();
      const signup = signupOf(id);
      const step = later(kind, signup.subjectId);
      for (let i = 0; i < 2; i += 1) {
        expect(await record(site.t, step)).toEqual({ state: 'signup_missing', id: null });
      }
      expect([await stepsIn(site.t), await eventsIn()]).toEqual([[], []]);
      expect((await outcomes())[second.id]).toBeNull();
      await record(site.t, signup);
      expect(await record(site.t, step)).toMatchObject({ state: 'recorded' });
      expect(await record(site.t, step)).toMatchObject({ state: 'repeated' });
      expect(await stepsIn(site.t)).toMatchObject([
        { kind: 'signup' },
        { kind, visitor_id: id, visit_id: second.id },
      ]);
    },
  );

  it('by no website is recorded, and so are its payments, without an origin', async () => {
    const stranger = await known();
    for (const over of [{}, { siteId: null, visitorId: null }, { visitorId: stranger.id }]) {
      const signup = stepOf(over);
      expect(await record(site.t, signup)).toMatchObject({ state: 'recorded' });
      for (const kind of OTHERS) {
        const step = later(kind, signup.subjectId);
        expect(await record(site.t, step)).toMatchObject({ state: 'recorded' });
      }
      const rows = await stepsIn(site.t, signup.subjectId);
      expect(rows).toHaveLength(5);
      for (const row of rows) expect(row).toMatchObject(NOWHERE);
    }
    expect(Object.values(await outcomes())).toEqual([null, null]);
  });

  it('by a website and by nobody it knows has the site alone', async () => {
    const signup = signupOf(null);
    await record(site.t, signup);
    await record(site.t, paymentOf(signup.subjectId));
    for (const row of await stepsIn(site.t)) {
      expect(row).toMatchObject({ ...NOWHERE, site_id: site.siteId });
    }
  });

  it("with the visitor of another site or company, or one who is gone, is nobody's", async () => {
    const sister = await makeSite(site.t);
    const ofSister = (await addVisitor(site.t, sister.siteId)).id;
    const abroad = await newSite();
    const { id: ofOther } = await known(abroad);
    const gone = await known();
    await dropVisitor(site.t, gone.id);
    for (const visitorId of [ofSister, ofOther, gone.id, newId()]) {
      const signup = signupOf(visitorId);
      await record(site.t, signup);
      await record(site.t, paymentOf(signup.subjectId));
      for (const row of await stepsIn(site.t, signup.subjectId)) {
        expect(row).toMatchObject({ ...NOWHERE, site_id: site.siteId });
      }
    }
    expect((await visitsIn(abroad)).map(({ outcome }) => outcome)).toEqual([null, null]);
    expect(await placesOf(site, ofOther)).toEqual([]);
  });
});

describe('what is refused', () => {
  const wrong: [string, object, string][] = [
    ['kind', { kind: 'refund-secret' }, 'refund-secret'],
    ['kind', { kind: undefined }, 'undefined'],
    ['sourceId', { sourceId: 'secret-1' }, 'secret-1'],
    ['subjectId', { subjectId: 'anna@example.test' }, 'anna'],
    ['subjectId', { subjectId: null }, 'null'],
    ['at', { at: 'secret day' }, 'secret'],
    ['at', { at: '+012345-01-01T00:00:00Z' }, '012345'],
    ['at', { at: '0000-01-01T00:00:00Z' }, '0000'],
    ['at', { at: 1_798_761_600_000 }, '1798761600000'],
    ['amount', { amount: PAID }, '49900'],
    ['amount', { amount: undefined }, 'undefined'],
    ['amount', { kind: 'first_use', amount: PAID }, '49900'],
    ['amount', { kind: 'cancelled', amount: PAID }, '49900'],
    ['amount', { kind: 'payment', amount: 49_900 }, '49900'],
    ['amount.minor', { kind: 'payment', amount: { ...PAID, minor: 498.99 } }, '498'],
    ['amount.minor', { kind: 'payment', amount: { ...PAID, minor: -4_711 } }, '4711'],
    ['amount.minor', { kind: 'renewal', amount: { ...PAID, minor: '4711' } }, '4711'],
    ['amount.minor', { kind: 'renewal', amount: { ...PAID, minor: 2 ** 60 } }, '11529'],
    ['amount.currency', { kind: 'payment', amount: { ...PAID, currency: 'sek' } }, 'sek'],
    ['siteId', { siteId: 'secret-site' }, 'secret-site'],
    ['siteId', { siteId: '00000000-0000-4000-8000-00000000abcd' }, 'abcd'],
    ['siteId', { kind: 'payment', siteId: '00000000-0000-4000-8000-00000000abcd' }, 'abcd'],
    ['visitorId', { visitorId: 'secret-visitor' }, 'secret-visitor'],
    ['visitorId', { kind: 'renewal', visitorId: '00000000-0000-4000-8000-00000000abcd' }, 'abcd'],
  ];
  it.each(wrong)('%s of %j is a TypeError that does not say it', async (field, over, value) => {
    const signup = stepOf();
    await record(site.t, signup);
    const step = { ...stepOf({ subjectId: signup.subjectId }), ...over } as SiteStep;
    if (!('subjectId' in over) && step.kind === 'signup') step.subjectId = newId();
    const error = await record(site.t, step).then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(TypeError);
    const { message } = error as TypeError;
    expect(message.split(' ').slice(0, 3)).toEqual(['site', 'step:', field]);
    expect(message).not.toContain(value);
    expect(await stepsIn(site.t)).toHaveLength(1);
  });

  it('the website of another company, which then has nothing of it', async () => {
    const abroad = await newSite();
    const step = signupOf(null, { siteId: abroad.siteId });
    await expect(record(site.t, step)).rejects.toThrow('site step: siteId is no website');
    expect([await stepsIn(site.t), await stepsIn(abroad.t)]).toEqual([[], []]);
  });
});

describe('taken back', () => {
  const back = (visitorId: string, all: boolean) =>
    inChange(site.t, (tx) => takeBack(tx, { siteId: site.siteId, visitorId, all }));

  it('everything: visitor and visit are emptied, the rest stays, and later steps have neither', async () => {
    const [who, other] = [await busyVisitor(site), await busyVisitor(site)];
    const signups = [signupOf(who.id), signupOf(other.id)] as const;
    for (const signup of signups) {
      await record(site.t, signup);
      await record(site.t, paymentOf(signup.subjectId));
    }
    // The search of S06 finds the steps without being told of them.
    expect(await placesOf(site, who.id)).toContain('site_steps.visitor_id');
    const [mine, theirs] = [
      await stepsIn(site.t, signups[0].subjectId),
      await stepsIn(site.t, signups[1].subjectId),
    ];
    const visitId = mine[0]?.visit_id ?? '';
    expect(await placesOf(site, visitId)).toEqual(['site_steps.visit_id', 'site_visits.id']);

    expect(await back(who.id, true)).toBe(true);
    expect(await leftOf(site, who.id)).toMatchObject({ places: NOTHING.places });
    expect(await placesOf(site, visitId)).toEqual([]);
    expect(await stepsIn(site.t, signups[0].subjectId)).toEqual(
      mine.map((row) => ({ ...row, visitor_id: null, visit_id: null })),
    );
    expect(await stepsIn(site.t, signups[1].subjectId)).toEqual(theirs);

    const renewal = later('renewal', signups[0].subjectId);
    expect(await record(site.t, renewal)).toMatchObject({ state: 'recorded' });
    expect((await stepsIn(site.t, signups[0].subjectId)).at(-1)).toMatchObject({
      site_id: site.siteId,
      visitor_id: null,
      visit_id: null,
      version_id: mine[0]?.version_id,
      amount_minor: '49900',
    });
  });

  it('advertising alone: nothing changes, and later steps still know the visitor', async () => {
    const who = await busyVisitor(site);
    const signup = signupOf(who.id);
    await record(site.t, signup);
    const before = await stepsIn(site.t);
    expect(await back(who.id, false)).toBe(true);
    expect(await stepsIn(site.t)).toEqual(before);
    await record(site.t, paymentOf(signup.subjectId));
    expect((await stepsIn(site.t)).at(-1)).toMatchObject({
      visitor_id: who.id,
      visit_id: before[0]?.visit_id,
    });
  });

  it('a visitor who is gone without a word to the steps is in no later step', async () => {
    const { id } = await known();
    const signup = signupOf(id);
    await record(site.t, signup);
    await dropVisitor(site.t, id);
    await record(site.t, paymentOf(signup.subjectId));
    expect((await stepsIn(site.t)).at(-1)).toMatchObject({ visitor_id: null, visit_id: null });
  });
});

it('no event and no audit row holds more than the id of the step', async () => {
  const { id, second } = await known();
  const signup = signupOf(id);
  await record(site.t, signup);
  const payment = paymentOf(signup.subjectId);
  await record(site.t, payment);
  const traces = await tracesOf(site.t);
  expect(traces).toContain('site.step.recorded');
  for (const value of [id, second.id, signup.subjectId, signup.sourceId, payment.sourceId]) {
    expect(traces).not.toContain(value);
  }
  expect(traces.replaceAll(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, '')).not.toContain(
    '49900',
  );
});
