// The comparison in the page: the model and the printed lines of `@erp/print/report/screen` over the
// totals of the block hooks, so the page shows what the PDF and the spreadsheet show. The change is
// one sentence with its direction in words; the arrow and then the colour come on top of them.
import { compareModel, printCompare, type Slot } from '@erp/print/report/screen';
import type { BlockProps } from '../../contract.ts';
import { formatNumber } from '../../fields/format.ts';
import { FallIcon, RiseIcon, SteadyIcon } from '../../icons.ts';
import {
  askAgain,
  NO_ANSWERS,
  needKey,
  type ReportAnswers,
  type ReportPage,
  reportContext,
  totalsState,
  useReportPage,
} from '../../report/context.ts';
import { Load } from '../../report/Load.tsx';
import { ReportFrame, type ReportState } from '../../report/ReportFrame.tsx';
import { compareTotals, compareVisible } from './query.ts';
import type { CompareSettings } from './settings.ts';

type Needs = NonNullable<ReturnType<typeof compareTotals>>;
type Ctx = ReturnType<typeof reportContext>;

export { data } from './query.ts';

export default function ReportCompareBlock({ id, settings }: BlockProps<CompareSettings>) {
  const page = useReportPage();
  // The type or a field is not the person's: nothing is drawn and nothing is said.
  if (!compareVisible(settings, page)) return null;
  const needs = compareTotals(settings, page.scope, page);
  return (
    <div data-slot="report-compare-block" data-block-id={id} className="min-w-0">
      {needs ? (
        <Load asks={[needs.current, needs.earlier].map((need) => ({ as: 'totals', need }))}>
          {(answers) => <Drawn settings={settings} page={page} needs={needs} answers={answers} />}
        </Load>
      ) : (
        <ReportFrame
          title={compareModel(settings, reportContext(page, NO_ANSWERS)).label}
          state={{ is: 'empty' }}
          emptyText={page.i18n.t('reports:screen.compare.choosePeriod')}
        />
      )}
    </div>
  );
}

interface DrawnProps {
  settings: CompareSettings;
  page: ReportPage;
  needs: Needs;
  answers: ReportAnswers;
}

function Drawn({ settings, page, needs, answers }: DrawnProps) {
  const read = totalsState(answers);
  const ctx = reportContext(page, answers);
  const model = compareModel(settings, ctx);
  const nothing = model.slots.every((s) => s.now === null && s.before === null);
  const state: ReportState =
    read.is === 'error'
      ? { ...read, typeId: settings.typeId }
      : read.is === 'loading'
        ? read
        : { is: nothing ? 'empty' : 'ready' };
  return (
    <ReportFrame
      // The figure carries its label itself.
      title={state.is === 'ready' ? '' : model.label}
      state={state}
      onRetry={read.is === 'error' ? askAgain(answers) : undefined}
      computedAt={read.is === 'ready' ? model.computedAt : undefined}
    >
      {state.is === 'ready' ? (
        <div
          data-slot="report-figure"
          className="rounded-xl border bg-card py-4"
          style={{ paddingInline: '1.125rem' }}
        >
          <p className="text-[13px] text-muted-foreground wrap-anywhere">{model.label}</p>
          {linesOf(settings, ctx, needs, answers).map(({ key, value, sentence, change }) => (
            <div key={key} className="mt-1">
              <p
                className="font-bold tabular-nums wrap-anywhere"
                style={{ fontSize: 30, lineHeight: '2.25rem' }}
              >
                <bdi>{value}</bdi>
              </p>
              <Change change={change} sentence={sentence} />
            </div>
          ))}
        </div>
      ) : null}
    </ReportFrame>
  );
}

/** The arrow and colour of a change; the sentence beside them already says it in words. */
function Change({ change, sentence }: { change: number | null; sentence: string }) {
  const Sign = change === null ? null : change > 0 ? RiseIcon : change < 0 ? FallIcon : SteadyIcon;
  const colour =
    change === null || change === 0
      ? 'text-muted-foreground'
      : change > 0
        ? 'text-primary'
        : 'text-destructive';
  return (
    <p data-slot="report-change" className={`flex items-center gap-1 text-xs ${colour}`}>
      {Sign ? <Sign aria-hidden="true" className="size-3.5 shrink-0" /> : null}
      <span>{sentence}</span>
    </p>
  );
}

/** One line per currency, from the printed comparison: its value and its sentence. */
function linesOf(
  settings: CompareSettings,
  ctx: Ctx,
  needs: Needs,
  answers: ReportAnswers,
): { key: string; value: string; sentence: string; change: number | null }[] {
  const doc = printCompare(settings, ctx);
  const printed =
    doc.kind === 'stack' ? doc.children.find((n) => n.kind === 'keyValues') : undefined;
  if (!printed) throw new Error('report.compare: the printed figure is missing');
  const [values = [], earlier = [], changes = []] = printed.rows.map((r) => r.value.split('\n'));
  // A count of all records may have stopped at the store's cap: it says so, and nothing is
  // compared with it.
  const capped = (need: Needs['current']): string | undefined => {
    const total = answers.totals.get(needKey(need));
    if (!total?.capped || settings.measure.fn !== 'count') return undefined;
    const count = formatNumber(Number(total.groups[0]?.values[0]), ctx.lang);
    return ctx.t('records:count.capped', { count });
  };
  const now = capped(needs.current);
  const before = capped(needs.earlier);
  const percentOf = (slot: Slot) =>
    slot.change === 0 || slot.percent === null
      ? null
      : ctx.t('reports:compare.percent', {
          value: ctx.format({ type: 'number' }, Math.abs(slot.percent)),
        });
  return compareModel(settings, ctx).slots.map((slot, i) => {
    const from = before ?? earlier[i] ?? '';
    const change = now || before ? null : slot.change;
    const percent = percentOf(slot);
    const words = { change: changes[i] ?? '', earlier: from };
    const sentence =
      change === null
        ? ctx.t('reports:screen.compare.earlier', words)
        : percent === null
          ? ctx.t('reports:screen.compare.changed', words)
          : ctx.t('reports:screen.compare.changedPercent', { ...words, percent });
    return { key: slot.currency ?? '', value: now ?? values[i] ?? '', sentence, change };
  });
}
