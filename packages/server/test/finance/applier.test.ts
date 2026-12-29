// The applier of the pack part `tax` (docs/design/part-15.md R1; Q15.35) through the real
// `applyPack`: the first apply writes the pack's defaults, a later version adds its new codes to a
// limited list and never undoes a choice, and an apply against a set of the same entity loses
// neither the new code nor the admin's list, whichever comes first.
import { readFileSync } from 'node:fs';
import { fixtureRegistry } from '@erp/country-packs/testing';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setSettings, settingsOf, taxCodeList, taxCodesAt } from '../../src/finance/tax.ts';
import {
  applyPack,
  type PackApplier,
  packAppliers,
  packStatus,
  usePackAppliersForTests,
  usePackRegistryForTests,
} from '../../src/packs/index.ts';
import {
  actor,
  applied,
  dropCode,
  entity,
  type Fixture,
  financeAudit,
  fresh,
  holdings,
  inOrder,
  purgeTenants,
  putBack,
  sql,
  stale,
  storedSettings,
  taxEvents,
  useXaWith,
  xaCode,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const DAY = '2027-03-01';
const V1 = '2027-01-01';
const V2 = '2027-02-01';
const XA = ['S20', 'R10', 'K'];

beforeEach(() => usePackRegistryForTests(fixtureRegistry()));
afterEach(putBack);
afterAll(purgeTenants);

const apply = (f: Fixture, legalEntityId: string) => applyPack(f.ctx, { legalEntityId });
/** An entity in `XA`, the pack applied, that offers only these codes (settings version 2). */
async function offering(f: Fixture, offeredCodes: string[]): Promise<string> {
  const id = await applied(f, 'XA');
  await setSettings(f.ctx, { legalEntityId: id, expectedVersion: 1, offeredCodes });
  return id;
}
/**
 * Leaves only this part registered, for a case that asks whether an entity is `ready`: the chart of
 * the ledger (T18L) stays skipped in a tenant without the ledger's record types, as these are, and
 * so the entity `outdated` (packages/server/test/ledger/accounts.test.ts).
 */
const onlyTax = () => usePackAppliersForTests(packAppliers().filter((a) => a.part === 'tax'));
const offeredNames = async (f: Fixture, id: string) =>
  (await taxCodesAt(f.db, id, DAY)).map((c) => c.code);

describe('the applier module', () => {
  it('is registered for invoicing and purchasing, and imports neither index.ts nor tax.ts', () => {
    const own = packAppliers().find((applier) => applier.part === 'tax');
    expect(own?.areas).toEqual(['invoicing', 'purchasing']);
    const importsOf = (file: string) =>
      [
        ...readFileSync(new URL(`../../src/${file}`, import.meta.url), 'utf8').matchAll(
          /(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g,
        ),
      ].map((match) => match[1]);
    expect(importsOf('packs/tax.ts').sort()).toEqual([
      '../finance/tax-settings.ts',
      './apply.ts',
      '@erp/db',
    ]);
    expect(importsOf('finance/tax-settings.ts').sort()).toEqual(['@erp/country-packs', '@erp/db']);
    expect(importsOf('packs/appliers.ts')).toContain('./tax.ts');
  });
});

describe('an apply', () => {
  it('writes the defaults of the pack once, with an event; a second apply writes nothing', async () => {
    onlyTax();
    const f = await fresh();
    const id = await applied(f, 'XA');
    expect(await storedSettings(f, id)).toEqual({
      pack_id: 'xa',
      offered_codes: null,
      default_sales_code: null,
      default_purchase_code: null,
      exemption_options: [],
      known_codes: XA,
      version: 1,
      updated_at: expect.any(String),
      updated_by: actor.userId,
    });
    expect(await taxEvents(f, id)).toEqual([{ kind: 'settings', id }]);
    expect((await packStatus(f, id)).status).toBe('ready');
    const before = await holdings(f);
    await apply(f, id);
    // Another part is the reason of this apply: this one is called and writes nothing.
    usePackAppliersForTests([...packAppliers(), { part: 'late', apply: async () => {} }]);
    expect((await apply(f, id)).parts).toHaveProperty('late');
    expect(await holdings(f)).toMatchObject({ settings: before?.settings });
    expect(await taxEvents(f, id)).toHaveLength(1);
  });

  it('at the version it was applied at it writes nothing, even without a row', async () => {
    const f = await fresh();
    const id = await applied(f, 'XA');
    await sql(
      f.t,
      'delete from tenant.tax_entity_settings where legal_entity_id = $1::uuid',
      [id],
      true,
    );
    // Another part is the reason of this apply, so this one is called.
    usePackAppliersForTests([...packAppliers(), { part: 'late', apply: async () => {} }]);
    expect((await apply(f, id)).parts).toHaveProperty('late');
    expect(await storedSettings(f, id)).toBeUndefined();
    expect(await taxEvents(f, id)).toHaveLength(1);
  });

  it('a new code joins a list, with the event naming it, and what was left out stays out', async () => {
    const f = await fresh();
    const id = await offering(f, ['K']);
    useXaWith(V1, [xaCode('N1'), xaCode('N2')]);
    // Shipped, not yet applied: known to the list of codes, not offered.
    const before = (await taxCodeList(f.db, id, DAY)).codes;
    expect(before.map((c) => [c.code, c.offered])).toEqual([
      ['S20', true],
      ['R10', false],
      ['K', true],
      ['N1', false],
      ['N2', false],
    ]);
    await apply(f, id);
    expect(await settingsOf(f.db, id)).toMatchObject({
      offeredCodes: ['K', 'N1', 'N2'],
      packVersion: V1,
      version: 3,
    });
    expect(await offeredNames(f, id)).toEqual(['S20', 'K', 'N1', 'N2']);
    expect((await storedSettings(f, id))?.known_codes).toEqual([...XA, 'N1', 'N2']);
    expect((await taxEvents(f, id)).at(-1)).toEqual({
      kind: 'settings',
      id,
      added: ['N1', 'N2'],
    });
    // The admin takes one out again; the next version does not bring it back.
    await setSettings(f.ctx, { legalEntityId: id, expectedVersion: 3, offeredCodes: ['K', 'N1'] });
    useXaWith(V2, [xaCode('N1'), xaCode('N2'), xaCode('N3')]);
    await apply(f, id);
    expect((await settingsOf(f.db, id)).offeredCodes).toEqual(['K', 'N1', 'N3']);
    expect((await taxEvents(f, id)).at(-1)).toMatchObject({ added: ['N3'] });
  });

  it('"all" stays "all": only the known codes grow, with no version and no event', async () => {
    const f = await fresh();
    const id = await applied(f, 'XA');
    const row = await storedSettings(f, id);
    useXaWith(V1, [xaCode('N1')]);
    await apply(f, id);
    expect(await storedSettings(f, id)).toEqual({ ...row, known_codes: [...XA, 'N1'] });
    expect(await offeredNames(f, id)).toEqual([...XA, 'N1']);
    expect(await taxEvents(f, id)).toHaveLength(1);
    // A version with no new code writes nothing of the settings either.
    const same = await storedSettings(f, id);
    useXaWith(V2, [xaCode('N1')]);
    await apply(f, id);
    expect(await storedSettings(f, id)).toEqual(same);
    expect(await taxEvents(f, id)).toHaveLength(1);
  });

  it('a row of another pack counts as none: the defaults of this one, the version counted on', async () => {
    const f = await fresh();
    const id = await entity(f, 'XA');
    await sql(
      f.t,
      `insert into tenant.tax_entity_settings
         (tenant_id, legal_entity_id, pack_id, offered_codes, default_sales_code, known_codes, version)
       values ($1::uuid, $2::uuid, 'xu', '{US_ST}', 'US_ST', '{US_ST}', 4)`,
      [f.t.tenantId, id],
      true,
    );
    usePackAppliersForTests([]);
    await apply(f, id);
    expect(await settingsOf(f.db, id)).toMatchObject({
      packId: 'xa',
      offeredCodes: null,
      defaultSalesCode: 'S20',
      dropped: [],
      version: 0,
      updatedAt: null,
    });
    usePackAppliersForTests(null);
    await apply(f, id);
    expect(await storedSettings(f, id)).toMatchObject({
      pack_id: 'xa',
      offered_codes: null,
      default_sales_code: null,
      known_codes: XA,
      version: 5,
    });
    expect(await taxEvents(f, id)).toEqual([{ kind: 'settings', id }]);
  });

  it('a pack without tax writes nothing; the version that adds it writes the defaults', async () => {
    const f = await fresh();
    useXaWith(V1, [], (pack) => {
      delete pack.tax;
      delete pack.chart;
      delete pack.reports;
    });
    const id = await applied(f, 'XA');
    expect(await storedSettings(f, id)).toBeUndefined();
    expect(await taxEvents(f, id)).toEqual([]);
    useXaWith(V2);
    await apply(f, id);
    expect(await storedSettings(f, id)).toMatchObject({ known_codes: XA, version: 1 });
  });

  it('a later applier that throws leaves no row and no event', async () => {
    const f = await fresh();
    const id = await entity(f, 'XA');
    const before = await holdings(f);
    const seen: unknown[] = [];
    const boom = new Error('boom');
    const thrower: PackApplier = {
      part: 'later',
      apply: async (tx) => {
        seen.push(...(await tx.query('select pack_id from tenant.tax_entity_settings')));
        throw boom;
      },
    };
    usePackAppliersForTests([...packAppliers(), thrower]);
    await expect(apply(f, id)).rejects.toBe(boom);
    expect(seen, 'the row was there inside the transaction').toEqual([{ pack_id: 'xa' }]);
    expect(await holdings(f)).toEqual(before);
  });
});

describe('a choice and a new pack version', () => {
  it('a set of one default between the release and its apply: the new code still joins', async () => {
    const f = await fresh();
    const id = await offering(f, ['S20']);
    useXaWith(V1, [xaCode('N1')]);
    await setSettings(f.ctx, { legalEntityId: id, expectedVersion: 2, defaultSalesCode: 'R10' });
    expect(await storedSettings(f, id)).toMatchObject({ offered_codes: ['S20'], known_codes: XA });
    await apply(f, id);
    expect(await settingsOf(f.db, id)).toMatchObject({
      offeredCodes: ['S20', 'N1'],
      defaultSalesCode: 'R10',
      version: 4,
    });
  });

  it('a list sent between the release and its apply is made from the new codes too', async () => {
    const f = await fresh();
    const id = await offering(f, ['S20']);
    useXaWith(V1, [xaCode('N1')]);
    // The same list again: the admin saw N1 and left it out, which is worth a change.
    const set = { legalEntityId: id, expectedVersion: 2, offeredCodes: ['S20'] };
    expect(await setSettings(f.ctx, set)).toMatchObject({ offeredCodes: ['S20'], version: 3 });
    expect((await financeAudit(f, id)).at(-1)?.detail).toEqual({
      changes: { knownCodes: [XA, [...XA, 'N1']] },
    });
    await apply(f, id);
    expect(await settingsOf(f.db, id)).toMatchObject({ offeredCodes: ['S20'], version: 3 });
  });

  it('a list set by an older build keeps what the newer one offered and forgets no code', async () => {
    const f = await fresh();
    const id = await offering(f, ['S20', 'R10']);
    useXaWith(V1, [xaCode('N1'), xaCode('N2')]);
    await apply(f, id);
    await setSettings(f.ctx, {
      legalEntityId: id,
      expectedVersion: 3,
      offeredCodes: ['S20', 'R10', 'N1'],
    });
    // The older build, which knows neither N1 nor N2.
    usePackRegistryForTests(fixtureRegistry());
    expect(await settingsOf(f.db, id)).toMatchObject({
      offeredCodes: ['S20', 'R10'],
      dropped: ['N1'],
    });
    await setSettings(f.ctx, { legalEntityId: id, expectedVersion: 4, offeredCodes: ['S20'] });
    expect(await storedSettings(f, id)).toMatchObject({
      offered_codes: ['S20', 'N1'],
      known_codes: [...XA, 'N1', 'N2'],
    });
    // The next version: R10 and N2 were left out and stay out, only N3 is new.
    useXaWith(V2, [xaCode('N1'), xaCode('N2'), xaCode('N3')]);
    await apply(f, id);
    expect((await settingsOf(f.db, id)).offeredCodes).toEqual(['S20', 'N1', 'N3']);
  });

  it('a list set by an older build instead of "all" keeps the newer codes "all" offered', async () => {
    const f = await fresh();
    const id = await applied(f, 'XA');
    useXaWith(V1, [xaCode('N1')]);
    await apply(f, id);
    usePackRegistryForTests(fixtureRegistry());
    await setSettings(f.ctx, { legalEntityId: id, expectedVersion: 1, offeredCodes: ['S20'] });
    useXaWith(V1, [xaCode('N1')]);
    expect(await settingsOf(f.db, id)).toMatchObject({ offeredCodes: ['S20', 'N1'], dropped: [] });
  });

  it('a code dropped, a set of another member, the code back: offered as before', async () => {
    const f = await fresh();
    const id = await offering(f, ['S20', 'K']);
    useXaWith(V1, [], (pack) => dropCode(pack, 'K'));
    await apply(f, id);
    await setSettings(f.ctx, { legalEntityId: id, expectedVersion: 2, defaultSalesCode: 'R10' });
    expect(await settingsOf(f.db, id)).toMatchObject({ offeredCodes: ['S20'], dropped: ['K'] });
    useXaWith(V2);
    await apply(f, id);
    expect(await settingsOf(f.db, id)).toMatchObject({
      offeredCodes: ['S20', 'K'],
      dropped: [],
      version: 3,
    });
    expect(await taxEvents(f, id)).toHaveLength(3);
  });

  it('a code left out, dropped by a version that adds another, then back: still left out', async () => {
    const f = await fresh();
    const id = await offering(f, ['S20']);
    useXaWith(V1, [xaCode('N1')], (pack) => dropCode(pack, 'K'));
    await apply(f, id);
    expect((await storedSettings(f, id))?.known_codes).toEqual([...XA, 'N1']);
    useXaWith(V2, [xaCode('N1')]);
    await apply(f, id);
    expect((await settingsOf(f.db, id)).offeredCodes).toEqual(['S20', 'N1']);
    // The same for "every code", whose row only has its known codes written.
    usePackRegistryForTests(fixtureRegistry());
    const all = await applied(f, 'XA');
    useXaWith(V1, [xaCode('N1')], (pack) => dropCode(pack, 'K'));
    await apply(f, all);
    expect((await storedSettings(f, all))?.known_codes).toEqual([...XA, 'N1']);
  });
});

describe('an apply against a set of the offered codes', () => {
  const release = () => useXaWith(V1, [xaCode('N1')]);
  const change = (f: Fixture, id: string) => () =>
    setSettings(f.ctx, { legalEntityId: id, expectedVersion: 2, offeredCodes: ['R10'] });

  it('the apply first: the code joined and the set is stale', async () => {
    const f = await fresh();
    const id = await offering(f, ['S20']);
    release();
    const ended = await inOrder(f, [() => apply(f, id), change(f, id)]);
    expect(ended).toMatchObject([
      { status: 'fulfilled', value: { packVersion: V1 } },
      { status: 'rejected', reason: { reason: stale.conflict } },
    ]);
    expect(await settingsOf(f.db, id)).toMatchObject({ offeredCodes: ['S20', 'N1'], version: 3 });
  });

  it("the set first: the admin's list stands", async () => {
    const f = await fresh();
    const id = await offering(f, ['S20']);
    release();
    const ended = await inOrder(f, [change(f, id), () => apply(f, id)]);
    expect(ended.map((e) => e.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(await settingsOf(f.db, id)).toMatchObject({ offeredCodes: ['R10'], version: 3 });
    expect((await storedSettings(f, id))?.known_codes).toEqual([...XA, 'N1']);
  });

  it('twenty pairs at once: every pair ends in one of the two ways', async () => {
    onlyTax();
    const f = await fresh();
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) ids.push(await offering(f, ['S20']));
    release();
    const ended = await Promise.all(
      ids.map(async (id, i) => {
        const both = [() => apply(f, id), change(f, id)];
        const [first, second] = await Promise.allSettled(
          (i % 2 ? both : [...both].reverse()).map((run) => run()),
        );
        return i % 2 ? { applied: first, set: second } : { applied: second, set: first };
      }),
    );
    for (const [i, id] of ids.entries()) {
      const { applied: one, set } = ended[i] ?? {};
      expect(one, `pair ${i}`).toMatchObject({ status: 'fulfilled', value: { packVersion: V1 } });
      const settings = await settingsOf(f.db, id);
      expect(settings.version).toBe(3);
      if (set?.status === 'fulfilled') {
        expect(settings.offeredCodes).toEqual(['R10']);
      } else {
        expect(set?.reason).toMatchObject({ code: 'CONFLICT', reason: 'stale_version' });
        expect(settings.offeredCodes).toEqual(['S20', 'N1']);
      }
      expect((await storedSettings(f, id))?.known_codes).toEqual([...XA, 'N1']);
      expect((await packStatus(f, id)).status).toBe('ready');
    }
  }, 60_000);
});
