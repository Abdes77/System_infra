// `staff.sites.get` (TWS12S02, autobuild/SPEC.md Q45.1201): one website by its company and its id, what
// waits, the last yes and the sums of 30 days; the row in the company's own log; and a walk over the
// whole answer for marks that stand for visitors, entries, orders and people.
import type { StaffSiteDetail } from '@erp/api-contract-admin';
import { getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import {
  approveVersion,
  flagVersion,
  giveFeedback,
  pauseSite,
  readSite,
  setRiskCheck,
} from '@erp/server/sites';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inChange } from '../../../server/test/sites/seams-support.ts';
import {
  clear,
  emptySite,
  person,
  rowsOf,
  save,
} from '../../../server/test/sites/store-support.ts';
import {
  nameSite,
  platformSql,
  removeSiteNames,
  setTenantStatus,
  tenantSql,
} from '../../../server/test/sites/support.ts';
import { signInStaff, staffApp } from '../../src/testing.ts';
import {
  accessOf,
  answer,
  company,
  GET,
  goLive,
  invalid,
  LIST,
  liveSite,
  member,
  NOT_FOUND,
  removeCompanies,
} from './support.ts';

const reader = member('support');
let a: TestTenant;
let b: TestTenant;

beforeAll(async () => {
  setRiskCheck(() => []);
  [a, b] = await Promise.all([company(), company()]);
}, 60_000);
afterAll(async () => {
  setRiskCheck(null);
  await removeSiteNames();
  await removeCompanies();
  await closeConnections();
});

const get = (one: TestTenant, siteId: string) =>
  answer<StaffSiteDetail>(reader, GET, { tenantId: one.tenantId, siteId });
const db = (one: TestTenant) => getTenantDb(one.tenantId);

interface Outcome {
  kind: 'lead' | 'booking' | 'sale';
  money?: [number, string];
  daysAgo?: number;
  state?: 'counted' | 'taken_back';
}
/** An outcome whose every id and text is a mark; answers the marks. */
async function outcome(one: TestTenant, siteId: string, o: Outcome): Promise<string[]> {
  const ids = Object.fromEntries(
    ['id', 'source', 'visitor', 'type', 'record', 'leadType', 'lead'].map((k) => [k, newId()]),
  ) as Record<string, string>;
  const word = `mark${newId().slice(-8)}`;
  await tenantSql(one, 'client', [
    [
      `insert into tenant.site_outcomes
         (tenant_id, id, site_id, version_id, page_key, section_id, via, source_id, kind, at,
          visitor_id, type_id, record_id, lead_type_id, lead_record_id, amount_minor, currency,
          landing, consent, state, customer_at, customer_minor, customer_currency)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $5, 'form', $6::uuid, $7,
          now() - make_interval(days => $8::int), $9::uuid, $10::uuid, $11::uuid, $12::uuid, $13::uuid,
          $14, $15, $16, 'granted', $17, now(), 7654321, 'NOK')`,
      [
        ...[one.tenantId, ids.id, siteId, newId(), `${word}-page`, ids.source, o.kind],
        ...[o.daysAgo ?? 0, ids.visitor, ids.type, ids.record, ids.leadType, ids.lead],
        ...[o.money?.[0] ?? null, o.money?.[1] ?? null],
        ...[`https://example.test/?from=${word}`, o.state ?? 'counted'],
      ],
    ],
  ]);
  return [...Object.values(ids), word, '7654321', 'NOK'];
}

