// The outermost layout: the tenant's colours and design pack, the refresh prompt and the way back
// to sign-in, and the window that asks to sign in again over the page.
import { appliedDesign, DEFAULT_DESIGN_PACK_KEY, designPack } from '@erp/config/design';
import { useTranslation } from '@erp/i18n';
import {
  type AppliedDesign,
  directionOf,
  loadMessages,
  ThemeProvider,
  Toaster,
  type ToasterProps,
  toast,
  useIsMobile,
} from '@erp/ui';
import { SignOutGuard } from '@erp/ui/sign-out';
import { useQuery } from '@tanstack/react-query';
import { Outlet, useRouter } from '@tanstack/react-router';
import { Fragment, type ReactNode, useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  brandingQuery,
  designDefaultQuery,
  emitAppEvent,
  forgetFetched,
  forgetSession,
  keepWanted,
  type LimitsRefusal,
  limitsTextKey,
  onAppEvent,
  queryClient,
  sessionSignal,
  signsInThere,
} from '../api';
import { isAppHost } from '../host';
import { PASSWORD_PATH, SECOND_FACTOR_PATH } from '../next-path';
import { applyInstallMeta, RefreshPrompt } from '../pwa';
import { billingStatusQuery } from './billing/billing';
import { READ_ONLY_TEXT, type ReadOnlyStatus, readOnlyReasonOf } from './billing/read-only-reason';

/** Under a notch, with the distance sonner keeps from the edge of a narrow window. */
const BELOW_NOTCH = { top: 'calc(env(safe-area-inset-top, 0px) + 1rem)' };

/**
 * Toasts sit at the bottom end corner: sonner names physical corners, so it follows the language.
 * On a phone, where the page's main button and the bottom bar are at the lower edge, they sit at
 * the top.
 */
export function toastPlacement(
  lang: string,
  phone: boolean,
): Pick<ToasterProps, 'position' | 'offset' | 'mobileOffset'> & { dir: 'ltr' | 'rtl' } {
  const dir = directionOf(lang);
  if (phone) {
    // `mobileOffset` counts under 600 px, `offset` above it; the shell's phone ends at 768 px.
    return { dir, position: 'top-center', offset: BELOW_NOTCH, mobileOffset: BELOW_NOTCH };
  }
  return { dir, position: dir === 'rtl' ? 'bottom-left' : 'bottom-right' };
}

/**
 * The design of a pack key: the pack, or `default` for a key no pack has (also a branding copy
 * stored on the device before packs existed, which has no key), in the workspace's fixed `mode`
 * when it has one, else in the pack's own appearance.
 */
export function designOfKey(
  key: string | undefined,
  mode?: 'light' | 'dark' | null,
): AppliedDesign | undefined {
  const pack = (key ? designPack(key) : undefined) ?? designPack(DEFAULT_DESIGN_PACK_KEY);
  return pack ? appliedDesign(pack, mode ?? undefined) : undefined;
}

let checking = false;
/**
 * A message waits and the file that draws it did not come. The refresh prompt comes only when the
 * server answers and still has no such file, as after a release: a reload without a network would
 * take the page away. The message is read either way (`Toaster`).
 */
async function fileMissing(): Promise<void> {
  if (checking) return;
  checking = true;
  try {
    // A captive portal answers everything with a page of its own, which is no JSON.
    const signal = AbortSignal.timeout(10_000);
    const { ok } = await (await fetch('/api/health', { cache: 'no-store', signal })).json();
    if (ok && !(await loadMessages())) emitAppEvent('refresh-required');
  } catch {
    // No network.
  }
  checking = false;
}

