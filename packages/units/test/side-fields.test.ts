// @vitest-environment node
// The side-field map (design part 48, D16; Q48.908): which field opens which side table, and what an entry
// keeps for a caller who does not see every field.
import { describe, expect, it } from 'vitest';
import type { SideTable, UnitHolding, UnitSalePeriod } from '../src/index.ts';
import { SIDE_FIELDS, sidesFor, withoutHidden } from '../src/index.ts';

/** The tables in the map's order, with the field (or fields, one is enough) that opens each. */
const TABLES: [SideTable, string[]][] = [
  ['unit_identifiers', ['identifier']],
  ['unit_holdings', ['holding']],
  ['unit_readings', ['usage_amount']],
  ['unit_moves', ['branch']],
  ['unit_states', ['state']],
  ['unit_costs', ['cost_total']],
  ['unit_prices', ['asked_price', 'sale_price']],
  ['unit_sale_periods', ['for_sale_since']],
  ['unit_equipment', ['equipment_count']],
  ['unit_holds', ['on_hold']],
  ['unit_lookups', ['on_hold']],
];
const OPENING = [...new Set(TABLES.flatMap(([, fields]) => fields))];
const ALL = [...OPENING, 'holder_person', 'holder_company'];
const without = (...hidden: string[]) => ALL.filter((field) => !hidden.includes(field));

const holding: UnitHolding = {
  id: 'h1',
  unitId: 'u1',
  kind: 'customer',
  party: { typeId: 'person', id: 'p1' },
  legalEntityId: 'l1',
  from: '2026-01-02',
  to: null,
  receivedOn: '2026-01-02',
  undone: false,
};
const period: UnitSalePeriod = {
  id: 's1',
  unitId: 'u1',
  holdingId: 'h1',
  from: '2026-02-01',
  to: '2026-03-01',
  endReason: 'sold',
  internal: false,
  undone: false,
  soldOn: '2026-03-01',
  firstPrice: { amount: 1200, currency: 'EUR' },
  lastPrice: { amount: 1100, currency: 'EUR' },
  salePrice: { amount: 1000, currency: 'EUR' },
};

describe('SIDE_FIELDS', () => {
  it('is the table of D16, in its order', () => {
    expect(Object.keys(SIDE_FIELDS)).toEqual(TABLES.map(([table]) => table));
    for (const [table, fields] of TABLES) {
      const { field } = SIDE_FIELDS[table];
      expect(typeof field === 'string' ? [field] : Object.values(field), table).toEqual(fields);
    }
    expect(SIDE_FIELDS.unit_prices.field).toEqual({ asked: 'asked_price', sale: 'sale_price' });
  });

  it('names members in two tables only', () => {
    const named = Object.entries(SIDE_FIELDS)
      .filter(([, { members }]) => Object.keys(members).length > 0)
      .map(([table, { members }]) => [table, members]);
    expect(named).toEqual([
      ['unit_holdings', { party: ['holder_person', 'holder_company'] }],
      [
        'unit_sale_periods',
        { salePrice: ['sale_price'], firstPrice: ['asked_price'], lastPrice: ['asked_price'] },
      ],
    ]);
  });

  it('is frozen to the last list', () => {
    const open: string[] = [];
    const walk = (value: unknown, path: string) => {
      if (typeof value !== 'object' || value === null) return;
      if (!Object.isFrozen(value)) open.push(path);
      for (const [key, child] of Object.entries(value)) walk(child, `${path}.${key}`);
    };
    walk(SIDE_FIELDS, 'SIDE_FIELDS');
    expect(open).toEqual([]);
  });
});

