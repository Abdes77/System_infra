// The paper form of three screen blocks no report block can print as the screen shows them: a
// single number (`screen.figure`), a chart with every currency (`screen.chart`) and a text
// (`screen.text`). The server puts them on a page it makes itself
// for one build (`page` of `buildPrint`). They are not offered in the builder, so they are in
// neither `reportDefs` nor `reportBlockSettings`, and a stored page that names one leaves it out.
import { type Inline, LANGUAGE_PATTERN, type MarkdownBlock, parseMarkdown } from '@erp/config';
import { z } from 'zod';
import { pickText } from '../blocks/common.ts';
import { chars, parseWith } from '../blocks/settings/common.ts';
import { type DocNode, PRINT_LIMITS } from '../model.ts';
import { definePrint, type PrintCtx, type PrintRegistry } from '../walk.ts';
import { categoriesOf, chartNeeds, drawingNode, scalarOf, singleSeries } from './chart.ts';
import {
  currenciesOf,
  type MeasureColumn,
  measureColumn,
  measureHeading,
  measureText,
  type ReportDef,
  reportField,
} from './common.ts';
import { chartSettings } from './settings/chart.ts';
import { compareSettings } from './settings/compare.ts';
import { ctxEnv, frame, titleOf, totalsBase } from './shared.ts';

// ---------- screen.figure ----------

/** One number over records: the settings of `report.compare` without its dates. */
const figureSettings = compareSettings.pick({
  typeId: true,
  filter: true,
  measure: true,
  label: true,
  format: true,
});
export type ScreenFigureSettings = z.output<typeof figureSettings>;

/**
 * The value on paper. `compact` shortens plain numbers as `report.compare` does; money, a hidden
 * field and a missing value are written as in every report block.
 */
function figureText(
  ctx: PrintCtx,
  settings: ScreenFigureSettings,
  measure: MeasureColumn,
  value: unknown,
): string {
  if (
    settings.format !== 'compact' ||
    measure.hidden ||
    typeof value !== 'number' ||
    !Number.isFinite(value)
  ) {
    return measureText(ctx, measure, value);
  }
  const n = measure.measure.fn === 'avg' ? Number(value.toFixed(2)) : value;
  for (const lang of [ctx.lang, 'en']) {
    try {
      return new Intl.NumberFormat(lang, { notation: 'compact' }).format(n);
    } catch {
      // an unknown language tag: English
    }
  }
  return measureText(ctx, measure, value);
}

export const screenFigure = definePrint<ScreenFigureSettings, ReportDef<ScreenFigureSettings>>({
  type: 'screen.figure',
  version: 1,
  feature: 'reports.pages',
  settings: figureSettings,
  migrate: parseWith(figureSettings),
  needs: (settings, scope, env) => {
    const need = totalsBase(settings, scope, env);
    return need ? [need] : [];
  },
  print: (settings, ctx) => {
    const need = totalsBase(settings, ctx.scope, ctxEnv(ctx));
    const totals = need ? ctx.totals(need) : null;
    const measure = measureColumn(ctx.recordTypes, settings.typeId, settings.measure);
    const row = {
      label: settings.label ? pickText(settings.label, ctx.lang) : measureHeading(ctx, measure),
      value: figureText(ctx, settings, measure, totals?.groups[0]?.values[0]),
      strong: true,
    };
    return frame(ctx, '', [{ kind: 'keyValues', rows: [row] }], totals?.computedAt);
  },
});

// ---------- screen.chart ----------

/** Drawings of one chart: a currency each. The other currencies are named below them. */
const CHART_CURRENCIES = 4;

/** A chart of the screen: the settings of `report.chart` without a second grouping and a range. */
const screenChartSettings = chartSettings
  .omit({ seriesBy: true, range: true, heightPx: true })
  .extend({ kind: z.enum(['bar', 'line', 'pie']) });
export type ScreenChartSettings = z.output<typeof screenChartSettings>;

/**
 * Drawn as `report.chart` draws it, but nothing is missing without a word, because the reader of a
 * copy cannot ask again: a money measure has a drawing for each currency, each with its own axis,
 * and a line stands below a drawing that lacks groups.
 */
