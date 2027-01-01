// The qualification settings of the inbox's leads (TINB4S02, QINB.64): the defaults of `{}`, each
// section's bounds and choices, a bad currency and an unknown state refused, the 16,384-byte limit
// measured as PostgreSQL measures `leads::text`, and `readLeadSettings` on a bad stored value
// answering the defaults with the issues.
import { packFor } from '@erp/country-packs';
import { getTenantDb, type TenantDb, ValidationError } from '@erp/db';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { jsonbTextBytes } from '../../../src/inbox/ai/settings.ts';
import {
  type InboxLeadSettings,
  type InboxLeadSettingsInput,
  inboxLeadSettingsSchema,
  LEAD_SETTINGS_MAX_BYTES,
  parseLeadSettings,
  readLeadSettings,
  US_STATES,
} from '../../../src/inbox/leads/settings.ts';

const DEFAULTS: InboxLeadSettings = {
  requiredFacts: ['address', 'service', 'urgency'],
  services: { offered: [], notOffered: [], notOfferedAction: 'disqualify' },
  serviceArea: {
    mode: 'none',
    postalCodes: [],
    excludedPostalCodes: [],
    states: [],
    places: [],
    radius: null,
    outOfAreaAction: 'disqualify',
  },
  budgetFloor: null,
  budgetFloorAction: 'lower_score',
  currency: 'USD',
  weights: {
    name: 0,
    phone: 0,
    email: 0,
    address: 15,
    service: 20,
    urgency: 15,
    budget: 10,
    decisionMaker: 0,
  },
  qualifyingScore: 70,
  urgency: { ideal: ['emergency', 'high', 'normal'], acceptable: ['low'] },
  decisionMaker: {
    acceptedRoles: ['homeowner', 'landlord', 'property_manager', 'business_owner'],
    notDecisionMakerAction: 'contact_later',
  },
};

/** The path and code of each issue `value` is refused with, or 'accepted'. */
const refusal = (value: unknown) => {
  try {
    parseLeadSettings(value);
    return 'accepted';
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    return error.issues.map((i) => `${i.path}: ${i.code}`);
  }
};
const zips = (n: number) => Array.from({ length: n }, (_, i) => String(10_000 + i));
const offered = (n: number) => Array.from({ length: n }, (_, i) => ({ label: { en: `s${i}` } }));

describe('the defaults', () => {
  it('{} parses to the source defaults', () => {
    expect(parseLeadSettings({})).toEqual(DEFAULTS);
    expect(parseLeadSettings(DEFAULTS)).toEqual(DEFAULTS);
  });

  it('a partial section keeps its other defaults', () => {
    const s = parseLeadSettings({ weights: { phone: 5 }, services: { notOffered: offered(1) } });
    expect(s.weights).toEqual({ ...DEFAULTS.weights, phone: 5 });
    expect(s.services).toEqual({ ...DEFAULTS.services, notOffered: offered(1) });
  });

  it('takes a full value of every section unchanged', () => {
    const full: InboxLeadSettings = {
      requiredFacts: ['name', 'phone_or_email', 'service'],
      services: {
        offered: [{ label: { en: 'Roof repair', ar: 'إصلاح السقف' } }],
        notOffered: [{ label: { en: 'Gutter cleaning' } }],
        notOfferedAction: 'lower_score',
      },
      serviceArea: {
        mode: 'postal_codes',
        postalCodes: ['78701', '01002'],
        excludedPostalCodes: ['78705'],
        states: ['TX', 'PR'],
        places: ['Round Rock'],
        radius: { center: '78701', km: 40 },
        outOfAreaAction: 'accept',
      },
      budgetFloor: { amountMinor: 200_000, currency: 'EUR' },
      budgetFloorAction: 'disqualify',
      currency: 'EUR',
      weights: {
        name: 1,
        phone: 2,
        email: 3,
        address: 4,
        service: 5,
        urgency: 6,
        budget: 100,
        decisionMaker: 7,
      },
      qualifyingScore: 0,
      urgency: { ideal: ['low'], acceptable: [] },
      decisionMaker: { acceptedRoles: ['tenant'], notDecisionMakerAction: 'disqualify' },
    };
    expect(parseLeadSettings(full)).toEqual(full);
  });
});

