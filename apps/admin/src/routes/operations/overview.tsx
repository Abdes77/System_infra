// The overview of the background jobs: the workers, the queues and the waiting pointers.
import type { JobsOverview } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import { useFormat } from './format';

/** A worker or staff heartbeat younger than this means jobs run as they should. */
export const WORKER_FRESH_SECONDS = 30;

/** True when no worker has been seen in the last 30 seconds. */
export function noWorkerSeen(overview: JobsOverview, now: number): boolean {
  return !overview.workers.some((w) => now - Date.parse(w.seenAt) < WORKER_FRESH_SECONDS * 1000);
}

/** `now` is the time the overview was read (`dataUpdatedAt` of its query). */
export function Overview({ overview, now }: { overview: JobsOverview; now: number }) {
  const { t } = useTranslation('admin');
  const { age, when } = useFormat();
  return (
    <div className="flex flex-col gap-4" data-slot="operations-overview">
      {noWorkerSeen(overview, now) ? (
        <p role="alert" data-slot="no-worker" className="m-0 text-sm text-destructive">
          {t('operations.noWorker')}
        </p>
      ) : null}

      <section className="flex flex-col gap-2" aria-labelledby="operations-workers">
        <h3 id="operations-workers" className="m-0 text-base font-semibold">
          {t('operations.workers')}
        </h3>
        <Table data-slot="operations-workers">
          <TableHeader>
            <TableRow>
              <TableHead>{t('operations.kind')}</TableHead>
              <TableHead>{t('operations.queues')}</TableHead>
              <TableHead>{t('operations.build')}</TableHead>
              <TableHead>{t('operations.lastSeen')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {overview.workers.map((w) => (
              <TableRow key={w.id} data-worker-kind={w.kind}>
                <TableCell>{w.kind}</TableCell>
                <TableCell>{w.queues.join(', ')}</TableCell>
                <TableCell>{w.build ?? t('operations.none')}</TableCell>
                <TableCell>{when(w.seenAt)}</TableCell>
              </TableRow>
            ))}
            {overview.workers.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="text-center text-muted-foreground">
                  {t('operations.noWorkers')}
                </TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </section>

      <section className="flex flex-col gap-2" aria-labelledby="operations-queues">
        <h3 id="operations-queues" className="m-0 text-base font-semibold">
          {t('operations.queuesTitle')}
        </h3>
        <Table data-slot="operations-queues">
          <TableHeader>
            <TableRow>
              <TableHead>{t('operations.queue')}</TableHead>
              <TableHead>{t('operations.waiting')}</TableHead>
              <TableHead>{t('operations.running')}</TableHead>
              <TableHead>{t('operations.oldestWaiting')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {overview.queues.map((q) => (
              <TableRow key={q.name} data-queue={q.name}>
                <TableCell>{q.name}</TableCell>
                <TableCell>{q.queued}</TableCell>
                <TableCell>{q.active}</TableCell>
                <TableCell>
                  {q.queued > 0 ? age(q.oldestQueuedSeconds) : t('operations.none')}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <section className="flex flex-col gap-1" aria-labelledby="operations-due">
        <h3 id="operations-due" className="m-0 text-base font-semibold">
          {t('operations.pointers')}
        </h3>
        <p data-slot="operations-due" className="m-0 text-sm">
          {t('operations.pointersCount', { count: overview.due.count })}
          {overview.due.oldestSeconds > 0
            ? ` ${t('operations.pointersOldest', { age: age(overview.due.oldestSeconds) })}`
            : ''}
        </p>
      </section>
    </div>
  );
}
