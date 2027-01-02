// The authenticated layout of a workspace: the page runtime (`AppRuntime`) with the standard
// blocks, the sidebar it draws from the resolved navigation, the user menu with sign-out, and the
// content area where the runtime's `PageView` answers `/p/<pageId>`.
import { type BlockRegistry, createRegistry } from '@erp/blocks';
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import {
  AppRuntime,
  FEED_ME_POLL_MS,
  onFeed,
  ownPagesOf,
  pageIdOf,
  personalLayer,
  RuntimeShell,
  useFeedSubject,
  useOwnerOf,
  useShellTexts,
} from '@erp/runtime';
import { BrandMark, inAppHref, PageHeader, useDesign } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import {
  Outlet,
  type RouterState,
  trimPathRight,
  useRouter,
  useRouterState,
} from '@tanstack/react-router';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  api,
  brandingQuery,
  configQuery,
  emitAppEvent,
  meQuery,
  onAppEvent,
  queryClient,
  signOut,
} from '../api';
import { refreshAfterStart, useDeviceBoot } from '../device';
import { lockedModuleOf } from '../gate';
import { useOfflineApp } from '../offline-view';
import { goTo } from '../outgoing';
import {
  cachedMe,
  holdRuntimeClient,
  homePageId,
  navigateWhenLoaded,
  runtimeClient,
} from '../page-data';
import { isChunkLoadError } from '../pwa/chunk-errors';
import { AskPanel } from './ask-panel';
import { LockedLayout } from './billing/billing';
import { BillingAlert } from './billing/billing-alert';
import { EndingBanner } from './billing/ending-banner';
import { ReadOnlyBanner } from './billing/read-only-banner';
import { SearchBox } from './search';
import { showSwitch } from './show-switch';
import { SupportBanner } from './support-banner';

/** Asked of few and once: no part of the first load, and without it the page is whole. */
const OwnName = lazy(() => import('./own-name').catch(() => ({ default: () => null })));

/** The client's block registry: the standard blocks, once `loadBlocks` has registered them. */
export const registry = createRegistry();

let blocks: Promise<void> | undefined;
let ownBlocks: ((registry: BlockRegistry) => void) | undefined;

/**
 * Registers the standard blocks. Their definitions and the settings' schemas are a chunk of their own
 * (K6: nothing outside a workspace's pages needs them, the sign-in page least of all). The start of the
 * app asks for it beside its first answers, and the signed-in area waits for it before it shows, so
 * whatever draws a block finds the registry full. `own` adds an app's own block types after them,
 * whichever call it is that succeeds. A chunk that does not come raises the refresh prompt, and the next call asks
 * again; a browser that keeps a failed import needs the reload the prompt offers.
 */
export function loadBlocks(own?: (registry: BlockRegistry) => void): Promise<void> {
  if (own) ownBlocks = own;
  blocks ??= import('@erp/blocks/standard')
    .then((m) => m.registerStandardBlocks(registry))
    .then(() => ownBlocks?.(registry))
    .catch((error: unknown) => {
      // Anything else is a fault in the blocks themselves, which a second try would only hide.
      if (isChunkLoadError(error)) {
        blocks = undefined;
        emitAppEvent('refresh-required');
      }
      throw error;
    });
  return blocks;
}

/**
 * Whether the page runtime itself draws `href`: a page of the company's app. Everything else a
 * runtime navigation can open (an entry of the menu such as `/settings`, the module page in the
 * place of a locked module's page) is drawn by its route once that has loaded its chunk.
 */
const drawnByRuntime = (href: string): boolean =>
  pageIdOf(new URL(href, 'http://client').pathname) !== null &&
  lockedModuleOf(cachedMe(), href) === undefined;

/**
 * The address the content area shows: the current address once the router has drawn its route (the
 * last drawn match is the address's), else what is on screen (`shown`), whichever clicks and steps
 * back or forward came before. So never an address whose route is still loading, unless the runtime
 * itself opened and draws it.
 *
 * The router spells the path of a match its own way: without the slash at the end of an address,
 * and for a path that does not exist the part that does. So the paths are compared without that
 * slash, and an address the router is done with (`idle`, set after its route is drawn) is shown
 * whatever its match says.
 */
