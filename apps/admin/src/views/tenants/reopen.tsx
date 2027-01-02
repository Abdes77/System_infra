// Opens a closed workspace again (`tenants.reopen`): a reason and, for a trial without a card, until
// when it stays open (the server closes such a trial again at once without a new end, so it is asked
// for here and never guessed). What was seen is what is opened: the closing the dialog began with goes
// along, and the server refuses when somebody opened or closed the workspace since. Once its deletion
// has begun there is no button, only the sentence that says so.
import type { TenantDetail } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button, Input } from '@erp/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorCode, tenantQuery } from '../../api';
import { ConfirmDialog, Field, issueText, REFUSALS } from '../page-parts';
import { useSameStaff } from '../same-staff';
import { useMoment, zone } from './billing-facts';

const NS = 'reopen';

type Opened = Pick<TenantDetail, 'id' | 'name' | 'closedAt'> & {
  needsUntil: boolean;
  overdue: boolean;
  subscription: TenantDetail['billing']['subscription'];
};
/** What became of its subscription; undefined when it had none, or no answer said it. */
type Subscription = Answer['subscription'];
type Answer = Awaited<ReturnType<typeof api.tenants.reopen>>;
/** What the page says after it: also whether access had ended, so that nobody can use it yet. */
type Saved = (subscription: Subscription, shut: boolean) => void;

export function ReopenTenant({
  tenant,
  canSetTrialEnd,
  onSaved,
}: {
  tenant: TenantDetail;
  /** `billing.override`: without it a trial that needs a new end cannot be opened, and it says so. */
  canSetTrialEnd: boolean;
  onSaved: Saved;
}) {
  const { t } = useTranslation('admin');
  const when = useMoment();
  const keep = tenant.billing.keep;
  /** The workspace as it was when the dialog opened; the number draws each opening anew. */
  const [asked, setAsked] = useState<{ id: number; open: boolean; seen: Opened } | null>(null);
  const reopen = tenant.reopen;
  const ask = () =>
    setAsked((last) => ({
      id: (last?.id ?? 0) + 1,
      open: true,
      seen: {
        id: tenant.id,
        name: tenant.name,
        closedAt: tenant.closedAt,
        needsUntil: reopen?.needsUntil ?? false,
        overdue: tenant.billing.pastDueSince !== null,
        subscription: tenant.billing.subscription,
      },
    }));
  const close = () => setAsked((last) => (last ? { ...last, open: false } : last));
  return (
    <>
      {tenant.status !== 'closed' || !reopen ? null : (
        <div className="flex flex-col items-start gap-2" data-slot="tenant-reopen">
          <p className="m-0 text-sm">
            {t(reopen.deletionStarted ? 'reopen.deletionStarted' : 'reopen.kept', {
              when: when(tenant.closedAt),
            })}
          </p>
          {reopen.deletionStarted || !keep ? null : (
            <p className="m-0 text-sm" data-slot="reopen-data">
              {keep.until
                ? t('reopen.keptUntil', { date: when(keep.until) })
                : t('reopen.keptDays', { count: keep.days })}
              {keep.until && keep.autoDelete ? ` ${t('reopen.byItself')}` : ''}
            </p>
          )}
          {reopen.deletionStarted ? null : reopen.needsUntil && !canSetTrialEnd ? (
            <p className="m-0 text-sm" data-slot="reopen-no-right">
              {t('reopen.needsRight')}
            </p>
          ) : (
            <Button type="button" className="max-md:min-h-11" onClick={ask}>
              {t('reopen.open')}
            </Button>
          )}
        </div>
      )}
      {asked ? (
        <ReopenDialog
          key={asked.id}
          open={asked.open}
          seen={asked.seen}
          onClose={close}
          onSaved={(...saved) => {
            close();
            onSaved(...saved);
          }}
        />
      ) : null}
    </>
  );
}

