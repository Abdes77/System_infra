// Forgetting a person who asks the company (step TWS3S11, packages/server/src/sites/consent/forget.ts
// and erase.ts; autobuild/SPEC.md Q45.312): every visitor the record's outcomes lead to, at every site,
// with the proof; before every line of the erasure's list, whatever its key; and nothing of anybody
// else. Killed anywhere, beside an outcome that comes at that moment, and beside whoever locks the same
// rows: nothing is run again here, so a deadlock fails its case. Companies of this file only.
import { AUDIT_LOG_SOURCE, OUTBOX_SOURCE, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { takeBack } from '../../../src/sites/consent/back.ts';
import { forgetVisitorsOf } from '../../../src/sites/consent/forget.ts';
import {
  changeSiteOutcome,
  eraseSitePerson,
  onSitePersonErased,
  recordSiteOutcome,
  recordSiteStep,
  registerSites,
} from '../../../src/sites/index.ts';
import { forgetOutcomeRecord } from '../../../src/sites/outcomes.ts';
import { foldBeacons } from '../../../src/sites/visits/fold.ts';
import { cleanVisits } from '../../../src/sites/visits/keep.ts';
import { inChange, outcomeById, outcomesOf } from '../seams-support.ts';
import { example, type Online, onlineSite, putVersion, SITES } from '../serve-support.ts';
import { emptySite, rowsOf } from '../store-support.ts';
import { removeSiteNames } from '../support.ts';
import { context } from '../visits/fold-support.ts';
import { stepOf } from '../visits/steps-support.ts';
import { type ConsentRow, consentsAt, visitorsAt } from './answers-support.ts';
import { busyVisitor, gate, outcomeFor, placesOf } from './back-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** What a line that comes before every other one sees of the visitors of the record. */
const seen: { named: string[]; there: number }[] = [];
const sites: Online[] = [];
let site: Online;
beforeAll(() => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  registerSites();
  onSitePersonErased('a', async (tx, typeId, recordId) => {
    const outcomes = await tx.query<{ id: string | null }>(
      `select visitor_id::text as id from tenant.site_outcomes
        where tenant_id = $1::uuid and lead_type_id = $2::uuid and lead_record_id = $3::uuid`,
      [tx.tenantId, typeId, recordId],
    );
    const named = outcomes.flatMap(({ id }) => (id === null ? [] : [id]));
    const there = await tx.query(
      `select 1 from tenant.site_visitors where tenant_id = $1::uuid and id = any($2::uuid[])
        for update`,
      [tx.tenantId, [...named, ...expected]],
    );
    seen.push({ named, there: there.length });
  });
});
/** The visitors of the case, whom the line above looks for by themselves too. */
let expected: string[] = [];
beforeEach(async () => {
  site = await onlineSite(example('consultancy'));
  sites.push(site);
  seen.length = 0;
  expected = [];
});
afterAll(async () => {
  await removeSiteNames();
  for (const { t } of sites) await purgeTenant(t.tenantId);
});

type Lead = { typeId: string; recordId: string };
const leadOf = (made: { leadOf: { typeId: string | null; recordId: string } }): Lead =>
  made.leadOf as Lead;
/** Gives an outcome this lead, as a booking gets one. */
const setLead = (id: string, lead: Lead) =>
  inChange(site.t, (tx) => changeSiteOutcome(tx, id, { lead }));
const forget = (lead: Lead) =>
  inChange(site.t, (tx) => forgetVisitorsOf(tx, lead.typeId, lead.recordId));
const erase = (lead: Lead) =>
  inChange(site.t, (tx) => eraseSitePerson(tx, lead.typeId, lead.recordId));
const wide = (rows: ConsentRow[]) => rows.map(({ id: _id, wording: _wording, ...row }) => row);
const PROOF = {
  basis: 'on_request',
  statistics: false,
  marketing: false,
  country: null,
} as const;
const nowhere = async (visitorId: string) =>
  expect(await placesOf(site, visitorId)).toEqual(['site_consents.visitor_id']);

/** As `nowhere`, whether or not there was a proof. */
const nowhereButProof = async (visitorId: string) =>
  expect(
    (await placesOf(site, visitorId)).filter((place) => place !== 'site_consents.visitor_id'),
  ).toEqual([]);

