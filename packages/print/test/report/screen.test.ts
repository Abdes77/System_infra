// The paper form of three screen blocks (`packages/print/src/report/screen.ts`): `screen.figure`,
// one number through one exact totals need, `screen.chart`, a chart with a drawing for each currency,
// and `screen.text`, a text read as Markdown or printed as it stands. None is a report block: a stored report page does not know them.
import type { Expr } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import { buildDocument } from '../../src/html/index.ts';
import { DEFAULT_PAPER, type DocNode, type SvgNode } from '../../src/model.ts';
import {
  registerScreenBlocks,
  reportChart,
  reportDefs,
  type ScreenChartSettings,
  type ScreenFigureSettings,
  type ScreenTextSettings,
  screenChart,
  screenDefs,
  screenFigure,
  screenText,
} from '../../src/report/index.ts';
import { reportBlockSettings } from '../../src/report/settings/index.ts';
import {
  buildTree,
  collectNeeds,
  type PrintTotalsGroup,
  type PrintTotalsResult,
} from '../../src/walk.ts';
import type { FakeOptions } from '../blocks/fake-ctx.ts';
import { D, DEAL, LOST, node, OPEN, reportCtx, reportWalk, WON } from './fixtures.ts';

const own: Expr = { v: 1, root: { op: 'eq', left: { field: D.won }, right: { value: true } } };

const figure = (more: object = {}): ScreenFigureSettings =>
  screenFigure.settings.parse({ typeId: DEAL, measure: { fn: 'count' }, ...more });
const answer =
  (value: unknown, more: Partial<PrintTotalsResult> = {}) =>
  (): PrintTotalsResult => ({
    groups: [{ key: null, values: [value as never] }],
    truncated: false,
    ...more,
  });

/** The rows of the one `keyValues` the figure prints. */
function rowsOf(settings: ScreenFigureSettings, options: FakeOptions) {
  const doc = screenFigure.print(settings, reportCtx(options), {}) as DocNode & { kind: 'stack' };
  const kv = doc.children.filter((n) => n.kind === 'keyValues');
  expect(kv).toHaveLength(1);
  return (kv[0] as DocNode & { kind: 'keyValues' }).rows;
}

const sumOf = (field: string, more: object = {}) =>
  figure({ measure: { fn: 'sum', field }, ...more });

/** A walk that knows the screen's three blocks besides the report blocks. */
function screenWalk() {
  const walk = reportWalk();
  registerScreenBlocks(walk.registry);
  return walk;
}

