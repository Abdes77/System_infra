// Routes (docs/ARCHITECTURE.md section 9). On a workspace address: `/login`, `/accept-invitation`
// (the link of an invitation email), then the authenticated layout with `/`, `/p/<pageId>`,
// `/builder`, `/settings/members`, `/settings/staff-access`, `/settings/organisation`, `/settings/groups`, `/settings/domain`, `/settings/email`, `/settings/connections` (its own lazy chunk), `/settings/device` and `/billing` (the only page a locked workspace opens). On `app.<domain>`: `/login`, `/signup`, `/signup/done` and `/`, the tenant picker.
import { PageView } from '@erp/runtime';
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from '@tanstack/react-router';
import { configQuery, errorCode, meQuery, myTenantsQuery, queryClient } from './api';
import { isAppHost } from './host';
import { pageChunk } from './page-chunk';
import { BillingPage } from './views/billing/billing';
import { BillingPending, loadBillingPage } from './views/billing/billing-data';
import { BuilderPage, BuilderPending, loadBuilderPage } from './views/builder';
import { ErrorView } from './views/error';
import { Home } from './views/home';
import { LoginPage } from './views/login';
import { NotFound } from './views/not-found';
import { TenantPicker } from './views/picker';
import { Root } from './views/root';
import { AcceptInvitationPage } from './views/settings/accept-invitation';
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
import { TenantShell } from './views/shell';
import { SignupDonePage } from './views/signup/done';
import { SignupPage } from './views/signup/signup';

// The settings pages for members, the groups and the domain are their own chunks: the start
// never needs them, so they stay out of the shell's first load (K6, the shell size; T13AS10).
// The groups page checks the feature and `manageMembers` itself.
const MembersPage = pageChunk(async () => (await import('./views/settings/members')).MembersPage);
const DomainPage = pageChunk(async () => (await import('./views/settings/domain')).DomainPage);
const LazyGroups = pageChunk(async () => (await import('./views/settings/groups')).GroupsPage);

/** Resolves to true when a session exists; false for "not signed in"; any other error is thrown. */
async function hasSession(): Promise<boolean> {
  try {
    if (isAppHost()) await queryClient.fetchQuery(myTenantsQuery());
    else await queryClient.fetchQuery(meQuery());
    return true;
  } catch (error) {
    if (errorCode(error) === 'UNAUTHENTICATED') return false;
    throw error;
  }
}

// The Connections page is its own chunk, so the shell does not grow (K6).
const ConnectionsPage = pageChunk(
  async () => (await import('./views/settings/connections')).ConnectionsPage,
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
      if ((await queryClient.fetchQuery(meQuery())).locked) {
        if (location.pathname !== '/billing') throw redirect({ to: '/billing' });
        return;
      }
      // The configuration is needed by every page of a workspace.
      await queryClient.fetchQuery(configQuery());
    }
  },
  component: () => (isAppHost() ? <Outlet /> : <TenantShell />),
});

const indexRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/',
  component: () => (isAppHost() ? <TenantPicker /> : <Home />),
});

const pageRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/p/$pageId',
  // The runtime's page: the page id from the address, its parameters from the query string.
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
  loader: () => MembersPage.load(),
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
  loader: () => LazyGroups.load(),
  component: () => (isAppHost() ? <NotFound /> : <LazyGroups deps={orgDeps} />),
});

const domainRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/settings/domain',
  loader: () => DomainPage.load(),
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
const LazyEmailPage = pageChunk(async () => (await import('./views/settings/email')).EmailPage);

const emailRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/settings/email',
  loader: () => LazyEmailPage.load(),
  component: () => (isAppHost() ? <NotFound /> : <LazyEmailPage />),
});

const connectionsRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/settings/connections',
  loader: () => ConnectionsPage.load(),
  component: () => (isAppHost() ? <NotFound /> : <ConnectionsPage />),
});

const billingRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/billing',
  // Fresh status before the page shows; every visit waits (QNAV2.1).
  gcTime: 0,
  loader: () => loadBillingPage(),
  pendingComponent: BillingPending,
  component: () => (isAppHost() ? <NotFound /> : <BillingPage />),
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
const signupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/signup',
  validateSearch: (search: Record<string, unknown>): { cancelled: boolean } => ({
    cancelled: search.cancelled === 1 || search.cancelled === '1' || search.cancelled === true,
  }),
  component: function Signup() {
    const { cancelled } = signupRoute.useSearch();
    return isAppHost() ? <SignupPage cancelled={cancelled} /> : <NotFound />;
  },
});

// Where Checkout returns; it follows the signup until the workspace exists.
const signupDoneRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/signup/done',
  validateSearch: (search: Record<string, unknown>): { signupId: string } => ({
    signupId: typeof search.signupId === 'string' ? search.signupId : '',
  }),
  component: function SignupDone() {
    const { signupId } = signupDoneRoute.useSearch();
    return isAppHost() ? <SignupDonePage signupId={signupId} /> : <NotFound />;
  },
});

export const router = createRouter({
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
      organisationRoute,
      groupsRoute,
      domainRoute,
      emailRoute,
      connectionsRoute,
      deviceRoute,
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
