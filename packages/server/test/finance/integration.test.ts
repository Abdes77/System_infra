// Track T15K as one whole (step T15KS07, docs/design/part-15.md R1), through the real request path:
// a workspace as provisioned gets its tax setup in `SE` and `US` beside a company in `FR`, which has
// no pack, on the shipped packs with no test seam (stages 1 to 4); then a newer version of the
// fixture pack `XA` with the real list of appliers (stage 5); a second workspace sees none of it
// (stage 6). Between the calls it asks what the later parts will: `packCodesAt`, `taxFind` and
// `registrationsOn` for a calculation. Single rules are in the other files of this folder.

import { closeConnections } from '@erp/db/testing';
import { localDay } from '@erp/money';
import { ensureDefaultEntity, type LegalEntity } from '@erp/records/entities';
import { determineTax } from '@erp/tax';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { type ActiveRegistration, registrationsOn } from '../../src/finance/registrations.ts';
import { packCodesAt, taxFind } from '../../src/finance/tax.ts';
import { testApp } from '../../src/testing.ts';
import type { Applied, Refusal, Status } from '../packs/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { dropCode, putBack, useXaWith, xaCode } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

interface Codes {
  packId: string;
  day: string;
  codes: { code: string; rate: string; offered: boolean; providerRated: boolean }[];
}
interface Settings {
  offeredCodes: string[] | null;
  defaultSalesCode: string | null;
  defaultPurchaseCode: string | null;
  dropped: string[];
  version: number;
}
interface Registration {
  id: string;
  country: string;
  region: string | null;
  version: number;
}
interface Check {
  status: string;
  country: string;
  number: string;
}

const seedActor = { userId: null, staffId: null, requestId: 'test.finance.integration' };
const GERMAN = 'DE123456788';
const SWEDISH = 'SE556012579001';

/** A workspace as provisioning makes it, its default entity named and without a country. */
async function provisioned(): Promise<{ ws: Workspace; defaultId: string }> {
  const ws = await crmWorkspace();
  const { id } = await ensureDefaultEntity(ws.db, seedActor, { name: 'Tax Co' });
  await overrideFeatures(ws.tenantId, {
    'money.entities': true,
    'money.packs': true,
    'finance.tax': true,
  });
  return { ws, defaultId: id };
}

/** The calls of the admin of `ws`. */
function adminOf(ws: Workspace) {
  const app = testApp();
  const call = <T = Refusal>(path: string, input?: unknown) =>
    answer<T>(app.as(ws.members.admin.session, ws.host).call(path, input));
  /** The answer of a call that must be a 200. */
  async function ok<T>(path: string, input?: unknown): Promise<T> {
    const res = await call<T>(path, input);
    expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
    return res.data;
  }
  return {
    ok,
    status: (legalEntityId: string) => ok<Status>('money.packs.status', { legalEntityId }),
    apply: (legalEntityId: string) => ok<Applied>('money.packs.apply', { legalEntityId }),
    codes: (legalEntityId: string, day?: string) =>
      ok<Codes>('finance.tax.codes.list', { legalEntityId, ...(day === undefined ? {} : { day }) }),
    settings: (legalEntityId: string) =>
      ok<Settings>('finance.tax.settings.get', { legalEntityId }),
    company: async (code: string, country: string, baseCurrency: string) =>
      (
        await ok<LegalEntity>('money.entities.create', {
          code,
          name: `Company ${code}`,
          country,
          baseCurrency,
        })
      ).id,
    /** The call is refused as `VALIDATION` with exactly this issue. */
    async refused(path: string, input: unknown, issue: { path: string; code: string }) {
      expect(await call(path, input), `${path} ${JSON.stringify(input)}`).toMatchObject({
        status: 422,
        data: { code: 'VALIDATION', data: { issues: [issue] } },
      });
    },
    async notFound(path: string, input: unknown) {
      const res = await call(path, input);
      expect([res.status, res.data.code], path).toEqual([404, 'NOT_FOUND']);
    },
  };
}
type Admin = ReturnType<typeof adminOf>;