describe('screen.figure', () => {
  it('prints a count as one strong row, 0 as 0', () => {
    expect(rowsOf(figure(), { totals: answer(1500) })).toEqual([
      { label: 'Count', value: '1,500', strong: true },
    ]);
    expect(rowsOf(figure(), { totals: answer(0) })[0]?.value).toBe('0');
  });

  it('prints a sum and an average, the average to two decimals', () => {
    expect(rowsOf(sumOf(D.qty), { totals: answer(42) })).toEqual([
      { label: 'Sum of Quantity', value: '42', strong: true },
    ]);
    const avg = figure({ measure: { fn: 'avg', field: D.qty } });
    expect(rowsOf(avg, { totals: answer(2.3333333) })).toEqual([
      { label: 'Average of Quantity', value: '2.33', strong: true },
    ]);
  });

  it('prints money one line for each currency, compact or not', () => {
    const money = [
      { currency: 'EUR', amount: 150000 },
      { currency: 'USD', amount: 500 },
    ];
    for (const format of ['standard', 'compact'] as const) {
      const [row] = rowsOf(sumOf(D.amount, { format }), { totals: answer(money) });
      expect(row?.value, format).toBe('€1,500.00\n$5.00');
    }
  });

  it('prints a hidden measure empty, even when a value came back', () => {
    for (const format of ['standard', 'compact'] as const) {
      const [row] = rowsOf(sumOf(D.margin, { format }), { totals: answer(987654) });
      expect(row?.value, format).toBe('');
    }
  });

  it('prints the empty text for a refused or an empty total, never 0', () => {
    for (const format of ['standard', 'compact'] as const) {
      const none: [string, FakeOptions['totals']][] = [
        ['refused', () => null],
        ['no group', () => ({ groups: [], truncated: false })],
        ['no value', answer(null)],
        ['no money', answer([])],
      ];
      for (const [name, totals] of none) {
        expect(rowsOf(figure({ format }), { totals })[0]?.value, `${format} ${name}`).toBe('—');
      }
    }
  });

  it('writes numbers compactly in the language of the context', () => {
    const s = figure({ format: 'compact' });
    expect(rowsOf(s, { totals: answer(1500) })[0]?.value).toBe('1.5K');
    expect(rowsOf(s, { totals: answer(2_500_000), lang: 'nl' })[0]?.value).toBe(
      new Intl.NumberFormat('nl', { notation: 'compact' }).format(2_500_000),
    );
    expect(rowsOf(s, { totals: answer(1500), lang: 'not a tag' })[0]?.value).toBe('1.5K');
    // An average is cut to two decimals first, as `report.compare` does.
    const avg = figure({ measure: { fn: 'avg', field: D.qty }, format: 'compact' });
    expect(rowsOf(avg, { totals: answer(2.345) })[0]?.value).toBe('2.4');
  });

  it('uses the label of the settings in another language', () => {
    const s = figure({ label: { en: 'Won deals', nl: 'Gewonnen deals' } });
    expect(rowsOf(s, { totals: answer(1), lang: 'nl' })[0]?.label).toBe('Gewonnen deals');
    expect(rowsOf(s, { totals: answer(1), lang: 'fr' })[0]?.label).toBe('Won deals');
  });

  it('asks one totals need with report: true, the one its print reads', () => {
    const s = sumOf(D.amount, { filter: own });
    const needs = collectNeeds(node('screen.figure', s), screenWalk());
    expect(needs).toEqual([
      {
        source: 'records',
        kind: 'totals',
        report: true,
        typeId: DEAL,
        filter: own,
        measures: [{ fn: 'sum', field: D.amount }],
      },
    ]);
    const ctx = reportCtx({ totals: answer(1) });
    screenFigure.print(s, ctx, {});
    expect(ctx.calls.totals).toEqual(needs);
  });

  it('says the time of a total that was computed earlier', () => {
    const totals = answer(1, { computedAt: '2026-03-05T09:30:00.000Z' });
    const doc = screenFigure.print(figure(), reportCtx({ totals }), {});
    expect((doc as DocNode & { kind: 'stack' }).children.at(-1)).toMatchObject({ style: 'muted' });
  });

  it('refuses a sum without a field and an unknown format', () => {
    const ok = (more: object) =>
      screenFigure.settings.safeParse({ typeId: DEAL, measure: { fn: 'count' }, ...more }).success;
    expect(ok({})).toBe(true);
    expect(ok({ measure: { fn: 'sum' } })).toBe(false);
    expect(ok({ format: 'long' })).toBe(false);
    expect(ok({ typeId: 'deal' })).toBe(false);
  });
});

const chart = (more: object = {}): ScreenChartSettings =>
  screenChart.settings.parse({
    typeId: DEAL,
    groupBy: { field: D.stage },
    measure: { fn: 'sum', field: D.amount },
    kind: 'bar',
    ...more,
  });
const money = (amounts: Record<string, number>) =>
  Object.entries(amounts).map(([currency, amount]) => ({ currency, amount }));
const group = (key: string, amounts: Record<string, number>): PrintTotalsGroup => ({
  key,
  values: [money(amounts)],
});
/** `count` groups of a text field, each with an amount in `currency`. */
const many = (count: number, currency = 'EUR', prefix = 'g'): PrintTotalsGroup[] =>
  Array.from({ length: count }, (_, i) => group(`${prefix}${i}`, { [currency]: (i + 1) * 100 }));
const answers = (groups: PrintTotalsGroup[] | null, more: Partial<PrintTotalsResult> = {}) => ({
  totals: () => (groups ? { groups, truncated: false, ...more } : null),
});
const BY_NAME = { groupBy: { field: D.name } };

