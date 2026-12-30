// The portal's addresses: `/signin`, and the pages of a signed-in person under one layout
// (`views/signed-in.tsx`): `/`, `/profile`, and the company's pages at `/p/<id>`; and `/l`, the page
// behind a public link, which knows no session. Every other address is not found.
import {
  createRootRoute,
  createRoute,
  createRouter,
  type ErrorComponentProps,
  redirect,
} from '@tanstack/react-router';
import { safeNext } from './next';
import { pagesNow } from './page-data';
import { Home } from './views/home';
import { NotFound } from './views/not-found';
import { Profile } from './views/profile';
import { Root, Waiting } from './views/root';
import { SignedIn } from './views/signed-in';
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
// The loaders of `/` and `/p/<id>` run before the address is drawn, and until they are done the last
// page stays on screen. While there is none yet, the layout itself waits for what it needs, and they
// wait for nothing.
const homeRoute = createRoute({
  getParentRoute: () => signedInRoute,
  path: '/',
  gcTime: 0,
  loader: () => {
    const pages = pagesNow();
    pages?.dropNavigation();
    const pageId = pages?.landingPage();
    if (pageId !== undefined)
      throw redirect({ to: '/p/$pageId', params: { pageId }, replace: true });
  },
  component: Home,
});
const pageRoute = createRoute({
  getParentRoute: () => signedInRoute,
  path: '/p/$pageId',
  gcTime: 0,
  loader: ({ location }) => pagesNow()?.loadPageBehind(location.href),
  // The layout draws its pages only once the lazy entry is there.
  component: function CompanyPage() {
    const pages = pagesNow();
    return pages ? <pages.RuntimePage /> : null;
  },
});
const profileRoute = createRoute({
  getParentRoute: () => signedInRoute,
  path: '/profile',
  component: Profile,
});

// The token is not in this address any more: `link-token.ts` took it out before the router was made.
const linkRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/l',
  // Its code holds the page runtime. One that could not be loaded is asked for again by "Try again".
  loader: () => import('./link-page'),
  pendingComponent: Waiting,
  component: function PublicLink() {
    const { LinkPage } = linkRoute.useLoaderData();
    return <LinkPage />;
  },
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
    linkRoute,
    signedInRoute.addChildren([homeRoute, pageRoute, profileRoute]),
  ]),
  defaultNotFoundComponent: NotFound,
  defaultErrorComponent: Failed,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
