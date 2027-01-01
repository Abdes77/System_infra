// The server of the tenants' websites (track TWS1, docs/design/part-45.md 5; autobuild/SPEC.md
// Q45.106 to Q45.108, Q45.116), a Hono app of its own that knows neither a workspace nor a session:
//   the headers of every answer (headers.ts), the routes under `/_s/`, each through `aroundSite`,
//   `robots.txt`, `sitemap.xml` (search.ts) and the pages (pages.ts) through `aroundPage`, and for
//   everything else the plain 404.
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
  wrongRegionRefusal,
} from '../middleware/hosting.ts';
import { reportError as defaultReporter, type ErrorReporter } from '../middleware/report.ts';
import { NO_SCRIPT } from './addresses.ts';
import { type SiteAssets, siteAssets } from './assets.ts';
import { notFound, plainAnswer, sealAnswer } from './headers.ts';
import { siteHostResolver } from './host.ts';
import { type SitePart, sitePages } from './pages.ts';
import { PREVIEW_PATH } from './preview.ts';
import { robotsAnswer, sitemapAnswer } from './search.ts';
import {
  aroundPage,
  aroundSite,
  createSiteGate,
  processSiteGate,
  type SiteRoute,
} from './serve.ts';

export interface SiteAppDeps {
  /** The routes under `/_s/`, in the order they are asked. */
  routes: readonly SiteRoute[];
  /** What is read of the parts; default `PARTS`. Only tests give another. */
  parts?: readonly SitePart[];
  /** The script and the fonts; default: those of this build. Only tests give others. */
  assets?: SiteAssets;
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

/** What stands in the place of a token, in full or with something a mail program left on it. */
const TOKEN_LIKE = /[A-Za-z0-9_-]{43}/g;

/**
 * What must not be told of the address of a private link: the part that holds the token, as it was
 * sent (its letters may be written `%41`) and as it was read, and what in it looks like a token.
 */
function secretsOf(c: Context | null): string[] {
  if (c === null || !c.req.path.startsWith(PREVIEW_PATH)) return [];
  const at = PREVIEW_PATH.split('/').length - 1;
  return [new URL(c.req.url).pathname, c.req.path]
    .map((path) => path.split('/')[at] ?? '')
    .flatMap((part) => [part, ...(part.match(TOKEN_LIKE) ?? [])])
    .filter((secret) => secret.length >= 43);
}

/** `text` without the tokens of private links, in an address or alone. */
const withoutTokens = (text: string, secrets: readonly string[]): string =>
  secrets
    .reduce((cut, secret) => cut.replaceAll(secret, '...'), text)
    .replace(SECRET_ADDRESS, '$1...');

/**
 * An error as it may be told: a private link carries its token in the address, and an error's words
 * may hold the address. A new error with name, words and stack; a `cause` or any other member could
 * hold it too and is left behind.
 */
function tellable(error: unknown, c: Context | null): Error {
  const secrets = secretsOf(c);
  const from = error instanceof Error ? error : new Error(String(error));
  const told = new Error(withoutTokens(from.message, secrets));
  told.name = from.name;
  told.stack = withoutTokens(from.stack ?? '', secrets);
  return told;
}

export function createSiteApp(deps: SiteAppDeps): SiteApp {
  const { routes, now, reportError = defaultReporter } = deps;
  const gate =
    now === undefined
      ? processSiteGate()
      : createSiteGate({ now, resolver: siteHostResolver({ now }) });

  const report = (error: unknown, c: Context | null): string => {
    const requestId = newId();
    // Never waited for; a reporter that fails takes no page with it.
    (async () => reportError(tellable(error, c), { requestId }))().catch(() => {});
    return requestId;
  };

  /** The answer to an error of ours: a 5xx, for the network then shows the page it has. */
  function failed(error: unknown, c: Context): Response {
    if (error instanceof TenantBusyError) {
      return plainAnswer(503, { 'Retry-After': String(error.retryAfterSeconds) });
    }
    // The tenant's database moves: nothing to report.
    if (hostingRefusal(error) !== null) {
      return plainAnswer(503, { 'Retry-After': String(TENANT_MOVING_RETRY_SECONDS) });
    }
    // A tenant of another region is unknown here, also when only its database says so.
    if (wrongRegionRefusal(error)) return notFound();
    logDatabaseMismatch(error);
    const requestId = report(error, c);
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

  app.get('/robots.txt', aroundPage(gate, robotsAnswer));
  app.get('/sitemap.xml', aroundPage(gate, sitemapAnswer));

  const pages = sitePages({
    parts: deps.parts ?? PARTS,
    script: (deps.assets ?? siteAssets()).script?.hash ?? NO_SCRIPT,
    report: (error) => void report(error, null),
    ...(now === undefined ? {} : { now }),
  });
  app.get('*', aroundPage(gate, pages));
  // Also the end for what somebody adds to the finished app past its type: it is never reached.
  app.all('*', () => notFound());
  return app as SiteApp;
}