type Svg = DocNode & { kind: 'svg' };
/** What a chart prints, a drawing as `<svg>`. */
function chartOf(settings: ScreenChartSettings, options: FakeOptions) {
  const { children } = screenChart.print(settings, reportCtx(options), {}) as DocNode & {
    kind: 'stack';
  };
  return {
    children,
    lines: children.map((n) => (n.kind === 'text' ? n.text : `<${n.kind}>`)),
    svgs: children.filter((n): n is Svg => n.kind === 'svg'),
  };
}
const inside = (n: SvgNode, tag: string): SvgNode[] => [
  ...(n.tag === tag ? [n] : []),
  ...(n.children ?? []).flatMap((c) => inside(c, tag)),
];
/** What each mark of a drawing says of itself: `<series>, <category>: <value>`, without the series. */
const marks = (svg: Svg | undefined): string[] =>
  (svg ? inside(svg.node, 'title') : [])
    .map((t) => t.text ?? '')
    .filter((t) => t.includes(': '))
    .map((t) => t.slice(t.indexOf(', ') + 2));
/** The names of the categories below an axis. */
const names = (svg: Svg | undefined): string[] =>
  (svg ? inside(svg.node, 'text') : [])
    .filter((t) => t.attrs['text-anchor'] === 'middle')
    .map((t) => t.text ?? '');

