// The running trials (`trials.running`, requirement Q42.301): every company on a trial, the nearest last day
// first, with a way to the customer, where a trial is extended. The offer and the card of the filter stand
// in the address. Pages of 50, and no counting of all.
import type { Plan, RunningTrial, TrialOffer } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Label, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { LoadMore } from '../../views/care/keep-focus';
import { PageState, TableBox } from '../../views/page-parts';
import { Pills } from './filter-pills';
import { useOfferName } from './offer-fields';
import { daysLeft, offersQuery, runningQuery, type TrialsSearch } from './queries';
import { familyOf, rowsOf } from './versions';

export function RunningTrials({
  search,
  plans,
  onChoose,
}: {
  search: TrialsSearch;
  plans: readonly Plan[];
  onChoose: (patch: { offer?: string | undefined; card?: string | undefined }) => void;
}) {
  const { t } = useTranslation('admin');
  const nameOf = useOfferName();
  const trials = useInfiniteQuery(runningQuery(search));
  // For the names of the offers, and to say that one has no end. The trials stand there without it.
  const offers = useQuery({ ...offersQuery({}), refetchOnMount: false });
  const rows = rowsOf(offers.data?.offers ?? []);
  const chosen = rows.find(({ offer }) => familyOf(offer) === search.offer);
  const noEnd = chosen?.versions.every((version) => version.days === undefined) ?? false;
  const body = useRef<HTMLTableSectionElement>(null);
  const select = useRef<HTMLSelectElement>(null);

  // After "Show more" the reader goes on at the first company that is new, not behind the last one.
  const had = useRef<number | null>(null);
  const pages = trials.data?.pages.length ?? 0;
  useEffect(() => {
    if (had.current === null) return;
    body.current?.children[had.current]?.querySelector('a')?.focus();
    had.current = null;
  }, [pages]);

  const filtered = search.offer !== undefined || search.card !== undefined;
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex min-w-0 max-w-full flex-col gap-1">
          <Label htmlFor="running-offer">{t('trialsPage.offer')}</Label>
          <select
            ref={select}
            id="running-offer"
            className="h-9 max-w-full rounded-md border bg-transparent px-3 text-sm"
            value={search.offer ?? ''}
            onChange={(event) => onChoose({ offer: event.target.value || undefined })}
          >
            <option value="">{t('trialsPage.allOffers')}</option>
            {search.offer && !chosen ? (
              // Of the address, while the offers are not there or when there is none with this id.
              <option value={search.offer}>{t('trialsPage.offerOfAddress')}</option>
            ) : null}
            {rows
              // A draft has no trials; one that the address names is shown as what is chosen.
              .filter((row) => row.offer.status !== 'draft' || row === chosen)
              .map(({ offer }) => (
                <option key={familyOf(offer)} value={familyOf(offer)}>
                  {nameOf(offer, plans)}
                </option>
              ))}
          </select>
        </div>
        <Pills
          name="card"
          label={t('trialsPage.card')}
          all={t('trialsPage.cardAny')}
          value={search.card}
          options={[
            { value: 'yes', label: t('trialsPage.withCard') },
            { value: 'no', label: t('trialsPage.withoutCard') },
          ]}
          onChoose={(card) => onChoose({ card })}
        />
      </div>
      <PageState
        query={trials}
        loading={t('trialsPage.runningLoading')}
        failed={t('trialsPage.runningFailed')}
        empty={(data) => {
          if (data.pages.some((page) => page.trials.length > 0)) return null;
          const action = filtered
            ? {
                label: t('trialsPage.runningShowAll'),
                onSelect: () => {
                  // The button goes away with the empty list.
                  select.current?.focus();
                  onChoose({ offer: undefined, card: undefined });
                },
              }
            : undefined;
          if (noEnd) {
            return {
              title: t('trialsPage.runningNoEnd'),
              text: t('trialsPage.runningNoEndText'),
              action,
            };
          }
          return filtered
            ? { title: t('trialsPage.runningNoMatch'), text: t('trialsPage.noMatchText'), action }
            : { title: t('trialsPage.runningEmpty'), text: t('trialsPage.runningEmptyText') };
        }}
      >
        {(data) => (
          <>
            <TableBox wide label={t('trialsPage.running')}>
              <Table data-slot="running">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('trialsPage.customer')}</TableHead>
                    <TableHead>{t('trialsPage.plan')}</TableHead>
                    <TableHead>{t('trialsPage.offer')}</TableHead>
                    <TableHead>{t('trialsPage.card')}</TableHead>
                    <TableHead>{t('trialsPage.lastDay')}</TableHead>
                    <TableHead>{t('trialsPage.left')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody ref={body}>
                  {/* A trial whose end was moved between two pages can stand on both. */}
                  {[
                    ...new Map(
                      data.pages.flatMap((page) => page.trials).map((one) => [one.tenantId, one]),
                    ).values(),
                  ].map((trial) => (
                    <TrialRow key={trial.tenantId} trial={trial} plans={plans} rows={rows} />
                  ))}
                </TableBody>
              </Table>
            </TableBox>
            <LoadMore
              rows={body}
              label={t('trialsPage.showMore')}
              failed={t('trialsPage.moreFailed')}
              more={
                trials.hasNextPage
                  ? {
                      busy: trials.isFetchingNextPage,
                      failed: trials.isFetchNextPageError,
                      onLoad: () => {
                        had.current = body.current?.children.length ?? 0;
                        void trials.fetchNextPage();
                      },
                    }
                  : null
              }
            />
          </>
        )}
      </PageState>
    </>
  );
}

