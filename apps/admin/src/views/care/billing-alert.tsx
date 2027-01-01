// What staff do about an alert of a payment (TUI08: a second subscription, a payment nobody has
// anything for, a payment that fits no signup, a paid signup without a workspace), drawn on the
// alerts page and on the customer's health tab. The words are the page's own, not the server's
// `body`: they depend on the state and the reason, and an id that is missing (the text `none`) is
// said in words. Money is never returned by itself: staff act in Stripe, and nothing here sends
// anything there. A state or reason that is not known here is shown as it came, and then nothing is
// told to be refunded, only to be looked at. Everything comes by props (QU19.20).
import type { AlertEntry } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useState } from 'react';

/** The ids each rule brings, in the order they are shown. */
const IDS = {
  billing_duplicate: ['keptSubscriptionId', 'duplicateSubscriptionId', 'invoiceId'],
  billing_unattached: ['subscriptionId', 'invoiceId'],
  billing_unprovisioned: ['signupId', 'subscriptionId', 'invoiceId'],
  billing_unmatched: ['sessionId', 'signupId', 'subscriptionId', 'invoiceId'],
  billing_end_refused: ['subscriptionId'],
} as const;
type BillingRule = keyof typeof IDS;

const KINDS = ['second_checkout', 'late_payment'] as const;
const STATES = ['not_cancelled_yet', 'cancelled', 'kept'] as const;
const REASONS = {
  billing_unattached: ['workspace_closed', 'other_customer', 'customer_of_another_workspace'],
  billing_unprovisioned: ['address_taken', 'failed'],
  billing_unmatched: ['other_reference', 'unknown_signup', 'other_subscription', 'other_purchase'],
  billing_end_refused: ['refused', 'no_answer', 'back_refused', 'back_no_answer', 'ends_too_early'],
} as const;

/** The reasons whose own words say all of what to do about the money. */
const WHOLE: readonly string[] = ['failed', 'other_reference', 'other'];

/** The rule when the alert is about a payment, else null. */
export const billingRule = (alert: AlertEntry): BillingRule | null =>
  Object.hasOwn(IDS, alert.rule) ? (alert.rule as BillingRule) : null;

/** A value of the alert as text; null when the server had none and wrote `none`. */
function param(alert: AlertEntry, name: string): string | null {
  const value = alert.params[name];
  return value === undefined || value === 'none' || value === '' ? null : String(value);
}

/** The customer an alert is about, or null, also when the server knew none and wrote `none`. */
export function customerOf(alert: AlertEntry): string | null {
  if (alert.subjectKind !== 'tenant') return null;
  return alert.subjectId === 'none' || alert.subjectId === '' ? null : alert.subjectId;
}

/** A closed alert that a person closed by hand carries this mark; one that ended by itself none. */
export const closedByStaff = (alert: AlertEntry): boolean =>
  alert.resolvedAt !== null && alert.params.resolvedBy === 'staff';

/** The reason of an alert as this page knows it; `other` for one that it does not know. */
function reasonOf(alert: AlertEntry, rule: Exclude<BillingRule, 'billing_duplicate'>): string {
  const cause = param(alert, 'reason');
  const reason = (REASONS[rule] as readonly string[]).find((known) => known === cause);
  // A payment for a workspace that staff deleted meanwhile comes as another reference without signup.
  return reason === 'other_reference' && param(alert, 'signupId') === null
    ? 'workspace_deleted'
    : (reason ?? 'other');
}

/**
 * What the question before closing names: the subscription that has to be cancelled by then, null
 * when it is not known, and whether the payment may have been properly for something else, so that
 * nothing is cancelled. null for an alert that is about no payment.
 */
export function paymentToSettle(
  alert: AlertEntry,
): { subscription: string | null; mayStay: boolean } | null {
  const rule = billingRule(alert);
  // Of an end at Stripe no payment is to be settled: the general question fits it.
  if (rule === null || rule === 'billing_end_refused') return null;
  if (rule === 'billing_duplicate') {
    return { subscription: param(alert, 'duplicateSubscriptionId'), mayStay: false };
  }
  return {
    subscription: param(alert, 'subscriptionId'),
    mayStay: ['other_reference', 'other'].includes(reasonOf(alert, rule)),
  };
}

