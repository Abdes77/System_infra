// Routes of the admin app: `/login`, then the authenticated layout with `/` (to the tenants list),
// `/tenants`, `/tenants/<id>`, `/templates`, `/templates/<id>`, `/templates/<id>/edit`, `/upgrades` and `/upgrades/review`.
import { createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router';
import { errorCode, meQuery, queryClient } from './api';
import { TemplatePage } from './routes/templates/detail';
import { EditPage } from './routes/templates/edit';
import { LibraryPage } from './routes/templates/library';
import { UpgradesPage } from './routes/upgrades/page';
import { ReviewPage } from './routes/upgrades/review';
import { LoginPage } from './views/login';
import { NotFound } from './views/not-found';
import { Root } from './views/root';
import { StaffShell } from './views/shell';
import { TenantPage } from './views/tenants/detail';
import { TenantsPage } from './views/tenants/list';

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

const upgradeReviewRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/upgrades/review',
  validateSearch: (search: Record<string, unknown>) => ({
    tenantId: typeof search.tenantId === 'string' ? search.tenantId : '',
    templateId: typeof search.templateId === 'string' ? search.templateId : '',
    version: Number.isInteger(Number(search.version)) ? Number(search.version) : 0,
  }),
  component: function UpgradeReview() {
    const { tenantId, templateId, version } = upgradeReviewRoute.useSearch();
    return <ReviewPage tenantId={tenantId} templateId={templateId} version={version} />;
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
      upgradeReviewRoute,
    ]),
  ]),
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
