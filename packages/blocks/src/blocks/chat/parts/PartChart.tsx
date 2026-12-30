// A chart in an answer: totals the server computes with the person's rights, drawn, and the same
// figures in a visible table, so that no colour is needed to read them. A field the person does
// not have is never asked for and never named. Loaded with the first chart only (`AnswerParts`).
import type { ResolvedRecordType } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import {
  Skeleton,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useRef, useState } from 'react';
import { type TotalsState, useRecordTypes, useTotals } from '../../../hooks.ts';
import { ChartDrawing } from '../../chart/Drawing.tsx';
import {
  askedQuery,
  type ChartFields,
  type ChartPart,
  chartFields,
  chartFigures,
  type FigureTexts,
} from './chart-figures.ts';
import { PartFailed, PartRoot, ShowAll, TableFrame } from './PartFrame.tsx';
import { useValuesWords } from './value-words.ts';

/** Rows of the figures drawn before "Show all". */
const FIRST_ROWS = 8;

export type PartChartProps = Pick<ChartPart, 'typeId' | 'query' | 'chart'>;

export function PartChart(props: PartChartProps) {
  const { t } = useTranslation('records');
  const type = useRecordTypes().find((r) => r.id === props.typeId);
  // A query of another type than the part names would be read by nobody's choice.
  const fields = type && props.query.typeId === type.id ? chartFields(type, props.query) : null;
  const [attempt, setAttempt] = useState(0);
  return (
    <PartRoot slot="answer-chart">
      {type && fields ? (
        // The totals hook has no refetch: a new reader of a failed query asks again.
        <Totals
          key={attempt}
          {...props}
          type={type}
          fields={fields}
          retry={() => setAttempt((n) => n + 1)}
        />
      ) : (
        <p className="text-muted-foreground text-sm">{t('chart.unavailable')}</p>
      )}
    </PartRoot>
  );
}

type KnownProps = PartChartProps & { type: ResolvedRecordType; fields: ChartFields };

function Loading() {
  const { t } = useTranslation('records');
  return (
    <div className="w-full">
      <span className="sr-only">{t('chat.chart.loading')}</span>
      <Skeleton className="h-70 w-full" />
    </div>
  );
}

function Totals({ retry, ...props }: KnownProps & { retry(): void }) {
  const { t } = useTranslation('records');
  const totals = useTotals(askedQuery(props.query));
  if (totals.status === 'pending') return <Loading />;
  if (totals.status === 'error' || totals.error) {
    return <PartFailed text={t('chart.loadFailed')} retry={retry} />;
  }
  if (totals.groups.length === 0) {
    return <p className="text-muted-foreground text-sm">{t('chart.noData')}</p>;
  }
  return <Answered {...props} totals={totals} />;
}

function Answered({ type, fields, query, chart, totals }: KnownProps & { totals: TotalsState }) {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const [all, setAll] = useState(false);
  const frame = useRef<HTMLElement>(null);
  const [first, second] = fields.groups;
  // A period is named by its date, not by words of the field.
  const firstWords = useValuesWords(
    first && !first.period ? first.field.field : undefined,
    totals.groups.map((g) => g.key),
  );
  const secondWords = useValuesWords(
    second && !second.period ? second.field.field : undefined,
    totals.groups.map((g) => g.key2),
  );
  const words = [firstWords, secondWords];
  if (words.some((list) => list.some((w) => w.status === 'pending'))) return <Loading />;

  const texts: FigureTexts = {
    count: t('chat.chart.count'),
    sum: (field) => t('chat.chart.sum', { field }),
    avg: (field) => t('chat.chart.avg', { field }),
    system: (ref) => t(`list.system.${ref}`),
    quarter: (quarter, year) => t('chat.chart.quarter', { quarter, year: String(year) }),
    atLeast: (count) => t('chat.chart.atLeast', { value: count }),
    // As an empty value of the answer's table is called.
    none: t('chat.parts.empty'),
    notAvailable: t('chat.parts.notAvailable'),
  };
  const figures = chartFigures({
    query,
    chart,
    fields,
    groups: totals.groups,
    words: words.map((list) => list.map((w) => w.text)),
    capped: totals.capped === true,
    lang,
    texts,
  });
  const plural = pickText(type.pluralName, lang);
  const measure = figures.measures.join(', ');
  const caption =
    figures.fields.length > 0
      ? t('chat.chart.captionBy', { type: plural, measure, field: figures.fields.join(', ') })
      : t('chat.chart.caption', { type: plural, measure });
  const total = figures.names.length;
  const shown = all ? total : Math.min(total, FIRST_ROWS);
  const missing = totals.conversion?.missing ?? [];
  const notes = [
    ...(shown < total ? [t('chat.parts.showing', { shown, total })] : []),
    ...(query.filter ? [t('chat.chart.filtered', { type: plural })] : []),
    ...(totals.truncated ? [t('chat.chart.truncated')] : []),
    ...(missing.length > 0
      ? [t('chat.chart.notConverted', { currencies: missing.join(', ') })]
      : []),
  ];

  return (
    <>
      {figures.drawn ? (
        // The drawing's own greys are no tokens: here its words and lines take those of the page.
        <div className="[&_.recharts-cartesian-grid_line]:stroke-border [&_.recharts-text]:fill-muted-foreground w-full min-w-0 overflow-hidden text-xs">
          <ChartDrawing {...figures.drawn} />
        </div>
      ) : null}
      <TableFrame frame={frame} label={t('chat.chart.figures', { caption })}>
        <Table>
          <TableCaption className="mt-0 caption-top px-2 py-1.5 text-start whitespace-normal">
            {caption}
          </TableCaption>
          <TableHeader>
            <TableRow>
              {figures.fields.length > 0 ? (
                <TableHead>{figures.fields.join(', ')}</TableHead>
              ) : null}
              {figures.columns.map((column) => (
                <TableHead key={column.key} className="text-end">
                  {column.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {figures.names.slice(0, shown).map((name, i) => (
              <TableRow key={i}>
                {figures.fields.length > 0 ? (
                  <th scope="row" className="p-2 text-start font-medium">
                    <span dir="auto">{name}</span>
                  </th>
                ) : null}
                {figures.columns.map((column) => (
                  <TableCell key={column.key} className="text-end tabular-nums">
                    {column.cells[i]}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableFrame>
      {shown < total ? <ShowAll total={total} frame={frame} onShow={() => setAll(true)} /> : null}
      {notes.length > 0 ? <p className="text-muted-foreground text-xs">{notes.join(' ')}</p> : null}
    </>
  );
}
