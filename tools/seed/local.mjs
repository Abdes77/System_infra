// Which database addresses are on this machine: the seed writes demo data nowhere else
// (`localUrlsProblem` and `main` of index.mjs, `seedInboxDemo` of inbox-demo.mjs).
import { loadDbEnv } from '../../packages/db/src/env.ts';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** Whether the database URL points at this machine; throws when it is no URL. */
export function isOnThisMachine(databaseUrl) {
  const url = new URL(databaseUrl);
  // The driver connects to a `host` of the query instead of the URL's own.
  const hosts = [url.hostname, ...url.searchParams.getAll('host')];
  return hosts.every((h) => LOCAL_HOSTS.has(h));
}

/**
 * Refuses an environment in which a database that `getTenantDb` and `platformApi` connect to (those
 * of `erp_client`) is not on this machine, or has no address. It reads the environment they read.
 */
export function requireLocalDatabase() {
  const { platformUrl, tenantUrls } = loadDbEnv('client', process.env);
  const isLocal = (url) => {
    try {
      return isOnThisMachine(url);
    } catch {
      return false; // no URL; the error of `new URL` would hold it
    }
  };
  if (![platformUrl, ...Object.values(tenantUrls)].every(isLocal)) {
    throw new Error('seed: demo data is made on a database of this machine only');
  }
}
