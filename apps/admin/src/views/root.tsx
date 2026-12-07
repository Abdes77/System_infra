// The outermost layout: the theme (language and direction) and the way back to the sign-in page
// when the staff session ends.
import { useTranslation } from '@erp/i18n';
import { ThemeProvider } from '@erp/ui';
import { Outlet, useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';
import { onUnauthenticated, queryClient } from '../api';

/** Everything fetched for a staff member is dropped when the session ends. */
export function forgetSession(): void {
  queryClient.clear();
}

export function Root() {
  const { i18n } = useTranslation('admin');
  const router = useRouter();
  useEffect(
    () =>
      onUnauthenticated(() => {
        forgetSession();
        if (router.state.location.pathname !== '/login') void router.navigate({ to: '/login' });
      }),
    [router],
  );
  return (
    <ThemeProvider lang={i18n.language}>
      <Outlet />
    </ThemeProvider>
  );
}