describe('one website', () => {
  it('tells its state, addresses, versions and the last yes, as it is now', async () => {
    const siteId = await emptySite(a);
    const fresh = await get(a, siteId);
    expect(fresh).toEqual({
      tenantId: a.tenantId,
      tenantName: expect.any(String),
      siteId,
      canBuild: false,
      measures: { hours: 24, requests: 0, errors: 0, slow: 0, refused: 0, failedEntries: 0 },
      mainAddress: null,
      freeAddress: null,
      status: 'new',
      stoppedCode: null,
      flagged: false,
      liveAt: null,
      changedAt: expect.stringMatching(/Z$/),
      name: 'Example Plumbing',
      rev: 1,
      addresses: [],
      live: null,
      previous: null,
      lastYes: null,
      waiting: [],
      sums: {
        days: 30,
        outcomes: [
          { kind: 'lead', count: 0, money: [] },
          { kind: 'booking', count: 0, money: [] },
          { kind: 'sale', count: 0, money: [] },
        ],
        visits: null,
      },
    });

    const mark = newId().slice(-12);
    const free = await nameSite(a.tenantId, siteId, `free-${mark}.sites.example.test`);
    const own = await nameSite(a.tenantId, siteId, `own-${mark}.example.test`, 'custom');
    const next = `next-${mark}.example.test`;
    await nameSite(a.tenantId, siteId, next, 'custom', 'pending');
    await goLive(a, siteId);
    const second = await goLive(a, siteId);
    const third = await save(a, siteId, 'third');
    const { rev } = await readSite(db(a), siteId);
    await approveVersion(db(a), person(), {
      siteId,
      versionId: third.versionId,
      sha256: third.sha256,
      purpose: 'test',
      expectedRev: rev,
    });
    await pauseSite(db(a), person(), { siteId });

    const now = await get(a, siteId);
    expect(now).toMatchObject({
      mainAddress: own,
      freeAddress: free,
      status: 'paused',
      rev: rev + 1,
      live: { number: 2 },
      previous: { number: 1 },
      lastYes: { purpose: 'test' },
    });
    expect(now.addresses.map((x) => [x.hostname, x.kind, x.status, x.verifiedAt === null])).toEqual(
      [
        [free, 'subdomain', 'active', false],
        [own, 'custom', 'active', false],
        [next, 'custom', 'pending', true],
      ],
    );
    const [yes] = await rowsOf<{ at: Date }>(
      a,
      'select at from tenant.site_approvals where tenant_id = $1::uuid and id = $2::uuid',
      [a.tenantId, second.approvalId],
    );
    expect(now.liveAt).toBe(new Date(yes?.at as Date).toISOString());
    expect(Date.parse(now.lastYes?.at as string)).toBeGreaterThan(Date.parse(now.liveAt as string));
  });

  it('tells every version that waits with the codes since staff last cleared it', async () => {
    const siteId = await liveSite(a);
    const flag = (versionId: string, codes: string[]) =>
      inChange(a, (tx) => flagVersion(tx, versionId, codes));
    const [draft, seen, cleared] = [
      await save(a, siteId, 'draft'),
      await save(a, siteId, 'seen'),
      await save(a, siteId, 'cleared'),
    ];
    const { rev } = await readSite(db(a), siteId);
    const { versionId, sha256 } = seen;
    const yes = { siteId, versionId, sha256, purpose: 'test', expectedRev: rev } as const;
    await approveVersion(db(a), person(), yes);

    await flag(draft.versionId, ['old_word']);
    // A draft nobody agreed to, and not the newest: it waits, and the site is not marked for it.
    expect(await get(a, siteId)).toMatchObject({
      flagged: false,
      waiting: [{ versionId: draft.versionId, number: 2, codes: ['old_word'] }],
    });
    await clear(a, siteId, draft.versionId);
    await flag(draft.versionId, ['bank_name', 'card_field']);
    await flag(draft.versionId, ['bank_name', 'asks_pin']);
    await flag(seen.versionId, ['look_alike']);
    await flag(cleared.versionId, ['card_field']);
    await clear(a, siteId, cleared.versionId);

    const { flagged, waiting, changedAt } = await get(a, siteId);
    expect(flagged).toBe(true);
    // The one somebody agreed to first, then the draft; what was cleared is gone.
    expect(waiting.map((w) => [w.versionId, w.number, w.codes])).toEqual([
      [seen.versionId, 3, ['look_alike']],
      [draft.versionId, 2, ['asks_pin', 'bank_name', 'card_field']],
    ]);
    const flags = await rowsOf<{ id: string; at: Date }>(
      a,
      `select id::text as id, at from tenant.site_flags
        where tenant_id = $1::uuid and version_id = $2::uuid order by at desc limit 1`,
      [a.tenantId, draft.versionId],
    );
    expect(waiting[1]).toMatchObject({
      flagId: flags[0]?.id,
      flaggedAt: new Date(flags[0]?.at as Date).toISOString(),
    });
    expect(Date.parse(changedAt)).toBeGreaterThanOrEqual(
      Date.parse(waiting[1]?.flaggedAt as string),
    );
  });

  it('sums 30 days by kind and currency, without what was taken back and without another site', async () => {
    const siteId = await liveSite(a);
    const other = await liveSite(a);
    for (const o of [
      { kind: 'sale', money: [1_000, 'SEK'] },
      { kind: 'sale', money: [250, 'SEK'] },
      { kind: 'sale', money: [99, 'EUR'] },
      { kind: 'lead', daysAgo: 29 },
      { kind: 'sale', money: [5_000, 'SEK'], state: 'taken_back' },
      { kind: 'sale', money: [7_000, 'SEK'], daysAgo: 31 },
    ] satisfies Outcome[]) {
      await outcome(a, siteId, o);
    }
    await outcome(a, other, { kind: 'booking', money: [33, 'USD'] });
    expect((await get(a, siteId)).sums).toEqual({
      days: 30,
      outcomes: [
        { kind: 'lead', count: 1, money: [] },
        { kind: 'booking', count: 0, money: [] },
        {
          kind: 'sale',
          count: 3,
          money: [
            { currency: 'EUR', amountMinor: 99 },
            { currency: 'SEK', amountMinor: 1_250 },
          ],
        },
      ],
      visits: null,
    });
  });

  it('sums the visits of 30 days, and tells none that was not counted (TWS3S12)', async () => {
    const siteId = await emptySite(a);
    const other = await emptySite(a);
    const count = (of: string, daysAgo: number, n: number, kind = 'visit') =>
      tenantSql(a, 'client', [
        [
          `insert into tenant.site_days (tenant_id, site_id, day, version_id, page_key, kind, n)
           values ($1::uuid, $2::uuid, (now() at time zone 'UTC')::date - $3::int, $4::uuid, 'home', $5, $6)`,
          [a.tenantId, of, daysAgo, newId(), kind, n],
        ],
      ]);
    await count(siteId, 30, 500);
    await count(siteId, 1, 40, 'view');
    await count(siteId, 1, 0);
    await count(other, 1, 100);
    expect((await get(a, siteId)).sums.visits).toBeNull();
    await count(siteId, 29, 2);
    await count(siteId, 0, 1);
    await count(siteId, 0, 4);
    expect((await get(a, siteId)).sums.visits).toBe(7);
    expect((await get(a, other)).sums.visits).toBe(100);
  });

  it('a sum too large for a number is told as the largest one: the website can still be seen', async () => {
    const siteId = await liveSite(a);
    const most = Number.MAX_SAFE_INTEGER;
    for (const currency of ['SEK', 'SEK', 'EUR']) {
      await outcome(a, siteId, { kind: 'sale', money: [most, currency] });
    }
    expect((await get(a, siteId)).sums.outcomes[2]).toEqual({
      kind: 'sale',
      count: 3,
      money: [
        { currency: 'EUR', amountMinor: most },
        { currency: 'SEK', amountMinor: most },
      ],
    });
  });
});