function shownHref(s: RouterState, shown: string | null): string {
  if (s.status === 'idle') return s.location.href;
  const drawn = s.matches[s.matches.length - 1]?.pathname;
  if (drawn !== undefined && trimPathRight(drawn) === trimPathRight(s.location.pathname)) {
    return s.location.href;
  }
  return shown ?? (s.resolvedLocation ?? s.location).href;
}

/** How often the shell asks who the user is and what they may do (permissions.md §7.5). */
const ME_POLL_MS = 30_000;
/** The feature key of the change feed (docs/design/part-06.md 4.1 "Browser"). */
const FEED_FEATURE = 'changes.feed';

/**
 * The shell's `me` query follows the runtime while the change feed runs: read again when an
 * answer of the feed carries other versions, and every `FEED_ME_POLL_MS`; without the feed every
 * `ME_POLL_MS`. The window's focus and another tab's sign-in read it too, with or without the feed:
 * `followSession` of session-signal.ts, which `Root` runs.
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
/** Longer than a server process keeps the kinds of an offer and the features of a company: 30 s. */
const KINDS_HELD_MS = 35_000;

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
 *   configuration as read-only, so the save buttons go, and come back when paid); other kinds of
 *   record that the offer allows to change, or all of them once a plan is paid; or other features
 *   of the personal layer (a feature taken away or given, the stop for everyone). Several of them in
 *   one answer lead to one reading; after other kinds it is made once more, 35 s later.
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
  // None is an answer too: all kinds.
  const kindsKey = me?.kindsKey;
  const seen = useRef({ userId, permissionsVersion, stage, personal, kindsKey });
  useEffect(() => {
    if (userId === undefined) return;
    const was = seen.current;
    seen.current = { userId, permissionsVersion, stage: stage ?? was.stage, personal, kindsKey };
    // The first `me`, or another user's: `meQuery` dropped the configuration held before it.
    if (was.userId !== userId) return;
    const otherStage = stage !== undefined && was.stage !== undefined && was.stage !== stage;
    const other =
      was.permissionsVersion !== permissionsVersion ||
      was.personal !== personal ||
      was.kindsKey !== kindsKey;
    if (other || otherStage) readConfigAgain();
  }, [userId, permissionsVersion, stage, personal, kindsKey]);

  // The reading just made may have been answered by a server that still holds the kinds of before; later
  // answers of `me` say nothing new then. So it is made once more when no server can hold them.
  const seenKinds = useRef({ userId, kindsKey });
  useEffect(() => {
    const was = seenKinds.current;
    seenKinds.current = { userId, kindsKey };
    if (userId === undefined || was.userId !== userId || was.kindsKey === kindsKey) return;
    const timer = setTimeout(readConfigAgain, KINDS_HELD_MS);
    return () => clearTimeout(timer);
  }, [userId, kindsKey]);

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
  const { t } = useTranslation(['shell', 'auth']);
  const router = useRouter();
  // The layout of the design pack `Root` applies (QDSN.4); a new pack changes it in place.
  const { layout, sidebarVariant } = useDesign();
  // After the first render, what was seeded from the copy is read again once in the background.
  useEffect(() => refreshAfterStart(), []);
  // Another user is drawn in the tick in which the client learns of them, not one frame later.
  useOwnerOf(queryClient);
  const me = useMe();
  // The words of the entries in the user menu, also of a namespace the app did not load.
  const texts = useShellTexts(me.data?.shell);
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
  // the next page's route loads its data, the open page stays on screen (QDSN.8). `shown` is the
  // address drawn last; the router's resolved address is not that, because a navigation that another
  // one replaces before it has loaded never resolves. The runtime's own navigations load the next
  // page first and set `shown` to it, so it is drawn with the new address at once, in the same
  // render. An address another route draws is never set: the runtime has no page for it and would
  // say "Page not found" until that route's chunk is there.
  const shown = useRef<string | null>(null);
  const href = useRouterState({ select: (s) => shownHref(s, shown.current) });
  useLayoutEffect(() => {
    shown.current = href;
  });
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useCallback(
    (to: string) =>
      navigateWhenLoaded(
        registry,
        to,
        (next) => {
          if (drawnByRuntime(next)) shown.current = next;
          router.history.push(next);
          // The address in the browser before the page is drawn, not a moment after.
          router.history.flush();
        },
        () => router.history.location.href,
      ),
    [router],
  );
  const showAccess = useCallback(
    (type: string, record: string) =>
      router.history.push(`/settings/access-explain?${new URLSearchParams({ type, record })}`),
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
  // A workspace that locks while it is open goes to the payment page, but for a page of the sign-in
  // that is being opened: this shell is drawn until it is there.
  useEffect(() => {
    if (locked && pathname !== '/billing' && !pathname.startsWith('/login'))
      void router.navigate({ to: '/billing' });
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

  // The panel of "Ask": not there before the first press, kept (closed) after it.
  const [asking, setAsking] = useState<'never' | 'open' | 'closed'>('never');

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
  // What the user made of the app for themselves, each part by its own key.
  const personal = personalLayer(config.data, me.data.features);
  const name = branding.data?.name ?? me.data.tenant.name;
  const logoUrl = branding.data?.logoUrl;

  return (
    <AppRuntime
      // A runtime keeps the client it began with: another user gets a runtime of their own.
      key={`${me.data.tenant.id} ${me.data.user.id}`}
      config={config.data.config}
      {...(personal ? { personal } : {})}
      registry={registry}
      api={api}
      location={href}
      navigate={navigate}
      {...(runtimeQueries ? { queryClient: runtimeQueries } : {})}
      {...(device ? { device } : {})}
      {...(offline ? { offline } : {})}
      {...(me.data.features.includes('access.explain') && me.data.grants.manageMembers
        ? { onRecordAccess: showAccess }
        : {})}
    >
      <RuntimeShell
        layout={layout}
        sidebarVariant={sidebarVariant}
        toggleLabel={t('shell:toggleSidebar')}
        sidebarTitle={t('common:sidebarTitle')}
        sidebarDescription={t('common:sidebarDescription')}
        closeLabel={t('common:close')}
        {...(me.data.navigation ? { navigation: me.data.navigation } : {})}
        ownPages={ownPagesOf(personal)}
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
        {...(me.data.shell ? { shell: me.data.shell } : {})}
        {...(me.data.shell?.ask
          ? { ask: { label: t('shell:ask'), onSelect: () => setAsking('open') } }
          : {})}
        userMenu={[
          ...(me.data.shell?.user ?? []).filter(texts.ready).map(({ key, labelKey, to }) => ({
            key,
            label: texts.t(labelKey),
            onSelect: () => router.history.push(to),
          })),
          // On the platform's address, so not one of the server's entries; a support session has none.
          ...(me.data.signIn?.accountUrl && !me.data.support
            ? [
                {
                  key: 'account-security',
                  label: t('auth:account.menu'),
                  onSelect: () => goTo(me.data.signIn?.accountUrl),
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
        {href.startsWith('/settings/') && me.data.shell && me.data.shell.settings.length > 0 ? (
          <a
            href="/settings"
            data-slot="settings-back"
            className="mb-4 inline-flex min-h-[2.75rem] items-center text-sm underline underline-offset-4"
            onClick={(event) => {
              if (inAppHref(event) === null) return;
              event.preventDefault();
              router.history.push('/settings');
            }}
          >
            {t('shell:settings.menu')}
          </a>
        ) : null}
        {me.data.stage === 'restricted' ? (
          <ReadOnlyBanner shutAt={me.data.shutAt ?? null} onBillingPage={pathname === '/billing'} />
        ) : null}
        {me.data.billingAlert && me.data.stage !== 'restricted' && pathname !== '/billing' ? (
          <BillingAlert alert={me.data.billingAlert} />
        ) : null}
        {pathname !== '/billing' ? <EndingBanner endsAt={me.data.subscriptionEndsAt} /> : null}
        {me.data.askName && pageIdOf(pathname) === homePageId(config.data.config) ? (
          <Suspense fallback={null}>
            <OwnName userId={me.data.user.id} />
          </Suspense>
        ) : null}
        <Outlet />
      </RuntimeShell>
      {me.data.shell?.ask && asking !== 'never' ? (
        <AskPanel
          registry={registry}
          open={asking === 'open'}
          onClose={() => setAsking('closed')}
        />
      ) : null}
    </AppRuntime>
  );
}

/** `/` of a workspace for a user for whom no page opens. */
export function Welcome() {
  const { t } = useTranslation('shell');
  const me = useQuery(meQuery());
  return (
    <section data-slot="no-page" className="flex flex-col gap-2">
      <PageHeader title={t('welcome', { name: me.data?.tenant.name })} />
      <p className="text-muted-foreground">{t('nothingSetUp')}</p>
    </section>
  );
}
