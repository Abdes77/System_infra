// `advertising.details.get` and `.set` over HTTP (Q41.1265, Q41.1215): what an admin sees and
// changes, the tasks that follow from it, and that the customer's screen (autobuild/steps/TADMS34.md)
// needs no second call. Who may call is packages/permissions/test/matrix/part-41.test.ts. One case
// sets TikTok's numbers, which count for every customer, so the file works in a scratch database.
import { inspect } from 'node:util';
import {
  ADVERTISING_DETAIL_MEMBERS,
  ADVERTISING_DETAIL_SOURCES,
  ADVERTISING_NEEDS,
  ADVERTISING_PLATFORMS,
  type AdvertisingDetails,
  type AdvertisingNeed,
} from '@erp/api-contract';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { insertSql, inTenant } from '../../../../db/test/contract/support.ts';
import { SCRATCH_TIMEOUT_MS, scratchDatabases } from '../../../../db/test/dated/scratch.ts';
import {
  DETAILS_CHANGED,
  followDetails,
  saveDetails,
} from '../../../src/advertising/managed/details.ts';
import en from '../../../src/advertising/managed/locales/en.json' with { type: 'json' };
import { DETAIL_MEMBERS, type DetailMember } from '../../../src/advertising/managed/members.ts';
import { REQUEST_STATES } from '../../../src/advertising/managed/request.ts';
import { MANAGED_PLATFORMS, type ManagedPlatform } from '../../../src/advertising/managed/rules.ts';
import {
  type AdsTaskCode,
  putAdsTask,
  TASKS,
  type TaskParams,
  tenantTasks,
} from '../../../src/advertising/managed/tasks.ts';
import { trades } from '../../../src/advertising/managed/trades.ts';
import { testApp } from '../../../src/testing.ts';
import { supportSession } from '../../device/support.ts';
import { crmWorkspace, type Member, ROLE_IDS, type Workspace } from '../../procedures/support.ts';
import { removeSupportStaff } from '../../support/staff-member.ts';
import { managedCase } from './attacks/cases.ts';
import { actor, later, NOW, type RawRequest } from './support.ts';

const app = testApp();
const scratch = scratchDatabases('erp_ads_details_');
let ws: Workspace;
let other: Workspace;

beforeAll(async () => {
  const scratchDb = await scratch.createMigrated();
  for (const [name, url] of Object.entries(scratchDb.env)) vi.stubEnv(name, url);
  ws = await crmWorkspace();
  other = await crmWorkspace();
  for (const { tenantId } of [ws, other]) await grantTenantFeature(tenantId, 'advertising.managed');
}, SCRATCH_TIMEOUT_MS);
afterAll(() => vi.unstubAllEnvs());
// Registered last, so it runs first: the staff member lies in the scratch database.
afterAll(removeSupportStaff);

const platformSql = (text: string, params: unknown[] = []) =>
  withConn('admin', 'platform', (c) => c.query<Record<string, unknown>>(text, params));
const own = (at: Workspace, text: string, params: unknown[] = []) =>
  inTenant(
    'migrator',
    'tenant',
    at.tenantId,
    (c) => c.query<Record<string, unknown>>(text, params),
    true,
  );

beforeEach(async () => {
  for (const at of [ws, other]) {
    await own(at, 'delete from tenant.ads_advertisers');
    await own(at, 'delete from tenant.ads_account_requests');
    await own(at, 'delete from tenant.legal_entities');
  }
  await platformSql('delete from platform.ads_tasks');
});

const FULL = {
  legal_name: 'Tenant GmbH',
  country: 'DE',
  street: 'Hafen 1',
  city: 'Hamburg',
  region: 'HH',
  postal_code: '20457',
  phone: '+49 40 1234567',
  website_url: 'https://tenant.example/',
  time_zone: 'Europe/Berlin',
  trade: 'bakery',
} satisfies Record<DetailMember, string>;
/** What was sent for `FULL`, as the request keeps it (`SentAdvertiser`). */
const SENT = {
  legalName: 'Tenant GmbH',
  websiteUrl: 'https://tenant.example/',
  trade: 'bakery',
  phone: '+49 40 1234567',
  street: 'Hafen 1',
  city: 'Hamburg',
  region: 'HH',
  postalCode: '20457',
  country: 'DE',
};

