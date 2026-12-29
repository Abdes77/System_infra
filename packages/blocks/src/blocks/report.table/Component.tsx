// The report table in the page: the model and the printed cells of `@erp/print/report/screen` over
// the totals of the block hooks, so the page shows what the PDF and the spreadsheet show.
import type { ResolvedRecordType } from '@erp/config';
import { text as pickText } from '@erp/i18n';
import {
  fieldHeading,
  keyOf,
  type PlannedCalculated,
  printTable,
  type TableModel,
  tableCalcMeasures,
  tableModel,
} from '@erp/print/report/screen';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { formatNumber } from '../../fields/format.ts';
import { type TotalsState, useBlockRuntime } from '../../hooks.ts';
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
import { ReportFrame, ReportLoading, type ReportState } from '../../report/ReportFrame.tsx';
import { ReportTable, type TableNode } from '../../report/ReportTable.tsx';
import { tableTotals } from './query.ts';
import type { TableSettings } from './settings.ts';

type Needs = NonNullable<ReturnType<typeof tableTotals>>;
type Ctx = ReturnType<typeof reportContext>;

export default function ReportTableBlock({ id, settings }: BlockProps<TableSettings>) {
  const page = useReportPage();
  const needs = tableTotals(settings, page.scope, page);
  // The type or a field is not the person's: nothing is drawn and nothing is said.
  if (!needs) return null;
  const asks = [needs.groups, ...(needs.foot ? [needs.foot] : [])];
  return (
    <div data-slot="report-table-block" data-block-id={id} className="min-w-0">
      <Load asks={asks.map((need) => ({ as: 'totals', need }))}>
        {(answers) => <Drawn settings={settings} page={page} needs={needs} answers={answers} />}
      </Load>
    </div>
  );
}

interface DrawnProps {
  settings: TableSettings;
  page: ReportPage;
  needs: Needs;
  answers: ReportAnswers;
}