describe('the bounds of each section', () => {
  const cases: [string, unknown, string][] = [
    ['an unknown key', { criteria: [] }, ': unrecognized_keys'],
    // requiredFacts
    ['an unknown fact', { requiredFacts: ['decision_role'] }, 'requiredFacts.0: invalid_value'],
    ['a fact twice', { requiredFacts: ['name', 'name'] }, 'requiredFacts: duplicate'],
    // services
    ['81 services', { services: { offered: offered(81) } }, 'services.offered: too_big'],
    ['81 turned away', { services: { notOffered: offered(81) } }, 'services.notOffered: too_big'],
    [
      'a service without an English name',
      { services: { offered: [{ label: { ar: 'سقف' } }] } },
      'services.offered.0.label: en_missing',
    ],
    [
      'an empty name',
      { services: { offered: [{ label: { en: '' } }] } },
      'services.offered.0.label.en: too_small',
    ],
    [
      'a name of 121 characters',
      { services: { offered: [{ label: { en: 'n'.repeat(121) } }] } },
      'services.offered.0.label.en: too_big',
    ],
    [
      'a name jsonb cannot store',
      { services: { offered: [{ label: { en: 'a\u0000' } }] } },
      'services.offered.0.label.en: not_storable',
    ],
    [
      'a language that is not a tag',
      { services: { offered: [{ label: { en: 'Roof', English: 'Roof' } }] } },
      'services.offered.0.label.English: invalid_key',
    ],
    [
      '11 languages',
      {
        services: {
          offered: [
            {
              label: Object.fromEntries(
                ['en', 'ar', 'de', 'fr', 'es', 'it', 'nl', 'pt', 'pl', 'sv', 'da'].map((l) => [
                  l,
                  'x',
                ]),
              ),
            },
          ],
        },
      },
      'services.offered.0.label: too_big',
    ],
    [
      'accept for a service not offered',
      { services: { notOfferedAction: 'accept' } },
      'services.notOfferedAction: invalid_value',
    ],
    // serviceArea
    ['an unknown mode', { serviceArea: { mode: 'miles' } }, 'serviceArea.mode: invalid_value'],
    [
      'postal codes as the mode and none given',
      { serviceArea: { mode: 'postal_codes' } },
      'serviceArea.postalCodes: required',
    ],
    [
      'a radius as the mode and none given',
      { serviceArea: { mode: 'radius' } },
      'serviceArea.radius: required',
    ],
    [
      'a postal code of four digits',
      { serviceArea: { postalCodes: ['7870'] } },
      'serviceArea.postalCodes.0: invalid_format',
    ],
    [
      'a postal code twice',
      { serviceArea: { postalCodes: ['78701', '78701'] } },
      'serviceArea.postalCodes.1: duplicate',
    ],
    [
      'an excluded postal code with letters',
      { serviceArea: { excludedPostalCodes: ['ABCDE'] } },
      'serviceArea.excludedPostalCodes.0: invalid_format',
    ],
    ['an unknown state', { serviceArea: { states: ['TX', 'ZZ'] } }, 'serviceArea.states.1: state'],
    ['a state in lower case', { serviceArea: { states: ['tx'] } }, 'serviceArea.states.0: state'],
    [
      '301 places',
      { serviceArea: { places: Array.from({ length: 301 }, (_, i) => `p${i}`) } },
      'serviceArea.places: too_big',
    ],
    [
      'a place of 121 characters',
      { serviceArea: { places: ['p'.repeat(121)] } },
      'serviceArea.places.0: too_big',
    ],
    [
      'a radius of 0 km',
      { serviceArea: { radius: { center: '78701', km: 0 } } },
      'serviceArea.radius.km: too_small',
    ],
    [
      'a radius of 806 km',
      { serviceArea: { radius: { center: '78701', km: 806 } } },
      'serviceArea.radius.km: too_big',
    ],
    [
      'a radius around a name',
      { serviceArea: { radius: { center: 'Austin', km: 5 } } },
      'serviceArea.radius.center: invalid_format',
    ],
    [
      'an unknown out-of-area action',
      { serviceArea: { outOfAreaAction: 'x' } },
      'serviceArea.outOfAreaAction: invalid_value',
    ],
    // budget
    [
      'a floor in a bad currency',
      { budgetFloor: { amountMinor: 1, currency: 'EUX' } },
      'budgetFloor.currency: currency',
    ],
    [
      'a fractional floor',
      { budgetFloor: { amountMinor: 1.5, currency: 'USD' } },
      'budgetFloor.amountMinor: invalid_type',
    ],
    [
      'a negative floor',
      { budgetFloor: { amountMinor: -1, currency: 'USD' } },
      'budgetFloor.amountMinor: too_small',
    ],
    ['an unknown floor action', { budgetFloorAction: 'x' }, 'budgetFloorAction: invalid_value'],
    ['a bad currency', { currency: 'usd' }, 'currency: currency'],
    // weights, score, urgency
    ['a weight of 101', { weights: { service: 101 } }, 'weights.service: too_big'],
    ['a weight of -1', { weights: { budget: -1 } }, 'weights.budget: too_small'],
    ['a weight of no fact', { weights: { photos: 5 } }, 'weights: unrecognized_keys'],
    ['a qualifying score of 101', { qualifyingScore: 101 }, 'qualifyingScore: too_big'],
    ['a qualifying score of -1', { qualifyingScore: -1 }, 'qualifyingScore: too_small'],
    ['no ideal urgency', { urgency: { ideal: [] } }, 'urgency.ideal: too_small'],
    [
      'an urgency of the source',
      { urgency: { acceptable: ['this_week'] } },
      'urgency.acceptable.0: invalid_value',
    ],
  ];
  it.each(cases)('refuses %s', (_name, value, issue) => {
    expect(refusal(value)).toEqual([issue]);
  });

  it('takes each list at its longest', () => {
    for (const value of [
      { services: { offered: offered(80), notOffered: offered(80) } },
      { serviceArea: { places: Array.from({ length: 300 }, (_, i) => `p${i}`) } },
      { serviceArea: { states: Object.keys(US_STATES) } },
      { serviceArea: { radius: { center: '78701', km: 805 } } },
      { budgetFloor: { amountMinor: 0, currency: 'USD' } },
      { requiredFacts: [] },
    ]) {
      expect(refusal(value)).toBe('accepted');
    }
  });

  it('bounds the postal codes at 2,000 by the schema, before that by the size', () => {
    const issues = (n: number) =>
      inboxLeadSettingsSchema
        .safeParse({ serviceArea: { postalCodes: zips(n) } })
        .error?.issues.map((i) => `${i.path.join('.')}: ${i.code}`);
    expect(issues(2000)).toBeUndefined();
    expect(issues(2001)).toEqual(['serviceArea.postalCodes: too_big']);
    expect(refusal({ serviceArea: { postalCodes: zips(1700) } })).toBe('accepted');
    expect(refusal({ serviceArea: { postalCodes: zips(2000) } })).toEqual([': too_large']);
  });
});