const call = async <T>(at: Workspace, name: string, input?: unknown, m?: Member) => {
  const member = m ?? at.members.admin;
  const res = await app.as(member.session, at.host).call(`advertising.details.${name}`, input);
  return { status: res.status, data: res.data as T };
};
async function get(at = ws, member?: Member): Promise<AdvertisingDetails> {
  const res = await call<AdvertisingDetails>(at, 'get', undefined, member);
  expect(res.status, inspect(res.data)).toBe(200);
  return res.data;
}
async function set(values: Partial<Record<DetailMember, string | null>>, at = ws) {
  const res = await call<Record<string, unknown>>(at, 'set', { values });
  expect(res.status, inspect(res.data)).toBe(200);
  return res.data;
}
async function request(platform: ManagedPlatform, over: RawRequest = {}, at = ws): Promise<string> {
  const accountId = newId();
  const row = {
    tenant_id: at.tenantId,
    platform,
    account_id: accountId,
    marker: 'abcdefgh2345',
    state: 'ready',
    wanted_by: 'choice',
    ...over,
  };
  const { text, params } = insertSql('ads_account_requests', row as never);
  await own(at, text, params);
  return accountId;
}
const task = (
  code: AdsTaskCode,
  platform: ManagedPlatform | null,
  over: { params?: TaskParams; now?: string; at?: Workspace } = {},
) =>
  putAdsTask({
    tenantId: (over.at ?? ws).tenantId,
    platform,
    code,
    params: over.params ?? null,
    now: over.now ?? NOW,
  });
const tasksOf = (at = ws) =>
  platformSql(
    `select "for", code, platform, params, state, count from platform.ads_tasks
      where tenant_id = $1::uuid order by code, platform`,
    [at.tenantId],
  );
const traces = (at = ws) =>
  own(
    at,
    `select 'audit' as kind, detail::text as text from tenant.audit_log
      where action like 'advertising.%'
     union all select 'event', payload::text from tenant.outbox where topic like 'advertising.%'`,
  );
const known = (details: AdvertisingDetails) =>
  Object.fromEntries(DETAIL_MEMBERS.map((member) => [member, details.members[member].value]));

describe('the lists of the contract are those of the server', () => {
  it('members, needs, platforms and sources, each with its text', () => {
    expect(ADVERTISING_DETAIL_MEMBERS).toEqual(DETAIL_MEMBERS);
    expect(Object.keys(en.member)).toEqual([...DETAIL_MEMBERS]);
    expect(Object.keys(en.source)).toEqual([...ADVERTISING_DETAIL_SOURCES]);
    expect([...ADVERTISING_PLATFORMS].sort()).toEqual([...MANAGED_PLATFORMS].sort());
    const ofTenant = Object.entries(TASKS).filter(([, rule]) => rule.for === 'tenant');
    expect([...ADVERTISING_NEEDS]).toEqual(ofTenant.map(([code]) => code));
  });
});

