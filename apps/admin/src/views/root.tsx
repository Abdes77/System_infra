// The outermost layout: the theme (language, direction and the platform's design pack) and the way
// back to the sign-in page when the staff session ends.
import { appliedDesign, DEFAULT_DESIGN_PACK_KEY, designPack } from '@erp/config/design';
import { useTranslation } from '@erp/i18n';
import { ThemeProvider } from '@erp/ui';
import { SignOutGuard } from '@erp/ui/sign-out';
import { useQuery } from '@tanstack/react-query';
import { Outlet, useRouter } from '@tanstack/react-router';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { forgetSession, onUnauthenticated } from '../api';
import { platformDesignQuery } from '../design';
import { staffChanges } from '../staff-session';

export function Root() {
  const { t, i18n } = useTranslation(['admin', 'auth']);
  const router = useRouter();
  const changesOfStaff = useSyncExternalStore(staffChanges.subscribe, staffChanges.get);
  // The platform default, read once at start and without a session (the sign-in page shows it).
  // The page is drawn at once with `default`; the answer applies its pack in place, without a
  // remount, and so does a new default the Design page sets. A failed read keeps `default` and
  // shows no error.
  const platformDesign = useQuery(platformDesignQuery());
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
      {/* Another staff member: no page, form or half-written text of the one before is left. */}
      {/* Signed out at last: whoever asked for it may have led to the sign-in page already, with where
          to go on after it (`?next`), so that page keeps its address. */}
      <SignOutGuard
        text={(key) => t(`auth:left.${key}`)}
        onLeft={() =>
          router.state.location.pathname === '/login'
            ? undefined
            : router.navigate({ to: '/login' })
        }
      >
        <Outlet key={changesOfStaff} />
      </SignOutGuard>
    </ThemeProvider>
  );
}
