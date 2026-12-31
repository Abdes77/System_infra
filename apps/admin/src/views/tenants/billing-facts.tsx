// What the billing tab says about a customer: the state of the payment or the trial in words, the
// facts below it, and the pure rules the two forms share (the words of a state, the stage that new
// values would give, which trial may be extended). The server decides the stage; `stageAfter` only
// decides whether a form asks once more before it sends.
import type { BillingPolicy, Overrides } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import type { ReactNode } from 'react';

export const DAY_MS = 24 * 60 * 60 * 1000;

export type Billing = Overrides['billing'];
export type Stage = Billing['stage'];
/** The fields of `overrides.setStage` that change something; `null` gives one back to the policy. */
export type StageChange = {
  policy?: string | null;
  graceDays?: number | null;
  shutDays?: number | null;
  graceUntil?: string | null;
  shutUntil?: string | null;
};
export type PolicyRules = Pick<BillingPolicy, 'graceDays' | 'shutDays' | 'trialReadonlyDays'>;

export type StateWord =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'restricted'
  | 'trialEnded'
  | 'shut'
  | 'closed';

/** The words of `billingState`; a trial that ended without a payment is not "no payment overdue". */
export function billingState(billing: Billing): StateWord {
  const ended =
    billing.billingState === 'restricted' && !billing.pastDueSince && billing.trialEndsAt !== null;
  return ended ? 'trialEnded' : billing.billingState;
}

/**
 * The words of a customer whose subscription is over or set to end; null for any other, and while a
 * payment is overdue. Its state and stage are those of one that goes on paying.
 */
export function subscriptionState(
  billing: Billing,
): 'ended' | 'endedNoDate' | 'paidEnds' | 'trialEnds' | null {
  const { subscription, billingState: state } = billing;
  if (!subscription || (state !== 'active' && state !== 'trialing')) return null;
  if (subscription.ended) return subscription.at ? 'ended' : 'endedNoDate';
  return state === 'active' ? 'paidEnds' : 'trialEnds';
}

/** A trial without a card, running or just ended: the only one `trials.extend` takes. */
export function canExtendTrial(billing: Billing): boolean {
  if (!billing.trialEndsAt || billing.pastDueSince) return false;
  return billing.billingState === 'trialing'
    ? billing.restrictedAt !== null
    : billing.billingState === 'restricted';
}

/** A trial with a card: it ends in a charge, so there is nothing to extend. */
export const isCardTrial = (billing: Billing): boolean =>
  billing.billingState === 'trialing' && billing.restrictedAt === null && !!billing.trialEndsAt;

/**
 * The stage that `change` would give at `now`, by the rules of `platform_api.billing_state`.
 * `policy` is the policy that applies after the change. A number of days the change does not name
 * is the customer's present one.
 */
export function stageAfter(
  billing: Billing,
  change: StageChange,
  policy: PolicyRules,
  now: number,
): Stage {
  const days = (field: 'graceDays' | 'shutDays'): number => {
    const next = change[field];
    return next === undefined ? billing[field] : (next ?? policy[field]);
  };
  const until = (field: 'graceUntil' | 'shutUntil'): number | null => {
    const next = change[field] === undefined ? billing[field] : change[field];
    return next ? Date.parse(next) : null;
  };
  if (billing.pastDueSince) {
    const grace = days('graceDays');
    const restricted = until('graceUntil') ?? Date.parse(billing.pastDueSince) + grace * DAY_MS;
    const shut = until('shutUntil') ?? restricted + Math.max(days('shutDays') - grace, 0) * DAY_MS;
    return now < restricted ? 'past_due' : now < shut ? 'restricted' : 'shut';
  }
  // A card-less trial (running, ended or closed): it alone has these dates without a payment due.
  if (billing.trialEndsAt && billing.restrictedAt) {
    const end = Date.parse(billing.trialEndsAt);
    const close = until('shutUntil') ?? end + policy.trialReadonlyDays * DAY_MS;
    return now < end ? 'ok' : now < close ? 'restricted' : 'shut';
  }
  return billing.stage;
}

const RANK: Record<Stage, number> = { ok: 0, past_due: 1, restricted: 2, shut: 3 };

/**
 * The stage to ask about before `change` is sent: read-only or shut where the customer is less than
 * that now, else null. When the policy changes, a number of days that equals the old policy's may
 * be the policy's or the customer's own (the server does not say), so both are tried.
 */
