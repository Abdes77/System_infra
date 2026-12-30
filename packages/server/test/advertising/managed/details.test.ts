// What a platform is told about the customer (Q41.1215): where each member comes from and in which
// order, what is missing, when Stripe is asked, and that no value reaches an audit row, an event or
// a log line. Stripe is the stand-in of tools/stripe-mock, its customers name real organizations.
import { inspect } from 'node:util';
import { getTenantDb, platformApi, type TenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startStripeMock } from '../../../../../tools/stripe-mock/server.mjs';
import { inTenant } from '../../../../db/test/contract/support.ts';
import {
  advertiserDetails,
  DETAIL_MEMBERS,
  type DetailMember,
  type Details,
  missingFor,
  readDetails,
  saveDetails,
  sentAdvertiser,
} from '../../../src/advertising/managed/details.ts';
import { type ManagedPlatform, PLATFORM_RULES } from '../../../src/advertising/managed/rules.ts';
import { createStripeClient } from '../../../src/billing/stripe.ts';
import { managedCase } from './attacks/cases.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const NOW = '2027-03-01T10:00:00.000Z';
const PLATFORMS = Object.keys(PLATFORM_RULES) as ManagedPlatform[];
const actor = { userId: newId(), staffId: null, requestId: 'test.ads.details' };
const staff = { userId: null, staffId: newId(), requestId: 'test.ads.details.staff' };

let mock: Awaited<ReturnType<typeof startStripeMock>>;
let stripe: Stripe;
const tenants: TestTenant[] = [];

beforeAll(async () => {
  mock = await startStripeMock({ port: 0, deliver: async () => ({ status: 200 }) });
  stripe = createStripeClient({ mockUrl: mock.url });
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await mock.close();
  const ids = tenants.map((t) => t.tenantId);
  await withConn('migrator', 'platform', async (c) => {
    await c.query('delete from auth.organization where id = any($1::uuid[])', [ids]);
  });
  for (const id of ids) await purgeTenant(id);
});

async function fresh(): Promise<{ t: TestTenant; db: TenantDb }> {
  const t = await createTestTenant();
  tenants.push(t);
  return { t, db: getTenantDb(t.tenantId) };
}
const admin = <R>(t: TestTenant, sql: string, params: unknown[] = []) =>
  inTenant('admin', t.target, t.tenantId, (c) => c.query(sql, params), true) as unknown as Promise<
    R[]
  >;

// ---------- the sources: each writes the values it is given ----------

type Values = Partial<Record<DetailMember, string>>;

const setEntity = (t: TestTenant, v: Values, line2?: string) =>
  admin(
    t,
    `insert into tenant.legal_entities
       (tenant_id, id, code, legal_name, country, address, base_currency, time_zone, is_default)
     values ($1::uuid, $2::uuid, 'A', $3, $4, $5::text::jsonb, 'EUR', $6, true)`,
    [
      t.tenantId,
      newId(),
      v.legal_name ?? '',
      v.country ?? null,
      JSON.stringify({
        line1: v.street,
        line2,
        city: v.city,
        region: v.region,
        postalCode: v.postal_code,
      }),
      v.time_zone ?? 'UTC',
    ],
  );

/** A customer at the stand-in, named by the tenant's organization. */
async function setStripe(t: TestTenant, v: Values, line2?: string): Promise<string> {
  const address = {
    country: v.country,
    line1: v.street,
    line2,
    city: v.city,
    state: v.region,
    postal_code: v.postal_code,
  };
  const customer = await stripe.customers.create({
    ...(v.legal_name === undefined ? {} : { name: v.legal_name }),
    address: Object.fromEntries(Object.entries(address).filter(([, text]) => text !== undefined)),
  });
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into auth.organization (id, name, slug, created_at, stripe_customer_id)
       values ($1::uuid, 'Test', $2, now(), $3)`,
      [t.tenantId, t.subdomain, customer.id],
    ),
  );
  return customer.id;
}

async function setDomain(t: TestTenant, hostname: string, active = true): Promise<void> {
  await platformApi().domain_request(t.tenantId, hostname);
  if (active) await platformApi().domain_activate(t.tenantId, hostname);
}
/** A website that the crawl reads; `core`: whether the workspace has `knowledge.core`. */
async function setKnowledge(t: TestTenant, host: string, core = true): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, jsonb_build_object('knowledge.core', $2::boolean))`,
      [t.tenantId, core],
    ),
  );
  await admin(
    t,
    `insert into tenant.knowledge_sources (tenant_id, id, kind, url, host, status)
     values ($1::uuid, $2::uuid, 'website', $3, $4, 'ready')`,
    [t.tenantId, newId(), `https://${host}/`, host],
  );
}
const save = (db: TenantDb, values: Parameters<typeof saveDetails>[2]['values']) =>
  saveDetails(db, actor, { values, source: 'tenant', now: NOW });

