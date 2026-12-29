// The question about posted financial documents (`postedDocuments` of `delete.ts`) as the hourly part
// asks it: of many tenants, on many databases, within one run. One database that hangs must not take
// the run from the others, hour after hour (the same tenants stand first each time). So a question
// waits ASK_MAX_MS at most, whatever a transaction may take in this process, and a database that could
// not be reached, that this process does not open (`TenantReachOffError`, T12H; the tick then names it)
// or that was slow to fail is not asked again in this run: its tenants wait for the next hour.
// One that had less than ASK_MAX_MS for its answer, near the end of the run, is not judged by that.
// A database that answers with an error at once is asked for its other tenants: that costs the run
// nothing, and the error may be of that one tenant only.
import { isDbUnavailable, TenantReachOffError } from '@erp/db';
import type { LeftOut } from '../fleet/unreached.ts';
import { postedDocuments } from './delete.ts';

/** The most one question waits for the tenant's database. */
export const ASK_MAX_MS = 5_000;
/** And the least, also when the run has less time left for it. */
const ASK_MIN_MS = 1_000;
/** A failure that took this long counts against the whole database. */
const SLOW_FAILURE_MS = 1_000;

export interface PostedAsks {
  /** Whether the database failed in this run: its tenants are left for the next hour. */
  failed(databaseId: string): boolean;
  /** `postedDocuments` of a tenant of `databaseId`, within `roomMs`; throws without an answer. */
  ask(tenantId: string, databaseId: string, roomMs: number): Promise<boolean>;
}

/** The questions of one run; `leftOut` is told a database this process does not reach. */
export function postedAsks(leftOut?: LeftOut): PostedAsks {
  const failed = new Set<string>();
  return {
    failed: (databaseId) => failed.has(databaseId),
    async ask(tenantId, databaseId, roomMs) {
      const ms = Math.min(ASK_MAX_MS, Math.max(ASK_MIN_MS, roomMs));
      const began = performance.now();
      let late = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      // What is left behind ends by the limit of its own transaction.
      const limit = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          late = true;
          reject(new Error('posted documents: no answer in time'));
        }, ms);
      });
      try {
        return await Promise.race([postedDocuments(tenantId), limit]);
      } catch (error) {
        const slow = late ? ms >= ASK_MAX_MS : performance.now() - began >= SLOW_FAILURE_MS;
        const off = error instanceof TenantReachOffError;
        if (off) leftOut?.(databaseId);
        if (off || slow || isDbUnavailable(error)) {
          failed.add(databaseId);
          console.error(`lifecycle: posted_documents.database_failed ${databaseId}`);
        }
        throw error;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
