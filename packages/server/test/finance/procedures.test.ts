// `finance.*` (step T15KS06, docs/design/part-15.md R1 and 4.5) as a client calls them, through
// `testApp` on the fixture packs `XA` and `XU`: each procedure as admin and as a member, each kind
// of refusal once as the contract's code, the feature off (NOT_FOUND), a read-only workspace, the
// table of features, grants and effects, and no input that takes a rate (Q15.38). The rules
// themselves are tested with their modules (tax, registrations, applier and vat .test.ts).
import { contract, eachProcedure, type ProcedureMeta } from '@erp/api-contract';
import { fixtureRegistry } from '@erp/country-packs/testing';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRegistration } from '../../src/finance/registrations.ts';
import { createEntity } from '../../src/money/entities.ts';
import { applyPack, usePackRegistryForTests } from '../../src/packs/index.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';
import { putBack } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** Path: grant and effect, as the design's table says; the feature of all is `finance.tax`. */
const TABLE: Record<string, [grant: 'customize' | null, effect: 'read' | 'change']> = {
  'finance.tax.codes.list': [null, 'read'],
  'finance.tax.settings.get': [null, 'read'],
  'finance.tax.settings.set': ['customize', 'change'],
  'finance.tax.registrations.list': ['customize', 'read'],
  'finance.tax.registrations.create': ['customize', 'change'],
  'finance.tax.registrations.update': ['customize', 'change'],
  'finance.tax.registrations.remove': ['customize', 'change'],
  'finance.vat.check': [null, 'change'],
  'finance.vat.history': ['customize', 'read'],
};
const PATHS = Object.keys(TABLE);
/** The period locks (T15DS03, `periods.test.ts`) under a feature of their own, in the same table. */
const PERIODS: typeof TABLE = {
  'finance.periods.list': [null, 'read'],
  'finance.periods.lock': ['customize', 'change'],
  'finance.periods.reopen': ['customize', 'change'],
};

interface Refusal {
  code: string;
  data?: { issues?: { path: string; code: string }[]; reason?: string };
}
interface Settings {
  version: number;
  offeredCodes: string[] | null;
}
interface Codes {
  packId: string;
  packVersion: string;
  day: string;
  codes: { code: string; rate: string; offered: boolean }[];
}
interface Registration {
  id: string;
  version: number;
}
interface Check {
  status: string;
  name: string;
}

const seedActor = { userId: null, staffId: null, requestId: 'test.finance.procedures' };
const VALID = 'DE123456788';
const app = testApp();
/** `finance.tax` on. */
let on: Workspace;
/** The feature off, as it is everywhere. */
let off: Workspace;
/** `finance.tax` on and payment 15 days overdue: read-only. */
let unpaid: Workspace;

const contextOf = (ws: Workspace) => ({
  db: ws.db,
  actor: seedActor,
  tenant: { id: ws.tenantId, name: 'Finance Co' },
  limits: { 'money.entities': 500 },
});
/** A new entity of `country` in `ws` with the pack of the registry in use applied. */
async function entity(country = 'XA', ws: Workspace = on, apply = true): Promise<string> {
  const code = `F${newId().replaceAll('-', '').slice(-7).toUpperCase()}`;
  const input = { code, name: `Entity ${code}`, baseCurrency: 'EUR', country };
  const { id } = await createEntity(contextOf(ws), input);
  if (apply) await applyPack(contextOf(ws), { legalEntityId: id });
  return id;
}

beforeAll(async () => {
  [on, off, unpaid] = await Promise.all([crmWorkspace(), crmWorkspace(), crmWorkspace()]);
  await overrideFeatures(on.tenantId, { 'finance.tax': true });
  await overrideFeatures(unpaid.tenantId, { 'finance.tax': true });
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, $2, now())
       on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
      [unpaid.tenantId, new Date(Date.now() - 15 * 86_400_000)],
    ),
  );
  expect((await platformApi().billing_stage(unpaid.tenantId)).stage).toBe('restricted');
}, 180_000);
beforeEach(() => {
  usePackRegistryForTests(fixtureRegistry());
  // The fixture adapter answers the VAT checks, whatever the shell has set.
  vi.stubEnv('VIES_SOURCE', 'fixture');
});
afterEach(() => {
  putBack();
  vi.unstubAllEnvs();
});

