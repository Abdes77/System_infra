// The authenticated layout of a workspace: the page runtime (`AppRuntime`) with the standard
// blocks, the sidebar it draws from the resolved navigation, the user menu with sign-out, and the
// content area where the runtime's `PageView` answers `/p/<pageId>`.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import {
  AppRuntime,
  FEED_ME_POLL_MS,
  onFeed,
  RuntimeShell,
  useFeedSubject,
  useOwnerOf,
} from '@erp/runtime';
import { BrandMark, useDesign } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Outlet, type RouterState, useRouter, useRouterState } from '@tanstack/react-router';
import { useCallback, useEffect, useRef } from 'react';
import { api, brandingQuery, configQuery, meQuery, onAppEvent, queryClient, signOut } from '../api';
import { refreshAfterStart, useDeviceBoot } from '../device';
import { useOfflineApp } from '../offline-view';
import { holdRuntimeClient, navigateWhenLoaded, runtimeClient } from '../page-data';
import { LockedLayout } from './billing/billing';
import { BillingAlert } from './billing/billing-alert';
import { ReadOnlyBanner } from './billing/read-only-banner';
import { canOpenBuilder } from './builder-access';
import { showSwitch } from './login';
import { SearchBox } from './search';
import { personalSettingsParts } from './settings/personal-access';
import { SupportBanner } from './support-banner';

/** The client's block registry: the standard blocks. */
export const registry = createRegistry();
registerStandardBlocks(registry);

/**
 * The address the content area shows: the page a runtime navigation opens once its address is
 * current (`ahead`), the current address once the router has drawn its route (the last drawn
 * match is the address's), else the last address the router finished loading. Never an address
 * whose route is still loading.
 */
function shownHref(s: RouterState, ahead: string | null): string {
  if (ahead === s.location.href) return ahead;
  if (s.matches[s.matches.length - 1]?.pathname === s.location.pathname) return s.location.href;
  return (s.resolvedLocation ?? s.location).href;
}

/** How often the shell asks who the user is and what they may do (permissions.md §7.5). */
const ME_POLL_MS = 30_000;
/** The feature key of the change feed (docs/design/part-06.md 4.1 "Browser"). */
const FEED_FEATURE = 'changes.feed';

/**
 * The shell's `me` query follows the runtime while the change feed runs: read again when an
 * answer of the feed carries other versions, and every `FEED_ME_POLL_MS`; without the feed every
 * `ME_POLL_MS`.
 */
function useMe() {
  const me = useQuery({
    ...meQuery(),
    refetchInterval: (query) =>
      query.state.data?.features.includes(FEED_FEATURE) ? FEED_ME_POLL_MS : ME_POLL_MS,
  });
  const feedOn = me.data?.features.includes(FEED_FEATURE) === true;
  useEffect(() => {
    if (!feedOn) return;
    return onFeed((answer, tenantId) => {
      const held = queryClient.getQueryData(meQuery().queryKey);
      if (!held || held.tenant.id !== tenantId) return;
      if (
        held.permissionsVersion !== answer.permissionsVersion ||
        held.configVersion !== answer.configVersion
      ) {
        void queryClient.refetchQueries(
          { queryKey: meQuery().queryKey, exact: true },
          { cancelRefetch: false },
        );
      }
    });
  }, [feedOn]);
  return me;
}

type Me = NonNullable<ReturnType<typeof useMe>['data']>;

/** The feed subject that a change of the personal layer's settings is told under (part 47). */
const PERSONAL_SUBJECT = 'personal';
/** What the feature keys of the personal layer start with. */
const PERSONAL_FEATURES = 'personal.';

/** Reads the configuration again where it is shown; `join` is content with a reading under way. */
function readConfigAgain({ join = false } = {}): void {
  void queryClient.invalidateQueries(
    { queryKey: configQuery().queryKey },
    { cancelRefetch: !join },
  );
}

/**
 * Reads the resolved configuration again when what it depends on changed:
 *
 * - `me` carries another `permissionsVersion` (another role, another published version): buttons and
 *   fields follow within a poll; another non-payment stage (in `restricted` the server sends the
 *   configuration as read-only, so the save buttons go, and come back when paid); or other features
 *   of the personal layer (a feature taken away or given, the stop for everyone). Several of them in
 *   one answer lead to one reading.
 * - The change feed names the subject of the personal layer: a setting of it changed.
 * - A call of the personal layer was refused.
 */
