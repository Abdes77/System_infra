// The tax codes and settings of a legal entity (docs/design/part-15.md R1; Q15.31, Q15.32): the
// pack's rate on a day with no tenant write, the offered codes as a choice for forms only, what a
// set writes and refuses, and two sets, or a set and an archive, of one entity at once. The shipped
// packs `se` and `us` for the data, the fixture packs `XA` and `XU` for the rules. What an apply
// installs, and a set against an apply, is in applier.test.ts.
import type { CountryPack } from '@erp/country-packs';
import { fixtureRegistry } from '@erp/country-packs/testing';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { localDay } from '@erp/money';
import { determineTax } from '@erp/tax';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  packCodesAt,
  setSettings,
  settingsOf,
  type TaxSettingsInput,
  taxCodeList,
  taxCodesAt,
  taxFind,
} from '../../src/finance/tax.ts';
import { setEntityArchived } from '../../src/money/entities.ts';
import {
  applyPack,
  packRegistry,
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
  issue,
  purgeTenants,
  putBack,
  refusalOf,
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

const DAY = '2026-12-23';
const names = (codes: readonly { code: string }[]) => codes.map((c) => c.code);
const packOf = (country: string): CountryPack => {
  const answer = packRegistry().packFor(country);
  if (!answer.ok) throw new Error(`no pack for ${country}`);
  return answer.pack;
};
const allCodes = (country: string) => names(packOf(country).tax?.codes ?? []);

afterEach(putBack);
afterAll(purgeTenants);

describe('codes with the shipped packs', () => {
  it('SE: every code with its rate, the purchase kinds and the side it applies to', async () => {
    const f = await fresh();
    const id = await applied(f, 'SE');
    const codes = await packCodesAt(f.db, id, DAY);
    expect(names(codes)).toEqual(allCodes('SE'));
    const byCode = new Map(codes.map((c) => [c.code, c]));
    const { version } = packOf('SE');
    expect(byCode.get('S25')).toEqual({
      id: 'se:S25',
      code: 'S25',
      category: 'S',
      rateClass: 'standard',
      country: 'SE',
      rate: '25',
      packId: 'se',
      packVersion: version,
      providerRated: false,
      appliesTo: 'both',
    });
    expect(byCode.get('PEG25')).toMatchObject({ purchaseKind: 'eu_goods', appliesTo: 'purchases' });
    expect(byCode.get('AE')).toMatchObject({ exemptionCode: 'VATEX-EU-AE', appliesTo: 'sales' });
    // Without a choice every code is offered.
    expect(await taxCodesAt(f.db, id, DAY)).toEqual(codes);
  });

  it('SE offering only S25: a form gets that and the defaults, a calculation still every code', async () => {
    const f = await fresh();
    const id = await applied(f, 'SE');
    const every = await packCodesAt(f.db, id, DAY);
    await setSettings(f.ctx, {
      legalEntityId: id,
      expectedVersion: 1,
      offeredCodes: ['S25'],
      defaultSalesCode: 'S6',
      defaultPurchaseCode: 'PEG25',
    });
    const offered = await taxCodesAt(f.db, id, DAY);
    expect(names(offered)).toEqual(['S25', 'S6', 'PEG25']);
    expect(offered[2]).toMatchObject({ purchaseKind: 'eu_goods' });
    expect(await packCodesAt(f.db, id, DAY)).toEqual(every);
    expect(names(every)).toContain('S12');
    const list = await taxCodeList(f.db, id, DAY);
    expect(names(list.codes)).toEqual(names(every));
    expect(names(list.codes.filter((c) => c.offered))).toEqual(['S25', 'S6', 'PEG25']);
    // `determineTax` finds the codes the forms do not offer.
    const find = await taxFind(f.db, id, DAY);
    for (const category of ['K', 'AE', 'G', 'O'] as const) {
      expect(find('SE', { category }), category).toMatchObject({ category, packId: 'se' });
    }
    const chosen = every.find((c) => c.code === 'S25');
    if (!chosen) throw new Error('no S25');
    expect(
      determineTax({
        seller: { country: 'SE', registrations: [{ country: 'SE', scheme: 'vat' }] },
        buyer: { country: 'DE', vatNumber: 'DE123456788', vatValid: true },
        supply: 'services',
        chosen,
        find,
      }),
    ).toMatchObject({ ok: true, code: { code: 'AE' }, reason: 'reverse_charge' });
  });

  it('the rates of other states come from the EU layer, dated, and are in no list', async () => {
    const f = await fresh();
    const id = await applied(f, 'SE');
    const rate = async (country: string, day: string) =>
      (await taxFind(f.db, id, day))(country, { rateClass: 'standard' });
    expect(await rate('DE', DAY)).toMatchObject({ code: 'OSS_DE_STD', rate: '19', country: 'DE' });
    expect((await rate('FI', '2024-08-31'))?.rate).toBe('24');
    expect((await rate('FI', '2024-09-01'))?.rate).toBe('25.5');
    expect(await rate('SE', DAY)).toMatchObject({ code: 'S25', rate: '25' });
    expect(names(await packCodesAt(f.db, id, DAY)).filter((c) => c.startsWith('OSS'))).toEqual([]);
  });

  it('US: the codes are rated by the provider', async () => {
    const f = await fresh();
    const id = await applied(f, 'US', { baseCurrency: 'USD' });
    for (const codes of [await packCodesAt(f.db, id, DAY), await taxCodesAt(f.db, id, DAY)]) {
      expect(names(codes)).toEqual(allCodes('US'));
      for (const code of codes) expect(code).toMatchObject({ rate: '0', providerRated: true });
    }
    expect(await settingsOf(f.db, id)).toMatchObject({
      packId: 'us',
      defaultSalesCode: 'US_ST',
      defaultPurchaseCode: 'US_NT',
    });
  });
});

describe('codes by day', () => {
  beforeEach(() => usePackRegistryForTests(fixtureRegistry()));

  it('a new rate counts from its day with no tenant write', async () => {
    const f = await fresh();
    const id = await applied(f, 'XA');
    const before = await holdings(f);
    const rates = async (day: string) => {
      const find = await taxFind(f.db, id, day);
      const lists = [
        await packCodesAt(f.db, id, day),
        await taxCodesAt(f.db, id, day),
        (await taxCodeList(f.db, id, day)).codes,
        [find('XA', { rateClass: 'standard' })],
      ];
      return lists.map((list) => list.find((c) => c?.code === 'S20')?.rate);
    };
    expect(await rates('2026-12-31')).toEqual(['20', '20', '20', '20']);
    expect(await rates('2027-01-01')).toEqual(['21', '21', '21', '21']);
    expect(await holdings(f)).toEqual(before);
  });

  it('XU: a provider rates the codes; a code without a rate on the day is left out', async () => {
    const f = await fresh();
    const us = await applied(f, 'XU', { baseCurrency: 'USD' });
    expect(await taxCodesAt(f.db, us, DAY)).toMatchObject([
      { code: 'US_ST', rate: '0', providerRated: true, appliesTo: 'both' },
      { code: 'US_EX', rate: '0', providerRated: true, appliesTo: 'sales' },
      { code: 'US_NT', rate: '0', providerRated: true, appliesTo: 'both' },
    ]);
    const xa = await applied(f, 'XA');
    useXaWith('2027-01-01', [xaCode('LATER', { rates: [{ validFrom: '2027-07-01', rate: '7' }] })]);
    await applyPack(f.ctx, { legalEntityId: xa });
    for (const read of [packCodesAt, taxCodesAt]) {
      expect(names(await read(f.db, xa, '2027-06-30'))).toEqual(['S20', 'R10', 'K']);
      expect(names(await read(f.db, xa, '2027-07-01'))).toEqual(['S20', 'R10', 'K', 'LATER']);
    }
  });

  it('the list names the codes and takes today where the entity is', async () => {
    const f = await fresh();
    // 25 hours apart, so the two are never on the same day.
    for (const timeZone of ['Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
      const id = await applied(f, 'XA', { timeZone });
      const from = localDay(new Date(), timeZone);
      const list = await taxCodeList(f.db, id);
      expect([from, localDay(new Date(), timeZone)]).toContain(list.day);
      expect(list).toEqual(await taxCodeList(f.db, id, list.day));
    }
    const id = await applied(f, 'XA');
    const { version, tax } = packOf('XA');
    const list = await taxCodeList(f.db, id, DAY);
    expect(list).toMatchObject({ packId: 'xa', packVersion: version, day: DAY });
    expect(list.codes).toEqual(
      (await packCodesAt(f.db, id, DAY)).map((code, i) => ({
        ...code,
        name: tax?.codes[i]?.name,
        offered: true,
        source: 'pack',
      })),
    );
  });

  it('a malformed day is refused by all four', async () => {
    const f = await fresh();
    const id = await applied(f, 'XA');
    for (const day of ['2026-02-30', '2026-1-1', '', 'today', null as unknown as string]) {
      for (const read of [packCodesAt, taxCodesAt, taxFind, taxCodeList]) {
        expect(await refusalOf(() => read(f.db, id, day)), `${read.name} ${day}`).toEqual(
          issue('day', 'invalid_day'),
        );
      }
    }
  });
});

describe('the gate', () => {
  beforeEach(() => usePackRegistryForTests(fixtureRegistry()));

  const calls = (f: Fixture, id: string): [string, () => Promise<unknown>][] => [
    ['packCodesAt', () => packCodesAt(f.db, id, DAY)],
    ['taxCodesAt', () => taxCodesAt(f.db, id, DAY)],
    ['taxFind', () => taxFind(f.db, id, DAY)],
    ['taxCodeList', () => taxCodeList(f.db, id)],
    ['settingsOf', () => settingsOf(f.db, id)],
    [
      'setSettings',
      () => setSettings(f.ctx, { legalEntityId: id, expectedVersion: 0, offeredCodes: null }),
    ],
  ];

  it('no country, no pack and a pack not applied are refused everywhere, nothing written', async () => {
    const f = await fresh();
    const cases = [
      [await entity(f, null), 'entity_country_missing'],
      [await entity(f, 'FR'), 'no_country_pack'],
      [await entity(f, 'XA'), 'pack_not_applied'],
    ] as const;
    const before = await holdings(f);
    for (const [id, code] of cases) {
      for (const [name, call] of calls(f, id)) {
        expect(await refusalOf(call), name).toEqual(issue('legalEntityId', code));
      }
    }
    expect(await holdings(f)).toEqual(before);
  });

  it('an unknown, malformed or other tenant id is the same NOT_FOUND, and the other is unchanged', async () => {
    const [f, other] = [await fresh(), await fresh()];
    const foreign = await applied(other, 'XA');
    const before = [await holdings(f), await holdings(other)];
    for (const id of [newId(), 'x', foreign, foreign.toUpperCase()]) {
      for (const [name, call] of calls(f, id)) {
        expect(await refusalOf(call), name).toBe('NOT_FOUND');
      }
    }
    expect([await holdings(f), await holdings(other)]).toEqual(before);
  });

  it('a company applied before the part `tax` shipped is refused until the next apply', async () => {
    const f = await fresh();
    const id = await entity(f, 'XA');
    usePackAppliersForTests([]);
    await applyPack(f.ctx, { legalEntityId: id });
    usePackAppliersForTests(null);
    expect(await refusalOf(() => settingsOf(f.db, id))).toEqual(
      issue('legalEntityId', 'pack_not_applied'),
    );
    await applyPack(f.ctx, { legalEntityId: id });
    expect(await settingsOf(f.db, id)).toMatchObject({ version: 1 });
  });

  it('an archived entity is answered, and a set of it refused', async () => {
    const f = await fresh();
    const id = await applied(f, 'XA');
    await setEntityArchived(f.ctx, { id, archived: true });
    for (const [name, call] of calls(f, id).slice(0, 5)) {
      expect(await refusalOf(call), name).toBe('no error was thrown');
    }
    const before = await holdings(f);
    const set = { legalEntityId: id, expectedVersion: 1, offeredCodes: ['S20'] };
    expect(await refusalOf(() => setSettings(f.ctx, set))).toEqual(
      issue('legalEntityId', 'archived'),
    );
    expect(await holdings(f)).toEqual(before);
  });
});

describe('setSettings', () => {
  beforeEach(() => usePackRegistryForTests(fixtureRegistry()));

  const withExemptions = (version: string, ids: string[]) =>
    useXaWith(version, [], (pack) => {
      if (!pack.tax) return;
      pack.tax.exemptions = ids.map((id) => ({
        id,
        exemptionCode: 'VATEX-EU-IC',
        text: { en: id },
        categories: ['K'],
      }));
    });

  it('writes the sent members in one change with an audit row of [old, new] and an event', async () => {
    withExemptions('2026-12-22', ['ex-a', 'ex-b']);
    const f = await fresh();
    const id = await applied(f, 'XA');
    const start = await settingsOf(f.db, id);
    expect(start).toEqual({
      legalEntityId: id,
      packId: 'xa',
      packVersion: '2026-12-22',
      offeredCodes: null,
      defaultSalesCode: 'S20',
      defaultPurchaseCode: 'S20',
      exemptionOptions: [],
      dropped: [],
      version: 1,
      updatedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
    });
    // An id in upper case is the same entity; lists come back once each, in pack order.
    const set = await setSettings(f.ctx, {
      legalEntityId: id.toUpperCase(),
      expectedVersion: 1,
      offeredCodes: ['K', 'R10', 'K'],
      defaultSalesCode: 'R10',
      exemptionOptions: ['ex-b', 'ex-a', 'ex-b'],
    });
    expect(set).toEqual({
      ...start,
      offeredCodes: ['R10', 'K'],
      defaultSalesCode: 'R10',
      exemptionOptions: ['ex-a', 'ex-b'],
      version: 2,
      updatedAt: set.updatedAt,
    });
    expect(await settingsOf(f.db, id)).toEqual(set);
    expect(await storedSettings(f, id)).toMatchObject({
      default_sales_code: 'R10',
      default_purchase_code: null,
      known_codes: ['S20', 'R10', 'K'],
      updated_by: actor.userId,
    });
    expect(await financeAudit(f, id)).toEqual([
      {
        action: 'finance.tax.settings.set',
        object_kind: 'legal_entity',
        actor: actor.userId,
        detail: {
          changes: {
            offeredCodes: [null, ['R10', 'K']],
            defaultSalesCode: [null, 'R10'],
            exemptionOptions: [[], ['ex-a', 'ex-b']],
          },
        },
      },
    ]);
    expect((await taxEvents(f, id)).at(-1)).toEqual({ kind: 'settings', id });

    // null: every code again, and the pack's default.
    const back = await setSettings(f.ctx, {
      legalEntityId: id,
      expectedVersion: 2,
      offeredCodes: null,
      defaultSalesCode: null,
      exemptionOptions: [],
    });
    expect(back).toEqual({ ...start, version: 3, updatedAt: back.updatedAt });
    expect((await financeAudit(f, id)).at(-1)?.detail).toEqual({
      changes: {
        offeredCodes: [['R10', 'K'], null],
        defaultSalesCode: ['R10', null],
        exemptionOptions: [['ex-a', 'ex-b'], []],
      },
    });
  });

  it('what is stored already writes nothing, after the version was judged', async () => {
    const f = await fresh();
    const id = await applied(f, 'XA');
    const set = { legalEntityId: id, offeredCodes: ['S20', 'R10'], defaultSalesCode: 'R10' };
    const first = await setSettings(f.ctx, { ...set, expectedVersion: 1 });
    const before = await holdings(f);
    expect(await setSettings(f.ctx, { ...set, expectedVersion: 2 })).toEqual(first);
    expect(await setSettings(f.ctx, { legalEntityId: id, expectedVersion: 2 })).toEqual(first);
    expect(await refusalOf(() => setSettings(f.ctx, { ...set, expectedVersion: 1 }))).toEqual(
      stale,
    );
    expect(await holdings(f)).toEqual(before);
  });

  it('refuses what the pack does not have, each by its path, and writes nothing', async () => {
    withExemptions('2026-12-22', ['ex-a']);
    const f = await fresh();
    const id = await applied(f, 'XA');
    useXaWith('2026-12-22', [xaCode('BUY', { appliesTo: 'purchases' })]);
    const before = await holdings(f);
    const refused = (input: Partial<TaxSettingsInput>) =>
      refusalOf(() => setSettings(f.ctx, { legalEntityId: id, expectedVersion: 1, ...input }));
    expect(await refused({ offeredCodes: ['S20', 's20', 'OSS_DE_STD', ''] })).toEqual([
      { path: 'offeredCodes.1', code: 'unknown_code' },
      { path: 'offeredCodes.2', code: 'unknown_code' },
      { path: 'offeredCodes.3', code: 'unknown_code' },
    ]);
    // A code of the pack for the other side is no default.
    expect(await refused({ defaultSalesCode: 'BUY' })).toEqual(
      issue('defaultSalesCode', 'unknown_code'),
    );
    expect(await refused({ defaultPurchaseCode: 'K' })).toEqual(
      issue('defaultPurchaseCode', 'unknown_code'),
    );
    expect(await refused({ defaultSalesCode: 'S99', exemptionOptions: ['ex-a'] })).toEqual([
      { path: 'defaultSalesCode', code: 'unknown_code' },
      { path: 'exemptionOptions.0', code: 'unknown_exemption' },
    ]);
    for (const expectedVersion of [0, 2]) {
      expect(await refused({ expectedVersion, offeredCodes: ['S99'] })).toEqual(stale);
    }
    expect(await holdings(f)).toEqual(before);
    // The controls.
    expect(await refused({ defaultSalesCode: 'K', defaultPurchaseCode: 'BUY' })).toBe(
      'no error was thrown',
    );
  });

  it('an empty list offers the defaults only', async () => {
    const f = await fresh();
    const id = await applied(f, 'XA');
    const set = await setSettings(f.ctx, {
      legalEntityId: id,
      expectedVersion: 1,
      offeredCodes: [],
      defaultPurchaseCode: 'R10',
    });
    expect(set.offeredCodes).toEqual([]);
    expect(names(await taxCodesAt(f.db, id, DAY))).toEqual(['S20', 'R10']);
  });

  it('a stored code or exemption the pack no longer has is named, never rewritten', async () => {
    withExemptions('2026-12-22', ['ex-a', 'ex-b']);
    const f = await fresh();
    const id = await applied(f, 'XA');
    await setSettings(f.ctx, {
      legalEntityId: id,
      expectedVersion: 1,
      offeredCodes: ['S20', 'K'],
      defaultSalesCode: 'K',
      exemptionOptions: ['ex-a', 'ex-b'],
    });
    const row = await storedSettings(f, id);
    useXaWith('2027-01-01', [], (pack) => {
      dropCode(pack, 'K');
      if (!pack.tax) return;
      pack.tax.exemptions = [
        { id: 'ex-b', exemptionCode: 'VATEX-EU-IC', text: { en: 'b' }, categories: ['K'] },
      ];
    });
    for (const again of [false, true]) {
      if (again) await applyPack(f.ctx, { legalEntityId: id });
      expect(await settingsOf(f.db, id)).toMatchObject({
        offeredCodes: ['S20'],
        defaultSalesCode: 'S20',
        exemptionOptions: ['ex-b'],
        dropped: ['K', 'ex-a'],
        version: 2,
      });
      expect(names(await taxCodesAt(f.db, id, DAY))).toEqual(['S20']);
      expect(await storedSettings(f, id)).toEqual(row);
    }
    // A set of another member leaves them, a new list keeps them.
    await setSettings(f.ctx, { legalEntityId: id, expectedVersion: 2, defaultPurchaseCode: 'R10' });
    expect(await storedSettings(f, id)).toEqual({
      ...row,
      default_purchase_code: 'R10',
      version: 3,
      updated_at: expect.any(String),
    });
    await setSettings(f.ctx, {
      legalEntityId: id,
      expectedVersion: 3,
      offeredCodes: ['R10'],
      exemptionOptions: [],
    });
    expect(await storedSettings(f, id)).toMatchObject({
      offered_codes: ['R10', 'K'],
      exemption_options: ['ex-a'],
      default_sales_code: 'K',
    });
    // The code is back: offered and the default as before.
    withExemptions('2027-02-01', ['ex-a', 'ex-b']);
    expect(await settingsOf(f.db, id)).toMatchObject({
      offeredCodes: ['R10', 'K'],
      defaultSalesCode: 'K',
      exemptionOptions: ['ex-a'],
      dropped: [],
    });
  });

  it('a default the pack no longer has for its side is the default of the pack', async () => {
    const f = await fresh();
    const id = await applied(f, 'XA');
    await setSettings(f.ctx, { legalEntityId: id, expectedVersion: 1, defaultSalesCode: 'R10' });
    useXaWith('2027-01-01', [], (pack) => {
      const code = pack.tax?.codes.find((c) => c.code === 'R10');
      if (code) code.appliesTo = 'purchases';
    });
    expect(await settingsOf(f.db, id)).toMatchObject({ defaultSalesCode: 'S20', dropped: ['R10'] });
  });

  it('a default not chosen follows the pack', async () => {
    const f = await fresh();
    const id = await applied(f, 'XA');
    useXaWith('2027-01-01', [], (pack) => {
      if (pack.tax) pack.tax.defaults.sales = 'R10';
    });
    expect(await settingsOf(f.db, id)).toMatchObject({
      defaultSalesCode: 'R10',
      defaultPurchaseCode: 'S20',
      dropped: [],
    });
  });
});

describe('changes at once', () => {
  beforeEach(() => usePackRegistryForTests(fixtureRegistry()));

  it('two sets with one expectedVersion: one wins, one is stale', async () => {
    const f = await fresh();
    const id = await applied(f, 'XA');
    for (let round = 1; round <= 6; round++) {
      const sets = [['S20'], ['R10']].map((offeredCodes) =>
        setSettings(f.ctx, {
          legalEntityId: id,
          expectedVersion: round,
          offeredCodes: round % 2 ? offeredCodes : [...offeredCodes, 'K'],
        }),
      );
      const ended = await Promise.allSettled(sets);
      const won = ended.flatMap((e) => (e.status === 'fulfilled' ? [e.value] : []));
      const lost = ended.flatMap((e) => (e.status === 'rejected' ? [e.reason] : []));
      expect(won).toHaveLength(1);
      expect(lost).toMatchObject([{ code: 'CONFLICT', reason: 'stale_version' }]);
      expect(await settingsOf(f.db, id)).toEqual(won[0]);
      expect(won[0]?.version).toBe(round + 1);
    }
    expect(await financeAudit(f, id)).toHaveLength(6);
  });

  it('without the applier: version 0, and two first sets write one row', async () => {
    usePackAppliersForTests([]);
    const f = await fresh();
    const id = await applied(f, 'XA');
    expect(await storedSettings(f, id)).toBeUndefined();
    expect(await settingsOf(f.db, id)).toMatchObject({
      offeredCodes: null,
      defaultSalesCode: 'S20',
      version: 0,
      updatedAt: null,
    });
    const ended = await Promise.allSettled(
      ['S20', 'R10'].map((code) =>
        setSettings(f.ctx, { legalEntityId: id, expectedVersion: 0, defaultSalesCode: code }),
      ),
    );
    expect(ended.map((e) => e.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(ended.find((e) => e.status === 'rejected')).toMatchObject({
      reason: { reason: 'stale_version' },
    });
    // What was not sent is the pack's default, and all its codes are known.
    expect(await storedSettings(f, id)).toMatchObject({
      pack_id: 'xa',
      offered_codes: null,
      default_purchase_code: null,
      exemption_options: [],
      known_codes: ['S20', 'R10', 'K'],
      version: 1,
    });
    expect(await financeAudit(f, id)).toHaveLength(1);
    expect(await taxEvents(f, id)).toHaveLength(1);
  });

  it('a set against setArchived: either order, and nothing is written after the archive', async () => {
    const f = await fresh();
    const set = (id: string) => () =>
      setSettings(f.ctx, { legalEntityId: id, expectedVersion: 1, offeredCodes: ['S20'] });
    const archive = (id: string) => () => setEntityArchived(f.ctx, { id, archived: true });

    const first = await applied(f, 'XA');
    expect(await inOrder(f, [set(first), archive(first)])).toMatchObject([
      { status: 'fulfilled', value: { version: 2 } },
      { status: 'fulfilled' },
    ]);
    const second = await applied(f, 'XA');
    const row = await storedSettings(f, second);
    expect(await inOrder(f, [archive(second), set(second)])).toMatchObject([
      { status: 'fulfilled' },
      { status: 'rejected', reason: { issues: issue('legalEntityId', 'archived') } },
    ]);
    expect(await storedSettings(f, second)).toEqual(row);
    expect(await financeAudit(f, second)).toEqual([]);
  });
});
