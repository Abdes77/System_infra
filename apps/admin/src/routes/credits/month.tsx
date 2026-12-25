// `/credits/<month>`: one month and its tenants (paged). The buttons of `credits.manage` compute,
// apply, hold or release the month and waive a computed credit with a reason. Computing and
// applying are done a page at a time: the page asks again with `after: next` until the answer
// says `done`, shows its progress, and lists the tenants a page could not do (`failed`). Applying
// asks once for a confirmation.
import type { CreditRow } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
import { api, meQuery } from '../../api';
import { conflictReason } from '../../views/page-parts';
import { useSameStaff } from '../../views/same-staff';
import { formatMinor, issueKey, monthRowsQuery, monthStateQuery, when } from './queries';

type Failure = { tenantId: string; code: string };
type Run = {
  kind: 'compute' | 'apply';
  pages: number;
  applied: number;
  failed: Failure[];
  finished: boolean;
};

export function CreditsMonthPage({ month }: { month: string }) {
  const { t, i18n } = useTranslation('admin');
  const queryClient = useQueryClient();
  const me = useQuery(meQuery());
  const state = useQuery(monthStateQuery(month));
  const rows = useInfiniteQuery(monthRowsQuery(month));
  const [run, setRun] = useState<Run | null>(null);
  const [confirm, setConfirm] = useState(false);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['credits'] });
  };
  const work = useMutation({
    mutationFn: async (kind: Run['kind']) => {
      let after: string | undefined;
      const current: Run = { kind, pages: 0, applied: 0, failed: [], finished: false };
      setRun({ ...current });
      for (;;) {
        // Every page is a call of its own: the rest is only for the one who asked, not for whoever is
        // signed in by then.
        if (after && (await api.staff.me()).staffId !== me.data?.staffId) {
          throw new Error('credits: another member of staff is signed in');
        }
        const page = after ? { month, after } : { month };
        const answer =
          kind === 'compute' ? await api.credits.compute(page) : await api.credits.apply(page);
        current.pages += 1;
        current.failed = [...current.failed, ...answer.failed];
        if ('applied' in answer) current.applied += answer.applied;
        setRun({ ...current });
        if (answer.done || answer.next === null || answer.next === after) break;
        after = answer.next;
      }
      setRun({ ...current, finished: true });
    },
    onSettled: refresh,
  });
  const hold = useMutation({
    mutationFn: (held: boolean) => api.credits.hold({ month, held }),
    onSettled: refresh,
  });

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
  const items: CreditRow[] = rows.data?.pages.flatMap((page) => page.items) ?? [];
  const nameOf = (id: string) => items.find((row) => row.tenantId === id)?.name || id;
  const busy = work.isPending;

  if (rows.isError || (state.isSuccess && state.data === null)) {
    return (
      <section role="alert" className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold">{t('creditsPage.monthNotFound')}</h1>
        <Link to="/credits" className="underline">
          {t('creditsPage.back')}
        </Link>
      </section>
    );
  }
  const info = state.data;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="link" className="px-0">
          <Link to="/credits">{t('creditsPage.back')}</Link>
        </Button>
      </div>
      <h1 className="text-xl font-semibold">{t('creditsPage.monthTitle', { month })}</h1>
      {info ? (
        <div className="flex flex-col gap-1 text-sm" data-slot="credit-month-summary">
          <p className="m-0">
            {t('creditsPage.summary', { pct: info.availabilityPct, tenants: info.tenants })}
            {' · '}
            {t(`creditsPage.sourceName.${info.source}`)}
          </p>
          <p className="m-0">
            {t('creditsPage.computed')}: {when(info.computedAt, i18n.language)}
            {' · '}
            {t('creditsPage.applied')}: {when(info.appliedAt, i18n.language)}
          </p>
          <p className="m-0">
            {t('creditsPage.totals')}:{' '}
            {info.totals.length === 0
              ? t('creditsPage.none')
              : info.totals
                  .map((total) => formatMinor(total.creditMinor, total.currency, i18n.language))
                  .join(', ')}
          </p>
          {info.held ? (
            <p role="status" data-slot="credit-held" className="m-0 font-medium">
              {t('creditsPage.heldBadge')}
            </p>
          ) : null}
        </div>
      ) : null}

      {canManage ? (
        <div className="flex flex-wrap items-center gap-3" data-slot="credit-actions">
          <Button type="button" disabled={busy} onClick={() => work.mutate('compute')}>
            {t('creditsPage.compute')}
          </Button>
          <Button type="button" disabled={busy} onClick={() => setConfirm(true)}>
            {t('creditsPage.apply')}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy || hold.isPending || !info}
            onClick={() => hold.mutate(!info?.held)}
          >
            {info?.held ? t('creditsPage.release') : t('creditsPage.hold')}
          </Button>
        </div>
      ) : null}
      {canManage ? (
        <Dialog open={confirm} onOpenChange={setConfirm}>
          <DialogContent closeLabel={t('common:close')}>
            <DialogHeader>
              <DialogTitle>{t('creditsPage.applyTitle', { month })}</DialogTitle>
              <DialogDescription>{t('creditsPage.applyDescription')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirm(false)}>
                {t('creditsPage.cancel')}
              </Button>
              <Button
                disabled={busy}
                onClick={() => {
                  setConfirm(false);
                  work.mutate('apply');
                }}
              >
                {t('creditsPage.applyConfirm')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}

      {run ? (
        <p role="status" data-slot="credit-progress" className="m-0 text-sm">
          {run.finished
            ? run.kind === 'compute'
              ? t('creditsPage.finishedCompute')
              : t('creditsPage.finishedApply', { applied: run.applied })
            : run.kind === 'compute'
              ? t('creditsPage.progressCompute', { count: run.pages })
              : t('creditsPage.progressApply', { count: run.pages, applied: run.applied })}
        </p>
      ) : null}
      {run && run.failed.length > 0 ? (
        <section role="alert" data-slot="credit-failed" className="flex flex-col gap-1">
          <h2 className="m-0 text-base font-semibold text-destructive">
            {t('creditsPage.failedTitle')}
          </h2>
          <ul className="m-0 text-sm">
            {run.failed.map((failure) => (
              <li key={`${failure.tenantId}-${failure.code}`} data-tenant-id={failure.tenantId}>
                {t('creditsPage.failedItem', {
                  tenant: nameOf(failure.tenantId),
                  code: failure.code,
                })}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {work.isError ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t(issueKey(work.error))}
        </p>
      ) : null}
      {hold.isError ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t(issueKey(hold.error))}
        </p>
      ) : null}

      <h2 className="m-0 text-lg font-semibold">{t('creditsPage.rows')}</h2>
      <Table data-slot="credit-rows">
        <TableHeader>
          <TableRow>
            <TableHead>{t('creditsPage.tenant')}</TableHead>
            <TableHead>{t('creditsPage.fee')}</TableHead>
            <TableHead>{t('creditsPage.creditPercent')}</TableHead>
            <TableHead>{t('creditsPage.credit')}</TableHead>
            <TableHead>{t('creditsPage.state')}</TableHead>
            <TableHead>{t('creditsPage.appliedAt')}</TableHead>
            <TableHead>{t('creditsPage.reason')}</TableHead>
            {canManage ? <TableHead>{t('creditsPage.actions')}</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((row) => (
            <TableRow key={row.tenantId} data-tenant-id={row.tenantId} data-state={row.state}>
              <TableCell>{row.name || row.tenantId}</TableCell>
              <TableCell>{formatMinor(row.feeMinor, row.currency, i18n.language)}</TableCell>
              <TableCell>{t('creditsPage.pct', { value: row.creditPct })}</TableCell>
              <TableCell>{formatMinor(row.creditMinor, row.currency, i18n.language)}</TableCell>
              <TableCell>{t(`creditsPage.stateName.${row.state}`)}</TableCell>
              <TableCell>{when(row.appliedAt, i18n.language)}</TableCell>
              <TableCell>{row.reason ?? ''}</TableCell>
              {canManage ? (
                <TableCell>
                  {row.state === 'computed' ? (
                    <WaiveButton month={month} row={row} disabled={busy} onDone={refresh} />
                  ) : null}
                </TableCell>
              ) : null}
            </TableRow>
          ))}
          {rows.data && items.length === 0 ? (
            <TableRow>
              <TableCell colSpan={canManage ? 8 : 7} className="text-center text-muted-foreground">
                {t('creditsPage.noRows')}
              </TableCell>
            </TableRow>
          ) : null}
        </TableBody>
      </Table>
      {rows.hasNextPage ? (
        <Button
          type="button"
          variant="outline"
          className="w-fit"
          disabled={rows.isFetchingNextPage}
          onClick={() => rows.fetchNextPage()}
        >
          {t('creditsPage.loadMore')}
        </Button>
      ) : null}
    </div>
  );
}

/** The button of one computed row: asks for a reason, then waives the credit. */
function WaiveButton({
  month,
  row,
  disabled,
  onDone,
}: {
  month: string;
  row: CreditRow;
  disabled: boolean;
  onDone: () => Promise<void>;
}) {
  const { t } = useTranslation('admin');
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const name = row.name || row.tenantId;
  const sameStaff = useSameStaff(open);
  const waive = useMutation({
    // Else the failed check waits, with the reason, for a connection.
    networkMode: 'always',
    mutationFn: async () => {
      // The reason is stored as the one's who typed it, or not at all.
      await sameStaff();
      return api.credits.waive({ tenantId: row.tenantId, month, reason: reason.trim() });
    },
    onSuccess: async () => {
      setOpen(false);
      setReason('');
      await onDone();
    },
  });
  const refusal = conflictReason(waive.error);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        aria-label={t('creditsPage.waiveName', { name })}
        onClick={() => {
          waive.reset();
          setOpen(true);
        }}
      >
        {t('creditsPage.waive')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={t('common:close')}>
          <DialogHeader>
            <DialogTitle>{t('creditsPage.waiveTitle', { name })}</DialogTitle>
            <DialogDescription>{t('creditsPage.waiveDescription')}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`waive-${row.tenantId}`}>{t('creditsPage.waiveReason')}</Label>
            <Input
              id={`waive-${row.tenantId}`}
              maxLength={500}
              autoComplete="off"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
            {waive.isError ? (
              <p role="alert" className="text-sm text-destructive">
                {t(
                  /^(other_staff|who_unread)$/.test(refusal ?? '')
                    ? `pageParts.issue.${refusal}`
                    : issueKey(waive.error),
                )}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('creditsPage.cancel')}
            </Button>
            <Button
              disabled={waive.isPending || reason.trim() === ''}
              onClick={() => waive.mutate()}
            >
              {t('creditsPage.waiveConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