function useConfigFollows(me: Me | undefined): void {
  const userId = me?.user.id;
  const permissionsVersion = me?.permissionsVersion;
  const stage = me?.stage;
  const personal = me?.features
    .filter((key) => key.startsWith(PERSONAL_FEATURES))
    .sort()
    .join(' ');
  const seen = useRef({ userId, permissionsVersion, stage, personal });
  useEffect(() => {
    if (userId === undefined) return;
    const was = seen.current;
    seen.current = { userId, permissionsVersion, stage: stage ?? was.stage, personal };
    // The first `me`, or another user's: `meQuery` dropped the configuration held before it.
    if (was.userId !== userId) return;
    const otherStage = stage !== undefined && was.stage !== undefined && was.stage !== stage;
    if (was.permissionsVersion !== permissionsVersion || otherStage || was.personal !== personal) {
      readConfigAgain();
    }
  }, [userId, permissionsVersion, stage, personal]);

  // Without a feature of the personal layer its settings change nothing here, and an answer of the
  // feed that re-reads everything costs such a workspace no request more.
  const tenantId = me?.tenant.id;
  const follows = me?.features.includes(FEED_FEATURE) === true && personal !== '';
  useFeedSubject(follows ? PERSONAL_SUBJECT : null, (_answer, feedTenantId) => {
    if (feedTenantId === tenantId) readConfigAgain();
  });

  // Several calls of one page are refused together: one reading answers them all.
  useEffect(() => onAppEvent('personal-refused', () => readConfigAgain({ join: true })), []);
}

