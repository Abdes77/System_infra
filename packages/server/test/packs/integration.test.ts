// Track T14K as one whole (step T14KS06, docs/design/part-14.md P10 to P12), through the real
// request path: the walk of a workspace from an entity without a country to applied packs in `XA`
// and `XU` beside a company in `FR`, which has no pack; the gate `requirePack` as parts 15, 17 and
// 18 call it; a newer pack version; and a second workspace that sees none of it. Then the shipped
// registry with no test seam. Single rules and attacks are in packs.test.ts, procedures.test.ts
// and hardening.test.ts.
import { type CountryPack, PACKS } from '@erp/country-packs';
import { FIXTURE_PACKS, fixtureRegistry } from '@erp/country-packs/testing';
import { ValidationError } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { ensureDefaultEntity, type LegalEntity } from '@erp/records/entities';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  appliedPacks,
  definePackApplier,
  entityPack,
  type PackArea,
  packRegistry,
  requirePack,
} from '../../src/index.ts';
import { usePackAppliersForTests, usePackRegistryForTests } from '../../src/packs/index.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { type Applied, type Refusal, type Status, useVersion } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const AREAS: readonly PackArea[] = ['invoicing', 'accounting', 'purchasing'];
const V0 = FIXTURE_PACKS.xa.version;
const V1 = '2027-01-01';
const seedActor = { userId: null, staffId: null, requestId: 'test.packs.integration' };

interface Defaults {
  packId: string | null;
  currency: string | null;
  timeZone: string | null;
  fiscalYearStartMonth: number;
}

/** The calls of the admin of `ws`, on an app of its own (an app keeps a workspace's features). */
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
    call,
    ok,
    status: (legalEntityId?: string) =>
      ok<Status>('money.packs.status', legalEntityId && { legalEntityId }),
    apply: (legalEntityId: string, expectedVersion?: number) =>
      ok<Applied>('money.packs.apply', { legalEntityId, expectedVersion }),
    /** The entity as the list of the settings shows it. */
    async entity(id: string): Promise<LegalEntity> {
      const { entities } = await ok<{ entities: LegalEntity[] }>('money.entities.list');
      const found = entities.find((e) => e.id === id);
      if (!found) throw new Error(`entity ${id} is not in the list`);
      return found;
    },
    /** A new company of `country`, its form filled from the defaults of the country's pack. */
    async company(code: string, country: string): Promise<LegalEntity> {
      const defaults = await ok<Defaults>('money.packs.defaults', { country });
      return ok<LegalEntity>('money.entities.create', {
        code,
        name: `Company ${code}`,
        country,
        // Without a pack the currency is the admin's own choice.
        baseCurrency: defaults.currency ?? 'EUR',
        fiscalYearStartMonth: defaults.fiscalYearStartMonth,
        ...(defaults.timeZone === null ? {} : { timeZone: defaults.timeZone }),
      });
    },
    /** The call is refused as `VALIDATION` with exactly this issue. */
    async refused(path: string, input: unknown, issue: { path: string; code: string }) {
      const res = await call(path, input);
      expect(res, path).toMatchObject({
        status: 422,
        data: { code: 'VALIDATION', data: { issues: [issue] } },
      });
    },
  };
}

/** What the gate answers for `area`: the pack it hands out, or the code it refuses with. */
async function gate(ws: Workspace, id: string, area: PackArea): Promise<string> {
  try {
    const { entity, pack, applied } = await requirePack({ db: ws.db }, id, area);
    expect([entity.id, applied.legalEntityId]).toEqual([id, id]);
    expect([entity.country, applied.packId]).toEqual([pack.countries[0], pack.id]);
    return `${pack.id} ${applied.packVersion}`;
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    expect(error.issues).toHaveLength(1);
    expect(error.issues[0]?.path).toBe('legalEntityId');
    return String(error.issues[0]?.code);
  }
}
/** The gate's answer for each of the three areas, in the order of `AREAS`. */
const gates = async (ws: Workspace, id: string) => {
  const answers: string[] = [];
  for (const area of AREAS) answers.push(await gate(ws, id, area));
  return answers;
};
const all = (text: string) => AREAS.map(() => text);

const sql = <T>(ws: Workspace, text: string, params: unknown[] = []) =>
  inTenant('admin', 'tenant', ws.tenantId, (c) => c.query(text, params)) as Promise<T[]>;

