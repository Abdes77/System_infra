import { createRootRoute, createRouter } from '@tanstack/react-router';
import { screenRoutes } from './screens';

const rootRoute = createRootRoute({});

export const router = createRouter({
  routeTree: rootRoute.addChildren(screenRoutes(import.meta.glob('./screens/*.tsx'), rootRoute)),
});
