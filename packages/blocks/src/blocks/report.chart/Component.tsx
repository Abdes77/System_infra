// The chart in the page: the model of `@erp/print/report/screen` over the totals of the block hooks,
// drawn as the PDF draws it, in the colours of the page and with marks that need no colour. The
// drawing is hidden from readers; the table of its figures is there for them from the start, and for
// everyone after "Show figures".
import { text as pickText } from '@erp/i18n';
import {
  type ChartModel,
  chartModel,
  fieldHeading,
  keyText,
  measureHeading,
  measureText,
  pieSeriesText,
} from '@erp/print/report/screen';
import { REPORT_CHART_HEIGHT_DEFAULT } from '@erp/print/report/settings';
import { Button } from '@erp/ui';
import { useId, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import type { TotalsState } from '../../hooks.ts';
import {
  askAgain,
  nameAsks,
  needKey,
  type ReportAnswers,
  type ReportPage,
  reportContext,
  totalsState,
  useReportPage,
} from '../../report/context.ts';
import { Load } from '../../report/Load.tsx';
import { Named } from '../../report/Named.tsx';
import { ReportFrame, type ReportState } from '../../report/ReportFrame.tsx';
import { ReportTable, type TableNode } from '../../report/ReportTable.tsx';
import { ChartDrawing } from '../../report/Svg.tsx';
import { chartTotals } from './query.ts';
import type { ChartSettings } from './settings.ts';

type Need = NonNullable<ReturnType<typeof chartTotals>>;
type Ctx = ReturnType<typeof reportContext>;

export { data } from './query.ts';

export default function ReportChartBlock({ id, settings }: BlockProps<ChartSettings>) {
  const page = useReportPage();
  const need = chartTotals(settings, page.scope, page);
  // The type or a field is not the person's: nothing is drawn and nothing is said.
  if (!need) return null;
  return (
    <div data-slot="report-chart-block" data-block-id={id} className="min-w-0">
      <Load asks={[{ as: 'totals', need }]}>
        {(answers) => <Drawn settings={settings} page={page} need={need} answers={answers} />}
      </Load>
    </div>
  );
}

interface DrawnProps {
  settings: ChartSettings;
  page: ReportPage;
  need: Need;
  answers: ReportAnswers;
}

function Drawn({ settings, page, need, answers }: DrawnProps) {
  const [open, setOpen] = useState(false);
  const read = totalsState(answers);
  const model = read.is === 'ready' ? chartModel(settings, reportContext(page, answers)) : null;
  const state: ReportState =
    read.is === 'error'
      ? { ...read, typeId: settings.typeId }
      : model
        ? { is: model.categories.length === 0 ? 'empty' : 'ready' }
        : { is: 'loading' };
  const totals = answers.totals.get(needKey(need));
  return (
    <ReportFrame
      title={settings.title ? pickText(settings.title, page.i18n.language) : ''}
      state={state}
      onRetry={read.is === 'error' ? askAgain(answers) : undefined}
      computedAt={model?.computedAt}
    >
      {model && totals ? (
        <Load asks={nameAsks(keysOf(model, totals))} got={answers}>
          {(named) => (
            <Named waits={named.naming}>
              <Chart
                settings={settings}
                ctx={reportContext(page, named)}
                open={open}
                onOpen={setOpen}
              />
              {isCut(model, totals) ? (
                <p data-slot="report-truncated" className="text-xs text-muted-foreground">
                  {page.i18n.t('reports:screen.truncated')}
                </p>
              ) : null}
            </Named>
          )}
        </Load>
      ) : null}
    </ReportFrame>
  );
}

/** The keys that are drawn, with their fields: the categories, and the series of their groups. */
function keysOf({ categories, groupField, seriesField }: ChartModel, { groups }: TotalsState) {
  const series = new Set(
    groups.filter((g) => categories.includes(g.key ?? null)).map((g) => g.key2 ?? null),
  );
  return [
    ...categories.map((value) => ({ field: groupField, value })),
    ...[...series].map((value) => ({ field: seriesField, value })),
  ];
}

/** Whether there are more groups than the answer holds, or than the drawing takes. */
const isCut = ({ categories }: ChartModel, { groups, truncated }: TotalsState) =>
  truncated || groups.some((g) => !categories.includes(g.key ?? null));

interface ChartProps {
  settings: ChartSettings;
  ctx: Ctx;
  open: boolean;
  onOpen(open: boolean): void;
}

function Chart({ settings, ctx, open, onOpen }: ChartProps) {
  const figures = useId();
  const model = chartModel(settings, ctx);
  const { series, currency, measure } = model;
  const categories = model.categories.map((key) =>
    keyText(ctx, model.groupField, settings.groupBy.period, key),
  );
  /** A value as the drawing writes it: an amount is in minor units of the one currency drawn. */
  const valueLabel = (n: number) =>
    measureText(ctx, measure, currency === undefined ? n : [{ currency, amount: Math.round(n) }]);
  const table: TableNode = {
    kind: 'table',
    columns: [fieldHeading(ctx, model.groupField), ...series.map((s) => s.name)],
    rows: categories.map((name, c) => [
      name,
      ...series.map(({ values }) => {
        const value = values[c] ?? null;
        return value === null ? measureText(ctx, measure, null) : valueLabel(value);
      }),
    ]),
    headerColumns: 1,
    align: ['start', ...series.map(() => 'end' as const)],
  };
  // A pie has no slice for zero, a negative value or none: with nothing else the figures stand alone.
  const drawn = settings.kind !== 'pie' || (series[0]?.values.some((v) => (v ?? 0) > 0) ?? false);
  const seen = open || !drawn;
  const ofSeries = pieSeriesText(settings, ctx, model);
  return (
    <div className="relative flex min-w-0 flex-col gap-3">
      {drawn ? (
        <div className="flex min-w-0 flex-col items-start gap-3 rounded-xl border bg-card p-4.5 max-sm:p-3">
          <ChartDrawing
            spec={{
              kind: settings.kind,
              categories,
              series,
              heightPx: settings.heightPx ?? REPORT_CHART_HEIGHT_DEFAULT,
              dir: ctx.dir,
              valueLabel,
            }}
          />
          {ofSeries ? (
            <p data-slot="report-pie-series" className="text-xs text-muted-foreground">
              {ofSeries}
            </p>
          ) : null}
          <Button
            type="button"
            variant="outline"
            className="max-sm:h-11"
            aria-expanded={open}
            aria-controls={figures}
            onClick={() => onOpen(!open)}
          >
            {ctx.t('reports:screen.showFigures')}
          </Button>
        </div>
      ) : null}
      <div id={figures} className={seen ? 'min-w-0' : 'sr-only'}>
        <ReportTable caption={captionOf(settings, ctx, model)} node={table} seen={seen} />
      </div>
    </div>
  );
}

/** The chart's title, else what it draws by what, in the words of the PDF. */
function captionOf(settings: ChartSettings, ctx: Ctx, model: ChartModel): string {
  if (model.title) return model.title;
  return ctx.t(settings.seriesBy ? 'reports:chart.altSeries' : 'reports:chart.alt', {
    measure: measureHeading(ctx, model.measure),
    group: fieldHeading(ctx, model.groupField),
    series: fieldHeading(ctx, model.seriesField),
  });
}
