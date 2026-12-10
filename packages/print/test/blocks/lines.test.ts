// `print.lines`: the list need (filter on the reference, sort, max, fields, formulas), the table
// with its headings, hidden and formula columns, and totals of numbers and of money per currency.
import { describe, expect, it } from 'vitest';
import { linesNeed, printLines } from '../../src/blocks/lines.ts';
import type { LinesSettings } from '../../src/blocks/settings/lines.ts';
import { buildTree } from '../../src/walk.ts';
import { F, fakeCtx, INV1, LINE, printWalk, row, SCOPE } from './fake-ctx.ts';

const ok = (s: unknown) => printLines.settings.safeParse(s).success;
const col = (key: string, more: object = { fieldId: F.lineText }) => ({ key, ...more });
const base = (more: object = {}) => ({
  typeId: LINE,
  refFieldId: F.lineInvoice,
  columns: [col('text')],
  ...more,
});
const parse = (more: object = {}): LinesSettings => printLines.settings.parse(base(more));

const L1 = '40000000-0000-4000-8000-000000000001';
const L2 = '40000000-0000-4000-8000-000000000002';
const L3 = '40000000-0000-4000-8000-000000000003';

const LINES = [
  row(LINE, L1, {
    [F.lineInvoice]: INV1,
    [F.lineText]: 'Chairs',
    [F.lineQty]: 2,
    [F.linePrice]: { amount: 10000, currency: 'EUR' },
  }),
  row(LINE, L2, {
    [F.lineInvoice]: INV1,
    [F.lineText]: 'Desk',
    [F.lineQty]: 1.5,
    [F.linePrice]: { amount: 2500, currency: 'USD' },
  }),
  row(LINE, L3, {
    [F.lineInvoice]: INV1,
    [F.lineText]: 'Lamp',
    [F.lineQty]: 3,
    [F.linePrice]: { amount: 1050, currency: 'EUR' },
  }),
];

describe('print.lines settings', () => {
  it('accepts 1 to 12 columns, 1 to 1,000 rows, and fills maxRows 500', () => {
    expect(parse().maxRows).toBe(500);
    expect(ok(base({ maxRows: 1 }))).toBe(true);
    expect(ok(base({ maxRows: 1000 }))).toBe(true);
    const twelve = Array.from({ length: 12 }, (_, i) => col(`c${i}`));
    expect(ok(base({ columns: twelve }))).toBe(true);
    expect(
      ok(
        base({
          columns: [
            col('text', { fieldId: F.lineText, label: { en: 'What' }, align: 'start', width: 1 }),
            col('net', { formula: 'qty * price', align: 'end', width: 100 }),
          ],
          sort: [
            { field: F.lineText, dir: 'asc' },
            { field: 'createdAt', dir: 'desc' },
          ],
          totals: [{ columnKey: 'net', label: { en: 'Total' } }],
        }),
      ),
    ).toBe(true);
  });

  it('refuses 0 or 13 columns, 0 or 1,001 rows and a fractional maxRows', () => {
    expect(ok(base({ columns: [] }))).toBe(false);
    const thirteen = Array.from({ length: 13 }, (_, i) => col(`c${i}`));
    expect(ok(base({ columns: thirteen }))).toBe(false);
    expect(ok(base({ maxRows: 0 }))).toBe(false);
    expect(ok(base({ maxRows: 1001 }))).toBe(false);
    expect(ok(base({ maxRows: 2.5 }))).toBe(false);
  });

  it('refuses a column with both or neither of a field and a formula', () => {
    expect(ok(base({ columns: [col('a', { fieldId: F.lineText, formula: 'x' })] }))).toBe(false);
    expect(ok(base({ columns: [col('a', {})] }))).toBe(false);
    expect(ok(base({ columns: [col('a', { formula: ' ' })] }))).toBe(false);
    expect(ok(base({ columns: [col('a', { formula: 'x'.repeat(4001) })] }))).toBe(false);
  });

  it('refuses duplicate keys, a total of an unknown column, bad ids and widths', () => {
    expect(ok(base({ columns: [col('a'), col('a')] }))).toBe(false);
    expect(ok(base({ totals: [{ columnKey: 'nope', label: { en: 'T' } }] }))).toBe(false);
    expect(ok(base({ typeId: 'LINE' }))).toBe(false);
    expect(ok(base({ refFieldId: undefined }))).toBe(false);
    expect(ok(base({ columns: [col('a', { fieldId: F.lineText, width: 0 })] }))).toBe(false);
    expect(ok(base({ columns: [col('a', { fieldId: F.lineText, width: 101 })] }))).toBe(false);
    expect(ok(base({ columns: [col('1a')] }))).toBe(false);
    const fourSorts = Array.from({ length: 4 }, () => ({ field: F.lineText, dir: 'asc' }));
    expect(ok(base({ sort: fourSorts }))).toBe(false);
  });
});

