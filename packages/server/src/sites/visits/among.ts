// Which companies have rows of visits (track TWS3, step TWS3S09; autobuild/SPEC.md Q45.306): for the
// `among` of a schedule. Each company is asked by itself, in its own context, one small read by the
// primary key; no function of the database sees two.
import { getTenantDb } from '@erp/db';
import type { ScheduleAmong } from '@erp/jobs';

/** How many companies are asked at once. */
const AT_ONCE = 4;
/** After this long whoever has not answered is named: a pass of the schedules waits for this. */
const ASKING_MS = 20_000;

const TABLES = {
  beacons: ['site_beacons'],
  // An outcome can have a landing address without a visitor.
  any: ['site_beacons', 'site_visitors', 'site_visits', 'site_consents', 'site_outcomes'],
} as const;

/** Whether the company has a row in one of `tables`. */
async function hasRows(tenantId: string, tables: readonly string[]): Promise<boolean> {
  const one = tables.map(
    (table) => `exists (select from tenant.${table} where tenant_id = $1::uuid)`,
  );
  const [row] = await getTenantDb(tenantId).read((tx) =>
    tx.query<{ found: boolean }>(`select ${one.join(' or ')} as found`, [tx.tenantId]),
  );
  return row?.found === true;
}

/**
 * Of the companies asked about, those with a page view (`beacons`), or with anything of visitors at
 * all (`any`), and those nobody knows of, because the question failed, the company was busy or the
 * time was over (the caller's, when that is shorter): their job finds out.
 */
export function tenantsWithRows(
  what: keyof typeof TABLES,
  { ask = hasRows, askingMs = ASKING_MS }: { ask?: typeof hasRows; askingMs?: number } = {},
): ScheduleAmong {
  return async (_databaseId, tenantIds, withinMs = askingMs) => {
    const named = new Set(tenantIds);
    const waiting = tenantIds.values();
    let over = false;
    const lane = async (): Promise<void> => {
      for (const id of waiting) {
        const found = await ask(id, TABLES[what]).catch(() => true);
        if (over) return;
        if (!found) named.delete(id);
      }
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.all(Array.from({ length: AT_ONCE }, lane)),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, Math.min(askingMs, withinMs));
      }),
    ]);
    over = true;
    clearTimeout(timer);
    return [...named];
  };
}
