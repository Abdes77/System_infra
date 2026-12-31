import { PageView } from '@erp/runtime';
import { createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { title } from './title';
const rootRoute = createRootRoute({});

const pageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/p/$pageId',
  component: () => <PageView />,
});

const salesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sales',
  component: SalesPage,
});

function SalesPage() {
  return (
    <>
      <h1>{title()}</h1>
      <PageView />
    </>
  );
}

export const router = createRouter({ routeTree: rootRoute.addChildren([pageRoute, salesRoute]) });
