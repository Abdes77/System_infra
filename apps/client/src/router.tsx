// Routes (docs/ARCHITECTURE.md section 9). On a workspace address: `/login`, `/signed-in`, `/login/password`, `/login/second-factor`, `/accept-invitation`
// (the link of an invitation email), then the authenticated layout with `/`, `/p/<pageId>`,
// `/builder`, `/chat`, `/settings/members`, `/settings/organisation`, `/settings/groups`, `/settings/domain`, `/settings/email`, `/settings/device`, `/module/<key>`, the pages of `screens/` (found by file: `/outputs`, `/settings`, `/settings/ai-replies`, `/settings/channels`, `/settings/connections`, `/settings/currencies`, `/settings/design`, `/settings/imports`, `/settings/knowledge`, `/settings/legal-entities`, `/settings/modules`, `/settings/modules/<module>`, `/settings/personal`, `/settings/scheduling`, `/settings/shared`, `/settings/sign-in`, `/settings/staff-access`, `/settings/usage`, `/settings/voice`, `/shared/<id>`, `/my/<id>`) and `/billing` (a chunk of its own; the only page a locked workspace opens, and open to every member). On `app.<domain>`: `/login`, `/login/password`, `/signup`, `/signup/done`, `/account` (the person's own ways of signing in and their sign-ins) and `/`, the tenant picker.
import { useTranslation } from '@erp/i18n';
import { PageView, useRuntime } from '@erp/runtime';
import { type FetchQueryOptions, type QueryKey, useQuery } from '@tanstack/react-query';
import {
  createRootRoute,
  createRoute,
  createRouter,
  defaultParseSearch,
  defaultStringifySearch,
  Outlet,
  redirect,
  useParams,
} from '@tanstack/react-router';
import {
  configQuery,
  errorCode,
  keepWanted,
  meQuery,
  myTenantsQuery,
  needsSecondFactor,
  queryClient,
  sessionSignal,
} from './api';
import { currentDeviceBoot } from './device';
import { lockedModuleOf } from './gate';
import { isAppHost } from './host';
import {
  accountSearch,
  forgetLeft,
  PASSWORD_PATH,
  SECOND_FACTOR_PATH,
  safeNext,
  secondFactorTo,
  signinSearch,
  takeLongNext,
  wantedPath,
  withKept,
} from './next-path';
import { isAway } from './offline-view';
import { chunkPending, pageChunk } from './page-chunk';
import { cachedMe, dropNavigation, homePageId, loadRuntimePage } from './page-data';
import { ModuleView, screenRoutes } from './screens';
import { BillingPending, loadBillingPage } from './views/billing/billing-data';
import { BuilderPage, BuilderPending, loadBuilderPage } from './views/builder';
import { ErrorView } from './views/error';
import { Home } from './views/home';
import { NotFound } from './views/not-found';
import { Root } from './views/root';
import { DevicePage, DevicePending, loadDevicePage } from './views/settings/device';
import { orgDeps } from './views/settings/org-deps';
import {
  loadOrganisationPage,
  OrganisationPending,
  OrganisationRoute,
} from './views/settings/org-pages';
import { loadBlocks, registry, TenantShell } from './views/shell';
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

const MembersPending = chunkPending('shell', 'members.loading');
const GroupsPending = chunkPending('shell', 'userGroups.loading');
const DomainPending = chunkPending('shell', 'domain.loading');
const NavigationSettingsPending = chunkPending('shell', 'navigation.loading');
const EmailPending = chunkPending('email', 'loading');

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
    if (isAppHost()) {
      const { ownerQuery } = await sessionSignal();
      // One after the other: when somebody else signs in between the two, their list stands under
      // the name of the person before until the change is heard, never the other way round.
      await queryClient.fetchQuery(ownerQuery());
      await queryClient.fetchQuery(myTenantsQuery());
    } else await read(meQuery());
    return true;
  } catch (error) {
    if (errorCode(error) === 'UNAUTHENTICATED') return false;
    throw error;
  }
}

/** The id of the person `me` names; undefined when it names nobody: their page stays shut then. */
const personHere = (): string | undefined => cachedMe()?.user?.id;

const rootRoute = createRootRoute({ component: Root });