describe('print.lines needs', () => {
  it('asks for the list of lines that point at the printed record', () => {
    const s = parse({
      columns: [
        col('text'),
        col('qty', { fieldId: F.lineQty }),
        col('net', { formula: 'qty * price' }),
        col('again', { fieldId: F.lineText }),
        col('net2', { formula: 'qty * price' }),
      ],
      sort: [{ field: F.lineText, dir: 'asc' }],
      maxRows: 250,
    });
    expect(printLines.needs?.(s, SCOPE)).toEqual([
      {
        source: 'records',
        kind: 'list',
        typeId: LINE,
        filter: {
          v: 1,
          root: { op: 'eq', left: { field: F.lineInvoice }, right: { var: 'page.id' } },
        },
        sort: [{ field: F.lineText, dir: 'asc' }],
        max: 250,
        fields: [F.lineText, F.lineQty],
        formulas: ['qty * price'],
      },
    ]);
  });

  it('leaves out sort when there is none, and needs nothing without a printed record', () => {
    const need = linesNeed(parse(), SCOPE);
    expect(need).not.toHaveProperty('sort');
    expect(need?.max).toBe(500);
    expect(printLines.needs?.(parse(), { user: { id: null }, now: SCOPE.now })).toEqual([]);
  });
});

describe('print.lines print', () => {
  it('prints one row per line with the field names as headings', () => {
    const s = parse({ columns: [col('text'), col('qty', { fieldId: F.lineQty })] });
    const ctx = fakeCtx({ lists: { [LINE]: LINES } });
    expect(printLines.print(s, ctx, {})).toEqual({
      kind: 'table',
      columns: ['Description', 'Quantity'],
      rows: [
        ['Chairs', '2'],
        ['Desk', '1.5'],
        ['Lamp', '3'],
      ],
    });
    expect(ctx.calls.lists).toEqual([linesNeed(s, SCOPE)]);
  });

  it('uses the labels in the reader language, and passes align and widths on', () => {
    const s = parse({
      columns: [
        col('text', { fieldId: F.lineText, width: 3 }),
        col('qty', { fieldId: F.lineQty, label: { en: 'Qty', nl: 'Aantal' }, align: 'end' }),
      ],
    });
    const node = printLines.print(s, fakeCtx({ lang: 'nl', lists: { [LINE]: LINES } }), {});
    expect(node).toMatchObject({
      kind: 'table',
      columns: ['Omschrijving', 'Aantal'],
      align: ['start', 'end'],
      widths: [3, 1],
    });
  });

  it('prints a formula column per row, with the formula text as heading', () => {
    const s = parse({ columns: [col('text'), col('net', { formula: 'qty * 10' })] });
    const ctx = fakeCtx({
      lists: { [LINE]: LINES },
      rowFormulas: {
        [`${L1}:qty * 10`]: { text: '20', value: 20 },
        [`${L2}:qty * 10`]: { text: '15', value: 15 },
        [`${L3}:qty * 10`]: { text: '30', value: 30 },
      },
    });
    expect(printLines.print(s, ctx, {})).toEqual({
      kind: 'table',
      columns: ['Description', 'qty * 10'],
      rows: [
        ['Chairs', '20'],
        ['Desk', '15'],
        ['Lamp', '30'],
      ],
    });
    expect(ctx.calls.formulas.map((c) => [c.typeId, c.id, c.formula])).toEqual([
      [LINE, L1, 'qty * 10'],
      [LINE, L2, 'qty * 10'],
      [LINE, L3, 'qty * 10'],
    ]);
  });

  it('prints a hidden column as empty cells, with no total', () => {
    const s = parse({
      columns: [col('text'), col('cost', { fieldId: F.lineCost, label: { en: 'Cost' } })],
      totals: [{ columnKey: 'cost', label: { en: 'Total cost' } }],
    });
    const lines = LINES.map((l) => ({ ...l, values: { ...l.values, [F.lineCost]: 99 } }));
    expect(printLines.print(s, fakeCtx({ lists: { [LINE]: lines } }), {})).toEqual({
      kind: 'table',
      columns: ['Description', 'Cost'],
      rows: [
        ['Chairs', ''],
        ['Desk', ''],
        ['Lamp', ''],
      ],
    });
  });

  it('sums a number column into one foot line', () => {
    const s = parse({
      columns: [col('text'), col('qty', { fieldId: F.lineQty })],
      totals: [{ columnKey: 'qty', label: { en: 'Items' } }],
    });
    const node = printLines.print(s, fakeCtx({ lists: { [LINE]: LINES } }), {});
    expect(node).toMatchObject({ foot: [['Items', '6.5']] });
  });

  it('sums decimal numbers without binary fraction noise', () => {
    const s = parse({
      columns: [col('text'), col('qty', { fieldId: F.lineQty })],
      totals: [{ columnKey: 'qty', label: { en: 'Items' } }],
    });
    const qty = [1.1, 2.2, 0];
    const lines = LINES.map((l, i) => ({
      ...l,
      values: { ...l.values, [F.lineQty]: qty[i] ?? 0 },
    }));
    const node = printLines.print(s, fakeCtx({ lists: { [LINE]: lines } }), {});
    expect(node).toMatchObject({ foot: [['Items', '3.3']] });
  });

  it('sums money per currency: two currencies give two foot lines, never one sum', () => {
    const s = parse({
      columns: [
        col('text'),
        col('qty', { fieldId: F.lineQty }),
        col('price', { fieldId: F.linePrice }),
      ],
      totals: [{ columnKey: 'price', label: { en: 'Total' } }],
    });
    // The dollar line comes first: the foot is in currency-code order all the same.
    const lists = { [LINE]: [LINES[1], LINES[0], LINES[2]].filter((l) => l !== undefined) };
    const node = printLines.print(s, fakeCtx({ lists }), {});
    expect(node).toMatchObject({
      foot: [
        ['Total', '', '€110.50'],
        ['', '', '$25.00'],
      ],
    });
  });

  it('sums formula results that are numbers or money, and skips other kinds', () => {
    const s = parse({
      columns: [
        col('net', { formula: 'net' }),
        col('label', { formula: 'label' }),
        col('n', { formula: 'n' }),
      ],
      totals: [
        { columnKey: 'net', label: { en: 'Net' } },
        { columnKey: 'label', label: { en: 'Text' } },
        { columnKey: 'n', label: { en: 'Sum' } },
      ],
    });
    const node = printLines.print(
      s,
      fakeCtx({
        lists: { [LINE]: LINES.slice(0, 2) },
        rowFormulas: {
          [`${L1}:net`]: { text: '€1.00', value: { amount: 100, currency: 'EUR' } },
          [`${L2}:net`]: { text: '€2.00', value: { amount: 200, currency: 'EUR' } },
          [`${L1}:label`]: { text: 'a', value: 'a' },
          [`${L2}:label`]: { text: 'b', value: 'b' },
          [`${L1}:n`]: { text: '1', value: 1 },
          [`${L2}:n`]: { text: '2', value: 2 },
        },
      }),
      {},
    );
    expect(node).toMatchObject({
      foot: [
        ['Net €3.00', '', ''],
        ['Sum', '', '3'],
      ],
    });
  });

  it('prints the headings and an empty body without rows; totals of nothing', () => {
    const s = parse({
      columns: [
        col('text'),
        col('qty', { fieldId: F.lineQty }),
        col('price', { fieldId: F.linePrice }),
      ],
      totals: [
        { columnKey: 'qty', label: { en: 'Items' } },
        { columnKey: 'price', label: { en: 'Total' } },
        { columnKey: 'text', label: { en: 'Text' } },
      ],
    });
    const cases: Record<string, never[]>[] = [{ [LINE]: [] }, {}];
    for (const lists of cases) {
      expect(printLines.print(s, fakeCtx({ lists }), {})).toEqual({
        kind: 'table',
        columns: ['Description', 'Quantity', 'Price'],
        rows: [],
        foot: [
          ['Items', '0', ''],
          ['Total', '', ''],
        ],
      });
    }
  });

  it('prints in the walk as a table', () => {
    const root = { id: 'b1', type: 'print.lines', v: 1, settings: base() };
    const { tree, notices } = buildTree(root, printWalk(), fakeCtx({ lists: { [LINE]: LINES } }));
    expect(notices).toEqual([]);
    expect(tree).toEqual({
      kind: 'stack',
      children: [
        { kind: 'table', columns: ['Description'], rows: [['Chairs'], ['Desk'], ['Lamp']] },
      ],
    });
  });
});
