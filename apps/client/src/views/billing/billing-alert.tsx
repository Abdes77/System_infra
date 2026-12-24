// The dismissible alert for the billing contact while a payment is overdue: the days left and a
// link to `/billing`. Only the billing contact receives `billingAlert` from `me.get`.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, AlertTitle, Button } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { meQuery } from '../../api';

export interface BillingAlertData {
  pastDueSince: string;
  daysLeft: number;
}

const key = (user: string, since: string): string => `billing-alert-dismissed:${user}:${since}`;

/**
 * Remembered for the browser tab and the user who dismissed it: a new failed payment (another start
 * date) shows it again.
 */
function dismissedBefore(user: string, since: string): boolean {
  try {
    return window.sessionStorage.getItem(key(user, since)) === '1';
  } catch {
    return false;
  }
}

export function BillingAlert({ alert }: { alert: BillingAlertData }) {
  const { t } = useTranslation('billing');
  // The shell has read `me` already: the alert is a part of it.
  const user = useQuery(meQuery()).data?.user?.id ?? '';
  const [dismissed, setDismissed] = useState(() => dismissedBefore(user, alert.pastDueSince));
  if (dismissed) return null;
  const dismiss = () => {
    try {
      window.sessionStorage.setItem(key(user, alert.pastDueSince), '1');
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
