// `buildReportSheets` (design part 10, 2.25 and 4.3): the page walked in order with the walk's
// rules; "Parameters" first, one sheet per `sheet` result, every `figures` row in one sheet
// "Figures"; at most 20 sheets; nodes the workbook cannot hold counted in `leftOut`.
import type { BlockNode } from '@erp/config';
import type { Expr } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { XlsxCell } from '../../src/model.ts';
import type { ReportDef, ReportSheet } from '../../src/report/common.ts';
import { buildReportSheets } from '../../src/report/sheets.ts';
import {
  definePrint,
  type PrintTotalsNeed,
  type PrintTotalsResult,
  type PrintWalk,
} from '../../src/walk.ts';
import { buildXlsx } from '../../src/xlsx.ts';
import { fakeCtx, row } from '../blocks/fake-ctx.ts';
import {
  D,
  DEAL,
  node,
  OPEN,
  paperCatalog,
  REPORT_TYPES,
  reportWalk,
  SCOPE,
  WON,
} from './fixtures.ts';

type Toy = { name?: string; rows?: XlsxCell[][]; boom?: boolean };
const toySettings = z.object({
  name: z.string().optional(),
  rows: z.array(z.array(z.any())).optional(),
  boom: z.boolean().optional(),
});

/** A report definition of the test whose sheet is of `kind`. */
function toy(type: string, kind: ReportSheet['kind'] | null): ReportDef<Toy> {
  return definePrint<Toy, ReportDef<Toy>>({
    type,
    version: 1,
    feature: 'reports.pages',
    settings: toySettings,
    migrate: (s) => toySettings.parse(s),
    print: () => null,
    sheet: (s) => {
      if (s.boom) throw new Error('boom');
      const rows = s.rows ?? [];
      if (kind === null) return null;
      if (kind === 'sheet') return { kind, sheet: { name: s.name ?? type, columns: [], rows } };
      return { kind, rows };
    },
  });
}

/** A walk with `report.table`, the toys, a print block without `sheet` and a layout with slots. */
function walk(more: Partial<PrintWalk> = {}): PrintWalk {
  const w = reportWalk(SCOPE, more);
  w.registry.register(toy('toy.sheet', 'sheet'));
  w.registry.register(toy('toy.figures', 'figures'));
  w.registry.register(toy('toy.params', 'params'));
  w.registry.register(toy('toy.none', null));
  w.registry.register(
    definePrint<Toy>({
      type: 'toy.print',
      version: 1,
      feature: 'reports.pages',
      settings: toySettings,
      migrate: (s) => toySettings.parse(s),
      print: () => ({ kind: 'divider' }),
    }),
  );
  w.registry.register(
    definePrint<Toy>({
      type: 'toy.frame',
      version: 1,
      feature: 'reports.pages',
      settings: toySettings,
      migrate: (s) => toySettings.parse(s),
      slots: ['main'],
      print: () => null,
    }),
  );
  w.registry.register(
    definePrint<Toy>({
      type: 'toy.other',
      version: 1,
      feature: 'print.templates',
      settings: toySettings,
      migrate: (s) => toySettings.parse(s),
      print: () => null,
    }),
  );
  return w;
}

const ctx = () =>
  fakeCtx({
    scope: SCOPE,
    recordTypes: REPORT_TYPES,
    catalog: paperCatalog(),
    empty: '—',
    totals: () => ({ groups: [{ key: OPEN, values: [2] }], truncated: false }),
  });

const page = (...children: BlockNode[]) => node('layout.stack', {}, { children });
const sheetNode = (name: string, rows: XlsxCell[][] = [[name]]) =>
  node('toy.sheet', { name, rows });

