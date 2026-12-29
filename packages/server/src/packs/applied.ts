// The rows of `tenant.country_pack_entities` (migration 1420): which version of which pack was
// applied to a legal entity, of the pack and of each of its parts. `money/entities.ts` imports
// this file (T14KS04), so it imports nothing from `src/money/`, `./apply.ts` or `./index.ts`.
import type { TenantReadTx } from '@erp/db';

/** The pack last applied to an entity. */
export interface AppliedPack {
  legalEntityId: string;
  packId: string;
  packVersion: string;
  /** Per part, the pack version it was last applied at. */
  parts: Record<string, string>;
  /** UTC, ISO 8601. */
  appliedAt: string;
  appliedBy: string | null;
  /** Raised by every apply that wrote; what `expectedVersion` is compared with. */
  version: number;
}

type SqlRunner = Pick<TenantReadTx, 'query' | 'tenantId'>;

/** One row of the table as `AppliedPack`, for a `select` or a `returning`. */
export const APPLIED_PACK_JSON = `json_build_object(
    'legalEntityId', legal_entity_id::text, 'packId', pack_id, 'packVersion', pack_version,
    'parts', parts,
    'appliedAt', to_char(applied_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'appliedBy', applied_by::text, 'version', version)`;

/** The row of `entityId` (a UUID), or null, read in the caller's transaction. */
export async function appliedPackIn(tx: SqlRunner, entityId: string): Promise<AppliedPack | null> {
  const rows = await tx.query<{ applied: AppliedPack }>(
    `select ${APPLIED_PACK_JSON} as applied from tenant.country_pack_entities
      where tenant_id = $1::uuid and legal_entity_id = $2::uuid`,
    [tx.tenantId, entityId],
  );
  return rows[0]?.applied ?? null;
}

/** Every row of the tenant, by entity id, read in the caller's transaction. */
export async function appliedPacksIn(tx: SqlRunner): Promise<AppliedPack[]> {
  const rows = await tx.query<{ applied: AppliedPack }>(
    `select ${APPLIED_PACK_JSON} as applied from tenant.country_pack_entities
      where tenant_id = $1::uuid order by legal_entity_id`,
    [tx.tenantId],
  );
  return rows.map((row) => row.applied);
}

/**
 * Orders two pack versions (`2026-12-21`, `2026-12-21.3`): below zero when `a` is older. The day
 * decides first, then the suffix as a number, so `.10` is newer than `.2`; no suffix is 0.
 */
export function comparePackVersions(a: string, b: string): number {
  const [dayA = '', suffixA = '0'] = a.split('.');
  const [dayB = '', suffixB = '0'] = b.split('.');
  if (dayA !== dayB) return dayA < dayB ? -1 : 1;
  return Number(suffixA) - Number(suffixB);
}
