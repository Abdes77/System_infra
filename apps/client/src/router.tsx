// Routes (docs/ARCHITECTURE.md section 9). On a workspace address: `/login`, `/accept-invitation`
// (the link of an invitation email), then the authenticated layout with `/`, `/p/<pageId>`,
// `/builder`, `/settings/members`, `/settings/staff-access`, `/settings/organisation`, `/settings/groups`, `/settings/domain`, `/settings/email`, `/settings/connections` and `/settings/scheduling` (lazy chunks of their own), `/settings/usage` (lazy too), `/settings/modules` and `/settings/modules/<module>` (one lazy chunk), `/settings/device` and `/billing` (the only page a locked workspace opens). On `app.<domain>`: `/login`, `/signup`, `/signup/done` and `/`, the tenant picker.
import { useTranslation } from '@erp/i18n';
import { PageView } from '@erp/runtime';
import type { FetchQueryOptions, QueryKey } from '@tanstack/react-query';
import {
  createRootRoute,
  createRoute,
  createRouter,
  defaultParseSearch,
  defaultStringifySearch,
  Outlet,
  redirect,
} from '@tanstack/react-router';
import { configQuery, errorCode, meQuery, myTenantsQuery, queryClient } from './api';
import { currentDeviceBoot } from './device';
import { isAppHost } from './host';
import { isAway } from './offline-view';
import { pageChunk } from './page-chunk';
import { homePageId, loadRuntimePage } from './page-data';
import { BillingPending, loadBillingPage } from './views/billing/billing-data';
import { BuilderPage, BuilderPending, loadBuilderPage } from './views/builder';
import { ErrorView } from './views/error';
import { Home } from './views/home';
import { LoginPage } from './views/login';
import { NotFound } from './views/not-found';
import { TenantPicker } from './views/picker';
import { Root } from './views/root';
import { AcceptInvitationPage } from './views/settings/accept-invitation';
import {
  DesignSettingsPage,
  DesignSettingsPending,
  loadDesignSettingsPage,
} from './views/settings/design';
import { DevicePage, DevicePending, loadDevicePage } from './views/settings/device';
import { orgDeps } from './views/settings/org-deps';
import {
  loadOrganisationPage,
  OrganisationPending,
  OrganisationRoute,
} from './views/settings/org-pages';
import {
  loadStaffAccessPage,
  StaffAccessPage,
  StaffAccessPending,
} from './views/settings/staff-access';
import { registry, TenantShell } from './views/shell';
import { askedOf } from './views/signup/asked';

// The settings pages for members, the groups, the domain and navigation are their own chunks: the start
// never needs them, so they stay out of the shell's first load (K6, the shell size; T13AS10).
// The groups page checks the feature and `manageMembers` itself. Each chunk also holds its data
// loader (`loadData`), which the route's loader runs through `load` (TNAV2S04).
const MembersPage = pageChunk(
  () => import('./views/settings/members'),
  (m) => m.MembersPage,
);
const DomainPage = pageChunk(
  () => import('./views/settings/domain'),
  (m) => m.DomainPage,
);
const NavigationSettingsPage = pageChunk(
  () => import('./views/settings/navigation'),
  (m) => m.NavigationSettingsPage,
);
const LazyGroups = pageChunk(
  () => import('./views/settings/groups'),
  (m) => m.GroupsPage,
);

/**
 * The loading text of a settings page that is its own chunk, as its route's pending view: the
 * page's own catalog key, element and classes (the shell cannot import the page's chunk).
 */
function chunkPending(namespace: string, key: string) {
  return function ChunkPending() {
    const { t } = useTranslation(namespace);
    return <p className="text-sm text-muted-foreground">{t(key)}</p>;
  };
}
const MembersPending = chunkPending('shell', 'members.loading');
const GroupsPending = chunkPending('shell', 'userGroups.loading');
const DomainPending = chunkPending('shell', 'domain.loading');
const NavigationSettingsPending = chunkPending('shell', 'navigation.loading');
const EmailPending = chunkPending('email', 'loading');
const ConnectionsPending = chunkPending('connectors', 'loading');
function SignupPending() {
  const { t } = useTranslation('billing');
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {t('signup.loading')}
    </p>
  );
}
// The signup pages of `app.<domain>` are chunks of their own too: no workspace needs them.
const SignupPage = pageChunk(
  () => import('./views/track-pages').then((pages) => pages.signup),
  (m) => m.SignupPage,
);
const SignupDonePage = pageChunk(
  () => import('./views/track-pages').then((pages) => pages.done),
  (m) => m.SignupDonePage,
);