const ADDRESS = ['country', 'street', 'city', 'region', 'postal_code'] as const;
const STRIPE = ['legal_name', ...ADDRESS] as const;
/** What each source holds; every text names its source. */
const HELD = {
  tenant: {
    legal_name: 'Tenant GmbH',
    country: 'DE',
    street: 'Tenant 1',
    city: 'Tenant City',
    region: 'Tenant Region',
    postal_code: 'T 1',
    phone: '+49 30 1234567',
    website_url: 'https://tenant.example/',
    time_zone: 'Europe/Berlin',
    trade: 'bakery',
  },
  entity: {
    legal_name: 'Entity AB',
    country: 'SE',
    street: 'Entity 1',
    city: 'Entity City',
    region: 'Entity Region',
    postal_code: 'E 1',
    time_zone: 'Europe/Stockholm',
  },
  stripe: {
    legal_name: 'Stripe Inc',
    country: 'US',
    street: 'Stripe 1',
    city: 'Stripe City',
    region: 'Stripe Region',
    postal_code: 'S 1',
  },
} satisfies Record<string, Values>;

const without = (values: Values, member: DetailMember): Values => {
  const { [member]: _, ...rest } = values;
  return rest;
};
/** `{ member: value }` of what is known. */
const valuesOf = ({ members }: Pick<Details, 'members'>): Values =>
  Object.fromEntries(
    DETAIL_MEMBERS.map((m) => [m, members[m].value]).filter(([, value]) => value !== null),
  );
const sourcesOf = ({ members }: Details) =>
  Object.fromEntries(
    DETAIL_MEMBERS.map((m) => [m, members[m].source]).filter(([, source]) => source !== null),
  );
const all = (values: Values, source: string) =>
  Object.fromEntries(Object.keys(values).map((member) => [member, source]));

/** Details made by hand, for the rules that read no database. */
const madeOf = (values: Values): Details => ({
  members: Object.fromEntries(
    DETAIL_MEMBERS.map((m) => [
      m,
      values[m] === undefined
        ? { value: null, source: null }
        : { value: values[m], source: 'tenant' },
    ]),
  ) as Details['members'],
  version: 1,
  tradeAllowed: null,
});