function Drawn({ settings, page, needs, answers }: DrawnProps) {
  const building = useBlockRuntime('ReportTableBlock').building === true;
  const { plans, failed, again } = usePlans(settings, page.recordTypes);
  const read = totalsState(answers);
  const model =
    read.is === 'ready' && plans ? tableModel(settings, reportContext(page, answers), plans) : null;
  const state: ReportState =
    read.is === 'error'
      ? { ...read, typeId: settings.typeId }
      : failed
        ? { is: 'error', error: null }
        : model
          ? { is: model.rows.length === 0 ? 'empty' : 'ready' }
          : { is: 'loading' };
  const groups = answers.totals.get(needKey(needs.groups));
  const foot = needs.foot && answers.totals.get(needKey(needs.foot));
  return (
    <ReportFrame
      title={settings.title ? pickText(settings.title, page.i18n.language) : ''}
      state={state}
      onRetry={read.is === 'error' ? askAgain(answers) : again}
      computedAt={model?.computedAt}
    >
      {model && plans ? (
        <Load asks={nameAsks(keysOf(model))} got={answers}>
          {(named) => (
            <Named waits={named.naming}>
              <ReportTable
                caption={captionOf(settings, reportContext(page, named), model)}
                {...tableOf(settings, reportContext(page, named), plans, {
                  building,
                  capped: foot?.capped ? foot : undefined,
                })}
              />
              {groups?.truncated ? (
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

/**
 * The table once its names are here. A later answer may bring a group whose name is not here yet: the
 * table then stays, with where it is scrolled and its focus, and the context says what is on its way.
 */
function Named({ waits, children }: { waits: boolean; children: ReactNode }) {
  const [drawn, setDrawn] = useState(!waits);
  useEffect(() => {
    if (!waits) setDrawn(true);
  }, [waits]);
  return waits && !drawn ? <ReportLoading /> : children;
}

/** The group keys of the rows shown, with their fields. */
const keysOf = ({ keys, rows }: TableModel) =>
  keys.flatMap((k) => rows.map((g) => ({ field: k.field, value: keyOf(g, k.of) })));

/** The table's title, else what it counts by what. */
function captionOf(settings: TableSettings, ctx: Ctx, { title, keys }: TableModel): string {
  if (title) return title;
  const type = ctx.recordTypes.find((t) => t.id === settings.typeId);
  const [group = '', then] = keys.map((k) => fieldHeading(ctx, k.field));
  const words = { type: pickText(type?.pluralName ?? {}, ctx.lang), group };
  return then
    ? ctx.t('reports:screen.captionTwo', { ...words, then })
    : ctx.t('reports:screen.caption', words);
}

/**
 * The printed cells with what only a page knows. A calculated column with a problem is left out, or
 * stands with the problem under its heading for who builds the page. The screen's count of all
 * records may have stopped at the store's cap: it says so, and what is calculated from it is empty.
 */
function tableOf(
  settings: TableSettings,
  ctx: Ctx,
  plans: readonly PlannedCalculated[],
  { building, capped }: { building: boolean; capped: TotalsState | undefined },
): { node: TableNode; problems: (string | undefined)[] } {
  const doc = printTable(settings, ctx, plans);
  const node = doc.kind === 'stack' ? doc.children.find((n) => n.kind === 'table') : undefined;
  if (!node) throw new Error('report.table: the printed table is missing');
  const measures = (node.headerColumns ?? 0) + settings.measures.length;
  const problems = node.columns.map((_, i) => {
    const issue = plans[i - measures]?.issues[0];
    return issue ? ctx.t(`formula:issue.${issue.code}`, { name: issue.name ?? '' }) : undefined;
  });
  const kept = <T,>(row: readonly T[]): T[] =>
    building ? [...row] : row.filter((_, i) => problems[i] === undefined);
  const foot = capped
    ? node.foot?.map((row) =>
        row.map((text, i) => cappedText(settings, ctx, capped, i - measures) ?? text),
      )
    : node.foot;
  return {
    node: {
      ...node,
      columns: kept(node.columns),
      rows: node.rows.map(kept),
      ...(node.align ? { align: kept(node.align) } : {}),
      ...(foot ? { foot: foot.map(kept) } : {}),
    },
    problems: kept(problems),
  };
}

/**
 * What the foot shows when its count stopped, `at` places after the measures (before them: below
 * zero); undefined: what is printed.
 */
function cappedText(
  { measures, calculated }: TableSettings,
  ctx: Ctx,
  { groups }: TotalsState,
  at: number,
): string | undefined {
  const place = at + measures.length;
  if (at < 0) {
    if (measures[place]?.fn !== 'count') return undefined;
    const count = formatNumber(Number(groups[0]?.values[place]), ctx.lang);
    return ctx.t('records:count.capped', { count });
  }
  const names = new Set(calculated?.[at]?.formula.match(/[A-Za-z][A-Za-z0-9_]*/g));
  const counts = measures.some((m) => m.fn === 'count' && names.has(m.key));
  return counts ? ctx.format({ type: 'number' }, null) : undefined;
}

type Plan = typeof import('@erp/print/report').planCalculated;

/**
 * The plans of the calculated columns. The formula parser is loaded only when the settings have such
 * a column; until it is here the plans are null.
 */
function usePlans(settings: TableSettings, recordTypes: readonly ResolvedRecordType[]) {
  const calculated = settings.calculated;
  const needed = calculated !== undefined && calculated.length > 0;
  const [parser, setParser] = useState<{ plan: Plan } | 'failed' | null>(null);
  const load = useMemo(
    () => () =>
      import('@erp/print/report').then(
        ({ planCalculated }) => setParser({ plan: planCalculated }),
        () => setParser('failed'),
      ),
    [],
  );
  useEffect(() => {
    if (needed) void load();
  }, [needed, load]);
  const plans = useMemo(() => {
    if (!needed) return [];
    if (parser === null || parser === 'failed') return null;
    return parser.plan(calculated, tableCalcMeasures(settings, recordTypes));
  }, [needed, parser, calculated, settings, recordTypes]);
  return { plans, failed: needed && parser === 'failed', again: load };
}