describe('buildReportSheets', () => {
  it('puts Parameters first, then the sheets in page order, Figures where its first row was', () => {
    const root = page(
      sheetNode('One'),
      node('toy.figures', { rows: [['Won', 5, 3, 2, 66.7]] }),
      sheetNode('Two'),
      node('toy.params', { rows: [['Period', { date: '2026-03-01' }, { date: '2026-03-31' }]] }),
      node('toy.figures', { rows: [['Lost', 1, 2, -1, -50]] }),
      node('toy.params', { rows: [['Owner', 'Ann']] }),
    );
    const { sheets, leftOut } = buildReportSheets(root, walk(), ctx());
    expect(leftOut).toBe(0);
    expect(sheets.map((s) => s.name)).toEqual(['Parameters', 'One', 'Figures', 'Two']);
    expect(sheets[0]).toEqual({
      name: 'Parameters',
      columns: [{ title: 'Parameter' }, { title: 'Value' }, { title: '' }],
      rows: [
        ['Period', { date: '2026-03-01' }, { date: '2026-03-31' }],
        ['Owner', 'Ann'],
      ],
    });
    expect(sheets[2]).toEqual({
      name: 'Figures',
      columns: ['Figure', 'Value', 'Earlier value', 'Change', 'Change (%)'].map((title) => ({
        title,
      })),
      rows: [
        ['Won', 5, 3, 2, 66.7],
        ['Lost', 1, 2, -1, -50],
      ],
    });
  });

  it('gives report.table its own sheet', () => {
    const table = node('report.table', {
      typeId: DEAL,
      groupBy: { field: D.stage },
      measures: [{ key: 'n', fn: 'count' }],
    });
    const { sheets, leftOut } = buildReportSheets(page(table), walk(), ctx());
    expect(leftOut).toBe(0);
    expect(sheets).toEqual([
      { name: 'Table', columns: [{ title: 'Stage' }, { title: 'Count' }], rows: [['Open', 2]] },
    ]);
    expect(buildXlsx(sheets).byteLength).toBeGreaterThan(0);
  });

  it('walks a page holding all seven report types', () => {
    const totals = (need: PrintTotalsNeed): PrintTotalsResult => ({
      groups: need.thenBy
        ? [{ key: OPEN, key2: WON, values: [2] }]
        : need.groupBy
          ? [{ key: need.groupBy.field === D.stage ? OPEN : WON, values: [2] }]
          : [{ key: null, values: [2] }],
      truncated: false,
    });
    const c = fakeCtx({
      scope: SCOPE,
      recordTypes: REPORT_TYPES,
      catalog: paperCatalog(),
      empty: '—',
      totals,
      lists: {
        [DEAL]: [row(DEAL, '80000000-0000-4000-8000-000000000001', { [D.name]: 'Big deal' })],
      },
    });
    const measure = { fn: 'count' };
    const root = page(
      node('report.params', {
        items: [{ kind: 'period', fromVar: 'from', toVar: 'to', initial: 'none' }],
      }),
      node('report.table', {
        typeId: DEAL,
        groupBy: { field: D.stage },
        measures: [{ key: 'n', fn: 'count' }],
      }),
      node('report.pivot', {
        typeId: DEAL,
        rows: { field: D.stage },
        columns: { field: D.won },
        measure,
      }),
      node('report.chart', { typeId: DEAL, groupBy: { field: D.stage }, measure, kind: 'bar' }),
      node('report.compare', {
        typeId: DEAL,
        dateFieldId: D.closed,
        fromVar: 'from',
        toVar: 'to',
        measure,
        compareWith: 'previousPeriod',
        label: { en: 'Deals' },
      }),
      node('report.list', { typeId: DEAL, columns: [D.name] }),
      node('report.export', { formats: ['pdf', 'xlsx'] }),
    );
    const w = reportWalk(SCOPE, { features: ['reports.pages', 'reports.export'] });
    const { sheets, leftOut } = buildReportSheets(root, w, c);
    expect(leftOut).toBe(0);
    expect(sheets.map((s) => s.name)).toEqual([
      'Parameters',
      'Table',
      'Pivot',
      'Chart',
      'Figures',
      'List',
    ]);
    expect(sheets[0]?.rows).toEqual([['Period', { date: '2026-03-01' }, { date: '2026-03-31' }]]);
    expect(sheets[4]?.rows).toEqual([['Deals', 2, 2, 0, 0]]);
    expect(sheets[5]?.rows).toEqual([['Big deal']]);
    expect(buildXlsx(sheets).byteLength).toBeGreaterThan(0);
  });

  it('keeps at most 20 sheets and counts the rest as left out', () => {
    const many = Array.from({ length: 23 }, (_, i) => sheetNode(`S${i}`));
    const root = page(node('toy.params', { rows: [['P', 1]] }), ...many);
    const { sheets, leftOut } = buildReportSheets(root, walk(), ctx());
    expect(sheets).toHaveLength(20);
    expect(sheets[0]?.name).toBe('Parameters');
    expect(sheets[19]?.name).toBe('S18');
    expect(leftOut).toBe(4);
    expect(() => buildXlsx(sheets)).not.toThrow();
  });

  it('counts nodes without a report definition, and walks through containers and slots', () => {
    const root = page(
      node('list', {}),
      node('toy.print', {}),
      node('layout.box', {}, { children: [sheetNode('Inner')] }),
      node('toy.frame', {}, { slots: { main: [sheetNode('Slotted')], other: [sheetNode('No')] } }),
    );
    const { sheets, leftOut } = buildReportSheets(root, walk(), ctx());
    expect(sheets.map((s) => s.name)).toEqual(['Inner', 'Slotted']);
    expect(leftOut).toBe(2);
  });

  it('counts settings it cannot migrate and a sheet that throws', () => {
    const root = page(
      node('toy.sheet', { rows: 'no' }),
      { ...sheetNode('Later'), v: 2 },
      node('toy.sheet', { boom: true }),
      sheetNode('Fine'),
    );
    const { sheets, leftOut } = buildReportSheets(root, walk(), ctx());
    expect(sheets.map((s) => s.name)).toEqual(['Fine']);
    expect(leftOut).toBe(3);
  });

  it('leaves out hidden nodes, nodes of a feature the tenant lacks and null sheets silently', () => {
    const hidden: Expr = { v: 1, root: { op: 'eq', left: { value: 1 }, right: { value: 2 } } };
    const root = page(
      { ...sheetNode('Hidden'), visibleWhen: hidden },
      node('toy.other', {}),
      node('toy.none', {}),
      sheetNode('Shown'),
    );
    const { sheets, leftOut } = buildReportSheets(root, walk(), ctx());
    expect(sheets.map((s) => s.name)).toEqual(['Shown']);
    expect(leftOut).toBe(0);
    const off = buildReportSheets(page(sheetNode('A')), walk({ features: [] }), ctx());
    expect(off).toEqual({ sheets: [], leftOut: 0, calculatedInvalid: 0 });
  });

  it('leaves out a tab whose feature the tenant lacks, silently', () => {
    const tabs = [
      { id: 'on', label: { en: 'On' } },
      { id: 'off', label: { en: 'Off' }, feature: 'records.pdf' },
    ];
    const root = page(
      node(
        'tabs',
        { tabs },
        { slots: { on: [sheetNode('On')], off: [sheetNode('Off'), node('screen.map', {})] } },
      ),
    );
    const result = (features: string[]) => {
      const { sheets, leftOut } = buildReportSheets(root, walk({ features }), ctx());
      return { names: sheets.map((s) => s.name), leftOut };
    };
    expect(result(['reports.pages'])).toEqual({ names: ['On'], leftOut: 0 });
    expect(result(['reports.pages', 'records.pdf'])).toEqual({ names: ['On', 'Off'], leftOut: 1 });
  });

  it('gives no sheets for a page without report blocks', () => {
    expect(buildReportSheets(page(), walk(), ctx())).toEqual({
      sheets: [],
      leftOut: 0,
      calculatedInvalid: 0,
    });
  });

  describe('how old the data is', () => {
    const at = new Date('2026-03-04T05:06:07.000Z');
    const params = () => node('toy.params', { rows: [['Owner', 'Ann', 'Bob']] });
    const lineOf = (c: ReturnType<typeof ctx>) => [
      'Data as of',
      c.format({ type: 'dateTime' }, at.toISOString()),
    ];

    it('data-as-of: with report parameters the line is the last row of Parameters, nothing else changes', () => {
      const root = page(sheetNode('One'), params());
      const plain = buildReportSheets(root, walk(), ctx());
      const c = ctx();
      const dated = buildReportSheets(root, walk(), c, at);
      expect(lineOf(c)[1]).toContain('2026');
      expect(dated.sheets.map((s) => s.name)).toEqual(['Parameters', 'One']);
      expect(dated.sheets[0]).toEqual({
        ...plain.sheets[0],
        rows: [['Owner', 'Ann', 'Bob'], lineOf(c)],
      });
      expect(dated.sheets.slice(1)).toEqual(plain.sheets.slice(1));
      expect(dated.leftOut).toBe(plain.leftOut);
      // Without an instant the workbook is the one of before.
      expect(buildReportSheets(root, walk(), ctx(), null)).toEqual(plain);
    });

    it('data-as-of: without report parameters the sheet Parameters is made for it, first', () => {
      const root = page(sheetNode('One'), sheetNode('Two'));
      const plain = buildReportSheets(root, walk(), ctx());
      expect(plain.sheets.map((s) => s.name)).toEqual(['One', 'Two']);
      const c = ctx();
      const dated = buildReportSheets(root, walk(), c, at);
      expect(dated.sheets).toEqual([
        {
          name: 'Parameters',
          columns: [{ title: 'Parameter' }, { title: 'Value' }],
          rows: [lineOf(c)],
        },
        ...plain.sheets,
      ]);
      expect(dated.leftOut).toBe(0);
    });

    it('data-as-of: 19 data sheets without report parameters leave room for the sheet', () => {
      const root = page(...Array.from({ length: 19 }, (_, i) => sheetNode(`S${i}`)));
      const { sheets, leftOut } = buildReportSheets(root, walk(), ctx(), at);
      expect(sheets).toHaveLength(20);
      expect(sheets[0]?.name).toBe('Parameters');
      expect(sheets[19]?.name).toBe('S18');
      expect(leftOut).toBe(0);
    });

    it.each([20, 23])(
      'data-as-of: %i data sheets without report parameters: none is lost for it, the line is in the first',
      (count) => {
        const root = page(...Array.from({ length: count }, (_, i) => sheetNode(`S${i}`)));
        const plain = buildReportSheets(root, walk(), ctx());
        const c = ctx();
        const dated = buildReportSheets(root, walk(), c, at);
        expect(dated.sheets.map((s) => s.name)).toEqual(
          Array.from({ length: 20 }, (_, i) => `S${i}`),
        );
        expect(dated.sheets[0]?.rows).toEqual([['S0'], lineOf(c)]);
        expect(dated.sheets.slice(1)).toEqual(plain.sheets.slice(1));
        expect(dated.leftOut).toBe(plain.leftOut);
        expect(dated.leftOut).toBe(count - 20);
        expect(() => buildXlsx(dated.sheets)).not.toThrow();
      },
    );

    it('data-as-of: with report parameters 20 data sheets are cut as without the line', () => {
      const root = page(params(), ...Array.from({ length: 20 }, (_, i) => sheetNode(`S${i}`)));
      const plain = buildReportSheets(root, walk(), ctx());
      const c = ctx();
      const dated = buildReportSheets(root, walk(), c, at);
      expect(dated.sheets.map((s) => s.name)).toEqual(plain.sheets.map((s) => s.name));
      expect(dated.sheets[0]?.rows.at(-1)).toEqual(lineOf(c));
      expect(dated.leftOut).toBe(1);
      expect(plain.leftOut).toBe(1);
    });
  });
});
