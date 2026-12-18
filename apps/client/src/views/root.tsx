// The outermost layout: the tenant's colours and design pack, the refresh prompt and the way back
// to sign-in.
import { appliedDesign, DEFAULT_DESIGN_PACK_KEY, designPack } from '@erp/config/design';
import { useTranslation } from '@erp/i18n';
import { type AppliedDesign, directionOf, ThemeProvider, Toaster, toast } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Outlet, useRouter } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import {
  brandingQuery,
  designDefaultQuery,
  type LimitsRefusal,
  limitsTextKey,
  onAppEvent,
  queryClient,
} from '../api';
import { isAppHost } from '../host';
import { applyInstallMeta, RefreshPrompt } from '../pwa';

/** Everything fetched for a user is dropped; the tenant's branding is not the user's. */
export function forgetSession(): void {
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'branding' });
}

/** Toasts sit at the bottom end corner: sonner names physical corners, so it follows the language. */
export function toastPlacement(lang: string): {
  dir: 'ltr' | 'rtl';
  position: 'bottom-left' | 'bottom-right';
} {
  const dir = directionOf(lang);
  return { dir, position: dir === 'rtl' ? 'bottom-left' : 'bottom-right' };
}

/**
 * The design of a pack key: the pack, or `default` for a key no pack has (also a branding copy
 * stored on the device before packs existed, which has no key).
 */
export function designOfKey(key: string | undefined): AppliedDesign | undefined {
  const pack = (key ? designPack(key) : undefined) ?? designPack(DEFAULT_DESIGN_PACK_KEY);
  return pack ? appliedDesign(pack) : undefined;
}

export function Root() {
  const { t, i18n } = useTranslation(['shell', 'billing', 'limits']);
  const defaultTitle = t('appTitle');
  const router = useRouter();
  const appHost = isAppHost();
  const branding = useQuery({ ...brandingQuery(), enabled: !appHost });
  // The app host shows no workspace's branding: its design pack is the platform default.
  const designDefault = useQuery({ ...designDefaultQuery(), enabled: appHost });
  const awaited = appHost ? designDefault : branding;
  // The first answer (or failure) of the branding is awaited, so the page does not flash the
  // default colours or pack; a later refetch, or a failure while offline, never takes the shell
  // away.
  const [brandingSettled, setBrandingSettled] = useState(false);
  useEffect(() => {
    if (!awaited.isPending) setBrandingSettled(true);
  }, [awaited.isPending]);
  // A new answer (a refetch, or `['branding']` invalidated) applies its pack in place: the same
  // `ThemeProvider` and tree below it, so nothing remounts and the page does not reload.
  const designKey = appHost ? designDefault.data : branding.data?.design;
  const design = useMemo(() => designOfKey(designKey), [designKey]);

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

  // A change the API refused with TENANT_READ_ONLY: one toast, however many are refused at once
  // (the fixed id makes the next one replace it).
  useEffect(
    () =>
      onAppEvent('read-only-refused', () =>
        toast.error(t('billing:readOnly.refused'), { id: 'tenant-read-only' }),
      ),
    [t],
  );

  // A change the API refused for a limit (RATE_LIMITED, TENANT_BUSY, QUOTA_EXCEEDED): one toast,
  // however many are refused at once (the fixed id makes the next one replace it).
  useEffect(
    () =>
      onAppEvent<LimitsRefusal>('limits-refused', (refusal) =>
        toast.error(t(limitsTextKey(refusal), { defaultValue: t('limits:quota.other') }), {
          id: 'limits-refused',
        }),
      ),
    [t],
  );

  if (awaited.isPending && !brandingSettled) return null;
  return (
    <ThemeProvider colors={branding.data?.colors} design={design} lang={i18n.language}>
      <RefreshPrompt />
      <Toaster {...toastPlacement(i18n.language)} />
      <Outlet />
    </ThemeProvider>
  );
}
