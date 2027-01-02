// Routes of the admin app: `/login`, then the authenticated layout with `/` (to the tenants list),
// `/tenants`, `/tenants/<id>?tab=&days=&run=`, `/templates`, `/templates/<id>`, `/templates/<id>/edit`, `/upgrades`, `/connectors`,
// `/personal-switch`, `/operations`, `/billing-policies`, `/trials`, `/limits`, `/setting-presets`, `/credits`, `/credits/<month>`, `/automations`, `/automations/<key>/<number>`, `/money`, `/money/<tenant id>`, `/staff` (to `/staff/roles`), `/staff/roles` and `/staff/users`, `/upgrades/review`, `/email` and `/passkeys`,
// and the pages of `views/care/routes.tsx` (`/alerts`).
import type { FetchQueryOptions, QueryKey } from '@tanstack/react-query';
import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  redirect,
} from '@tanstack/react-router';
import {
  errorCode,
  meQuery,
  queryClient,
  staffRolesQuery,
  staffUsersQuery,
  tenantQuery,
} from './api';
import { AutomationsPage } from './routes/automations/page';
import { VersionPage } from './routes/automations/version';
import { policiesQuery } from './routes/billing-policies/queries';
import { ConnectorsPage } from './routes/connectors';
import { CreditsMonthPage } from './routes/credits/month';
import { CreditsPage } from './routes/credits/page';
import { DesignPage, platformGetQuery } from './routes/design/page';
import { EmailPage } from './routes/email/page';
import { validateLimitsSearch } from './routes/limits/queries';
import { MoneyPage } from './routes/money/page';
import { MoneyTenantPage } from './routes/money/tenant';
import { OperationsPage } from './routes/operations/page';
import { PersonalSwitchPage } from './routes/personal-switch/page';
import { PlanPage, PlansPage } from './routes/plans/page';
import { planQuery, plansListQuery } from './routes/plans/queries';
import { validatePresetsSearch } from './routes/setting-presets/queries';
import { TemplatePage } from './routes/templates/detail';
import { EditPage } from './routes/templates/edit';
import { LibraryPage } from './routes/templates/library';
import { templateQuery, templateVersionsQuery } from './routes/templates/queries';
import { offersFilter, offersQuery, validateTrialsSearch } from './routes/trials/queries';
import { UpgradesPage } from './routes/upgrades/page';
import { ReviewPage } from './routes/upgrades/review';
import { careRoutes } from './views/care/routes';
import { validateTenantSearch } from './views/care/tenant-tabs';
import { LoginPage } from './views/login';
import { NotFound } from './views/not-found';
import { Root } from './views/root';
import { StaffShell } from './views/shell';
import { StaffLayout } from './views/staff/layout';
import { RolesPage } from './views/staff/roles';
import { UsersPage } from './views/staff/users';
import { TenantPage } from './views/tenants/detail';
import { TenantsPage, validateTenantsSearch } from './views/tenants/list';
import { overridesQuery } from './views/tenants/overrides-query';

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

/**
 * Puts fresh data of one query in the cache for a route loader; resolves in every case. An error
 * stays in the cache, where the page draws it with its own state. A query that answers
 * `UNAUTHENTICATED` is removed instead, so the page asks again once `Root` listens to the end of
 * the session (on a cold start nothing listens yet) and the app goes to the sign-in page.
 */
async function loadFresh<TQueryFnData, TError, TData, TQueryKey extends QueryKey>(
  options: FetchQueryOptions<TQueryFnData, TError, TData, TQueryKey>,
): Promise<void> {
  try {
    await queryClient.fetchQuery(options);
  } catch (error) {
    if (errorCode(error) === 'UNAUTHENTICATED') {
      queryClient.removeQueries({ queryKey: options.queryKey, exact: true });
    }
  }
}

/** Waits for every given load together (the slowest one, not their sum). */
async function loadAll(loads: Promise<void>[]): Promise<void> {
  await Promise.all(loads);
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
  validateSearch: validateTenantSearch,
  // The plan and billing tabs draw `overrides.get` and the plans; they load with the tenant.
  gcTime: 0,
  // A tab chosen on the page changes only the search, which runs no loader: it asks for its own data.
  loader: ({ params }) =>
    loadAll([
      loadFresh(tenantQuery(params.tenantId)),
      loadFresh(overridesQuery(params.tenantId)),
      loadFresh(plansListQuery()),
    ]),
  component: function Tenant() {
    const { tenantId } = tenantRoute.useParams();
    // The router hands on what `validateSearch` dropped, so it is dropped here once more.
    const { tab } = validateTenantSearch(tenantRoute.useSearch());
    return <TenantPage tenantId={tenantId} tab={tab} />;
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
  gcTime: 0,
  loader: ({ params }) =>
    loadAll([
      loadFresh(templateQuery(params.templateId)),
      loadFresh(templateVersionsQuery(params.templateId)),
    ]),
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

const passkeysRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/passkeys',
  component: lazyRouteComponent(() => import('./views/passkeys'), 'PasskeysPage'),
});

const emailRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/email',
  component: EmailPage,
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

const connectorsRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/connectors',
  component: ConnectorsPage,
});

const designRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/design',
  gcTime: 0,
  loader: () => loadAll([loadFresh(platformGetQuery())]),
  component: DesignPage,
});

const plansRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/plans',
  gcTime: 0,
  loader: () => loadAll([loadFresh(plansListQuery())]),
  component: PlansPage,
});

const planRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/plans/$planKey',
  gcTime: 0,
  loader: ({ params }) => loadAll([loadFresh(planQuery(params.planKey))]),
  component: function Plan() {
    const { planKey } = planRoute.useParams();
    // A page per plan: no message or pending save of another plan carries over.
    return <PlanPage key={planKey} planKey={planKey} />;
  },
});

const billingPoliciesRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/billing-policies',
  gcTime: 0,
  loader: () => loadAll([loadFresh(policiesQuery())]),
  // Its code is loaded when the page is opened, together with its data.
  component: lazyRouteComponent(
    () => import('./routes/billing-policies/page'),
    'BillingPoliciesPage',
  ),
});

const trialsRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/trials',
  // Typed as no search of its own: the router's types merge the search of every route, and
  // `status` of the offers is not the `status` of the tenants list. The page reads it through
  // `validateTrialsSearch`.
  validateSearch: validateTrialsSearch as (raw: Record<string, unknown>) => object,
  gcTime: 0,
  // On entry only: a filter that is chosen on the page is asked for by the page.
  loader: ({ cause, location }) =>
    cause === 'stay'
      ? undefined
      : loadAll([
          loadFresh(
            offersQuery(
              offersFilter(validateTrialsSearch(location.search as Record<string, unknown>)),
            ),
          ),
          loadFresh(plansListQuery()),
        ]),
  component: lazyRouteComponent(() => import('./routes/trials/page'), 'TrialsPage'),
});

const limitsRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/limits',
  // Typed as no search of its own, as `/trials` is. No loader: a role without `usage.read` asks
  // for nothing, and the page itself asks.
  validateSearch: validateLimitsSearch as (raw: Record<string, unknown>) => object,
  component: lazyRouteComponent(() => import('./routes/limits/page'), 'LimitsPage'),
});

const settingPresetsRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/setting-presets',
  // `?preset=`. Typed as no search of its own, as `/trials` is. No loader: the page asks.
  validateSearch: validatePresetsSearch as (raw: Record<string, unknown>) => object,
  component: lazyRouteComponent(
    () => import('./routes/setting-presets/page'),
    'SettingPresetsPage',
  ),
});

const personalSwitchRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/personal-switch',
  component: PersonalSwitchPage,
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

const moneyRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/money',
  component: MoneyPage,
});

const moneyTenantRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/money/$tenantId',
  component: function MoneyTenant() {
    const { tenantId } = moneyTenantRoute.useParams();
    // A page per workspace: no dialog or message of another one carries over.
    return <MoneyTenantPage key={tenantId} tenantId={tenantId} />;
  },
});

const automationsRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/automations',
  component: AutomationsPage,
});

const automationVersionRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/automations/$key/$number',
  component: function AutomationVersionPage() {
    const { key, number } = automationVersionRoute.useParams();
    // A page per version: no drawer, question or message of another one carries over.
    return <VersionPage key={`${key}/${number}`} automationKey={key} number={number} />;
  },
});

const staffRoute = createRoute({
  getParentRoute: () => authRoute,
  path: '/staff',
  component: StaffLayout,
});

const staffIndexRoute = createRoute({
  getParentRoute: () => staffRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/staff/roles' });
  },
});

const staffRolesRoute = createRoute({
  getParentRoute: () => staffRoute,
  path: '/roles',
  gcTime: 0,
  loader: () => loadAll([loadFresh(staffRolesQuery())]),
  component: RolesPage,
});

const staffUsersRoute = createRoute({
  getParentRoute: () => staffRoute,
  path: '/users',
  gcTime: 0,
  loader: () => loadAll([loadFresh(staffUsersQuery()), loadFresh(staffRolesQuery())]),
  component: UsersPage,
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
      emailRoute,
      passkeysRoute,
      upgradeReviewRoute,
      connectorsRoute,
      plansRoute,
      designRoute,
      planRoute,
      billingPoliciesRoute,
      trialsRoute,
      limitsRoute,
      settingPresetsRoute,
      personalSwitchRoute,
      operationsRoute,
      creditsRoute,
      creditsMonthRoute,
      automationsRoute,
      automationVersionRoute,
      moneyRoute,
      moneyTenantRoute,
      staffRoute.addChildren([staffIndexRoute, staffRolesRoute, staffUsersRoute]),
      ...careRoutes(authRoute),
    ]),
  ]),
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