describe('where each member comes from', () => {
  it('nothing known: no value, no source, version 0, and nothing is written', async () => {
    const { t, db } = await fresh();
    const details = await readDetails(db, { stripe });
    expect(valuesOf(details)).toEqual({});
    expect(sourcesOf(details)).toEqual({});
    expect(details).toMatchObject({ version: 0, tradeAllowed: null });
    expect(
      await admin(t, 'select 1 from tenant.ads_advertisers where tenant_id = $1', [t.tenantId]),
    ).toHaveLength(0);
  });

  it.each(['tenant', 'staff'] as const)('saved by %s alone', async (source) => {
    const { db } = await fresh();
    await saveDetails(db, source === 'staff' ? staff : actor, {
      values: HELD.tenant,
      source,
      now: NOW,
    });
    const details = await readDetails(db, { stripe });
    expect(valuesOf(details)).toEqual(HELD.tenant);
    expect(sourcesOf(details)).toEqual(all(HELD.tenant, source));
  });

  it('the legal entity alone, and Stripe alone; the second line belongs to the street', async () => {
    const one = await fresh();
    await setEntity(one.t, HELD.entity, 'Floor 2');
    const entity = await readDetails(one.db, { stripe });
    expect(valuesOf(entity)).toEqual({ ...HELD.entity, street: 'Entity 1, Floor 2' });
    expect(sourcesOf(entity)).toEqual(all(HELD.entity, 'entity'));

    const two = await fresh();
    await setStripe(two.t, HELD.stripe, 'Floor 3');
    const customer = await readDetails(two.db, { stripe });
    expect(valuesOf(customer)).toEqual({ ...HELD.stripe, street: 'Stripe 1, Floor 3' });
    expect(sourcesOf(customer)).toEqual(all(HELD.stripe, 'stripe'));
  });

  it('saved before entity before Stripe, each pair and each member alone', async () => {
    // The three name one place but for this member, each with a value of its own for it.
    for (const member of STRIPE) {
      const place = { ...HELD.tenant, country: 'US' };
      const at = (source: 'entity' | 'stripe') => ({ ...place, [member]: HELD[source][member] });
      const { t, db } = await fresh();
      await setStripe(t, at('stripe'));
      await save(db, { ...place, [member]: null });
      const known = async () => (await readDetails(db, { stripe })).members[member];
      expect(await known(), member).toEqual({ value: HELD.stripe[member], source: 'stripe' });
      await setEntity(t, at('entity'));
      expect(await known(), member).toEqual({ value: HELD.entity[member], source: 'entity' });
      await save(db, { [member]: HELD.tenant[member] });
      expect(await known(), member).toEqual({ value: HELD.tenant[member], source: 'tenant' });
    }
    const { t, db } = await fresh();
    await setEntity(t, HELD.entity);
    await save(db, { ...HELD.tenant, time_zone: null });
    expect((await readDetails(db, { stripe })).members.time_zone.source).toBe('entity');
  });

  it('entity before Stripe: Stripe fills only what the entity does not have', async () => {
    const { t, db } = await fresh();
    await setEntity(t, without(HELD.entity, 'street'), 'Floor 2');
    await setStripe(t, { ...HELD.entity, legal_name: 'Stripe Inc', street: 'Stripe 1' });
    const details = await readDetails(db, { stripe });
    // A second line alone is no street.
    expect(valuesOf(details)).toEqual({ ...HELD.entity, street: 'Stripe 1' });
    expect(details.members.street.source).toBe('stripe');
  });

  describe('an address is one place', () => {
    const { legal_name: _, time_zone: __, ...sweden } = HELD.entity;
    const { legal_name: ___, ...america } = HELD.stripe;
    const { country: ____, ...noCountry } = sweden;
    /** What is saved, what the entity and Stripe hold, and the address that is known. */
    const cases: [string, Values, Values, Values, Values][] = [
      [
        'a country of the entity, a street of Stripe',
        {},
        { country: 'SE' },
        america,
        { country: 'SE' },
      ],
      ['another country saved', { country: 'DE' }, sweden, {}, { country: 'DE' }],
      ['another street saved', { street: 'New 1' }, sweden, {}, { street: 'New 1' }],
      ['another city saved', { city: 'Berlin' }, sweden, america, { city: 'Berlin' }],
      [
        'nothing in common',
        {},
        { street: 'Entity 1', city: 'Entity City' },
        { country: 'US', postal_code: 'S 1' },
        { street: 'Entity 1', city: 'Entity City' },
      ],
      ['the next source is the saved place', { country: 'US' }, sweden, america, america],
      ['a gap that a person closed', { country: 'SE' }, noCountry, america, sweden],
      [
        'written another way',
        {},
        { ...without(sweden, 'postal_code'), street: 'Hafenweg 2, Haus B' },
        { ...sweden, street: 'HAFENWEG 2 Haus B', city: 'entity  city' },
        { ...sweden, street: 'Hafenweg 2, Haus B' },
      ],
    ];
    it.each(cases)('%s', async (_title, saved, entity, customer, known) => {
      const { t, db } = await fresh();
      await save(db, saved);
      // No name here: so Stripe is asked in each case, and its name counts whatever its address says.
      await setEntity(t, entity);
      await setStripe(t, { ...customer, legal_name: 'Stripe Inc' });
      const details = await readDetails(db, { stripe });
      expect(valuesOf(details)).toEqual({ ...known, legal_name: 'Stripe Inc' });
    });

    it('what was missing and is then saved makes the address whole; it is not asked again', async () => {
      const { t, db } = await fresh();
      await setEntity(t, { ...HELD.entity, country: undefined });
      await save(db, { website_url: HELD.tenant.website_url, trade: 'bakery' });
      expect(missingFor(await readDetails(db, { stripe }), 'google')).toEqual(['country']);
      await save(db, { country: 'SE' });
      expect(missingFor(await readDetails(db, { stripe }), 'google')).toEqual([]);
      // The entity says Sweden and the tenant the US: a Swedish street is not sent as American.
      await save(db, { country: 'US' });
      await admin(t, "update tenant.legal_entities set country = 'SE' where tenant_id = $1", [
        t.tenantId,
      ]);
      expect(missingFor(await readDetails(db, { stripe }), 'google')).toEqual([
        'street',
        'city',
        'region',
        'postal_code',
      ]);
    });
  });

  it('website: saved, then the first custom domain that works, then the crawl address', async () => {
    const { t, db } = await fresh();
    const website = async () => (await readDetails(db, { stripe })).members.website_url;
    await setKnowledge(t, 'crawled.example');
    const crawled = { value: 'https://crawled.example/', source: 'knowledge' };
    expect(await website()).toEqual(crawled);
    // Asked for, but nobody has shown that it is theirs.
    await setDomain(t, `a.${t.subdomain}.example`, false);
    expect(await website()).toEqual(crawled);
    await setDomain(t, `b.${t.subdomain}.example`);
    await setDomain(t, `c.${t.subdomain}.example`);
    const domain = { value: `https://b.${t.subdomain}.example`, source: 'knowledge' };
    expect(await website()).toEqual(domain);
    await save(db, { website_url: HELD.tenant.website_url });
    expect(await website()).toEqual({ value: HELD.tenant.website_url, source: 'tenant' });
    await save(db, { website_url: null });
    expect(await website()).toEqual(domain);
  });

  it('a website of the knowledge base is not known where advertising may not read it', async () => {
    const website = async (db: TenantDb) => (await readDetails(db, { stripe })).members.website_url;
    const off = await fresh();
    await setKnowledge(off.t, 'crawled.example', false);
    expect(await website(off.db)).toEqual({ value: null, source: null });
    const kept = await fresh();
    await setKnowledge(kept.t, 'crawled.example');
    await admin(
      kept.t,
      `insert into tenant.module_settings (tenant_id, module, key, value)
       values ($1::uuid, 'knowledge', 'ai.sends', '"off"'::jsonb)`,
      [kept.t.tenantId],
    );
    expect(await website(kept.db)).toEqual({ value: null, source: null });
  });

  it('a value that cannot be used is not known, and the next source counts', async () => {
    const { t, db } = await fresh();
    const held = { ...without(HELD.entity, 'postal_code'), country: 'EU', legal_name: ' ' };
    await setEntity(t, { ...held, time_zone: 'UTC' });
    const customer = { ...HELD.entity, legal_name: 'Stripe Inc', postal_code: 'x'.repeat(21) };
    await setStripe(t, customer);
    const { members } = await readDetails(db, { stripe });
    expect(members.country).toEqual({ value: 'SE', source: 'stripe' });
    expect(members.postal_code).toEqual({ value: null, source: null });
    expect(members.legal_name).toEqual({ value: 'Stripe Inc', source: 'stripe' });
    expect(members.time_zone).toEqual({ value: null, source: null });
  });

  it('advertiserDetails: website, country, address, zone and trade with their sources', async () => {
    const { t, db } = await fresh();
    await setEntity(t, HELD.entity);
    await save(db, { trade: 'bakery', website_url: 'https://tenant.example/' });
    const entity = (member: keyof typeof HELD.entity) => ({
      value: HELD.entity[member],
      source: 'entity',
    });
    expect(await advertiserDetails(db, { stripe })).toEqual({
      website_url: { value: 'https://tenant.example/', source: 'tenant' },
      trade: { value: 'bakery', source: 'tenant' },
      country: entity('country'),
      street: entity('street'),
      city: entity('city'),
      region: entity('region'),
      postal_code: entity('postal_code'),
      time_zone: entity('time_zone'),
    });
  });
});

