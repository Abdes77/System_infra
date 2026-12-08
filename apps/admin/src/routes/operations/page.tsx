// `/operations`: the background jobs for staff: the workers, the queues, the waiting pointers and
// the failed jobs. Needs `jobs.read`; Retry and Discard need `jobs.manage`.
import { useTranslation } from '@erp/i18n';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import { meQuery } from '../../api';
import { Failures } from './failures';
import { Overview } from './overview';
import { overviewQuery } from './queries';
import { Toast, type ToastMessage } from './toast';

export function OperationsPage() {
  const { t } = useTranslation('admin');
  const me = useQuery(meQuery());
  const permissions = me.data?.permissions ?? [];
  const canRead = permissions.includes('jobs.read');
  const overview = useQuery({ ...overviewQuery(), enabled: canRead });
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const counter = useRef(0);
  const notify = useCallback((message: Omit<ToastMessage, 'id'>) => {
    counter.current += 1;
    setToast({ ...message, id: counter.current });
  }, []);
  const done = useCallback(() => setToast(null), []);

  if (me.isError) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">{t('operations.title')}</h1>
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('operations.loadFailed')}
        </p>
      </div>
    );
  }
  if (!me.data) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">{t('operations.title')}</h1>
        <p role="status" className="m-0 text-sm text-muted-foreground">
          {t('operations.loading')}
        </p>
      </div>
    );
  }
  if (!canRead) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">{t('operations.title')}</h1>
        <p role="alert" className="m-0 text-sm">
          {t('operations.notAllowed')}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t('operations.title')}</h1>
      <h2 className="m-0 text-lg font-semibold">{t('operations.background')}</h2>
      {overview.isError ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('operations.loadFailed')}
        </p>
      ) : overview.data ? (
        // The time of the answer, not of the render: a refresh with the same data (workers that
        // stopped, nothing else moving) renders again only because this time changed.
        <Overview overview={overview.data} now={overview.dataUpdatedAt} />
      ) : (
        <p role="status" className="m-0 text-sm text-muted-foreground">
          {t('operations.loading')}
        </p>
      )}
      <Failures canManage={permissions.includes('jobs.manage')} notify={notify} />
      <Toast toast={toast} onDone={done} />
    </div>
  );
}
