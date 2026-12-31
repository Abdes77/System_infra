import { PageView } from '@erp/runtime';
import { createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { MembersPage } from './views/settings/members';
const rootRoute = createRootRoute({});

const pageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/p/$pageId',
  component: () => <PageView />,
});

const settingsRoute = (path: string, component: () => null) =>
  createRoute({ getParentRoute: () => rootRoute, path, component });

export const router = createRouter({
  routeTree: rootRoute.addChildren([pageRoute, settingsRoute('/settings/members', MembersPage)]),
});