/** Every procedure that takes a legal entity's id, with an input valid for an entity in `SE`. */
const entityCalls = (legalEntityId: string): [string, object][] => [
  ['finance.tax.codes.list', { legalEntityId }],
  ['finance.tax.settings.get', { legalEntityId }],
  ['finance.tax.settings.set', { legalEntityId, expectedVersion: 0, offeredCodes: null }],
  ['finance.tax.registrations.list', { legalEntityId }],
  [
    'finance.tax.registrations.create',
    { legalEntityId, country: 'DE', scheme: 'vat', vatNumber: GERMAN, validFrom: '2026-01-01' },
  ],
  ['finance.vat.check', { vatNumber: GERMAN, legalEntityId }],
];
async function allRefused(admin: Admin, legalEntityId: string, code: string): Promise<void> {
  for (const [path, input] of entityCalls(legalEntityId)) {
    await admin.refused(path, input, { path: 'legalEntityId', code });
  }
}

const sql = <T>(ws: Workspace, text: string) =>
  inTenant('admin', 'tenant', ws.tenantId, (c) => c.query(text)) as Promise<T[]>;
const checksIn = (ws: Workspace) =>
  sql<object>(
    ws,
    'select country, number, status, requester, checked_by::text from tenant.tax_vat_checks',
  );
/** Everything the walk writes in a workspace. */
const holdings = async (ws: Workspace) =>
  (
    await sql<object>(
      ws,
      `select (select json_agg(s order by legal_entity_id) from tenant.tax_entity_settings s) as settings,
              (select json_agg(r order by id) from tenant.tax_registrations r) as registrations,
              (select json_agg(v order by id) from tenant.tax_vat_checks v) as checks,
              (select json_agg(p order by legal_entity_id) from tenant.country_pack_entities p) as packs,
              (select json_agg(e order by id) from tenant.legal_entities e) as entities,
              (select count(*) from tenant.audit_log)::int as audit,
              (select count(*) from tenant.outbox)::int as outbox,
              (select count(*) from tenant.change_log)::int as feed`,
    )
  )[0];

/** `day` moved by whole months, on the first of the month. */
function firstOfMonth(day: string, months: number): string {
  const [year, month] = day.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, month - 1 + months, 1)).toISOString().slice(0, 10);
}

beforeEach(() => {
  // As an operator sets it: no test of this file asks VIES, whatever the shell has set.
  vi.stubEnv('VIES_SOURCE', 'fixture');
});
afterEach(() => {
  putBack();
  vi.unstubAllEnvs();
});

