// The newest imports of a schedule, and for its owner the errors of one of them, in the words of
// the import dialog.
import { importReasons, TABLE_HEAD_CLASS } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { api, errorCode, queryClient } from '../../../api';
import type { Run } from './queries';
import { instantIn } from './words';

function Errors({
  importId,
  columnName,
}: {
  importId: string;
  /** The name of the field a column of the import fills, for the reader. */
  columnName: (column: string) => string;
}) {
  const { t } = useTranslation(['imports', 'records']);
  const status = useQuery(
    {
      queryKey: ['importSchedules', 'errors', importId],
      queryFn: () => api.records.importStatus({ importId }),
      retry: false,
    },
    queryClient,
  );
  if (status.data) {
    const { reasons, rows } = importReasons(status.data.status, status.data.errors);
    if (reasons.length === 0 && rows.length === 0) {
      return <p className="text-sm text-muted-foreground">{t('errorsNone')}</p>;
    }
    return (
      <div className="flex flex-col gap-2">
        {reasons.map((r) => (
          <p key={`${r.key}:${r.values?.column}`} className="text-sm text-destructive">
            {t(r.key, r.values?.column ? { column: columnName(r.values.column) } : {})}
          </p>
        ))}
        {rows.length > 0 ? (
          // A region of its own that takes the focus, so that the errors scroll by keyboard.
          <section
            aria-label={t('errorsLabel')}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region needs the focus.
            tabIndex={0}
            className="max-h-72 overflow-auto rounded-xl border bg-card outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 [&>div]:overflow-visible"
          >
            <Table aria-label={t('errorsLabel')}>
              <TableHeader>
                <TableRow>
                  <TableHead className={TABLE_HEAD_CLASS}>{t('records:list.csv.row')}</TableHead>
                  <TableHead className={TABLE_HEAD_CLASS}>{t('records:list.csv.field')}</TableHead>
                  <TableHead className={TABLE_HEAD_CLASS}>
                    {t('records:list.csv.problem')}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((e, index) => (
                  // Two errors of one row can be alike: the server names no field the reader may not see.
                  <TableRow key={`${index}:${e.row}`}>
                    <TableCell className="px-3">{e.row}</TableCell>
                    <TableCell className="px-3">
                      <bdi>{e.field === null ? '–' : columnName(e.field)}</bdi>
                    </TableCell>
                    <TableCell className="px-3 whitespace-normal">
                      {t(`records:list.csv.issue.${e.message}`, {
                        defaultValue: t('records:list.csv.issue.other'),
                      })}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
        ) : null}
      </div>
    );
  }
  if (errorCode(status.error) === 'NOT_FOUND') {
    return <p className="text-sm text-muted-foreground">{t('errorsNotYours')}</p>;
  }
  if (status.isError && !status.isFetching) {
    return (
      <div className="flex flex-col items-start gap-2">
        <Alert variant="destructive">
          <AlertDescription>{t('errorsFailed')}</AlertDescription>
        </Alert>
        <Button type="button" size="sm" variant="outline" onClick={() => void status.refetch()}>
          {t('common:tryAgain')}
        </Button>
      </div>
    );
  }
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {t('errorsLoading')}
    </p>
  );
}

export function Runs({
  runs,
  timeZone,
  phone,
  mayReadErrors,
  columnName,
}: {
  runs: readonly Run[];
  timeZone: string;
  phone: boolean;
  /** The reader owns the schedule and may read an import. */
  mayReadErrors: boolean;
  columnName: (column: string) => string;
}) {
  const { t, i18n } = useTranslation('imports');
  const lang = i18n.language;
  const [open, setOpen] = useState<string | null>(null);
  const panel = useId();
  const titleId = useId();
  const number = new Intl.NumberFormat(lang);

  const started = (run: Run) => instantIn(run.createdAt, lang, timeZone);
  const show = (run: Run) =>
    mayReadErrors && (run.failed > 0 || run.status === 'failed') ? (
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-expanded={open === run.importId}
        aria-controls={open === run.importId ? panel : undefined}
        aria-label={t(open === run.importId ? 'hideErrorsOf' : 'showErrorsOf', {
          time: started(run),
        })}
        onClick={() => setOpen((o) => (o === run.importId ? null : run.importId))}
      >
        {t(open === run.importId ? 'hideErrors' : 'showErrors')}
      </Button>
    ) : null;
  const columns = ['created', 'updated', 'failed', 'rows'] as const;

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2">
      <h2 id={titleId} className="text-sm font-bold">
        {t('runs.title')}
      </h2>
      {runs.length === 0 ? <p className="text-sm text-muted-foreground">{t('notRun')}</p> : null}
      {runs.length > 0 && phone ? (
        <ul className="flex flex-col gap-2">
          {runs.map((run) => (
            <li key={run.importId} className="flex flex-col items-start gap-1 text-[13px]">
              <span className="font-semibold">
                {started(run)} · {t(`runStatus.${run.status}`)}
              </span>
              <span className="text-muted-foreground">
                {columns.map((c) => `${t(`runs.${c}`)}: ${number.format(run[c])}`).join(' · ')}
              </span>
              {show(run)}
            </li>
          ))}
        </ul>
      ) : null}
      {runs.length > 0 && !phone ? (
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table aria-labelledby={titleId}>
            <TableHeader>
              <TableRow>
                <TableHead className={TABLE_HEAD_CLASS}>{t('runs.started')}</TableHead>
                <TableHead className={TABLE_HEAD_CLASS}>{t('runs.state')}</TableHead>
                {columns.map((c) => (
                  <TableHead key={c} className={TABLE_HEAD_CLASS}>
                    {t(`runs.${c}`)}
                  </TableHead>
                ))}
                <TableHead className={TABLE_HEAD_CLASS}>
                  <span className="sr-only">{t('runs.errors')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {runs.map((run) => (
                <TableRow key={run.importId}>
                  <TableCell className="px-3">{started(run)}</TableCell>
                  <TableCell className="px-3">{t(`runStatus.${run.status}`)}</TableCell>
                  {columns.map((c) => (
                    <TableCell key={c} className="px-3">
                      {number.format(run[c])}
                    </TableCell>
                  ))}
                  <TableCell className="px-3">{show(run)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}
      {open !== null && runs.some((r) => r.importId === open) ? (
        <div id={panel}>
          <Errors key={open} importId={open} columnName={columnName} />
        </div>
      ) : null}
    </section>
  );
}
