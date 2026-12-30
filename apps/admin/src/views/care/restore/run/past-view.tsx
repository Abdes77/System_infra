// The past previews and restores of a customer (QU19.8), newest first: when, to which moment, what
// kind and how it stands. Who asked is in the opened run only. Everything comes by props (QU19.20).
import type { RestoreRunDetail } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button, cn } from '@erp/ui';
import { useRef } from 'react';
import { useFormat } from '../../../../routes/operations/format';
import { EmptyBox, PageState } from '../../../page-parts';
import { LoadMore, useKeepFocus } from '../../keep-focus';
import { Link } from '../link';
import { bothZones } from '../moment';

export type PastRun = Pick<RestoreRunDetail, 'id' | 'at' | 'dryRun' | 'state' | 'createdAt'>;

export interface PastViewProps {
  list: {
    data: readonly PastRun[] | undefined;
    error: unknown;
    isError: boolean;
    refetch: () => unknown;
  };
  /** The newest read failed: the old answer stays, and this is said. */
  stale: boolean;
  zone: string;
  /** The run that stands above. */
  opened: string | undefined;
  hrefOf: (runId: string) => string;
  onOpen: (runId: string, href: string) => void;
  more: { busy: boolean; failed: boolean; onLoad: () => void } | null;
}

export function PastView({ list, stale, zone, opened, hrefOf, onOpen, more }: PastViewProps) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  const rows = useRef<HTMLUListElement>(null);
  const keepFocus = useKeepFocus();
  return (
    <section
      {...keepFocus}
      data-slot="past-runs"
      aria-labelledby="past-runs-title"
      tabIndex={-1}
      className="flex min-w-0 flex-col gap-3 outline-none"
    >
      <h2 id="past-runs-title" className="m-0 text-base font-bold">
        {t('restoreRun.past.title')}
      </h2>
      <PageState
        query={list}
        ownNotice
        loading={t('restoreRun.past.loading')}
        failed={t('restoreRun.past.failed')}
      >
        {(runs) => (
          <>
            {stale ? (
              <div role="alert" data-slot="past-old" className="flex flex-wrap items-center gap-3">
                <p className="m-0 text-sm">{t('restoreRun.past.old')}</p>
                <Button type="button" variant="outline" onClick={() => void list.refetch()}>
                  {t('pageParts.retry')}
                </Button>
              </div>
            ) : null}
            {runs.length === 0 ? (
              <EmptyBox title={t('restoreRun.past.none')} text={t('restoreRun.past.noneText')} />
            ) : (
              <ul ref={rows} className="m-0 flex list-none flex-col gap-2 p-0">
                {runs.map((run) => {
                  const moment = bothZones(run.at, zone);
                  const kind = run.dryRun ? 'preview' : 'real';
                  return (
                    <li
                      key={run.id}
                      data-past={run.id}
                      aria-current={run.id === opened ? 'true' : undefined}
                      className={cn(
                        'flex min-w-0 flex-col gap-0.5 rounded-xl border bg-card p-3 text-sm wrap-anywhere',
                        run.id === opened && 'border-primary',
                      )}
                    >
                      <span className="font-semibold">
                        <Link href={hrefOf(run.id)} onNavigate={(href) => onOpen(run.id, href)}>
                          {t(`restoreRun.past.${kind}`, { local: moment.local })}
                        </Link>
                      </span>
                      <span className="text-muted-foreground">
                        {moment.utc === undefined
                          ? zone
                          : t('restoreRun.past.zones', { zone, utc: moment.utc })}
                      </span>
                      <span data-slot="past-state">{t(`restore.run.state.${run.state}`)}</span>
                      <span className="text-muted-foreground">
                        {t('restoreRun.past.asked', { time: when(run.createdAt) })}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </PageState>
      <LoadMore
        more={more}
        label={t('restoreRun.past.more')}
        failed={t('restoreRun.past.moreFailed')}
        rows={rows}
      />
    </section>
  );
}
