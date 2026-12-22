// `formulaIssues` (docs/design/part-07.md 2.20, 2.21, 4.6; docs/contracts/records.md §3.2): every
// code and every `invalid_setting` case of computed fields and rules, each at its exact path, and
// no issue for a sound schema with formulas. The pattern cases of `autoNumber` are T07DS11's.
import { describe, expect, it } from 'vitest';
import type { FieldDef, RecordRuleDef, RecordTypeDef, SchemaView } from '../../src/contract.ts';
import { formulaIssues } from '../../src/formula/server.ts';
import { schemaIssues } from '../../src/model/index.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const f = (n: number, key: string, type: string, more: Partial<FieldDef> = {}): FieldDef =>
  ({ id: id(n), key, type, ...more }) as FieldDef;

const COMPANY = id(1);
const INVOICE = id(2);
const LINE = id(3);

/** company <- invoice.customer; invoice <- invoice_line.invoice. */
function schemaWith(
  invoiceFields: FieldDef[] = [],
  more: { rules?: RecordRuleDef[]; lineFields?: FieldDef[]; indexed?: boolean } = {},
): SchemaView {
  const indexed = more.indexed ?? true;
  const invoice: RecordTypeDef = {
    id: INVOICE,
    key: 'invoice',
    storage: 'json',
    fields: [
      f(10, 'customer', 'reference', { targetTypeId: COMPANY, indexed }),
      f(11, 'quantity', 'number'),
      f(12, 'price', 'money'),
      f(13, 'title', 'text'),
      ...invoiceFields,
    ],
  };
  if (more.rules !== undefined) invoice.rules = more.rules;
  return {
    types: [
      {
        id: COMPANY,
        key: 'company',
        storage: 'json',
        fields: [f(20, 'name', 'text'), f(21, 'country', 'text')],
      },
      invoice,
      {
        id: LINE,
        key: 'invoice_line',
        storage: 'json',
        fields: [
          f(30, 'invoice', 'reference', { targetTypeId: INVOICE, indexed }),
          f(31, 'amount', 'money'),
          ...(more.lineFields ?? []),
        ],
      },
    ],
  };
}

const at = (n: number, member = 'computed') => `types.${INVOICE}.fields.${id(n)}.${member}`;
const ruleAt = (ruleId: string) => `types.${INVOICE}.rules.${ruleId}`;
const rule = (n: number, check: string, more: Partial<RecordRuleDef> = {}): RecordRuleDef => ({
  id: id(n),
  check,
  message: { en: 'No.' },
  ...more,
});

describe('formulaIssues: a sound schema', () => {
  it('gives no issue for every kind of formula, through schemaIssues too', () => {
    const schema = schemaWith(
      [
        f(40, 'double', 'number', { computed: { formula: 'quantity * 2' }, indexed: true }),
        f(41, 'due', 'date', { computed: { formula: 'TODAY()' } }),
        f(42, 'total', 'money', {
          computed: { formula: 'SUM(invoice_line.amount)', stored: true },
        }),
        f(43, 'country', 'text', { computed: { formula: 'customer.country', stored: true } }),
        f(44, 'cname', 'text', { computed: { formula: 'customer.name' } }),
        f(45, 'note', 'text', {
          defaultValue: { formula: '"hello"' },
          showWhen: { formula: 'quantity > 1' },
        }),
        f(46, 'with_total', 'money', { computed: { formula: 'total' } }),
        f(47, 'unique_num', 'number', { unique: true, defaultValue: { formula: '1' } }),
      ],
      { rules: [rule(90, 'quantity >= 0', { fieldId: id(11) }), rule(91, 'double < 100')] },
    );
    expect(formulaIssues(schema)).toEqual([]);
    expect(schemaIssues(schema)).toEqual([]);
  });

  it('gives no issue for a schema without formulas', () => {
    expect(formulaIssues(schemaWith())).toEqual([]);
  });
});