describe('what staff never see', () => {
  it('no answer holds a visitor, an entry, an order, a record, a person or a page somebody came to', async () => {
    const siteId = await emptySite(b);
    const [first, second] = [person(), person()];
    const marks = [first.userId, second.userId] as string[];
    await goLive(b, siteId, first);
    const { versionId } = await goLive(b, siteId, second);
    const said = `mark${newId().slice(-8)} call me`;
    await giveFeedback(db(b), second, { siteId, versionId, text: said });
    marks.push(said);
    for (const kind of ['lead', 'booking', 'sale'] as const) {
      marks.push(...(await outcome(b, siteId, { kind, money: [500, 'SEK'] })));
    }
    // A single one too: its sum is told, its time is not.
    marks.push(...(await outcome(b, siteId, { kind: 'lead', daysAgo: 3 })));
    const rows = await rowsOf<{ at: Date; customer_at: Date }>(
      b,
      'select at, customer_at from tenant.site_outcomes where tenant_id = $1::uuid',
      [b.tenantId],
    );
    for (const { at, customer_at } of rows) {
      marks.push(new Date(at).toISOString(), new Date(customer_at).toISOString());
    }
    await platformSql(
      `insert into platform.site_states (tenant_id, site_id, status, flagged, read_at)
       values ($1::uuid, $2::uuid, 'live', false, now())`,
      [b.tenantId, siteId],
    );

    const one = await get(b, siteId);
    const list = await answer<{ sites: unknown[] }>(reader, LIST, { tenantId: b.tenantId });
    // The walk finds something at all: the sums of what was planted, and the site.
    expect(one.sums.outcomes.map((o) => o.count)).toEqual([2, 1, 1]);
    expect(list.sites).toHaveLength(1);
    const text = JSON.stringify([one, list]);
    expect(marks.length).toBeGreaterThan(40);
    expect(marks.filter((mark) => text.includes(mark))).toEqual([]);
  });
});