export function TenantShell() {
  const { t } = useTranslation(['shell', 'auth', 'connectors', 'device']);
  const router = useRouter();
  // The layout of the design pack `Root` applies (QDSN.4); a new pack changes it in place.
  const { layout, sidebarVariant } = useDesign();
  // After the first render, what was seeded from the copy is read again once in the background.
  useEffect(() => refreshAfterStart(), []);
  // Another user is drawn in the tick in which the client learns of them, not one frame later.
  useOwnerOf(queryClient);
  const me = useMe();
  // The start from the device copy (or the profile opened in the background), for the runtime;
  // only while the signed-in user is the copy's.
  const device = useDeviceBoot(me.data);
  // Offline use of the signed-in user, on a device with a grant. Another user's client is handed
  // out only once the offline use of the one before has ended.
  const { offline, waiting } = useOfflineApp(me.data);
  // A locked workspace answers 402 to everything but billing and `me.get`: nothing else is asked.
  const open = me.data?.locked === false;
  const config = useQuery({ ...configQuery(), enabled: open });
  useConfigFollows(me.data);
  const branding = useQuery({ ...brandingQuery(), enabled: open });
  // The runtime follows the address whose route the router has finished loading and drawn: while
  // the next page's route loads its data, the open page stays on screen (QDSN.8). The runtime's own
  // navigations load the next page first; the page they open (`ahead`) is drawn with the new
  // address at once, in the same render.
  const ahead = useRef<string | null>(null);
  useEffect(() => router.subscribe('onResolved', () => (ahead.current = null)), [router]);
  const href = useRouterState({ select: (s) => shownHref(s, ahead.current) });
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useCallback(
    (to: string) =>
      navigateWhenLoaded(
        registry,
        to,
        (next) => {
          ahead.current = next;
          router.history.push(next);
          // The address in the browser before the page is drawn, not a moment after.
          router.history.flush();
        },
        () => router.history.location.href,
      ),
    [router],
  );
  // The runtime's query client, the one the page route's loader reads into (`runtimeClient`).
  const runtimeQueries = me.data && !waiting ? runtimeClient(me.data) : undefined;
  const meData = me.data;
  useEffect(
    () => (runtimeQueries && meData ? holdRuntimeClient(runtimeQueries, meData) : undefined),
    [runtimeQueries],
  );
  const locked = me.data?.locked === true;
  // A workspace that locks while it is open goes to the payment page.
  useEffect(() => {
    if (locked && pathname !== '/billing') void router.navigate({ to: '/billing' });
  }, [locked, pathname, router]);

  // Paid again while looking at the payment page: the workspace opens on its first page.
  const wasLocked = useRef(false);
  useEffect(() => {
    if (me.data?.locked) wasLocked.current = true;
    else if (me.data && wasLocked.current) {
      wasLocked.current = false;
      if (pathname === '/billing') void router.navigate({ to: '/' });
    }
  }, [me.data, pathname, router]);

  if (!me.data || waiting) return null;
  // A staff member signed in as this user: said on every page, with a way to end it.
  const supportBanner = me.data.support ? (
    <SupportBanner
      support={me.data.support}
      userName={me.data.user.name || me.data.user.email}
      onEnded={() => void router.navigate({ to: '/login' })}
    />
  ) : null;
  if (me.data.locked) {
    return (
      <LockedLayout
        key={me.data.user.id}
        name={me.data.tenant.name}
        headerStart={<LanguageSwitch appEnv={showSwitch} />}
        signOutLabel={t('auth:signOut')}
        onSignedOut={() => void router.navigate({ to: '/login' })}
      >
        {supportBanner}
        <Outlet />
      </LockedLayout>
    );
  }
  if (!config.data) return null;
  const name = branding.data?.name ?? me.data.tenant.name;
  const logoUrl = branding.data?.logoUrl;

  return (
    <AppRuntime
      // A runtime keeps the client it began with: another user gets a runtime of their own.
      key={`${me.data.tenant.id} ${me.data.user.id}`}
      config={config.data.config}
      registry={registry}
      api={api}
      location={href}
      navigate={navigate}
      {...(runtimeQueries ? { queryClient: runtimeQueries } : {})}
      {...(device ? { device } : {})}
      {...(offline ? { offline } : {})}
    >
      <RuntimeShell
        layout={layout}
        sidebarVariant={sidebarVariant}
        toggleLabel={t('shell:toggleSidebar')}
        sidebarTitle={t('common:sidebarTitle')}
        sidebarDescription={t('common:sidebarDescription')}
        closeLabel={t('common:close')}
        {...(me.data.navigation ? { navigation: me.data.navigation } : {})}
        bottomNavLabel={t('shell:navigation.label')}
        moreLabel={t('common:more')}
        brand={
          <div className="flex items-center gap-2 px-2 py-1">
            {logoUrl ? (
              <img src={logoUrl} alt="" className="size-6 shrink-0" />
            ) : (
              <BrandMark className="size-6" />
            )}
            <span className="truncate font-semibold">{name}</span>
          </div>
        }
        user={{ name: me.data.user.name || me.data.user.email, email: me.data.user.email }}
        userMenu={[
          ...(me.data.features.includes('builder') && canOpenBuilder(me.data.grants)
            ? [
                {
                  key: 'builder',
                  label: t('shell:builder'),
                  onSelect: () => router.navigate({ to: '/builder' }),
                },
              ]
            : []),
          ...(me.data.grants.manageMembers === true
            ? [
                {
                  key: 'members',
                  label: t('shell:members.menu'),
                  onSelect: () => router.navigate({ to: '/settings/members' }),
                },
              ]
            : []),
          ...(me.data.features.includes('org.units') && me.data.grants.manageMembers === true
            ? [
                {
                  key: 'organisation',
                  label: t('shell:organisation.menu'),
                  onSelect: () => router.navigate({ to: '/settings/organisation' }),
                },
                {
                  key: 'groups',
                  label: t('shell:userGroups.menu'),
                  onSelect: () => router.navigate({ to: '/settings/groups' }),
                },
              ]
            : []),
          ...(me.data.features.includes('settings.module') && me.data.grants.customize === true
            ? [
                {
                  key: 'navigation',
                  label: t('shell:navigation.menu'),
                  onSelect: () => router.navigate({ to: '/settings/navigation' }),
                },
              ]
            : []),
          ...(personalSettingsParts(me.data).length > 0
            ? [
                {
                  key: 'personal',
                  label: t('shell:personal.menu'),
                  onSelect: () => router.navigate({ to: '/settings/personal' }),
                },
              ]
            : []),
          ...(me.data.features.includes('design.packs') && me.data.grants.customize === true
            ? [
                {
                  key: 'design',
                  label: t('shell:design.menu'),
                  onSelect: () => router.navigate({ to: '/settings/design' }),
                },
              ]
            : []),
          ...(me.data.features.includes('domains.custom') && me.data.grants.customize === true
            ? [
                {
                  key: 'domain',
                  label: t('shell:domain.menu'),
                  onSelect: () => router.navigate({ to: '/settings/domain' }),
                },
              ]
            : []),
          ...(me.data.features.includes('email.domains') && me.data.grants.customize === true
            ? [
                {
                  key: 'email',
                  label: t('shell:email.menu'),
                  onSelect: () => router.navigate({ to: '/settings/email' }),
                },
              ]
            : []),
          ...(me.data.features.includes('connectors.core') &&
          me.data.grants['config.edit.workflows'] === true
            ? [
                {
                  key: 'connections',
                  label: t('connectors:menu'),
                  onSelect: () => router.navigate({ to: '/settings/connections' }),
                },
              ]
            : []),
          ...(me.data.features.includes('device.copy') && me.data.grants.customize === true
            ? [
                {
                  key: 'device',
                  label: t('device:menu'),
                  onSelect: () => router.navigate({ to: '/settings/device' }),
                },
              ]
            : []),
          {
            key: 'sign-out',
            label: t('auth:signOut'),
            onSelect: async () => {
              // This device stops receiving this user's pushes (loaded only here: not in the shell).
              const before = () =>
                import('../pwa/push').then((m) => m.disablePush({ api })).catch(() => {});
              if (await signOut({ before })) await router.navigate({ to: '/login' });
            },
          },
        ]}
        headerStart={
          <>
            <LanguageSwitch appEnv={showSwitch} />
            {me.data.features.includes('records.search') ? <SearchBox /> : null}
          </>
        }
      >
        {supportBanner}
        {me.data.stage === 'restricted' ? (
          <ReadOnlyBanner shutAt={me.data.shutAt ?? null} onBillingPage={pathname === '/billing'} />
        ) : null}
        {me.data.billingAlert && me.data.stage !== 'restricted' && pathname !== '/billing' ? (
          <BillingAlert alert={me.data.billingAlert} />
        ) : null}
        <Outlet />
      </RuntimeShell>
    </AppRuntime>
  );
}

/** `/` of a workspace. */
export function Welcome() {
  const { t } = useTranslation('shell');
  const me = useQuery(meQuery());
  return <h1 className="text-xl font-semibold">{t('welcome', { name: me.data?.tenant.name })}</h1>;
}