const TABLES = ['beacons', 'consents', 'outcomes', 'steps', 'visitors', 'visits'];
const everything = async (t = site.t): Promise<unknown[]> =>
  Promise.all(
    TABLES.map((name) =>
      rowsOf(t, `select * from tenant.site_${name} where tenant_id = $1::uuid order by id`, [
        t.tenantId,
      ]),
    ),
  );

describe('a person', () => {
  it('who came to two sites by two browsers is gone from both, and somebody else is not', async () => {
    const other = await onlineSite(example('craftsman'), { t: site.t });
    const first = await busyVisitor(site);
    const second = await busyVisitor(other);
    const lead = leadOf(first);
    // The second browser led to a booking of the same person.
    await setLead(second.booking, lead);
    await inChange(site.t, (tx) =>
      recordSiteStep(tx, stepOf({ siteId: site.siteId, visitorId: first.id })),
    );
    const stranger = await busyVisitor(site);
    const elsewhere = await placesOf(site, stranger.id);
    const mine = await rowsOf(
      site.t,
      `select * from tenant.site_outcomes where tenant_id = $1::uuid and visitor_id = $2::uuid order by id`,
      [site.t.tenantId, stranger.id],
    );
    expect(mine).toHaveLength(2);
    expected = [first.id, second.id];

    await erase(lead);
    // The line with the first key of all finds nobody any more.
    expect(seen).toEqual([{ named: [], there: 0 }]);
    for (const { id } of [first, second]) await nowhere(id);
    // No outcome names the person, and what the person did is still counted.
    for (const id of [first.lead, second.booking]) {
      expect(await outcomeById(site.t, id)).toMatchObject({
        visitor_id: null,
        landing: null,
        consent: 'denied',
        lead_record_id: null,
      });
    }
    // One proof each, in the first language of its site.
    expect(wide(await consentsAt(site))).toEqual([
      { ...PROOF, visitor_id: first.id, language: example('consultancy').languages[0] },
    ]);
    expect(wide(await consentsAt(other))).toEqual([
      { ...PROOF, visitor_id: second.id, language: example('craftsman').languages[0] },
    ]);

    expect(await placesOf(site, stranger.id)).toEqual(elsewhere);
    expect(
      await rowsOf(
        site.t,
        `select * from tenant.site_outcomes where tenant_id = $1::uuid and visitor_id = $2::uuid order by id`,
        [site.t.tenantId, stranger.id],
      ),
    ).toEqual(mine);
    expect((await visitorsAt(site)).map(({ id }) => id)).toEqual([stranger.id]);
  });

  it('leaves the outcome of another record the same browser led to, without the visitor', async () => {
    const made = await busyVisitor(site);
    const booking = await outcomeById(site.t, made.booking);
    expect(await forget(leadOf(made))).toBe(1);
    expect(await outcomeById(site.t, made.booking)).toEqual({
      ...booking,
      visitor_id: null,
      landing: null,
      consent: 'denied',
    });
    // `forgetVisitorsOf` alone leaves the record named: the company still has the lead.
    expect(await outcomeById(site.t, made.lead)).toMatchObject({
      lead_record_id: made.leadOf.recordId,
      visitor_id: null,
    });
    await nowhere(made.id);
  });

  it('nobody knows of changes nothing, and asked twice there is one proof', async () => {
    const made = await busyVisitor(site);
    const before = await everything();
    expect(await forget({ typeId: newId(), recordId: newId() })).toBe(0);
    // The same id under another type is another record.
    expect(await forget({ typeId: newId(), recordId: made.leadOf.recordId })).toBe(0);
    expect(await everything()).toEqual(before);
    expect(await forget(leadOf(made))).toBe(1);
    expect(await forget(leadOf(made))).toBe(0);
    await erase(leadOf(made));
    expect(await consentsAt(site)).toHaveLength(1);
  });

  it('is named by no audit row and no event; a wrong id is refused by the name of its field', async () => {
    const made = await busyVisitor(site);
    await erase(leadOf(made));
    for (const source of [AUDIT_LOG_SOURCE, OUTBOX_SOURCE]) {
      const rows = await rowsOf(
        site.t,
        `select x.* from ${source} x where x.tenant_id = $1::uuid`,
        [site.t.tenantId],
      );
      expect(rows.length).toBeGreaterThan(0);
      expect(JSON.stringify(rows)).not.toContain(made.id);
    }
    const wrong = forget({ typeId: newId(), recordId: 'person@example.test' });
    await expect(wrong).rejects.toMatchObject({ code: 'invalid' });
    await expect(wrong).rejects.not.toThrow('person@');
  });

  it('has the proof in the first language of what visitors see, or else of the newest version', async () => {
    const { t } = site;
    const arabic = { ...example('consultancy'), languages: ['ar'] };
    // Newer than what visitors see: it does not count.
    await putVersion(t, site.siteId, arabic, { number: 2, yes: false });
    await forget(leadOf(await busyVisitor(site)));
    expect(example('consultancy').languages[0]).not.toBe('ar');
    expect(await consentsAt(site)).toMatchObject([
      { language: example('consultancy').languages[0] },
    ]);

    const unseen = { ...site, siteId: await emptySite(t) };
    await forget(leadOf(await busyVisitor(unseen)));
    await putVersion(t, unseen.siteId, arabic, { yes: false });
    await forget(leadOf(await busyVisitor(unseen)));
    expect((await consentsAt(unseen)).map(({ language }) => language)).toEqual(['en', 'ar']);
  });
});

