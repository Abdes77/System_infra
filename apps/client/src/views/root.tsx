// The outermost layout: the tenant's colours, the refresh prompt and the way back to sign-in.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button, ThemeProvider } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Outlet, useRouter } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { brandingQuery, onAppEvent, queryClient } from '../api';
import { isAppHost } from '../host';

/** Everything fetched for a user is dropped; the tenant's branding is not the user's. */
export function forgetSession(): void {
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'branding' });
}

export function Root() {
  const { t, i18n } = useTranslation('shell');
  const router = useRouter();
  const appHost = isAppHost();
  const branding = useQuery({ ...brandingQuery(), enabled: !appHost });
  const [refresh, setRefresh] = useState(false);

  useEffect(() => onAppEvent('refresh-required', () => setRefresh(true)), []);
  useEffect(
    () =>
      onAppEvent('unauthenticated', () => {
        forgetSession();
        if (router.state.location.pathname !== '/login') void router.navigate({ to: '/login' });
      }),
    [router],
  );

  if (!appHost && branding.isPending) return null;
  return (
    <ThemeProvider colors={branding.data?.colors} lang={i18n.language}>
      {refresh ? (
        <Alert role="alert" className="rounded-none">
          <AlertDescription className="flex items-center justify-between gap-4">
            <span>{t('refreshRequired')}</span>
            <Button size="sm" onClick={() => window.location.reload()}>
              {t('refresh')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      <Outlet />
    </ThemeProvider>
  );
}