describe('both ids', () => {
  it('an id of one company with a site of the other is as unknown as one that does not exist', async () => {
    const [ofA, ofB] = [await liveSite(a), await liveSite(b)];
    const asked = [
      [a.tenantId, ofB],
      [b.tenantId, ofA],
      [a.tenantId, newId()],
      [newId(), ofA],
      [ofA, ofA],
      [ofA, a.tenantId],
    ] as const;
    const answers = [];
    for (const [tenantId, siteId] of asked) {
      const res = await reader.call(GET, { tenantId, siteId });
      expect(res).toMatchObject(NOT_FOUND);
      answers.push(JSON.stringify(res.data).replace(/"requestId":"[^"]*"/, ''));
    }
    expect(new Set(answers).size).toBe(1);
  });

  it('refuses what is no id before anything is opened', async () => {
    const before = await accessOf(a);
    const named = { tenantId: a.tenantId, siteId: newId() };
    for (const path of ['tenantId', 'siteId'] as const) {
      expect(await reader.call(GET, { ...named, [path]: 'x' })).toMatchObject(
        invalid(path, 'invalid_id'),
      );
    }
    expect(await accessOf(a)).toEqual(before);
  });
});

describe('the row in the company’s log', () => {
  it('a look leaves one, with the name of the staff member and nothing of the site', async () => {
    const [one, other] = await Promise.all([company(), company()]);
    const siteId = await liveSite(one);
    const support = await signInStaff('support');
    const res = await staffApp().call(GET, { tenantId: one.tenantId, siteId }, support.cookie);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await accessOf(one)).toEqual([
      {
        action: 'staff_access.sites_read',
        staff: support.staffId,
        detail: { procedure: GET, staffName: 'support' },
      },
    ]);
    expect(await accessOf(other)).toEqual([]);
    // A look changes nothing on the platform's side: no row there.
    const rows = await platformSql(
      `select 1 from platform.staff_audit where staff_id = $1::uuid and action like 'staff.sites.%'`,
      [support.staffId],
    );
    expect(rows).toEqual([]);
  });
});

describe('a company that is not open', () => {
  it('one that is closed can be looked at; one that is being deleted answers as every staff call does', async () => {
    const one = await company();
    const siteId = await liveSite(one);
    await setTenantStatus(one.tenantId, 'closed');
    expect(await get(one, siteId)).toMatchObject({ siteId, status: 'live' });
    const before = await accessOf(one);
    await platformSql(
      `insert into platform.tenant_operations (id, tenant_id, kind, state, not_before, lease_until)
       values ($1::uuid, $2::uuid, 'delete', 'running', now() + interval '1 day', now() + interval '1 day')`,
      [newId(), one.tenantId],
    );
    const { tenantId } = one;
    const res = await reader.call(GET, { tenantId, siteId });
    expect(res).toMatchObject({ status: 409, data: { data: { reason: 'deletion_running' } } });
    const usual = await reader.call('audit.list', { tenantId });
    expect({ status: res.status, data: (res.data as { data: unknown }).data }).toEqual({
      status: usual.status,
      data: (usual.data as { data: unknown }).data,
    });
    expect(await accessOf(one)).toEqual(before);
  });
});
