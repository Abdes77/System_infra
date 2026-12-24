// The block `datasource.table` in the page: the rows of `useDataSourceRows` in a table, paged over
// the rows already here (`dataSources.rows` has no paging). Every read may cost a call to the
// outside system, so the block asks when it is drawn first, when the source or a parameter changes
// and when the reader presses the button: never by itself.
import type { ResolvedDataSource } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { formatDateTime, formatNumber } from '../../fields/format.ts';
import {
  type DataSourceRowsState,
  useDataSource,
  useDataSourceRows,
  usePageScope,
} from '../../hooks.ts';
import {
  cellText,
  type ParamValues,
  paramValues,
  problemOf,
  type ShownColumn,
  shownColumns,
} from './model.ts';
import type { DatasourceTableSettings } from './settings.ts';

export default function DatasourceTableBlock({
  id,
  settings,
}: BlockProps<DatasourceTableSettings>) {
  const { t, i18n } = useTranslation('datasources');
  const source = useDataSource(settings.dataSourceId);
  const { scope } = usePageScope();
  // The page draws a new `now` with every change of a variable. As a parameter it would ask the
  // outside system again each time, so it stays the moment the block was drawn first.
  const [now] = useState(scope.now);
  const title = pickText(settings.title ?? {}, i18n.language);

  const frame = (children: ReactNode) => (
    <section
      data-slot="datasource-table-block"
      data-block-id={id}
      className="flex min-w-0 flex-col gap-3"
    >
      {children}
    </section>
  );
  const notice = (key: string) =>
    frame(
      <>
        {title ? <p className="font-bold text-base">{title}</p> : null}
        <p data-slot="datasource-table-notice" className="text-muted-foreground text-sm">
          {t(`table.${key}`)}
        </p>
      </>,
    );

  if (!settings.dataSourceId) return notice('notSetUp');
  if (!source) return notice('unavailable');
  const columns = shownColumns(source, settings.columns);
  if (columns.length === 0) return notice('notSetUp');
  const values = paramValues(source.params, settings.params, {
    ...scope,
    today: scope.today ?? scope.now.slice(0, 10),
    now,
  });
  if ('unasked' in values) return notice(values.unasked);
  return frame(
    <SourceRows
      source={source}
      columns={columns}
      params={values.params}
      pageSize={settings.pageSize}
      title={title}
    />,
  );
}

interface SourceRowsProps {
  source: ResolvedDataSource;
  columns: readonly ShownColumn[];
  params: ParamValues;
  pageSize: number;
  title: string;
}

function SourceRows({ source, columns, params, pageSize, title }: SourceRowsProps) {
  const { t, i18n } = useTranslation('datasources');
  const lang = i18n.language;
  const titleId = useId();
  const state = useDataSourceRows(source.id, params);

  const asked = JSON.stringify([source.id, source.params.map((p) => params[p.name])]);
  const [at, setAt] = useState({ asked, page: 0 });
  // Another source or another value: back to the first page.
  if (at.asked !== asked) setAt({ asked, page: 0 });

  const loading = state.status === 'pending';
  const problem = state.status === 'error' ? problemOf(state.error) : null;
  // Rows that came before a refresh failed stay, with the reason above them.
  const shown = state.fetchedAt !== null && !problem?.gone;
  const button = loading || shown || problem?.retry === true;

  // The button goes when asking again cannot help; the focus it held then goes to the reason.
  const pressed = useRef(false);
  const reason = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (button || !pressed.current) return;
    pressed.current = false;
    if (document.activeElement === document.body) reason.current?.focus();
  }, [button]);

  // A second refusal in a row is a new alert, so that it is read out again.
  const [refusal, setRefusal] = useState({ error: state.error, n: 0 });
  if (refusal.error !== state.error) setRefusal({ error: state.error, n: refusal.n + 1 });

  const name = title || pickText(source.name, lang) || source.key;
  const count = state.rows.length;
  const pages = Math.max(1, Math.ceil(count / pageSize));
  const page = Math.min(at.page, pages - 1);
  const first = page * pageSize;
  const range = {
    from: formatNumber(first + 1, lang),
    to: formatNumber(Math.min(first + pageSize, count), lang),
    total: formatNumber(count, lang),
  };
  const status = loading
    ? t('table.loading')
    : shown && state.fetchedAt
      ? t('table.fetchedAt', { time: formatDateTime(state.fetchedAt, lang) })
      : '';

  return (
    <>
      {title ? (
        <p id={titleId} className="font-bold text-base">
          {title}
        </p>
      ) : null}
      {problem?.gone ? (
        <div
          ref={reason}
          tabIndex={-1}
          data-slot="datasource-table-notice"
          className="text-muted-foreground text-sm outline-none"
        >
          {t(problem.text)}
        </div>
      ) : problem ? (
        <Alert
          key={refusal.n}
          ref={reason}
          tabIndex={-1}
          variant={problem.retry ? 'destructive' : 'default'}
        >
          <AlertDescription>{t(problem.text)}</AlertDescription>
        </Alert>
      ) : null}
      {loading ? (
        <div data-slot="datasource-table-loading" aria-hidden="true" className="grid gap-3">
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
        </div>
      ) : null}
      {shown && count === 0 ? (
        <p data-slot="datasource-table-empty" className="text-muted-foreground text-sm">
          {t('table.empty')}
        </p>
      ) : null}
      {shown && count > 0 ? (
        <>
          <RowsTable
            {...(title ? { 'aria-labelledby': titleId } : { 'aria-label': name })}
            columns={columns}
            answered={state.columns}
            rows={state.rows.slice(first, first + pageSize)}
          />
          {state.truncated ? (
            <p data-slot="datasource-table-truncated" className="text-muted-foreground text-sm">
              {t('table.truncated', { count: range.total })}
            </p>
          ) : null}
        </>
      ) : null}
      <div
        data-slot="datasource-table-footer"
        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-muted-foreground text-sm"
      >
        {shown && count > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <p data-slot="datasource-table-range" aria-live="polite">
              {t('table.range', range)}
            </p>
            {pages > 1 ? (
              <nav aria-label={t('table.pages', { name })} className="flex gap-2">
                <StepButton
                  off={page === 0}
                  label={t('table.previous')}
                  onStep={() => setAt({ asked, page: page - 1 })}
                />
                <StepButton
                  off={page === pages - 1}
                  label={t('table.next')}
                  onStep={() => setAt({ asked, page: page + 1 })}
                />
              </nav>
            ) : null}
          </div>
        ) : null}
        <div className="ms-auto flex flex-wrap items-center gap-2">
          <p data-slot="datasource-table-status" role="status">
            {status}
          </p>
          {button ? (
            <StepButton
              off={loading}
              label={t(problem?.retry ? 'table.tryAgain' : 'table.refresh')}
              onStep={() => {
                pressed.current = true;
                state.refetch();
              }}
              onBlur={() => {
                pressed.current = false;
              }}
            />
          ) : null}
        </div>
      </div>
    </>
  );
}

