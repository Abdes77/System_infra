// The tag `financial` of the CRM template (step T15IS17, order 1086): every amount of an invoice, its
// lines, its tax rows and a product carries it, so one rule of a role on the tag hides them all. The
// amounts are read from the template itself: a new one without the tag fails here.
import { join } from 'node:path';
import { type ConfigDoc, type ConfigObject, parseConfigDoc } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';

const crm = readTemplate(join(templatesDir, 'crm')) as { doc: ConfigDoc };
const { objects } = parseConfigDoc(crm.doc);
interface FieldBody {
  typeId: string;
  type: string;
  tags?: string[];
}
const bodyOf = (o: ConfigObject) => o.body as unknown as FieldBody;
const fieldsOf = (key: string): ConfigObject[] => {
  const type = objects.find((o) => o.kind === 'record_type' && o.key === key);
  const fields = objects.filter((o) => o.kind === 'field' && bodyOf(o).typeId === type?.id);
  expect(fields.length, key).toBeGreaterThan(0);
  return fields;
};
const tagged = (key: string) =>
  fieldsOf(key)
    .filter((o) => bodyOf(o).tags !== undefined)
    .map((o) => o.key)
    .sort();

const AMOUNTS = {
  invoice: [
    ...['net_total', 'tax_total', 'total', 'net_total_base', 'tax_total_base', 'total_base'],
    ...['paid_amount', 'credited_amount', 'open_amount'],
  ],
  invoice_line: ['unit_price', 'net_amount', 'net_base'],
  invoice_tax: ['taxable', 'tax', 'taxable_base', 'tax_base'],
  product: ['unit_price'],
};

describe('the amounts of an invoice and of a product carry the tag `financial`', () => {
  it.each(Object.keys(AMOUNTS))(
    'on `%s` every field of money has it alone, and no other field has a tag',
    (key) => {
      const money = fieldsOf(key).filter((o) => bodyOf(o).type === 'money');
      for (const o of money) expect(bodyOf(o).tags, `${key}.${o.key}`).toEqual(['financial']);
      expect(tagged(key)).toEqual(money.map((o) => o.key).sort());
    },
  );

  it.each(Object.entries(AMOUNTS))('names those of `%s`', (key, names) => {
    expect(tagged(key)).toEqual([...names].sort());
  });
});