describe('read and change', () => {
  it('nothing known, then a part, then all of it, then a member taken back', async () => {
    const empty = ['legal_name', 'country', 'street', 'city', 'website_url', 'time_zone', 'trade'];
    const first = await get();
    expect(first.missing).toEqual(empty);
    expect(first.members.city).toEqual({
      label: 'City',
      value: null,
      source: null,
      sourceText: null,
    });

    const { trade, time_zone, ...part } = FULL;
    expect(await set(part)).toEqual({ ok: true, missing: ['time_zone', 'trade'] });
    // From another source, which is said beside it.
    await own(
      ws,
      `insert into tenant.legal_entities (tenant_id, id, code, legal_name, address, base_currency,
         time_zone, is_default) values ($1::uuid, $2::uuid, 'A', 'Entity AB', '{}', 'EUR',
         'Europe/Stockholm', true)`,
      [ws.tenantId, newId()],
    );
    const second = await get();
    expect(second.missing).toEqual(['trade']);
    expect(second.members.time_zone).toEqual({
      label: 'Time zone',
      value: 'Europe/Stockholm',
      source: 'entity',
      sourceText: 'From the company details',
    });
    expect(second.members.legal_name).toMatchObject({ value: 'Tenant GmbH', source: 'tenant' });

    expect(await set({ trade, time_zone })).toEqual({ ok: true, missing: [] });
    expect(known(await get())).toEqual(FULL);
    expect(await set({ time_zone: null })).toEqual({ ok: true, missing: [] });
    expect((await get()).members.time_zone).toMatchObject({ source: 'entity' });
    // The other workspace has none of it.
    expect((await get(other)).missing).toEqual(empty);
  });

  it('what our staff save while signed in as an admin is not said to be the customer’s word', async () => {
    const { admin } = ws.members;
    await set({ legal_name: 'Tenant GmbH' });
    const session = { ...admin.session, ...(await supportSession(app, admin.userId, ws)) };
    const saved = await call(ws, 'set', { values: { city: 'Hamburg' } }, { ...admin, session });
    expect(saved.status, inspect(saved.data)).toBe(200);
    const { members } = await get();
    expect(members.city).toMatchObject({ source: 'staff', sourceText: en.source.staff });
    expect(members.legal_name.source).toBe('tenant');
  });

  it('a website without https is missing but for TikTok alone', async () => {
    const plain = { ...FULL, website_url: 'http://tenant.example/' };
    expect(await set(plain)).toEqual({ ok: true, missing: ['website_url'] });
    await request('tiktok');
    expect((await get()).missing).toEqual([]);
    await request('google');
    expect((await get()).missing).toEqual(['website_url']);
  });

  const INVALID: Record<DetailMember, string> = {
    legal_name: 'ZZ'.repeat(101),
    country: 'ZZ',
    street: '  ',
    city: 'ZZ'.repeat(61),
    region: 'ZZ'.repeat(61),
    postal_code: 'ZZ'.repeat(11),
    phone: 'ZZ call me',
    website_url: 'https://ZZ:word@tenant.example',
    time_zone: 'UTC',
    trade: 'ZZtrade',
  };
  it.each(DETAIL_MEMBERS)('refuses %s that cannot be used, and saves nothing', async (member) => {
    await request('google');
    const before = await traces();
    const values = { ...FULL, [member]: INVALID[member] };
    const res = await call<{ code: string; data: unknown }>(ws, 'set', { values });
    expect(res).toMatchObject({ status: 422, data: { code: 'VALIDATION' } });
    expect(res.data.data).toEqual({ issues: [{ path: member, code: 'invalid' }] });
    expect(inspect(res.data, { depth: null })).not.toContain('ZZ');
    expect(await own(ws, 'select 1 from tenant.ads_advertisers')).toEqual([]);
    expect([await traces(), await tasksOf()]).toEqual([before, []]);
  });

  it('names every member that cannot be used, and takes no other name and no other type', async () => {
    const res = await call<{ data: unknown }>(ws, 'set', { values: INVALID });
    const issues = DETAIL_MEMBERS.map((path) => ({ path, code: 'invalid' }));
    expect(res.data.data).toEqual({ issues });
    for (const input of [
      { values: { trade_allowed: 'gambling' } },
      { values: { city: 7 } },
      { values: FULL, source: 'staff' },
      { values: FULL, tenantId: other.tenantId },
      {},
    ]) {
      const refused = await call<{ code: string }>(ws, 'set', input);
      expect([refused.status, refused.data.code], inspect(input)).toEqual([400, 'BAD_REQUEST']);
      expect(inspect(refused.data, { depth: null })).not.toContain('gambling');
    }
    expect(await own(ws, 'select 1 from tenant.ads_advertisers')).toEqual([]);
  });
});

