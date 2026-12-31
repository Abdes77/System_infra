// The trial as `/billing` shows it (TUI08, QU08.10): which kind it is, how many days are left and,
// with a card that was not cancelled, when it is charged. The days are the only thing counted here; no
// amount, no right.
import { useTranslation } from '@erp/i18n';
import type { api } from '../../api';

type Status = Awaited<ReturnType<typeof api.billing.status>>;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days until the trial ends, rounded up and at least 0. */
export function daysLeftOf(trialEndsAt: string, now: Date): number {
  return Math.max(0, Math.ceil((Date.parse(trialEndsAt) - now.getTime()) / DAY_MS));
}

/** Whether the trial ends on the present day, as the user's own time zone counts days. */
export function endsTodayOf(trialEndsAt: string, now: Date): boolean {
  return new Date(trialEndsAt).toDateString() === now.toDateString();
}

/**
 * `cardless`: a running trial that becomes read-only unless payment is added (`readOnlyAt` set).
 * `card`: a running trial of a subscription, charged by itself (`readOnlyAt` null).
 * `ended`: a card-less trial that is over. `null`: no trial, or an answer without these fields.
 */
export type Trial = 'cardless' | 'card' | 'ended' | null;

export function trialOf(status: Status): Trial {
  if (!status.trialEndsAt || status.pastDueSince) return null;
  if (status.state === 'restricted') return 'ended';
  if (status.state !== 'trialing') return null;
  if (status.readOnlyAt === null) return 'card';
  return status.readOnlyAt ? 'cardless' : null;
}

export function TrialLines({ status }: { status: Status }) {
  const { t, i18n } = useTranslation('billing');
  const trial = trialOf(status);
  if (!trial || !status.trialEndsAt) return null;
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
    new Date(status.trialEndsAt),
  );
  if (trial === 'ended') {
    return (
      <p data-slot="trial" className="m-0 text-sm">
        {t('trial.ended', { date })}
      </p>
    );
  }
  const now = new Date();
  const days = daysLeftOf(status.trialEndsAt, now);
  // On the last day itself "1 day left" would promise a day more than there is.
  const today = days === 0 || endsTodayOf(status.trialEndsAt, now);
  return (
    <div data-slot="trial" className="flex flex-col gap-1 text-sm">
      <p className="m-0">
        {today ? t('trial.endsToday') : t('trial.daysLeft', { count: days, date })}
      </p>
      {trial === 'card' && !status.endsAt ? (
        <p className="m-0">{t('trial.charged', { date })}</p>
      ) : null}
    </div>
  );
}
