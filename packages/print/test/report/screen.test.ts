// The paper form of two screen blocks (`packages/print/src/report/screen.ts`): `screen.figure`, one
// number through one exact totals need, and `screen.text`, a text read as Markdown or printed as it
// stands. Neither is a report block: a stored report page does not know them.
import type { Expr } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import { buildDocument } from '../../src/html/index.ts';
import { DEFAULT_PAPER, type DocNode } from '../../src/model.ts';
import {
  registerScreenBlocks,
  reportDefs,
  type ScreenFigureSettings,
  type ScreenTextSettings,
  screenDefs,
  screenFigure,
  screenText,
} from '../../src/report/index.ts';
import { reportBlockSettings } from '../../src/report/settings/index.ts';
import { buildTree, collectNeeds, type PrintTotalsResult } from '../../src/walk.ts';
import type { FakeOptions } from '../blocks/fake-ctx.ts';
import { D, DEAL, node, reportCtx, reportWalk } from './fixtures.ts';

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

/** A walk that knows the screen's two blocks besides the report blocks. */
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

describe('the two screen definitions', () => {
  it('are version 1 of reports.pages, migrated by parsing, and no report blocks', () => {
    expect(screenDefs.map((d) => [d.type, d.version, d.feature])).toEqual([
      ['screen.figure', 1, 'reports.pages'],
      ['screen.text', 1, 'reports.pages'],
    ]);
    expect(screenFigure.migrate(figure(), 1)).toEqual(figure());
    expect(screenText.migrate(text('a'), 1)).toEqual(text('a'));
    const offered = [...reportDefs, ...reportBlockSettings].map((d) => d.type);
    expect(offered.filter((type) => type.startsWith('screen.'))).toEqual([]);
    expect(reportWalk().registry.get('screen.figure')).toBeUndefined();
  });
});
