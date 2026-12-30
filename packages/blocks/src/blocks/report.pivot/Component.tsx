// The cross table in the page: the model and the printed cells of `@erp/print/report/screen` over the
// totals of the block hooks, so the page shows what the PDF and the spreadsheet show.
import { text as pickText } from '@erp/i18n';
import { fieldHeading, type PivotModel, pivotModel, printPivot } from '@erp/print/report/screen';
import type { BlockProps } from '../../contract.ts';
import { formatNumber } from '../../fields/format.ts';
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
import { askedOf, pivotTotals } from './query.ts';
import type { PivotSettings } from './settings.ts';

type Needs = NonNullable<ReturnType<typeof pivotTotals>>;
type Ctx = ReturnType<typeof reportContext>;

export { data } from './query.ts';

export default function ReportPivotBlock({ id, settings }: BlockProps<PivotSettings>) {
  const page = useReportPage();
  const needs = pivotTotals(settings, page.scope, page);
  // The type or a field is not the person's: nothing is drawn and nothing is said.
  if (!needs) return null;
  return (
    <div data-slot="report-pivot-block" data-block-id={id} className="min-w-0">
      <Load asks={askedOf(needs).map((need) => ({ as: 'totals', need }))}>
        {(answers) => <Drawn settings={settings} page={page} needs={needs} answers={answers} />}
      </Load>
    </div>
  );
}

interface DrawnProps {
  settings: PivotSettings;
  page: ReportPage;
  needs: Needs;
  answers: ReportAnswers;
}

function Drawn({ settings, page, needs, answers }: DrawnProps) {
  const read = totalsState(answers);
  const model = read.is === 'ready' ? pivotModel(settings, reportContext(page, answers)) : null;
  const state: ReportState =
    read.is === 'error'
      ? { ...read, typeId: settings.typeId }
      : model
        ? { is: model.rowKeys.length === 0 ? 'empty' : 'ready' }
        : { is: 'loading' };
  const truncated = [...answers.totals.values()].some((t) => t.truncated);
  return (
    <ReportFrame
      title={settings.title ? pickText(settings.title, page.i18n.language) : ''}
      state={state}
      onRetry={read.is === 'error' ? askAgain(answers) : undefined}
      computedAt={model?.computedAt}
    >
      {model ? (
        <Load asks={nameAsks(keysOf(model))} got={answers}>
          {(named) => {
            const ctx = reportContext(page, named);
            const node = tableOf(settings, ctx, needs, named);
            return (
              <Named waits={named.naming}>
                <ReportTable stickFirst caption={captionOf(settings, ctx, model)} node={node} />
                {node.rows.length < model.rowKeys.length ? (
                  <p data-slot="report-first-rows" className="text-xs text-muted-foreground">
                    {ctx.t('reports:firstRows', { count: node.rows.length })}
                  </p>
                ) : null}
                {truncated ? (
                  <p data-slot="report-truncated" className="text-xs text-muted-foreground">
                    {page.i18n.t('reports:screen.truncated')}
                  </p>
                ) : null}
              </Named>
            );
          }}
        </Load>
      ) : null}
    </ReportFrame>
  );
}

/** The keys of the rows and of the shown columns, with their fields. */
const keysOf = ({ rowField, rowKeys, columnField, columnKeys }: PivotModel) => [
  ...rowKeys.map((value) => ({ field: rowField, value })),
  ...columnKeys.map((value) => ({ field: columnField, value })),
];

/** The table's title, else what it crosses. */
function captionOf(settings: PivotSettings, ctx: Ctx, model: PivotModel): string {
  if (model.title) return model.title;
  const type = ctx.recordTypes.find((t) => t.id === settings.typeId);
  const name = pickText(type?.pluralName ?? {}, ctx.lang);
  const group = fieldHeading(ctx, model.rowField);
  const then = fieldHeading(ctx, model.columnField);
  return ctx.t('reports:screen.captionTwo', { type: name, group, then });
}

/**
 * The printed table. Its corner counts all records, which may have stopped at the store's cap: it
 * then says so.
 */
function tableOf(
  settings: PivotSettings,
  ctx: Ctx,
  needs: Needs,
  answers: ReportAnswers,
): TableNode {
  const doc = printPivot(settings, ctx);
  const node = doc.kind === 'stack' ? doc.children.find((n) => n.kind === 'table') : undefined;
  if (!node) throw new Error('report.pivot: the printed table is missing');
  const total = needs.total && answers.totals.get(needKey(needs.total));
  if (!total?.capped || settings.measure.fn !== 'count' || !node.foot) return node;
  const count = formatNumber(Number(total.groups[0]?.values[0]), ctx.lang);
  const corner = ctx.t('records:count.capped', { count });
  return {
    ...node,
    foot: node.foot.map((row) => row.map((text, i) => (i === row.length - 1 ? corner : text))),
  };
}
