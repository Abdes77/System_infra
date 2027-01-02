// What came of each offer (`trials.offers.figures`, requirement Q42.302): who signed up, which companies
// there are and which pay. One question for all offers, asked once the list of offers is there; the list
// never waits for it and stays usable when it fails.
import type { OfferFigures, TrialOffer } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useRef } from 'react';
import { TableBox } from '../../views/page-parts';
import { figuresQuery } from './queries';
import { familyOf, type OfferRow } from './versions';

const FIGURES = ['signups', 'workspaces', 'paying'] as const;

/**
 * The figures by offer, for these versions; none of them: nothing is asked. `over`: nothing more is on its
 * way, so a number that is not there stays away. `problem`: what to say under the table: the numbers could
 * not be read, those that stand there are old, or the answer knows nothing of one of the versions.
 */
export function useFigures(versions: readonly TrialOffer[], again = true) {
  const query = useQuery({
    ...figuresQuery(),
    enabled: versions.length > 0,
    refetchOnMount: again,
  });
  const of = new Map((query.data?.offers ?? []).map((offer) => [offer.family, offer]));
  const over = !query.isFetching && (query.isError || query.data !== undefined);
  const complete = versions.every((version) =>
    of.get(familyOf(version))?.versions.some((one) => one.id === version.id),
  );
  const problem = !over
    ? null
    : !complete
      ? 'trialsPage.figuresFailed'
      : query.isError
        ? 'pageParts.refreshFailed'
        : null;
  return { of, over, problem, retry: () => void query.refetch() };
}
export type Figures = ReturnType<typeof useFigures>;

export function FigureHeads() {
  const { t } = useTranslation('admin');
  return FIGURES.map((name) => (
    <TableHead key={name} className="text-end">
      {t(`trialsPage.figure.${name}`)}
    </TableHead>
  ));
}

/** The three numbers of an offer or of a version, each with a place of the same height while it is not there. */
export function FigureCells({
  figures,
  over,
}: {
  figures: OfferFigures['all'] | undefined;
  over: boolean;
}) {
  const { t, i18n } = useTranslation('admin');
  const number = new Intl.NumberFormat(i18n.language);
  return FIGURES.map((name) => (
    <TableCell
      key={name}
      data-figure={name}
      data-label={t(`trialsPage.figure.${name}`)}
      className="text-end tabular-nums"
    >
      {figures ? (
        number.format(figures[name])
      ) : (
        <>
          <span aria-hidden="true" className="text-muted-foreground">
            {over ? '–' : '…'}
          </span>
          <span className="sr-only">
            {t(over ? 'trialsPage.figuresFailed' : 'trialsPage.figuresLoading')}
          </span>
        </>
      )}
    </TableCell>
  ));
}

/**
 * Beside what is used of an offer with a limit: the places that are taken and not used yet, by payment pages
 * that are open and by paid signups whose company is still to come. Without any, or while nobody knows,
 * nothing.
 */
export function PlacesTaken({ figures }: { figures: OfferFigures | undefined }) {
  const { t } = useTranslation('admin');
  return (['held', 'waiting'] as const).map((name) => {
    const count = figures?.[name] ?? 0;
    return count > 0 ? (
      <span key={name} data-places={name} className="block text-[13px] text-muted-foreground">
        {t(`trialsPage.${name}`, { count })}
      </span>
    ) : null;
  });
}

/** Under the table: how is counted, and, when the numbers could not be read, why and "Try again". */
export function FiguresNote({ problem, retry }: Pick<Figures, 'problem' | 'retry'>) {
  const { t } = useTranslation('admin');
  const box = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={box}
      tabIndex={-1}
      className="flex flex-col gap-2 text-sm text-muted-foreground outline-none"
    >
      {problem ? (
        <div
          role="alert"
          data-slot="figures-failed"
          className="flex flex-wrap items-center gap-3 text-destructive"
        >
          {t(problem)}
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              // The button goes away while it is asked again; the focus stays at its place.
              box.current?.focus();
              retry();
            }}
          >
            {t('pageParts.retry')}
          </Button>
        </div>
      ) : null}
      <p className="m-0">{t('trialsPage.figuresHelp')}</p>
    </div>
  );
}

/** The numbers of each version of an offer, newest first, for its drawer; nothing for an offer with one. */
export function VersionFigures({ row: { versions } }: { row: OfferRow }) {
  const { t, i18n } = useTranslation('admin');
  // The list behind the drawer has just asked; only what failed there is asked for again.
  const figures = useFigures(versions.length > 1 ? versions : [], false);
  const number = new Intl.NumberFormat(i18n.language);
  const day = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });
  if (versions.length < 2) return null;
  return (
    <section data-slot="version-figures" className="flex flex-col gap-2">
      <h3 className="m-0 text-sm font-semibold">{t('trialsPage.versionFigures')}</h3>
      <TableBox label={t('trialsPage.versionFigures')}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('trialsPage.version')}</TableHead>
              <FigureHeads />
            </TableRow>
          </TableHeader>
          <TableBody>
            {versions.map((version, at) => (
              <TableRow key={version.id} data-version-figures={version.id}>
                <th scope="row" className="px-3 py-2 text-start text-sm font-normal">
                  {t('trialsPage.versionNumber', { number: number.format(versions.length - at) })}
                  <span className="block text-[13px] text-muted-foreground">
                    {day.format(new Date(version.createdAt))}
                  </span>
                </th>
                <FigureCells
                  figures={figures.of
                    .get(familyOf(version))
                    ?.versions.find((one) => one.id === version.id)}
                  over={figures.over}
                />
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableBox>
      <FiguresNote {...figures} />
      <p className="m-0 text-sm text-muted-foreground">{t('trialsPage.versionFiguresHelp')}</p>
    </section>
  );
}
