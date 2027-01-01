// Which type a wished field gets, which existing field can take its values, and which options are
// missing.
import type { FieldBody, FieldOption } from '@erp/config';
import { FIELD_TYPE_KEYS, type FieldTypeKey, normalizeValue } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import {
  fitsField,
  OPTIONS_MAX,
  planOptions,
  wantedField,
  wantedOptions,
} from '../../src/intake-setup/fields.ts';
import { labelText } from '../../src/intake-setup/names.ts';
import type { WishField, WishOption } from '../../src/intake-setup/types.ts';
import { ids } from './support.ts';

const next = ids();
const TYPE = next();
const OTHER = next();
const TARGET = next();

const wish = (type: WishField['type'], more: Partial<WishField> = {}): WishField => ({
  key: 'f',
  owner: { typeId: TYPE },
  label: 'F',
  type,
  ...more,
});
const opt = (key: string, label: string, order = 0, more: Partial<WishOption> = {}) => ({
  key,
  label,
  order,
  ...more,
});
const many = (n: number, name = 'o'): WishOption[] =>
  Array.from({ length: n }, (_, i) => opt(`${name}${i}`, `${name} ${i}`, i));
const have = (n: number, name = 'o'): FieldOption[] =>
  many(n, name).map((o) => ({ id: o.key, label: { en: o.label } }));
const body = (type: FieldTypeKey, more: Partial<FieldBody> = {}): FieldBody => ({
  typeId: TYPE,
  type,
  name: { en: 'F' },
  order: 10,
  ...more,
});
/** A wish and a field of one type, with what the type needs. */
const wantedOf = (type: FieldTypeKey) =>
  wantedField(wish(type, { options: [opt('a', 'A')] }), TYPE, TARGET);
const fieldOf = (type: FieldTypeKey): FieldBody =>
  body(type, {
    ...(type === 'choice' || type === 'multiChoice' ? { options: have(1) } : {}),
    ...(type === 'reference' || type === 'multiReference' ? { targetTypeId: TARGET } : {}),
  });

/** Types whose values another system cannot give: a wish for one becomes text. */
const FOREIGN: readonly FieldTypeKey[] = ['orgUnit', 'legalEntity'];

const WIDER: [FieldTypeKey, FieldTypeKey][] = [
  ['email', 'text'],
  ['phone', 'text'],
  ['text', 'longText'],
  ['url', 'longText'],
];

describe('fields: the wanted type', () => {
  it('keeps a type that needs nothing more', () => {
    const plain = FIELD_TYPE_KEYS.filter(
      (t) =>
        ![
          'orgUnit',
          'legalEntity',
          'reference',
          'multiReference',
          'choice',
          'multiChoice',
        ].includes(t),
    );
    expect(plain).toHaveLength(12);
    for (const type of plain) {
      const wanted = wantedField(wish(type, { options: [opt('a', 'A')] }), TYPE, TARGET);
      expect(wanted).toEqual({ typeId: TYPE, type, options: [], notes: [] });
    }
  });

  it('makes text of an unknown type, an organization unit and a legal entity', () => {
    const text = { typeId: TYPE, type: 'text', options: [], notes: ['became_text'] };
    expect(wantedField(wish('other'), TYPE, undefined)).toEqual(text);
    expect(wantedField(wish('orgUnit'), TYPE, TARGET)).toEqual(text);
    expect(wantedField(wish('legalEntity'), TYPE, TARGET)).toEqual(text);
  });

  it('keeps a reference only with a known target', () => {
    for (const type of ['reference', 'multiReference'] as const) {
      const known = wantedField(wish(type), TYPE, TARGET);
      expect(known).toEqual({ typeId: TYPE, type, targetTypeId: TARGET, options: [], notes: [] });
      const unknown = wantedField(wish(type), TYPE, undefined);
      expect(unknown).toMatchObject({ type: 'text', notes: ['became_text'] });
      expect(unknown).not.toHaveProperty('targetTypeId');
    }
  });

  it('keeps a choice of 1 to 200 different options', () => {
    for (const type of ['choice', 'multiChoice'] as const) {
      for (const options of [undefined, []]) {
        const none = wantedField(wish(type, options ? { options } : {}), TYPE, undefined);
        expect(none).toMatchObject({ type: 'text', options: [], notes: ['became_text'] });
      }
      const full = [...many(200), opt('again', 'O 7')];
      const kept = wantedField(wish(type, { options: full }), TYPE, undefined);
      expect(kept).toMatchObject({ type, notes: [] });
      expect(kept.options).toHaveLength(OPTIONS_MAX);
      const over = wantedField(wish(type, { options: many(201) }), TYPE, undefined);
      expect(over).toMatchObject({
        type: 'text',
        options: [],
        notes: ['too_many_options', 'became_text'],
      });
    }
  });
});

