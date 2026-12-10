// `plansOf`, `formulaMode` and `formulaHash` (docs/design/part-07.md 2.21, 3.3, 4.6;
// autobuild/SPEC.md Q7.55, Q7.56): each mode and the refused `stored`, the order of `save`
// fields, the sources of `job` fields, the hash of a chain, and the two caches (by object and by
// the whole schema), with the proof that repeated calls parse each formula once.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { FieldDef, RecordTypeDef, SchemaView } from '../../src/contract.ts';
import { formulaParses } from '../../src/formula/plans.ts';
import {
  type FormulaPlans,
  formulaHash,
  formulaMode,
  planFormula,
  plansOf,
  type TypeFormulaPlans,
} from '../../src/formula/server.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const f = (n: number, key: string, type: string, more: Partial<FieldDef> = {}): FieldDef =>
  ({ id: id(n), key, type, ...more }) as FieldDef;

const COMPANY = id(1);
const INVOICE = id(2);
const LINE = id(3);
const COUNTRY = id(4);

function schemaWith(invoiceFields: FieldDef[], more: Partial<RecordTypeDef> = {}): SchemaView {
  return {
    types: [
      {
        id: COUNTRY,
        key: 'country',
        storage: 'json',
        fields: [f(5, 'code', 'text')],
      },
      {
        id: COMPANY,
        key: 'company',
        storage: 'json',
        fields: [
          f(20, 'name', 'text'),
          f(21, 'land', 'reference', { targetTypeId: COUNTRY, indexed: true }),
        ],
      },
      {
        id: INVOICE,
        key: 'invoice',
        storage: 'json',
        fields: [
          f(10, 'customer', 'reference', { targetTypeId: COMPANY, indexed: true }),
          f(11, 'quantity', 'number'),
          f(12, 'title', 'text'),
          ...invoiceFields,
        ],
        ...more,
      },
      {
        id: LINE,
        key: 'invoice_line',
        storage: 'json',
        fields: [
          f(30, 'invoice', 'reference', { targetTypeId: INVOICE, indexed: true }),
          f(31, 'amount', 'money'),
        ],
      },
    ],
  };
}

const invoiceOf = (plans: FormulaPlans) => plans.types.get(INVOICE) as TypeFormulaPlans;
const modeOf = (plans: FormulaPlans, n: number) => invoiceOf(plans).computed.get(id(n))?.mode;

describe('plansOf: modes (design 2.21)', () => {
  const schema = schemaWith([
    f(40, 'double', 'number', { computed: { formula: 'quantity * 2' } }),
    f(41, 'due', 'date', { computed: { formula: 'TODAY()' } }),
    f(42, 'cname', 'text', { computed: { formula: 'customer.name' } }),
    f(43, 'country', 'text', { computed: { formula: 'customer.name', stored: true } }),
    f(44, 'total', 'money', { computed: { formula: 'SUM(invoice_line.amount)', stored: true } }),
    f(45, 'reads_read', 'text', { computed: { formula: 'cname & title' } }),
    f(46, 'reads_save', 'number', { computed: { formula: 'double + 1' } }),
    f(47, 'reads_job', 'money', { computed: { formula: 'total' } }),
    f(48, 'own_stored', 'number', { computed: { formula: 'quantity', stored: true } }),
    f(49, 'now_stored', 'date', { computed: { formula: 'TODAY()', stored: true } }),
    f(50, 'stored_false', 'number', { computed: { formula: 'quantity', stored: false } }),
  ]);
  const plans = plansOf(schema);

  it('save: reads only its own record and nothing volatile', () => {
    expect(modeOf(plans, 40)).toBe('save');
    expect(modeOf(plans, 50)).toBe('save');
  });
  it('read: reads something volatile, or other records without stored', () => {
    expect(modeOf(plans, 41)).toBe('read');
    expect(modeOf(plans, 42)).toBe('read');
  });
  it('job: reads other records, nothing volatile, and has stored: true', () => {
    expect(modeOf(plans, 43)).toBe('job');
    expect(modeOf(plans, 44)).toBe('job');
  });
  it('a save field may read save and job fields; reading a read field makes it read', () => {
    expect(modeOf(plans, 46)).toBe('save');
    expect(modeOf(plans, 47)).toBe('save');
    expect(modeOf(plans, 45)).toBe('read');
  });
  it('refused stored: true is left out of the plans', () => {
    expect(invoiceOf(plans).computed.has(id(48))).toBe(false);
    expect(invoiceOf(plans).computed.has(id(49))).toBe(false);
  });
  it('keeps the plan and the formula text', () => {
    const c = invoiceOf(plans).computed.get(id(40));
    expect(c?.formula).toBe('quantity * 2');
    expect(c?.plan.deps).toEqual([id(11)]);
  });
});

