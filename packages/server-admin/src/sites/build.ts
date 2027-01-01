// Asking for a website for a company (autobuild/SPEC.md Q45.1207, step TWS12S07b). Staff propose and
// never say yes: what the automation makes is a version the company has to agree to.
import type { TenantDb } from '@erp/db';
import { readSite, type SiteBuilder, siteBuilder } from '@erp/server/sites';

/** The most characters of a wish. */
export const WISH_MAX = 1_000;

/** Nobody makes websites in this process. */
export class AutomationMissingError extends Error {
  constructor() {
    super('no automation makes websites');
    this.name = 'AutomationMissingError';
  }
}

/** Who makes websites; `AutomationMissingError` when nobody does. */
export function builderNow(): SiteBuilder {
  const start = siteBuilder();
  if (start === null) throw new AutomationMissingError();
  return start;
}

/** Starts it for the company `db` is of; `NotFoundError` when it has no website `siteId`. */
export async function buildSite(
  db: TenantDb,
  start: SiteBuilder,
  input: { siteId: string | null; wish: string | null; staffId: string; requestId: string },
): Promise<{ buildId: string }> {
  if (input.siteId !== null) await readSite(db, input.siteId);
  const { buildId } = await start({ tenantId: db.tenantId, ...input });
  return { buildId };
}
