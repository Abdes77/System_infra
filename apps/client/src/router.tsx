// Routes (docs/ARCHITECTURE.md section 9). On a workspace address: `/login`, then the
// authenticated layout with `/` and `/p/<pageId>`. On `app.<domain>`: `/login` and `/`, the
// tenant picker.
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
import { BuilderPage } from './views/builder';
import { ErrorView } from './views/error';
import { LoginPage } from './views/login';
import { NotFound } from './views/not-found';
import { TenantPicker } from './views/picker';
import { Root } from './views/root';
import { TenantShell, Welcome } from './views/shell';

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
  beforeLoad: async () => {
    if (!(await hasSession())) throw redirect({ to: '/login' });
    // The configuration is needed by every page of a workspace.
    if (!isAppHost()) {
      await queryClient.fetchQuery(configQuery());
    }
  },
  component: () => (isAppHost() ? <Outlet /> : <TenantShell />),
});

const indexRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/',
  component: () => (isAppHost() ? <TenantPicker /> : <Welcome />),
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
  component: () => (isAppHost() ? <NotFound /> : <BuilderPage />),
});

export const router = createRouter({
  routeTree: rootRoute.addChildren([
    loginRoute,
    authRoute.addChildren([indexRoute, pageRoute, builderRoute]),
  ]),
  defaultNotFoundComponent: NotFound,
  defaultErrorComponent: ErrorView,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
