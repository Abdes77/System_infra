// The outermost layout: the theme (language, direction and the platform's design pack) and the way
// back to the sign-in page when the staff session ends.
import { appliedDesign, DEFAULT_DESIGN_PACK_KEY, designPack } from '@erp/config/design';
import { useTranslation } from '@erp/i18n';
import { ThemeProvider } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Outlet, useRouter } from '@tanstack/react-router';
import { useEffect, useMemo } from 'react';
import { onUnauthenticated, queryClient } from '../api';
import { isPlatformDesignKey, platformDesignQuery } from '../design';

/**
 * Everything fetched for a staff member is dropped when the session ends; the platform default
 * design, which needs no session and the sign-in page shows, stays.
 */
export function forgetSession(): void {
  queryClient.removeQueries({ predicate: (q) => !isPlatformDesignKey(q.queryKey) });
}

export function Root() {
  const { i18n } = useTranslation('admin');
  const router = useRouter();
  // The platform default, read once at start and without a session (the sign-in page shows it).
  // The page is drawn at once with `default`; the answer applies its pack in place, without a
  // remount, and so does a new default the Design page sets. A failed read keeps `default` and
  // shows no error.
  const platformDesign = useQuery(platformDesignQuery(), queryClient);
  const designKey = platformDesign.data ?? DEFAULT_DESIGN_PACK_KEY;
  const design = useMemo(() => {
    const pack = designPack(designKey) ?? designPack(DEFAULT_DESIGN_PACK_KEY);
    return pack ? appliedDesign(pack) : undefined;
  }, [designKey]);
  useEffect(
    () =>
      onUnauthenticated(() => {
        forgetSession();
        if (router.state.location.pathname !== '/login') void router.navigate({ to: '/login' });
      }),
    [router],
  );
  return (
    <ThemeProvider lang={i18n.language} design={design}>
      <Outlet />
    </ThemeProvider>
  );
}
