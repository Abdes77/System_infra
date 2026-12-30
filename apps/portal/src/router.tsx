// The portal's addresses: `/signin`, and the pages of a signed-in person under one layout
// (`views/signed-in.tsx`): `/` and `/profile`, and the company's pages (TUI23S08). Every other
// address is not found.
import {
  createRootRoute,
  createRoute,
  createRouter,
  type ErrorComponentProps,
} from '@tanstack/react-router';
import { safeNext } from './next';
import { NotFound } from './views/not-found';
import { Profile } from './views/profile';
import { Root } from './views/root';
import { Home, SignedIn } from './views/signed-in';
import { SignIn } from './views/signin';
import { Unavailable } from './views/unavailable';

const rootRoute = createRootRoute({ component: Root });

export interface SignInSearch {
  /** The page the sign-in leads on to. */
  next?: string | undefined;
  /** Somebody signed out, and it is not known whether their session ended. */
  left?: 1 | undefined;
}

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/signin',
  // Both are always named: the router lays these over what the address holds, so a refused `next`
  // that is left out would stay in it.
  validateSearch: (search: Record<string, unknown>): SignInSearch => ({
    next: safeNext(search.next),
    left: search.left === undefined ? undefined : 1,
  }),
  component: SignIn,
});

const signedInRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'signed-in',
  component: SignedIn,
});
const homeRoute = createRoute({ getParentRoute: () => signedInRoute, path: '/', component: Home });
const profileRoute = createRoute({
  getParentRoute: () => signedInRoute,
  path: '/profile',
  component: Profile,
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
  routeTree: rootRoute.addChildren([
    signInRoute,
    signedInRoute.addChildren([homeRoute, profileRoute]),
  ]),
  defaultNotFoundComponent: NotFound,
  defaultErrorComponent: Failed,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