describe('at the same moment', () => {
  /** The transaction of a change, with `after` behind each of its statements. */
  const watched = (tx: TenantWriteTx, after: (n: number) => unknown): TenantWriteTx => {
    let n = 0;
    return {
      ...tx,
      query: (async (text: string, params?: readonly unknown[]) => {
        const rows = await tx.query(text, params);
        n += 1;
        await after(n);
        return rows;
      }) as TenantWriteTx['query'],
    };
  };

  it('killed after each of its statements: nothing is done by half', async () => {
    const made = await busyVisitor(site);
    const before = await everything();
    let died = 0;
    for (let die = 1; ; die += 1) {
      const ended = await inChange(site.t, (tx) =>
        eraseSitePerson(
          watched(tx, (n) => {
            if (n === die) throw new Error('killed');
          }),
          made.leadOf.typeId as string,
          made.leadOf.recordId,
        ),
      ).then(
        () => 'done',
        (error: Error) => error.message,
      );
      if (ended === 'done') break;
      expect(ended).toBe('killed');
      expect(await everything()).toEqual(before);
      died += 1;
    }
    expect(died).toBeGreaterThan(10);
    await nowhere(made.id);
  });

  it('an outcome of the record comes from another visitor between the two readings: both are forgotten', async () => {
    // The one who comes later has the smaller id: to lock it behind the other would be out of order.
    const late = await busyVisitor(site, { id: '00000000-0000-7000-8000-000000000001' });
    const made = await busyVisitor(site);
    const lead = leadOf(made);
    let added = false;
    const forgotten = await inChange(site.t, (tx) =>
      forgetVisitorsOf(
        watched(tx, async (n) => {
          if (n !== 1) return;
          added = true;
          await inChange(site.t, (own) =>
            recordSiteOutcome(own, { ...outcomeFor(site, late.id), ...lead }),
          );
        }),
        lead.typeId,
        lead.recordId,
      ),
    );
    expect([added, forgotten]).toEqual([true, 2]);
    for (const { id } of [made, late]) await nowhere(id);
  });

  it('the outcomes are locked in the order of their ids, not in that of their visitors', async () => {
    const id = (n: number) => `00000000-0000-7000-8000-00000000000${n}`;
    // The visitor who is taken back first has the outcome with the greater id.
    const second = await busyVisitor(site, { id: id(3) });
    const first = await busyVisitor(site, { id: id(2) });
    const lead = leadOf(first);
    await setLead(second.lead, lead);
    expect(second.lead < first.lead).toBe(true);
    let forgetting: Promise<unknown> = Promise.resolve();
    const free = await inChange(site.t, async (tx) => {
      const lock = (outcome: string, how: string) =>
        tx.query(
          `select 1 from tenant.site_outcomes where tenant_id = $1::uuid and id = $2::uuid
            for update ${how}`,
          [tx.tenantId, outcome],
        );
      // As a deleted record does: it holds the smaller one and wants the other.
      await lock(second.lead, '');
      forgetting = forget(lead);
      await new Promise((resolve) => setTimeout(resolve, 300));
      return lock(first.lead, 'skip locked');
    });
    expect(free).toHaveLength(1);
    expect(await forgetting).toBe(2);
  });

  it('somebody takes back, a record is deleted, a fold and the cleaning run: no circle, and nothing is left', async () => {
    for (let round = 0; round < 8; round += 1) {
      const [one, two] = [await busyVisitor(site), await busyVisitor(site)];
      const lead = leadOf(one);
      await setLead(two.booking, lead);
      await Promise.all([
        erase(lead),
        forget(leadOf(two)),
        inChange(site.t, (tx) => forgetOutcomeRecord(tx, lead.typeId, lead.recordId)),
        inChange(site.t, (tx) =>
          takeBack(tx, { siteId: site.siteId, visitorId: two.id, all: true }),
        ),
        foldBeacons(context(site.t)),
        cleanVisits(context(site.t)),
      ]);
      // The deleted record may have come first: then its outcomes lead to nobody any more.
      await inChange(site.t, (tx) =>
        takeBack(tx, { siteId: site.siteId, visitorId: one.id, all: true }),
      );
      for (const { id } of [one, two]) {
        await nowhereButProof(id);
      }
    }
  }, 30_000);

  it('they come while the cleaning removes the same visitors by their age: no circle, and nothing is left', async () => {
    for (let round = 0; round < 3; round += 1) {
      const [one, two] = [await busyVisitor(site), await busyVisitor(site)];
      const lead = leadOf(one);
      await setLead(two.booking, lead);
      const others = [
        () => erase(lead),
        () => forget(leadOf(two)),
        () => inChange(site.t, (tx) => forgetOutcomeRecord(tx, lead.typeId, lead.recordId)),
        () =>
          inChange(site.t, (tx) =>
            takeBack(tx, { siteId: site.siteId, visitorId: two.id, all: true }),
          ),
        () => foldBeacons(context(site.t)),
      ];
      let started: Promise<unknown>[] = [];
      // They start when it holds its first visitor or outcome, and it is slow from then on.
      const slow = context(site.t, async (run, text) => {
        const rows = await run();
        if (
          started.length === 0 &&
          /from tenant\.site_(outcomes|visitors)\s.*for update/s.test(text)
        )
          started = others.map((other) => other());
        if (started.length > 0) await new Promise((resolve) => setTimeout(resolve, 30));
        return rows;
      });
      // By this clock both are due.
      await cleanVisits(slow, { now: new Date(Date.now() + 401 * 86_400_000) });
      expect(started).toHaveLength(others.length);
      await Promise.all(started);
      for (const { id } of [one, two]) await nowhereButProof(id);
    }
  }, 30_000);

  it('waits for a change that holds the visitor, and finds what it left', async () => {
    const made = await busyVisitor(site);
    const stop = gate();
    const { entered, release } = stop.arm();
    const lead = leadOf(made);
    const slow = inChange(site.t, async (tx) => {
      const done = await recordSiteOutcome(tx, { ...outcomeFor(site, made.id), ...lead });
      await stop.pass();
      return done;
    });
    await entered;
    let early = true;
    const erasing = erase(lead).then(() => {
      early = !released;
    });
    let released = false;
    await new Promise((resolve) => setTimeout(resolve, 120));
    released = true;
    release();
    await Promise.all([slow, erasing]);
    expect(early).toBe(false);
    await nowhere(made.id);
    expect((await outcomesOf(site.t)).filter((row) => row.visitor_id !== null)).toEqual([]);
  });
});

it('another company with the same ids keeps everything', async () => {
  const theirs = await onlineSite(example('consultancy'));
  sites.push(theirs);
  const id = newId();
  const mine = await busyVisitor(site, { id });
  const other = await busyVisitor(theirs, { id });
  const lead = leadOf(mine);
  await inChange(theirs.t, (tx) => changeSiteOutcome(tx, other.booking, { lead }));
  const before = await everything(theirs.t);
  await erase(lead);
  await nowhere(id);
  expect(await everything(theirs.t)).toEqual(before);
});
