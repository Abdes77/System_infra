// `/signup/done` on `app.<domain>`: where Checkout returns. Polls `signup.status` until the
// workspace exists, then follows the hand-off URL into it.
import { useTranslation } from '@erp/i18n';
import { AuthLayout, Button } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { api } from '../../api';
import { redeemUrl } from '../../host';

const POLL_MS = 500;

export function SignupDonePage({ signupId }: { signupId: string }) {
  const { t } = useTranslation('billing');
  const status = useQuery({
    queryKey: ['signup', signupId],
    queryFn: () => api.signup.status({ signupId }),
    enabled: signupId !== '',
    retry: 2,
    retryDelay: 500,
    refetchInterval: (query) => (query.state.data?.handoffUrl ? false : POLL_MS),
  });
  const followed = useRef(false);
  const handoffUrl = status.data?.handoffUrl ?? null;

  useEffect(() => {
    // The hand-off is valid once: follow it one time only.
    if (handoffUrl && !followed.current) {
      followed.current = true;
      window.location.assign(redeemUrl(handoffUrl));
    }
  }, [handoffUrl]);

  const failed = signupId === '' || status.isError;
  return (
    <AuthLayout title={t('signup.doneTitle')}>
      <div className="flex flex-col gap-4">
        {failed ? (
          <>
            <p role="alert" className="text-sm text-destructive">
              {t('signup.statusFailed')}
            </p>
            <Button asChild variant="outline">
              <Link to="/signup" search={{ cancelled: false }}>
                {t('signup.backToSignup')}
              </Link>
            </Button>
          </>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            {status.data?.status === 'started'
              ? t('signup.waitingForPayment')
              : t('signup.settingUp')}
          </p>
        )}
      </div>
    </AuthLayout>
  );
}
