// Country packs in a workspace (docs/design/part-14.md P1, P10 to P12): which pack an entity has,
// the gate `requirePack` with every reason and area, `packStatus`, and `applyPack`: one change
// that runs every applier and writes one row, nothing at all when the entity is up to date or an
// applier throws, and the same `NOT_FOUND` for an unknown, malformed or other tenant's id. On the
// fixture packs `XA` and `XU`; a changed pack is a new registry of a changed clone.
import { readFileSync } from 'node:fs';
import { FIXTURE_PACKS, fixtureRegistry } from '@erp/country-packs/testing';
import {
  getTenantDb,
  type OutboxEvent,
  type TenantDb,
  type TenantWriteTx,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import * as server from '../../src/index.ts';
import {
  createEntity,
  type EntityInput,
  type MoneyCallContext,
  MoneyEntityConflict,
  MoneyEntityNotFound,
  setEntityArchived,
  updateEntity,
} from '../../src/money/entities.ts';
import {
  type AppliedPack,
  appliedPackIn,
  appliedPacks,
  applyPack,
  comparePackVersions,
  definePackApplier,
  entityPack,
  type PackApplier,
  type PackApplierContext,
  type PackArea,
  packAppliers,
  packRegistry,
  packStatus,
  requirePack,
  usePackAppliersForTests,
  usePackRegistryForTests,
} from '../../src/packs/index.ts';
import { useVersion, useXa } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const actor = { userId: newId(), staffId: null, requestId: 'test.packs' };
const AREAS: readonly PackArea[] = ['invoicing', 'accounting', 'purchasing'];
const V0 = FIXTURE_PACKS.xa.version;
const tenants: TestTenant[] = [];

interface Fixture {
  t: TestTenant;
  db: TenantDb;
  ctx: MoneyCallContext;
}

async function fresh(): Promise<Fixture> {
  const t = await createTestTenant();
  tenants.push(t);
  const db = getTenantDb(t.tenantId);
  const tenant = { id: t.tenantId, name: 'Workspace Co' };
  return { t, db, ctx: { db, actor, tenant, limits: { 'money.entities': 20 } } };
}

const admin = <T = Record<string, unknown>>(
  t: TestTenant,
  text: string,
  params: unknown[] = [],
  commit = false,
) => inTenant('admin', t.target, t.tenantId, (c) => c.query(text, params), commit) as Promise<T[]>;

let codes = 0;
/** A new entity of `country` with a code of its own; answers its id. */
async function entity(
  f: Fixture,
  country: string | null,
  over: Partial<EntityInput> = {},
): Promise<string> {
  codes += 1;
  const input = { code: `E${codes}`, name: `Entity ${codes}`, baseCurrency: 'EUR', country };
  return (await createEntity(f.ctx, { ...input, ...over })).id;
}

/** The error `fn` rejects with, in a form to compare; a text when it did not reject. */
const refusalOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) =>
      e instanceof ValidationError
        ? e.issues.map(({ path, code }) => ({ path, code }))
        : e instanceof MoneyEntityConflict
          ? { conflict: e.reason }
          : e instanceof MoneyEntityNotFound
            ? 'NOT_FOUND'
            : e,
  );
const at = (code: string, path = 'legalEntityId') => [{ path, code }];

/** Everything an apply may write in the tenant, as counts and the raw rows. */
async function trace(t: TestTenant) {
  const [row] = await admin(
    t,
    `select (select coalesce(json_agg(p order by legal_entity_id), '[]')
               from tenant.country_pack_entities p) as rows,
            (select count(*) from tenant.audit_log)::int as audit,
            (select count(*) from tenant.outbox)::int as outbox,
            (select count(*) from tenant.change_log)::int as feed,
            (select json_agg(e.registration_number order by e.id)
               from tenant.legal_entities e) as numbers`,
  );
  return row;
}
const packAudit = (t: TestTenant) =>
  admin(
    t,
    `select object_kind, object_id::text as object_id, actor_user_id::text as actor, detail
       from tenant.audit_log where action = 'money.pack.applied' order by at, id`,
  );
const packEvents = (t: TestTenant) =>
  admin(
    t,
    `select topic, payload from tenant.outbox where topic not like 'money.entity.%' order by id`,
  );