describe('the task of the tenant', () => {
  const open = async () => (await tenantTasks(ws.tenantId)).map(({ params }) => params.missing);

  it('appears once for everything that is missing, changes and ends', async () => {
    const { trade, city, ...part } = FULL;
    // No platform is wanted yet, or not any more: nobody is asked.
    await set(part);
    await request('meta', { state: 'refused' });
    await request('microsoft', { state: 'left' });
    await set({ region: 'Hamburg' });
    expect(await tasksOf()).toEqual([]);

    await request('google');
    await request('linkedin', { state: 'waiting', reason: 'details', reason_since: NOW });
    await set({ region: 'HH' });
    const asked = { for: 'tenant', code: 'advertiser_data', platform: null, state: 'open' };
    expect(await tasksOf()).toEqual([
      { ...asked, params: { missing: ['city', 'trade'] }, count: 1 },
    ]);
    await set({ region: 'Hamburg' });
    expect(await tasksOf()).toMatchObject([{ count: 1 }]);
    await set({ city });
    expect(await open()).toEqual([['trade']]);
    await set({ trade });
    expect(await tasksOf()).toMatchObject([{ code: 'advertiser_data', state: 'done' }]);
    await set({ website_url: 'http://tenant.example' });
    expect(await open()).toEqual([['website_url']]);
  });

  it('follows a change of another source, and is not shown when nothing is missing any more', async () => {
    const { country, ...rest } = FULL;
    await request('google');
    await set(rest);
    expect((await get()).needs).toMatchObject([{ code: 'advertiser_data', missing: ['country'] }]);
    await own(
      ws,
      `insert into tenant.legal_entities (tenant_id, id, code, legal_name, country, address,
         base_currency, time_zone, is_default) values ($1::uuid, $2::uuid, 'A', 'E', 'DE', '{}',
         'EUR', 'UTC', true)`,
      [ws.tenantId, newId()],
    );
    expect(await get()).toMatchObject({ missing: [], needs: [] });
    // Reading writes nothing; whoever learns of the change ends it.
    expect(await open()).toEqual([['country']]);
    const followed = await followDetails(ws.db, { changed: [], now: later(5) });
    expect(followed).toEqual({ missing: [], laterOnly: false });
    expect(await open()).toEqual([]);
  });
});

describe('when an account exists', () => {
  const WITH = ['made', 'open', 'leaving'];
  const facts = { external_id: '7000000001', made_how: 'api', made_at: NOW };

  it.each(REQUEST_STATES)('%s', async (state) => {
    const exists = WITH.includes(state);
    const accountId = await request('google', {
      state,
      ...(state === 'waiting' ? { reason: 'funds', reason_since: NOW } : {}),
      ...(['sending', 'unknown'].includes(state) ? { sent_at: NOW, attempt: 1 } : {}),
      ...(exists ? facts : {}),
      ...(state === 'leaving' ? { leave_at: NOW } : {}),
    });
    await set(FULL);
    expect((await get()).laterOnly).toBe(exists);
    expect(await set({ city: 'Berlin' })).toEqual(
      exists ? { ok: true, laterOnly: true } : { ok: true, missing: [] },
    );
    // Nothing changed: nobody is told again.
    await set({ city: 'Berlin' });
    const params = { accountId, changed: ['city'] };
    expect(await tasksOf()).toEqual(
      exists
        ? [
            {
              for: 'staff',
              code: 'details_changed',
              platform: 'google',
              params,
              state: 'open',
              count: 2,
            },
          ]
        : [],
    );
  });

  it('one task for each account; it names what changed before, too, and tells nothing of what it cannot compare', async () => {
    await set(FULL);
    const google = await request('google', { state: 'open', ...facts, advertiser: SENT });
    const ours = { ...SENT, street: 'Ours 1', city: 'Oslo', trade: 'Services', ours: true };
    const microsoft = await request('microsoft', {
      state: 'made',
      ...{ ...facts, external_id: '7000000002' },
      advertiser: { ...ours, phone: null },
    });
    await set({ legal_name: 'New GmbH' });
    await set({ time_zone: 'Europe/Vienna' });
    expect((await tasksOf()).map(({ platform, params }) => [platform, params])).toEqual([
      ['google', { accountId: google, changed: ['legal_name', 'time_zone'] }],
      ['microsoft', { accountId: microsoft, changed: ['legal_name', 'phone', 'time_zone'] }],
    ]);
  });

  it('a task that was lost after the save is put again from the event alone', async () => {
    await set(FULL);
    const accountId = await request('google', { state: 'open', ...facts, advertiser: SENT });
    // The process dies between the two: the data is saved, and nobody is told. The same call again
    // changes nothing, so it tells nobody either.
    const values = { city: 'Berlin', trade: null };
    await saveDetails(ws.db, actor, { values, source: 'tenant', now: NOW });
    await set(values);
    expect((await tasksOf()).map(({ code }) => code)).toEqual(['advertiser_data']);
    const events = await own(
      ws,
      `select payload from tenant.outbox where topic = $1 order by created_at desc, id desc limit 1`,
      [DETAILS_CHANGED],
    );
    const [changed] = events.map(({ payload }) => (payload as { members: DetailMember[] }).members);
    if (!changed) throw new Error('no event was written');
    expect(await followDetails(ws.db, { changed, now: later(5) })).toEqual({
      missing: ['trade'],
      laterOnly: true,
    });
    expect(await tasksOf()).toMatchObject([
      { code: 'advertiser_data', count: 1 },
      { code: 'details_changed', params: { accountId, changed: ['city', 'trade'] }, count: 1 },
    ]);
  });

  it(managedCase('M6-11').title, async () => {
    managedCase('M6-11');
    await set(FULL);
    await request('google', { state: 'open', ...facts, advertiser: SENT });
    expect(await set({ trade: 'gambling' })).toEqual({ ok: true, laterOnly: true });
    const [found, ...more] = await tasksOf();
    expect(more).toEqual([]);
    expect(found).toMatchObject({ for: 'staff', code: 'details_changed', platform: 'google' });
    expect(found?.params).toMatchObject({ changed: ['trade'] });
    expect(inspect(await tasksOf(), { depth: null })).not.toContain('gambling');
    expect(inspect(await traces(), { depth: null })).not.toContain('gambling');
    const [row] = await own(ws, `select advertiser from tenant.ads_account_requests`);
    expect(row?.advertiser).toEqual(SENT);
  });
});