describe('screen.chart', () => {
  const two = [
    group(OPEN, { USD: 700, EUR: 150000 }),
    group(WON, { EUR: 250000 }),
    group(LOST, { USD: 300 }),
  ];

  it('draws one currency, a count and an average as report.chart draws them', () => {
    const totals = [
      {
        groups: [group(OPEN, { EUR: 5 }), group(WON, {})],
        measure: { fn: 'sum', field: D.amount },
      },
      { groups: [{ key: OPEN, values: [3] }], measure: { fn: 'count' } },
      { groups: [{ key: OPEN, values: [2.345] }], measure: { fn: 'avg', field: D.qty } },
      { groups: [], measure: { fn: 'count' } },
    ];
    for (const { groups, measure } of totals) {
      for (const kind of ['bar', 'line', 'pie']) {
        for (const dir of ['ltr', 'rtl'] as const) {
          const s = chart({ measure, kind, title: { en: 'Deals' } });
          const computedAt = '2026-03-05T09:30:00.000Z';
          const ctx = { ...reportCtx(answers(groups, { computedAt })), dir };
          expect(screenChart.print(s, ctx, {})).toEqual(reportChart.print(s, ctx, {}));
        }
      }
    }
  });

  it('draws two currencies apart, in code order, each named and with its own amounts', () => {
    const { lines, svgs } = chartOf(chart({ title: { en: 'By stage' } }), answers(two));
    expect(lines).toEqual(['By stage (EUR)', '<svg>', 'By stage (USD)', '<svg>']);
    expect(marks(svgs[0])).toEqual(['Open: €1,500.00', 'Won: €2,500.00']);
    expect(marks(svgs[1])).toEqual(['Open: $7.00', 'Lost: $3.00']);
    // Each axis goes to its own highest amount.
    const axis = (svg?: Svg) => inside(svg?.node as SvgNode, 'text').map((t) => t.text);
    expect(axis(svgs[0])).toContain('€2,500.00');
    expect(axis(svgs[0]).join()).not.toContain('$');
    expect(axis(svgs[1])).toContain('$8.00');
    expect(axis(svgs[1]).join()).not.toContain('€');
    expect(svgs.map((s) => s.alt)).toEqual(['Sum of Amount by Stage', 'Sum of Amount by Stage']);
  });

  it('names the currency alone without a title, and the time once at the end', () => {
    const { lines } = chartOf(chart(), answers(two, { computedAt: '2026-03-05T09:30:00.000Z' }));
    expect(lines.slice(0, 4)).toEqual(['EUR', '<svg>', 'USD', '<svg>']);
    expect(lines).toHaveLength(5);
    expect(lines[4]).toMatch(/^As of /);
  });

  it('gives each currency its pie', () => {
    const { lines, svgs } = chartOf(chart({ kind: 'pie', title: { en: 'Pie' } }), answers(two));
    expect(lines).toEqual(['Pie (EUR)', '<svg>', 'Pie (USD)', '<svg>']);
    const said = svgs.map((s) => JSON.stringify(s.node));
    expect(said[0]).toContain('€2,500.00');
    expect(said[0]).not.toContain('$');
    expect(said[1]).toContain('$7.00');
    expect(said[1]).not.toContain('€');
  });

  it('draws four currencies and names the others in one line', () => {
    const five = { USD: 5, JPY: 4, GBP: 3, EUR: 2, CAD: 1 };
    const { lines, children } = chartOf(
      chart({ title: { en: 'T' } }),
      answers([group(OPEN, five)]),
    );
    expect(lines).toEqual([
      ...['T (CAD)', '<svg>', 'T (EUR)', '<svg>', 'T (GBP)', '<svg>', 'T (JPY)', '<svg>'],
      'Amounts in other currencies are not drawn: USD',
    ]);
    expect(children.at(-1)).toMatchObject({ style: 'muted' });
    const { USD: _, ...four } = five;
    expect(chartOf(chart(), answers([group(OPEN, four)])).lines).toHaveLength(8);
  });

  it('says when groups are missing: not for 50, for 51 their number, for a cut answer more', () => {
    const lines = (count: number, more: Partial<PrintTotalsResult> = {}) =>
      chartOf(chart(BY_NAME), answers(many(count), more)).lines;
    expect(lines(50)).toEqual(['<svg>']);
    expect(lines(51)).toEqual(['<svg>', 'First 50 of 51 groups']);
    expect(lines(1000, { truncated: true })).toEqual([
      '<svg>',
      'First 50 of more than 1,000 groups',
    ]);
    const { children, svgs } = chartOf(chart(BY_NAME), answers(many(51)));
    expect(children.at(-1)).toMatchObject({ style: 'muted' });
    expect(marks(svgs[0])).toHaveLength(50);
    // A count too.
    const counted = many(51).map((g) => ({ ...g, values: [1] }));
    const count = chart({ ...BY_NAME, measure: { fn: 'count' } });
    expect(chartOf(count, answers(counted)).lines).toEqual(['<svg>', 'First 50 of 51 groups']);
  });

  it('keeps a group without an amount in the currency as a gap', () => {
    const { svgs } = chartOf(chart({ kind: 'line' }), answers(two));
    expect(names(svgs[0])).toEqual(['Open', 'Won', 'Lost']);
    expect(names(svgs[1])).toEqual(['Open', 'Won', 'Lost']);
    expect(marks(svgs[0])).toEqual(['Open: €1,500.00', 'Won: €2,500.00']);
    // The line of the dollars is broken at "Won": two dots and nothing between them.
    expect(marks(svgs[1])).toEqual(['Open: $7.00', 'Lost: $3.00']);
    expect(inside(svgs[1]?.node as SvgNode, 'polyline')).toEqual([]);
  });

  it('passes over such a group when there are more than 50', () => {
    const groups = [...many(5, 'USD', 'u'), ...many(48)];
    const { lines, svgs } = chartOf(chart(BY_NAME), answers(groups));
    expect(lines).toEqual(['EUR', '<svg>', 'USD', '<svg>']);
    expect(names(svgs[0])).toHaveLength(48);
    expect(marks(svgs[0])).toHaveLength(48);
    expect(marks(svgs[1]).at(-1)).toBe('u4: $5.00');
    // The number in the line is of the groups with an amount in that currency.
    const more = chartOf(chart(BY_NAME), answers([...many(5, 'USD', 'u'), ...many(60)]));
    expect(more.lines).toEqual(['EUR', '<svg>', 'First 50 of 60 groups', 'USD', '<svg>']);
  });

  it('says of a cut answer that groups may be missing where fewer than 50 are left', () => {
    const groups = [...many(5, 'USD', 'u'), ...many(995)];
    const { lines } = chartOf(chart(BY_NAME), answers(groups, { truncated: true }));
    expect(lines).toEqual([
      ...['EUR', '<svg>', 'First 50 of more than 995 groups'],
      ...['USD', '<svg>', 'There may be more groups than the chart shows'],
    ]);
  });

  it('draws a count once and names no currency', () => {
    const groups = [
      { key: OPEN, values: [3] },
      { key: WON, values: [0] },
    ];
    const s = chart({ measure: { fn: 'count' }, title: { en: 'Deals' } });
    const { lines, svgs } = chartOf(s, answers(groups));
    expect(lines).toEqual(['Deals', '<svg>']);
    expect(marks(svgs[0])).toEqual(['Open: 3', 'Won: 0']);
  });

  it('gives a hidden measure no value and no currency, and a refused total no drawing', () => {
    const hidden = chart({ measure: { fn: 'sum', field: D.margin }, title: { en: 'Margin' } });
    const { lines, svgs, children } = chartOf(hidden, answers(two));
    expect(lines).toEqual(['Margin', '<svg>']);
    expect(marks(svgs[0])).toEqual([]);
    expect(JSON.stringify(children)).not.toMatch(/EUR|USD|€|\$|1,500|150000/);
    expect(chartOf(hidden, answers(null)).lines).toEqual(['Margin']);
  });

  it('asks one totals need, the one its print reads', () => {
    const s = chart({ groupBy: { field: D.closed, period: 'month' }, filter: own });
    const needs = collectNeeds(node('screen.chart', s), screenWalk());
    expect(needs).toEqual([
      {
        source: 'records',
        kind: 'totals',
        report: true,
        typeId: DEAL,
        filter: own,
        groupBy: { field: D.closed, period: 'month' },
        measures: [{ fn: 'sum', field: D.amount }],
      },
    ]);
    const ctx = reportCtx(answers(two));
    screenChart.print(s, ctx, {});
    expect(ctx.calls.totals).toEqual(needs);
  });

  it('knows no second grouping, range or height, and bar, line and pie only', () => {
    const extra = {
      seriesBy: { field: D.owner },
      range: { fieldId: D.closed, fromVar: 'from', toVar: 'to' },
      heightPx: 200,
    };
    expect(chart(extra)).toEqual(chart());
    expect(collectNeeds(node('screen.chart', { ...chart(), ...extra }), screenWalk())).toEqual(
      collectNeeds(node('screen.chart', chart()), screenWalk()),
    );
    const ok = (more: object) => screenChart.settings.safeParse({ ...chart(), ...more }).success;
    for (const kind of ['bar', 'line', 'pie']) expect(ok({ kind }), kind).toBe(true);
    expect(ok({ kind: 'stackedBar' })).toBe(false);
    expect(ok({ measure: { fn: 'sum' } })).toBe(false);
    expect(ok({ filter: 'all' })).toBe(false);
  });
});