/** The audit rows and events of the applies of one entity, oldest first. */
const trail = async (ws: Workspace, id: string) => ({
  audit: await sql(
    ws,
    `select object_kind, actor_user_id::text as actor, detail from tenant.audit_log
      where action = 'money.pack.applied' and object_id = $1 order by at, id`,
    [id],
  ),
  events: await sql(
    ws,
    `select payload from tenant.outbox
      where topic = 'money.pack.applied' and payload ->> 'legalEntityId' = $1 order by id`,
    [id],
  ),
});

/** Everything an apply may write in the workspace. */
const holdings = async (ws: Workspace) =>
  (
    await sql<object>(
      ws,
      `select (select json_agg(p) from tenant.country_pack_entities p) as packs,
              (select json_agg(e order by e.id) from tenant.legal_entities e) as entities,
              (select count(*) from tenant.audit_log)::int as audit,
              (select count(*) from tenant.outbox)::int as outbox,
              (select count(*) from tenant.change_log)::int as feed`,
    )
  )[0];

/** A workspace whose default entity is as provisioning makes it: named, without a country. */
async function provisioned(): Promise<{ ws: Workspace; defaultId: string }> {
  const ws = await crmWorkspace();
  const { id } = await ensureDefaultEntity(ws.db, seedActor, { name: 'Integration Co' });
  return { ws, defaultId: id };
}

afterEach(() => {
  usePackRegistryForTests(null);
  usePackAppliersForTests(null);
});