describe('the customer’s screen needs no second call', () => {
  const PAGE = '610000000000001';
  const page = {
    identity_id: PAGE,
    identity_state: 'asked',
    identity_proof: 'signed_in',
    identity_asked_at: later(10),
    identity_wanted: { id: PAGE, name: 'Bakery Page', proof: 'signed_in', at: NOW },
  };
  const made = { state: 'made', external_id: '7111111111111111111', made_how: 'api' };
  const waits = (reason: string) => ({ state: 'waiting', reason, reason_since: later(5) });
  /** The need, the platform of its task, that of the request, and the request's row. */
  const NEEDS: Record<
    AdvertisingNeed['code'],
    { platform: ManagedPlatform | null; at: ManagedPlatform; row: RawRequest; has: object }
  > = {
    advertiser_data: {
      platform: null,
      at: 'google',
      row: waits('details'),
      has: { missing: ['trade'], since: later(5), accountId: null, platformName: null },
    },
    page_choose: {
      platform: 'meta',
      at: 'meta',
      row: waits('identity'),
      has: { since: later(5), platformName: 'Meta (Facebook and Instagram)' },
    },
    page_access: {
      platform: 'meta',
      at: 'meta',
      row: { ...waits('identity'), ...page },
      has: {
        since: later(10),
        pageName: 'Bakery Page',
        platformName: 'Meta (Facebook and Instagram)',
        link: 'https://business.facebook.com/latest/settings',
      },
    },
    tiktok_link: {
      platform: 'tiktok',
      at: 'tiktok',
      row: { ...made, made_at: later(3), ...page },
      has: { since: later(3), pageName: 'Bakery Page', platformName: 'TikTok' },
    },
    verification: {
      platform: 'google',
      at: 'google',
      row: { ...made, made_at: later(3) },
      has: { since: later(3), platformName: 'Google Ads' },
    },
    not_possible: {
      platform: 'linkedin',
      at: 'linkedin',
      row: { state: 'refused', barred_at: later(7) },
      has: { since: later(7), platformName: 'LinkedIn' },
    },
    platform_not_possible: {
      platform: null,
      at: 'google',
      row: { state: 'refused' },
      has: { since: null, accountId: null, platformName: null },
    },
  };

  it.each(ADVERTISING_NEEDS)(
    '%s: what to do, where, for which account and since when',
    async (code) => {
      const { platform, at, row, has } = NEEDS[code];
      const accountId = await request(at, row);
      await set(code === 'advertiser_data' ? { ...FULL, trade: null } : FULL);
      if (code !== 'advertiser_data') await task(code, platform);
      const { needs } = await get();
      expect(needs).toEqual([
        {
          code,
          text: en.task[code],
          platform,
          platformName: null,
          accountId,
          missing: [],
          link: null,
          pageName: null,
          since: null,
          lookedAt: null,
          nextLookAt: null,
          ...has,
        },
      ]);
    },
  );

  /** The parts of TADMS34 that are data: each with the member of the answer that holds it. */
  const PARTS: [
    part: string,
    holds: (answer: AdvertisingDetails, need: AdvertisingNeed) => boolean,
  ][] = [
    ['one thing at a time, the oldest first', ({ needs }, need) => needs[0] === need],
    ['what we need and why, in words', (_, { text }) => text.length > 20],
    ['the form, filled in as far as known', ({ members }) => members.city.value === 'Hamburg'],
    ['each value with its source', ({ members: { city } }) => city.sourceText !== null],
    [
      'a label for every member',
      ({ members }) =>
        DETAIL_MEMBERS.every((member) => members[member].label === en.member[member]),
    ],
    [
      'the five of the address, together',
      ({ members }) =>
        (['country', 'street', 'city', 'region', 'postal_code'] as const).every(
          (m) => m in members,
        ),
    ],
    [
      'the trades to choose from',
      (answer) =>
        answer.trades.length === trades().length && answer.trades.every(({ label }) => label.en),
    ],
    [
      'which members are missing',
      ({ missing }, need) =>
        need.code !== 'advertiser_data' || need.missing.join() === missing.join(),
    ],
    [
      'at which platform',
      ({ needs }) =>
        needs.every(
          ({ platform, platformName }) => (platform === null) === (platformName === null),
        ),
    ],
    ['where to accept our request', (_, need) => need.code !== 'page_access' || need.link !== null],
    ['which Page', (_, need) => need.code !== 'page_access' || need.pageName !== null],
    [
      '"I have done it": the account to look at',
      (_, need) => !['page_access', 'tiktok_link'].includes(need.code) || need.accountId !== null,
    ],
    [
      'the time of the last look and of the next',
      (_, need) => 'lookedAt' in need && 'nextLookAt' in need,
    ],
    [
      'what can never be changed, before it is saved',
      ({ fixedForever }) =>
        fixedForever.map(({ member }) => member).join() === 'time_zone,currency' &&
        fixedForever.every(({ platforms }) => platforms[0]?.name === 'Google Ads'),
    ],
    [
      'that a change is for later only',
      ({ laterOnly }, need) => laterOnly === ['tiktok_link', 'verification'].includes(need.code),
    ],
    ['whether I may act, else who may', ({ mayChange, admins }) => mayChange && !admins.length],
  ];
  it('every part of it is in the answer, for a tenant with each of the needs', async () => {
    for (const code of ADVERTISING_NEEDS) {
      const { platform, at, row } = NEEDS[code];
      await request(at, row);
      await set(code === 'advertiser_data' ? { ...FULL, trade: null } : FULL);
      if (code !== 'advertiser_data') await task(code, platform);
      const answer = await get();
      for (const [part, holds] of PARTS) {
        expect(holds(answer, answer.needs[0] as AdvertisingNeed), `${code}: ${part}`).toBe(true);
      }
      await own(ws, 'delete from tenant.ads_account_requests');
      await platformSql('delete from platform.ads_tasks');
    }
  });

  it('several: the oldest first, each with the account of its platform', async () => {
    const meta = await request('meta', waits('identity'));
    const google = await request('google', { ...made, made_at: NOW });
    await set(FULL);
    await task('verification', 'google', { now: later(2) });
    await task('page_choose', 'meta', { now: later(1) });
    const { needs } = await get();
    expect(needs.map(({ code, accountId }) => [code, accountId])).toEqual([
      ['page_choose', meta],
      ['verification', google],
    ]);
  });

  it('the data are waited for since the first platform asked, a Page since it was seen to be gone', async () => {
    await request('google', { ...waits('details'), reason_since: later(9) });
    await request('linkedin', waits('details'));
    await set({ ...FULL, trade: null });
    expect((await get()).needs).toMatchObject([{ code: 'advertiser_data', since: later(5) }]);
    // The list of its owner no longer has the Page; then there is no Page at all.
    const seen = { identity_missing_at: later(6), identity_changed_at: later(7) };
    await request('meta', { ...made, made_at: NOW, identity_id: PAGE, ...seen });
    await task('page_choose', 'meta');
    const since = async () => (await get()).needs.find(({ code }) => code === 'page_choose')?.since;
    expect(await since()).toBe(later(6));
    await own(
      ws,
      'update tenant.ads_account_requests set identity_id = null, identity_missing_at = null',
    );
    expect(await since()).toBe(later(7));
  });

  it('access that its owner took back is waited for since then; a name of another Page is not shown', async () => {
    await set(FULL);
    await request('meta', {
      ...{ ...made, made_at: NOW },
      ...page,
      identity_state: 'none',
      identity_none_at: later(30),
      identity_wanted: { id: '610000000000009', name: 'Another', proof: 'staff', at: NOW },
    });
    await task('page_access', 'meta');
    expect((await get()).needs).toMatchObject([{ since: later(30), pageName: null }]);
  });

  it('nothing needed: an empty list and no member missing', async () => {
    await request('google');
    await set(FULL);
    expect(await get()).toMatchObject({ needs: [], missing: [], laterOnly: false });
  });
});

