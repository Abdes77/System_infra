// The outermost layout: the theme (language, direction and the platform's design pack) and the way
// back to the sign-in page when the staff session ends.
import { appliedDesign, DEFAULT_DESIGN_PACK_KEY, designPack } from '@erp/config/design';
import { useTranslation } from '@erp/i18n';
import { ThemeProvider } from '@erp/ui';
import { Outlet, useRouter } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { onUnauthenticated, queryClient } from '../api';
import { loadPlatformDesign } from '../design';

/** Everything fetched for a staff member is dropped when the session ends. */
export function forgetSession(): void {
  queryClient.clear();
}

export function Root() {
  const { i18n } = useTranslation('admin');
  const router = useRouter();
  // The platform default, read once at start and without a session (the sign-in page shows it).
  // The page is drawn at once with `default`; the answer applies its pack in place, without a
  // remount. A failed read keeps `default` and shows no error.
  const [designKey, setDesignKey] = useState(DEFAULT_DESIGN_PACK_KEY);
  useEffect(() => {
    let live = true;
    void loadPlatformDesign().then((key) => {
      if (live) setDesignKey(key);
    });
    return () => {
      live = false;
    };
  }, []);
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