describe('fields: fitting', () => {
  it('fits a field of the same type', () => {
    for (const type of FIELD_TYPE_KEYS.filter((t) => !FOREIGN.includes(t))) {
      expect(fitsField(wantedOf(type), fieldOf(type)), type).toBe(true);
    }
  });

  it('fits exactly four wider types', () => {
    const found = FIELD_TYPE_KEYS.filter((t) => !FOREIGN.includes(t)).flatMap((from) =>
      FIELD_TYPE_KEYS.filter((to) => to !== from && fitsField(wantedOf(from), fieldOf(to))).map(
        (to) => `${from} ${to}`,
      ),
    );
    expect(found.sort()).toEqual(WIDER.map((p) => p.join(' ')).sort());
  });

  it('fits no wish into an existing organization unit or legal entity field', () => {
    for (const to of FOREIGN) {
      for (const from of FIELD_TYPE_KEYS) {
        expect(fitsField(wantedOf(from), fieldOf(to)), `${from} into ${to}`).toBe(false);
      }
    }
  });

  it('refuses the pairs that look close', () => {
    const refused: [FieldTypeKey, FieldTypeKey][] = [
      ['url', 'text'],
      ['longText', 'text'],
      ['text', 'email'],
      ['text', 'phone'],
      ['email', 'longText'],
      ['number', 'text'],
      ['number', 'money'],
      ['date', 'dateTime'],
      ['choice', 'multiChoice'],
      ['reference', 'multiReference'],
      ['boolean', 'choice'],
    ];
    for (const [from, to] of refused) {
      expect(fitsField(wantedOf(from), fieldOf(to)), `${from} into ${to}`).toBe(false);
    }
  });

  it('holds the longest value of a type in the wider one', () => {
    const longest: Partial<Record<FieldTypeKey, string>> = {
      email: `${'a'.repeat(248)}@bc.de`,
      phone: `+${'1'.repeat(15)}`,
      text: 'a'.repeat(500),
      url: `https://e.se/${'a'.repeat(1987)}`,
    };
    for (const [from, to] of WIDER) {
      const value = longest[from] as string;
      const def = (type: FieldTypeKey) => ({ id: TYPE, key: 'f', type });
      expect(normalizeValue(def(from), value), from).toEqual({ ok: true, value });
      const more = from === 'phone' ? `${value}1` : `${value.slice(0, 2)}a${value.slice(2)}`;
      expect(normalizeValue(def(from), more).ok, `${from}, one more`).toBe(false);
      expect(normalizeValue(def(to), value), `${from} in ${to}`).toEqual({ ok: true, value });
    }
    const url = longest.url as string;
    expect(normalizeValue({ id: TYPE, key: 'f', type: 'text' }, url).ok).toBe(false);
  });

  it('refuses a computed or numbered field and one of another record type', () => {
    const text = wantedOf('text');
    expect(fitsField(text, body('text', { computed: { formula: '1' } }))).toBe(false);
    expect(fitsField(text, body('text', { autoNumber: {} }))).toBe(false);
    expect(fitsField(wantedOf('email'), body('text', { autoNumber: {} }))).toBe(false);
    expect(fitsField(text, body('text', { typeId: OTHER }))).toBe(false);
  });

  it('fits a reference only with the same target', () => {
    for (const type of ['reference', 'multiReference'] as const) {
      expect(fitsField(wantedOf(type), body(type, { targetTypeId: OTHER }))).toBe(false);
      expect(fitsField(wantedOf(type), body(type))).toBe(false);
    }
  });

  it('fits a choice while existing and missing options are at most 200', () => {
    const wanted = wantedField(wish('choice', { options: many(100) }), TYPE, undefined);
    expect(fitsField(wanted, body('choice', { options: have(100, 'x') }))).toBe(true);
    expect(fitsField(wanted, body('choice', { options: have(101, 'x') }))).toBe(false);
    expect(fitsField(wanted, body('choice', { options: have(200) }))).toBe(true);
  });

  it('fits a choice in a column of a table only while it has every wished option', () => {
    for (const type of ['choice', 'multiChoice'] as const) {
      const wanted = wantedField(wish(type, { options: many(2) }), TYPE, undefined);
      const fits = (n: number, column?: string) =>
        fitsField(wanted, body(type, { options: have(n), ...(column && { column }) }));
      expect([fits(1), fits(2), fits(1, 'unit'), fits(2, 'unit'), fits(3, 'unit')]).toEqual([
        true,
        true,
        false,
        true,
        true,
      ]);
    }
  });
});

