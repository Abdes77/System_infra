// The runs of an import, the newest 50 and the one the address names: what was done, how it stands and
// when, and why one did not finish. The words of a run and the day are made here for the whole page.
import { TABLE_HEAD_CLASS } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import { cn, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import { usePhone } from '@erp/ui/page-parts';
import { useEffect, useId, useRef } from 'react';
import type { Run } from './queries';
import { refusalOf, said } from './refusals';

type Translate = (key: string, values: Record<string, string>) => string;

/** "Reading the files". */
export const kindWords = ({ kind }: Pick<Run, 'kind'>, t: Translate): string =>
  t(`dataImports:kind.${kind}`, {});
/** "at work". */
export const doingWords = ({ state }: Pick<Run, 'state'>, t: Translate): string =>
  t(`dataImports:doing.${state}`, {});
/** "Reading the files: at work". */
export const runWords = (run: Pick<Run, 'kind' | 'state'>, t: Translate): string =>
  t('dataImports:did', { what: kindWords(run, t), state: doingWords(run, t) });

/** The day of a moment, in the time of the reader's browser. */
export const dayWords = (iso: string, lang: string, withTime = false): string =>
  new Intl.DateTimeFormat(lang, {
    dateStyle: 'medium',
    ...(withTime ? { timeStyle: 'short' } : {}),
  }).format(new Date(iso));

export function Runs({
  runs,
  opened,
}: {
  runs: readonly Run[];
  /** The run the address names, when no step shows it; it may be older than all of `runs`. */
  opened: Run | undefined;
}) {
  const { t, i18n } = useTranslation('dataImports');
  const phone = usePhone();
  const titleId = useId();
  const here = useRef<HTMLElement | null>(null);
  const openedId = opened?.id;
  const shown = opened && !runs.some((r) => r.id === opened.id) ? [...runs, opened] : runs;

  // Once for each run that is opened: a run that is read anew does not move the page.
  useEffect(() => {
    if (openedId === undefined) return;
    here.current?.scrollIntoView({ block: 'center' });
    here.current?.focus({ preventScroll: true });
  }, [openedId]);

  const row = (run: Run) => ({
    'data-run': run.id,
    className: cn('outline-none', run.id === openedId && 'bg-accent text-accent-foreground'),
    ...(run.id === openedId
      ? {
          'aria-current': true as const,
          tabIndex: -1,
          ref: (el: HTMLElement | null) => {
            here.current = el;
          },
        }
      : {}),
  });
  const note = (run: Run) => (run.errorCode === null ? null : said(refusalOf(run.errorCode), t));

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2">
      <h2 id={titleId} className="text-base font-bold">
        {t('history.title')}
      </h2>
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('history.empty')}</p>
      ) : phone ? (
        <ul className="flex flex-col gap-2.5">
          {shown.map((run) => {
            const { className, ...props } = row(run);
            return (
              <li
                key={run.id}
                {...props}
                className={cn(
                  'flex flex-col gap-1 rounded-xl border bg-card px-4 py-3 text-sm',
                  className,
                )}
              >
                <span className="font-semibold">{runWords(run, t)}</span>
                <span className="text-[13px] text-muted-foreground">
                  {dayWords(run.createdAt, i18n.language, true)}
                </span>
                {note(run) === null ? null : <span className="text-[13px]">{note(run)}</span>}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card text-card-foreground">
          <Table aria-labelledby={titleId}>
            <TableHeader>
              <TableRow>
                {(['what', 'state', 'day', 'note'] as const).map((c) => (
                  <TableHead key={c} className={TABLE_HEAD_CLASS}>
                    {t(`history.${c}`)}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((run) => (
                <TableRow key={run.id} {...row(run)}>
                  <TableCell className="px-3 font-semibold">{kindWords(run, t)}</TableCell>
                  <TableCell className="px-3">{doingWords(run, t)}</TableCell>
                  <TableCell className="px-3">
                    {dayWords(run.createdAt, i18n.language, true)}
                  </TableCell>
                  <TableCell className="px-3 whitespace-normal">{note(run)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}