function TrialRow({
  trial,
  plans,
  rows,
}: {
  trial: RunningTrial;
  plans: readonly Plan[];
  rows: { offer: TrialOffer; versions: TrialOffer[] }[];
}) {
  const { t, i18n } = useTranslation('admin');
  const nameOf = useOfferName();
  // In the reader's own zone, as the customer's billing page and the customer's tab here say it.
  const day = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' });
  const family = trial.offer && rows.find((row) => familyOf(row.offer) === trial.offer?.family);
  // The list has them newest first; the first one that was made is version 1.
  const at = family?.versions.findIndex((version) => version.id === trial.offer?.id) ?? -1;
  const known = trial.offer?.title;
  const named = family
    ? nameOf(family.offer, plans)
    : (known?.[i18n.language] ?? Object.values(known ?? {})[0] ?? trial.offer?.code);
  const left = trial.lastDay === null ? undefined : daysLeft(trial.lastDay, Date.now());
  return (
    <TableRow data-trial={trial.tenantId}>
      <th scope="row" className="px-3 py-2 text-start align-middle">
        <Link
          to="/tenants/$tenantId"
          params={{ tenantId: trial.tenantId }}
          className="font-bold underline-offset-4 hover:underline max-md:flex max-md:min-h-11 max-md:items-center"
        >
          {trial.name}
        </Link>
      </th>
      <TableCell data-label={t('trialsPage.plan')}>
        {plans.find((plan) => plan.key === trial.planKey)?.name || trial.planKey}
      </TableCell>
      <TableCell data-label={t('trialsPage.offer')}>
        {named ?? t(trial.offer ? 'trialsPage.offerUnnamed' : 'trialsPage.noOffer')}
        {family && at >= 0 && family.versions.length > 1 ? (
          <span className="block text-[13px] text-muted-foreground">
            {t('trialsPage.versionNumber', {
              number: new Intl.NumberFormat(i18n.language).format(family.versions.length - at),
            })}
          </span>
        ) : null}
      </TableCell>
      <TableCell data-label={t('trialsPage.card')}>
        {t(trial.cardRequired ? 'trialsPage.withCard' : 'trialsPage.withoutCard')}
      </TableCell>
      <TableCell data-label={t('trialsPage.lastDay')}>
        {trial.lastDay === null ? t('trialsPage.noLastDay') : day.format(new Date(trial.lastDay))}
      </TableCell>
      {/* On a phone the label stands before the value, and alone it would say nothing. */}
      <TableCell data-label={left === undefined ? undefined : t('trialsPage.left')}>
        {left === undefined
          ? null
          : left === null
            ? t('trialsPage.leftOver')
            : left === 0
              ? t('trialsPage.leftToday')
              : t('trialsPage.leftDays', { count: left })}
      </TableCell>
    </TableRow>
  );
}