describe('options: planning', () => {
  it('puts wished options in order, cleans their labels and ignores a repeated key', () => {
    const list = wantedOptions([
      opt('c', ' Third ', 2),
      opt('a', 'First', 1),
      opt('b', '', 1),
      opt('a', 'Again', 3),
    ]);
    expect(list.map((o) => [o.key, o.label])).toEqual([
      ['a', 'First'],
      ['b', 'b'],
      ['c', 'Third'],
    ]);
  });

  it('makes one option of equal labels and loses no key or outcome', () => {
    const list = wantedOptions([
      opt('a', 'Won', 1),
      opt('b', ' WON', 2, { outcome: 'won' }),
      opt('c', 'C', 3),
      opt('d', 'C++', 4),
    ]);
    expect(list).toEqual([
      { key: 'a', label: 'Won', order: 1, outcome: 'won', keys: ['a', 'b'] },
      { key: 'c', label: 'C', order: 3, keys: ['c'] },
      { key: 'd', label: 'C++', order: 4, keys: ['d'] },
    ]);
    expect(wantedOptions(list)).toEqual(list);
  });

  it('finds an existing option by its label in any language', () => {
    const existing = [
      { id: 'open', label: { en: 'Open', sv: 'Öppen' } },
      { id: 'closed', label: { en: 'Closed', sv: 'Stängd' } },
    ];
    const plan = planOptions([opt('1', 'öppen'), opt('2', 'CLOSED ')], existing, ids(50));
    expect(plan).toEqual({ optionIds: { 1: 'open', 2: 'closed' }, added: [], shared: false });
  });

  it('adds what is missing in order, one id for equal labels', () => {
    const wished = [opt('z', 'New', 3), opt('y', 'Open', 1), opt('x', 'new', 4), opt('w', 'W', 2)];
    const [first, second] = [ids(50)(), ids(51)()];
    const expected = {
      optionIds: { y: 'open', w: first, z: second, x: second },
      added: [
        { id: first, label: 'W' },
        { id: second, label: 'New' },
      ],
      shared: true,
    };
    const existing = [{ id: 'open', label: { en: 'Open' } }];
    expect(planOptions(wished, existing, ids(50))).toEqual(expected);
    // The list of `wantedField` holds the merged keys too.
    expect(planOptions(wantedOptions(wished), existing, ids(50))).toEqual(expected);
  });

  it('asks pick only for an option without a label match', () => {
    const existing = [
      { id: 'won', label: { en: 'Won' } },
      { id: 'lost', label: { en: 'Lost' } },
    ];
    const asked: string[] = [];
    const wished = [
      opt('1', 'Won', 1, { outcome: 'won' }),
      opt('2', 'Signed', 2, { outcome: 'won' }),
      opt('3', 'Gone', 3, { outcome: 'lost' }),
      opt('4', 'Other', 4),
    ];
    const plan = planOptions(wished, existing, ids(50), (o) => {
      asked.push(o.key);
      return o.outcome === 'won' ? 'won' : o.outcome === 'lost' ? 'nowhere' : undefined;
    });
    expect(asked).toEqual(['2', '3', '4']);
    expect(plan.optionIds).toMatchObject({ 1: 'won', 2: 'won' });
    // 'nowhere' is no option of the field: added like any other.
    expect(plan.added.map((a) => a.label)).toEqual(['Gone', 'Other']);
    expect(plan.shared).toBe(false);
  });

  it('says when two keys met in one existing option by label', () => {
    const existing = [{ id: 'open', label: { en: 'Open', sv: 'Öppen' } }];
    const plan = planOptions([opt('1', 'Open'), opt('2', 'Öppen')], existing, ids(50));
    expect(plan).toEqual({ optionIds: { 1: 'open', 2: 'open' }, added: [], shared: true });
  });

  it('adds nothing on a second run', () => {
    const wished = [opt('1', 'A'), opt('2', '😀'.repeat(150)), opt('3', '')];
    const first = planOptions(wished, [], ids(50));
    const stored = first.added.map((a) => ({ id: a.id, label: labelText(a.label, 'sv') }));
    const second = planOptions(wished, stored, ids(90));
    expect(second).toEqual({ optionIds: first.optionIds, added: [], shared: false });
  });
});