function printChart(settings: ScreenChartSettings, ctx: PrintCtx): DocNode {
  const need = chartNeeds(settings, ctx.scope, ctxEnv(ctx));
  const totals = need ? ctx.totals(need) : null;
  const groups = totals?.groups ?? [];
  const measure = measureColumn(ctx.recordTypes, settings.typeId, settings.measure);
  const groupField = reportField(ctx.recordTypes, settings.typeId, settings.groupBy.field);
  const title = titleOf(settings.title, ctx);
  const muted = (key: string, vars: Record<string, string> = {}): DocNode => ({
    kind: 'text',
    text: ctx.t(`reports:screen.${key}`, vars),
    style: 'muted',
  });
  const number = (n: number) => ctx.format({ type: 'number' }, n);
  const most = PRINT_LIMITS.chartCategories;

  /** The drawing of one currency (of a measure without one: `undefined`) and what it lacks. */
  const drawn = (currency: string | undefined): DocNode[] => {
    // A group without an amount is a gap, but never takes the place of one that has an amount.
    const own =
      currency === undefined || groups.length <= most
        ? groups
        : groups.filter((g) => scalarOf(measure, currency, g.values[0]) !== null);
    const shown = categoriesOf(own);
    if (shown.categories.length === 0) return [];
    const out = [
      drawingNode(ctx, settings, {
        measure,
        groupField,
        seriesField: undefined,
        categories: shown.categories,
        series: singleSeries(ctx, measure, shown, currency),
        currency,
      }),
    ];
    if (own.length > most) {
      const vars = { count: number(most), total: number(own.length) };
      out.push(muted(totals?.truncated ? 'firstGroupsOfMore' : 'firstGroups', vars));
    } else if (totals?.truncated) {
      out.push(muted('moreGroups'));
    }
    return out;
  };

  const currencies = measure.hidden ? [] : currenciesOf(groups.map((g) => g.values[0]));
  if (currencies.length <= 1) {
    return frame(ctx, title, drawn(currencies[0]), totals?.computedAt);
  }
  const content = currencies.slice(0, CHART_CURRENCIES).flatMap((currency): DocNode[] => {
    const text = title === '' ? currency : ctx.t('reports:screen.ofCurrency', { title, currency });
    return [{ kind: 'text', text, style: 'heading' }, ...drawn(currency)];
  });
  const others = currencies.slice(CHART_CURRENCIES);
  if (others.length > 0) content.push(muted('otherCurrencies', { currencies: others.join(', ') }));
  return frame(ctx, '', content, totals?.computedAt);
}

export const screenChart = definePrint<ScreenChartSettings, ReportDef<ScreenChartSettings>>({
  type: 'screen.chart',
  version: 1,
  feature: 'reports.pages',
  settings: screenChartSettings,
  migrate: parseWith(screenChartSettings),
  needs: (settings, scope, env) => {
    const need = chartNeeds(settings, scope, env);
    return need ? [need] : [];
  },
  print: printChart,
});

// ---------- screen.text ----------

/** Characters of the text in one language, as the screen's text block allows. */
const TEXT_LIMIT = 20_000;

const textSettings = z.object({
  /** A language map. Unlike a label, a text may be empty: the screen's text block allows it. */
  text: z
    .record(z.string().regex(LANGUAGE_PATTERN), z.string())
    .refine(
      (t) => Object.values(t).every((text) => chars(text) <= TEXT_LIMIT),
      `a text is longer than ${TEXT_LIMIT} characters`,
    ),
  style: z.enum(['markdown', 'heading', 'muted']).optional(),
});
export type ScreenTextSettings = z.output<typeof textSettings>;

/** The words of inline Markdown: marks dropped, a link without its address. */
const words = (nodes: readonly Inline[]): string =>
  nodes.map((n) => ('children' in n ? words(n.children) : n.text)).join('');

/** A block of Markdown as texts; a list is one text for each item. */
function blockNodes(block: MarkdownBlock): DocNode[] {
  switch (block.kind) {
    case 'heading':
      return [{ kind: 'text', text: words(block.children), style: 'heading' }];
    case 'paragraph':
      return [{ kind: 'text', text: words(block.children) }];
    case 'list':
      return block.items.map((item, i) => ({
        kind: 'text',
        text: `${block.ordered ? `${i + 1}.` : '•'} ${words(item)}`,
      }));
  }
}

export const screenText = definePrint<ScreenTextSettings, ReportDef<ScreenTextSettings>>({
  type: 'screen.text',
  version: 1,
  feature: 'reports.pages',
  settings: textSettings,
  migrate: parseWith(textSettings),
  print: (settings, ctx) => {
    const text = pickText(settings.text, ctx.lang);
    if (text.trim() === '') return null;
    const style = settings.style ?? 'markdown';
    if (style !== 'markdown') return { kind: 'text', text, style };
    return { kind: 'stack', children: parseMarkdown(text).flatMap(blockNodes) };
  },
});

// ---------- the entry ----------

/** The three definitions, only for a page the server made. */
export const screenDefs: readonly ReportDef<any>[] = [screenFigure, screenChart, screenText];

/** Registers the three definitions; the report definitions are registered apart. */
export function registerScreenBlocks(registry: PrintRegistry): void {
  for (const def of screenDefs) registry.register(def);
}