describe('the tax setup of a workspace', () => {
  let a: Workspace;
  let b: Workspace;
  let se = '';
  let bSe = '';

  beforeAll(async () => {
    [{ ws: a, defaultId: se }, { ws: b, defaultId: bSe }] = await Promise.all([
      provisioned(),
      provisioned(),
    ]);
  }, 180_000);

  it('walks from an empty workspace to an updated pack, and a second workspace sees none of it', async () => {
    const admin = adminOf(a);
    const other = adminOf(b);
    /** Sets the default company up in Sweden, with a VAT number of its own. */
    const toSweden = async (who: Admin, id: string) => {
      const { entities } = await who.ok<{ entities: LegalEntity[] }>('money.entities.list');
      await who.ok('money.entities.update', {
        id,
        expectedVersion: entities.find((e) => e.id === id)?.version,
        patch: { country: 'SE', vatNumber: SWEDISH },
      });
    };

    // 1. As provisioned; then in SE, before and after the apply.
    expect((await admin.status(se)).status).toBe('no_country');
    await allRefused(admin, se, 'entity_country_missing');
    await toSweden(admin, se);
    expect((await admin.status(se)).status).toBe('not_applied');
    await allRefused(admin, se, 'pack_not_applied');
    // The refused calls left nothing of the tax tables.
    expect(await holdings(a)).toMatchObject({ settings: null, registrations: null, checks: null });
    expect((await admin.apply(se)).parts).toHaveProperty('tax');
    expect((await admin.status(se)).status).toBe('ready');
    const fresh = await admin.settings(se);
    expect(fresh).toMatchObject({
      legalEntityId: se,
      packId: 'se',
      offeredCodes: null,
      defaultSalesCode: 'S25',
      defaultPurchaseCode: 'S25',
      exemptionOptions: [],
      dropped: [],
      version: 1,
    });

    // The second workspace is set up as far, before anything below happens in the first.
    await toSweden(other, bSe);
    await other.apply(bSe);
    const untouched = await holdings(b);

    // 2. SE: a choice of codes for the forms, which a calculation does not see.
    const set = await admin.ok<Settings>('finance.tax.settings.set', {
      legalEntityId: se,
      expectedVersion: 1,
      offeredCodes: ['S25', 'S12'],
      defaultPurchaseCode: 'S6',
    });
    expect(set).toMatchObject({ offeredCodes: ['S25', 'S12'], version: 2 });
    const listed = await admin.codes(se);
    // The default for purchases is offered although the list does not name it.
    expect(listed.codes.filter((c) => c.offered).map((c) => c.code)).toEqual(['S25', 'S12', 'S6']);
    expect(listed.codes.find((c) => c.code === 'PEG25')).toMatchObject({ offered: false });

    const today = localDay(new Date(), 'Europe/Stockholm');
    const inPack = await packCodesAt(a.db, se, today);
    expect(inPack.map((c) => c.code)).toEqual(listed.codes.map((c) => c.code));
    expect(inPack.find((c) => c.code === 'PEG25')).toMatchObject({
      purchaseKind: 'eu_goods',
      appliesTo: 'purchases',
    });

    const chosen = inPack.find((c) => c.code === 'S25');
    if (!chosen) throw new Error('the pack of SE has no S25');
    /** The code of goods sold to a consumer in Germany on `day`, as an invoice line will ask. */
    const toGermanConsumer = async (day: string) => {
      const registrations = await registrationsOn(a.db, se, day);
      const answered = determineTax({
        seller: {
          country: 'SE',
          registrations: registrations.flatMap(({ country, scheme }) =>
            scheme === 'us_sales_tax' ? [] : [{ country, scheme }],
          ),
        },
        buyer: { country: 'DE', vatNumber: null, vatValid: null },
        supply: 'goods',
        chosen,
        find: await taxFind(a.db, se, day),
      });
      if (!answered.ok) throw new Error(answered.issue);
      const { code, rate } = answered.code;
      return { code, rate, reason: answered.reason };
    };
    const oss = (country: string, validFrom: string, validTo: string | null) =>
      admin.ok<Registration>('finance.tax.registrations.create', {
        legalEntityId: se,
        country,
        scheme: 'oss',
        validFrom,
        validTo,
      });
    const swedishRate = { code: 'S25', rate: '25', reason: 'domestic' };
    const germanRate = { code: 'OSS_DE_STD', rate: '19', reason: 'oss' };
    // The last day of last month is the ended registration's last day.
    const thisMonth = firstOfMonth(today, 0);
    const lastDay = new Date(Date.parse(thisMonth) - 86_400_000).toISOString().slice(0, 10);
    const ended = await oss('DE', firstOfMonth(today, -12), lastDay);
    expect(await registrationsOn(a.db, se, today)).toEqual([]);
    expect(await toGermanConsumer(today)).toEqual(swedishRate);
    expect(await toGermanConsumer(lastDay)).toEqual(germanRate);
    const valid = await oss('SE', thisMonth, null);
    expect(await registrationsOn(a.db, se, today)).toEqual([
      { country: 'SE', region: null, scheme: 'oss' },
    ] satisfies ActiveRegistration[]);
    expect(await toGermanConsumer(today)).toEqual(germanRate);
    expect(
      await admin.ok('finance.tax.registrations.list', { legalEntityId: se }),
      'the list has the ended one too',
    ).toEqual({ registrations: [ended, valid] });

    const check = await admin.ok<Check>('finance.vat.check', {
      vatNumber: GERMAN,
      legalEntityId: se,
    });
    expect(check).toMatchObject({ status: 'valid', country: 'DE', number: '123456788' });
    expect(await checksIn(a)).toEqual([
      {
        country: 'DE',
        number: '123456788',
        status: 'valid',
        requester: SWEDISH,
        checked_by: a.members.admin.userId,
      },
    ]);
    expect(await admin.ok('finance.vat.history', { vatNumber: GERMAN })).toEqual({
      checks: [check],
    });

    // 3. US: a provider rates the codes, and a registration is held to a state with sales tax.
    const us = await admin.company('TUS', 'US', 'USD');
    await admin.apply(us);
    const american = await admin.codes(us);
    expect(american.packId).toBe('us');
    expect(american.codes.map((c) => c.code)).toEqual(['US_ST', 'US_EX', 'US_NT']);
    for (const code of american.codes) {
      expect(code).toMatchObject({ rate: '0', providerRated: true, offered: true });
    }
    const create = 'finance.tax.registrations.create';
    const nexus = { legalEntityId: us, country: 'US', scheme: 'us_sales_tax', validFrom: today };
    await admin.refused(create, nexus, { path: 'region', code: 'region_required' });
    await admin.refused(
      create,
      { ...nexus, region: 'OR' },
      { path: 'region', code: 'unknown_region' },
    );
    await admin.refused(
      create,
      { ...nexus, country: 'DE', scheme: 'vat', vatNumber: GERMAN },
      { path: 'scheme', code: 'scheme_not_in_pack' },
    );
    const california = await admin.ok<Registration>(create, { ...nexus, region: 'CA' });
    expect(california).toMatchObject({ country: 'US', region: 'CA', scheme: 'us_sales_tax' });
    expect(await registrationsOn(a.db, us, today)).toEqual([
      { country: 'US', region: 'CA', scheme: 'us_sales_tax' },
    ]);

    // 4. A country without a pack.
    const fr = await admin.company('TFR', 'FR', 'EUR');
    expect((await admin.status(fr)).status).toBe('no_pack');
    await allRefused(admin, fr, 'no_country_pack');

    // 5. From here on the fixture registry, with the real appliers. The admin of XA leaves `K` out
    // and sells at `R10` by default, which only the default names, so `dropped` below is about it;
    // the next version of the pack has no `R10`.
    useXaWith('2026-12-21');
    const xa = await admin.company('TXA', 'XA', 'EUR');
    await admin.apply(xa);
    await admin.ok('finance.tax.settings.set', {
      legalEntityId: xa,
      expectedVersion: 1,
      offeredCodes: ['S20'],
      defaultSalesCode: 'R10',
    });
    const offeredIn = async (day: string) =>
      (await admin.codes(xa, day)).codes.map((c) => [c.code, c.rate, c.offered]);
    const newDay = '2027-07-01';
    expect(await offeredIn(newDay)).toEqual([
      ['S20', '21', true],
      ['R10', '10', true],
      ['K', '0', false],
    ]);

    const newRate = (pack: Parameters<typeof dropCode>[0]) =>
      pack.tax?.codes.find((c) => c.code === 'S20')?.rates?.push({ validFrom: newDay, rate: '22' });
    useXaWith('2027-01-15', [xaCode('N5')], (pack) => {
      newRate(pack);
      dropCode(pack, 'R10');
      delete pack.chart?.taxAccounts.R10;
    });
    expect((await admin.status(xa)).status).toBe('outdated');
    // The rates are the shipped pack's at once; the new code is not offered before the apply.
    expect(await offeredIn('2027-06-30')).toEqual([
      ['S20', '21', true],
      ['K', '0', false],
      ['N5', '5', false],
    ]);
    expect((await offeredIn(newDay))[0]).toEqual(['S20', '22', true]);
    expect(await admin.settings(xa)).toMatchObject({
      offeredCodes: ['S20'],
      defaultSalesCode: 'S20',
      dropped: ['R10'],
      version: 2,
    });

    await admin.apply(xa);
    expect((await admin.status(xa)).status).toBe('ready');
    expect(await offeredIn(newDay)).toEqual([
      ['S20', '22', true],
      ['K', '0', false],
      ['N5', '5', true],
    ]);
    expect(await admin.settings(xa)).toMatchObject({
      offeredCodes: ['S20', 'N5'],
      dropped: ['R10'],
      version: 3,
    });
    // The lost choice was kept, not rewritten: a pack that has `R10` again finds it.
    useXaWith('2027-02-01', [xaCode('N5')], newRate);
    expect(await admin.settings(xa)).toMatchObject({
      offeredCodes: ['S20', 'N5'],
      defaultSalesCode: 'R10',
      dropped: [],
    });
    putBack();

    // 6. The second workspace, on the shipped packs again: nothing changed, nothing in reach.
    expect(await holdings(b)).toEqual(untouched);
    expect(await other.settings(bSe)).toMatchObject({ offeredCodes: null, version: 1 });
    expect(await other.ok('finance.tax.registrations.list', { legalEntityId: bSe })).toEqual({
      registrations: [],
    });
    expect(await other.ok('finance.vat.history', { vatNumber: GERMAN })).toEqual({ checks: [] });
    for (const id of [se, us, fr]) {
      for (const [path, input] of entityCalls(id)) await other.notFound(path, input);
    }
    await other.notFound('finance.tax.registrations.update', {
      id: valid.id,
      expectedVersion: 1,
      patch: { validTo: today },
    });
    await other.notFound('finance.tax.registrations.remove', { id: california.id });
    expect(await holdings(b)).toEqual(untouched);
    expect(await admin.ok('finance.tax.registrations.list', { legalEntityId: se })).toEqual({
      registrations: [ended, valid],
    });
    expect((await admin.settings(se)).version).toBe(2);
  }, 60_000);
});