describe('attacks', () => {
  it(managedCase('M7-4').title, async () => {
    managedCase('M7-4');
    await platformSql(
      `insert into platform.ads_managed_settings (key, value)
       values ('tiktokTrades', '{"locksmith": "290101"}')`,
    );
    await request('tiktok', { state: 'refused', barred_at: NOW });
    await set({ ...FULL, trade: 'locksmith' });
    await task('trade_check', 'tiktok');
    await platformSql(
      `update platform.ads_tasks set state = 'done', done_at = $2::timestamptz, answer = 'refuse',
              note = 'ZZNOTE' where tenant_id = $1::uuid`,
      [ws.tenantId, NOW],
    );
    await task('page_check', 'meta');
    await request('meta', { state: 'waiting', reason: 'identity', reason_since: NOW }, other);
    await set({ ...FULL, legal_name: 'ZZOTHER GmbH', trade: null }, other);
    await task('page_choose', 'meta', { at: other });

    const answer = await get();
    const text = JSON.stringify(answer);
    for (const word of ['ZZNOTE', '290101', 'ZZOTHER', 'page_check', other.tenantId]) {
      expect(text).not.toContain(word);
    }
    expect(answer.needs).toEqual([]);
    expect(answer.members.trade).toMatchObject({ value: 'locksmith', source: 'tenant' });
    expect(answer.missing).toEqual([]);
    expect(answer.trades.map((trade) => Object.keys(trade).sort().join())).toEqual(
      trades().map(() => 'key,label'),
    );
    const theirs = (await get(other)).needs.map(({ code }) => code);
    expect(theirs.sort()).toEqual(['advertiser_data', 'page_choose']);
  });

  it(managedCase('M8-2').title, async () => {
    managedCase('M8-2');
    await request('google');
    const system = { userId: null, staffId: null, requestId: 'test' };
    const member = ws.mover;
    await setUserRoles(ws.db, system, member.userId, [ROLE_IDS.admin]);
    const change = (city: string) => call(ws, 'set', { values: { ...FULL, city } }, member);
    expect((await change('Hamburg')).status).toBe(200);
    const before = [await traces(), await tasksOf()];
    await setUserRoles(ws.db, system, member.userId, [ROLE_IDS.sales]);
    expect(await change('Hijack')).toMatchObject({ status: 403, data: { code: 'FORBIDDEN' } });
    expect((await get()).members.city.value).toBe('Hamburg');
    expect([await traces(), await tasksOf()]).toEqual(before);
  });
});
