// The dialog that extends a trial without a card (`trials.extend`): the old end, how many days to
// add or the new end itself, the new end and a reason. It opens empty: the server has no default, so
// how long is always a person's choice. Days are added to the old end to the millisecond. The server
// keeps no version, so the end is read again before it is written over; an answer that got lost is
// looked up. Whether the trial may be extended is the server's answer.
import { useTranslation } from '@erp/i18n';
import { Input } from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api, errorCode, meQuery } from '../../api';
import { wholeNumber } from '../../routes/plans/queries';
import { ConfirmDialog, Field, issueKeys, issueText, REFUSALS } from '../page-parts';
import { useSameStaff } from '../same-staff';
import { canExtendTrial, DAY_MS, toLocal, useMoment, zone } from './billing-facts';
import { useReadNow } from './stage-form';

const NS = 'billingTab';

const addDays = (from: string, days: string): string | null => {
  const read = wholeNumber(days.trim());
  if (typeof read !== 'number') return null;
  const at = new Date(Date.parse(from) + read * DAY_MS);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
};

export function ExtendTrial({
  open,
  tenantId,
  trialEndsAt,
  name,
  onClose,
  onSaved,
}: {
  open: boolean;
  tenantId: string;
  /** The end of the trial as it was when the dialog opened. */
  trialEndsAt: string;
  name: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const when = useMoment();
  const me = useQuery(meQuery());
  const readNow = useReadNow(tenantId);
  const sameStaff = useSameStaff(open);
  const [from, setFrom] = useState(trialEndsAt);
  const [days, setDays] = useState('');
  /** A new end typed by hand; null: the old end plus the days. */
  const [typed, setTyped] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  /** What was sent and got no answer: it may be stored all the same, now or a moment later. */
  const unsure = useRef<{ until: string; reason: string } | null>(null);

  const byHand = typed === null ? null : new Date(typed);
  const until = byHand
    ? Number.isNaN(byHand.getTime())
      ? null
      : byHand.toISOString()
    : addDays(from, days);
  const read = days.trim() === '' ? null : wholeNumber(days.trim());
  // A number so large that no date comes of it is out of range too.
  const wrong = typeof read === 'string' ? read : read !== null && !until ? 'out_of_range' : null;
  // The server also takes an earlier end; this dialog extends and never shortens.
  const later = until !== null && Date.parse(until) > Date.parse(from);

  const send = async (reason: string) => {
    if (!until || !later) return;
    const now = await readNow();
    if (!now) return setProblem(t('billingTab.issue.unread'));
    const end = now.billing.trialEndsAt;
    if (!end || !canExtendTrial(now.billing)) {
      // Paid, overdue or closed since the dialog opened.
      await client.invalidateQueries({ queryKey: ['tenants'] });
      return setProblem(t('billingTab.issue.no_trial'));
    }
    if (end !== from) {
      const last = unsure.current;
      const written = now.billing.override;
      unsure.current = null;
      if (
        last &&
        Date.parse(last.until) === Date.parse(end) &&
        written?.reason === last.reason &&
        written.by === me.data?.staffId
      ) {
        // The one before this was stored after all: its days are not added a second time.
        if (last.until === until && last.reason === reason) {
          await client.invalidateQueries({ queryKey: ['tenants'] });
          return onSaved();
        }
        setFrom(end);
        if (typed === null) setDays('');
        return setProblem(t('billingTab.issue.arrived'));
      }
      setFrom(end);
      return setProblem(t('billingTab.issue.trialStale', { end: when(end) }));
    }
    try {
      await sameStaff();
      await api.trials.extend({ tenantId, until, reason });
    } catch (error) {
      if (REFUSALS.has(errorCode(error) ?? '')) {
        const issue = issueText(NS, error, ['until', 'reason']);
        const keys = [...Object.values(issue.fields), ...(issue.problem ? [issue.problem] : [])];
        // With a refused field the general line only says to look at it.
        const said = Object.keys(issue.fields).length > 0 ? keys.slice(0, -1) : keys;
        setProblem(said.map((k) => t(k)).join(' '));
        await client.invalidateQueries({ queryKey: ['tenants'] });
        return;
      }
      // No answer that says anything: the change may have arrived all the same.
      unsure.current = { until, reason };
      const after = await readNow();
      if (!after) return setProblem(t('billingTab.issue.unchecked'));
      const stored = after.billing.trialEndsAt;
      if (stored === from) return setProblem(t('pageParts.issue.unknown'));
      if (Date.parse(stored ?? '') !== Date.parse(until)) {
        return setProblem(t('billingTab.issue.unchecked'));
      }
    }
    await client.invalidateQueries({ queryKey: ['tenants'] });
    onSaved();
  };

  const confirm = (reason: string) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem(undefined);
    return send(reason).finally(() => {
      sending.current = false;
      setBusy(false);
    });
  };

  return (
    <ConfirmDialog
      open={open}
      title={t('billingTab.extendTrialTitle', { name })}
      text={t('billingTab.oldEnd', { end: when(from) })}
      confirm={t('billingTab.extendTrial')}
      reason={t('billingTab.reason')}
      busy={busy}
      problem={problem}
      confirmDisabled={!later}
      onConfirm={confirm}
      onClose={onClose}
    >
      <Field
        id="trial-days"
        label={t('billingTab.trialDays')}
        error={wrong ? t(issueKeys(NS, wrong)) : undefined}
      >
        {(control) => (
          <Input
            {...control}
            inputMode="numeric"
            autoComplete="off"
            value={days}
            onChange={(event) => {
              setDays(event.target.value);
              setTyped(null);
              setProblem(undefined);
            }}
          />
        )}
      </Field>
      <Field
        id="trial-until"
        label={t('billingTab.newEndInput')}
        help={t('billingTab.endHelp', { zone: zone() })}
      >
        {(control) => (
          <Input
            {...control}
            type="datetime-local"
            value={typed ?? toLocal(until)}
            onChange={(event) => {
              setTyped(event.target.value);
              setDays('');
              setProblem(undefined);
            }}
          />
        )}
      </Field>
      {/* Read out as it changes: it also says why the button below is off, which takes no focus. */}
      <p role="status" className="m-0 text-sm" data-slot="trial-new-end">
        {until === null
          ? t('billingTab.noNewEnd')
          : t(later ? 'billingTab.newEnd' : 'billingTab.notLater', { end: when(until) })}
      </p>
    </ConfirmDialog>
  );
}
