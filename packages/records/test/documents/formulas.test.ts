// Formulas on a document or line table (docs/design/part-15.md D3; records.md §3.2): no value of a
// posted row can go stale. `stored: true` is refused; a formula that reads what still changes after
// posting is computed when read; every other one is stored with the row, as on any type.
import { describe, expect, it } from 'vitest';
import type { FieldDef, SchemaView } from '../../src/contract.ts';
import { plansOf } from '../../src/formula/server.ts';
import { schemaIssues, TYPED_TABLES } from '../../src/model/index.ts';
import { sampleSchema } from '../../src/testing.ts';
import { fieldOf, invoiceSchema, typeByKey } from './support.ts';

const FIRST = '0190a5e0-0000-7000-8000-0000000f0901';
const SECOND = '0190a5e0-0000-7000-8000-0000000f0902';
const computed = (
  type: FieldDef['type'],
  formula: string,
  more: Partial<FieldDef> & { stored?: boolean } = {},
  id = FIRST,
): FieldDef => {
  const { stored, ...rest } = more;
  return {
    id,
    key: id === FIRST ? 'first' : 'second',
    type,
    computed: { formula, ...(stored === undefined ? {} : { stored }) },
    ...rest,
  };
};
/** The modes and the issues of the schema with these fields added to the type `key`. */
function made(schema: SchemaView, key: string, ...fields: FieldDef[]) {
  const type = typeByKey(schema, key);
  type.fields.push(...fields);
  const plans = plansOf(schema).types.get(type.id)?.computed;
  return {
    modes: fields.map((f) => plans?.get(f.id)?.mode ?? null),
    issues: schemaIssues(schema).map((i) => `${i.path} ${i.code}`),
  };
}
const refusedAt = (schema: SchemaView, key: string, id = FIRST) => [
  `types.${typeByKey(schema, key).id}.fields.${id}.computed invalid_setting`,
];
const on = (key: string, ...fields: FieldDef[]) => made(invoiceSchema(), key, ...fields);
const mode = (value: string, issues: string[] = []) => ({ modes: [value], issues });

describe('formulas of documents and their lines', () => {
  it.each([
    ['invoice', 'customer.name'],
    ['invoice', 'COUNT(invoice_line)'],
    ['invoice', 'note'],
    ['invoice_line', 'invoice.note'],
    ['invoice_line', 'description'],
    ['invoice_tax', 'invoice.note'],
  ])('registry formulas: stored: true is refused on %s (%s)', (key, formula) => {
    const type = formula.startsWith('COUNT') ? 'number' : 'text';
    const schema = invoiceSchema();
    // A stored formula follows indexed references only, so this is the one issue.
    expect(made(schema, key, computed(type, formula, { stored: true }))).toEqual({
      modes: [null],
      issues: refusedAt(schema, key),
    });
    expect(on(key, computed(type, formula)).issues).toEqual([]);
  });

  it('registry formulas: one that reads an operational field is computed when read', () => {
    const invoice = typeByKey(invoiceSchema(), 'invoice');
    const columns = TYPED_TABLES.find((t) => t.table === 'rt_invoice')?.columns ?? {};
    const operational = invoice.fields.filter((f) => columns[f.column ?? '']?.operational);
    expect(operational).toHaveLength(7);
    for (const { key } of operational) {
      const got = on('invoice', computed('boolean', `ISBLANK(${key})`));
      expect(got, key).toEqual(mode('read'));
    }
  });

  it('registry formulas: one that reads it through another formula is computed when read', () => {
    const paid = computed('boolean', 'ISBLANK(paid_amount)');
    const reader = computed('text', 'IF(first, "a", "b")', {}, SECOND);
    expect(on('invoice', paid, reader)).toEqual({ modes: ['read', 'read'], issues: [] });
    // The order of the fields does not matter.
    expect(on('invoice', reader, paid)).toEqual({ modes: ['read', 'read'], issues: [] });
    const fixed = computed('boolean', 'ISBLANK(net_total)');
    expect(on('invoice', fixed, reader)).toEqual({ modes: ['save', 'save'], issues: [] });
  });

  it.each(['updated_at', 'updated_by'])(
    'registry formulas: %s is read on an invoice and saved on rt_sample',
    (name) => {
      const formula = `ISBLANK(${name})`;
      expect(on('invoice', computed('boolean', formula))).toEqual(mode('read'));
      // The last change of a line is before its invoice was posted.
      expect(on('invoice_line', computed('boolean', formula))).toEqual(mode('save'));
      for (const key of ['sample_table', 'sample_json']) {
        expect(made(sampleSchema(), key, computed('boolean', formula))).toEqual(mode('save'));
      }
    },
  );

  it('registry formulas: one computed when read cannot be indexed', () => {
    const indexed = { indexed: true };
    for (const formula of ['ISBLANK(updated_at)', 'ISBLANK(status)']) {
      const schema = invoiceSchema();
      expect(made(schema, 'invoice', computed('boolean', formula, indexed)).issues).toEqual(
        refusedAt(schema, 'invoice'),
      );
    }
    const sample = made(
      sampleSchema(),
      'sample_table',
      computed('boolean', 'ISBLANK(updated_at)', indexed),
    );
    expect(sample).toEqual(mode('save'));
    expect(on('invoice', computed('boolean', 'ISBLANK(number)', indexed))).toEqual(mode('save'));
  });

  it('registry formulas: what is fixed after posting stays saved', () => {
    for (const name of ['created_at', 'created_by', 'owner', 'number', 'net_total', 'posted_at']) {
      expect(on('invoice', computed('boolean', `ISBLANK(${name})`)), name).toEqual(mode('save'));
    }
    for (const name of ['net_amount', 'posted_tax_code', 'tax_code', 'created_at']) {
      const got = on('invoice_line', computed('boolean', `ISBLANK(${name})`));
      expect(got, name).toEqual(mode('save'));
    }
    const line = on('invoice_line', computed('money', 'ROUND(quantity * unit_price, 2)'));
    expect(line).toEqual(mode('save'));
  });

  it('registry formulas: json types and rt_sample may store what a job computes', () => {
    const job = { stored: true };
    // A customer's open amount follows its invoices, as before.
    const sum = computed('money', 'SUM(invoice.open_amount)', job);
    expect(on('company', sum)).toEqual(mode('job'));
    const schema = sampleSchema();
    fieldOf(typeByKey(schema, 'sample_table'), 'reference').indexed = true;
    expect(made(schema, 'sample_table', computed('text', 'reference.text', job))).toEqual(
      mode('job'),
    );
  });
});
