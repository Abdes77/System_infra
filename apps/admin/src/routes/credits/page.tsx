// `/credits`: the months of the service credits (newest first, "Load more" for older ones), the
// form that types the availability of a month, and the schedule of bands. Everyone with
// `credits.read` sees the months and the schedule; the form and the band editor need
// `credits.manage` (the server refuses the writes of anyone else anyway).
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { api, errorCode, meQuery } from '../../api';
import { knownStaffId } from '../../staff-session';
import { formatMinor, issueKey, monthsQuery, when } from './queries';
import { ScheduleSection } from './schedule';

export function CreditsPage() {
  const { t, i18n } = useTranslation('admin');
  const me = useQuery(meQuery());
  const months = useInfiniteQuery(monthsQuery());
  const permissions = me.data?.permissions ?? [];
  if (me.data && !permissions.includes('credits.read')) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">{t('creditsPage.title')}</h1>
        <p role="alert" className="m-0 text-sm">
          {t('creditsPage.notAllowed')}
        </p>
      </div>
    );
  }
  const canManage = permissions.includes('credits.manage');
  const items = months.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-xl font-semibold">{t('creditsPage.title')}</h1>
      <section className="flex flex-col gap-3" data-slot="credit-months">
        <h2 className="m-0 text-lg font-semibold">{t('creditsPage.months')}</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('creditsPage.month')}</TableHead>
              <TableHead>{t('creditsPage.availability')}</TableHead>
              <TableHead>{t('creditsPage.source')}</TableHead>
              <TableHead>{t('creditsPage.held')}</TableHead>
              <TableHead>{t('creditsPage.computed')}</TableHead>
              <TableHead>{t('creditsPage.applied')}</TableHead>
              <TableHead>{t('creditsPage.tenants')}</TableHead>
              <TableHead>{t('creditsPage.totals')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((month) => (
              <TableRow key={month.month} data-month={month.month}>
                <TableCell>
                  <Link
                    to="/credits/$month"
                    params={{ month: month.month }}
                    className="underline underline-offset-4"
                  >
                    {month.month}
                  </Link>
                </TableCell>
                <TableCell>{t('creditsPage.pct', { value: month.availabilityPct })}</TableCell>
                <TableCell>{t(`creditsPage.sourceName.${month.source}`)}</TableCell>
                <TableCell>{month.held ? t('creditsPage.yes') : t('creditsPage.no')}</TableCell>
                <TableCell>{when(month.computedAt, i18n.language)}</TableCell>
                <TableCell>{when(month.appliedAt, i18n.language)}</TableCell>
                <TableCell>{month.tenants}</TableCell>
                <TableCell>
                  {month.totals.length === 0
                    ? t('creditsPage.none')
                    : month.totals
                        .map((total) =>
                          formatMinor(total.creditMinor, total.currency, i18n.language),
                        )
                        .join(', ')}
                </TableCell>
              </TableRow>
            ))}
            {months.data && items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="text-center text-muted-foreground">
                  {t('creditsPage.noMonths')}
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
        {months.hasNextPage ? (
          <Button
            type="button"
            variant="outline"
            className="w-fit"
            disabled={months.isFetchingNextPage}
            onClick={() => months.fetchNextPage()}
          >
            {t('creditsPage.loadMore')}
          </Button>
        ) : null}
      </section>
      {canManage ? <UptimeForm /> : null}
      <ScheduleSection canManage={canManage} />
    </div>
  );
}

/** Types the availability of a month that is over, with an optional note (`credits.setUptime`). */
function UptimeForm() {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [month, setMonth] = useState('');
  const [pct, setPct] = useState('');
  const [note, setNote] = useState('');
  /** Who typed the note, whoever is signed in when it is sent. */
  const [typedBy, setTypedBy] = useState<string | undefined>(undefined);
  const [local, setLocal] = useState(false);
  const save = useMutation({
    mutationFn: (input: {
      month: string;
      availabilityPct: number;
      note: string;
      staffId?: string;
    }) => api.credits.setUptime(input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['credits'] });
    },
    onError: (error) => {
      // Somebody else is signed in by now: the page learns who. (A held month is a conflict too.)
      if (errorCode(error) === 'CONFLICT') {
        void queryClient.invalidateQueries({ queryKey: meQuery().queryKey });
      }
    },
  });
  const submit = () => {
    const value = Number(pct.trim().replace(',', '.'));
    if (pct.trim() === '' || !Number.isFinite(value)) return setLocal(true);
    setLocal(false);
    const staffId = typedBy ?? knownStaffId();
    save.mutate({ month: month.trim(), availabilityPct: value, note: note.trim(), staffId });
  };
  return (
    <section className="flex flex-col gap-3" data-slot="credit-uptime">
      <h2 className="m-0 text-lg font-semibold">{t('creditsPage.uptimeTitle')}</h2>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="credit-month">{t('creditsPage.uptimeMonth')}</Label>
          <Input
            id="credit-month"
            className="w-40"
            placeholder="2026-10"
            autoComplete="off"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="credit-availability">{t('creditsPage.uptimeAvailability')}</Label>
          <Input
            id="credit-availability"
            className="w-40"
            inputMode="decimal"
            autoComplete="off"
            value={pct}
            onChange={(e) => setPct(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="credit-note">{t('creditsPage.uptimeNote')}</Label>
          <Input
            id="credit-note"
            className="w-64"
            maxLength={500}
            autoComplete="off"
            value={note}
            onChange={(e) => {
              setTypedBy(knownStaffId());
              setNote(e.target.value);
            }}
          />
        </div>
        <Button type="submit" disabled={save.isPending}>
          {t('creditsPage.uptimeSave')}
        </Button>
      </form>
      {save.isSuccess ? (
        <p role="status" className="m-0 text-sm">
          {t('creditsPage.uptimeSaved', { month: save.data.month })}
        </p>
      ) : null}
      {local ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('creditsPage.issue.out_of_range')}
        </p>
      ) : null}
      {save.isError ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t(issueKey(save.error))}
        </p>
      ) : null}
    </section>
  );
}
