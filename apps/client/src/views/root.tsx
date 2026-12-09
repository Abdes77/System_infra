// The outermost layout: the tenant's colours, the refresh prompt and the way back to sign-in.
import { useTranslation } from '@erp/i18n';
import { ThemeProvider } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Outlet, useRouter } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { brandingQuery, onAppEvent, queryClient } from '../api';
import { isAppHost } from '../host';
import { applyInstallMeta, RefreshPrompt } from '../pwa';

/** Everything fetched for a user is dropped; the tenant's branding is not the user's. */
export function forgetSession(): void {
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'branding' });
}

export function Root() {
  const { t, i18n } = useTranslation('shell');
  const defaultTitle = t('appTitle');
  const router = useRouter();
  const appHost = isAppHost();
  const branding = useQuery({ ...brandingQuery(), enabled: !appHost });
  // The first answer (or failure) of the branding is awaited, so the page does not flash the
  // default colours; a later refetch, or a failure while offline, never takes the shell away.
  const [brandingSettled, setBrandingSettled] = useState(false);
  useEffect(() => {
    if (!branding.isPending) setBrandingSettled(true);
  }, [branding.isPending]);

  // The page's title, Apple icon and theme colour follow the branding (none on the app host).
  const brandingData = appHost ? undefined : branding.data;
  useEffect(() => {
    applyInstallMeta(brandingData, defaultTitle);
  }, [brandingData, defaultTitle]);

  useEffect(
    () =>
      onAppEvent('unauthenticated', () => {
        forgetSession();
        if (router.state.location.pathname !== '/login') void router.navigate({ to: '/login' });
      }),
    [router],
  );

  if (!appHost && branding.isPending && !brandingSettled) return null;
  return (
    <ThemeProvider colors={branding.data?.colors} lang={i18n.language}>
      <RefreshPrompt />
      <Outlet />
    </ThemeProvider>
  );
}
