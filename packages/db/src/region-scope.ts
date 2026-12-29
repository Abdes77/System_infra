// The one exception to the region guard of tenant-db.ts (docs/design/part-31.md 2.18, TS7BS12):
// until track TS7E the control plane makes the workspaces of every region, so provisioning reaches
// the database of another one. Only packages/server/src/provision.ts enters the scope
// (packages/server/test/regions/cross-region-callers.test.ts reads the sources).
import { AsyncLocalStorage } from 'node:async_hooks';
import { currentDbRole } from './db-role.ts';
import { isRegionalDeployment } from './regions.ts';

/** One run of `withCrossRegion`; `open` until its function has settled. */
interface CrossRegionScope {
  open: boolean;
}

/** Never on `globalThis`: a second copy of this package has no scope and so refuses. */
const scopes = new AsyncLocalStorage<CrossRegionScope>();

/**
 * Runs `fn`; inside it, and in nothing that runs beside it, a client pool of another region's
 * database may be opened. It ends when `fn` settles: work `fn` left behind is refused again.
 * Refused in a regional deployment unless the process role is `admin`.
 */
export async function withCrossRegion<T>(purpose: 'provision', fn: () => Promise<T>): Promise<T> {
  if (purpose !== 'provision') throw new TypeError('withCrossRegion: unknown purpose');
  if (isRegionalDeployment() && currentDbRole() !== 'admin') {
    throw new Error('withCrossRegion: only the control plane reaches the databases of a region');
  }
  const scope: CrossRegionScope = { open: true };
  try {
    return await scopes.run(scope, fn);
  } finally {
    scope.open = false;
  }
}

/** Whether the caller runs inside a `withCrossRegion` that has not ended (tenant-db.ts only). */
export function insideCrossRegion(): boolean {
  return scopes.getStore()?.open === true;
}