/**
 * `billing_price_differs`: a plan could not be sold. No payment was made, so it is none of the rules
 * above and closing it asks for nothing to be cancelled; the plan it leads to, or null.
 */
export const priceAlertPlan = (alert: AlertEntry): string | null =>
  alert.rule === PRICE_RULE ? param(alert, 'planKey') : null;
export const PRICE_RULE = 'billing_price_differs';
const PRICE_REASONS = ['archived', 'differs', 'missing'] as const;

function PriceDiffers({ alert, elsewhere }: { alert: AlertEntry; elsewhere: boolean }) {
  const { t } = useTranslation('admin');
  const cause = param(alert, 'reason');
  const reason = PRICE_REASONS.find((known) => known === cause) ?? 'other';
  const plan = priceAlertPlan(alert) ?? t('alerts.billing.notKnown');
  const next =
    alert.resolvedAt !== null
      ? [t(closedByStaff(alert) ? 'alerts.billing.closedByStaff' : 'alerts.billing.nothingToDo')]
      : [
          t(`alerts.billing.${PRICE_RULE}.next.${reason}`),
          ...(alert.resolvable === true
            ? [t(elsewhere ? 'alerts.billing.thenCloseThere' : 'alerts.billing.thenClose')]
            : []),
        ];
  return (
    <div data-slot="billing-alert" className="flex w-full min-w-0 flex-col gap-3 text-sm">
      <p data-slot="billing-what" className="m-0 max-w-prose wrap-anywhere">
        {[
          t(`alerts.billing.${PRICE_RULE}.cause.${reason}`, { plan }),
          ...(cause !== null && reason === 'other'
            ? [t('alerts.billing.unknownCause', { cause })]
            : []),
        ].join(' ')}
      </p>
      <p data-slot="billing-next" className="m-0 max-w-prose font-semibold wrap-anywhere">
        {next.join(' ')}
      </p>
    </div>
  );
}

/** `elsewhere`: drawn on a page that has no button for the alert, only the way to it. */
export function BillingAlert({
  alert,
  elsewhere = false,
}: {
  alert: AlertEntry;
  elsewhere?: boolean;
}) {
  if (alert.rule === PRICE_RULE) return <PriceDiffers alert={alert} elsewhere={elsewhere} />;
  const rule = billingRule(alert);
  if (rule === null) return null;
  return <Payment alert={alert} rule={rule} elsewhere={elsewhere} />;
}

