// The section of the workspace form that holds the terms: its heading, and while there are none,
// why. New terms are announced (`aria-live`); after a refusal they take the focus.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import type { Ref } from 'react';
import { TermsView } from './offer-terms';
import type { Terms } from './terms';

export function TermsSection({
  ref,
  terms,
  problem,
  waiting,
  invalidSeats,
  changed,
  codeGivesNothing,
  onRetry,
}: {
  ref: Ref<HTMLElement>;
  /** Absent: not read for what the form says now. */
  terms: Terms | undefined;
  /** Why they could not be read, as a key of `billing.signup`; `generic`: no answer says it. */
  problem: string | null;
  waiting: boolean;
  invalidSeats: boolean;
  /** `start` refused the terms shown before. */
  changed: boolean;
  /** The form holds a code, and the answer is that without one. */
  codeGivesNothing: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation('billing');
  // A refusal that another try can end; the others need another entry or nothing at all.
  const again =
    problem === 'generic' || problem === 'tooManyTries' || problem === 'standardUnavailable';
  return (
    <section
      id="signup-terms"
      data-slot="signup-terms"
      ref={ref}
      tabIndex={-1}
      aria-labelledby="signup-terms-title"
      aria-live="polite"
      className="flex min-w-0 flex-col gap-2 border-t border-border pt-4 text-sm"
    >
      <h2 id="signup-terms-title" className="text-base font-medium">
        {t('signup.termsTitle')}
      </h2>
      {changed ? (
        <p role="alert" className="font-medium text-destructive">
          {t('signup.termsChanged')}
        </p>
      ) : null}
      {codeGivesNothing ? (
        <p className="font-medium text-destructive">{t('signup.offerGone')}</p>
      ) : null}
      {invalidSeats ? <p>{t('signup.seatsInvalid')}</p> : null}
      {waiting ? (
        <p role="status" data-slot="signup-terms-loading" className="text-muted-foreground">
          {t('signup.termsLoading')}
        </p>
      ) : null}
      {problem ? (
        <p role="alert" className="text-destructive">
          {t(`signup.${problem === 'generic' ? 'termsFailed' : problem}`)}
        </p>
      ) : null}
      {again ? (
        <Button type="button" variant="outline" className="max-md:h-11" onClick={onRetry}>
          {t('signup.tryAgain')}
        </Button>
      ) : null}
      {terms ? <TermsView id="signup-terms-text" terms={terms} /> : null}
    </section>
  );
}
