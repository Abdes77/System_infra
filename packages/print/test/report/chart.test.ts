// `report.chart` (design part 10, 4.3): its settings, its one totals need (`report: true`,
// groupBy, seriesBy as thenBy), the `svg` node of `chartSvg` with alt text, the mirroring for a
// RTL context, the limits of 50 categories and 8 series ("Other"), a money measure in
// its first currency, a hidden measure, a refused total and the numbers as a sheet.
import { describe, expect, it } from 'vitest';
import type { DocNode, SvgNode, XlsxSheet } from '../../src/model.ts';
import { reportChart } from '../../src/report/chart.ts';
import type { ChartSettings } from '../../src/report/settings/chart.ts';
import { svgToString } from '../../src/svg/index.ts';
import { collectNeeds, type PrintTotalsGroup } from '../../src/walk.ts';
import type { FakeOptions } from '../blocks/fake-ctx.ts';
import {
  D,
  DEAL,
  LOST,
  node,
  OPEN,
  REPORT_TYPES,
  reportCtx,
  reportWalk,
  SCOPE,
  WON,
} from './fixtures.ts';

const ok = (s: unknown) => reportChart.settings.safeParse(s).success;
const base = (more: object = {}) => ({
  typeId: DEAL,
  groupBy: { field: D.stage },
  measure: { fn: 'count' },
  kind: 'bar',
  ...more,
});
const parse = (more: object = {}): ChartSettings => reportChart.settings.parse(base(more));
const env = { recordTypes: REPORT_TYPES, timeZone: 'Europe/Amsterdam' };
const eur = (amount: number) => [{ currency: 'EUR', amount }];

const ctxOf = (groups: PrintTotalsGroup[] | null, more: FakeOptions = {}) =>
  reportCtx({ totals: () => (groups ? { groups, truncated: false } : null), ...more });

type Svg = DocNode & { kind: 'svg' };
function printed(s: ChartSettings, c: ReturnType<typeof reportCtx>) {
  const doc = reportChart.print(s, c, {}) as DocNode & { kind: 'stack' };
  expect(doc.kind).toBe('stack');
  return { doc, svg: doc.children.find((n) => n.kind === 'svg') as Svg | undefined };
}

function sheetOf(s: ChartSettings, c: ReturnType<typeof reportCtx>): XlsxSheet {
  const result = reportChart.sheet?.(s, c);
  if (result?.kind !== 'sheet') throw new Error('no sheet');
  return result.sheet;
}

const texts = (node: SvgNode): string[] => [
  ...(node.tag === 'text' && node.text !== undefined ? [node.text] : []),
  ...(node.children ?? []).flatMap(texts),
];

const stages: PrintTotalsGroup[] = [
  { key: OPEN, values: [3] },
  { key: WON, values: [5] },
  { key: LOST, values: [1] },
];

describe('report.chart settings', () => {
  it('accepts the smallest settings and every member of design 4.3', () => {
    expect(ok(base())).toBe(true);
    for (const kind of ['bar', 'stackedBar', 'line', 'pie']) expect(ok(base({ kind }))).toBe(true);
    expect(
      ok(
        base({
          filter: { v: 1, root: { op: 'eq', left: { field: D.won }, right: { value: true } } },
          range: { fieldId: D.closed, fromVar: 'from', toVar: 'to' },
          groupBy: { field: D.closed, period: 'month' },
          seriesBy: { field: D.stage },
          measure: { fn: 'avg', field: D.qty },
          title: { en: 'Deals' },
          heightPx: 160,
        }),
      ),
    ).toBe(true);
    expect(ok(base({ heightPx: 600 }))).toBe(true);
  });

  it('refuses what design 4.3 does not allow', () => {
    expect(ok(base({ kind: 'donut' }))).toBe(false);
    expect(ok(base({ kind: undefined }))).toBe(false);
    expect(ok(base({ heightPx: 159 }))).toBe(false);
    expect(ok(base({ heightPx: 601 }))).toBe(false);
    expect(ok(base({ measure: { fn: 'avg' } }))).toBe(false);
    expect(ok(base({ groupBy: undefined }))).toBe(false);
    expect(ok(base({ seriesBy: { field: D.stage, period: 'decade' } }))).toBe(false);
  });

  it('is version 1 of reports.pages, migrated by parsing', () => {
    expect(reportChart.type).toBe('report.chart');
    expect(reportChart.version).toBe(1);
    expect(reportChart.feature).toBe('reports.pages');
    expect(reportChart.migrate(base(), 1)).toEqual(parse());
  });
});