const text = (value: string | Record<string, string>, style?: string): ScreenTextSettings =>
  screenText.settings.parse({
    text: typeof value === 'string' ? { en: value } : value,
    ...(style ? { style } : {}),
  });
const printed = (s: ScreenTextSettings, lang = 'en') =>
  screenText.print(s, reportCtx({ lang }), {});
/** The nodes a Markdown text prints. */
const nodes = (value: string) => (printed(text(value)) as DocNode & { kind: 'stack' }).children;
const html = (body: DocNode, lang = 'en') =>
  buildDocument({ body, paper: DEFAULT_PAPER, lang, title: 'T' }).html;

describe('screen.text', () => {
  it('prints a heading of each level and a paragraph', () => {
    expect(nodes('# One\n\nA first line\nand a second.\n\n### Three')).toEqual([
      { kind: 'text', text: 'One', style: 'heading' },
      { kind: 'text', text: 'A first line and a second.' },
      { kind: 'text', text: 'Three', style: 'heading' },
    ]);
  });

  it('prints a list as one text for each item, with a bullet or its number', () => {
    expect(nodes('- Apples\n* Pears\n\nThen\n\n1. First\n2. Second')).toEqual([
      { kind: 'text', text: '• Apples' },
      { kind: 'text', text: '• Pears' },
      { kind: 'text', text: 'Then' },
      { kind: 'text', text: '1. First' },
      { kind: 'text', text: '2. Second' },
    ]);
  });

  it('prints bold, italic, code and a link as their words, without the address', () => {
    const doc = nodes(
      'A **bold** and *slanted* `code`, see [the **big** page](https://example.com/secret).',
    );
    expect(doc).toEqual([{ kind: 'text', text: 'A bold and slanted code, see the big page.' }]);
    expect(JSON.stringify(nodes('- [Mail](mailto:a@example.com)'))).not.toContain('example.com');
  });

  it('prints no image: only the words of one', () => {
    const doc = nodes('![A cat](https://example.com/cat.png)');
    expect(doc.map((n) => n.kind)).toEqual(['text']);
    expect(JSON.stringify(doc)).not.toContain('example.com');
  });

  it('leaves {= 1 } as typed and asks for no data', () => {
    for (const style of ['markdown', 'heading', 'muted']) {
      const s = text('Total {= 1 } and {= amount * 2 }', style);
      expect(JSON.stringify(printed(s)), style).toContain('Total {= 1 } and {= amount * 2 }');
      expect(collectNeeds(node('screen.text', s), screenWalk())).toEqual([]);
    }
  });

  it('prints HTML as text, escaped in the document', () => {
    const source = '<img src=x onerror="alert(1)"> <b>no</b>';
    expect(nodes(source)).toEqual([{ kind: 'text', text: source }]);
    for (const style of ['markdown', 'heading', 'muted']) {
      const page = html(printed(text(source, style)) as DocNode);
      expect(page, style).not.toContain('<img');
      expect(page, style).not.toContain('<b>');
      expect(page, style).toContain('&lt;b&gt;no&lt;/b&gt;');
    }
  });

  it('prints nothing for an empty text', () => {
    for (const style of [undefined, 'heading', 'muted']) {
      expect(printed(text('', style))).toBeNull();
      expect(printed(text(' \n ', style))).toBeNull();
    }
    expect(printed(text({ en: 'English', nl: '' }), 'nl')).toBeNull();
    const { tree } = buildTree(node('screen.text', text('')), screenWalk(), reportCtx());
    expect(tree).toEqual({ kind: 'stack', children: [] });
  });

  it('prints heading and muted as one node with the text as it is', () => {
    const source = '# Not a **heading**\n- nor a list';
    expect(printed(text(source, 'heading'))).toEqual({
      kind: 'text',
      text: source,
      style: 'heading',
    });
    expect(printed(text(source, 'muted'))).toEqual({ kind: 'text', text: source, style: 'muted' });
  });

  it('prints a right to left text in its own language and direction', () => {
    const s = text({ en: '- Hello', ar: '# مرحبا\n\n- تفاح **أحمر**' });
    const doc = printed(s, 'ar') as DocNode & { kind: 'stack' };
    expect(doc.children).toEqual([
      { kind: 'text', text: 'مرحبا', style: 'heading' },
      { kind: 'text', text: '• تفاح أحمر' },
    ]);
    const page = html(doc, 'ar');
    expect(page).toContain('dir="rtl"');
    expect(page).toContain('• تفاح أحمر');
  });

  it('takes 20,000 characters in each language and not one more', () => {
    const ok = (t: Record<string, string>) => screenText.settings.safeParse({ text: t }).success;
    expect(ok({ en: 'a'.repeat(20_000), nl: '😀'.repeat(20_000) })).toBe(true);
    expect(ok({ en: 'a', nl: 'a'.repeat(20_001) })).toBe(false);
    expect(ok({ 'not a tag': 'a' })).toBe(false);
    expect(screenText.settings.safeParse({ text: { en: 'a' }, style: 'title' }).success).toBe(
      false,
    );
  });
});

describe('the three screen definitions', () => {
  it('are version 1 of reports.pages, migrated by parsing, and no report blocks', () => {
    expect(screenDefs.map((d) => [d.type, d.version, d.feature])).toEqual([
      ['screen.figure', 1, 'reports.pages'],
      ['screen.chart', 1, 'reports.pages'],
      ['screen.text', 1, 'reports.pages'],
    ]);
    expect(screenFigure.migrate(figure(), 1)).toEqual(figure());
    expect(screenChart.migrate(chart(), 1)).toEqual(chart());
    expect(screenText.migrate(text('a'), 1)).toEqual(text('a'));
    const offered = [...reportDefs, ...reportBlockSettings].map((d) => d.type);
    expect(offered.filter((type) => type.startsWith('screen.'))).toEqual([]);
    for (const { type } of screenDefs) expect(reportWalk().registry.get(type)).toBeUndefined();
  });
});
