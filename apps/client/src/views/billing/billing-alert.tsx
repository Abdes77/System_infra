// The dismissible alert for the billing contact while a payment is overdue: the days left and a
// link to `/billing`. Only the billing contact receives `billingAlert` from `me.get`.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, AlertTitle, Button } from '@erp/ui';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';

export interface BillingAlertData {
  pastDueSince: string;
  daysLeft: number;
}

const key = (since: string): string => `billing-alert-dismissed:${since}`;

/** Remembered for the browser tab only: a new failed payment (another start date) shows it again. */
function dismissedBefore(since: string): boolean {
  try {
    return window.sessionStorage.getItem(key(since)) === '1';
  } catch {
    return false;
  }
}

export function BillingAlert({ alert }: { alert: BillingAlertData }) {
  const { t } = useTranslation('billing');
  const [dismissed, setDismissed] = useState(() => dismissedBefore(alert.pastDueSince));
  if (dismissed) return null;
  const dismiss = () => {
    try {
      window.sessionStorage.setItem(key(alert.pastDueSince), '1');
    } catch {
      // The alert is simply shown again next time.
    }
    setDismissed(true);
  };
  return (
    <Alert variant="destructive" data-slot="billing-alert" className="mb-4">
      <AlertTitle>{t('alert.title')}</AlertTitle>
      <AlertDescription>
        <p>
          {alert.daysLeft > 0 ? t('alert.text', { count: alert.daysLeft }) : t('alert.textLastDay')}
        </p>
        <div className="mt-2 flex gap-2">
          <Button asChild size="sm">
            <Link to="/billing">{t('alert.action')}</Link>
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={dismiss}>
            {t('alert.dismiss')}
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}
