// Rtl (design part 10, 10.3, TF14): `report.chart` printed for an rtl context
// mirrors the drawing and keeps its title; tables and key-value lists use only `start` and `end`
// alignment; numbers and dates follow the language of the context.
import { describe, expect, it } from 'vitest';
import type { DocNode, SvgNode } from '../../src/model.ts';
import { reportChart } from '../../src/report/chart.ts';
import { reportList } from '../../src/report/list.ts';
import { reportParams } from '../../src/report/params.ts';
import { reportPivot } from '../../src/report/pivot.ts';
import { reportTable } from '../../src/report/table.ts';
import type { PrintTotalsGroup } from '../../src/walk.ts';
import { D, DEAL, LOST, OPEN, reportCtx, WON } from './fixtures.ts';

const stages: PrintTotalsGroup[] = [
  { key: OPEN, values: [3] },
  { key: WON, values: [1234] },
  { key: LOST, values: [1] },
];
const ctxOf = (dir: 'ltr' | 'rtl', lang = 'en') => {
  const c = reportCtx({ lang, totals: () => ({ groups: stages, truncated: false }) });
  c.dir = dir;
  return c;
};

const find = (node: SvgNode, tag: SvgNode['tag']): SvgNode[] => [
  ...(node.tag === tag ? [node] : []),
  ...(node.children ?? []).flatMap((c) => find(c, tag)),
];

function chartOf(dir: 'ltr' | 'rtl'): SvgNode {
  const s = reportChart.settings.parse({
    typeId: DEAL,
    groupBy: { field: D.stage },
    measure: { fn: 'count' },
    kind: 'bar',
  });
  const doc = reportChart.print(s, ctxOf(dir), {}) as DocNode & { kind: 'stack' };
  const svg = doc.children.find((n) => n.kind === 'svg') as DocNode & { kind: 'svg' };
  expect(svg).toBeDefined();
  return svg.node;
}

/** The bars of a chart, in the order of their categories. */
const bars = (node: SvgNode) => find(node, 'rect').filter((r) => 'fill' in r.attrs);

describe('rtl reports', () => {
  it('draws the first category at the end side of an rtl chart', () => {
    const ltr = bars(chartOf('ltr'));
    const rtl = bars(chartOf('rtl'));
    expect(ltr).toHaveLength(3);
    expect(rtl).toHaveLength(3);
    const x = (r: SvgNode | undefined) => Number(r?.attrs.x);
    expect(x(ltr[0])).toBeLessThan(x(ltr[2]));
    expect(x(rtl[0])).toBeGreaterThan(x(rtl[2]));
  });

  it('keeps the title of the drawing', () => {
    for (const dir of ['ltr', 'rtl'] as const) {
      const titles = find(chartOf(dir), 'title').filter((t) => (t.text ?? '') !== '');
      expect(titles.length).toBeGreaterThan(0);
    }
  });

  it('aligns tables, pivots and lists with start and end only, and key values by none or those', () => {
    const c = ctxOf('rtl', 'ar');
    const docs: (DocNode | null)[] = [
      reportTable.print(
        reportTable.settings.parse({
          typeId: DEAL,
          groupBy: { field: D.stage },
          measures: [{ key: 'n', fn: 'count' }],
        }),
        c,
        {},
      ),
      reportPivot.print(
        reportPivot.settings.parse({
          typeId: DEAL,
          rows: { field: D.stage },
          columns: { field: D.company },
          measure: { fn: 'count' },
        }),
        c,
        {},
      ),
      reportList.print(reportList.settings.parse({ typeId: DEAL, columns: [D.name] }), c, {}),
      reportParams.print(
        reportParams.settings.parse({ items: [{ kind: 'text', var: 'q', label: { en: 'Q' } }] }),
        c,
        {},
      ),
    ];
    const seen: string[] = [];
    const visit = (n: DocNode) => {
      const node = n as DocNode & { align?: unknown; children?: DocNode[] };
      const aligns = Array.isArray(node.align) ? node.align : node.align ? [node.align] : [];
      for (const a of aligns) seen.push(String(a));
      for (const child of node.children ?? []) visit(child);
    };
    for (const d of docs) if (d) visit(d);
    expect(seen.length).toBeGreaterThan(0);
    for (const a of seen) expect(['start', 'end']).toContain(a);
  });

  it('formats numbers and dates in the language of the context', () => {
    const settings = reportTable.settings.parse({
      typeId: DEAL,
      groupBy: { field: D.stage },
      measures: [{ key: 'n', fn: 'count' }],
    });
    const cellsOf = (lang: string) => {
      const doc = reportTable.print(settings, ctxOf('rtl', lang), {}) as DocNode & {
        kind: 'stack';
      };
      const table = doc.children.find((n) => n.kind === 'table') as DocNode & { kind: 'table' };
      return table.rows.map((r) => r[r.length - 1]);
    };
    const en = cellsOf('en');
    const de = cellsOf('de');
    expect(en).toContain(new Intl.NumberFormat('en').format(1234));
    expect(de).toContain(new Intl.NumberFormat('de').format(1234));
    expect(de).not.toEqual(en);
  });

  it('writes the periods of dates in the language of the context', () => {
    const settings = reportTable.settings.parse({
      typeId: DEAL,
      groupBy: { field: D.closed, period: 'month' },
      measures: [{ key: 'n', fn: 'count' }],
    });
    const keysOf = (lang: string) => {
      const c = reportCtx({
        lang,
        totals: () => ({ groups: [{ key: '2026-03-01', values: [2] }], truncated: false }),
      });
      c.dir = 'rtl';
      const doc = reportTable.print(settings, c, {}) as DocNode & { kind: 'stack' };
      const table = doc.children.find((n) => n.kind === 'table') as DocNode & { kind: 'table' };
      return table.rows.map((r) => r[0]);
    };
    const month = (lang: string) =>
      new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'long', timeZone: 'UTC' }).format(
        new Date('2026-03-01T00:00:00Z'),
      );
    expect(keysOf('en')).toEqual([month('en')]);
    expect(keysOf('de')).toEqual([month('de')]);
    expect(month('de')).not.toBe(month('en'));
  });
});