describe('formulaIssues: codes', () => {
  it('invalid_formula: a formula that does not parse or check, at each member', () => {
    const schema = schemaWith(
      [
        f(40, 'a', 'number', { computed: { formula: 'quantity +' } }),
        f(41, 'b', 'number', { defaultValue: { formula: 'nothing_here' } }),
        f(42, 'c', 'text', { showWhen: { formula: 'NOPE(1)' } }),
      ],
      { rules: [rule(90, 'quantity >')] },
    );
    expect(formulaIssues(schema)).toEqual([
      { path: at(40), code: 'invalid_formula' },
      { path: at(41, 'defaultValue'), code: 'invalid_formula' },
      { path: at(42, 'showWhen'), code: 'invalid_formula' },
      { path: ruleAt(id(90)), code: 'invalid_formula' },
    ]);
  });

  it('invalid_formula: a formula member without a text', () => {
    const schema = schemaWith([
      f(40, 'a', 'number', { computed: { formula: 7 as unknown as string } }),
    ]);
    expect(formulaIssues(schema)).toEqual([{ path: at(40), code: 'invalid_formula' }]);
  });

  it('formula_type: computed, default, showWhen and rule results of the wrong type', () => {
    const schema = schemaWith(
      [
        f(40, 'a', 'number', { computed: { formula: 'title' } }),
        f(41, 'b', 'number', { defaultValue: { formula: '"x"' } }),
        f(42, 'c', 'text', { showWhen: { formula: 'quantity' } }),
        f(43, 'd', 'money', { defaultValue: { formula: 'quantity' } }),
        f(44, 'files', 'attachment', { defaultValue: { formula: '"x"' } }),
      ],
      { rules: [rule(90, 'quantity + 1')] },
    );
    expect(formulaIssues(schema)).toEqual([
      { path: at(40), code: 'formula_type' },
      { path: at(41, 'defaultValue'), code: 'formula_type' },
      { path: at(42, 'showWhen'), code: 'formula_type' },
      { path: at(43, 'defaultValue'), code: 'formula_type' },
      { path: at(44, 'defaultValue'), code: 'formula_type' },
      { path: ruleAt(id(90)), code: 'formula_type' },
    ]);
  });

  it('formula_cycle: every field on a cycle of its own record', () => {
    const schema = schemaWith([
      f(40, 'a', 'number', { computed: { formula: 'b + 1' } }),
      f(41, 'b', 'number', { computed: { formula: 'c + 1' } }),
      f(42, 'c', 'number', { computed: { formula: 'a + 1' } }),
      f(43, 'self', 'number', { computed: { formula: 'self + 1' } }),
      f(44, 'after', 'number', { computed: { formula: 'quantity + 1' } }),
    ]);
    const issues = formulaIssues(schema);
    expect(issues).toHaveLength(4);
    for (const n of [40, 41, 42, 43])
      expect(issues).toContainEqual({ path: at(n), code: 'formula_cycle' });
  });

  it('formula_cycle: job fields across types through a rollup and a path', () => {
    const schema = schemaWith(
      [f(40, 'total', 'money', { computed: { formula: 'SUM(invoice_line.share)', stored: true } })],
      {
        lineFields: [
          f(50, 'share', 'money', { computed: { formula: 'invoice.total', stored: true } }),
        ],
      },
    );
    expect(formulaIssues(schema)).toEqual([
      { path: at(40), code: 'formula_cycle' },
      { path: `types.${LINE}.fields.${id(50)}.computed`, code: 'formula_cycle' },
    ]);
  });

  it('too_many_formulas: over 100 formulas in a type', () => {
    const fields = Array.from({ length: 101 }, (_, i) =>
      f(1000 + i, `n${i}`, 'number', { computed: { formula: `quantity + ${i}` } }),
    );
    expect(formulaIssues(schemaWith(fields))).toEqual([
      { path: `types.${INVOICE}`, code: 'too_many_formulas' },
    ]);
    const hundred = fields.slice(0, 100);
    expect(formulaIssues(schemaWith(hundred))).toEqual([]);
  });

  it('too_many_formulas: over 50 rules in a type', () => {
    const rules = Array.from({ length: 51 }, (_, i) => rule(2000 + i, `quantity > ${i}`));
    expect(formulaIssues(schemaWith([], { rules }))).toEqual([
      { path: `types.${INVOICE}`, code: 'too_many_formulas' },
    ]);
    expect(formulaIssues(schemaWith([], { rules: rules.slice(0, 50) }))).toEqual([]);
  });

  it('too_many_formulas: over 1,000 in the schema, at the type that passes the limit', () => {
    const types: RecordTypeDef[] = Array.from({ length: 11 }, (_, t) => ({
      id: id(5000 + t),
      key: `t${t}`,
      storage: 'json',
      fields: [
        f(6000 + t * 100, 'q', 'number'),
        ...Array.from({ length: 91 }, (_, i) =>
          f(6001 + t * 100 + i, `n${i}`, 'number', { computed: { formula: `q + ${i}` } }),
        ),
      ],
    }));
    // 10 types hold 910 formulas, the eleventh brings 1,001.
    expect(formulaIssues({ types })).toEqual([
      { path: `types.${id(5010)}`, code: 'too_many_formulas' },
    ]);
    expect(formulaIssues({ types: types.slice(0, 10) })).toEqual([]);
  });

  it('needs_index: a job field that follows a reference that is not indexed', () => {
    const schema = schemaWith(
      [
        f(40, 'country', 'text', { computed: { formula: 'customer.country', stored: true } }),
        f(41, 'total', 'money', {
          computed: { formula: 'SUM(invoice_line.amount)', stored: true },
        }),
        // `read` and `save` fields need no index.
        f(42, 'cname', 'text', { computed: { formula: 'customer.name' } }),
        f(43, 'double', 'number', { computed: { formula: 'quantity * 2' } }),
      ],
      { indexed: false },
    );
    expect(formulaIssues(schema)).toEqual([
      { path: at(40), code: 'needs_index' },
      { path: at(41), code: 'needs_index' },
    ]);
  });
});

