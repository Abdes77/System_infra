// The failed jobs with their state filter; an open failure has Retry and Discard for a staff
// member who holds `jobs.manage` (the server refuses the others anyway).
import type { JobFailureEntry, JobFailureState } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorCode } from '../../api';
import { EmptyState } from '../../views/shell';
import { useFormat } from './format';
import { failuresQuery } from './queries';
import type { ToastMessage } from './toast';

const SELECT =
  'h-9 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring';
const FILTERS = ['open', 'retried', 'discarded', 'all'] as const;
type Filter = (typeof FILTERS)[number];
const REASONS = ['scheduled', 'not_open', 'tenant_gone', 'dispatch_not_configured', 'event_gone'];

/** The reason of a refused Retry or Discard (`data.reason` of a CONFLICT), when it is one we know. */
function reasonOf(error: unknown): string | undefined {
  const reason = (error as { data?: { reason?: unknown } } | null)?.data?.reason;
  return typeof reason === 'string' && REASONS.includes(reason) ? reason : undefined;
}

export function Failures({
  canManage,
  notify,
}: {
  canManage: boolean;
  notify: (message: Omit<ToastMessage, 'id'>) => void;
}) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>('open');
  const state: JobFailureState | null = filter === 'all' ? null : filter;
  const query = useInfiniteQuery(failuresQuery(state));
  const rows = query.data?.pages.flatMap((p) => p.rows) ?? [];

  const act = useMutation({
    mutationFn: async ({ action, id }: { action: 'retry' | 'discard'; id: string }) => {
      if (action === 'retry') await api.jobs.retry({ id });
      else await api.jobs.discard({ id });
    },
    onSuccess: (_, { action }) =>
      notify({
        kind: 'ok',
        text: action === 'retry' ? t('operations.retried') : t('operations.discarded'),
      }),
    onError: (error) => {
      const reason = reasonOf(error);
      notify({
        kind: 'error',
        text: reason
          ? t(`operations.refused.${reason}`)
          : errorCode(error) === 'FORBIDDEN'
            ? t('operations.refused.forbidden')
            : t('operations.actionFailed'),
      });
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ['operations'] });
    },
  });

  return (
    <section className="flex flex-col gap-3" aria-labelledby="operations-failures">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h3 id="operations-failures" className="m-0 text-base font-semibold">
          {t('operations.failures')}
        </h3>
        <label className="flex items-center gap-2 text-sm">
          {t('operations.state')}
          <select
            aria-label={t('operations.state')}
            className={SELECT}
            value={filter}
            onChange={(e) => setFilter(e.target.value as Filter)}
          >
            {FILTERS.map((key) => (
              <option key={key} value={key}>
                {t(`operations.states.${key}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {query.isError ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('operations.loadFailed')}
        </p>
      ) : query.isPending ? (
        <p role="status" className="m-0 text-sm text-muted-foreground">
          {t('operations.loading')}
        </p>
      ) : rows.length === 0 ? (
        <EmptyState title={t('operations.noFailures')} />
      ) : (
        <Table data-slot="operations-failures">
          <TableHeader>
            <TableRow>
              <TableHead>{t('operations.failedAt')}</TableHead>
              <TableHead>{t('operations.queue')}</TableHead>
              <TableHead>{t('operations.job')}</TableHead>
              <TableHead>{t('operations.tenant')}</TableHead>
              <TableHead>{t('operations.attempts')}</TableHead>
              <TableHead>{t('operations.error')}</TableHead>
              <TableHead>{t('operations.state')}</TableHead>
              {canManage ? <TableHead>{t('operations.actions')}</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row: JobFailureEntry) => (
              <TableRow key={row.id} data-failure={row.id} data-state={row.state}>
                <TableCell>{when(row.failedAt)}</TableCell>
                <TableCell>{row.queue}</TableCell>
                <TableCell>{row.job}</TableCell>
                <TableCell>{row.tenantId ?? t('operations.none')}</TableCell>
                <TableCell>{row.attempts}</TableCell>
                <TableCell>
                  <span className="font-medium">{row.code}</span>
                  <span className="block max-w-md break-words text-muted-foreground">
                    {row.message}
                  </span>
                </TableCell>
                <TableCell>{t(`operations.states.${row.state}`)}</TableCell>
                {canManage ? (
                  <TableCell>
                    {row.state === 'open' ? (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          disabled={act.isPending}
                          onClick={() => act.mutate({ action: 'retry', id: row.id })}
                        >
                          {t('operations.retry')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={act.isPending}
                          onClick={() => act.mutate({ action: 'discard', id: row.id })}
                        >
                          {t('operations.discard')}
                        </Button>
                      </div>
                    ) : null}
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {query.hasNextPage ? (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          disabled={query.isFetchingNextPage}
          onClick={() => query.fetchNextPage()}
        >
          {t('operations.more')}
        </Button>
      ) : null}
    </section>
  );
}
