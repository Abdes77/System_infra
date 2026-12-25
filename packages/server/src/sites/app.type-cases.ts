// Type cases of the site app (track TWS1; autobuild/SPEC.md Q45.116): a route that does not pass the
// one order does not compile. Vitest does not typecheck, and the package's tsconfig includes only
// `src`, so these cases live here, as those of `adapters/email.type-cases.ts`. Each function is
// exported and never called; each `@ts-expect-error` line must stay an error, or `pnpm typecheck`
// fails with "Unused '@ts-expect-error' directive". `test/sites/app.test.ts` checks the file is here.
import type { SiteSection } from '@erp/site';
import { createSiteApp, type SiteApp } from './app.ts';
import type { SiteSectionRef } from './loaders.ts';
import type { SiteRoute } from './serve.ts';

const answer = async (): Promise<Response> => new Response('made up');

/** Added to the finished app: refused, by whatever name. */
export function caseAddedLater(app: SiteApp): void {
  // @ts-expect-error a route gets into the app by `routes` alone
  app.get('/_s/made-up', answer);
  // @ts-expect-error a route gets into the app by `routes` alone
  app.post('/_s/made-up', answer);
  // @ts-expect-error a route gets into the app by `routes` alone
  app.all('/_s/made-up', answer);
  // @ts-expect-error a route gets into the app by `routes` alone
  app.on('GET', '/_s/made-up', answer);
  // @ts-expect-error a stage would run before the order
  app.use('*', answer);
  // @ts-expect-error a second app would answer without the order
  app.route('/_s', app);
  // @ts-expect-error a second app would answer without the order
  app.mount('/_s', answer);
}

/** A bare handler in the list: refused. */
export function caseBareHandler(): SiteApp {
  // @ts-expect-error a route says what it needs; `aroundSite` is put around it by the app
  return createSiteApp({ routes: [answer] });
}

/** A route that does not say which part of the order it needs: refused. */
export function caseNoNeeds(): SiteApp {
  const route = { method: 'GET', path: '/_s/made-up', feature: null, handle: answer } as const;
  // @ts-expect-error `needs` is missing
  return createSiteApp({ routes: [route] });
}

/** A route beside `/_s/`: refused, pages of the tenant live there. */
export function caseOtherPath(): SiteRoute {
  // @ts-expect-error the path starts with `/_s/`
  return { method: 'GET', path: '/made-up', needs: 'live', feature: null, handle: answer };
}

/** What is accepted. */
export function caseAccepted(): SiteApp {
  return createSiteApp({
    routes: [{ method: 'GET', path: '/_s/made-up', needs: 'live', feature: null, handle: answer }],
  });
}

type Same<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/** A loader gets the section as `@erp/site` has it. */
export const sectionIsTheSame: Same<SiteSectionRef, SiteSection> = true;