export function stageToAsk(
  billing: Billing,
  change: StageChange,
  before: PolicyRules,
  after: PolicyRules,
  now: number,
): 'restricted' | 'shut' | null {
  const variants: StageChange[] = [change];
  if (change.policy !== undefined) {
    for (const field of ['graceDays', 'shutDays'] as const) {
      if (change[field] !== undefined || billing[field] !== before[field]) continue;
      variants.push(...variants.map((v) => ({ ...v, [field]: null })));
    }
  }
  let worst: Stage = 'ok';
  for (const variant of variants) {
    const stage = stageAfter(billing, variant, after, now);
    if (RANK[stage] > RANK[worst]) worst = stage;
  }
  if (worst !== 'restricted' && worst !== 'shut') return null;
  return RANK[worst] > RANK[billing.stage] ? worst : null;
}

/** A moment in the reader's language and zone, with the zone named; a dash where there is none. */
export function useMoment(): (iso: string | null) => string {
  const { t, i18n } = useTranslation('admin');
  const format = new Intl.DateTimeFormat(i18n.language, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });
  return (iso) => (iso ? format.format(new Date(iso)) : t('pageParts.none'));
}

/** Whole days left: of a payment that is due, else of a running trial, rounded up. */
function daysLeftOf(billing: Billing): number | null {
  if (billing.daysLeft !== null) return billing.daysLeft;
  if (billing.billingState !== 'trialing' || !billing.trialEndsAt) return null;
  return Math.max(0, Math.ceil((Date.parse(billing.trialEndsAt) - Date.now()) / DAY_MS));
}

/** An instant as the value of a `datetime-local` field, to the minute, in the reader's zone. */
export function toLocal(iso: string | null): string {
  if (!iso) return '';
  const at = new Date(iso);
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export const zone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

function Fact({ label, slot, children }: { label: string; slot: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd data-slot={slot} className="m-0 break-words">
        {children}
      </dd>
    </div>
  );
}

/** `policyName`: of the policy in force; `who`: the name of who changed the rules last. */
export function BillingFacts({
  billing,
  policyName,
  who,
}: {
  billing: Billing;
  policyName: string;
  who: string;
}) {
  const { t } = useTranslation('admin');
  const when = useMoment();
  const last = billing.override;
  const facts: [string, string, ReactNode][] = [
    [
      'state',
      'billing-state',
      t(`billingTab.states.${subscriptionState(billing) ?? billingState(billing)}`, {
        date: when(billing.subscription?.at ?? null),
      }),
    ],
    ['stage', 'billing-stage', t(`billingTab.stages.${billing.stage}`)],
    [
      'policy',
      'billing-policy',
      t(`billingTab.${billing.policy === null ? 'policyOfPlan' : 'policyOwn'}`, {
        name: policyName,
      }),
    ],
    ['trialEndsAt', 'billing-trial-ends', when(billing.trialEndsAt)],
    ['pastDueSince', 'billing-past-due', when(billing.pastDueSince)],
    // `lockAt` is the same day, but only of a payment that is due.
    ['restrictedAt', 'billing-restricted-at', when(billing.restrictedAt ?? billing.lockAt)],
    ['shutAt', 'billing-shut-at', when(billing.shutAt)],
    ['daysLeft', 'billing-days-left', daysLeftOf(billing) ?? t('pageParts.none')],
    ['graceDays', 'billing-grace-days', billing.graceDays],
    ['graceUntil', 'billing-grace-until', when(billing.graceUntil)],
    ['shutDays', 'billing-shut-days', billing.shutDays],
    ['shutUntil', 'billing-shut-until', when(billing.shutUntil)],
  ];
  return (
    <dl className="m-0 grid gap-4 sm:grid-cols-2">
      {facts.map(([label, slot, value]) => (
        <Fact key={slot} label={t(`billingTab.${label}`)} slot={slot}>
          {value}
        </Fact>
      ))}
      <Fact label={t('billingTab.lastChange')} slot="billing-last-change">
        {last ? (
          <>
            <span className="block">{t('billingTab.lastBy', { who, when: when(last.at) })}</span>
            <span className="block">
              {last.reason === null
                ? t('billingTab.noReason')
                : t('billingTab.lastReason', { reason: last.reason })}
            </span>
          </>
        ) : (
          t('billingTab.neverChanged')
        )}
      </Fact>
    </dl>
  );
}
