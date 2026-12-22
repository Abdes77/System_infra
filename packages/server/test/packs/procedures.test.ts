// `money.packs.*` (step T14KS03, docs/design/part-14.md P10) as a client calls them, through
// `testApp` on the fixture packs `XA` and `XU`: every status, applying twice and with the status's
// `rowVersion`, each refusal of an apply, a throwing applier, the defaults of a country, the feature
// off (NOT_FOUND), the grant `customize` missing (FORBIDDEN), and careless input, which is a 4xx and
// writes nothing. The rules themselves are tested with the module (packs.test.ts).
import { type CountryPack, createRegistry } from '@erp/country-packs';
import { FIXTURE_PACKS, fixtureRegistry } from '@erp/country-packs/testing';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { ensureDefaultEntity } from '@erp/records/entities';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createEntity } from '../../src/money/entities.ts';
import { usePackAppliersForTests, usePackRegistryForTests } from '../../src/packs/index.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';

const seedActor = { userId: null, staffId: null, requestId: 'test.packs.procedures' };
const V0 = FIXTURE_PACKS.xa.version;
const V1 = '2027-01-01';
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

interface Refusal {
  code: string;
  data?: { issues?: { path: string; code: string }[]; reason?: string };
}
interface Status {
  legalEntityId: string;
  country: string | null;
  packId: string | null;
  status: string;
  applied: { version: string; parts: Record<string, string>; appliedAt: string } | null;
  latestVersion: string | null;
  rowVersion: number;
}
interface Applied {
  legalEntityId: string;
  packId: string;
  packVersion: string;
  parts: Record<string, string>;
  appliedAt: string;
  appliedBy: string | null;
  version: number;
}
interface Defaults {
  packId: string | null;
  allowedStartMonths: number[];
}

const app = testApp();
/** `money.packs` on; its default entity is as provisioning makes it and no test changes it. */
let on: Workspace;
/** The same workspace without the feature (the key is in no plan). */
let off: Workspace;
let defaultId = '';

beforeAll(async () => {
  on = await crmWorkspace();
  off = await crmWorkspace();
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'money.packs',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"money.packs": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [on.tenantId],
    );
  });
  defaultId = (await ensureDefaultEntity(on.db, seedActor, { name: 'Packs Co' })).id;
}, 180_000);

beforeEach(() => {
  usePackRegistryForTests(fixtureRegistry());
  usePackAppliersForTests([]);
});
afterEach(() => {
  usePackRegistryForTests(null);
  usePackAppliersForTests(null);
});

const call = <T = Refusal>(ws: Workspace, m: Member, path: string, input?: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));
/** A call as the admin of `on`. */
const asAdmin = <T = Refusal>(path: string, input?: unknown) =>
  call<T>(on, on.members.admin, path, input);
/** The answer of a call as the admin of `on` that must be a 200. */
async function ok<T>(path: string, input?: unknown): Promise<T> {
  const res = await asAdmin<T>(path, input);
  expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
}
const statusOf = (legalEntityId: string) => ok<Status>('money.packs.status', { legalEntityId });
const apply = (legalEntityId: string, more: object = {}) =>
  ok<Applied>('money.packs.apply', { legalEntityId, ...more });

/** A new entity of `country` in `ws`, with a code of its own; answers its id. */
async function entity(country: string | null, ws: Workspace = on): Promise<string> {
  const ctx = {
    db: ws.db,
    actor: seedActor,
    tenant: { id: ws.tenantId, name: 'Packs Co' },
    limits: { 'money.entities': 500 },
  };
  const code = `P${newId().replaceAll('-', '').slice(-7).toUpperCase()}`;
  return (await createEntity(ctx, { code, name: `Entity ${code}`, baseCurrency: 'EUR', country }))
    .id;
}

/** Makes the registry hold `xa` with `change` applied to a clone, beside `xu`. */
function useXa(change: (pack: CountryPack) => void): void {
  const xa = structuredClone(FIXTURE_PACKS.xa) as CountryPack;
  change(xa);
  usePackRegistryForTests(createRegistry([xa, FIXTURE_PACKS.xu]));
}
const useVersion = (version: string) =>
  useXa((pack) => {
    pack.version = version;
  });

