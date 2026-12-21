// Registers the tests of the pack registry (`createRegistry`, `packFor`, `resolvePack`,
// `listPacks`) and of layer merging. `registry.test.ts` (happy-dom) and `registry.node.test.ts`
// (node) both call it, so the two environments run the same tests; each test first asserts its
// environment. The packs are the valid base packs of `validate-cases.ts` and a second layer `nb`.
import { describe, expect, it } from 'vitest';
import {
  type CountryPack,
  createRegistry,
  listPacks,
  PACKS,
  type PackRegistry,
  PackRegistryError,
  packFor,
  type RegistryIssue,
  resolvePack,
  validatePack,
} from '../src/index.ts';
import { VALIDATE_CASES } from './validate-cases.ts';

// biome-ignore lint/suspicious/noExplicitAny: test packs are changed by path, as JSON
type Doc = Record<string, any>;

function base(name: string): Doc {
  const found = VALIDATE_CASES.find((c) => c.name === name);
  if (found === undefined || found.issues.length > 0) throw new Error(`no valid case ${name}`);
  return JSON.parse(JSON.stringify(found.data)) as Doc;
}

const en = (text: string) => ({ en: text });

/** The country pack `se` (extends `eu`). */
const se = (): Doc => base('valid: country pack, pack engine, eu_vat');
/** The provider pack `us` (regime `us_sales_tax`, no `extends`). */
const us = (): Doc => base('valid: provider pack with regions and nexus');
/** The country pack `no` with only the required members. */
const no = (): Doc => base('valid: a pack with only the required members');
/** The layer `eu` with its code `IC0` and a `foreign` entry of Sweden. */
function eu(): Doc {
  const doc = base('valid: layer with its own codes');
  doc.tax.foreign.push({
    country: 'SE',
    rateClass: 'standard',
    rates: [{ validFrom: '1990-07-01', rate: '25' }],
  });
  return doc;
}

/** A second layer: replaces and adds entries of every keyed list. */
function nb(): Doc {
  return {
    format: 1,
    id: 'nb',
    kind: 'layer',
    countries: ['FR', 'PL', 'SE'],
    version: '2026-10-01',
    checkedOn: '2026-10-01',
    name: en('Layer two'),
    sources: [{ topic: 'Layer two', source: 'Test source', readOn: '2026-10-01' }],
    tax: {
      regime: 'eu_vat',
      foreign: [
        { country: 'FR', rateClass: 'standard', rates: [{ validFrom: '2014-01-01', rate: '21' }] },
        { country: 'PL', rateClass: 'standard', rates: [{ validFrom: '2011-01-01', rate: '23' }] },
        { country: 'SE', rateClass: 'reduced', rates: [{ validFrom: '1996-01-01', rate: '12' }] },
      ],
      codes: [
        {
          code: 'IC0',
          name: en('IC0 of layer two'),
          category: 'K',
          rateClass: 'zero',
          appliesTo: 'sales',
          exemptionCode: 'VATEX-EU-IC',
          rates: [{ validFrom: '1993-01-01', rate: '0' }],
        },
        {
          code: 'S6',
          name: en('S6 of layer two'),
          category: 'S',
          rateClass: 'reduced2',
          appliesTo: 'both',
          rates: [{ validFrom: '2000-01-01', rate: '6' }],
        },
        {
          code: 'NB1',
          name: en('NB1 of layer two'),
          category: 'S',
          rateClass: 'standard',
          appliesTo: 'sales',
          rates: [{ validFrom: '2000-01-01', rate: '25' }],
        },
      ],
      exemptions: [
        {
          id: 'healthcare',
          exemptionCode: 'VATEX-EU-132-1C',
          text: en('Healthcare of layer two'),
          categories: ['E'],
        },
        {
          id: 'export-goods',
          exemptionCode: 'VATEX-EU-G',
          text: en('Export of goods'),
          categories: ['G'],
        },
      ],
      taxClasses: [
        { id: 'goods-standard', label: en('Goods of layer two'), supply: 'goods' },
        { id: 'digital', label: en('Digital services'), supply: 'services' },
      ],
    },
    reports: [
      { id: 'ec-sales-list', kind: 'ec_sales_list', name: en('EC sales list of layer two') },
      { id: 'intrastat', kind: 'ec_sales_list', name: en('Intrastat') },
    ],
    invoice: {
      legalMentions: [
        { id: 'layer-note', when: { fact: 'buyerEu', eq: true }, text: en('Layer note') },
        { id: 'f-skatt', when: { fact: 'sellerFTax', eq: true }, text: en('F-tax of layer two') },
      ],
    },
  };
}

