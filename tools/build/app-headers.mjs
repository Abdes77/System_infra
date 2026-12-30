// The headers the hosted app sends, read from `apps/<app>/vercel.json`, for the local servers and
// the browser tests: nothing else in the repository types a header value of the apps again.
// Vercel's own @vercel/routing-utils turns the `source` patterns into regular expressions, as
// `vercel build` does.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getTransformedRoutes } from '@vercel/routing-utils';
import { root as repoRoot } from '../dev/lib.mjs';

/**
 * The headers `apps/<app>/vercel.json` gives the answer to `path` (a query or a hash is left out),
 * under the names written there. Every rule whose pattern fits counts; of two rules with the same
 * header the later one wins. A rule with a condition (`has`, `missing`) is refused: a path alone
 * does not tell whether it applies.
 * @param {string} app
 * @param {string} path
 * @param {string} [root]
 * @returns {Record<string, string>}
 */
export function headersFor(app, path, root = repoRoot) {
  const file = `apps/${app}/vercel.json`;
  const { headers } = JSON.parse(readFileSync(join(root, file), 'utf8'));
  const { routes, error } = getTransformedRoutes({ headers });
  if (error) throw new Error(`${file}: ${error.message}`);
  const pathname = path.split(/[?#]/, 1)[0];
  /** @type {Map<string, [string, string]>} */
  const found = new Map();
  for (const rule of routes ?? []) {
    if (rule.has || rule.missing)
      throw new Error(`${file}: a header rule with a condition cannot be answered from a path`);
    // Vercel compares paths without regard to capitals.
    if (!new RegExp(rule.src, 'i').test(pathname)) continue;
    for (const [key, value] of Object.entries(rule.headers)) {
      found.set(key.toLowerCase(), [key, value]);
    }
  }
  return Object.fromEntries(found.values());
}

/**
 * A Vite plugin for a local server (development and preview): every answer, `/api` included,
 * carries the app's hosted Permissions-Policy, so that a device closed on the host is closed here
 * too. Only this header: the development server needs inline scripts, which the content policy
 * of the host refuses. `pre`: it stands before the plugins of the app's own configuration, which
 * answer some paths themselves (`/locales/*.json`).
 * @param {string} app
 * @param {string} [root]
 */
export function permissionsPolicy(app, root = repoRoot) {
  const name = 'Permissions-Policy';
  const send = (server) => {
    server.middlewares.use((req, res, next) => {
      const value = headersFor(app, req.url ?? '/', root)[name];
      if (value !== undefined) res.setHeader(name, value);
      next();
    });
  };
  return {
    name: 'erp-permissions-policy',
    enforce: /** @type {const} */ ('pre'),
    configureServer: send,
    configurePreviewServer: send,
  };
}
