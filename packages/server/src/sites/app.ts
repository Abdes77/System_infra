// The server of the tenants' websites (track TWS1, docs/design/part-45.md 5; autobuild/SPEC.md
// Q45.106 to Q45.108, Q45.116), a Hono app of its own that knows neither a workspace nor a session:
//   the headers of every answer (headers.ts), the routes under `/_s/`, each through `aroundSite`,
//   the pages through `aroundPage` (pages.ts), and for everything else the plain 404.
// The hostname decides the site, and nothing else in a request does. Every deliberate "off" is that
// 404; an error of ours is a 5xx that nobody keeps, so that the network goes on showing what it has.
import { isDbUnavailable, TenantBusyError } from '@erp/db';
import { newId } from '@erp/db/id';
import { PARTS } from '@erp/site';
import { type Context, Hono } from 'hono';
import { hostnameOf } from '../middleware/host.ts';
import {
  hostingRefusal,
  logDatabaseMismatch,
  TENANT_MOVING_RETRY_SECONDS,
} from '../middleware/hosting.ts';
import { reportError as defaultReporter, type ErrorReporter } from '../middleware/report.ts';
import { isPortalToken } from '../portal/session.ts';
import { scriptHash } from './addresses.ts';
import { notFound, plainAnswer, sealAnswer } from './headers.ts';
import { siteHostResolver } from './host.ts';
import { type SitePart, sitePages } from './pages.ts';
import { PREVIEW_PATH } from './preview.ts';
import { aroundPage, aroundSite, createSiteGate, type SiteRoute } from './serve.ts';

export interface SiteAppDeps {
  /** The routes under `/_s/`, in the order they are asked. */
  routes: readonly SiteRoute[];
  /** What is read of the parts; default `PARTS`. Only tests give another. */
  parts?: readonly SitePart[];
  /** The clock of everything that is kept. */
  now?: () => number;
  /** Told of every error of ours; default: Sentry when `SENTRY_DSN` is set. */
  reportError?: ErrorReporter;
}

/** What would add a route or a stage past the order. */
type Adding =
  | 'all'
  | 'basePath'
  | 'delete'
  | 'get'
  | 'mount'
  | 'on'
  | 'options'
  | 'patch'
  | 'post'
  | 'put'
  | 'query'
  | 'route'
  | 'use';

/** The finished app: a route gets into it by `routes` alone, so it always passes the order. */
export type SiteApp = Hono & { readonly [K in Adding]: never };

const SECRET_ADDRESS = /(_s(?:\/|%2f)preview(?:\/|%2f))[^\s/?#"'<>)\]}]+/gi;

/** `text` without the token of a private link, in an address or alone. */
function withoutToken(text: string, token: string | null): string {
  const cut = token === null ? text : text.replaceAll(token, '...');
  return cut.replace(SECRET_ADDRESS, '$1...');
}

/**
 * An error as it may be told: a private link carries its token in the address, and an error's words
 * may hold the address. A new error with name, words and stack; a `cause` or any other member could
 * hold it too and is left behind.
 */
function tellable(error: unknown, path: string): Error {
  const asked = path.startsWith(PREVIEW_PATH)
    ? path.slice(PREVIEW_PATH.length).split('/')[0]
    : null;
  const token = isPortalToken(asked) ? asked : null;
  const from = error instanceof Error ? error : new Error(String(error));
  const told = new Error(withoutToken(from.message, token));
  told.name = from.name;
  told.stack = withoutToken(from.stack ?? '', token);
  return told;
}

export function createSiteApp(deps: SiteAppDeps): SiteApp {
  const { routes, now, reportError = defaultReporter } = deps;
  const gate = createSiteGate(
    now === undefined ? {} : { now, resolver: siteHostResolver({ now }) },
  );

  const report = (error: unknown, path: string): string => {
    const requestId = newId();
    // Never waited for; a reporter that fails takes no page with it.
    (async () => reportError(tellable(error, path), { requestId }))().catch(() => {});
    return requestId;
  };

  /** The answer to an error of ours: always a 5xx, for the network then shows the page it has. */
  function failed(error: unknown, c: Context): Response {
    if (error instanceof TenantBusyError) {
      return plainAnswer(503, { 'Retry-After': String(error.retryAfterSeconds) });
    }
    // The tenant's database moves: nothing to report.
    if (hostingRefusal(error) !== null) {
      return plainAnswer(503, { 'Retry-After': String(TENANT_MOVING_RETRY_SECONDS) });
    }
    logDatabaseMismatch(error);
    const requestId = report(error, c.req.path);
    return plainAnswer(isDbUnavailable(error) ? 503 : 500, { 'X-Request-Id': requestId });
  }

  const app = new Hono();
  app.onError(failed);
  app.use('*', async (c, next) => {
    try {
      await next();
    } catch (error) {
      // What was thrown and is no `Error` passes `onError` by.
      c.res = failed(error, c);
    }
    const sealed = sealAnswer(c.res, {
      hostname: hostnameOf(c.req.raw),
      secretAddress: c.req.path.startsWith(PREVIEW_PATH),
    });
    // Emptied first: Hono would add the headers of the answer before to the new one.
    c.res = undefined;
    c.res = sealed;
  });

  const known = new Set<string>();
  for (const route of routes) {
    const name = `${route.method} ${route.path}`;
    if (!route.path.startsWith('/_s/')) throw new TypeError(`${name}: not under /_s/`);
    if (known.has(name)) throw new TypeError(`${name} is given twice`);
    known.add(name);
    app.on(route.method, route.path, aroundSite(route, gate, now));
  }
  app.all('/_s/*', () => notFound());

  const pages = sitePages({
    parts: deps.parts ?? PARTS,
    script: scriptHash(),
    report: (error) => void report(error, ''),
    ...(now === undefined ? {} : { now }),
  });
  app.get('*', aroundPage(gate, pages));
  // Also the end for what somebody adds to the finished app past its type: it is never reached.
  app.all('*', () => notFound());
  return app as SiteApp;
}