describe('the US states', () => {
  it('are those of the US country pack', () => {
    const us = packFor('US');
    const regions = us.ok ? us.pack.tax?.regions : undefined;
    expect(Object.entries(US_STATES)).toEqual(regions?.map((r) => [r.code, r.name]));
    expect(Object.keys(US_STATES)).toHaveLength(52);
    expect(US_STATES).toMatchObject({ TX: 'Texas', DC: 'District of Columbia' });
  });
});

describe('the size limit', () => {
  it('accepts 16,384 bytes and refuses 16,385, as PostgreSQL measures leads::text', async () => {
    const at = structuredClone(DEFAULTS);
    for (let i = 0; LEAD_SETTINGS_MAX_BYTES - jsonbTextBytes(at) > 250; i += 1) {
      at.serviceArea.places.push(`${String(i).padStart(3, '0')}${'p'.repeat(97)}`);
    }
    const pad = () => LEAD_SETTINGS_MAX_BYTES - jsonbTextBytes(at) - '"", '.length;
    at.serviceArea.places.push(`x${'é'.repeat(20)}${'y'.repeat(60)}`);
    at.serviceArea.places.push('z'.repeat(pad()));
    expect(jsonbTextBytes(at)).toBe(LEAD_SETTINGS_MAX_BYTES);
    expect(parseLeadSettings(at)).toEqual(at);

    const over = structuredClone(at);
    over.serviceArea.places[0] += 'p';
    expect(jsonbTextBytes(over)).toBe(LEAD_SETTINGS_MAX_BYTES + 1);
    expect(refusal(over)).toEqual([': too_large']);
    // A huge value is refused before it is parsed.
    expect(refusal({ junk: 'x'.repeat(20_000) })).toEqual([': too_large']);

    const [counted] = await withConn('client', 'tenant', (c) =>
      c.query<{ n: number }>('select octet_length(($1::jsonb)::text)::int as n', [
        JSON.stringify(at),
      ]),
    );
    expect(counted?.n).toBe(LEAD_SETTINGS_MAX_BYTES);
  });
});

describe('readLeadSettings', () => {
  let tenantId: string;
  let db: TenantDb;
  const store = (leads: InboxLeadSettingsInput | Record<string, unknown>) =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      await c.query(
        `insert into tenant.inbox_settings (tenant_id, leads) values ($1::uuid, $2::jsonb)
         on conflict (tenant_id) do update set leads = excluded.leads`,
        [tenantId, JSON.stringify(leads)],
      );
      await c.query('commit');
    });

  beforeAll(async () => {
    tenantId = (await createTestTenant()).tenantId;
    db = getTenantDb(tenantId);
  }, 30_000);
  afterAll(async () => {
    await purgeTenant(tenantId);
  });

  it('a tenant without a settings row has the defaults', async () => {
    expect(await readLeadSettings(db)).toEqual({ settings: DEFAULTS, issues: [] });
  });

  it('reads a stored value with its defaults filled', async () => {
    await store({ qualifyingScore: 55 });
    expect(await readLeadSettings(db)).toEqual({
      settings: { ...DEFAULTS, qualifyingScore: 55 },
      issues: [],
    });
  });

  it('a bad stored value answers the defaults with the issues, never throws', async () => {
    await store({ qualifyingScore: 55, currency: 'EUX', serviceArea: { states: ['ZZ'] } });
    const { settings, issues } = await readLeadSettings(db);
    expect(settings).toEqual(DEFAULTS);
    expect(issues.map((i) => [i.path, i.code])).toEqual([
      ['serviceArea.states.0', 'state'],
      ['currency', 'currency'],
    ]);
  });
});