describe('formulaIssues: invalid_setting', () => {
  const one = (field: FieldDef) => formulaIssues(schemaWith([field]));
  const setting = (n: number, member = 'computed') => [
    { path: at(n, member), code: 'invalid_setting' },
  ];

  it('computed together with required', () => {
    expect(one(f(40, 'a', 'number', { required: true, computed: { formula: '1' } }))).toEqual(
      setting(40),
    );
  });

  it('computed together with autoNumber', () => {
    expect(one(f(40, 'a', 'text', { autoNumber: {}, computed: { formula: '"x"' } }))).toEqual(
      setting(40),
    );
  });

  it('computed together with defaultValue', () => {
    expect(
      one(f(40, 'a', 'number', { computed: { formula: '1' }, defaultValue: { formula: '2' } })),
    ).toEqual(setting(40));
  });

  it('computed on a type other than the six', () => {
    for (const type of ['longText', 'email', 'choice', 'reference', 'user', 'attachment']) {
      expect(one(f(40, 'a', type, { computed: { formula: '"x"' } }))).toEqual(setting(40));
    }
  });

  it('stored: true on a formula that reads only its own record', () => {
    expect(
      one(f(40, 'a', 'number', { computed: { formula: 'quantity * 2', stored: true } })),
    ).toEqual(setting(40));
  });

  it('stored: true on a volatile formula', () => {
    expect(one(f(40, 'a', 'date', { computed: { formula: 'TODAY()', stored: true } }))).toEqual(
      setting(40),
    );
    expect(
      one(
        f(40, 'a', 'text', {
          computed: { formula: 'customer.name & TEXT(TODAY())', stored: true },
        }),
      ),
    ).toEqual(setting(40));
  });

  it('stored: true on a formula that reads a read field', () => {
    const schema = schemaWith([
      f(40, 'cname', 'text', { computed: { formula: 'customer.name' } }),
      f(41, 'both', 'text', { computed: { formula: 'cname & customer.country', stored: true } }),
    ]);
    expect(formulaIssues(schema)).toEqual(setting(41));
  });

  it('unique on a computed field', () => {
    expect(
      one(f(40, 'a', 'number', { unique: true, computed: { formula: 'quantity * 2' } })),
    ).toEqual(setting(40));
  });

  it('indexed on a read field, not on a save or job field', () => {
    expect(one(f(40, 'a', 'date', { indexed: true, computed: { formula: 'TODAY()' } }))).toEqual(
      setting(40),
    );
    expect(one(f(40, 'a', 'number', { indexed: true, computed: { formula: 'quantity' } }))).toEqual(
      [],
    );
    expect(
      one(
        f(40, 'a', 'text', {
          indexed: true,
          computed: { formula: 'customer.name', stored: true },
        }),
      ),
    ).toEqual([]);
  });

  it('a rule id that is not a lower-case UUID', () => {
    const upper = id(90).replace('0000-4000', '0000-4A00').toUpperCase();
    const schema = schemaWith([], {
      rules: [rule(0, 'quantity > 0', { id: 'r1' }), rule(0, 'quantity > 1', { id: upper })],
    });
    expect(formulaIssues(schema)).toEqual([
      { path: ruleAt('r1'), code: 'invalid_setting' },
      { path: ruleAt(upper), code: 'invalid_setting' },
    ]);
  });

  it('a rule id used twice in the type, at the later one only once', () => {
    const schema = schemaWith([], {
      rules: [rule(90, 'quantity > 0'), rule(90, 'quantity > 1')],
    });
    expect(formulaIssues(schema)).toEqual([{ path: ruleAt(id(90)), code: 'invalid_setting' }]);
  });

  it('a rule fieldId that is not a field of the type', () => {
    const schema = schemaWith([], {
      rules: [
        rule(90, 'quantity > 0', { fieldId: id(31) }),
        rule(91, 'quantity > 1', { fieldId: id(11) }),
      ],
    });
    expect(formulaIssues(schema)).toEqual([{ path: ruleAt(id(90)), code: 'invalid_setting' }]);
  });
});