function Payment({
  alert,
  rule,
  elsewhere,
}: {
  alert: AlertEntry;
  rule: BillingRule;
  elsewhere: boolean;
}) {
  const { t } = useTranslation('admin');
  const told = useTold(alert, rule, elsewhere);
  return (
    <div data-slot="billing-alert" className="flex w-full min-w-0 flex-col gap-3 text-sm">
      <p data-slot="billing-what" className="m-0 max-w-prose wrap-anywhere">
        {told.what.join(' ')}
      </p>
      <p data-slot="billing-next" className="m-0 max-w-prose font-semibold wrap-anywhere">
        {told.next.join(' ')}
      </p>
      {told.stays ? (
        <p data-slot="billing-stays" className="m-0 max-w-prose wrap-anywhere">
          {told.stays}
        </p>
      ) : null}
      <dl className="m-0 flex min-w-0 flex-col gap-2">
        {/* A workspace that is known has its name and its link beside this. */}
        {(rule === 'billing_duplicate' || rule === 'billing_unattached') &&
        customerOf(alert) === null ? (
          <div data-id="workspace" className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-[13px] text-muted-foreground">
              {t('alerts.billing.id.workspace')}
            </dt>
            <dd className="m-0 min-w-0">{t('alerts.billing.notKnown')}</dd>
          </div>
        ) : null}
        {IDS[rule].map((name) => {
          const id = param(alert, name);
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

/** What happened, what to do, and why nobody can close it by hand where that is so. */
type Told = { what: string[]; next: string[]; stays?: string | undefined };

function useTold(alert: AlertEntry, rule: BillingRule, elsewhere: boolean): Told {
  const { t } = useTranslation('admin');
  const settled = alert.resolvedAt !== null;
  const invoice = param(alert, 'invoiceId');
  const refund = (which: 'second' | 'late' | 'every' | 'decide') =>
    invoice === null
      ? t(`alerts.billing.refundUnknown.${which}`)
      : t(`alerts.billing.refund.${which}`, { invoice });
  const unknown = (cause: string | null, known: string | undefined) =>
    cause !== null && known === undefined ? [t('alerts.billing.unknownCause', { cause })] : [];
  const closed = [
    t(closedByStaff(alert) ? 'alerts.billing.closedByStaff' : 'alerts.billing.nothingToDo'),
  ];
  // Closed with a note where the server says so, and `noteSays` what must not be missing in it. Else
  // only acknowledged, and not again once somebody has: the page offers no button for it any more.
  const last = (noteSays?: 'late' | 'other_reference') =>
    alert.resolvable === true
      ? [
          ...(noteSays ? [t(`alerts.billing.noteSays.${noteSays}`)] : []),
          t(elsewhere ? 'alerts.billing.thenCloseThere' : 'alerts.billing.thenClose'),
        ]
      : alert.acknowledgedAt === null
        ? [t('alerts.billing.thenAcknowledge')]
        : [];

  if (rule === 'billing_duplicate') {
    const cause =
      param(alert, 'kind') ?? (alert.code === 'billing_duplicate_late' ? 'late_payment' : null);
    const kind = KINDS.find((known) => known === cause);
    const state = param(alert, 'state');
    const knownState = STATES.find((known) => known === state);
    const pending = !settled && knownState === 'not_cancelled_yet';
    // Closed without word of the cancellation: nobody tries it again, so that is not claimed, and
    // the state is shown as it came.
    const unsettled = settled && knownState !== 'cancelled' && knownState !== 'kept';
    return {
      what: [
        t(`alerts.billing.billing_duplicate.cause.${kind ?? 'other'}`),
        ...unknown(cause, kind),
        knownState && !unsettled
          ? t(`alerts.billing.state.${knownState}`)
          : t('alerts.billing.state.other', { state: state ?? '?' }),
      ],
      next: unsettled
        ? [...(closedByStaff(alert) ? closed : []), t('alerts.billing.closedUnsettled')]
        : settled || knownState === 'kept'
          ? closed
          : [
              ...(pending ? [t('alerts.billing.cancelFirst')] : []),
              refund(
                knownState === undefined || kind === undefined
                  ? 'decide'
                  : kind === 'late_payment'
                    ? 'late'
                    : 'second',
              ),
              ...last(knownState !== undefined && kind === 'late_payment' ? 'late' : undefined),
            ],
      stays: pending ? t('alerts.billing.stays.not_cancelled_yet') : undefined,
    };
  }

  const cause = param(alert, 'reason');
  const told = reasonOf(alert, rule);
  if (rule === 'billing_end_refused') {
    const code = param(alert, 'code');
    return {
      what: [
        t(`alerts.billing.billing_end_refused.cause.${told}`),
        ...unknown(cause, told === 'other' ? undefined : told),
        ...(code === null ? [] : [t('alerts.billing.billing_end_refused.code', { code })]),
      ],
      next: settled
        ? [
            t(
              closedByStaff(alert)
                ? 'alerts.billing.billing_end_refused.closedByStaff'
                : 'alerts.billing.nothingToDo',
            ),
          ]
        : [
            t(`alerts.billing.billing_end_refused.next.${told}`),
            t('alerts.billing.billing_end_refused.keepDebt'),
            t('alerts.billing.billing_end_refused.closes'),
          ],
    };
  }
  const whole = WHOLE.includes(told);
  const subscription = param(alert, 'subscriptionId');
  return {
    what: [
      t(`alerts.billing.${rule}.cause.${told}`),
      ...unknown(cause, told === 'other' ? undefined : told),
      ...(settled || subscription === null || told === 'failed' || told === 'other'
        ? []
        : [t('alerts.billing.goesOn', { subscription })]),
    ],
    next: settled
      ? closed
      : [
          t(`alerts.billing.${rule}.next.${told}`),
          ...(whole ? [] : [refund('every')]),
          ...last(told === 'other_reference' ? told : undefined),
        ],
    stays: !settled && told === 'failed' ? t('alerts.billing.stays.failed') : undefined,
  };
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
