// The restore tab of a customer for whom restoring is switched off (QU19.7): past runs may exist
// and cannot be read, which is said first and always; what the audit log last says of each stands
// below for who may read it. Everything comes by props (QU19.20).
import type { AuditEntry } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useRef } from 'react';
import { useFormat } from '../../../routes/operations/format';
import { lastKnownRuns } from './last-known';
import { Link } from './link';

/** The actions that have words; any other is shown as it is. */
const ACTIONS: Record<string, string> = {
  'tenant.restore.requested': 'requested',
  'tenant.restore.previewed': 'previewed',
  'tenant.restore.applied': 'applied',
  'tenant.restore.failed': 'failed',
  'tenant.restore.cancelled': 'cancelled',
};

export interface OffViewProps {
  /** null for a reader who may not read the audit log. */
  log: {
    data: { items: readonly AuditEntry[]; nextCursor: string | null } | undefined;
    isError: boolean;
    onRetry: () => void;
  } | null;
  /** The run that the address names. */
  opened: string | undefined;
  /** How a staff member is called here. */
  staffName: (staffId: string) => string;
  auditHref: string;
  onNavigate: (href: string) => void;
}

export function OffView({ log, opened, staffName, auditHref, onNavigate }: OffViewProps) {
  const { t } = useTranslation('admin');
  const section = useRef<HTMLElement>(null);
  return (
    <section
      ref={section}
      data-slot="restore-off"
      aria-labelledby="restore-off-title"
      tabIndex={-1}
      className="flex min-w-0 flex-col gap-3 outline-none"
    >
      <h2 id="restore-off-title" className="m-0 text-base font-bold">
        {t('restore.off.title')}
      </h2>
      <p className="m-0 text-sm">{t('restore.off.text')}</p>
      {log === null ? (
        <p className="m-0 text-sm text-muted-foreground">{t('restore.off.noPermission')}</p>
      ) : log.data === undefined ? (
        log.isError ? (
          <div role="alert" className="flex flex-wrap items-center gap-3">
            <p className="m-0 text-sm text-destructive">{t('restore.off.failed')}</p>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                // The button goes away while the log is read again; the focus stays at its place.
                section.current?.focus();
                log.onRetry();
              }}
            >
              {t('pageParts.retry')}
            </Button>
          </div>
        ) : (
          <span role="status" className="text-sm text-muted-foreground">
            {t('restore.off.loading')}
          </span>
        )
      ) : (
        <LastKnown
          data={log.data}
          opened={opened}
          staffName={staffName}
          auditHref={auditHref}
          onNavigate={onNavigate}
        />
      )}
    </section>
  );
}

function LastKnown({
  data,
  opened,
  staffName,
  auditHref,
  onNavigate,
}: Omit<OffViewProps, 'log'> & { data: NonNullable<NonNullable<OffViewProps['log']>['data']> }) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  const runs = lastKnownRuns(data.items, opened);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 className="m-0 text-sm font-semibold">{t('restore.off.fromLog')}</h3>
      {runs.length === 0 ? (
        <p className="m-0 text-sm">{t('restore.off.logNamesNone')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {runs.map((run) => {
            const known = ACTIONS[run.action];
            return (
              <li
                key={run.runId}
                data-run={run.runId}
                className="flex min-w-0 flex-col gap-0.5 rounded-xl border bg-card p-3 text-sm wrap-anywhere"
              >
                <span className="font-semibold">
                  {t('restore.run.name', { id: run.runId.slice(-8) })}
                  {run.runId === opened ? ` (${t('restore.off.opened')})` : ''}
                </span>
                <span>{known ? t(`restore.off.action.${known}`) : run.action}</span>
                <span className="text-muted-foreground">
                  {t('restore.utc', { time: when(run.at) })}
                  {run.staffId === null ? '' : `, ${staffName(run.staffId)}`}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {data.nextCursor === null ? null : (
        <p className="m-0 text-sm">
          <Link href={auditHref} onNavigate={onNavigate}>
            {t('restore.off.older')}
          </Link>
        </p>
      )}
    </div>
  );
}
