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

export type Subscription = NonNullable<Billing['subscription']>;
export type EndWords = {
  key: 'cancelled' | 'over' | 'closing' | 'ended' | 'endedNoDate' | 'held';
  at: string | null;
};

/** The day an overdue payment makes it read-only; null too when it ended, for such a debt decides nothing. */
export const lockDay = (billing: Billing): string | null =>
  billing.subscription?.ended ? null : billing.lockAt;

/**
 * The words of a subscription that is over or set to end, for the tab and for the overview; null
 * where there is none, and where a debt or the closing has the say. `shut` and `openUntil` are the
 * server's: a later day of staff is still to come while the workspace is not shut. "Cancelled" only of an
 * end that somebody asked for: not where Stripe ended it by itself, nor while the end may be the closing's.
 */
export function endWords(
  subscription: Subscription | undefined,
  { shut, debt, closed }: { shut: boolean; debt: boolean; closed: boolean },
): EndWords | null {
  if (!subscription) return null;
  const { ended, at, openUntil, held, cancelled, closing } = subscription;
  if (!ended) {
    const until = openUntil ?? at;
    if (debt || closed || !until) return null;
    return closing ? { key: 'closing', at: at ?? until } : { key: 'cancelled', at: until };
  }
  if (openUntil && !shut) return { key: cancelled === false ? 'over' : 'cancelled', at: openUntil };
  if (!at) return { key: 'endedNoDate', at: null };
  return { key: held ? 'held' : 'ended', at };
}

/** `endWords` of the answer of `overrides.get`; a closed workspace stays "Closed" in the tab. */
export function subscriptionState(billing: Billing): EndWords | null {
  if (billing.billingState === 'closed') return null;
  return endWords(billing.subscription, {
    shut: billing.stage === 'shut',
    debt: billing.pastDueSince !== null,
    closed: false,
  });
}

/** What is said of the data of a closed or ended workspace; only days that the server has. */
export function keptLines(
  keep: Billing['keep'],
  t: ReturnType<typeof useTranslation<'admin'>>['t'],
  when: (iso: string) => string,
): string[] {
  if (!keep) return [];
  return [
    ...(keep.until ? [t('billingTab.keptUntil', { date: when(keep.until) })] : []),
    ...(keep.pending ? [t('billingTab.deletedOn', { date: when(keep.pending) })] : []),
    // One that waits although the key is off was asked for by staff: its day says enough.
    ...(keep.autoDelete || keep.pending ? [] : [t('billingTab.notByItself')]),
  ];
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
  // Before the debt: an ended workspace that a debt does not decide about is open until the
  // latest of its own day and the two dates.
  const { subscription } = billing;
  if (subscription?.ended) {
    // Held, or ended on a day nobody knows: it stays open.
    if (subscription.held || !subscription.at) return 'ok';
    // Without its own day (closed, an older server) nothing is known to change.
    if (!subscription.ownUntil) return billing.stage;
    const end = Math.max(
      Date.parse(subscription.ownUntil),
      until('graceUntil') ?? 0,
      until('shutUntil') ?? 0,
    );
    return now < end ? 'ok' : 'shut';
  }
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
  if (billing.subscription?.ended) return null;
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

export function Fact({
  label,
  slot,
  children,
}: {
  label: string;
  slot: string;
  children: ReactNode;
}) {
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
  const { t, i18n } = useTranslation('admin');
  const when = useMoment();
  const last = billing.override;
  // By title and code, as the page of its plan calls it.
  const after = billing.offerAfterPlan;
  const afterTitle = after?.title?.[i18n.language] ?? Object.values(after?.title ?? {})[0];
  const afterName = after?.code
    ? afterTitle
      ? `${afterTitle} (${after.code})`
      : after.code
    : (afterTitle ?? after?.family);
  const ending = subscriptionState(billing);
  const data = keptLines(billing.keep, t, when);
  const facts: [string, string, ReactNode][] = [
    [
      'state',
      'billing-state',
      ending
        ? t(`billingTab.states.${ending.key}`, { date: when(ending.at) })
        : t(`billingTab.states.${billingState(billing)}`),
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
    ['restrictedAt', 'billing-restricted-at', when(billing.restrictedAt ?? lockDay(billing))],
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
      {after ? (
        <Fact label={t('billingTab.offerAfterPlan')} slot="billing-offer-after-plan">
          {t('billingTab.offerAfterPlanSince', { offer: afterName, date: when(after.since) })}
        </Fact>
      ) : null}
      {data.length > 0 ? (
        <Fact label={t('billingTab.data')} slot="billing-data-kept">
          {data.map((line) => (
            <span key={line} className="block">
              {line}
            </span>
          ))}
        </Fact>
      ) : null}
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