export function Root() {
  const { t, i18n } = useTranslation(['shell', 'billing', 'limits', 'common', 'auth']);
  const defaultTitle = t('appTitle');
  const router = useRouter();
  const phone = useIsMobile();
  const appHost = isAppHost();
  /** Grows when all below is drawn anew, at once: what was on screen is another person's. */
  const [drawn, setDrawn] = useState(0);
  const drawAnew = () => flushSync(() => setDrawn((n) => n + 1));
  const branding = useQuery({ ...brandingQuery(), enabled: !appHost });
  // The app host shows no workspace's branding: its design pack is the platform default. So does
  // a workspace whose branding cannot be read (a shut workspace's payment page, where
  // `branding.get` is refused): the platform default, not the stylesheet's pack `default`.
  const brandingFailed = !appHost && branding.isError && !branding.data;
  const designDefault = useQuery({ ...designDefaultQuery(), enabled: appHost || brandingFailed });
  const awaited = appHost || brandingFailed ? designDefault : branding;
  // The first answer (or failure) of the branding is awaited, so the page does not flash the
  // default colours or pack; a later refetch, or a failure while offline, never takes the shell
  // away.
  const [brandingSettled, setBrandingSettled] = useState(false);
  useEffect(() => {
    if (!awaited.isPending) setBrandingSettled(true);
  }, [awaited.isPending]);
  // A new answer (a refetch, or `['branding']` invalidated) applies its pack in place: the same
  // `ThemeProvider` and tree below it, so nothing remounts and the page does not reload.
  const designKey = appHost || brandingFailed ? designDefault.data : branding.data?.design;
  // The workspace's fixed mode (Settings, Design); the platform default has none.
  const designMode = appHost || brandingFailed ? null : (branding.data?.mode ?? null);
  const design = useMemo(() => designOfKey(designKey, designMode), [designKey, designMode]);

  // The page's title, Apple icon and theme colour follow the branding (none on the app host).
  const brandingData = appHost ? undefined : branding.data;
  useEffect(() => {
    applyInstallMeta(brandingData, defaultTitle);
  }, [brandingData, defaultTitle]);

  useEffect(
    () =>
      onAppEvent('unauthenticated', () => {
        // The address asked for, also while its route still loads (`authRoute` goes there too).
        const { location } = router.state;
        if (signsInThere(location.pathname)) return forgetFetched();
        forgetSession();
        // The pages of the sign-in need no session: what is typed there stays.
        if (['/login', SECOND_FACTOR_PATH, PASSWORD_PATH].includes(location.pathname)) return;
        void router.navigate({ to: '/login', state: keepWanted(location) });
        if (appHost) drawAnew();
      }),
    [router, appHost],
  );

  /** The window that asks to sign in again, once something was refused for want of it. */
  const [over, setOver] = useState<ReactNode>();
  // Another tab told of a sign-in or sign-out, or the user came back to the window.
  useEffect(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    // A chunk that cannot be loaded raises the refresh prompt by itself (`vite:preloadError`).
    void sessionSignal().then(
      ({ followSession }) => {
        if (!gone) stop = followSession(() => router.state.location.pathname, { router, setOver });
      },
      () => {},
    );
    return () => {
      gone = true;
      stop?.();
    };
  }, [router]);

  // On the platform address nothing below keeps to its person by itself, as `TenantShell` does.
  useEffect(
    () =>
      onAppEvent('other-person', () => {
        drawAnew();
        // The guards and loaders of the open page, for the person now signed in.
        void router.invalidate();
      }),
    [router, appHost],
  );

  // A change the API refused with TENANT_READ_ONLY: one toast, however many are refused at once
  // (the fixed id makes the next one replace it). Its words say why, from the status the banner has
  // already read; no request of its own.
  useEffect(
    () =>
      onAppEvent('read-only-refused', () => {
        const status = queryClient.getQueryData<ReadOnlyStatus>(billingStatusQuery().queryKey);
        const words = READ_ONLY_TEXT[readOnlyReasonOf(status)];
        toast.error(t(`billing:${words.refused}`), { id: 'tenant-read-only' });
      }),
    [t],
  );

  // A call the API answered with SERVICE_UNAVAILABLE (the database is briefly unreachable): one
  // toast the same way, however many calls failed at once.
  useEffect(
    () =>
      onAppEvent('service-unavailable', () =>
        toast.error(t('common:serviceUnavailable'), { id: 'service-unavailable' }),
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

  // Signed out after all: to the sign-in, but for the pages that have one of their own. The sign-in
  // page itself keeps its address, which names where its person wanted to go; drawn again, it asks
  // anew who is signed in.
  function leftAtLast() {
    const { pathname } = router.state.location;
    if (pathname === '/login' || signsInThere(pathname)) return;
    return router.navigate({ to: '/login' });
  }

  if (awaited.isPending && !brandingSettled) return null;
  return (
    <ThemeProvider colors={branding.data?.colors} design={design} lang={i18n.language}>
      <RefreshPrompt />
      <Toaster {...toastPlacement(i18n.language, phone)} onMissing={fileMissing} />
      <SignOutGuard text={(key) => t(`auth:left.${key}`)} onLeft={leftAtLast}>
        <Fragment key={drawn}>
          <Outlet />
        </Fragment>
        {over}
      </SignOutGuard>
    </ThemeProvider>
  );
}