describe('country packs from an empty workspace to an updated pack', () => {
  let a: Workspace;
  let b: Workspace;
  let defaultId = '';

  beforeAll(async () => {
    ({ ws: a, defaultId } = await provisioned());
    ({ ws: b } = await provisioned());
    await overrideFeatures(b.tenantId, { 'money.packs': true, 'money.entities': true });
  }, 180_000);

  /**
   * Registers the parts `tax` and `chart` the way an applier module does. Each adds one mark per
   * pack version to a column of the entity, so what an earlier apply wrote stays readable; `chart`
   * notes what it found of `tax`, which proves the order and the shared transaction.
   */
  function registerAppliers(ran: string[]): void {
    usePackAppliersForTests([]);
    definePackApplier({
      part: 'tax',
      areas: ['invoicing', 'purchasing'],
      apply: async (tx, ctx, entity, pack) => {
        ran.push(`tax ${entity.country} ${ctx.appliedVersion}`);
        if (ctx.appliedVersion === pack.version) return;
        await tx.query(
          `update tenant.legal_entities set vat_number = vat_number || $3
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, entity.id, `[tax ${pack.version}]`],
        );
      },
    });
    definePackApplier({
      part: 'chart',
      areas: ['accounting'],
      apply: async (tx, ctx, entity, pack) => {
        ran.push(`chart ${entity.country} ${ctx.appliedVersion}`);
        if (ctx.appliedVersion === pack.version) return;
        await tx.query(
          `update tenant.legal_entities
              set legal_name = legal_name || $3 || vat_number || ')'
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, entity.id, `(${pack.chart?.id} on `],
        );
        return [{ topic: 'money.entity.updated', payload: { id: entity.id } }];
      },
    });
  }

  it('walks the whole path, and a second workspace sees none of it', async () => {
    usePackRegistryForTests(fixtureRegistry());
    const ran: string[] = [];
    registerAppliers(ran);

    // 1. As provisioned, with `money.packs` alone.
    await overrideFeatures(a.tenantId, { 'money.packs': true });
    const early = adminOf(a);
    expect(await early.status()).toMatchObject({
      legalEntityId: defaultId,
      country: null,
      status: 'no_country',
    });
    expect((await early.call('money.entities.list')).status).toBe(404);
    expect(await gates(a, defaultId)).toEqual(all('entity_country_missing'));

    // `money.entities` on too: the admin sets the country and creates three companies.
    await overrideFeatures(a.tenantId, { 'money.entities': true });
    const admin = adminOf(a);
    await admin.ok('money.entities.update', {
      id: defaultId,
      expectedVersion: (await admin.entity(defaultId)).version,
      patch: { country: 'XA' },
    });
    expect(await admin.status()).toMatchObject({ country: 'XA', status: 'not_applied' });
    const xa = await admin.company('AXA', 'XA');
    const xu = await admin.company('AXU', 'XU');
    const fr = await admin.company('AFR', 'FR');
    for (const [company, pack] of [
      [xa, FIXTURE_PACKS.xa],
      [xu, FIXTURE_PACKS.xu],
    ] as const) {
      expect(company).toMatchObject({
        baseCurrency: pack.locale?.currency,
        timeZone: pack.locale?.timeZone,
        fiscalYearStartMonth: pack.fiscalYear?.defaultStartMonth,
      });
    }
    const statuses = async () => [
      (await admin.status(xa.id)).status,
      (await admin.status(xu.id)).status,
      (await admin.status(fr.id)).status,
    ];
    expect(await statuses()).toEqual(['not_applied', 'not_applied', 'no_pack']);

    // 6, first half: the second workspace has the same countries before anything is applied.
    const other = adminOf(b);
    const [bXa, bXu, bFr] = [
      await other.company('AXA', 'XA'),
      await other.company('AXU', 'XU'),
      await other.company('AFR', 'FR'),
    ];
    const untouched = await holdings(b);

    // 2. Both parts run in order, once per company, with one audit row and one event each.
    const actor = a.members.admin.userId;
    for (const [company, pack] of [
      [xa, FIXTURE_PACKS.xa],
      [xu, FIXTURE_PACKS.xu],
    ] as const) {
      const parts = { tax: pack.version, chart: pack.version };
      expect(await admin.apply(company.id, 0)).toMatchObject({
        legalEntityId: company.id,
        packId: pack.id,
        packVersion: pack.version,
        parts,
        appliedBy: actor,
        version: 1,
      });
      expect(await admin.status(company.id)).toMatchObject({
        status: 'ready',
        applied: { version: pack.version, parts },
      });
      expect(await admin.entity(company.id)).toMatchObject({
        vatNumber: `[tax ${pack.version}]`,
        legalName: `(${pack.chart?.id} on [tax ${pack.version}])`,
      });
      expect(await trail(a, company.id)).toEqual({
        audit: [
          {
            object_kind: 'legal_entity',
            actor,
            detail: { packId: pack.id, packVersion: [null, pack.version], parts },
          },
        ],
        events: [
          { payload: { legalEntityId: company.id, packId: pack.id, packVersion: pack.version } },
        ],
      });
      // The event the applier answered is stored with the change.
      expect(
        await sql(
          a,
          `select 1 from tenant.outbox
            where topic = 'money.entity.updated' and payload ->> 'id' = $1`,
          [company.id],
        ),
      ).toHaveLength(1);
    }
    expect(ran).toEqual(['tax XA null', 'chart XA null', 'tax XU null', 'chart XU null']);

    // 3. The gate of the later parts.
    expect(await gates(a, xa.id)).toEqual(all(`xa ${V0}`));
    expect(await gates(a, xu.id)).toEqual(all(`xu ${FIXTURE_PACKS.xu.version}`));
    expect(await gates(a, fr.id)).toEqual(all('no_country_pack'));
    const late = await admin.company('ALATE', 'XA');
    expect(await gates(a, late.id)).toEqual(all('pack_not_applied'));
    expect(await entityPack(a.db, late.id)).toMatchObject({ ok: true, applied: null });
    // A part of `accounting` that ships later closes that area only, until the next apply.
    definePackApplier({ part: 'ledger', areas: ['accounting'], apply: async () => {} });
    expect(await gates(a, xa.id)).toEqual([`xa ${V0}`, 'pack_not_applied', `xa ${V0}`]);
    expect((await admin.status(xa.id)).status).toBe('outdated');
    expect((await admin.apply(xa.id, 1)).parts).toEqual({ tax: V0, chart: V0, ledger: V0 });
    expect(await gates(a, xa.id)).toEqual(all(`xa ${V0}`));
    // The parts already at this version were called and wrote nothing.
    expect(ran.slice(4)).toEqual([`tax XA ${V0}`, `chart XA ${V0}`]);
    expect((await admin.entity(xa.id)).vatNumber).toBe(`[tax ${V0}]`);

    // 4. A newer version of the pack: outdated with the gate open, then ready, nothing removed.
    useVersion(V1);
    expect(await admin.status(xa.id)).toMatchObject({
      status: 'outdated',
      applied: { version: V0 },
      latestVersion: V1,
      rowVersion: 2,
    });
    expect(await gates(a, xa.id)).toEqual(all(`xa ${V0}`));
    const updated = { tax: V1, chart: V1, ledger: V1 };
    expect(await admin.apply(xa.id, 2)).toMatchObject({
      packVersion: V1,
      parts: updated,
      version: 3,
    });
    expect((await admin.status(xa.id)).status).toBe('ready');
    expect(await gates(a, xa.id)).toEqual(all(`xa ${V1}`));
    expect(await admin.entity(xa.id)).toMatchObject({
      vatNumber: `[tax ${V0}][tax ${V1}]`,
      legalName: `(xa-chart on [tax ${V0}])(xa-chart on [tax ${V0}][tax ${V1}])`,
    });
    const { audit, events } = await trail(a, xa.id);
    expect(audit).toHaveLength(3);
    expect(audit[2]).toMatchObject({
      detail: { packId: 'xa', packVersion: [V0, V1], parts: updated },
    });
    expect(events).toHaveLength(3);

    // 5. An applied company keeps its country and starts its year in a month of the pack.
    const change = async (patch: object) => ({
      id: xa.id,
      expectedVersion: (await admin.entity(xa.id)).version,
      patch,
    });
    await admin.refused('money.entities.update', await change({ country: 'XU' }), {
      path: 'country',
      code: 'locked',
    });
    await admin.refused('money.entities.update', await change({ fiscalYearStartMonth: 2 }), {
      path: 'fiscalYearStartMonth',
      code: 'not_in_pack',
    });
    // The controls: an allowed month, and the country of a company with nothing applied.
    await admin.ok('money.entities.update', await change({ fiscalYearStartMonth: 4 }));
    await admin.ok('money.entities.update', {
      id: late.id,
      expectedVersion: late.version,
      patch: { country: 'XU' },
    });

    // 6. The second workspace: nothing written, nothing applied, the gate closed.
    expect(await holdings(b)).toEqual(untouched);
    expect(await appliedPacks(b.db)).toEqual([]);
    expect((await appliedPacks(a.db)).map((row) => row.legalEntityId).sort()).toEqual(
      [xa.id, xu.id].sort(),
    );
    for (const [company, status, code] of [
      [bXa, 'not_applied', 'pack_not_applied'],
      [bXu, 'not_applied', 'pack_not_applied'],
      [bFr, 'no_pack', 'no_country_pack'],
    ] as const) {
      expect(await other.status(company.id)).toMatchObject({ status, applied: null });
      expect(await gates(b, company.id)).toEqual(all(code));
    }
    for (const path of ['money.packs.status', 'money.packs.apply']) {
      const res = await other.call(path, { legalEntityId: xa.id });
      expect([res.status, res.data.code], path).toEqual([404, 'NOT_FOUND']);
    }
    expect(await entityPack(b.db, xa.id)).toEqual({ ok: false, reason: 'unknown_entity' });
  }, 60_000);
});