function ReopenDialog({
  open,
  seen,
  onClose,
  onSaved,
}: {
  open: boolean;
  seen: Opened;
  onClose: () => void;
  onSaved: Saved;
}) {
  const { t } = useTranslation('admin');
  const when = useMoment();
  const client = useQueryClient();
  const sameStaff = useSameStaff(open);
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<string | undefined>();
  const [refused, setRefused] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const at = new Date(typed);
  const until = typed === '' || Number.isNaN(at.getTime()) ? null : at.toISOString();
  const refresh = () => client.invalidateQueries({ queryKey: ['tenants'] });

  /** The last paid day of a subscription that is over: it may stay shut when it is open again. */
  const endedAt = seen.subscription?.ended ? seen.subscription.at : null;
  /** Over, also where no day is known or a debt decides: no opening starts it again. */
  const over = seen.subscription != null && (seen.subscription.ended || !seen.subscription.at);

  /** What became of it, as far as the workspace read anew says, where the answer of the opening is lost. */
  const becameOf = (now: TenantDetail): Subscription => {
    const left = now.billing.subscription;
    if (!left) return seen.subscription && !over ? 'goes_on' : undefined;
    if (left.ended || !left.at) return 'ended';
    return left.closing === false ? 'ends' : 'pending';
  };
  const send = async (reason: string) => {
    let became: Subscription;
    let shut = false;
    try {
      await sameStaff();
      const opened = await api.tenants.reopen({
        tenantId: seen.id,
        reason,
        expectedClosedAt: seen.closedAt,
        ...(seen.needsUntil && until ? { until } : {}),
      });
      shut = opened.shut === true;
      became = opened.subscription;
    } catch (error) {
      if (REFUSALS.has(errorCode(error) ?? '')) {
        const issue = issueText(NS, error, seen.needsUntil ? ['until'] : []);
        setRefused(issue.fields.until && t(issue.fields.until));
        setProblem(issue.problem ? t(issue.problem) : undefined);
        await refresh();
        return;
      }
      // No answer that says anything: it may have been opened all the same.
      const now = await client
        .fetchQuery({ ...tenantQuery(seen.id), staleTime: 0, networkMode: 'always' })
        .catch(() => null);
      if (now?.status !== 'active') {
        return setProblem(t(now ? 'pageParts.issue.unknown' : 'reopen.issue.unchecked'));
      }
      shut = now.billing.locked && now.billing.subscription?.ended === true;
      became = becameOf(now);
    }
    await refresh();
    // Without Stripe's answer, or without any, one that was over is still over, not "set to end".
    onSaved(over && (became === undefined || became === 'pending') ? 'ended' : became, shut);
  };
  const confirm = (reason: string) => {
    setBusy(true);
    setProblem(undefined);
    setRefused(undefined);
    return send(reason).finally(() => setBusy(false));
  };

  return (
    <ConfirmDialog
      open={open}
      title={t('reopen.title', { name: seen.name })}
      text={
        // First: a debt from after the end shuts nothing.
        endedAt
          ? t('reopen.textEnded', { date: when(endedAt) })
          : t(seen.overdue ? 'reopen.textOverdue' : 'reopen.text')
      }
      confirm={t('reopen.open')}
      reason={t('reopen.reason')}
      busy={busy}
      problem={problem}
      confirmDisabled={seen.needsUntil && until === null}
      onConfirm={confirm}
      onClose={onClose}
    >
      {seen.subscription && !endedAt ? (
        <p className="m-0 text-sm" data-slot="reopen-payment">
          {over
            ? t('reopen.payment.ended')
            : t('reopen.payment.ends', { when: when(seen.subscription.at) })}
        </p>
      ) : null}
      {seen.needsUntil ? (
        <Field
          id="reopen-until"
          label={t('reopen.until')}
          required
          help={t('reopen.untilHelp', { zone: zone() })}
          error={refused}
        >
          {(control) => (
            <Input
              {...control}
              type="datetime-local"
              value={typed}
              onChange={(event) => {
                setTyped(event.target.value);
                setProblem(undefined);
                setRefused(undefined);
              }}
            />
          )}
        </Field>
      ) : null}
    </ConfirmDialog>
  );
}