describe('formulaMode', () => {
  const schema = schemaWith([]);
  const plan = (src: string) => {
    const r = planFormula(schema, INVOICE, src, 'computed');
    if (!r.ok) throw new Error(`${src} does not plan`);
    return r.plan;
  };
  it('follows the table of design 2.21', () => {
    expect(formulaMode(plan('quantity + 1'))).toBe('save');
    expect(formulaMode(plan('quantity + 1'), { stored: false })).toBe('save');
    expect(formulaMode(plan('quantity + 1'), { stored: true })).toBeNull();
    expect(formulaMode(plan('quantity + 1'), { readsReadField: true })).toBe('read');
    expect(formulaMode(plan('quantity + 1'), { stored: true, readsReadField: true })).toBeNull();
    expect(formulaMode(plan('TODAY()'))).toBe('read');
    expect(formulaMode(plan('TODAY()'), { stored: true })).toBeNull();
    expect(formulaMode(plan('customer.name'))).toBe('read');
    expect(formulaMode(plan('customer.name'), { stored: true })).toBe('job');
    expect(formulaMode(plan('COUNT(invoice_line)'), { stored: true })).toBe('job');
    expect(formulaMode(plan('COUNT(invoice_line)'))).toBe('read');
  });
});

describe('plansOf: order, defaults, showWhen, rules, sources', () => {
  it('orders a chain of three dependent save fields', () => {
    const plans = plansOf(
      schemaWith([
        f(40, 'c', 'number', { computed: { formula: 'b + 1' } }),
        f(41, 'b', 'number', { computed: { formula: 'a + 1' } }),
        f(42, 'a', 'number', { computed: { formula: 'quantity + 1' } }),
        f(43, 'due', 'date', { computed: { formula: 'TODAY()' } }),
      ]),
    );
    expect(invoiceOf(plans).order).toEqual([id(42), id(41), id(40)]);
  });

  it('holds defaults, showWhen and rules that plan, and leaves out those that do not', () => {
    const plans = plansOf(
      schemaWith(
        [
          f(40, 'note', 'text', {
            defaultValue: { formula: '"x"' },
            showWhen: { formula: 'quantity > 1' },
          }),
          f(41, 'bad', 'number', { defaultValue: { formula: '"x"' } }),
        ],
        {
          rules: [
            { id: id(90), check: 'quantity >= 0', message: { en: 'No.' }, fieldId: id(11) },
            { id: id(91), check: 'quantity', message: { en: 'No.' } },
          ],
        },
      ),
    );
    const inv = invoiceOf(plans);
    expect([...inv.defaults.keys()]).toEqual([id(40)]);
    expect([...inv.showWhen.keys()]).toEqual([id(40)]);
    expect(inv.rules.map((r) => [r.id, r.fieldId])).toEqual([[id(90), id(11)]]);
    expect(inv.rules[0]?.plan.type).toBe('boolean');
  });

  it('lists the source types of job fields with the reference fields walked', () => {
    const plans = plansOf(
      schemaWith([
        f(40, 'cname', 'text', { computed: { formula: 'customer.name', stored: true } }),
        f(41, 'code', 'text', { computed: { formula: 'customer.land.code', stored: true } }),
        f(42, 'total', 'money', {
          computed: { formula: 'SUM(invoice_line.amount)', stored: true },
        }),
        // A read field has no sources: it is computed when read.
        f(43, 'rname', 'text', { computed: { formula: 'customer.name' } }),
      ]),
    );
    const sources = invoiceOf(plans).sources;
    expect([...sources.keys()].sort()).toEqual([COUNTRY, COMPANY, LINE].sort());
    expect(sources.get(COMPANY)).toEqual([
      { fieldId: id(40), typeId: INVOICE, via: [id(10)] },
      { fieldId: id(41), typeId: INVOICE, via: [id(10)] },
    ]);
    expect(sources.get(COUNTRY)).toEqual([
      { fieldId: id(41), typeId: INVOICE, via: [id(10), id(21)] },
    ]);
    expect(sources.get(LINE)).toEqual([{ fieldId: id(42), typeId: INVOICE, via: [id(30)] }]);
    expect(plans.types.get(LINE)?.sources.size).toBe(0);
  });
});

