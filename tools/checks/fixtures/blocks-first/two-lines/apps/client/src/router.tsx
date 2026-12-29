import { PageView } from '@erp/runtime';
import { createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { MembersPage } from './views/settings/members';
const rootRoute = createRootRoute({});

const pageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/p/$pageId',
  component: () => <PageView />,
});

const membersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings/members',
  component: MembersPage,
});

export const router = createRouter({ routeTree: rootRoute.addChildren([pageRoute, membersRoute]) });