const call = <T = Refusal>(ws: Workspace, m: Member, path: string, input?: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));
/** The answer of a call in `on` that must be a 200; as the admin unless another member is named. */
async function ok<T>(path: string, input: unknown, m: Member = on.members.admin): Promise<T> {
  const res = await call<T>(on, m, path, input);
  expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
}

/** Everything a call of these procedures may write in a tenant. */
const holdings = (ws: Workspace) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const [row] = await c.query(
      `select (select json_agg(s order by legal_entity_id) from tenant.tax_entity_settings s) as settings,
              (select json_agg(r order by id) from tenant.tax_registrations r) as registrations,
              (select json_agg(v order by id) from tenant.tax_vat_checks v) as checks,
              (select count(*) from tenant.audit_log)::int as audit,
              (select count(*) from tenant.outbox)::int as outbox,
              (select count(*) from tenant.change_log)::int as feed`,
    );
    await c.query('commit');
    return row;
  });
/** The admin's call is refused with `status` and `body`, and nothing of the tenant changes. */
async function refused(path: string, input: unknown, status: number, body: object): Promise<void> {
  const before = await holdings(on);
  const res = await call(on, on.members.admin, path, input);
  const at = `${path} ${JSON.stringify(input)} ${JSON.stringify(res.data)}`;
  expect(res.status, at).toBe(status);
  expect(res.data, at).toMatchObject(body);
  expect(await holdings(on), at).toEqual(before);
}
const issue = (code: string, path = 'legalEntityId') => ({
  code: 'VALIDATION',
  data: { issues: [{ path, code }] },
});
const conflict = (reason: string) => ({ code: 'CONFLICT', data: { reason } });

const registration = (legalEntityId: string) => ({
  legalEntityId,
  country: 'DE',
  scheme: 'vat',
  vatNumber: VALID,
  validFrom: '2026-01-01',
});
/** A registration of a new entity of `ws`, made with the server function. */
async function seededRegistration(ws: Workspace): Promise<{ entityId: string; id: string }> {
  const entityId = await entity('XA', ws);

  const row = await createRegistration(contextOf(ws), { ...registration(entityId), scheme: 'vat' });
  return { entityId, id: row.id };
}
/** A valid input of every procedure, for an entity with its pack applied and a registration. */
const inputsFor = ({ entityId, id }: { entityId: string; id: string }) => ({
  'finance.tax.codes.list': { legalEntityId: entityId, day: '2026-07-01' },
  'finance.tax.settings.get': { legalEntityId: entityId },
  'finance.tax.settings.set': {
    legalEntityId: entityId,
    expectedVersion: 1,
    offeredCodes: ['S20'],
  },
  'finance.tax.registrations.list': { legalEntityId: entityId },
  'finance.tax.registrations.create': {
    ...registration(entityId),
    country: 'FR',
    vatNumber: 'FR12345678902',
  },
  'finance.tax.registrations.update': { id, expectedVersion: 1, patch: { validTo: '2030-12-31' } },
  'finance.tax.registrations.remove': { id },
  'finance.vat.check': { vatNumber: VALID },
  'finance.vat.history': { vatNumber: VALID },
});