/** A button that may hold the focus while it has nothing to do: never `disabled`. */
function StepButton({
  off,
  label,
  onStep,
  onBlur,
}: {
  off: boolean;
  label: string;
  onStep(): void;
  onBlur?: () => void;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="text-foreground aria-disabled:cursor-default aria-disabled:opacity-50"
      aria-disabled={off || undefined}
      onClick={() => {
        if (!off) onStep();
      }}
      onBlur={onBlur}
    >
      {label}
    </Button>
  );
}

function RowsTable({
  columns,
  answered,
  rows,
  ...label
}: {
  columns: readonly ShownColumn[];
  /** The columns of the answer: a cell stands at the place of its column's key. */
  answered: DataSourceRowsState['columns'];
  rows: DataSourceRowsState['rows'];
  'aria-label'?: string;
  'aria-labelledby'?: string;
}) {
  const { t, i18n } = useTranslation('datasources');
  const { t: tr } = useTranslation('records');
  const lang = i18n.language;
  const words = { yes: tr('field.yes'), no: tr('field.no') };
  const places = columns.map((c) => answered.findIndex((a) => a.key === c.key));
  const alignOf = (c: ShownColumn) => (c.type === 'number' ? 'text-end tabular-nums' : '');
  return (
    // A wide table scrolls sideways: the frame takes the focus, so that the arrow keys scroll it.
    <section
      {...label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region has to be reachable by keyboard
      tabIndex={0}
      className="overflow-x-auto rounded-xl border bg-card outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 [&>[data-slot=table-container]]:overflow-visible"
    >
      <Table {...label}>
        <TableHeader>
          <TableRow>
            {columns.map((c) => (
              <TableHead
                key={c.key}
                scope="col"
                data-column={c.key}
                className={`bg-background px-3 font-bold text-muted-foreground text-xs uppercase tracking-[0.06em] rtl:tracking-normal ${alignOf(c)}`}
              >
                {pickText(c.name, lang) || c.key}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, i) => (
            // Outside rows have no id: the place on the page is all there is.
            <TableRow key={i}>
              {columns.map((c, j) => {
                const value = row[places[j] as number] ?? null;
                return (
                  <TableCell key={c.key} data-column={c.key} className={`px-3 ${alignOf(c)}`}>
                    {value === null ? (
                      <span className="text-muted-foreground">
                        <span aria-hidden="true">{tr('field.empty')}</span>
                        <span className="sr-only">{t('table.noValue')}</span>
                      </span>
                    ) : (
                      // As wide as its text, up to 20 rem; what is longer wraps.
                      <div
                        className={`w-max max-w-80 whitespace-pre-line break-words ${c.type === 'number' ? 'ms-auto' : ''}`}
                      >
                        {cellText(c.type, value, lang, words)}
                      </div>
                    )}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}
