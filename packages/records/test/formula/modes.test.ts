// `computedModes` (docs/design/part-07.md 2.21): the mode of each computed field of a schema, the
// same that `plansOf` gives, and none for a field without one.
import { describe, expect, it } from 'vitest';
import type { FieldDef, SchemaView } from '../../src/contract.ts';
import { plansOf } from '../../src/formula/server.ts';
import { computedModes, formatPattern, parsePattern } from '../../src/model/index.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const f = (n: number, key: string, type: string, more: Partial<FieldDef> = {}): FieldDef =>
  ({ id: id(n), key, type, ...more }) as FieldDef;
const computed = (formula: string, stored?: boolean): Partial<FieldDef> => ({
  computed: stored === undefined ? { formula } : { formula, stored },
});

const COMPANY = id(1);
const INVOICE = id(2);
const LINE = id(3);

const schema: SchemaView = {
  types: [
    {
      id: COMPANY,
      key: 'company',
      storage: 'json',
      fields: [
        f(20, 'name', 'text'),
        f(21, 'shout', 'text', computed('name & "!"')),
        f(22, 'billed', 'money', computed('SUM(invoice.total)', true)),
      ],
    },
    {
      id: INVOICE,
      key: 'invoice',
      storage: 'json',
      fields: [
        f(10, 'customer', 'reference', { targetTypeId: COMPANY, indexed: true }),
        f(11, 'quantity', 'number'),
        f(40, 'double', 'number', computed('quantity * 2')),
        f(41, 'due', 'date', computed('TODAY()')),
        f(42, 'cname', 'text', computed('customer.name')),
        f(43, 'cname_kept', 'text', computed('customer.name', true)),
        f(44, 'total', 'money', computed('SUM(invoice_line.amount)', true)),
        f(45, 'reads_read', 'text', computed('cname & "x"')),
        f(46, 'reads_save', 'number', computed('double + 1')),
        f(47, 'reads_job', 'money', computed('total')),
        f(48, 'own_stored', 'number', computed('quantity', true)),
        f(49, 'broken', 'number', computed('quantity +')),
        f(50, 'round_a', 'number', computed('round_b + 1')),
        f(51, 'round_b', 'number', computed('round_a + 1')),
        f(52, 'later', 'aTypeOfTomorrow', computed('quantity')),
      ],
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

describe('computedModes', () => {
  const modes = computedModes(schema);

  it.each([
    ['save: its own record', 40, 'save'],
    ['save: over a save field', 46, 'save'],
    ['save: over a job field', 47, 'save'],
    ['save: of another type', 21, 'save'],
    ['read: the current day', 41, 'read'],
    ['read: another record', 42, 'read'],
    ['read: over a read field', 45, 'read'],
    ['job: another record, stored', 43, 'job'],
    ['job: a total, stored', 44, 'job'],
    ['job: a total over job fields of another type', 22, 'job'],
    ['none: not computed', 11, undefined],
    ['none: may not be stored', 48, undefined],
    ['none: a broken formula', 49, undefined],
    ['none: calculated from itself', 50, undefined],
    ['none: a field type this build does not know', 52, undefined],
  ] as const)('%s', (_name, field, mode) => {
    expect(modes.get(id(field))).toBe(mode);
  });

  it('holds exactly the computed fields and modes of plansOf, over every type', () => {
    const planned = [...plansOf(schema).types.values()].flatMap((t) =>
      [...t.computed].map(([fieldId, c]) => [fieldId, c.mode] as const),
    );
    expect(planned).toHaveLength(10);
    expect(new Map(modes)).toEqual(new Map(planned));
  });

  it('is empty for a schema without formulas', () => {
    expect(computedModes({ types: [] }).size).toBe(0);
    const plain = { ...(schema.types[2] as SchemaView['types'][number]) };
    expect(computedModes({ types: [plain] }).size).toBe(0);
  });
});

it('the model entry gives the number patterns to the browser', () => {
  const pattern = parsePattern('INV-{YYYY}-{seq:5}');
  expect(pattern && formatPattern(pattern, '2026-12-23', 7)).toBe('INV-2026-00007');
  expect(parsePattern('no counter')).toBeNull();
});