// The pages with the sign-in form are chunks of their own (this one and the invitation's, below):
// whoever is signed in never needs them.
const LoginPage = pageChunk(
  () => import('./views/login'),
  (m) => m.LoginPage,
);

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  validateSearch: (search: Record<string, unknown>) => signinSearch(search),
  beforeLoad: async ({ search, location }) => {
    // The page is wanted whatever session there is; with `workspace` it asks whose that one is.
    if (search.again || search.error || search.workspace) return;
    // Someone who is signed in has nothing to do here. A failure other than "not signed in"
    // (a user who is not a member, a locked workspace) leaves the page to sign in again.
    if (await hasSession().catch(() => false)) {
      forgetLeft();
      const wanted = withKept(search, location.state, personHere());
      throw redirect({ href: wantedPath(wanted) ?? '/' });
    }
  },
  loader: () => LoginPage.load(),
  component: LoginPage,
});

// The last words in a tab that a workspace's page opened for a sign-in (`SignedInPage` of
// login.tsx): the path is one a hand-off may lead to, which `/login` is not.
const signedInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/signed-in',
  loader: () => LoginPage.load(),
  component: LoginPage,
});

const SecondFactorPage = pageChunk(
  () => import('./views/login-second-factor'),
  (m) => m.SecondFactorPage,
);

// On both kinds of address; its own chunk, which holds the QR encoder. The page itself finds out who is here, so it has no `beforeLoad`.
const secondFactorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: SECOND_FACTOR_PATH,
  validateSearch: (search: Record<string, unknown>) => signinSearch(search, true),
  loader: () => SecondFactorPage.load(),
  component: SecondFactorPage,
});

// On both kinds of address; the page finds out itself whether a password can be set here.
const PasswordPage = pageChunk(
  () => import('./views/login-password'),
  (m) => m.PasswordPage,
);

const passwordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: PASSWORD_PATH,
  validateSearch: (search: Record<string, unknown>) => signinSearch(search),
  loader: () => PasswordPage.load(),
  component: PasswordPage,
});

const AccountPage = pageChunk(
  () => import('./views/account'),
  (m) => m.AccountPage,
);

// The person's own account, on the platform only. Outside the guard of the other pages: without a
// session it keeps the wanted page in the address of the sign-in, not in the history entry.
const accountRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/account',
  validateSearch: accountSearch,
  beforeLoad: async ({ location }) => {
    if (!isAppHost()) return;
    // Asked first and without `ownerQuery`, whose refusal would lead to `/login` without the path.
    const { platformOwner } = await sessionSignal();
    if ((await platformOwner()) !== null) {
      const signedIn = await hasSession().catch((error) => {
        if (!needsSecondFactor(error)) throw error;
        throw redirect({ href: secondFactorTo(location.publicHref) });
      });
      if (signedIn) return;
    }
    // A wanted path that is too long for the address of the sign-in is left out.
    const next = safeNext(location.publicHref) ?? '/account';
    throw redirect({ href: `/login?next=${encodeURIComponent(next)}` });
  },
  loader: async () => {
    if (isAppHost()) await AccountPage.load();
  },
  component: () => (isAppHost() ? <AccountPage /> : <NotFound />),
});

const authRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'auth',
  beforeLoad: async ({ location }) => {
    const signedIn = await hasSession().catch((error) => {
      // A session that still needs its second factor gets it first, then the page asked for.
      if (!needsSecondFactor(error)) throw error;
      throw redirect({ href: secondFactorTo(location.publicHref) });
    });
    if (!signedIn) throw redirect({ to: '/login', state: keepWanted(location) });
    if (!isAppHost()) {
      // Back from a sign-in on the platform, whose link did not name the wanted path.
      const long = takeLongNext(personHere());
      if (long && location.pathname === '/') throw redirect({ href: long });
      // A locked workspace opens only the payment page, and needs no configuration for it.
      if ((await read(meQuery())).locked) {
        if (location.pathname !== '/billing') throw redirect({ to: '/billing' });
        return;
      }
      // The configuration and the blocks are needed by every page of a workspace.
      await Promise.all([read(configQuery()), loadBlocks()]);
    }
  },
  component: () => (isAppHost() ? <Outlet /> : <TenantShell />),
});

// Its own chunk: it opens on `app.<domain>` alone, so no workspace needs it at its start.
const TenantPicker = pageChunk(
  () => import('./views/picker'),
  (m) => m.TenantPicker,
);
const PickerPending = chunkPending('common', 'loading');

const indexRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/',
  // A user of a workspace goes to the page they land on from the route (QDSN.8): nothing of `/`
  // shows, the previous content stays until that page has loaded, and the history entry is replaced.
  // Without a page (or on the app host) it goes on to `Home`, whose effect stays the
  // fallback. No loop: only `/` goes anywhere. Every visit runs it again.
  gcTime: 0,
  loader: async () => {
    if (isAppHost()) return TenantPicker.load();
    dropNavigation();
    const pageId = homePageId();
    if (pageId !== undefined) {
      throw redirect({ to: '/p/$pageId', params: { pageId }, replace: true });
    }
  },
  // While the picker's chunk loads; a workspace's `/` shows nothing (QDSN.8).
  pendingComponent: () => (isAppHost() ? <PickerPending /> : null),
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
  loader: async ({ location }) => {
    if (lockedModuleOf(cachedMe(), location.href)) await ModuleView.load();
    await loadRuntimePage(registry, location.href);
  },
  component: () => (isAppHost() ? <NotFound /> : <RuntimePage />),
});

/** The page of the company's app, or the module page in the place of a locked module's page. */
function RuntimePage() {
  const rt = useRuntime('PageRoute');
  const me = useQuery(meQuery(), queryClient).data;
  const locked = lockedModuleOf(me, rt.location.pathname);
  return locked ? <ModuleView moduleKey={locked} /> : <PageView />;
}

const moduleRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/module/$key',
  loader: async () => {
    if (!isAppHost()) await ModuleView.load();
  },
  component: function ModuleRoute() {
    const { key } = useParams({ strict: false });
    return isAppHost() ? <NotFound /> : <ModuleView key={key} moduleKey={key ?? ''} />;
  },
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

// The AI chat is a chunk of its own; its loader also loads the code of the chat block. It is no file
// of `screens/`: such a page is given no block registry, which this one needs for its loader and to
// draw the block, and may not import it from the shell (K6: the first load is split and grows).
const LazyChatPage = pageChunk(
  () => import('./views/chat'),
  (m) => m.ChatPage,
);
const ChatPending = chunkPending('shell', 'chat.loading');

const chatRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/chat',
  // The page's chunk and the block's code before the page shows (QNAV2.1).
  gcTime: 0,
  loader: () => LazyChatPage.load(registry),
  pendingComponent: ChatPending,
  component: () => (isAppHost() ? <NotFound /> : <LazyChatPage registry={registry} />),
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

const navigationSettingsRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/settings/navigation',
  // The page's chunk, then its fresh data, before the page shows; every visit waits (QNAV2.1).
  gcTime: 0,
  loader: () => NavigationSettingsPage.load(),
  pendingComponent: NavigationSettingsPending,
  component: () => (isAppHost() ? <NotFound /> : <NavigationSettingsPage />),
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

// The payment page is a chunk of its own, loaded for a locked workspace too.
const BillingPage = pageChunk(
  () => import('./views/track-pages').then((pages) => pages.billing),
  (m) => m.BillingPage,
);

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
// Its own chunk, as the second factor is: only the link of an invitation's email opens it.
const AcceptInvitationPage = pageChunk(
  () => import('./views/settings/accept-invitation'),
  (m) => m.AcceptInvitationPage,
);
const AcceptInvitationPending = chunkPending('shell', 'members.accept.working');

const acceptInvitationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/accept-invitation',
  validateSearch: (search: Record<string, unknown>): { id: string } => ({
    id: typeof search.id === 'string' ? search.id : '',
  }),
  loader: () => (isAppHost() ? undefined : AcceptInvitationPage.load()),
  pendingComponent: AcceptInvitationPending,
  component: function AcceptInvitation() {
    const { id } = acceptInvitationRoute.useSearch();
    return isAppHost() ? <NotFound /> : <AcceptInvitationPage invitationId={id} />;
  },
});

// The two signup pages are chunks too: they open on `app.<domain>` alone, so no workspace needs them
// at its start (K6: not in the shell).
const SignupPage = pageChunk(
  () => import('./views/track-pages').then((pages) => pages.signup),
  (m) => m.SignupPage,
);
const SignupDonePage = pageChunk(
  () => import('./views/track-pages').then((pages) => pages.done),
  (m) => m.SignupDonePage,
);
function SignupPending() {
  const { t } = useTranslation('billing');
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {t('signup.loading')}
    </p>
  );
}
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
    signedInRoute,
    secondFactorRoute,
    passwordRoute,
    accountRoute,
    acceptInvitationRoute,
    signupRoute,
    signupDoneRoute,
    authRoute.addChildren([
      indexRoute,
      pageRoute,
      builderRoute,
      chatRoute,
      membersRoute,
      navigationSettingsRoute,
      organisationRoute,
      groupsRoute,
      domainRoute,
      emailRoute,
      deviceRoute,
      billingRoute,
      moduleRoute,
      ...screenRoutes(import.meta.glob('./screens/*.tsx'), authRoute),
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
