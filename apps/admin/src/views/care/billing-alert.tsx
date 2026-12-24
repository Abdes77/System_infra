// What staff do about an alert of a payment (TUI08: a second subscription, a payment nobody has
// anything for, a paid signup without a workspace), drawn on the alerts page and on the customer's
// health tab. The words are the page's own, not the server's `body`: they depend on the state and
// the reason, and an id that is missing (the text `none`) is said in words. Staff act in Stripe;
// nothing here sends anything there. Everything comes by props (QU19.20).
import type { AlertEntry } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useState } from 'react';

const IDS = {
  billing_duplicate: ['keptSubscriptionId', 'duplicateSubscriptionId', 'invoiceId'],
  billing_unattached: ['subscriptionId', 'invoiceId'],
  billing_unprovisioned: ['subscriptionId', 'invoiceId'],
} as const;
type BillingRule = keyof typeof IDS;

/** What happened, by the words of the rule; one that is not known here is shown as it is. */
const CAUSES: Record<BillingRule, { param: string; known: readonly string[] }> = {
  billing_duplicate: { param: 'kind', known: ['second_checkout', 'late_payment'] },
  billing_unattached: {
    param: 'reason',
    known: ['workspace_closed', 'other_customer', 'customer_of_another_workspace'],
  },
  billing_unprovisioned: { param: 'reason', known: ['address_taken', 'failed'] },
};
const STATES = ['not_cancelled_yet', 'cancelled', 'kept'] as const;

/** The rule when the alert is about a payment, else null. */
export const billingRule = (alert: AlertEntry): BillingRule | null =>
  Object.hasOwn(IDS, alert.rule) ? (alert.rule as BillingRule) : null;

export function BillingAlert({ alert }: { alert: AlertEntry }) {
  const { t } = useTranslation('admin');
  const rule = billingRule(alert);
  if (rule === null) return null;
  /** A value of the alert; null when the server had none. */
  const param = (name: string): string | null => {
    const value = alert.params[name];
    return value === undefined || value === 'none' || value === '' ? null : String(value);
  };
  const cause = param(CAUSES[rule].param);
  const knownCause = CAUSES[rule].known.find((known) => known === cause);
  const state = rule === 'billing_duplicate' ? param('state') : null;
  const knownState = STATES.find((known) => known === state);
  const invoice = param('invoiceId');
  const sentences = [
    knownCause
      ? t(`alerts.billing.${rule}.cause.${knownCause}`)
      : t(`alerts.billing.${rule}.cause.other`),
    ...(cause !== null && !knownCause ? [t('alerts.billing.unknownCause', { cause })] : []),
    ...(rule !== 'billing_duplicate'
      ? []
      : [
          knownState
            ? t(`alerts.billing.state.${knownState}`)
            : t('alerts.billing.state.other', { state: state ?? '?' }),
        ]),
  ];
  const settled = alert.resolvedAt !== null || knownState === 'kept';
  const steps = settled
    ? [t('alerts.billing.nothingToDo')]
    : [
        ...(rule === 'billing_duplicate' ? [] : [t(`alerts.billing.${rule}.next`)]),
        invoice === null
          ? t('alerts.billing.refundUnknown')
          : t('alerts.billing.refund', { invoice }),
        // Somebody has done that already: the page offers no button for it any more.
        ...(alert.acknowledgedAt === null ? [t('alerts.billing.thenAcknowledge')] : []),
      ];
  return (
    <div data-slot="billing-alert" className="flex w-full min-w-0 flex-col gap-3 text-sm">
      <p data-slot="billing-what" className="m-0 max-w-prose wrap-anywhere">
        {sentences.join(' ')}
      </p>
      <p data-slot="billing-next" className="m-0 max-w-prose font-semibold wrap-anywhere">
        {steps.join(' ')}
      </p>
      <dl className="m-0 flex min-w-0 flex-col gap-2">
        {IDS[rule].map((name) => {
          const id = param(name);
          const label = t(`alerts.billing.id.${name}`);
          return (
            <div key={name} data-id={name} className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-[13px] text-muted-foreground">{label}</dt>
              <dd className="m-0 min-w-0">
                {id === null ? t('alerts.billing.notKnown') : <CopyId id={id} label={label} />}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

/** An id as text that can be selected, and a button that copies it and says so. */
function CopyId({ id, label }: { id: string; label: string }) {
  const { t } = useTranslation('admin');
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = async () => {
    // Emptied first, so that a second copy is read out too.
    setState('idle');
    try {
      await navigator.clipboard.writeText(id);
      setState('copied');
    } catch {
      setState('failed');
    }
  };
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      <code dir="ltr" className="min-w-0 break-all select-all">
        {id}
      </code>
      <Button
        type="button"
        variant="outline"
        aria-label={t('alerts.billing.copyNamed', { label, id })}
        onClick={() => void copy()}
      >
        {t('alerts.billing.copy')}
      </Button>
      <span role="status">{state === 'idle' ? '' : t(`alerts.billing.${state}`, { label })}</span>
    </span>
  );
}
