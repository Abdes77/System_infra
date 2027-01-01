// The lazy entry of the portal: the page runtime, the blocks, and the frame every page of a
// signed-in person stands in (QU23.13, QU23.14): the company's logo and title, its menu, and the
// person's menu. It is fetched as soon as somebody has asked for a code, so that the first page does
// not wait for it.
import type { ResolvedConfig } from '@erp/config';
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import {
  AppRuntime,
  openablePages,
  PageView,
  pageIdOf,
  RuntimeShell,
  useRuntime,
} from '@erp/runtime';
import { useIsMobile, useSidebar } from '@erp/ui';
import {
  Link,
  type RouterState,
  trimPathRight,
  useRouter,
  useRouterState,
} from '@tanstack/react-router';
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PortalLogo, portalTitle } from './head';
import {
  landingPage,
  navigateWhenLoaded,
  renewPlans,
  runtimeApi,
  runtimeClient,
  tellRuntime,
} from './page-client';
import { usePortal } from './portal';
import { registry } from './registry';
import { type Person, signOut } from './session';
import { Waiting } from './views/root';

export { dropNavigation, landingPage, loadPageBehind } from './page-client';

/** The menu stands at the side navigation's place on every device: the bar, on a phone its sheet. */
const NAVIGATION = { desktop: 'side', mobile: 'side' } as const;

/**
 * The address whose page is on screen: the router's own once it has drawn its route, else the one
 * before (`shown`), or one the runtime itself opened and draws. So the last page stays until the
 * next is ready, and no page is said to be missing because its route is still loading.
 */
function shownHref(s: RouterState, shown: string | null): string {
  if (s.status === 'idle') return s.location.href;
  const drawn = s.matches[s.matches.length - 1]?.pathname;
  if (drawn !== undefined && trimPathRight(drawn) === trimPathRight(s.location.pathname))
    return s.location.href;
  return shown ?? (s.resolvedLocation ?? s.location).href;
}

const pathOf = (href: string): string => new URL(href, window.location.origin).pathname;

/** The address the pages are drawn for, and the way the runtime goes to another. */
function useShownPage() {
  const router = useRouter();
  const shown = useRef<string | null>(null);
  const href = useRouterState({ select: (s) => shownHref(s, shown.current) });
  useLayoutEffect(() => {
    shown.current = href;
  });
  const navigate = useCallback(
    (to: string) =>
      navigateWhenLoaded(
        to,
        (next) => {
          // Its data is here, so it is drawn with the new address, in the same render.
          if (pageIdOf(pathOf(next)) !== null) shown.current = next;
          router.history.push(next);
          // The address in the browser before the page is drawn, not a moment after.
          router.history.flush();
        },
        () => router.history.location.href,
      ),
    [router],
  );
  return { href, navigate };
}

export interface PortalPagesProps {
  person: Person;
  config: ResolvedConfig;
  /** What the route of the address draws. */
  children: ReactNode;
}

/** The runtime and the frame around the pages of one person; key it by the person. */
export function PortalPages({ person, config, children }: PortalPagesProps) {
  const { t } = useTranslation(['portal', 'common', 'shell']);
  const router = useRouter();
  const phone = useIsMobile();
  const { href, navigate } = useShownPage();
  const [client] = useState(() => runtimeClient(person));
  useEffect(() => tellRuntime(client, person), [client, person]);
  useEffect(() => void renewPlans(client, person), [client, config]);

  // `/` is the page they land on, also when it is shared with them while they look at nothing. The
  // loader of `/` leads there too, but not before the configuration is here.
  const landing = landingPage(config);
  const leadsOn = landing !== undefined && pathOf(href) === '/';
  useEffect(() => {
    if (leadsOn)
      void router.navigate({ to: '/p/$pageId', params: { pageId: landing }, replace: true });
  }, [leadsOn, landing, router]);
  const drawn = useRef(false);
  useEffect(() => {
    if (!leadsOn) drawn.current = true;
  }, [leadsOn]);
  if (leadsOn && !drawn.current) return <Waiting />;

  const { name, email } = person.portalUser;
  const hasMenu = config.navigation.length > 0;
  return (
    <AppRuntime
      config={config}
      registry={registry}
      api={runtimeApi}
      location={href}
      navigate={navigate}
      queryClient={client}
    >
      <div
        // Without a menu there is no empty one for a screen reader to find.
        className={`contents ${hasMenu ? '' : '[&_[data-slot=top-nav]]:hidden'}`}
      >
        <RuntimeShell
          // On a phone the menu folds into a sheet: beside a long title the bar has no room for it.
          layout={phone && hasMenu ? 'sidebar' : 'topbar'}
          navigation={NAVIGATION}
          toggleLabel={t('shell:toggleSidebar')}
          sidebarTitle={t('common:sidebarTitle')}
          sidebarDescription={t('common:sidebarDescription')}
          closeLabel={t('common:close')}
          brand={<Brand />}
          user={{ name: name || email, email }}
          userMenu={[
            {
              key: 'profile',
              label: t('portal:profile.title'),
              onSelect: () => void router.navigate({ to: '/profile' }),
            },
            // The layout leads to the sign-in page, which says how it went.
            {
              key: 'sign-out',
              label: t('portal:profile.signOut'),
              onSelect: () => void signOut(),
            },
          ]}
          headerStart={<LanguageSwitch appEnv={__APP_ENV__} />}
        >
          {children}
        </RuntimeShell>
      </div>
    </AppRuntime>
  );
}

/** The company's logo and the portal's title: the way to the first page. */
function Brand() {
  const { i18n } = useTranslation();
  const portal = usePortal();
  const { setOpenMobile } = useSidebar();
  if (!portal) return null;
  return (
    <Link
      to="/"
      // It stands in the phone's sheet too, which goes with the press.
      onClick={() => setOpenMobile(false)}
      className="flex min-h-11 min-w-0 items-center gap-2 rounded-md px-2 outline-none md:max-w-80 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <PortalLogo alt="" className="h-6 w-auto max-w-32 shrink-0 object-contain" />
      <span className="truncate font-semibold">{portalTitle(portal, i18n.language)}</span>
    </Link>
  );
}

/**
 * `/p/<id>`: a page of the company. One that was open and is no longer shared leads to the page they
 * land on; an address that never had a page of theirs is not found.
 */
export function RuntimePage() {
  const { t } = useTranslation('common');
  const router = useRouter();
  const { config, location } = useRuntime('RuntimePage');
  const pageId = pageIdOf(location.pathname);
  const opens = pageId !== null && openablePages(config).has(pageId);
  const [opened, setOpened] = useState<string | null>(null);
  if (opens && opened !== pageId) setOpened(pageId);
  const isGone = !opens && pageId !== null && opened === pageId;
  useEffect(() => {
    if (isGone) void router.navigate({ to: '/', replace: true });
  }, [isGone, router]);
  // The page's own title, also on the page of a record: the head of a record (its name, the way back,
  // its status) is the workspace's, and the company's menu is the way back here.
  if (!isGone) return <PageView ownTitle />;
  return (
    <p role="status" className="text-muted-foreground">
      {t('loading')}
    </p>
  );
}