/** Everything a call of these procedures may write in a tenant. */
const holdings = (ws: Workspace = on) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const [row] = await c.query(
      `select (select coalesce(json_agg(p order by legal_entity_id), '[]')
                 from tenant.country_pack_entities p) as packs,
              (select json_agg(e order by e.id) from tenant.legal_entities e) as entities,
              (select count(*) from tenant.audit_log)::int as audit,
              (select count(*) from tenant.outbox)::int as outbox,
              (select count(*) from tenant.change_log)::int as feed`,
    );
    await c.query('commit');
    return row;
  });

/** The call is refused with `status` and `body`, and nothing of the tenant changes. */
async function refused(path: string, input: unknown, status: number, body: object): Promise<void> {
  const before = await holdings();
  const res = await asAdmin(path, input);
  expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(status);
  expect(res.data).toMatchObject(body);
  expect(await holdings()).toEqual(before);
}
const issue = (code: string, path = 'legalEntityId') => ({
  code: 'VALIDATION',
  data: { issues: [{ path, code }] },
});

describe('money.packs.list', () => {
  it('answers the country packs, without and with an empty input', async () => {
    const packs = [
      {
        id: 'xa',
        name: FIXTURE_PACKS.xa.name,
        countries: ['XA'],
        version: V0,
        regime: 'eu_vat',
        engine: 'pack',
      },
      {
        id: 'xu',
        name: FIXTURE_PACKS.xu.name,
        countries: ['XU'],
        version: FIXTURE_PACKS.xu.version,
        regime: 'us_sales_tax',
        engine: 'provider',
      },
    ];
    expect(await ok('money.packs.list')).toEqual({ packs });
    expect(await ok('money.packs.list', {})).toEqual({ packs });
  });

  it('answers null for regime and engine of a pack without tax data', async () => {
    useXa((pack) => {
      delete pack.tax;
      delete pack.chart;
      delete pack.reports;
    });
    const { packs } = await ok<{ packs: { id: string }[] }>('money.packs.list');
    expect(packs.find((p) => p.id === 'xa')).toMatchObject({ regime: null, engine: null });
  });

  it('names no layer: the shipped packs without the EU layer', async () => {
    usePackRegistryForTests(null);
    const { packs } = await ok<{ packs: { id: string }[] }>('money.packs.list');
    const ids = packs.map((p) => p.id);
    expect(ids).toContain('se');
    expect(ids).not.toContain('eu');
  });
});

