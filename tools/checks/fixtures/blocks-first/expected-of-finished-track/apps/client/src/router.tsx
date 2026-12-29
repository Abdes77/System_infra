import { PageView } from '@erp/runtime';
import { createRootRoute, createRoute, createRouter } from '@tanstack/react-router';

const rootRoute = createRootRoute({});

const pageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/p/$pageId',
  component: () => <PageView />,
});

export const router = createRouter({ routeTree: rootRoute.addChildren([pageRoute]) });
