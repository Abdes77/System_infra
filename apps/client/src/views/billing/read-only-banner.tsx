// The banner every signed-in user sees while the workspace is read-only (`stage === 'restricted'`,
// docs/design/part-01.md 2.5): why (an ended trial or a failed payment), that changes cannot be
// saved, when the workspace closes, and who is responsible for the payment. Only that person gets
// the link to `/billing`; everyone else is told whom to ask (`billing.status` gives them `payer`).
import { text, useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, AlertTitle, Button } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { queryClient } from '../../api';
import { billingStatusQuery } from './billing';
import { READ_ONLY_TEXT, readOnlyReasonOf } from './read-only-reason';

export function ReadOnlyBanner({
  shutAt,
  onBillingPage,
}: {
  shutAt: string | null;
  onBillingPage: boolean;
}) {
  const { t, i18n } = useTranslation('billing');
  // Read into the app's client, not the page runtime's one around this banner: there the toast of
  // a refused change (`Root`) finds the reason, and `/billing` shares the answer. Without an
  // answer it is asked for again every 30 seconds.
  const status = useQuery(
    { ...billingStatusQuery(), refetchInterval: (query) => (query.state.data ? false : 30_000) },
    queryClient,
  );
  const day = shutAt
    ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(shutAt))
    : '';
  const reason = readOnlyReasonOf(status.data);
  const words = READ_ONLY_TEXT[reason];
  // The first answer may still name a reason: until it is there (or failed) the sentence is held
  // back, so that none is said and then replaced. A later try after a failure takes nothing away.
  const waiting = reason === 'unknown' && status.isFetching && !status.isFetchedAfterMount;
  const payer = status.data?.payer;
  // After an ended trial there are no payment details yet to update.
  const ended = reason === 'trial_ended';
  const who = !status.data
    ? null
    : status.data.billingUser
      ? t('readOnly.payerYou')
      : payer
        ? t(ended ? 'page.payerTrial' : 'page.payer', {
            name: payer.name || payer.email,
            email: payer.email,
          })
        : t(ended ? 'page.payerUnknownTrial' : 'page.payerUnknown');
  // Told only the person who pays, who can also go on with it (`/billing`).
  const title = status.data?.nextOffer?.title;
  const next = title ? text(title, i18n.language) : '';
  // Not atomic: when the status arrives, only what is new is announced, not the title again.
  return (
    <Alert variant="destructive" data-slot="read-only-banner" className="mb-4" aria-atomic="false">
      <AlertTitle>{t(words.title)}</AlertTitle>
      <AlertDescription>
        {waiting ? null : <p>{t(day ? words.text : words.noDate, { date: day })}</p>}
        {who ? <p data-slot="read-only-payer">{who}</p> : null}
        {status.data?.nextOffer ? (
          <p data-slot="read-only-next">
            {next ? t('readOnly.next', { title: next }) : t('readOnly.nextPlain')}
          </p>
        ) : null}
        {status.data?.billingUser && !onBillingPage ? (
          <div className="mt-2 flex gap-2">
            <Button asChild size="sm" className="max-md:min-h-11">
              <Link to="/billing">{t('readOnly.action')}</Link>
            </Button>
          </div>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}