describe('money.packs.status and money.packs.apply', () => {
  it('the default entity as provisioned has no country: no_country, and it cannot be applied', async () => {
    const status = {
      legalEntityId: defaultId,
      country: null,
      packId: null,
      status: 'no_country',
      applied: null,
      latestVersion: null,
      rowVersion: 0,
    };
    // Another entity with a pack does not take its place when no id is given.
    await apply(await entity('XA'));
    expect(await ok('money.packs.status')).toEqual(status);
    expect(await ok('money.packs.status', {})).toEqual(status);
    expect(await statusOf(defaultId)).toEqual(status);
    await refused(
      'money.packs.apply',
      { legalEntityId: defaultId },
      422,
      issue('entity_country_missing'),
    );
  });

  it('a country without a pack is no_pack, and an apply no_country_pack', async () => {
    const id = await entity('FR');
    expect(await statusOf(id)).toEqual({
      legalEntityId: id,
      country: 'FR',
      packId: null,
      status: 'no_pack',
      applied: null,
      latestVersion: null,
      rowVersion: 0,
    });
    await refused('money.packs.apply', { legalEntityId: id }, 422, issue('no_country_pack'));
  });

  it('not_applied, then applied as this admin and ready; a second apply writes nothing', async () => {
    usePackAppliersForTests([{ part: 'demo', apply: async () => {} }]);
    const id = await entity('XA');
    const base = { legalEntityId: id, country: 'XA', packId: 'xa', latestVersion: V0 };
    expect(await statusOf(id)).toEqual({
      ...base,
      status: 'not_applied',
      applied: null,
      rowVersion: 0,
    });

    const row = await apply(id);
    expect(row).toEqual({
      legalEntityId: id,
      packId: 'xa',
      packVersion: V0,
      parts: { demo: V0 },
      appliedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
      appliedBy: on.members.admin.userId,
      version: 1,
    });
    expect(await statusOf(id)).toEqual({
      ...base,
      status: 'ready',
      applied: { version: V0, parts: { demo: V0 }, appliedAt: row.appliedAt },
      rowVersion: 1,
    });

    const before = await holdings();
    expect(await apply(id)).toEqual(row);
    expect(await holdings()).toEqual(before);
    // The id in capitals is the same entity.
    expect((await statusOf(id.toUpperCase())).legalEntityId).toBe(id);
  });

  it("outdated after a newer version; the status's rowVersion is what apply takes, a stale one is CONFLICT", async () => {
    const id = await entity('XA');
    // The first apply too: 0 is the version of an entity with no row.
    const first = await statusOf(id);
    expect((await apply(id, { expectedVersion: first.rowVersion })).version).toBe(1);

    useVersion(V1);
    const outdated = await statusOf(id);
    expect(outdated).toMatchObject({
      status: 'outdated',
      applied: { version: V0 },
      latestVersion: V1,
      rowVersion: 1,
    });
    for (const expectedVersion of [0, 2, -1]) {
      await refused('money.packs.apply', { legalEntityId: id, expectedVersion }, 409, {
        code: 'CONFLICT',
        data: { reason: 'version' },
      });
    }
    const second = await apply(id, { expectedVersion: outdated.rowVersion });
    expect(second).toMatchObject({ packVersion: V1, version: 2 });
    expect(await statusOf(id)).toMatchObject({
      status: 'ready',
      applied: { version: V1 },
      rowVersion: 2,
    });
  });

  it('an applier that throws is an internal error that leaves nothing behind', async () => {
    const id = await entity('XA');
    let writes = 0;
    usePackAppliersForTests([
      {
        part: 'first',
        apply: async (tx) => {
          const rows = await tx.query(
            `update tenant.legal_entities set registration_number = 'half done'
              where tenant_id = $1::uuid and id = $2::uuid returning id`,
            [tx.tenantId, id],
          );
          writes += rows.length;
        },
      },
      {
        part: 'second',
        apply: async () => {
          throw new Error('the applier broke');
        },
      },
    ]);
    const before = await holdings();
    const res = await asAdmin('money.packs.apply', { legalEntityId: id });
    expect(writes, 'the first applier did write').toBe(1);
    expect(res.status, JSON.stringify(res.data)).toBe(500);
    expect(JSON.stringify(res.data)).not.toContain('the applier broke');
    expect(await holdings()).toEqual(before);
    expect((await statusOf(id)).status).toBe('not_applied');
    // The control: without the broken applier the same call is answered.
    usePackAppliersForTests([]);
    expect((await apply(id)).version).toBe(1);
  });
});

describe('money.packs.defaults', () => {
  it('answers what the pack of the country proposes', async () => {
    const { xa, xu } = FIXTURE_PACKS;
    for (const [country, pack] of [
      ['XA', xa],
      ['XU', xu],
    ] as const) {
      expect(await ok('money.packs.defaults', { country })).toEqual({
        packId: pack.id,
        currency: pack.locale?.currency,
        timeZone: pack.locale?.timeZone,
        fiscalYearStartMonth: 1,
        allowedStartMonths: [1, 4, 7, 10],
        locale: pack.locale,
      });
    }
  });

  it('answers nulls, month 1 and every month for a country without a pack', async () => {
    expect(await ok('money.packs.defaults', { country: 'FR' })).toEqual({
      packId: null,
      currency: null,
      timeZone: null,
      fiscalYearStartMonth: 1,
      allowedStartMonths: MONTHS,
      locale: null,
    });
  });

  it('answers every month for a pack without a fiscal year', async () => {
    useXa((pack) => {
      delete pack.fiscalYear;
    });
    expect(await ok<Defaults>('money.packs.defaults', { country: 'XA' })).toMatchObject({
      packId: 'xa',
      fiscalYearStartMonth: 1,
      allowedStartMonths: MONTHS,
    });
  });

  it.each([
    ['empty', ''],
    ['lower case', 'xa'],
    ['three letters', 'XAA'],
    ['a trailing line break', 'XA\n'],
    ['a NUL', 'X\u0000'],
    ['letters of another script', 'ХА'],
    ['100,000 characters', 'X'.repeat(100_000)],
  ])('refuses a malformed country: %s', async (_what, country) => {
    await refused('money.packs.defaults', { country }, 422, issue('invalid_country', 'country'));
  });
});

