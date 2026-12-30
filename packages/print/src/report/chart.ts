// `report.chart` (design part 10, 4.3): one measure grouped by a field, in series by a second,
// as an `svg` node from `chartSvg` (mirrored for a RTL language), and the numbers as a
// sheet. At most 50 categories and 8 series (the seventh and later series add up in "Other").
// A money measure charts the amounts of the first currency in code order.

import type { DocNode, XlsxCell, XlsxSheet } from '../model.ts';
import { PRINT_LIMITS } from '../model.ts';
import { chartSvg } from '../svg/index.ts';
import {
  definePrint,
  type PrintCtx,
  type PrintMeasureValue,
  type PrintNeedsEnv,
  type PrintTotalsNeed,
  type Scope,
} from '../walk.ts';
import {
  currenciesOf,
  fieldHeading,
  isMoneyList,
  keyCell,
  keyText,
  type MeasureColumn,
  measureColumn,
  measureHeading,
  measureText,
  moneyCell,
  type ReportDef,
  reportField,
} from './common.ts';
import {
  type ChartSettings,
  chartSettingsDef,
  REPORT_CHART_HEIGHT_DEFAULT,
} from './settings/chart.ts';
import { addScalars, ctxEnv, frame, groupOf, keyId, titleOf, totalsBase } from './shared.ts';

type ChartDef = ReportDef<ChartSettings>;

/** The width of a chart on paper, in CSS pixels; its height is `heightPx`. */
export const CHART_WIDTH_PX = 640;
const MM_PER_PX = 25.4 / 96;

/** The totals need of the settings; `null` for an unknown range field. */
export function chartNeeds(
  settings: ChartSettings,
  scope: Scope,
  env: PrintNeedsEnv | undefined,
): PrintTotalsNeed | null {
  const base = totalsBase(settings, scope, env);
  if (!base) return null;
  return {
    ...base,
    groupBy: groupOf(settings.groupBy),
    ...(settings.seriesBy ? { thenBy: groupOf(settings.seriesBy) } : {}),
  };
}

type Key = string | number | boolean | null;

export interface ChartModel {
  title: string;
  measure: MeasureColumn;
  groupField: ReturnType<typeof reportField>;
  seriesField: ReturnType<typeof reportField>;
  categories: Key[];
  series: { name: string; values: (number | null)[] }[];
  /** The currency of a money measure; the amounts are minor units of it. */
  currency: string | undefined;
  computedAt: string | undefined;
}

export function chartModel(settings: ChartSettings, ctx: PrintCtx): ChartModel {
  const needs = chartNeeds(settings, ctx.scope, ctxEnv(ctx));
  const result = needs ? ctx.totals(needs) : null;
  const measure = measureColumn(ctx.recordTypes, settings.typeId, settings.measure);
  const groupField = reportField(ctx.recordTypes, settings.typeId, settings.groupBy.field);
  const seriesField = settings.seriesBy
    ? reportField(ctx.recordTypes, settings.typeId, settings.seriesBy.field)
    : undefined;

  const categories: Key[] = [];
  const categoryAt = new Map<string, number>();
  const seriesKeys: Key[] = [];
  const seriesAt = new Map<string, number>();
  const groups = (result?.groups ?? []).filter((g) => {
    if (!categoryAt.has(keyId(g.key))) {
      if (categories.length >= PRINT_LIMITS.chartCategories) return false;
      categoryAt.set(keyId(g.key), categories.length);
      categories.push(g.key);
    }
    return true;
  });
  if (settings.seriesBy) {
    for (const g of groups) {
      if (!seriesAt.has(keyId(g.key2))) {
        seriesAt.set(keyId(g.key2), seriesKeys.length);
        seriesKeys.push(g.key2 ?? null);
      }
    }
  }

  const currency = currenciesOf(groups.map((g) => g.values[0]))[0];
  const scalar = (v: PrintMeasureValue | undefined): number | null => {
    if (measure.hidden) return null;
    if (isMoneyList(v)) return v.find((m) => m.currency === currency)?.amount ?? null;
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };

  let series: ChartModel['series'];
  if (!settings.seriesBy) {
    const values: (number | null)[] = categories.map(() => null);
    for (const g of groups) values[categoryAt.get(keyId(g.key)) ?? 0] = scalar(g.values[0]);
    series = categories.length > 0 ? [{ name: measureHeading(ctx, measure), values }] : [];
  } else {
    const grid = seriesKeys.map(() => categories.map((): number | null => null));
    for (const g of groups) {
      const row = grid[seriesAt.get(keyId(g.key2)) ?? 0];
      if (row) row[categoryAt.get(keyId(g.key)) ?? 0] = scalar(g.values[0]);
    }
    const named = (i: number) => ({
      name: keyText(ctx, seriesField, settings.seriesBy?.period, seriesKeys[i] ?? null),
      values: grid[i] ?? [],
    });
    const max = PRINT_LIMITS.chartSeries;
    if (seriesKeys.length <= max) {
      series = seriesKeys.map((_, i) => named(i));
    } else {
      series = Array.from({ length: max - 1 }, (_, i) => named(i));
      const rest = grid.slice(max - 1);
      series.push({
        name: ctx.t('reports:other'),
        values: categories.map((_, c) =>
          addScalars(
            settings.measure.fn,
            rest.map((row) => row[c]),
          ),
        ),
      });
    }
  }
  return {
    title: titleOf(settings.title, ctx),
    measure,
    groupField,
    seriesField,
    categories,
    series,
    currency,
    computedAt: result?.computedAt,
  };
}