describe('Stripe', () => {
  it('is asked once when something it can have is missing, and never otherwise', async () => {
    const { t, db } = await fresh();
    const customer = await setStripe(t, HELD.stripe);
    const asked = vi.spyOn(stripe.customers, 'retrieve');
    const count = async () => {
      asked.mockClear();
      await readDetails(db, { stripe });
      for (const call of asked.mock.calls) expect(call[0]).toBe(customer);
      return asked.mock.calls.length;
    };
    expect(await count()).toBe(1);
    for (const country of ['US', 'CA', 'DE']) {
      const full = { ...HELD.tenant, country };
      await save(db, full);
      expect(await count(), country).toBe(0);
      for (const member of STRIPE) {
        const needed = country !== 'DE' || (member !== 'region' && member !== 'postal_code');
        await save(db, { ...full, [member]: null });
        expect(await count(), `${country} ${member}`).toBe(needed ? 1 : 0);
      }
      // Stripe has none of these, so asking would tell nothing.
      await save(db, { ...full, phone: null, website_url: null, time_zone: null, trade: null });
      expect(await count(), country).toBe(0);
    }
  });

  it('its answer is stored nowhere', async () => {
    const { t, db } = await fresh();
    await setStripe(t, HELD.stripe);
    await save(db, { trade: 'bakery' });
    await readDetails(db, { stripe });
    const [row] = await admin<Record<string, unknown>>(
      t,
      'select * from tenant.ads_advertisers where tenant_id = $1::uuid',
      [t.tenantId],
    );
    expect(row).toMatchObject({ trade: 'bakery', sources: { trade: 'tenant' }, version: 1 });
    const kinds = await admin(
      t,
      `select jsonb_typeof(sources) as kind, sources ->> 'trade' as trade
         from tenant.ads_advertisers where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    expect(kinds).toEqual([{ kind: 'object', trade: 'tenant' }]);
    expect(inspect(row)).not.toContain('Stripe');
  });

  it('that fails, or has deleted the customer, means not known', async () => {
    const { t, db } = await fresh();
    await setStripe(t, HELD.stripe);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const asked = vi.spyOn(stripe.customers, 'retrieve');
    asked.mockResolvedValueOnce({ id: 'cus_1', object: 'customer', deleted: true } as never);
    expect(valuesOf(await readDetails(db, { stripe }))).toEqual({});
    expect(warn).not.toHaveBeenCalled();

    const { errors } = Stripe;
    const secret = { message: 'ZZSTRIPE', code: 'ZZSTRIPE', param: 'ZZSTRIPE' };
    for (const [error, name] of [
      [new Error('ZZSTRIPE'), 'unknown'],
      [new errors.StripeInvalidRequestError(secret as never), 'StripeInvalidRequestError'],
    ] as const) {
      asked.mockRejectedValueOnce(error);
      expect(valuesOf(await readDetails(db, { stripe }))).toEqual({});
      expect(warn.mock.lastCall).toEqual([
        'ads.details_stripe_unread',
        { tenantId: t.tenantId, error: name },
      ]);
    }
    asked.mockRestore();
    // Nobody listens at this address.
    const dead = createStripeClient({ mockUrl: 'http://127.0.0.1:9' });
    expect(valuesOf(await readDetails(db, { stripe: dead }))).toEqual({});
    expect(warn.mock.lastCall?.[1]).toMatchObject({ error: 'StripeConnectionError' });
  });
});

describe('what is missing', () => {
  it.each(PLATFORMS)('%s: every member but the phone, region and code in US and CA', (platform) => {
    for (const country of ['US', 'CA', 'DE', 'GB']) {
      const full: Values = { ...HELD.tenant, country };
      expect(missingFor(madeOf(full), platform)).toEqual([]);
      const american = country === 'US' || country === 'CA';
      for (const member of DETAIL_MEMBERS) {
        const free =
          member === 'phone' || (!american && ['region', 'postal_code'].includes(member));
        expect(missingFor(madeOf(without(full, member)), platform), `${country} ${member}`).toEqual(
          free ? [] : [member],
        );
      }
    }
    expect(missingFor(madeOf({}), platform)).toEqual([
      'legal_name',
      'country',
      'street',
      'city',
      'website_url',
      'time_zone',
      'trade',
    ]);
  });

  it('a website without https is enough for TikTok only', () => {
    for (const website_url of ['http://tenant.example', 'HTTP://tenant.example']) {
      const details = madeOf({ ...HELD.tenant, website_url });
      for (const platform of PLATFORMS) {
        expect(missingFor(details, platform)).toEqual(platform === 'tiktok' ? [] : ['website_url']);
      }
    }
  });

  it('a website whose host has an umlaut is taken, also after 10,000 calls in one process', () => {
    const missing = (website_url: string) =>
      missingFor(madeOf({ ...HELD.tenant, website_url }), 'google');
    const good = ['https://müller-bäckerei.example/über-uns', 'https://xn--mller-kva.example'];
    for (let call = 0; call < 10_000; call += 1) {
      if (missing(good[call % 2] as string).length > 0) throw new Error(`refused at ${call}`);
    }
    for (const website_url of good) expect(missing(website_url)).toEqual([]);
    for (const website_url of ['https://', 'https://exa%mple.example', 'https://a.example:99999']) {
      expect(missing(website_url), website_url).toEqual(['website_url']);
    }
  });

  const good = [
    'Europe/Berlin',
    'America/Argentina/Buenos_Aires',
    'America/Port-au-Prince',
    'Asia/Kolkata',
    'Africa/Dar_es_Salaam',
  ];
  const bad = [
    'UTC',
    'Etc/UTC',
    'Etc/GMT+5',
    'GMT',
    'CET',
    'EST5EDT',
    'US/Pacific',
    '+02:00',
    'Berlin',
    'Europe/Atlantis',
    'Europe/',
    'europe/berlin',
    'Europe/BERLIN',
    ' Europe/Berlin',
    '',
  ];
  it('a zone is one that Intl knows, of the form Region/City', async () => {
    for (const time_zone of good) {
      expect(missingFor(madeOf({ ...HELD.tenant, time_zone }), 'google'), time_zone).toEqual([]);
    }
    for (const time_zone of bad) {
      expect(missingFor(madeOf({ ...HELD.tenant, time_zone }), 'google'), time_zone).toEqual([
        'time_zone',
      ]);
    }
    // Every city that Intl lists passes; what does not is no city.
    const refused = Intl.supportedValuesOf('timeZone').filter(
      (time_zone) => missingFor(madeOf({ ...HELD.tenant, time_zone }), 'google').length > 0,
    );
    expect(refused.filter((name) => name.includes('/') && !name.startsWith('Etc/'))).toEqual([]);
  });

  it('a zone of the legal entity that names no city is not known', async () => {
    const { t, db } = await fresh();
    await setEntity(t, HELD.entity);
    for (const zone of ['UTC', 'Etc/UTC', 'GMT', 'Europe/Atlantis']) {
      await admin(t, 'update tenant.legal_entities set time_zone = $2 where tenant_id = $1::uuid', [
        t.tenantId,
        zone,
      ]);
      const details = await readDetails(db, { stripe });
      expect(details.members.time_zone, zone).toEqual({ value: null, source: null });
      expect(missingFor(details, 'google')).toContain('time_zone');
    }
  });
});

describe('what is sent', () => {
  const own = {
    legalName: 'Tenant GmbH',
    websiteUrl: 'https://tenant.example/',
    trade: 'bakery',
    phone: '+49 30 1234567',
  };
  const theirs = {
    street: 'Tenant 1',
    city: 'Tenant City',
    region: 'Tenant Region',
    postalCode: 'T 1',
    country: 'DE',
  };
  const ours = { street: 'Ours 1', city: 'Our City', region: '', postalCode: '9', country: 'SE' };

  it.each(PLATFORMS)('%s', (platform) => {
    const details = madeOf(HELD.tenant);
    const microsoft = platform === 'microsoft';
    expect(sentAdvertiser(details, platform, ours)).toEqual(
      microsoft ? { ...own, ...ours, ours: true } : { ...own, ...theirs },
    );
    expect(sentAdvertiser(details, platform, null)).toEqual(
      microsoft ? null : { ...own, ...theirs },
    );
  });

  it('what is not needed is empty; what is missing is never sent as a hole', () => {
    const { region, postal_code, phone, ...rest } = HELD.tenant;
    expect(sentAdvertiser(madeOf(rest), 'meta', null)).toMatchObject({
      region: '',
      postalCode: '',
      phone: null,
    });
    expect(() => sentAdvertiser(madeOf(without(HELD.tenant, 'city')), 'meta', null)).toThrow(
      /^missing for meta: city$/,
    );
  });
});

describe('saving', () => {
  const traces = async (t: TestTenant) => ({
    audit: await admin<{ detail: unknown; object_id: string }>(
      t,
      `select detail, object_id from tenant.audit_log
        where tenant_id = $1::uuid and action = 'advertising.details.changed' order by at, id`,
      [t.tenantId],
    ),
    events: await admin<{ payload: unknown }>(
      t,
      `select payload from tenant.outbox
        where tenant_id = $1::uuid and topic = 'advertising.details.changed'
        order by created_at, id`,
      [t.tenantId],
    ),
  });

  it('changes the named members only, with a version, one audit row and one event', async () => {
    const { t, db } = await fresh();
    const first = await save(db, { legal_name: '  Tenant \n GmbH ', city: 'Berlin' });
    expect(first).toEqual({ version: 1, changed: ['legal_name', 'city'] });
    const second = await saveDetails(db, staff, {
      values: { city: 'Hamburg', street: 'Hafen 1', legal_name: 'Tenant GmbH' },
      source: 'staff',
      now: '2027-03-02T10:00:00.000Z',
    });
    expect(second).toEqual({ version: 2, changed: ['street', 'city'] });
    const third = await save(db, { city: null, region: null });
    expect(third).toEqual({ version: 3, changed: ['city'] });
    // Nothing new: no version, no audit row, no event; also for a tenant without a row.
    expect(await save(db, { street: 'Hafen 1', city: null })).toEqual({ version: 3, changed: [] });
    expect(await save(db, {})).toEqual({ version: 3, changed: [] });
    const empty = await fresh();
    expect(await save(empty.db, { city: null })).toEqual({ version: 0, changed: [] });

    const [row] = await admin<Record<string, unknown>>(
      t,
      'select * from tenant.ads_advertisers where tenant_id = $1::uuid',
      [t.tenantId],
    );
    expect(row).toMatchObject({
      legal_name: 'Tenant GmbH',
      street: 'Hafen 1',
      city: null,
      sources: { legal_name: 'tenant', street: 'staff' },
      confirmed_by: actor.userId,
      confirmed_at: new Date(NOW),
      version: 3,
    });
    const { audit, events } = await traces(t);
    expect(audit).toEqual(
      [
        { members: ['legal_name', 'city'], source: 'tenant' },
        { members: ['street', 'city'], source: 'staff' },
        { members: ['city'], source: 'tenant' },
      ].map((detail) => ({ detail, object_id: t.tenantId })),
    );
    expect(events.map((e) => e.payload)).toEqual(
      audit.map(({ detail }) => ({ members: (detail as { members: string[] }).members })),
    );
  });

  it('refuses a time that is no instant in UTC, and writes nothing', async () => {
    const { t, db } = await fresh();
    const values = { city: 'Berlin' };
    await expect(
      saveDetails(db, actor, { values, source: 'tenant', now: '2027-03-02T10:00:00' }),
    ).rejects.toThrow(RangeError);
    expect(await traces(t)).toEqual({ audit: [], events: [] });
  });

  it('two at once: each keeps its members', async () => {
    const { db } = await fresh();
    const answers = await Promise.all([save(db, { city: 'Berlin' }), save(db, { street: 'A 1' })]);
    expect(answers.map((a) => a.version).sort()).toEqual([1, 2]);
    expect(valuesOf(await readDetails(db, { stripe }))).toEqual({ city: 'Berlin', street: 'A 1' });
  });

  const REFUSED: Record<DetailMember, unknown[]> = {
    legal_name: ['', '  ', 'x'.repeat(201), 'a\u0000b', 'a\ud800', 7],
    country: ['de', 'UK', 'EU', 'XX', 'Germany', 'constructor', ''],
    street: ['', 'x'.repeat(201)],
    city: ['', 'x'.repeat(121)],
    region: ['', 'x'.repeat(121)],
    postal_code: ['', 'x'.repeat(21)],
    phone: ['', 'call me', '12', '1'.repeat(41), '+49 30 1234567 or so'],
    website_url: [
      'tenant.example',
      'ftp://tenant.example',
      'javascript:alert(1)',
      'https:tenant.example',
      'https://localhost',
      'https://10.0.0.1/',
      'https://[::1]/',
      'https://me:word@tenant.example',
      'https://tenant.example/a b',
      `https://tenant.example/${'x'.repeat(2048)}`,
    ],
    time_zone: ['UTC', 'Etc/UTC', 'Europe/Atlantis', 'europe/berlin'],
    trade: ['Other', 'unknown-trade', ' bakery', 'constructor', ''],
  };
  it('refuses a value that cannot be used by the name of its member, and stores nothing', async () => {
    const { db } = await fresh();
    await save(db, HELD.tenant);
    for (const member of DETAIL_MEMBERS) {
      for (const value of REFUSED[member]) {
        const error = await save(db, { city: 'Other City', [member]: value }).catch((e) => e);
        expect(error, `${member} ${String(value)}`).toBeInstanceOf(ValidationError);
        expect((error as ValidationError).issues).toEqual([{ path: member, code: 'invalid' }]);
      }
    }
    const error = await save(db, { ZZKEY: 'ZZVALUE' } as never).catch((e) => e);
    expect((error as ValidationError).issues).toEqual([{ path: 'values', code: 'unknown_member' }]);
    const details = await readDetails(db, { stripe });
    expect(valuesOf(details)).toEqual(HELD.tenant);
    expect(details.version).toBe(1);
  });

  it('takes the longest values the table takes, counted in characters', async () => {
    const { db } = await fresh();
    const values = {
      legal_name: '😀'.repeat(200),
      street: 'x'.repeat(200),
      city: 'x'.repeat(120),
      region: 'x'.repeat(120),
      postal_code: 'x'.repeat(20),
      phone: '1'.repeat(40),
      website_url: `https://tenant.example/${'x'.repeat(2025)}`,
    };
    await save(db, values);
    expect(valuesOf(await readDetails(db, { stripe }))).toEqual(values);
  });

  it(managedCase('M1-12').title, async () => {
    const [one, two] = [await fresh(), await fresh()];
    await save(two.db, {
      legal_name: 'Zweite GmbH',
      street: 'Hafenweg 2',
      website_url: 'https://zwei.example',
    });
    await setEntity(two.t, HELD.entity);
    await setStripe(two.t, HELD.stripe);
    await setDomain(two.t, `www.${two.t.subdomain}.example`);
    await setKnowledge(two.t, 'crawled.example');
    const before = await readDetails(two.db, { stripe });
    const asked = vi.spyOn(stripe.customers, 'retrieve');

    const first = await readDetails(one.db, { stripe });
    expect(valuesOf(first)).toEqual({});
    expect(missingFor(first, 'google')).toEqual(
      expect.arrayContaining(['legal_name', 'street', 'website_url']),
    );
    await save(one.db, { legal_name: 'Erste GmbH' });
    expect(valuesOf(await readDetails(one.db, { stripe }))).toEqual({ legal_name: 'Erste GmbH' });
    expect(asked).not.toHaveBeenCalled();

    const last = await readDetails(two.db, { stripe });
    expect(last).toEqual(before);
    expect(last.members.legal_name.value).toBe('Zweite GmbH');
    expect(last.version).toBe(1);
  });

  it(managedCase('M7-3').title, async () => {
    const { t, db } = await fresh();
    await setStripe(t, HELD.stripe);
    const values = { legal_name: 'ZZNAME', street: 'ZZSTREET', phone: '+49301234567' };
    const logged: string[] = [];
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, level).mockImplementation((...args) => {
        logged.push(inspect(args, { depth: null }));
      });
    }
    vi.spyOn(stripe.customers, 'retrieve').mockRejectedValue(new Error('no ZZSTRIPE today'));
    await save(db, values);
    await save(db, { legal_name: 'ZZNAME 2', trade: 'ZZTRADE' }).catch(() => {});
    expect(valuesOf(await readDetails(db, { stripe }))).toEqual(values);

    const { audit, events } = await traces(t);
    const members = ['legal_name', 'street', 'phone'];
    expect(audit).toEqual([{ detail: { members, source: 'tenant' }, object_id: t.tenantId }]);
    expect(events).toEqual([{ payload: { members } }]);
    expect(logged).toHaveLength(1);
    // Everything the tenant's two logs hold, whatever wrote it, and every line of the process.
    const rows = [
      await admin(t, 'select * from tenant.audit_log where tenant_id = $1::uuid', [t.tenantId]),
      await admin(t, 'select * from tenant.outbox where tenant_id = $1::uuid', [t.tenantId]),
    ];
    const text = inspect([rows, logged], { depth: null, maxArrayLength: null });
    for (const word of ['ZZ', '49301234567']) expect(text).not.toContain(word);
  });
});
