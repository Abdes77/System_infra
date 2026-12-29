// The tenant databases a tick leaves out (T12H): those this process does not reach by their state and
// its addresses (`tenantReach` of `@erp/db`); another host may. Whoever claims work of a tenant
// database asks here first and does not claim what belongs to one of them, so that nothing loses an
// attempt, is marked failed or holds up the work of the other databases. The tick names them in its
// summary (`unreached`).
import { type TenantReach, tenantReach } from '@erp/db';
import { answersWithin } from '@erp/jobs';

/** As which role this process opens a tenant database; default `tenantReach`. Seam of the ticks. */
export type ReachOf = (databaseId: string) => Promise<Pick<TenantReach, 'role'>>;

/** What a tick gives its parts: names a database that was left out. */
export type LeftOut = (databaseId: string) => void;

/** How long the question to one database may take, in milliseconds. */
const ANSWER_MS = 2_000;

/**
 * Those of `databaseIds` that are `off` here, in lower case and sorted. They are asked at once. One
 * that gives no answer in time, or an error, is not `off`: its work is taken and fails as the work of
 * a database that is away does.
 */
export async function unreachedOf(
  databaseIds: Iterable<string>,
  reachOf: ReachOf = tenantReach,
): Promise<string[]> {
  const ids = [...new Set([...databaseIds].map((id) => id.toLowerCase()))].sort();
  const off = await Promise.all(
    ids.map(async (id) => {
      try {
        return (await answersWithin(ANSWER_MS, reachOf(id))).role === 'off';
      } catch {
        return false;
      }
    }),
  );
  return ids.filter((_, i) => off[i]);
}

/** The databases a tick left out, for its summary: nothing when there is none. */
export const unreachedIn = (ids: ReadonlySet<string>): { unreached?: string[] } =>
  ids.size > 0 ? { unreached: [...ids].sort() } : {};