describe('report.chart needs', () => {
  it('asks one total with report: true, groupBy and seriesBy as thenBy', () => {
    const s = parse({
      groupBy: { field: D.closed, period: 'month' },
      seriesBy: { field: D.stage },
      measure: { fn: 'sum', field: D.amount },
    });
    expect(reportChart.needs?.(s, SCOPE, env)).toEqual([
      {
        source: 'records',
        kind: 'totals',
        report: true,
        typeId: DEAL,
        groupBy: { field: D.closed, period: 'month' },
        thenBy: { field: D.stage },
        measures: [{ fn: 'sum', field: D.amount }],
      },
    ]);
    expect(reportChart.needs?.(parse(), SCOPE, env)?.[0]).not.toHaveProperty('thenBy');
  });

  it('sends the range through rangeFilter, and reads nothing for a hidden range field', () => {
    const [need] = reportChart.needs?.(
      parse({ range: { fieldId: D.closed, fromVar: 'from', toVar: 'to' } }),
      SCOPE,
      env,
    ) ?? [{}];
    expect(need).toMatchObject({ filter: { root: { op: 'and' } } });
    expect(
      reportChart.needs?.(
        parse({ range: { fieldId: D.margin, fromVar: 'from', toVar: 'to' } }),
        SCOPE,
        env,
      ),
    ).toEqual([]);
  });

  it('collects through the walk exactly the need the print asks for', () => {
    const s = parse({ seriesBy: { field: D.owner } });
    const collected = collectNeeds(node('report.chart', s), reportWalk());
    const c = ctxOf([]);
    reportChart.print(s, c, {});
    expect(c.calls.totals).toEqual(collected);
    expect(collected).toHaveLength(1);
    expect(collected[0]).toMatchObject({ report: true });
  });
});

describe('report.chart print', () => {
  it('prints an svg node with the chart, alt text and the size of heightPx', () => {
    const { svg } = printed(parse({ heightPx: 192 }), ctxOf(stages));
    expect(svg?.kind).toBe('svg');
    expect(svg?.alt).toBe('Count by Stage');
    expect(svg?.widthMm).toBeCloseTo(169.3, 1);
    expect(svg?.heightMm).toBeCloseTo(50.8, 1);
    expect(texts(svg?.node as SvgNode)).toEqual(expect.arrayContaining(['Open', 'Won', 'Lost']));
  });

  it('names the series in the alt text and draws one series per second key', () => {
    const groups: PrintTotalsGroup[] = [
      { key: OPEN, key2: 'u1', values: [2] },
      { key: OPEN, key2: 'u2', values: [1] },
      { key: WON, key2: 'u2', values: [4] },
    ];
    const c = ctxOf(groups, { people: { u1: 'Ann Smith', u2: 'Bo Li' } });
    const { svg } = printed(parse({ seriesBy: { field: D.owner }, kind: 'stackedBar' }), c);
    expect(svg?.alt).toBe('Count by Stage and Owner');
    expect(texts(svg?.node as SvgNode)).toEqual(expect.arrayContaining(['Ann Smith', 'Bo Li']));
    const sheet = sheetOf(parse({ seriesBy: { field: D.owner } }), c);
    expect(sheet.columns.map((x) => x.title)).toEqual(['Stage', 'Ann Smith', 'Bo Li']);
    expect(sheet.rows).toEqual([
      ['Open', 2, 1],
      ['Won', null, 4],
    ]);
  });

  it('a pie by series names the one it draws; the sheet has them all', () => {
    const groups: PrintTotalsGroup[] = [
      { key: OPEN, key2: 'u1', values: [2] },
      { key: OPEN, key2: 'u2', values: [1] },
      { key: WON, key2: 'u1', values: [4] },
    ];
    const c = ctxOf(groups, { people: { u1: 'Ann Smith', u2: 'Bo Li' } });
    const asked = parse({ seriesBy: { field: D.owner }, kind: 'pie' });
    const { doc, svg } = printed(asked, c);
    expect(doc.children).toEqual([svg, { kind: 'text', text: 'Owner: Ann Smith', style: 'muted' }]);
    expect(sheetOf(asked, c).columns.map((x) => x.title)).toEqual(['Stage', 'Ann Smith', 'Bo Li']);
    // Nothing is left out of any other chart, nor of a pie without series.
    for (const more of [{ seriesBy: { field: D.owner }, kind: 'bar' }, { kind: 'pie' }]) {
      const { children } = printed(parse(more), c).doc;
      expect(children.map((n) => n.kind)).toEqual(['svg']);
    }
  });

  it('mirrors the drawing for a RTL context', () => {
    const ltr = ctxOf(stages);
    const rtl = ctxOf(stages);
    rtl.dir = 'rtl';
    const a = printed(parse(), ltr).svg;
    const b = printed(parse(), rtl).svg;
    expect(a && b).toBeTruthy();
    expect(svgToString(b?.node as SvgNode)).not.toBe(svgToString(a?.node as SvgNode));
    // The same drawing again is the same text: the mirroring is the only difference.
    expect(svgToString(printed(parse(), ctxOf(stages)).svg?.node as SvgNode)).toBe(
      svgToString(a?.node as SvgNode),
    );
  });

  it('draws at most 50 categories', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ key: `2026-01-${i}`, values: [i] }));
    const c = ctxOf(many);
    const { svg } = printed(parse({ groupBy: { field: D.name } }), c);
    expect(svg).toBeDefined();
    const rows = sheetOf(parse({ groupBy: { field: D.name } }), c).rows;
    expect(rows).toHaveLength(50);
    expect(rows[49]?.[1]).toBe(49);
  });

  it('draws at most 8 series: the seventh and later add up in "Other"', () => {
    const groups: PrintTotalsGroup[] = [];
    for (const cat of [OPEN, WON]) {
      for (let i = 0; i < 10; i++) groups.push({ key: cat, key2: `s${i}`, values: [i + 1] });
    }
    groups.push({ key: LOST, key2: 's9', values: [100] });
    const c = ctxOf(groups);
    const s = parse({ seriesBy: { field: D.name } });
    expect(printed(s, c).svg).toBeDefined();
    const sheet = sheetOf(s, c);
    expect(sheet.columns).toHaveLength(9);
    expect(sheet.columns.map((x) => x.title).slice(-2)).toEqual(['s6', 'Other']);
    // series 8, 9 and 10 hold 8, 9 and 10 for each of the first two categories
    expect(sheet.rows[0]).toEqual(['Open', 1, 2, 3, 4, 5, 6, 7, 27]);
    expect(sheet.rows[2]).toEqual(['Lost', null, null, null, null, null, null, null, 100]);
  });

  it('leaves "Other" empty for an average', () => {
    const groups: PrintTotalsGroup[] = Array.from({ length: 9 }, (_, i) => ({
      key: OPEN,
      key2: `s${i}`,
      values: [i + 1],
    }));
    const sheet = sheetOf(
      parse({ seriesBy: { field: D.name }, measure: { fn: 'avg', field: D.qty } }),
      ctxOf(groups),
    );
    expect(sheet.rows[0]?.[8]).toBeNull();
  });

  it('charts the amounts of the first currency in code order, labelled as money', () => {
    const groups: PrintTotalsGroup[] = [
      { key: OPEN, values: [[...eur(150000), { currency: 'CAD', amount: 700 }]] },
      { key: WON, values: [eur(250000)] },
      { key: LOST, values: [[{ currency: 'CAD', amount: 300 }]] },
    ];
    const s = parse({ measure: { fn: 'sum', field: D.amount } });
    const c = ctxOf(groups);
    const { svg } = printed(s, c);
    const labels = texts(svg?.node as SvgNode).join('|');
    expect(labels).toContain('CA$');
    expect(labels).not.toContain('€');
    expect(sheetOf(s, c).rows).toEqual([
      ['Open', { money: 700, currency: 'CAD', digits: 2 }],
      ['Won', null],
      ['Lost', { money: 300, currency: 'CAD', digits: 2 }],
    ]);
  });

  it('gives a hidden measure no values and a refused total no chart', () => {
    const hidden = parse({ measure: { fn: 'sum', field: D.margin } });
    expect(sheetOf(hidden, ctxOf([{ key: OPEN, values: [null] }])).rows).toEqual([['Open', null]]);
    const titled = parse({ title: { en: 'Deals' } });
    const refused = printed(titled, ctxOf(null));
    expect(refused.svg).toBeUndefined();
    expect(refused.doc.children).toEqual([{ kind: 'text', text: 'Deals', style: 'heading' }]);
    expect(sheetOf(titled, ctxOf(null)).rows).toEqual([]);
  });

  it('prints the "as of" line', () => {
    const c = reportCtx({
      totals: () => ({ groups: stages, truncated: false, computedAt: '2026-03-05T09:30:00.000Z' }),
    });
    const { doc } = printed(parse(), c);
    expect(doc.children.at(-1)).toMatchObject({ kind: 'text', style: 'muted' });
  });
});