describe('formulaHash', () => {
  const chain = (middle: string) =>
    plansOf(
      schemaWith([
        f(40, 'a', 'number', { computed: { formula: 'quantity + 1' } }),
        f(41, 'b', 'number', { computed: { formula: middle } }),
        f(42, 'c', 'number', { computed: { formula: 'b * 3' } }),
      ]),
    );

  it('is sha256 of mode and text for a field that reads no computed field', () => {
    const plans = chain('a + 2');
    expect(formulaHash(plans, id(40))).toBe(
      createHash('sha256').update('save:quantity + 1').digest('hex'),
    );
    const b = formulaHash(plans, id(41));
    expect(b).toBe(
      createHash('sha256')
        .update(`save:a + 2\n${formulaHash(plans, id(40))}`)
        .digest('hex'),
    );
    expect(formulaHash(plans, id(11))).toBeUndefined();
  });

  it('changes for the middle field and what reads it, not for what it reads', () => {
    const one = chain('a + 2');
    const two = chain('a + 5');
    expect(formulaHash(two, id(40))).toBe(formulaHash(one, id(40)));
    expect(formulaHash(two, id(41))).not.toBe(formulaHash(one, id(41)));
    expect(formulaHash(two, id(42))).not.toBe(formulaHash(one, id(42)));
  });

  it('follows computed fields of other types read through a path or a rollup', () => {
    const across = (companyFormula: string, lineFormula: string): FormulaPlans => {
      const schema = schemaWith([
        f(40, 'score', 'number', { computed: { formula: 'customer.rank', stored: true } }),
        f(41, 'big', 'money', { computed: { formula: 'SUM(invoice_line.twice)', stored: true } }),
      ]);
      const extra = new Map<string, FieldDef>([
        [COMPANY, f(60, 'rank', 'number', { computed: { formula: companyFormula } })],
        [LINE, f(61, 'twice', 'money', { computed: { formula: lineFormula } })],
      ]);
      return plansOf({
        types: schema.types.map((t) => {
          const more = extra.get(t.id);
          return more === undefined ? t : { ...t, fields: [...t.fields, more] };
        }),
      });
    };
    const one = across('LEN(name)', 'amount + amount');
    const rank = across('LEN(name) + 1', 'amount + amount');
    const twice = across('LEN(name)', 'amount + amount + amount');
    expect(invoiceOf(one).computed.get(id(40))?.mode).toBe('job');
    expect(invoiceOf(one).computed.get(id(41))?.mode).toBe('job');
    // `rank` is read through the path `customer.rank`, `twice` as the measure of the rollup.
    expect(formulaHash(rank, id(40))).not.toBe(formulaHash(one, id(40)));
    expect(formulaHash(rank, id(41))).toBe(formulaHash(one, id(41)));
    expect(formulaHash(twice, id(41))).not.toBe(formulaHash(one, id(41)));
    expect(formulaHash(twice, id(40))).toBe(formulaHash(one, id(40)));
  });

  it('changes with the mode', () => {
    const read = plansOf(
      schemaWith([f(40, 'x', 'text', { computed: { formula: 'customer.name' } })]),
    );
    const job = plansOf(
      schemaWith([f(40, 'x', 'text', { computed: { formula: 'customer.name', stored: true } })]),
    );
    expect(formulaHash(read, id(40))).not.toBe(formulaHash(job, id(40)));
  });
});