/**
 * What a pie "by series" is drawn of: only its first series has a place in it (design part 10, 4.3),
 * so page and paper name that one. Undefined for every other chart.
 */
export function pieSeriesText(
  settings: ChartSettings,
  ctx: PrintCtx,
  { seriesField, series: [first] }: ChartModel,
): string | undefined {
  if (settings.kind !== 'pie' || !settings.seriesBy || !first) return undefined;
  return ctx.t('reports:chart.pieSeries', {
    series: fieldHeading(ctx, seriesField),
    name: first.name,
  });
}

export function printChart(settings: ChartSettings, ctx: PrintCtx): DocNode {
  const model = chartModel(settings, ctx);
  const content: DocNode[] = [];
  if (model.categories.length > 0) {
    const heightPx = settings.heightPx ?? REPORT_CHART_HEIGHT_DEFAULT;
    const m = model.measure;
    const valueLabel = (n: number): string =>
      model.currency !== undefined
        ? measureText(ctx, m, [{ currency: model.currency, amount: Math.round(n) }])
        : measureText(ctx, m, n);
    const vars = {
      measure: measureHeading(ctx, m),
      group: fieldHeading(ctx, model.groupField),
      series: fieldHeading(ctx, model.seriesField),
    };
    content.push({
      kind: 'svg',
      node: chartSvg({
        kind: settings.kind,
        categories: model.categories.map((k) =>
          keyText(ctx, model.groupField, settings.groupBy.period, k),
        ),
        series: model.series,
        widthPx: CHART_WIDTH_PX,
        heightPx,
        dir: ctx.dir,
        valueLabel,
      }),
      widthMm: Math.round(CHART_WIDTH_PX * MM_PER_PX * 10) / 10,
      heightMm: Math.round(heightPx * MM_PER_PX * 10) / 10,
      alt: ctx.t(settings.seriesBy ? 'reports:chart.altSeries' : 'reports:chart.alt', vars),
    });
    const drawn = pieSeriesText(settings, ctx, model);
    if (drawn !== undefined) content.push({ kind: 'text', text: drawn, style: 'muted' });
  }
  return frame(ctx, model.title, content, model.computedAt);
}

/** The numbers of the chart: a row per category, a column per series. */
function chartSheet(settings: ChartSettings, ctx: PrintCtx): XlsxSheet {
  const model = chartModel(settings, ctx);
  const number = (n: number | null): XlsxCell =>
    n === null
      ? null
      : model.currency !== undefined
        ? moneyCell({ currency: model.currency, amount: n })
        : n;
  return {
    name: model.title !== '' ? model.title : ctx.t('reports:sheet.chart'),
    columns: [
      { title: fieldHeading(ctx, model.groupField) },
      ...model.series.map((s) => ({ title: s.name })),
    ],
    rows: model.categories.map((k, i) => [
      keyCell(ctx, model.groupField, settings.groupBy.period, k),
      ...model.series.map((s) => number(s.values[i] ?? null)),
    ]),
  };
}

export const reportChart = definePrint<ChartSettings, ChartDef>({
  ...chartSettingsDef,
  feature: 'reports.pages',
  needs: (settings, scope, env) => {
    const need = chartNeeds(settings, scope, env);
    return need ? [need] : [];
  },
  print: (settings, ctx) => printChart(settings, ctx),
  sheet: (settings, ctx) => ({ kind: 'sheet', sheet: chartSheet(settings, ctx) }),
});
