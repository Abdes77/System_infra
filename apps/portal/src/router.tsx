// The portal's addresses: `/` and `/signin`, which show the company's head over an empty card until
// sign-in (TUI23S05) and the company's pages (TUI23S08) are there. Every other address is not found.
import { AuthLayout } from '@erp/ui';
import {
  createRootRoute,
  createRoute,
  createRouter,
  type ErrorComponentProps,
} from '@tanstack/react-router';
import { PortalHead } from './head';
import { NotFound } from './views/not-found';
import { Root } from './views/root';
import { Unavailable } from './views/unavailable';

const rootRoute = createRootRoute({ component: Root });

const Start = () => (
  <main>
    <AuthLayout logo={<PortalHead />} />
  </main>
);

const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: Start });
const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/signin',
  component: Start,
});

/** A page that failed: the router would show the error's own text, which nobody here can read. */
function Failed({ reset }: ErrorComponentProps) {
  return (
    <Unavailable
      why="unreachable"
      onRetry={() => {
        reset();
        void router.invalidate();
      }}
    />
  );
}

export const router = createRouter({
  routeTree: rootRoute.addChildren([indexRoute, signInRoute]),
  defaultNotFoundComponent: NotFound,
  defaultErrorComponent: Failed,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