describe('plansOf: the cache', () => {
  it('gives new plans when stored is toggled', () => {
    const a = plansOf(schemaWith([f(40, 'x', 'text', { computed: { formula: 'customer.name' } })]));
    const b = plansOf(
      schemaWith([f(40, 'x', 'text', { computed: { formula: 'customer.name', stored: true } })]),
    );
    expect(b).not.toBe(a);
    expect(modeOf(a, 40)).toBe('read');
    expect(modeOf(b, 40)).toBe('job');
  });

  it('gives new plans for the same texts and ids with another reference target', () => {
    const base = schemaWith([
      f(40, 'x', 'text', { computed: { formula: 'customer.name', stored: true } }),
    ]);
    const other: SchemaView = structuredClone(base);
    // The same ids and keys; `customer` now points at a type whose `name` is another field.
    const company = other.types.find((t) => t.id === COMPANY) as RecordTypeDef;
    company.id = id(7);
    const customer = other.types
      .find((t) => t.id === INVOICE)
      ?.fields.find((x) => x.id === id(10)) as FieldDef;
    customer.targetTypeId = id(7);
    const a = plansOf(base);
    const b = plansOf(other);
    expect(b).not.toBe(a);
    expect([...invoiceOf(a).sources.keys()]).toEqual([COMPANY]);
    expect([...invoiceOf(b).sources.keys()]).toEqual([id(7)]);
  });

  it('gives new plans when an input field changes from number to text', () => {
    const asNumber = schemaWith([
      f(40, 'x', 'boolean', { computed: { formula: 'ISBLANK(quantity)' } }),
    ]);
    const asText: SchemaView = structuredClone(asNumber);
    const quantity = asText.types[2]?.fields.find((x) => x.id === id(11)) as FieldDef;
    quantity.type = 'text';
    const a = plansOf(asNumber);
    const b = plansOf(asText);
    expect(b).not.toBe(a);
    const opsA = invoiceOf(a).computed.get(id(40))?.plan.filterOps?.[id(11)];
    const opsB = invoiceOf(b).computed.get(id(40))?.plan.filterOps?.[id(11)];
    expect(opsA).not.toEqual(opsB);
  });

  it('Q7.55: 1,000 calls on one schema and on equal copies parse each formula once', () => {
    const schema = schemaWith(
      [
        f(40, 'a', 'number', { computed: { formula: 'quantity * 1055' } }),
        f(41, 'b', 'money', { computed: { formula: 'SUM(invoice_line.amount)', stored: true } }),
        f(42, 'c', 'text', {
          defaultValue: { formula: '"q7.55"' },
          showWhen: { formula: 'quantity > 1055' },
        }),
      ],
      { rules: [{ id: id(90), check: 'quantity < 1055', message: { en: 'No.' } }] },
    );
    const before = formulaParses();
    const first = plansOf(schema);
    for (let i = 0; i < 1000; i += 1) expect(plansOf(schema)).toBe(first);
    const copy = structuredClone(schema);
    for (let i = 0; i < 1000; i += 1) expect(plansOf(copy)).toBe(first);
    for (let i = 0; i < 20; i += 1) expect(plansOf(structuredClone(schema))).toBe(first);
    expect(formulaParses() - before).toBe(5);
  });
});
