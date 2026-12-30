// The switch for restoring (QU19.7): the customer's feature `tenant_restore`, allowed and taken back
// with `overrides.setFeature`, each asked with the customer's name. A run whose feature is switched
// off can no longer be read, cancelled or finished, so "Stop allowing" is offered, and sent, only
// after the server said that the newest run has ended.
import type { RestoreRunDetail } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../../api';
import { issueText } from '../../page-parts';
import { useSameStaff } from '../../same-staff';
import { ConfirmCare } from '../confirm';
import { Link } from './link';

const FEATURE = 'tenant_restore';
const ENDED: ReadonlySet<RestoreRunDetail['state']> = new Set(['done', 'failed', 'cancelled']);

/** Where the newest run of a customer is kept while the tab is open. */
export const newestRunKey = (tenantId: string) => ['restore', 'newest', tenantId] as const;

const newestRun = (tenantId: string) => api.tenantRestore.list({ tenantId, limit: 1 });

/** The run that has not ended, when the newest one has not. */
const openRunOf = (page: Awaited<ReturnType<typeof newestRun>> | undefined) => {
  const newest = page?.rows[0];
  return newest && !ENDED.has(newest.state) ? newest : null;
};

/** Whether a call of `tenantRestore` was refused because restoring is switched off. */
export const isFeatureOff = (error: unknown): boolean =>
  (error as { data?: { reason?: unknown } } | null)?.data?.reason === 'feature_off';

export const runHref = (tenantId: string, runId: string) =>
  `/tenants/${tenantId}?tab=restore&run=${encodeURIComponent(runId)}`;

export function RestoreSwitch({
  tenantId,
  tenantName,
  enabled,
  inPlan,
  onSaid,
  onNavigate,
}: {
  tenantId: string;
  tenantName: string;
  enabled: boolean;
  /** The plan gives the feature, so that no override takes it away. */
  inPlan: boolean;
  onSaid: (said: string) => void;
  onNavigate: (href: string) => void;
}) {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const [asking, setAsking] = useState<'allow' | 'stop' | null>(null);
  // The question keeps its words while it fades out.
  const [asked, setAsked] = useState<'allow' | 'stop'>('allow');
  const guarded = enabled && !inPlan;
  const newest = useQuery({
    queryKey: newestRunKey(tenantId),
    queryFn: () => newestRun(tenantId),
    enabled: guarded,
    gcTime: 0,
    refetchOnMount: 'always',
  });
  const open = openRunOf(newest.data);
  const box = useRef<HTMLDivElement>(null);
  // Somebody else switched restoring off since: the customer is read again, and the tab says so.
  const off = isFeatureOff(newest.error);
  useEffect(() => {
    if (off) void client.invalidateQueries({ queryKey: ['tenants', 'overrides', tenantId] });
  }, [off, tenantId, client]);

  const sameStaff = useSameStaff(asking !== null);
  const change = useMutation({
    mutationFn: async (to: 'allow' | 'stop') => {
      if (to === 'stop') {
        // Read once more right before it is sent: a run may have begun since it was offered.
        // A read that is under way began before: its answer would not do.
        await client.cancelQueries({ queryKey: newestRunKey(tenantId) });
        const now = await client.fetchQuery({
          queryKey: newestRunKey(tenantId),
          queryFn: () => newestRun(tenantId),
          staleTime: 0,
        });
        // Not sent: the answer is in the cache, and the line below says why.
        if (openRunOf(now)) return false;
      }
      await sameStaff();
      await api.overrides.setFeature({
        tenantId,
        key: FEATURE,
        enabled: to === 'allow' ? true : null,
      });
      // The new state is read before the question closes, so that the focus finds its place.
      await client.invalidateQueries({ queryKey: ['tenants'] });
      return true;
    },
    onSuccess: (sent, to) => {
      if (sent) onSaid(t(`restore.switch.said.${to}`, { name: tenantName }));
      setAsking(null);
    },
    onError: (_, to) => {
      // A failed read of the guard is said where the button was, not in the question.
      if (to === 'stop' && client.getQueryState(newestRunKey(tenantId))?.status === 'error') {
        setAsking(null);
      }
    },
  });

  const ask = (to: 'allow' | 'stop') => {
    change.reset();
    onSaid('');
    setAsked(to);
    setAsking(to);
  };
  const problem = change.error === null ? null : issueText('restore', change.error).problem;

  let body = null;
  if (!enabled) {
    body = (
      <Button key="allow" type="button" className="self-start" onClick={() => ask('allow')}>
        {t('restore.switch.allow')}
      </Button>
    );
  } else if (inPlan) {
    body = <p className="m-0 text-sm">{t('restore.switch.fromPlan')}</p>;
  } else if (newest.isError) {
    body = (
      <div role="alert" data-slot="guard" className="flex flex-wrap items-center gap-3 text-sm">
        <p className="m-0">{t('restore.switch.unread')}</p>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            // The button goes away with the answer; the focus stays at its place.
            box.current?.focus();
            void newest.refetch();
          }}
        >
          {t('pageParts.retry')}
        </Button>
      </div>
    );
  } else if (open) {
    body = (
      <p data-slot="guard" className="m-0 text-sm">
        {t('restore.switch.open')}{' '}
        <Link href={runHref(tenantId, open.id)} onNavigate={onNavigate}>
          {t('restore.openRun')}
        </Link>
      </p>
    );
  } else if (newest.data) {
    body = (
      <Button
        key="stop"
        type="button"
        variant="outline"
        className="self-start"
        onClick={() => ask('stop')}
      >
        {t('restore.switch.stop')}
      </Button>
    );
  } else {
    body = (
      <span role="status" className="text-sm text-muted-foreground">
        {t('restore.switch.checking')}
      </span>
    );
  }

  return (
    <div
      ref={box}
      tabIndex={-1}
      data-slot="restore-switch"
      className="flex min-w-0 flex-col gap-2 outline-none"
    >
      {enabled ? <p className="m-0 text-sm font-semibold">{t('restore.switch.allowed')}</p> : null}
      {body}
      <ConfirmCare
        open={asking !== null}
        onClose={() => setAsking(null)}
        title={t(`restore.switch.title.${asked}`)}
        subject={t(`restore.switch.text.${asked}`)}
        names={[tenantName]}
        confirm={t(`restore.switch.${asked}`)}
        busy={change.isPending}
        problem={problem ? t(problem) : undefined}
        onConfirm={() => {
          if (asking) change.mutate(asking);
        }}
      />
    </div>
  );
}
