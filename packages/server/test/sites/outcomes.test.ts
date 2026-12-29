// What a visit led to (track TWS1, step S05; docs/design/part-45.md 4): recorded once for each
// source, changed only where named, each with its events, and no trace of a person in an event, an
// audit row or an error. The job `sites.forget` for a deleted record is here too. Tenants of this
// file only.
import { type TenantWriteTx, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { jobByName, subscribersOf } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import {
  changeSiteOutcome,
  consentTakenBack,
  eraseSitePerson,
  recordSiteOutcome,
  registerSites,
  type SiteOutcome,
  type SiteOutcomeChange,
} from '../../src/sites/index.ts';
import { SITES_FORGET_JOB } from '../../src/sites/jobs.ts';
import { forgetOutcomeRecord } from '../../src/sites/outcomes.ts';
import { fakeVisitors } from '../../src/sites/testing.ts';
import { inChange, outcome, outcomeById, outcomesOf, topicsOf, tracesOf } from './seams-support.ts';
import { type MadeSite, makeSite, setFeatures } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let t: TestTenant;
let site: MadeSite;
let visitors: ReturnType<typeof fakeVisitors>;
const visitor = newId();

const LANDING = 'https://www.example.test/offer?utm_source=paper&gclid=Click987&name=Anna+Holm';
const CUT = '/offer?utm_source=paper';

beforeAll(async () => {
  t = await createTestTenant();
  site = await makeSite(t);
  registerSites();
  visitors = fakeVisitors();
  await visitors.add(site.siteId, visitor);
});
afterAll(async () => {
  visitors?.restore();
  resetJobs();
  await closeJobsHarness();
  if (t) await purgeTenant(t.tenantId);
});

const record = (o: SiteOutcome) => inChange(t, (tx) => recordSiteOutcome(tx, o));
const change = (id: string, c: SiteOutcomeChange) =>
  inChange(t, (tx) => changeSiteOutcome(tx, id, c));
const RECORDED = 'site.outcome.recorded';
const LEAD = 'site.outcome.lead';
const CHANGED = 'site.outcome.changed';

describe('recordSiteOutcome', () => {
  it('stores every kind from every source; only a lead has its lead at once', async () => {
    for (const via of ['form', 'booking', 'shop', 'chat'] as const) {
      for (const kind of ['lead', 'booking', 'sale'] as const) {
        const o = outcome(site, {
          via,
          kind,
          ...(kind === 'sale' ? { typeId: null, amount: { minor: 129_900, currency: 'SEK' } } : {}),
        });
        const made = await record(o);
        expect(made.repeated).toBe(false);
        const lead = kind === 'lead';
        expect(await outcomeById(t, made.id), `${via} ${kind}`).toMatchObject({
          site_id: site.siteId,
          version_id: site.versionId,
          page_key: 'home',
          section_id: 'contact',
          via,
          source_id: o.sourceId,
          kind,
          at: new Date(o.at),
          type_id: o.typeId,
          record_id: o.recordId,
          lead_type_id: lead ? o.typeId : null,
          lead_record_id: lead ? o.recordId : null,
          amount_minor: kind === 'sale' ? '129900' : null,
          currency: kind === 'sale' ? 'SEK' : null,
          consent: 'unknown',
          state: 'counted',
          customer_at: null,
        });
        expect(await topicsOf(t, made.id)).toEqual(lead ? [RECORDED, LEAD] : [RECORDED]);
      }
    }
  });

  it('one row and one event of each kind for a source sent eight times at once, and later', async () => {
    const o = outcome(site, { visitorId: visitor, landingUrl: LANDING, consent: 'granted' });
    const before = (await outcomesOf(t)).length;
    const got = await Promise.all(Array.from({ length: 8 }, () => record({ ...o })));
    const ids = new Set(got.map((g) => g.id));
    expect(ids.size).toBe(1);
    expect(got.filter((g) => !g.repeated)).toHaveLength(1);
    expect((await outcomesOf(t)).length).toBe(before + 1);
    const [id] = [...ids] as [string];
    const first = await outcomeById(t, id);
    expect(first).toMatchObject({ visitor_id: visitor, landing: LANDING, consent: 'granted' });
    // Again with other values: the first row stays as it is.
    const again = await record({ ...o, pageKey: 'other', landingUrl: null, recordId: newId() });
    expect(again).toEqual({ id, repeated: true });
    expect(await outcomeById(t, id)).toEqual(first);
    expect(await topicsOf(t, id)).toEqual([RECORDED, LEAD]);
  });

  it('two forms of one lead, or one id from two kinds of source, are two outcomes', async () => {
    const lead = { typeId: newId(), recordId: newId() };
    const one = await record(outcome(site, lead));
    const two = await record(outcome(site, lead));
    expect(two).toMatchObject({ repeated: false });
    expect(two.id).not.toBe(one.id);
    const sourceId = newId();
    const form = await record(outcome(site, { sourceId }));
    const chat = await record(outcome(site, { sourceId, via: 'chat' }));
    expect(chat.repeated).toBe(false);
    expect(chat.id).not.toBe(form.id);
  });

  it('asks who the visitor is first and stores what still holds', async () => {
    const trace = { landingUrl: LANDING, consent: 'granted' as const };
    const gone = await record(outcome(site, { ...trace, visitorId: newId() }));
    expect(await outcomeById(t, gone.id)).toMatchObject({
      visitor_id: null,
      landing: null,
      consent: 'denied',
    });
    const nobody = await record(outcome(site, trace));
    expect(await outcomeById(t, nobody.id)).toMatchObject({
      visitor_id: null,
      landing: CUT,
      consent: 'denied',
    });
  });

  it('refuses what makes no sense, names no value, and writes nothing', async () => {
    const before = await outcomesOf(t);
    const secret = 'anna.holm@customer.example.test';
    const cases: [string, Record<string, unknown>][] = [
      ['siteId', { siteId: secret }],
      ['versionId', { versionId: secret }],
      ['sourceId', { sourceId: secret }],
      ['recordId', { recordId: secret }],
      ['visitorId', { visitorId: secret }],
      ['typeId', { typeId: secret }],
      ['typeId', { typeId: null }],
      ['typeId', { kind: 'sale' }],
      ['pageKey', { pageKey: secret.repeat(9) }],
      ['sectionId', { sectionId: '' }],
      ['via', { via: secret }],
      ['kind', { kind: secret }],
      ['consent', { consent: secret }],
      ['at', { at: secret }],
      ['amount.minor', { amount: { minor: 1.5, currency: 'SEK' } }],
      ['amount.minor', { amount: { minor: -1, currency: 'SEK' } }],
      ['amount.currency', { amount: { minor: 1, currency: secret } }],
    ];
    for (const [field, over] of cases) {
      const o = { ...outcome(site), ...over } as SiteOutcome;
      const error = await record(o).then(
        () => null,
        (e: unknown) => e as Error,
      );
      expect(error, field).toMatchObject({ name: 'SiteOutcomeError', code: 'invalid' });
      expect(error?.message).toContain(`${field} is not valid`);
      expect(`${error?.stack}${JSON.stringify(error)}`).not.toContain('anna');
    }
    expect(await outcomesOf(t)).toEqual(before);
  });
});

describe('changeSiteOutcome', () => {
  it('sets the lead of a sale once, and every other change gives its one event', async () => {
    const { id } = await record(
      outcome(site, {
        kind: 'sale',
        via: 'shop',
        typeId: null,
        amount: { minor: 50_000, currency: 'EUR' },
        visitorId: visitor,
        landingUrl: LANDING,
        consent: 'granted',
      }),
    );
    let was = await outcomeById(t, id);
    const topics = [RECORDED];
    /** The change writes exactly `row` and the events; the same again writes nothing. */
    const gives = async (
      c: SiteOutcomeChange,
      row: Record<string, unknown>,
      events: string[] = [CHANGED],
    ) => {
      await change(id, c);
      topics.push(...events);
      const now = await outcomeById(t, id);
      expect(now, JSON.stringify(c)).toEqual({ ...was, ...row });
      expect(await topicsOf(t, id)).toEqual(topics);
      was = now;
      await change(id, c);
      expect(await outcomeById(t, id)).toEqual(was);
      expect(await topicsOf(t, id)).toEqual(topics);
    };
    const lead = { typeId: newId(), recordId: newId() };
    const columns = { lead_type_id: lead.typeId, lead_record_id: lead.recordId };
    await gives({ lead }, columns, [LEAD, CHANGED]);
    const other = { typeId: lead.typeId, recordId: newId() };
    await gives({ lead: other }, { lead_record_id: other.recordId });
    await gives({ amountMinor: 20_000 }, { amount_minor: '20000' });
    await gives({ takenBack: true }, { state: 'taken_back' });
    await gives({ takenBack: false }, { state: 'counted' });
    const at = '2026-12-20T08:00:00.000Z';
    await gives(
      { customer: { at, minor: 900_000, currency: 'SEK' } },
      { customer_at: new Date(at), customer_minor: '900000', customer_currency: 'SEK' },
    );
    await gives(
      { customer: { at, minor: null, currency: null } },
      { customer_minor: null, customer_currency: null },
    );
    await gives({ customer: null }, { customer_at: null });
    await gives({ landingUrl: null }, { landing: null });
    await gives({ consent: 'denied', visitorId: null }, { consent: 'denied', visitor_id: null });
    await gives({}, {}, []);
  });

  it('a lead set for a booking and changes made at once: each once', async () => {
    const { id } = await record(outcome(site, { kind: 'booking', via: 'booking' }));
    const lead = { typeId: newId(), recordId: newId() };
    await Promise.all(Array.from({ length: 6 }, () => change(id, { lead })));
    expect(await topicsOf(t, id)).toEqual([RECORDED, LEAD, CHANGED]);
  });

  it('refuses what makes no sense and changes nothing', async () => {
    const o = outcome(site, { visitorId: visitor, landingUrl: LANDING, consent: 'granted' });
    const { id } = await record(o);
    const before = await outcomeById(t, id);
    await expect(change(id, { amountMinor: 5 })).rejects.toMatchObject({ code: 'no_currency' });
    await expect(change(newId(), { takenBack: true })).rejects.toMatchObject({
      code: 'no_outcome',
    });
    const at = '2026-12-20T08:00:00.000Z';
    const wrong = [
      { consent: 'granted' },
      { consent: 'unknown' },
      { visitorId: newId() },
      { landingUrl: '/somewhere' },
      { amountMinor: -1 },
      { amountMinor: 0.5 },
      { takenBack: 'yes' },
      { lead: { typeId: null, recordId: newId() } },
      { customer: { at: 'soon', minor: null, currency: null } },
      { customer: { at, minor: 5, currency: null } },
      { customer: { at, minor: null, currency: 'SEK' } },
      { customer: { at, minor: 5, currency: 'kr' } },
    ];
    for (const c of wrong) {
      // With something right beside it: nothing of it is written either.
      await expect(
        change(id, { takenBack: true, ...c } as SiteOutcomeChange),
        JSON.stringify(c),
      ).rejects.toMatchObject({ code: 'invalid' });
    }
    await expect(change('anna', {})).rejects.toMatchObject({ code: 'invalid' });
    expect(await outcomeById(t, id)).toEqual(before);
    expect(await topicsOf(t, id)).toEqual([RECORDED, LEAD]);
  });
});

describe('a person who is erased', () => {
  it('leaves the kind, the time and the sums, and nothing that leads to the person', async () => {
    const lead = { typeId: newId(), recordId: newId() };
    const seen = { visitorId: visitor, landingUrl: LANDING, consent: 'granted' as const };
    const form = await record(outcome(site, { ...seen, ...lead }));
    const order = outcome(site, {
      ...seen,
      kind: 'sale',
      typeId: null,
      amount: { minor: 700, currency: 'SEK' },
    });
    const sale = await record(order);
    await change(sale.id, { lead });
    // The same record id under another type is another record.
    const other = await record(outcome(site, { ...seen, recordId: lead.recordId }));
    // This record, whose lead has the same id under another type: only its own pair goes.
    const kin = await record(outcome(site, { ...lead, kind: 'booking', via: 'booking' }));
    const kinLead = { typeId: newId(), recordId: lead.recordId };
    await change(kin.id, { lead: kinLead });
    const [sold, kept] = [await outcomeById(t, sale.id), await outcomeById(t, other.id)];

    await inChange(t, (tx) => eraseSitePerson(tx, lead.typeId, lead.recordId));
    const emptied = {
      visitor_id: null,
      landing: null,
      consent: 'denied',
      lead_type_id: null,
      lead_record_id: null,
    };
    expect(await outcomeById(t, form.id)).toMatchObject({
      ...emptied,
      type_id: null,
      record_id: null,
      kind: 'lead',
    });
    expect(await outcomeById(t, sale.id)).toEqual({ ...sold, ...emptied });
    expect(await outcomeById(t, other.id)).toEqual(kept);
    expect(await outcomeById(t, kin.id)).toMatchObject({
      type_id: null,
      record_id: null,
      lead_type_id: kinLead.typeId,
      lead_record_id: kinLead.recordId,
    });
  });
});

describe('a withdrawal, an erasure and a deleted record', () => {
  const lead = { typeId: newId(), recordId: newId() };
  const back = (all: boolean) => (tx: TenantWriteTx) =>
    consentTakenBack(tx, { siteId: site.siteId, visitorId: visitor, all });
  it.each<[string, (tx: TenantWriteTx) => Promise<unknown>]>([
    ['a withdrawal of advertising', back(false)],
    ['a withdrawal of everything', back(true)],
    ['an erasure', (tx) => eraseSitePerson(tx, lead.typeId, lead.recordId)],
    ['a deleted record', (tx) => forgetOutcomeRecord(tx, lead.typeId, lead.recordId)],
  ])(
    '%s locks the outcomes in the order of their ids, so none waits for another in a circle',
    async (_what, clear) => {
      const booking = () =>
        record(outcome(site, { kind: 'booking', via: 'booking', visitorId: visitor }));
      const [first, second] = [await booking(), await booking()];
      expect(first.id < second.id).toBe(true);
      // The later one gets its lead first: the table and its indexes hold them the other way round.
      for (const { id } of [second, first]) await change(id, { lead });

      let clearing: Promise<unknown> = Promise.resolve();
      const free = await inChange(t, async (tx) => {
        const lock = (id: string, how: string) =>
          tx.query(
            `select 1 from tenant.site_outcomes where tenant_id = $1::uuid and id = $2::uuid
             for update ${how}`,
            [tx.tenantId, id],
          );
        await lock(first.id, '');
        clearing = inChange(t, clear);
        await new Promise((resolve) => setTimeout(resolve, 300));
        return lock(second.id, 'skip locked');
      });
      await clearing;
      expect(free).toHaveLength(1);
    },
  );
});

describe('the job sites.forget', () => {
  const deleted = (typeId: string, id: string) => ({
    topic: 'record.deleted',
    payload: { typeId, id, version: 2 },
  });
  const runs = async () =>
    (await runJobsUntilIdle({ tenantIds: [t.tenantId] }))
      .filter((r) => r.job === SITES_FORGET_JOB)
      .map((r) => r.outcome);

  it('is defined once, under core, on record.deleted', () => {
    registerServerJobs();
    registerServerJobs();
    expect(jobByName(SITES_FORGET_JOB)).toMatchObject({ queue: 'automation', feature: 'core' });
    const names = subscribersOf('record.deleted').map((j) => j.name);
    expect(names.filter((n) => n === SITES_FORGET_JOB)).toHaveLength(1);
  });

  it('empties the record or the lead of its outcomes, sites.core off, and keeps the sums', async () => {
    registerServerJobs();
    await setFeatures(t.tenantId, { core: true, 'sites.core': false });
    const lead = { typeId: newId(), recordId: newId() };
    const form = await record(outcome(site, lead));
    const booking = await record(
      outcome(site, {
        kind: 'booking',
        via: 'booking',
        amount: { minor: 45_000, currency: 'SEK' },
        visitorId: visitor,
        landingUrl: LANDING,
        consent: 'granted',
      }),
    );
    await change(booking.id, { lead });
    const others = async () =>
      (await outcomesOf(t)).filter((r) => r.id !== form.id && r.id !== booking.id);
    const [formWas, bookingWas] = [await outcomeById(t, form.id), await outcomeById(t, booking.id)];
    const othersWere = await others();

    await inChange(t, async (tx) => {
      await writeEvent(tx, deleted(lead.typeId, lead.recordId));
    });
    expect(await runs()).toEqual(['done']);
    const noLead = { lead_type_id: null, lead_record_id: null };
    expect(await outcomeById(t, form.id)).toEqual({
      ...formWas,
      ...noLead,
      type_id: null,
      record_id: null,
    });
    // The booking is another record and stays; what its visitor allowed has not changed either.
    expect(await outcomeById(t, booking.id)).toEqual({ ...bookingWas, ...noLead });
    expect(await others()).toEqual(othersWere);
  });

  it('writes nothing for a record no outcome names, nor for an event that names none', async () => {
    registerServerJobs();
    const before = await outcomesOf(t);
    const traces = () =>
      tracesOf(t).then((text) => text.split('site.outcomes.forgotten').length - 1);
    const count = await traces();
    await inChange(t, async (tx) => {
      await writeEvent(tx, deleted(newId(), newId()));
      await writeEvent(tx, { topic: 'record.deleted', payload: { id: 'nobody' } });
    });
    expect(await runs()).toEqual(['done', 'done']);
    expect(await outcomesOf(t)).toEqual(before);
    expect(await traces()).toBe(count);
  });
});

describe('what cannot be erased later', () => {
  it('no event and no audit row of all this holds a visitor, an address, a name or a sum', async () => {
    const text = await tracesOf(t);
    expect(text).toContain('site.outcomes.forget');
    for (const value of [
      visitor,
      'example.test',
      'offer',
      'utm_source',
      'Click987',
      'Anna',
      'anna',
      'granted',
    ]) {
      expect(text, value).not.toContain(value);
    }
    // An id may hold any digits: the sums are looked for beside the ids.
    const withoutIds = text.replaceAll(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, '');
    for (const sum of ['129900', '900000', '45000', '20000']) {
      expect(withoutIds, sum).not.toContain(sum);
    }
  });
});
