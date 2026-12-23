// What the reporting copy of a move's target has seen (docs/design/part-30.md 2.21, part-32.md 2.13).
// A report may read a copy that is minutes behind. On a copy that has not replayed the tenant's
// hosting row yet, `hosting.enter` finds none and lets the read through: the report shows no rows, as
// if that were right. Once the copy has replayed `incoming`, `enter` refuses there and the read runs
// on the database itself; once it has replayed `active`, it has every row written before.
import type { Env } from '../env.ts';
import { loadReportingUrls } from '../env.ts';
import { endReportingPool, hasOpenPool, reportingStatement } from '../tenant-db.ts';

/** `none`: the database has no reporting copy. */
export type ReportingCopySight = 'none' | 'yes' | 'behind';

/** A copy that answers later than this is `behind`. */
const LIMIT_MS = 2_000;
const REFUSED = new Set(['TENANT_NOT_HOSTED', 'TENANT_MOVED']);

/**
 * Whether the reporting copy of `databaseId` already refuses the tenant, as `erp_client` sees it.
 * Anything but that refusal is `behind`, an error and an unreachable copy included. `env` holds the
 * client's URLs, as for every use of a reporting copy.
 */
export async function reportingCopySees(
  tenantId: string,
  databaseId: string,
  env: Env,
): Promise<ReportingCopySight> {
  const url = loadReportingUrls(env)[databaseId.toLowerCase()];
  if (!url) return 'none';
  const wasOpen = hasOpenPool(url);
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(resolve, LIMIT_MS, 'late');
  });
  const asked = reportingStatement(
    databaseId,
    env,
    url,
    'select hosting.enter($1::uuid, $2::text, false)',
    [tenantId, databaseId],
  ).then(
    () => 'behind' as const,
    (error: { code?: unknown; message?: unknown } | null) =>
      error?.code === 'P0001' && REFUSED.has(String(error.message)) ? 'yes' : 'behind',
  );
  const answer = await Promise.race([asked, late]);
  clearTimeout(timer);
  // A copy that does not answer would keep its connection open for as long as it is waited for.
  if (!wasOpen) await endReportingPool(url, answer === 'late' ? 0 : 5);
  return answer === 'late' ? 'behind' : answer;
}