function seWith(extendsIds: string[]): Doc {
  const doc = se();
  doc.extends = extendsIds;
  return doc;
}

function layer(id: string, extendsIds?: string[]): Doc {
  const doc = eu();
  doc.id = id;
  if (extendsIds !== undefined) doc.extends = extendsIds;
  return doc;
}

/** The issues `createRegistry(packs)` throws with; fails when it does not throw. */
function refusal(packs: unknown[]): RegistryIssue[] {
  try {
    createRegistry(packs);
  } catch (error) {
    expect(error).toBeInstanceOf(PackRegistryError);
    expect(error).toBeInstanceOf(Error);
    return [...(error as PackRegistryError).issues];
  }
  throw new Error('createRegistry did not throw');
}

const issue = (packId: string | null, path: string, code: RegistryIssue['code']) => ({
  packId,
  path,
  code,
});

function resolvedSe(registry: PackRegistry): CountryPack {
  const answer = registry.packFor('SE');
  if (!answer.ok) throw new Error(`no SE pack: ${answer.reason}`);
  return answer.pack;
}

const keys = (list: readonly Record<string, unknown>[] | undefined, key: string) =>
  (list ?? []).map((e) => e[key]);

function isDeepFrozen(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return true;
  if (!Object.isFrozen(value)) return false;
  return Object.values(value).every(isDeepFrozen);
}

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerRegistryTests(windowType: 'object' | 'undefined'): void {
  describe('the shipped registry', () => {
    it('ships the EU layer and Sweden: PACKS holds eu and se beside us, SE answers se, eu resolves as a layer', () => {
      expect(typeof window).toBe(windowType);
      expect(PACKS.map((p) => (p as { id: unknown }).id)).toEqual(['eu', 'se', 'us']);
      expect(Object.isFrozen(PACKS)).toBe(true);
      expect(PACKS.every(isDeepFrozen)).toBe(true);
      const se = packFor('SE');
      expect(se.ok && se.pack.id).toBe('se');
      expect(packFor('DE')).toEqual({ ok: false, reason: 'no_pack' });
      expect(packFor('se')).toEqual({ ok: false, reason: 'no_country' });
      expect(packFor(null)).toEqual({ ok: false, reason: 'no_country' });
      expect(resolvePack('eu')?.kind).toBe('layer');
      expect(resolvePack('se')?.kind).toBe('country');
      // A layer is never a country pack: listPacks() holds country packs only.
      expect(listPacks().map((p) => p.id)).toEqual(['se', 'us']);
      expect(() => createRegistry([{}])).toThrow(PackRegistryError);
    });

    it('ships the US pack: PACKS holds US_PACK, US resolves, others do not', () => {
      expect(typeof window).toBe(windowType);
      expect(Object.isFrozen(PACKS)).toBe(true);
      expect(PACKS.some((p) => (p as { id?: unknown }).id === 'us')).toBe(true);
      const answer = packFor('US');
      expect(answer.ok).toBe(true);
      if (answer.ok) expect(answer.pack.id).toBe('us');
      expect(resolvePack('us')?.id).toBe('us');
      const ids = listPacks().map((p) => p.id);
      expect(ids).toContain('us');
      expect(ids).toEqual([...ids].sort());
      expect(packFor('XX')).toEqual({ ok: false, reason: 'no_pack' });
      expect(packFor('us')).toEqual({ ok: false, reason: 'no_country' });
      expect(packFor(null)).toEqual({ ok: false, reason: 'no_country' });
      expect(() => createRegistry([{}])).toThrow(PackRegistryError);
    });

    it('an empty registry answers no pack for every country', () => {
      expect(typeof window).toBe(windowType);
      const registry = createRegistry([]);
      expect(registry.packFor('US')).toEqual({ ok: false, reason: 'no_pack' });
      expect(registry.resolvePack('eu')).toBeNull();
      expect(registry.listPacks()).toEqual([]);
    });
  });

  describe('packFor', () => {
    it.each([
      ['null', null],
      ['undefined', undefined],
      ['an empty string', ''],
      ['lower case', 'se'],
      ['three letters', 'SWE'],
      ['a digit', 'S1'],
      ['a number', 46],
      ['an object', { country: 'SE' }],
      ['a trailing space', 'SE '],
    ])('answers no_country for %s', (_label, country) => {
      expect(typeof window).toBe(windowType);
      const registry = createRegistry([se(), eu()]);
      expect(registry.packFor(country)).toEqual({ ok: false, reason: 'no_country' });
    });

    it('answers no_pack for a well-formed country without a pack', () => {
      expect(typeof window).toBe(windowType);
      const registry = createRegistry([se(), eu()]);
      expect(registry.packFor('NO')).toEqual({ ok: false, reason: 'no_pack' });
      expect(registry.packFor('US')).toEqual({ ok: false, reason: 'no_pack' });
    });

    it('answers the resolved country pack, the same object on every call', () => {
      expect(typeof window).toBe(windowType);
      const registry = createRegistry([se(), eu()]);
      const first = registry.packFor('SE');
      expect(first.ok).toBe(true);
      expect(registry.packFor('SE')).toBe(first);
      const pack = resolvedSe(registry);
      expect(pack.id).toBe('se');
      expect(pack.kind).toBe('country');
      expect(registry.resolvePack('se')).toBe(pack);
      expect(registry.listPacks()[0]).toBe(pack);
    });

    it('never answers a layer: its countries are not keys', () => {
      expect(typeof window).toBe(windowType);
      const registry = createRegistry([eu(), se()]);
      for (const country of ['AT', 'DE', 'FR']) {
        expect(registry.packFor(country)).toEqual({ ok: false, reason: 'no_pack' });
      }
      expect(registry.resolvePack('eu')?.kind).toBe('layer');
      expect(registry.listPacks().map((p) => p.id)).toEqual(['se']);
    });
  });

  describe('resolvePack and listPacks', () => {
    it('lists the resolved country packs sorted by id, the same list on every call', () => {
      expect(typeof window).toBe(windowType);
      const registry = createRegistry([us(), eu(), no(), se()]);
      expect(registry.listPacks().map((p) => p.id)).toEqual(['no', 'se', 'us']);
      expect(registry.listPacks()).toBe(registry.listPacks());
      expect(registry.resolvePack('us')).toBe(registry.listPacks()[2]);
      expect(registry.resolvePack('xx')).toBeNull();
      expect(registry.resolvePack('')).toBeNull();
    });

    it('resolves a pack without layers to its own members', () => {
      expect(typeof window).toBe(windowType);
      const input = us();
      const registry = createRegistry([input]);
      expect(registry.resolvePack('us')).toEqual(input);
    });
  });

  describe('layer merging', () => {
    const registry = () => createRegistry([seWith(['eu', 'nb']), eu(), nb()]);

    it('merges tax codes by code: replace in place, append, the pack own entry winning', () => {
      expect(typeof window).toBe(windowType);
      const tax = resolvedSe(registry()).tax;
      expect(keys(tax?.codes as never, 'code')).toEqual([
        'IC0',
        'S6',
        'NB1',
        'S25',
        'S12',
        'Z0',
        'E0',
        'AE',
        'IMP',
      ]);
      // IC0: eu's first, replaced in place by nb's; S6: nb's position, se's own entry.
      expect(tax?.codes[0]?.name).toEqual(en('IC0 of layer two'));
      expect(tax?.codes[1]?.name).toEqual(en('Second reduced rate'));
      expect(tax?.codes[2]?.name).toEqual(en('NB1 of layer two'));
      expect(tax?.defaults).toEqual(se().tax.defaults);
      expect(tax?.regime).toBe('eu_vat');
      expect(tax?.engine).toBe('pack');
    });

    it('takes foreign rates from the layers only, a later layer winning, without its own country', () => {
      expect(typeof window).toBe(windowType);
      const foreign = resolvedSe(registry()).tax?.foreign ?? [];
      expect(foreign.map((f) => `${f.country}:${f.rateClass}`)).toEqual([
        'DE:standard',
        'DE:reduced',
        'FR:standard',
        'AT:standard',
        'PL:standard',
      ]);
      expect(foreign[2]?.rates).toEqual([{ validFrom: '2014-01-01', rate: '21' }]);
      expect(foreign.some((f) => f.country === 'SE')).toBe(false);
    });

    it('merges a layer exemptions and tax classes by id, the pack own entry winning', () => {
      expect(typeof window).toBe(windowType);
      const tax = resolvedSe(registry()).tax;
      expect(keys(tax?.exemptions as never, 'id')).toEqual([
        'intra-eu-supply',
        'healthcare',
        'export-goods',
      ]);
      expect(tax?.exemptions?.[1]?.exemptionCode).toBe('VATEX-EU-132-1B');
      expect(keys(tax?.taxClasses as never, 'id')).toEqual([
        'goods-standard',
        'digital',
        'services-standard',
      ]);
      expect(tax?.taxClasses?.[0]?.label).toEqual(en('Goods'));
    });

    it('merges reports and legal mentions by id, the pack own entry winning', () => {
      expect(typeof window).toBe(windowType);
      const pack = resolvedSe(registry());
      expect(keys(pack.reports as never, 'id')).toEqual([
        'ec-sales-list',
        'intrastat',
        'se-vat-return',
      ]);
      expect(pack.reports?.[0]?.name).toEqual(en('EC sales list of layer two'));
      const mentions = pack.invoice?.legalMentions ?? [];
      expect(mentions.map((m) => m.id)).toEqual([
        'reverse-charge',
        'layer-note',
        'f-skatt',
        'exempt',
      ]);
      expect(mentions[0]).toEqual(se().invoice.legalMentions[0]);
      expect(mentions[2]).toEqual(se().invoice.legalMentions[1]);
      expect(pack.invoice?.numbering).toEqual(se().invoice.numbering);
    });

    it('concatenates sources, the layers first, and keeps every other member the pack own', () => {
      expect(typeof window).toBe(windowType);
      const pack = resolvedSe(registry());
      expect(pack.sources).toEqual([...eu().sources, ...nb().sources, ...se().sources]);
      expect('extends' in pack).toBe(false);
      for (const member of ['id', 'kind', 'countries', 'version', 'checkedOn', 'name', 'locale']) {
        expect((pack as unknown as Doc)[member]).toEqual(se()[member]);
      }
      expect(pack.chart).toEqual(se().chart);
      expect(pack.einvoice).toEqual(se().einvoice);
      expect(validatePack(pack)).toEqual([]);
    });

    it('resolves a chain of layers to the same pack as the list of them', () => {
      expect(typeof window).toBe(windowType);
      const chained = nb();
      chained.extends = ['eu'];
      const chain = createRegistry([seWith(['nb']), eu(), chained]);
      expect(resolvedSe(chain)).toEqual(resolvedSe(registry()));
      const layerTwo = chain.resolvePack('nb');
      expect(layerTwo?.kind).toBe('layer');
      expect('extends' in (layerTwo ?? {})).toBe(false);
      expect(layerTwo?.sources).toEqual([...eu().sources, ...nb().sources]);
      // A layer keeps every foreign entry: it has no country of its own.
      expect((layerTwo?.tax?.foreign ?? []).filter((f) => f.country === 'SE')).toHaveLength(2);
    });

    it('gives a layer tax and invoice members only to a pack with its own section', () => {
      expect(typeof window).toBe(windowType);
      const bare = no();
      bare.extends = ['eu'];
      const pack = createRegistry([bare, eu()]).resolvePack('no') as CountryPack;
      expect(pack.tax).toBeUndefined();
      expect(pack.invoice).toBeUndefined();
      expect(keys(pack.reports as never, 'id')).toEqual(['ec-sales-list']);
      expect(pack.sources).toEqual([...eu().sources, ...no().sources]);
    });

    it('gives a country pack no foreign member when its layers hold none of other countries', () => {
      expect(typeof window).toBe(windowType);
      const onlySweden = eu();
      onlySweden.tax.foreign = [onlySweden.tax.foreign[4]];
      const pack = resolvedSe(createRegistry([se(), onlySweden]));
      expect(pack.tax !== undefined && 'foreign' in pack.tax).toBe(false);
    });
  });

  describe('refusals', () => {
    it('refuses an invalid pack with its id, and an input without a string id with null', () => {
      expect(typeof window).toBe(windowType);
      const bad = se();
      bad.tax.codes[0].rates[0].rate = '-1';
      expect(refusal([bad, eu(), 7])).toEqual([
        issue('se', 'tax.codes[0].rates[0].rate', 'rate'),
        ...validatePack(7).map((i) => ({ packId: null, ...i })),
      ]);
    });

    it('refuses an input that cannot be copied as not_plain_data at its root', () => {
      expect(typeof window).toBe(windowType);
      const proxy = new Proxy(us(), {});
      expect(validatePack(proxy)).toEqual([]);
      expect(refusal([proxy])).toEqual([issue('us', '', 'not_plain_data')]);
    });

    it('refuses an input whose id cannot be read with its issues, not a TypeError', () => {
      expect(typeof window).toBe(windowType);
      const throwing = new Proxy(us(), {
        get() {
          throw new Error('trap');
        },
      });
      // validatePack reads property descriptors, not the trap; copying the input runs the trap.
      expect(refusal([throwing, eu()])).toEqual([issue(null, '', 'not_plain_data')]);
    });

    it('refuses an extends entry naming no pack: layer_unknown', () => {
      expect(typeof window).toBe(windowType);
      expect(refusal([seWith(['eu', 'xx']), eu()])).toEqual([
        issue('se', 'extends[1]', 'layer_unknown'),
      ]);
    });

    it('refuses an extends entry naming a country pack: layer_unknown', () => {
      expect(typeof window).toBe(windowType);
      const usOnSe = us();
      usOnSe.extends = ['se'];
      expect(refusal([se(), eu(), usOnSe])).toEqual([issue('us', 'extends[0]', 'layer_unknown')]);
    });

    it('refuses a layer that extends itself: layer_cycle', () => {
      expect(typeof window).toBe(windowType);
      expect(refusal([se(), layer('eu', ['eu'])])).toEqual([
        issue('eu', 'extends[0]', 'layer_cycle'),
      ]);
    });

    it('refuses two layers extending each other: layer_cycle at each', () => {
      expect(typeof window).toBe(windowType);
      expect(refusal([seWith(['eu']), layer('eu', ['nb']), layer('nb', ['eu'])])).toEqual([
        issue('eu', 'extends[0]', 'layer_cycle'),
        issue('nb', 'extends[0]', 'layer_cycle'),
      ]);
    });

    it('refuses two packs of one id: duplicate at id of the second', () => {
      expect(typeof window).toBe(windowType);
      expect(refusal([eu(), se(), eu()])).toEqual([issue('eu', 'id', 'duplicate')]);
    });

    it('refuses two country packs of one country: duplicate at countries[0] of the second', () => {
      expect(typeof window).toBe(windowType);
      // A country pack's id is its country (`id_shape`), so a second pack of one country also
      // repeats the id: both issues are answered, at the second pack.
      const again = se();
      delete again.extends;
      expect(refusal([se(), eu(), again])).toEqual([
        issue('se', 'id', 'duplicate'),
        issue('se', 'countries[0]', 'duplicate'),
      ]);
    });

    it('refuses a country pack holding its own foreign rates', () => {
      expect(typeof window).toBe(windowType);
      const own = se();
      own.tax.foreign = [
        { country: 'DE', rateClass: 'standard', rates: [{ validFrom: '2007-01-01', rate: '19' }] },
      ];
      expect(validatePack(own)).toEqual([]);
      expect(refusal([own, eu()])).toEqual([issue('se', 'tax.foreign', 'format')]);
    });

    it('refuses a layer of another regime at the extends entry', () => {
      expect(typeof window).toBe(windowType);
      const usOnEu = us();
      usOnEu.extends = ['eu'];
      expect(refusal([usOnEu, eu()])).toEqual([issue('us', 'extends[0]', 'format')]);
      // Through a layer without its own tax section, which brings the regime of its layer.
      const bare = layer('nb', ['eu']);
      delete bare.tax;
      delete bare.invoice;
      usOnEu.extends = ['nb'];
      expect(refusal([usOnEu, eu(), bare])).toEqual([issue('us', 'extends[0]', 'format')]);
    });

    it('refuses an issue only the merge shows, at the path of the resolved pack', () => {
      expect(typeof window).toBe(windowType);
      // A provider engine is valid alone; the layer's rated code and foreign rates are not.
      const provider = se();
      provider.tax.engine = 'provider';
      provider.tax.provider = 'stripe_tax';
      for (const code of provider.tax.codes) delete code.rates;
      expect(validatePack(provider)).toEqual([]);
      const issues = refusal([provider, eu()]);
      expect(issues.length).toBeGreaterThan(0);
      expect(issues).toContainEqual(issue('se', 'tax.codes[0].rates', 'provider_rates'));
      expect(issues.every((i) => i.packId === 'se' && i.code === 'provider_rates')).toBe(true);
    });

    it('stops after the first stage that found issues', () => {
      expect(typeof window).toBe(windowType);
      const bad = se();
      bad.version = 'v1';
      expect(refusal([bad, eu(), eu()])).toEqual([issue('se', 'version', 'format')]);
    });

    it('throws one error naming its issues, frozen', () => {
      expect(typeof window).toBe(windowType);
      let error: unknown;
      try {
        createRegistry([seWith(['xx']), eu()]);
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(PackRegistryError);
      const e = error as PackRegistryError;
      expect(e.name).toBe('PackRegistryError');
      expect(e.message).toContain('layer_unknown');
      expect(Object.isFrozen(e.issues)).toBe(true);
      expect(isDeepFrozen(e.issues)).toBe(true);
    });
  });

  describe('frozen data', () => {
    it('answers deep-frozen packs, lists and answers', () => {
      expect(typeof window).toBe(windowType);
      const registry = createRegistry([seWith(['eu', 'nb']), eu(), nb(), us()]);
      expect(Object.isFrozen(registry)).toBe(true);
      expect(isDeepFrozen(registry.packFor('SE'))).toBe(true);
      expect(isDeepFrozen(registry.packFor('XX'))).toBe(true);
      expect(isDeepFrozen(registry.listPacks())).toBe(true);
      expect(isDeepFrozen(registry.resolvePack('eu'))).toBe(true);
      const pack = resolvedSe(registry);
      expect(() => {
        (pack.tax as unknown as Doc).codes.push({});
      }).toThrow(TypeError);
      expect(() => {
        (pack as unknown as Doc).version = 'x';
      }).toThrow(TypeError);
    });

    it('leaves its input unchanged and unfrozen, and is not changed by it afterwards', () => {
      expect(typeof window).toBe(windowType);
      const [first, second, third] = [seWith(['eu', 'nb']), eu(), nb()];
      const inputs = [first, second, third];
      const before = JSON.stringify(inputs);
      const registry = createRegistry(inputs);
      expect(JSON.stringify(inputs)).toBe(before);
      expect(inputs.some((p) => Object.isFrozen(p))).toBe(false);
      const answer = JSON.stringify(resolvedSe(registry));
      first.tax.codes[0].name = en('changed');
      second.tax.codes.push({ code: 'LATE' });
      third.sources.length = 0;
      expect(JSON.stringify(resolvedSe(registry))).toBe(answer);
    });
  });
}