describe('the contract', () => {
  const found: Record<string, ProcedureMeta> = {};
  const inputs: Record<string, unknown> = {};
  eachProcedure(contract, (path, p) => {
    const name = path.join('.');
    // `finance.taxProvider.*` has a feature and a test file of its own (tax-provider.test.ts).
    if (path[0] !== 'finance' || path[1] === 'taxProvider') return;
    const def = (p as { '~orpc': { meta: ProcedureMeta; inputSchema?: unknown } })['~orpc'];
    found[name] = def.meta;
    inputs[name] = def.inputSchema;
  });

  it('is exactly the nine procedures of the table and the three of the periods, each with its feature, grant and effect', () => {
    expect(PATHS).toHaveLength(9);
    const said = Object.entries(found).map(([path, m]) => [
      path,
      { scope: m.scope, feature: m.feature, grant: m.grant ?? null, effect: m.effect },
    ]);
    const wanted = [
      ...Object.entries(TABLE).map((row) => [...row, 'finance.tax'] as const),
      ...Object.entries(PERIODS).map((row) => [...row, 'finance.periods'] as const),
    ].map(([path, [grant, effect], feature]) => [
      path,
      { scope: 'tenant', feature, grant, effect },
    ]);
    expect(Object.fromEntries(said)).toEqual(Object.fromEntries(wanted));
  });

  it('no input schema has a member `rate` at any depth, and every object refuses unknown members (Q15.38)', () => {
    /** The members of every object below `schema`, by path; `open`: objects that take any member. */
    const walk = (schema: unknown, at: string, names: string[], open: string[]): void => {
      if (typeof schema !== 'object' || schema === null) return;
      const def = (schema as { def?: Record<string, unknown> }).def;
      if (!def) return;
      if (def.type === 'object') {
        if ((def.catchall as { def?: { type?: string } } | undefined)?.def?.type !== 'never') {
          open.push(at);
        }
        for (const [name, child] of Object.entries(def.shape as Record<string, unknown>)) {
          names.push(name);
          walk(child, `${at}.${name}`, names, open);
        }
      } else if (['record', 'any', 'unknown', 'custom', 'lazy'].includes(String(def.type))) {
        open.push(at);
      }
      for (const inner of ['innerType', 'element', 'in', 'out', 'left', 'right']) {
        walk(def[inner], `${at}.${inner}`, names, open);
      }
      for (const option of (def.options as unknown[] | undefined) ?? []) {
        walk(option, `${at}.option`, names, open);
      }
    };
    for (const path of PATHS) {
      const names: string[] = [];
      const open: string[] = [];
      walk(inputs[path], path, names, open);
      expect(names.length, `${path}: members seen`).toBeGreaterThan(0);
      expect(names, path).not.toContain('rate');
      expect(open, `${path}: an object that takes any member`).toEqual([]);
    }
    // The walk does look inside: the patch of an update is an object of its own.
    const names: string[] = [];
    walk(inputs['finance.tax.registrations.update'], 'update', names, []);
    expect(names).toContain('validTo');
  });
});