describe('who may call money.packs.*', () => {
  const paths = ['list', 'status', 'defaults', 'apply'].map((name) => `money.packs.${name}`);
  const inputOf = (path: string, legalEntityId: string) =>
    path.endsWith('list')
      ? undefined
      : path.endsWith('defaults')
        ? { country: 'XA' }
        : { legalEntityId };

  it('with the feature off each is NOT_FOUND, for an admin too', async () => {
    const id = await entity('XA', off);
    const before = await holdings(off);
    for (const path of paths) {
      for (const m of [off.members.admin, off.members.viewer]) {
        const res = await call(off, m, path, inputOf(path, id));
        expect(res.status, `${path} ${m.role} ${JSON.stringify(res.data)}`).toBe(404);
        expect(res.data.code).toBe('NOT_FOUND');
      }
    }
    expect(await holdings(off)).toEqual(before);
  });

  it('a member without customize reads, and gets FORBIDDEN on apply, whatever the id', async () => {
    const id = await entity('XA');
    const before = await holdings();
    const { sales, viewer, limited } = on.members;
    for (const m of [sales, viewer, limited]) {
      for (const path of paths) {
        const res = await call(on, m, path, inputOf(path, id));
        const want = path === 'money.packs.apply' ? 403 : 200;
        expect(res.status, `${path} ${m.role} ${JSON.stringify(res.data)}`).toBe(want);
      }
      const unknown = await call(on, m, 'money.packs.apply', { legalEntityId: newId() });
      expect(unknown.status, m.role).toBe(403);
      expect(unknown.data.code).toBe('FORBIDDEN');
    }
    expect(await holdings()).toEqual(before);
  });
});

describe('money.packs.* called carelessly', () => {
  it('a malformed, unknown, upper-case or NUL-holding id is the same NOT_FOUND', async () => {
    const known = await entity('XA');
    const unknown = newId();
    const before = await holdings();
    const bodies = new Set<string>();
    for (const legalEntityId of [
      unknown,
      unknown.toUpperCase(),
      '',
      'x',
      '../../etc/passwd',
      "' or 1=1 --",
      `${known}\u0000`,
      `\u0000${known}`,
      ` ${known}`,
      `{${known}}`,
      known.replaceAll('-', ''),
      'a'.repeat(200),
    ]) {
      for (const path of ['money.packs.status', 'money.packs.apply']) {
        const res = await asAdmin(path, { legalEntityId });
        expect(res.status, `${path} ${JSON.stringify(legalEntityId)}`).toBe(404);
        bodies.add(JSON.stringify(res.data));
      }
    }
    expect([...bodies]).toHaveLength(1);
    expect(await holdings()).toEqual(before);
  });

  const HUGE = 'a'.repeat(100_000);
  const careless: [string, string, (id: string) => unknown][] = [
    ['an extra member', 'money.packs.list', () => ({ tenantId: on.tenantId })],
    ['a list as input', 'money.packs.list', () => []],
    ['an extra member', 'money.packs.status', (legalEntityId) => ({ legalEntityId, x: 1 })],
    ['a null id', 'money.packs.status', () => ({ legalEntityId: null })],
    ['a list as id', 'money.packs.status', (id) => ({ legalEntityId: [id] })],
    ['a huge id', 'money.packs.status', () => ({ legalEntityId: HUGE })],
    ['no input', 'money.packs.defaults', () => undefined],
    ['an extra member', 'money.packs.defaults', () => ({ country: 'XA', packId: 'xu' })],
    ['a null country', 'money.packs.defaults', () => ({ country: null })],
    ['a list as country', 'money.packs.defaults', () => ({ country: ['XA'] })],
    ['no input', 'money.packs.apply', () => undefined],
    ['no id', 'money.packs.apply', () => ({})],
    ['a pack of its choice', 'money.packs.apply', (id) => ({ legalEntityId: id, packId: 'xu' })],
    ['a huge id', 'money.packs.apply', () => ({ legalEntityId: HUGE })],
    [
      'a version as text',
      'money.packs.apply',
      (legalEntityId) => ({ legalEntityId, expectedVersion: '0' }),
    ],
    [
      'half a version',
      'money.packs.apply',
      (legalEntityId) => ({ legalEntityId, expectedVersion: 0.5 }),
    ],
    [
      'a version beyond a safe integer',
      'money.packs.apply',
      (legalEntityId) => ({ legalEntityId, expectedVersion: 2 ** 60 }),
    ],
  ];
  it.each(careless)('%s (%s) is a 400 that writes nothing', async (_what, path, input) => {
    await refused(path, input(await entity('XA')), 400, {});
  });
});