describe('report.chart sheet', () => {
  it('is the numbers, named by the title or "Chart"', () => {
    const c = ctxOf(stages);
    const sheet = sheetOf(parse(), c);
    expect(sheet.name).toBe('Chart');
    expect(sheet.columns.map((x) => x.title)).toEqual(['Stage', 'Count']);
    expect(sheet.rows).toEqual([
      ['Open', 3],
      ['Won', 5],
      ['Lost', 1],
    ]);
    expect(sheetOf(parse({ title: { en: 'Deals' } }), c).name).toBe('Deals');
  });
});

describe('report.chart: the time of a stored figure', () => {
  const at = (computedAt?: string) =>
    reportCtx({
      totals: () => ({
        groups: stages,
        truncated: false,
        ...(computedAt === undefined ? {} : { computedAt }),
      }),
    });

  it('as-of-sheet: ends the sheet with the time of its one result', () => {
    const c = at('2026-03-05T09:30:00.000Z');
    expect(sheetOf(parse(), c).rows.at(-1)).toEqual(['Figures as of Mar 5, 2026, 10:30 AM', null]);
    expect(printed(parse(), c).doc.children.at(-1)).toEqual({
      kind: 'text',
      text: 'Figures as of Mar 5, 2026, 10:30 AM',
      style: 'muted',
    });
  });

  it('as-of-none: without computedAt the document and the sheet have no line and no row', () => {
    expect(printed(parse(), at()).doc.children.map((n) => n.kind)).toEqual(['svg']);
    expect(sheetOf(parse(), at()).rows).toEqual([
      ['Open', 3],
      ['Won', 5],
      ['Lost', 1],
    ]);
  });
});