describe('finance.tax.codes.list', () => {
  it('answers every member the codes of the pack on a day, each with what the settings say', async () => {
    const legalEntityId = await entity();
    const input = { legalEntityId, day: '2026-12-31' };
    const list = await ok<Codes>('finance.tax.codes.list', input, on.members.viewer);
    expect(list).toMatchObject({ packId: 'xa', day: '2026-12-31' });
    expect(list.codes.map((c) => c.code)).toEqual(['S20', 'R10', 'K']);
    expect(list.codes[0]).toEqual({
      id: 'xa:S20',
      code: 'S20',
      name: { en: 'Standard rate' },
      category: 'S',
      rateClass: 'standard',
      country: 'XA',
      rate: '20',
      packId: 'xa',
      packVersion: list.packVersion,
      providerRated: false,
      appliesTo: 'both',
      offered: true,
      source: 'pack',
    });
    expect(await ok('finance.tax.codes.list', input)).toEqual(list);
    // Without a day: today where the entity is.
    const today = await ok<Codes>('finance.tax.codes.list', { legalEntityId });
    expect(today.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('says which codes a provider rates', async () => {
    const legalEntityId = await entity('XU');
    const { codes } = await ok<Codes>('finance.tax.codes.list', { legalEntityId });
    expect(codes.length).toBeGreaterThan(0);
    for (const code of codes) expect(code).toMatchObject({ rate: '0', providerRated: true });
  });

  it("answers the pack's new rate from its day on, with no row written between (Q15.38)", async () => {
    const legalEntityId = await entity();
    const before = await holdings(on);
    const rateOn = async (day: string) =>
      (await ok<Codes>('finance.tax.codes.list', { legalEntityId, day })).codes.find(
        (c) => c.code === 'S20',
      )?.rate;
    expect(await rateOn('2026-12-31')).toBe('20');
    expect(await rateOn('2027-01-01')).toBe('21');
    expect(await holdings(on)).toEqual(before);
  });
});

describe('finance.tax.settings', () => {
  it('get answers every member; set changes them for the admin, once per version', async () => {
    const legalEntityId = await entity();
    const path = 'finance.tax.settings.set';
    const get = (m?: Member) => ok<Settings>('finance.tax.settings.get', { legalEntityId }, m);
    const first = await get(on.members.viewer);
    expect(first).toMatchObject({
      legalEntityId,
      packId: 'xa',
      offeredCodes: null,
      defaultSalesCode: 'S20',
      dropped: [],
      version: 1,
    });
    const input = {
      legalEntityId,
      expectedVersion: 1,
      offeredCodes: ['S20', 'K'],
      defaultSalesCode: null,
      defaultPurchaseCode: 'R10',
      exemptionOptions: [],
    };
    const set = await ok<Settings>(path, input);
    expect(set).toMatchObject({
      offeredCodes: ['S20', 'K'],
      defaultPurchaseCode: 'R10',
      version: 2,
    });
    expect(await get(on.members.viewer)).toEqual(set);
    await refused(path, input, 409, conflict('stale_version'));
    await refused(
      path,
      { legalEntityId, expectedVersion: 2, offeredCodes: ['S20', 'NOPE'] },
      422,
      issue('unknown_code', 'offeredCodes.1'),
    );
  });

  it('takes at most 200 codes and 100 exemptions', async () => {
    const legalEntityId = await entity();
    const path = 'finance.tax.settings.set';
    const base = { legalEntityId, expectedVersion: 1 };
    const many = (n: number) => Array.from({ length: n }, () => 'S20');
    await refused(path, { ...base, offeredCodes: many(201) }, 400, {});
    await refused(path, { ...base, exemptionOptions: many(101) }, 400, {});
    // 100 pass the schema and are judged by the pack, which has no such exemption.
    await refused(path, { ...base, exemptionOptions: many(100) }, 422, { code: 'VALIDATION' });
    const set = await ok<Settings>(path, { ...base, offeredCodes: many(200) });
    expect(set.offeredCodes).toEqual(['S20']);
  });
});

describe('finance.tax.registrations', () => {
  it('create, list, update and remove as the admin', async () => {
    const legalEntityId = await entity();
    const list = () => ok('finance.tax.registrations.list', { legalEntityId });
    expect(await list()).toEqual({ registrations: [] });

    const made = await ok<Registration>(
      'finance.tax.registrations.create',
      registration(legalEntityId),
    );
    expect(made).toMatchObject({
      ...registration(legalEntityId),
      region: null,
      validTo: null,
      version: 1,
    });
    expect(await list()).toEqual({ registrations: [made] });
    await refused(
      'finance.tax.registrations.create',
      registration(legalEntityId),
      409,
      conflict('registration_exists'),
    );

    const { id } = made;
    const patch = { validTo: '2026-12-31' };
    const update = { id, expectedVersion: 1, patch };
    const changed = await ok<Registration>('finance.tax.registrations.update', update);
    expect(changed).toMatchObject({ id, ...patch, version: 2 });
    await refused('finance.tax.registrations.update', update, 409, conflict('stale_version'));
    // `null` opens it again; who, where and what it is cannot change.
    const open = { id, expectedVersion: 2, patch: { validTo: null } };
    expect(await ok('finance.tax.registrations.update', open)).toMatchObject({ validTo: null });
    const moved = { id, expectedVersion: 3, patch: { country: 'FR' } };
    await refused('finance.tax.registrations.update', moved, 400, {});

    expect(await ok('finance.tax.registrations.remove', { id })).toEqual({ removed: true });
    expect(await list()).toEqual({ registrations: [] });
    await refused('finance.tax.registrations.remove', { id }, 404, { code: 'NOT_FOUND' });
  });

  it('a scheme the pack does not have and a state left out are VALIDATION', async () => {
    const path = 'finance.tax.registrations.create';
    const base = { validFrom: '2026-01-01' };
    const inXa = { ...base, legalEntityId: await entity(), country: 'DE' };
    for (const scheme of ['oss', 'toString', '']) {
      await refused(path, { ...inXa, scheme }, 422, issue('scheme_not_in_pack', 'scheme'));
    }
    const legalEntityId = await entity('XU');
    const inXu = { ...base, legalEntityId, country: 'XU', scheme: 'us_sales_tax' };
    await refused(path, inXu, 422, issue('region_required', 'region'));
    expect(await ok(path, { ...inXu, region: 'CA' })).toMatchObject({ region: 'CA' });
  });
});

describe('finance.vat', () => {
  it('check answers every member and stores the evidence; history lists it for the admin', async () => {
    const vatNumber = 'FR12345678902';
    const { viewer, admin } = on.members;
    const check = await ok<Check>('finance.vat.check', { vatNumber: 'fr 12 345678902' }, viewer);
    expect(check).toMatchObject({
      status: 'valid',
      country: 'FR',
      number: '12345678902',
      source: 'fixture',
    });
    // The same evidence for another member, and for an entity that has no number of its own.
    expect(await ok('finance.vat.check', { vatNumber }, admin)).toEqual(check);
    const legalEntityId = await entity();
    expect(await ok('finance.vat.check', { vatNumber, legalEntityId }, viewer)).toEqual(check);
    expect(await ok('finance.vat.history', { vatNumber })).toEqual({ checks: [check] });
  });

  it('a malformed number is VALIDATION, and an entity without its pack may not ask', async () => {
    for (const path of ['finance.vat.check', 'finance.vat.history']) {
      await refused(path, { vatNumber: 'DE12' }, 422, issue('invalid_format', 'vatNumber'));
      await refused(path, { vatNumber: 'x'.repeat(201) }, 400, {});
    }
    const input = { vatNumber: VALID, legalEntityId: await entity('XA', on, false) };
    await refused('finance.vat.check', input, 422, issue('pack_not_applied'));
  });
});

describe('every procedure', () => {
  // A case for each procedure that takes an id: `finance.vat.history` alone takes none.
  it.each(PATHS.filter((path) => path !== 'finance.vat.history'))(
    'an unknown and a malformed id are the same NOT_FOUND: %s',
    async (path) => {
      const inputs: Record<string, object> = inputsFor(await seededRegistration(on));
      const input = inputs[path] ?? {};
      const member = 'id' in input ? 'id' : 'legalEntityId';
      for (const wrong of [newId(), 'x', '', `${newId()}\u0000`, 'x'.repeat(200)]) {
        await refused(path, { ...input, [member]: wrong }, 404, { code: 'NOT_FOUND' });
      }
      await refused(path, { ...input, [member]: 'x'.repeat(201) }, 400, {});
    },
  );

  it('refuses a member `rate`, wherever it is added (Q15.38)', async () => {
    const inputs = inputsFor(await seededRegistration(on));
    for (const [path, input] of Object.entries(inputs)) {
      await refused(path, { ...input, rate: '5' }, 400, {});
    }
    const update = inputs['finance.tax.registrations.update'];
    const patch = { ...update.patch, rate: '5' };
    await refused('finance.tax.registrations.update', { ...update, patch }, 400, {});
    const set = inputs['finance.tax.settings.set'];
    const offeredCodes = [{ code: 'S20', rate: '5' }];
    await refused('finance.tax.settings.set', { ...set, offeredCodes }, 400, {});
  });

  it('without `customize` a member gets the three open ones and FORBIDDEN for the six others', async () => {
    const inputs = inputsFor(await seededRegistration(on));
    for (const role of ['viewer', 'sales', 'limited'] as const) {
      for (const [path, input] of Object.entries(inputs)) {
        const before = await holdings(on);
        const res = await call(on, on.members[role], path, input);
        const at = `${role} ${path} ${JSON.stringify(res.data)}`;
        if (TABLE[path]?.[0] === null) {
          expect(res.status, at).toBe(200);
        } else {
          expect(res.status, at).toBe(403);
          expect(res.data.code, at).toBe('FORBIDDEN');
          expect(await holdings(on), at).toEqual(before);
        }
      }
    }
  });

  it('is NOT_FOUND with the feature off, for the admin too, and writes nothing', async () => {
    const inputs = inputsFor(await seededRegistration(off));
    const before = await holdings(off);
    for (const [path, input] of Object.entries(inputs)) {
      const res = await call(off, off.members.admin, path, input);
      expect(res.status, path).toBe(404);
      expect(res.data.code, path).toBe('NOT_FOUND');
    }
    expect(await holdings(off)).toEqual(before);
  });

  it('in a read-only workspace the reads answer, the changes and finance.vat.check are refused', async () => {
    const inputs = inputsFor(await seededRegistration(unpaid));
    const before = await holdings(unpaid);
    for (const [path, input] of Object.entries(inputs)) {
      const res = await call(unpaid, unpaid.members.admin, path, input);
      const at = `${path} ${JSON.stringify(res.data)}`;
      if (TABLE[path]?.[1] === 'read') {
        expect(res.status, at).toBe(200);
      } else {
        expect(res.status, at).toBe(402);
        expect(res.data.code, at).toBe('TENANT_READ_ONLY');
      }
    }
    expect(await holdings(unpaid)).toEqual(before);
  });

  it('answers each valid call of the list with 200 as the admin', async () => {
    const inputs = inputsFor(await seededRegistration(on));
    expect(Object.keys(inputs)).toEqual(PATHS);
    for (const [path, input] of Object.entries(inputs)) await ok(path, input);
  });
});