describe('sidesFor', () => {
  it.each(OPENING)('%s alone opens its own tables and no other', (field) => {
    const tables = TABLES.filter(([, fields]) => fields.includes(field)).map(([table]) => table);
    const priceKinds = { asked_price: ['asked'], sale_price: ['sale'] }[field] ?? [];
    expect(sidesFor([field])).toEqual({ tables, priceKinds });
    expect(sidesFor(new Set([field]))).toEqual({ tables, priceKinds });
  });

  it('all fields open every table, in the order of the map whatever the order asked', () => {
    const every = { tables: TABLES.map(([table]) => table), priceKinds: ['asked', 'sale'] };
    expect(sidesFor(ALL)).toEqual(every);
    expect(sidesFor([...ALL].reverse())).toEqual(every);
    expect(sidesFor(new Set(ALL))).toEqual(every);
  });

  it.each(TABLES)('%s is closed when only its own fields are hidden', (table, fields) => {
    expect(sidesFor(without(...fields)).tables).not.toContain(table);
  });

  it('no field, or one that opens nothing, opens nothing', () => {
    const nothing = { tables: [], priceKinds: [] };
    expect(sidesFor([])).toEqual(nothing);
    expect(sidesFor(new Set())).toEqual(nothing);
    expect(sidesFor(['title', 'holder_person', 'holder_company'])).toEqual(nothing);
  });
});

describe('withoutHidden', () => {
  // `toStrictEqual` tells an absent member from one that is `undefined`.
  const { party, ...noParty } = holding;
  const { salePrice, ...noSalePrice } = period;
  const { firstPrice, lastPrice, ...noAskedPrices } = period;

  it.each([
    ['holder_person', without('holder_person')],
    ['holder_company', without('holder_company')],
    ['both', without('holder_person', 'holder_company')],
  ])('the party is absent without %s', (_hidden, visible) => {
    expect(withoutHidden('unit_holdings', holding, visible)).toStrictEqual(noParty);
    expect(withoutHidden('unit_holdings', { ...holding, party: null }, visible)).toStrictEqual(
      noParty,
    );
    expect(withoutHidden('unit_holdings', noParty, visible)).toStrictEqual(noParty);
  });

  it('each price is absent without its own field', () => {
    const see = (visible: string[]) => withoutHidden('unit_sale_periods', period, visible);
    expect(see(without('sale_price'))).toStrictEqual(noSalePrice);
    expect(see(without('asked_price'))).toStrictEqual(noAskedPrices);
    const { salePrice: _gone, ...noPrices } = noAskedPrices;
    expect(see(without('sale_price', 'asked_price'))).toStrictEqual(noPrices);
    expect(see([])).toStrictEqual(noPrices);
  });

  it('a visible member keeps its value', () => {
    expect(withoutHidden('unit_holdings', holding, ALL)).toStrictEqual(holding);
    expect(withoutHidden('unit_holdings', holding, new Set(ALL))).toStrictEqual(holding);
    expect(withoutHidden('unit_sale_periods', period, ALL)).toStrictEqual(period);
  });

  it('a visible member that is absent, undefined or null is null', () => {
    const empty = { ...holding, party: null };
    expect(withoutHidden('unit_holdings', noParty, ALL)).toStrictEqual(empty);
    expect(withoutHidden('unit_holdings', { ...holding, party: undefined }, ALL)).toStrictEqual(
      empty,
    );
    expect(withoutHidden('unit_holdings', empty, ALL)).toStrictEqual(empty);
    expect(withoutHidden('unit_sale_periods', noAskedPrices, ALL)).toStrictEqual({
      ...period,
      firstPrice: null,
      lastPrice: null,
    });
    expect(withoutHidden('unit_sale_periods', noSalePrice, ALL)).toStrictEqual({
      ...period,
      salePrice: null,
    });
  });

  it('members of the same name in an entry of another table are left as they are', () => {
    const entry = { id: 'x', party: { typeId: 'person', id: 'p1' }, salePrice: 1, lastPrice: 2 };
    const others = TABLES.map(([table]) => table).filter(
      (table) => table !== 'unit_holdings' && table !== 'unit_sale_periods',
    );
    for (const table of others) {
      expect(withoutHidden(table, entry, []), table).toStrictEqual(entry);
      expect(withoutHidden(table, { id: 'x' }, ALL), table).toStrictEqual({ id: 'x' });
    }
    expect(withoutHidden('unit_sale_periods', entry, []).party).toEqual(party);
    expect(withoutHidden('unit_holdings', entry, []).salePrice).toBe(1);
  });

  it('gives a copy and leaves the entry alone', () => {
    const entry = Object.freeze({ ...holding });
    expect(withoutHidden('unit_holdings', entry, ALL)).not.toBe(entry);
    expect(withoutHidden('unit_states', entry, ALL)).not.toBe(entry);
    withoutHidden('unit_holdings', entry, []);
    expect(entry).toStrictEqual(holding);
  });
});