describe('the shipped registry, with no test seam', () => {
  let ws: Workspace;

  beforeAll(async () => {
    ({ ws } = await provisioned());
    await overrideFeatures(ws.tenantId, { 'money.packs': true, 'money.entities': true });
  }, 180_000);

  it('lists the country packs without a layer', async () => {
    // Creating it validates every shipped pack and throws on the first issue.
    expect(() => packRegistry()).not.toThrow();
    const { packs } = await adminOf(ws).ok<{ packs: { id: string }[] }>('money.packs.list');
    const idsOf = (kind: string) =>
      (PACKS as readonly { id: string; kind: string }[])
        .filter((pack) => pack.kind === kind)
        .map((pack) => pack.id)
        .sort();
    expect(packs.map((pack) => pack.id).sort()).toEqual(idsOf('country'));
    expect(idsOf('country')).toEqual(expect.arrayContaining(['se', 'us']));
    expect(idsOf('layer')).toContain('eu');
  });

  it('a company in SE and one in US are applied and pass the gate', async () => {
    const admin = adminOf(ws);
    for (const [country, id, currency] of [
      ['SE', 'se', 'SEK'],
      ['US', 'us', 'USD'],
    ] as const) {
      const company = await admin.company(`S${country}`, country);
      expect(company.baseCurrency).toBe(currency);
      expect((await admin.status(company.id)).status).toBe('not_applied');
      expect(await gates(ws, company.id)).toEqual(all('pack_not_applied'));
      const answered = packRegistry().packFor(country);
      if (!answered.ok) throw new Error(`no pack for ${country}`);
      const { version }: CountryPack = answered.pack;
      // The real appliers: the tax setup (T15K) and the chart of the ledger (T18L), which
      // packages/server/test/ledger/accounts.test.ts proves.
      expect(await admin.apply(company.id)).toMatchObject({
        packId: id,
        packVersion: version,
        parts: { tax: version, chart: version },
      });
      expect((await admin.status(company.id)).status).toBe('ready');
      expect(await gates(ws, company.id)).toEqual(all(`${id} ${version}`));
    }
  }, 30_000);
});