/** Writes a row of the table directly (setup only), committed. */
const plant = (t: TestTenant, id: string, packId: string, version: string, parts: object = {}) =>
  admin(
    t,
    `insert into tenant.country_pack_entities
       (tenant_id, legal_entity_id, pack_id, pack_version, parts, version)
     values ($1::uuid, $2::uuid, $3, $4, $5::text::jsonb, 4)`,
    [t.tenantId, id, packId, version, JSON.stringify(parts)],
    true,
  );

interface Call {
  part: string;
  tx: TenantWriteTx;
  ctx: PackApplierContext;
  entityId: string;
  packId: string;
}
/** An applier that records its calls and answers what `answer` gives. */
function recorder(
  part: string,
  calls: Call[],
  over: { areas?: PackArea[]; answer?: () => 'skipped' | OutboxEvent[] | undefined } = {},
): PackApplier {
  return {
    part,
    ...(over.areas ? { areas: over.areas } : {}),
    apply: async (tx, ctx, e, pack) => {
      calls.push({ part, tx, ctx, entityId: e.id, packId: pack.id });
      return over.answer?.();
    },
  };
}
/** An applier that writes the entity's registration number, then does `after`. */
const writer = (part: string, value: string, after: () => void = () => {}): PackApplier => ({
  part,
  apply: async (tx, ctx, e, pack) => {
    if (ctx.appliedVersion === pack.version) return;
    await tx.query(
      `update tenant.legal_entities set registration_number = $3
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, e.id, value],
    );
    after();
  },
});

beforeEach(() => {
  usePackRegistryForTests(fixtureRegistry());
  usePackAppliersForTests([]);
});
afterEach(() => {
  usePackRegistryForTests(null);
  usePackAppliersForTests(null);
});
afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

describe('the registry and the versions', () => {
  it('answers the shipped packs by default, and applies them', async () => {
    usePackRegistryForTests(null);
    expect(packRegistry()).toBe(packRegistry());
    const ids = packRegistry()
      .listPacks()
      .map((pack) => pack.id);
    expect(ids).toEqual(expect.arrayContaining(['se', 'us']));
    const f = await fresh();
    for (const country of ['SE', 'US']) {
      const id = await entity(f, country);
      const applied = await applyPack(f.ctx, { legalEntityId: id });
      expect(applied.packId).toBe(country.toLowerCase());
      for (const area of AREAS) {
        expect((await requirePack(f, id, area)).pack.id).toBe(applied.packId);
      }
    }
    // The fixture countries are not shipped.
    expect(await entityPack(f.db, await entity(f, 'XA'))).toEqual({ ok: false, reason: 'no_pack' });
  });

  it('orders versions by day, then by the suffix as a number', () => {
    const sorted = ['2026-12-20.900', '2026-12-21', '2026-12-21.2', '2026-12-21.10', '2027-01-01'];
    for (const [i, a] of sorted.entries()) {
      for (const [j, b] of sorted.entries()) {
        expect(Math.sign(comparePackVersions(a, b)), `${a} against ${b}`).toBe(Math.sign(i - j));
      }
    }
    expect(comparePackVersions('2026-12-21', '2026-12-21.0')).toBe(0);
  });

  it('registry.ts and applied.ts import no module that imports them', () => {
    for (const file of ['registry.ts', 'applied.ts']) {
      const source = readFileSync(new URL(`../../src/packs/${file}`, import.meta.url), 'utf8');
      const from = [...source.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)];
      expect(from.length, file).toBeGreaterThan(0);
      for (const [, name] of from) {
        expect(name, file).not.toMatch(/money\/|\/(apply|appliers|index)\.ts$|^@erp\/server/);
      }
    }
  });

  it('@erp/server exports the names of later tracks and not the test seams', () => {
    expect(server).toMatchObject({
      packRegistry,
      entityPack,
      appliedPacks,
      requirePack,
      definePackApplier,
      packAppliers,
    });
    expect(Object.keys(server).filter((name) => name.endsWith('ForTests'))).toEqual([]);
  });
});

describe('entityPack, packStatus and requirePack', () => {
  it('names the pack of a country that has one', async () => {
    const f = await fresh();
    for (const [country, packId] of [
      ['XA', 'xa'],
      ['XU', 'xu'],
    ] as const) {
      const id = await entity(f, country);
      expect(await entityPack(f.db, id)).toMatchObject({
        ok: true,
        pack: { id: packId },
        applied: null,
      });
      expect(await packStatus(f, id)).toEqual({
        legalEntityId: id,
        country,
        packId,
        status: 'not_applied',
        applied: null,
        latestVersion: packRegistry().resolvePack(packId)?.version,
        rowVersion: 0,
      });
      for (const area of AREAS) {
        expect(await refusalOf(() => requirePack(f, id, area))).toEqual(at('pack_not_applied'));
      }
      const row = await applyPack(f.ctx, { legalEntityId: id });
      expect(await entityPack(f.db, id)).toMatchObject({ ok: true, applied: row });
      expect(await packStatus(f, id)).toMatchObject({
        status: 'ready',
        applied: { version: row.packVersion, parts: {}, appliedAt: row.appliedAt },
        rowVersion: 1,
      });
      for (const area of AREAS) {
        const got = await requirePack(f, id, area);
        expect(got).toMatchObject({ entity: { id, country }, applied: row });
        expect(got.pack).toBe(packRegistry().resolvePack(packId));
      }
    }
  });

  it('a country without a pack and no country are refused everywhere, nothing written', async () => {
    const f = await fresh();
    for (const [country, reason, code] of [
      ['FR', 'no_pack', 'no_country_pack'],
      [null, 'no_country', 'entity_country_missing'],
    ] as const) {
      const id = await entity(f, country);
      const before = await trace(f.t);
      expect(await entityPack(f.db, id)).toEqual({ ok: false, reason });
      expect(await packStatus(f, id)).toEqual({
        legalEntityId: id,
        country,
        packId: null,
        status: reason,
        applied: null,
        latestVersion: null,
        rowVersion: 0,
      });
      for (const area of AREAS) {
        expect(await refusalOf(() => requirePack(f, id, area))).toEqual(at(code));
      }
      expect(await refusalOf(() => applyPack(f.ctx, { legalEntityId: id }))).toEqual(at(code));
      expect(await trace(f.t)).toEqual(before);
    }
  });

  it('an unknown, malformed or other tenant id is the same NOT_FOUND', async () => {
    const f = await fresh();
    const other = await fresh();
    const foreign = await entity(other, 'XA');
    await applyPack(other.ctx, { legalEntityId: foreign });
    const theirs = await trace(other.t);
    const ids = [newId(), foreign, foreign.toUpperCase(), '', 'x', `${foreign}\u0000`];
    for (const id of [...ids, null as unknown as string]) {
      expect(await entityPack(f.db, id)).toEqual({ ok: false, reason: 'unknown_entity' });
      expect(await refusalOf(() => packStatus(f, id))).toBe('NOT_FOUND');
      expect(await refusalOf(() => applyPack(f.ctx, { legalEntityId: id }))).toBe('NOT_FOUND');
      for (const area of AREAS) {
        expect(await refusalOf(() => requirePack(f, id, area))).toBe('NOT_FOUND');
      }
    }
    expect(await appliedPacks(f.db)).toEqual([]);
    expect(await trace(f.t)).toMatchObject({ rows: [], audit: 0, outbox: 0 });
    expect(await trace(other.t)).toEqual(theirs);
  });

  it('without an id packStatus answers the default entity; without one, NOT_FOUND', async () => {
    const f = await fresh();
    expect(await refusalOf(() => packStatus(f))).toBe('NOT_FOUND');
    const first = await entity(f, 'XU');
    await entity(f, 'XA');
    expect(await packStatus(f)).toMatchObject({ legalEntityId: first, packId: 'xu' });
  });

  it('refuses an area whose sections the pack lacks, and only that area', async () => {
    const f = await fresh();
    const id = await entity(f, 'XA');
    await applyPack(f.ctx, { legalEntityId: id });
    const without = (...sections: ('tax' | 'chart' | 'invoice')[]) =>
      useXa((pack) => {
        for (const section of sections) delete pack[section];
      });
    const refused = async () => {
      const out: PackArea[] = [];
      for (const area of AREAS) {
        const refusal = await refusalOf(() => requirePack(f, id, area));
        if (refusal === 'no error was thrown') continue;
        expect(refusal).toEqual(at('not_in_pack'));
        out.push(area);
      }
      return out;
    };
    expect(await refused()).toEqual([]);
    without('chart');
    expect(await refused()).toEqual(['accounting']);
    without('invoice');
    expect(await refused()).toEqual(['invoicing']);
    // The chart names tax codes, so the format allows no pack with a chart and without `tax`.
    without('tax', 'chart');
    expect(await refused()).toEqual([...AREAS]);
    // What the pack lacks is said before "not applied".
    without('chart');
    const other = await entity(f, 'XA');
    expect(await refusalOf(() => requirePack(f, other, 'accounting'))).toEqual(at('not_in_pack'));
  });

  it('refuses only the areas of a registered part that is missing; an older part passes', async () => {
    const f = await fresh();
    const id = await entity(f, 'XA');
    await applyPack(f.ctx, { legalEntityId: id });
    usePackAppliersForTests([
      recorder('tax', [], { areas: ['invoicing', 'purchasing'] }),
      recorder('other', []),
    ]);
    expect(await refusalOf(() => requirePack(f, id, 'invoicing'))).toEqual(at('pack_not_applied'));
    expect(await refusalOf(() => requirePack(f, id, 'purchasing'))).toEqual(at('pack_not_applied'));
    expect((await requirePack(f, id, 'accounting')).applied.parts).toEqual({});
    await applyPack(f.ctx, { legalEntityId: id });
    useVersion('2027-01-01');
    expect((await packStatus(f, id)).status).toBe('outdated');
    for (const area of AREAS) {
      const got = await requirePack(f, id, area);
      expect(got.applied).toMatchObject({ packVersion: V0, parts: { tax: V0, other: V0 } });
      expect(got.pack.version).toBe('2027-01-01');
    }
  });

  it('a row of another pack counts as not applied, and an apply starts its parts anew', async () => {
    const f = await fresh();
    const id = await entity(f, 'XA');
    await plant(f.t, id, 'xu', '2030-01-01', { tax: '2030-01-01', gone: '2030-01-01' });
    expect(await entityPack(f.db, id)).toMatchObject({
      ok: true,
      pack: { id: 'xa' },
      applied: null,
    });
    expect(await packStatus(f, id)).toMatchObject({
      packId: 'xa',
      status: 'not_applied',
      applied: null,
      rowVersion: 4,
    });
    expect(await refusalOf(() => requirePack(f, id, 'invoicing'))).toEqual(at('pack_not_applied'));
    const calls: Call[] = [];
    usePackAppliersForTests([recorder('tax', calls)]);
    const row = await applyPack(f.ctx, { legalEntityId: id, expectedVersion: 4 });
    expect(row).toMatchObject({ packId: 'xa', packVersion: V0, parts: { tax: V0 }, version: 5 });
    expect(calls.map((c) => c.ctx.appliedVersion)).toEqual([null]);
    expect(await packAudit(f.t)).toMatchObject([
      { detail: { packId: 'xa', packVersion: [null, V0], parts: { tax: V0 } } },
    ]);
  });

  it('appliedPacks answers every row of the tenant', async () => {
    const f = await fresh();
    const rows: AppliedPack[] = [];
    for (const country of ['XA', 'XU']) {
      rows.push(await applyPack(f.ctx, { legalEntityId: await entity(f, country) }));
    }
    await entity(f, 'XA');
    const got = await appliedPacks(f.db);
    expect(got).toHaveLength(2);
    expect(got).toEqual(expect.arrayContaining(rows));
    const [first] = rows as [AppliedPack];
    expect(await f.db.read((tx) => appliedPackIn(tx, first.legalEntityId))).toEqual(first);
    expect(await f.db.read((tx) => appliedPackIn(tx, newId()))).toBeNull();
  });
});

describe('applyPack', () => {
  it('writes one row, one audit row and one event; a second apply writes nothing', async () => {
    const f = await fresh();
    const id = await entity(f, 'XA');
    usePackAppliersForTests([recorder('tax', [])]);
    const row = await applyPack(f.ctx, { legalEntityId: id.toUpperCase() });
    expect(row).toEqual({
      legalEntityId: id,
      packId: 'xa',
      packVersion: V0,
      parts: { tax: V0 },
      appliedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
      appliedBy: actor.userId,
      version: 1,
    });
    expect(await packAudit(f.t)).toEqual([
      {
        object_kind: 'legal_entity',
        object_id: id,
        actor: actor.userId,
        detail: { packId: 'xa', packVersion: [null, V0], parts: { tax: V0 } },
      },
    ]);
    expect(await packEvents(f.t)).toEqual([
      {
        topic: 'money.pack.applied',
        payload: { legalEntityId: id, packId: 'xa', packVersion: V0 },
      },
    ]);
    const before = await trace(f.t);
    expect(await applyPack(f.ctx, { legalEntityId: id })).toEqual(row);
    expect(await applyPack(f.ctx, { legalEntityId: id, expectedVersion: 1 })).toEqual(row);
    expect(await trace(f.t)).toEqual(before);
  });

  it('a new version is outdated, then ready', async () => {
    const f = await fresh();
    const id = await entity(f, 'XA');
    await applyPack(f.ctx, { legalEntityId: id });
    useVersion('2027-01-01');
    expect(await packStatus(f, id)).toMatchObject({
      status: 'outdated',
      applied: { version: V0 },
      latestVersion: '2027-01-01',
      rowVersion: 1,
    });
    const row = await applyPack(f.ctx, { legalEntityId: id });
    expect(row).toMatchObject({ packVersion: '2027-01-01', version: 2 });
    expect((await packStatus(f, id)).status).toBe('ready');
    expect((await packAudit(f.t)).at(-1)).toMatchObject({
      detail: { packVersion: [V0, '2027-01-01'] },
    });
  });

  it('a new applier is outdated, then ready; a part no longer registered keeps its entry', async () => {
    const f = await fresh();
    const id = await entity(f, 'XA');
    usePackAppliersForTests([recorder('old', [])]);
    await applyPack(f.ctx, { legalEntityId: id });
    usePackAppliersForTests([recorder('tax', [])]);
    expect((await packStatus(f, id)).status).toBe('outdated');
    useVersion('2027-01-01');
    const row = await applyPack(f.ctx, { legalEntityId: id });
    expect(row).toMatchObject({ parts: { old: V0, tax: '2027-01-01' }, version: 2 });
    expect((await packStatus(f, id)).status).toBe('ready');
  });

  it('runs the appliers in order on one transaction, with the version of their part and no handle', async () => {
    const f = await fresh();
    const id = await entity(f, 'XA');
    const calls: Call[] = [];
    definePackApplier(recorder('zeta', calls));
    definePackApplier(recorder('alpha', calls));
    // A caller that names another tenant: the appliers get the tenant of the handle.
    await applyPack(
      { ...f.ctx, tenant: { id: newId(), name: 'Workspace Co' } },
      { legalEntityId: id },
    );
    expect(calls.map((c) => c.part)).toEqual(['zeta', 'alpha']);
    expect(calls[0]?.tx).toBe(calls[1]?.tx);
    for (const call of calls) {
      expect(call).toMatchObject({ entityId: id, packId: 'xa', tx: { tenantId: f.t.tenantId } });
      expect(call.ctx).toEqual({
        actor,
        tenant: { id: f.t.tenantId, name: 'Workspace Co' },
        limits: f.ctx.limits,
        appliedVersion: null,
      });
    }
    definePackApplier(recorder('new_part', calls));
    calls.length = 0;
    await applyPack(f.ctx, { legalEntityId: id });
    expect(calls.map((c) => [c.part, c.ctx.appliedVersion])).toEqual([
      ['zeta', V0],
      ['alpha', V0],
      ['new_part', null],
    ]);
  });

  it('a skipped part stays out until it installs; nothing else is held up', async () => {
    const f = await fresh();
    const id = await entity(f, 'XA');
    let ready = false;
    usePackAppliersForTests([
      recorder('chart', [], {
        areas: ['accounting'],
        answer: () => (ready ? undefined : 'skipped'),
      }),
      recorder('tax', [], { areas: ['invoicing'] }),
    ]);
    const first = await applyPack(f.ctx, { legalEntityId: id });
    expect(first).toMatchObject({ parts: { tax: V0 }, version: 1 });
    expect(first.parts).not.toHaveProperty('chart');
    expect((await packStatus(f, id)).status).toBe('outdated');
    await requirePack(f, id, 'invoicing');
    expect(await refusalOf(() => requirePack(f, id, 'accounting'))).toEqual(at('pack_not_applied'));
    // Still skipped: nothing changed, so nothing is written.
    const before = await trace(f.t);
    expect(await applyPack(f.ctx, { legalEntityId: id })).toEqual(first);
    expect(await trace(f.t)).toEqual(before);
    ready = true;
    const second = await applyPack(f.ctx, { legalEntityId: id });
    expect(second).toMatchObject({ parts: { tax: V0, chart: V0 }, version: 2 });
    expect((await packStatus(f, id)).status).toBe('ready');
    await requirePack(f, id, 'accounting');
    // Skipped at a later version: the part keeps the version it was applied at.
    ready = false;
    useVersion('2027-01-01');
    const third = await applyPack(f.ctx, { legalEntityId: id });
    expect(third.parts).toEqual({ tax: '2027-01-01', chart: V0 });
    expect((await packStatus(f, id)).status).toBe('outdated');
    await requirePack(f, id, 'accounting');
  });

  it("an applier's record event reaches the outbox and the change feed", async () => {
    const f = await fresh();
    const id = await entity(f, 'XA');
    const payload = { typeId: newId(), id: newId(), version: 1 };
    usePackAppliersForTests([
      recorder('chart', [], { answer: () => [{ topic: 'record.created', payload }] }),
    ]);
    await applyPack(f.ctx, { legalEntityId: id });
    expect((await packEvents(f.t)).map((e) => e.topic)).toEqual([
      'money.pack.applied',
      'record.created',
    ]);
    expect(
      await admin(
        f.t,
        `select type_id::text as "typeId", record_id::text as id, version, kind
           from tenant.change_log where record_id is not null`,
      ),
    ).toEqual([{ ...payload, kind: 'created' }]);
  });

  it('a later applier that throws leaves nothing, and its error passes unchanged', async () => {
    const f = await fresh();
    const id = await entity(f, 'XA', { registrationNumber: 'before' });
    const before = await trace(f.t);
    const boom = new Error('boom');
    const fail = () => {
      throw boom;
    };
    usePackAppliersForTests([writer('tax', 'tax'), writer('chart', 'chart', fail)]);
    expect(await refusalOf(() => applyPack(f.ctx, { legalEntityId: id }))).toBe(boom);
    expect(await trace(f.t)).toEqual(before);
    usePackAppliersForTests([writer('tax', 'tax'), writer('chart', 'chart')]);
    await applyPack(f.ctx, { legalEntityId: id });
    expect(await trace(f.t)).toMatchObject({ numbers: ['chart'], rows: [{ version: 1 }] });
  });

  it('refuses a stale expectedVersion and takes the rowVersion of packStatus', async () => {
    const f = await fresh();
    const id = await entity(f, 'XA');
    const apply = (expectedVersion: number) =>
      applyPack(f.ctx, { legalEntityId: id, expectedVersion });
    const conflict = { conflict: 'version' };
    const before = await trace(f.t);
    expect(await refusalOf(() => apply(1))).toEqual(conflict);
    expect(await trace(f.t)).toEqual(before);
    expect((await apply((await packStatus(f, id)).rowVersion)).version).toBe(1);
    // Stale also when there would be nothing to write.
    expect(await refusalOf(() => apply(0))).toEqual(conflict);
    useVersion('2027-01-01');
    expect(await refusalOf(() => apply(0))).toEqual(conflict);
    expect((await apply((await packStatus(f, id)).rowVersion)).version).toBe(2);
  });

  it('two applies at once write one row and one audit row', async () => {
    const f = await fresh();
    const id = await entity(f, 'XA');
    const calls: Call[] = [];
    usePackAppliersForTests([recorder('tax', calls)]);
    const [a, b] = await Promise.all([
      applyPack(f.ctx, { legalEntityId: id }),
      applyPack(f.ctx, { legalEntityId: id }),
    ]);
    expect(a).toEqual(b);
    expect(a.version).toBe(1);
    expect(calls).toHaveLength(1);
    expect(await packAudit(f.t)).toHaveLength(1);
    expect(await packEvents(f.t)).toHaveLength(1);
  });

  it('judges a new fiscal year start by the pack and by the fiscal counters, and applies beside a counter', async () => {
    const f = await fresh();
    const id = await entity(f, 'XA', { fiscalYearStartMonth: 4 });
    await admin(
      f.t,
      `insert into tenant.record_counter_scopes (tenant_id, field_id, scope, type_id, next_value)
       values ($1::uuid, $2::uuid, $3, $4::uuid, 2)`,
      [f.t.tenantId, newId(), `FY2026|${id}`, newId()],
      true,
    );
    await applyPack(f.ctx, { legalEntityId: id });
    const month = (fiscalYearStartMonth: number) =>
      refusalOf(() =>
        updateEntity(f.ctx, { id, expectedVersion: 1, patch: { fiscalYearStartMonth } }),
      );
    const path = 'fiscalYearStartMonth';
    // A month the pack allows is still locked by the counter; for another one both rules speak.
    expect(await month(1)).toEqual(at('locked', path));
    expect(await month(2)).toEqual([...at('locked', path), ...at('not_in_pack', path)]);
  });

  it('holds the fiscal year to the pack at the first apply only', async () => {
    const f = await fresh();
    const id = await entity(f, 'XA', { fiscalYearStartMonth: 2 });
    const before = await trace(f.t);
    expect(await refusalOf(() => applyPack(f.ctx, { legalEntityId: id }))).toEqual(
      at('not_in_pack', 'fiscalYearStartMonth'),
    );
    expect(await trace(f.t)).toEqual(before);
    await updateEntity(f.ctx, { id, expectedVersion: 1, patch: { fiscalYearStartMonth: 4 } });
    await applyPack(f.ctx, { legalEntityId: id });
    useXa((pack) => {
      pack.version = '2027-01-01';
      pack.fiscalYear = { defaultStartMonth: 1, allowedStartMonths: [1] };
    });
    expect((await applyPack(f.ctx, { legalEntityId: id })).packVersion).toBe('2027-01-01');
    // A pack that says nothing of the fiscal year has no rule.
    useXa((pack) => {
      delete pack.fiscalYear;
    });
    const free = await entity(f, 'XA', { fiscalYearStartMonth: 2 });
    expect((await applyPack(f.ctx, { legalEntityId: free })).version).toBe(1);
  });

  it('.10 is newer than .2, and a newer stored version stays', async () => {
    const f = await fresh();
    const id = await entity(f, 'XA');
    useVersion('2026-12-21.2');
    await applyPack(f.ctx, { legalEntityId: id });
    useVersion('2026-12-21.10');
    expect((await packStatus(f, id)).status).toBe('outdated');
    const row = await applyPack(f.ctx, { legalEntityId: id });
    expect(row).toMatchObject({ packVersion: '2026-12-21.10', version: 2 });
    // An older build during a rollout, which also knows a part the newer one did not install.
    useVersion('2026-12-21.2');
    const calls: Call[] = [];
    usePackAppliersForTests([recorder('tax', calls)]);
    const before = await trace(f.t);
    expect((await packStatus(f, id)).status).toBe('ready');
    expect(await applyPack(f.ctx, { legalEntityId: id })).toEqual(row);
    expect(calls).toEqual([]);
    expect(await trace(f.t)).toEqual(before);
  });

  it('an archived entity is answered and applied like any other', async () => {
    const f = await fresh();
    await entity(f, 'XA');
    const id = await entity(f, 'XA');
    await setEntityArchived(f.ctx, { id, archived: true });
    expect((await packStatus(f, id)).status).toBe('not_applied');
    expect((await applyPack(f.ctx, { legalEntityId: id })).version).toBe(1);
    expect((await packStatus(f, id)).status).toBe('ready');
    const { entity: got } = await requirePack(f, id, 'invoicing');
    expect(got.archivedAt).not.toBeNull();
    expect(await appliedPacks(f.db)).toHaveLength(1);
  });
});

describe('definePackApplier', () => {
  it('refuses a repeated or malformed part and keeps the list', () => {
    definePackApplier(recorder('tax', []));
    expect(() => definePackApplier(recorder('tax', []))).toThrow('already registered');
    const long = `a${'b'.repeat(40)}`;
    for (const part of ['', 'Tax', '1tax', 'tax-map', 'tax ', long, undefined as never]) {
      expect(() => definePackApplier(recorder(part, [])), String(part)).toThrow('malformed part');
    }
    definePackApplier(recorder(long.slice(0, 40), []));
    expect(packAppliers().map((a) => a.part)).toEqual(['tax', long.slice(0, 40)]);
    // A copy: changing it changes nothing.
    packAppliers().length = 0;
    expect(packAppliers()).toHaveLength(2);
  });
});