/**
 * Whether the loaders take what the cache holds, however old: after a start without a connection
 * until the server answered, and while a page with offline use has none.
 */
const takesCache = (): boolean => currentDeviceBoot()?.offline === true || isAway();

/**
 * Reads `query`; asked again when it is older than the query allows, unless `takesCache`. Without
 * offline use a page that cannot be loaded says so at once, as it always did (`networkMode`).
 */
const read = <T, K extends QueryKey>(query: FetchQueryOptions<T, Error, T, K>): Promise<T> =>
  takesCache()
    ? queryClient.ensureQueryData(query)
    : queryClient.fetchQuery({ ...query, networkMode: 'always' });

/** Resolves to true when a session exists; false for "not signed in"; any other error is thrown. */
async function hasSession(): Promise<boolean> {
  try {
    if (isAppHost()) await queryClient.fetchQuery(myTenantsQuery());
    else await read(meQuery());
    return true;
  } catch (error) {
    if (errorCode(error) === 'UNAUTHENTICATED') return false;
    throw error;
  }
}

// The Connections page is its own chunk, so the shell does not grow (K6).
const ConnectionsPage = pageChunk(
  () => import('./views/settings/connections'),
  (m) => m.ConnectionsPage,
);

const rootRoute = createRootRoute({ component: Root });

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  beforeLoad: async () => {
    // Someone who is signed in has nothing to do here. A failure other than "not signed in"
    // (a user who is not a member, a locked workspace) leaves the page to sign in again.
    if (await hasSession().catch(() => false)) throw redirect({ to: '/' });
  },
  component: LoginPage,
});

const authRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'auth',
  beforeLoad: async ({ location }) => {
    if (!(await hasSession())) throw redirect({ to: '/login' });
    if (!isAppHost()) {
      // A locked workspace opens only the payment page, and needs no configuration for it.
      if ((await read(meQuery())).locked) {
        if (location.pathname !== '/billing') throw redirect({ to: '/billing' });
        return;
      }
      // The configuration is needed by every page of a workspace.
      await read(configQuery());
    }
  },
  component: () => (isAppHost() ? <Outlet /> : <TenantShell />),
});

const indexRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/',
  // A workspace with a home page goes there from the route (QDSN.8): nothing of `/` shows, the
  // previous content stays until the home page has loaded, and the history entry is replaced.
  // Without a home page (or on the app host) it goes on to `Home`, whose effect stays the
  // fallback. No loop: only `/` goes anywhere. Every visit runs it again.
  gcTime: 0,
  loader: () => {
    const pageId = homePageId();
    if (pageId !== undefined) {
      throw redirect({ to: '/p/$pageId', params: { pageId }, replace: true });
    }
  },
  component: () => (isAppHost() ? <TenantPicker /> : <Home />),
});

const pageRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/p/$pageId',
  // The runtime's page: the page id from the address, its parameters from the query string.
  // The blocks' code and declared data, in the runtime's client, before the page shows; the
  // previous page stays meanwhile (QDSN.8). Every visit waits; a change of the query string on
  // the same page does not, nor a start from the device copy (TDSNS14a, `loadRuntimePage`). No
  // pending view: the previous content stays.
  gcTime: 0,
  loader: ({ location }) => loadRuntimePage(registry, location.href),
  component: () => (isAppHost() ? <NotFound /> : <PageView />),
});

const builderRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/builder',
  // The builder's code and a fresh draft, for a user the page lets in, before the page shows
  // (QNAV2.1). No cached match: every visit waits for a fresh draft.
  gcTime: 0,
  loader: () => loadBuilderPage(),
  pendingComponent: BuilderPending,
  component: () => (isAppHost() ? <NotFound /> : <BuilderPage />),
});

const membersRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/settings/members',
  // The page's chunk, then its fresh data, before the page shows; every visit waits (QNAV2.1).
  gcTime: 0,
  loader: () => MembersPage.load(),
  pendingComponent: MembersPending,
  component: () => (isAppHost() ? <NotFound /> : <MembersPage />),
});

const staffAccessRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/settings/staff-access',
  // Fresh data before the page shows, for the user the page lets in; every visit waits (QNAV2.1).
  gcTime: 0,
  loader: () => loadStaffAccessPage(),
  pendingComponent: StaffAccessPending,
  component: () => (isAppHost() ? <NotFound /> : <StaffAccessPage />),
});

const navigationSettingsRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/settings/navigation',
  // The page's chunk, then its fresh data, before the page shows; every visit waits (QNAV2.1).
  gcTime: 0,
  loader: () => NavigationSettingsPage.load(),
  pendingComponent: NavigationSettingsPending,
  component: () => (isAppHost() ? <NotFound /> : <NavigationSettingsPage />),
});

const designSettingsRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/settings/design',
  // Fresh data before the page shows, for the user the page lets in; every visit waits (QNAV2.1).
  gcTime: 0,
  loader: () => loadDesignSettingsPage(),
  pendingComponent: DesignSettingsPending,
  component: () => (isAppHost() ? <NotFound /> : <DesignSettingsPage />),
});

const organisationRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/settings/organisation',
  // The page's chunk and fresh units before the page shows; every visit waits (QNAV2.1).
  gcTime: 0,
  loader: () => loadOrganisationPage(),
  pendingComponent: OrganisationPending,
  component: () => (isAppHost() ? <NotFound /> : <OrganisationRoute />),
});

const groupsRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/settings/groups',
  // The page's chunk, then its fresh data, before the page shows; every visit waits (QNAV2.1).
  gcTime: 0,
  loader: () => LazyGroups.load(orgDeps),
  pendingComponent: GroupsPending,
  component: () => (isAppHost() ? <NotFound /> : <LazyGroups deps={orgDeps} />),
});

const domainRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/settings/domain',
  // The page's chunk, then its fresh data, before the page shows; every visit waits (QNAV2.1).
  gcTime: 0,
  loader: () => DomainPage.load(),
  pendingComponent: DomainPending,
  component: () => (isAppHost() ? <NotFound /> : <DomainPage />),
});

const deviceRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/settings/device',
  // Fresh data before the page shows, for the user the page lets in; every visit waits (QNAV2.1).
  gcTime: 0,
  loader: () => loadDevicePage(),
  pendingComponent: DevicePending,
  component: () => (isAppHost() ? <NotFound /> : <DevicePage />),
});

// The Email page is a chunk of its own, loaded when the page is opened (K6: not in the shell).
const LazyEmailPage = pageChunk(
  () => import('./views/settings/email'),
  (m) => m.EmailPage,
);

const emailRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/settings/email',
  // The page's chunk, then its first tab's fresh data, before the page shows; every visit waits.
  gcTime: 0,
  loader: () => LazyEmailPage.load(),
  pendingComponent: EmailPending,
  component: () => (isAppHost() ? <NotFound /> : <LazyEmailPage />),
});

const connectionsRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/settings/connections',
  // The page's chunk, then its fresh data, before the page shows; every visit waits (QNAV2.1).
  gcTime: 0,
  loader: () => ConnectionsPage.load(),
  pendingComponent: ConnectionsPending,
  component: () => (isAppHost() ? <NotFound /> : <ConnectionsPage />),
});

// The Usage page is a chunk of its own too (K6).
const UsagePage = pageChunk(
  () => import('./views/settings/usage'),
  (m) => m.UsagePage,
);
const UsagePending = chunkPending('limits', 'usage.loading');

const usageRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/settings/usage',
  // The page's chunk, then its fresh data, before the page shows; every visit waits (QNAV2.1).
  gcTime: 0,
  loader: () => UsagePage.load(),
  pendingComponent: UsagePending,
  component: () => (isAppHost() ? <NotFound /> : <UsagePage />),
});

// The module settings pages are one chunk (K6).
const ModulesPage = pageChunk(
  () => import('./views/settings/module-settings/list'),
  (m) => m.ModuleSettingsPage,
);
const ModulesPending = chunkPending('shell', 'moduleSettings.loading');

const modulesRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/settings/modules',
  // The chunk, then fresh data, before the page shows; every visit waits (QNAV2.1).
  gcTime: 0,
  loader: () => ModulesPage.load(),
  pendingComponent: ModulesPending,
  component: () => (isAppHost() ? <NotFound /> : <ModulesPage />),
});

const moduleRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/settings/modules/$module',
  gcTime: 0,
  loader: ({ params }) => ModulesPage.load(params.module),
  pendingComponent: ModulesPending,
  component: function ModuleSettings() {
    const { module } = moduleRoute.useParams();
    return isAppHost() ? <NotFound /> : <ModulesPage module={module} />;
  },
});

// The payment page is a chunk of its own, loaded for a locked workspace too.
const BillingPage = pageChunk(
  () => import('./views/track-pages').then((pages) => pages.billing),
  (m) => m.BillingPage,
);

// Settings, Scheduling: its pending view, its chunk and its route stand together here, so they move
// in one piece to a file of the shell's (TUI17, SPEC section 11).
const SchedulingPending = chunkPending('meetings', 'loading');
const SchedulingPage = pageChunk(
  () => import('./views/settings/scheduling'),
  (m) => m.SchedulingPage,
);
const schedulingRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/settings/scheduling',
  // The page's chunk, then its fresh data, before the page shows; every visit waits (QNAV2.1).
  gcTime: 0,
  loader: () => SchedulingPage.load(),
  pendingComponent: SchedulingPending,
  component: () => (isAppHost() ? <NotFound /> : <SchedulingPage />),
});

const billingRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/billing',
  // Fresh status before the page shows; every visit waits (QNAV2.1).
  gcTime: 0,
  // `?checkout=done` is where the payment page returns to; any other value is nothing.
  validateSearch: (search: Record<string, unknown>): { checkout?: 'done' } =>
    search.checkout === 'done' ? { checkout: 'done' } : {},
  // The chunk and the status side by side: neither waits for the other.
  loader: () =>
    isAppHost() ? undefined : Promise.all([BillingPage.load(), loadBillingPage()]).then(() => {}),
  pendingComponent: BillingPending,
  component: function Billing() {
    const { checkout } = billingRoute.useSearch();
    return isAppHost() ? <NotFound /> : <BillingPage checkoutDone={checkout === 'done'} />;
  },
});

// The link of an invitation email; the visitor may not be signed in yet.
const acceptInvitationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/accept-invitation',
  validateSearch: (search: Record<string, unknown>): { id: string } => ({
    id: typeof search.id === 'string' ? search.id : '',
  }),
  component: function AcceptInvitation() {
    const { id } = acceptInvitationRoute.useSearch();
    return isAppHost() ? <NotFound /> : <AcceptInvitationPage invitationId={id} />;
  },
});

// Signup (`app.<domain>` only): the visitor may not be signed in yet; the page signs them in.
// A link may name an offer, a plan and seats; anything else in the address is dropped.
const signupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/signup',
  validateSearch: (
    search: Record<string, unknown>,
  ): { cancelled: boolean; offer?: string; plan?: string; seats?: number } => ({
    ...askedOf(search),
    cancelled: search.cancelled === 1 || search.cancelled === '1' || search.cancelled === true,
  }),
  loader: () => (isAppHost() ? SignupPage.load() : undefined),
  pendingComponent: SignupPending,
  component: function Signup() {
    const search = signupRoute.useSearch();
    const navigate = signupRoute.useNavigate();
    return isAppHost() ? (
      <SignupPage
        cancelled={search.cancelled}
        // The router keeps what `validateSearch` left out, so it is dropped here once more.
        asked={askedOf(search)}
        onVerified={(signupId) => void navigate({ to: '/signup/done', search: { signupId } })}
      />
    ) : (
      <NotFound />
    );
  },
});

// Where Checkout returns; it follows the signup until the workspace exists.
const signupDoneRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/signup/done',
  validateSearch: (search: Record<string, unknown>): { signupId: string } => ({
    signupId: typeof search.signupId === 'string' ? search.signupId : '',
  }),
  loader: () => (isAppHost() ? SignupDonePage.load() : undefined),
  pendingComponent: SignupPending,
  component: function SignupDone() {
    const { signupId } = signupDoneRoute.useSearch();
    return isAppHost() ? <SignupDonePage signupId={signupId} /> : <NotFound />;
  },
});

// An offer code (`?offer=`) stays as it is written. The router's own reading takes `1e10` or
// `1.50` for a number and then rewrites the address with another code.
function parseSearch(search: string) {
  const parsed = defaultParseSearch(search);
  const offer = new URLSearchParams(search).get('offer');
  return offer === null ? parsed : { ...parsed, offer };
}
function stringifySearch(search: Record<string, unknown>): string {
  const written = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    const one =
      key === 'offer' && typeof value === 'string'
        ? value
        : new URLSearchParams(defaultStringifySearch({ [key]: value })).get(key);
    if (one !== null) written.set(key, one);
  }
  return written.size > 0 ? `?${written}` : '';
}

export const router = createRouter({
  parseSearch,
  stringifySearch,
  routeTree: rootRoute.addChildren([
    loginRoute,
    acceptInvitationRoute,
    signupRoute,
    signupDoneRoute,
    authRoute.addChildren([
      indexRoute,
      pageRoute,
      builderRoute,
      membersRoute,
      staffAccessRoute,
      navigationSettingsRoute,
      designSettingsRoute,
      organisationRoute,
      groupsRoute,
      domainRoute,
      emailRoute,
      connectionsRoute,
      schedulingRoute,
      deviceRoute,
      usageRoute,
      modulesRoute,
      moduleRoute,
      billingRoute,
    ]),
  ]),
  defaultNotFoundComponent: NotFound,
  defaultErrorComponent: ErrorView,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
