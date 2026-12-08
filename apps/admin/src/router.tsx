// Routes of the admin app: `/login`, then the authenticated layout with `/` (to the tenants list),
// `/tenants`, `/tenants/<id>`, `/templates`, `/templates/<id>`, `/templates/<id>/edit`, `/upgrades`, `/connectors`, `/operations`, `/credits` and `/credits/<month>`.
import { createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router';
import { errorCode, meQuery, queryClient } from './api';
import { ConnectorsPage } from './routes/connectors';
import { CreditsMonthPage } from './routes/credits/month';
import { CreditsPage } from './routes/credits/page';
import { OperationsPage } from './routes/operations/page';
import { TemplatePage } from './routes/templates/detail';
import { EditPage } from './routes/templates/edit';
import { LibraryPage } from './routes/templates/library';
import { UpgradesPage } from './routes/upgrades/page';
import { LoginPage } from './views/login';
import { NotFound } from './views/not-found';
import { Root } from './views/root';
import { StaffShell } from './views/shell';
import { TenantPage } from './views/tenants/detail';
import { TenantsPage, validateTenantsSearch } from './views/tenants/list';

/** Resolves to true when a staff session exists; false for "not signed in"; other errors are thrown. */
async function hasSession(): Promise<boolean> {
  try {
    await queryClient.fetchQuery(meQuery());
    return true;
  } catch (error) {
    if (errorCode(error) === 'UNAUTHENTICATED') return false;
    throw error;
  }
}

const rootRoute = createRootRoute({ component: Root, notFoundComponent: NotFound });

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  beforeLoad: async () => {
    if (await hasSession().catch(() => false)) throw redirect({ to: '/tenants' });
  },
  component: LoginPage,
});

const authRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'auth',
  beforeLoad: async () => {
    if (!(await hasSession())) throw redirect({ to: '/login' });
  },
  component: StaffShell,
});

const indexRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/tenants' });
  },
});

const tenantsRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/tenants',
  validateSearch: validateTenantsSearch,
  component: TenantsPage,
});

const tenantRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/tenants/$tenantId',
  component: function Tenant() {
    const { tenantId } = tenantRoute.useParams();
    return <TenantPage tenantId={tenantId} />;
  },
});

const templatesRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/templates',
  component: LibraryPage,
});

const templateRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/templates/$templateId',
  component: function Template() {
    const { templateId } = templateRoute.useParams();
    return <TemplatePage templateId={templateId} />;
  },
});

const templateEditRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/templates/$templateId/edit',
  component: function TemplateEdit() {
    const { templateId } = templateEditRoute.useParams();
    return <EditPage templateId={templateId} />;
  },
});

const upgradesRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/upgrades',
  component: UpgradesPage,
});

const connectorsRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/connectors',
  component: ConnectorsPage,
});

const operationsRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/operations',
  component: OperationsPage,
});

const creditsRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/credits',
  component: CreditsPage,
});

const creditsMonthRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/credits/$month',
  component: function CreditsMonth() {
    const { month } = creditsMonthRoute.useParams();
    return <CreditsMonthPage month={month} />;
  },
});

export const router = createRouter({
  routeTree: rootRoute.addChildren([
    loginRoute,
    authRoute.addChildren([
      indexRoute,
      tenantsRoute,
      tenantRoute,
      templatesRoute,
      templateRoute,
      templateEditRoute,
      upgradesRoute,
      connectorsRoute,
      operationsRoute,
      creditsRoute,
      creditsMonthRoute,
    ]),
  ]),
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
