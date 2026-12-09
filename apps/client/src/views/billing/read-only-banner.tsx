// The banner every signed-in user sees while the workspace is read-only for non-payment
// (`stage === 'restricted'`, docs/design/part-01.md 2.5): changes cannot be saved, when the
// workspace closes, and who is responsible for the payment. Only that person gets the link to
// `/billing`; everyone else is told whom to ask (`billing.status` gives them `payer`).
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, AlertTitle, Button } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { billingStatusQuery } from './billing';

export function ReadOnlyBanner({
  shutAt,
  onBillingPage,
}: {
  shutAt: string | null;
  onBillingPage: boolean;
}) {
  const { t, i18n } = useTranslation('billing');
  const status = useQuery(billingStatusQuery());
  const day = shutAt
    ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(shutAt))
    : '';
  const payer = status.data?.payer;
  const who = !status.data
    ? null
    : status.data.billingUser
      ? t('readOnly.payerYou')
      : payer
        ? t('page.payer', { name: payer.name || payer.email, email: payer.email })
        : t('page.payerUnknown');
  return (
    <Alert variant="destructive" data-slot="read-only-banner" className="mb-4">
      <AlertTitle>{t('readOnly.title')}</AlertTitle>
      <AlertDescription>
        <p>{t('readOnly.text', { date: day })}</p>
        {who ? <p data-slot="read-only-payer">{who}</p> : null}
        {status.data?.billingUser && !onBillingPage ? (
          <div className="mt-2 flex gap-2">
            <Button asChild size="sm">
              <Link to="/billing">{t('readOnly.action')}</Link>
            </Button>
          </div>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}
