// Country packs in a workspace (design part 14, P10 and P12): which pack an entity has, whether it
// may be used, and applying it. A pack follows the entity's country; there is no fallback pack.
// Parts 15, 17 and 18 call `requirePack` before any document or entry of an entity.
import type { CountryPack } from '@erp/country-packs';
import { type TenantDb, type TenantReadTx, ValidationError } from '@erp/db';
import type { LegalEntity } from '@erp/records/entities';
import { entityIn, MoneyEntityNotFound } from '../money/entities.ts';
import { type AppliedPack, appliedPackIn, appliedPacksIn } from './applied.ts';
import { entityIdOf, isUpToDate, type PackArea, packAppliers } from './apply.ts';
import './appliers.ts';
import { packRegistry } from './registry.ts';

export { type AppliedPack, appliedPackIn, comparePackVersions } from './applied.ts';
export {
  applyPack,
  definePackApplier,
  type PackApplier,
  type PackApplierAnswer,
  type PackApplierContext,
  type PackArea,
  packAppliers,
  usePackAppliersForTests,
} from './apply.ts';
export { packRegistry, usePackRegistryForTests } from './registry.ts';
export { publishedSchemaIn } from './schema.ts';

/** The sections a pack must hold for an area. */
const AREA_NEEDS: Record<PackArea, readonly ('tax' | 'invoice' | 'chart')[]> = {
  invoicing: ['tax', 'invoice'],
  accounting: ['chart'],
  purchasing: ['tax'],
};

type KnownEntityAnswer =
  /** `applied` is null when no pack, or another one, was applied to the entity. */
  | { ok: true; pack: CountryPack; applied: AppliedPack | null }
  | { ok: false; reason: 'no_country' | 'no_pack' };
export type EntityPackAnswer = KnownEntityAnswer | { ok: false; reason: 'unknown_entity' };

export interface PackStatus {
  legalEntityId: string;
  country: string | null;
  /** The pack of the entity's country. */
  packId: string | null;
  /** `not_applied` also when another pack was applied; `ready` also at a newer version. */
  status: 'ready' | 'not_applied' | 'outdated' | 'no_pack' | 'no_country';
  /** What was applied of the pack `packId`. */
  applied: { version: string; parts: Record<string, string>; appliedAt: string } | null;
  latestVersion: string | null;
  /** The `expectedVersion` of an apply: the version of the stored row, 0 without a row. */
  rowVersion: number;
}

interface Found {
  entity: LegalEntity;
  row: AppliedPack | null;
}

async function foundIn(tx: TenantReadTx, id: string): Promise<Found | null> {
  const entity = await entityIn(tx, id);
  return entity && { entity, row: await appliedPackIn(tx, id) };
}

/** The entity and its row in one read; null for an unknown, malformed or other tenant's id. */
async function find(db: TenantDb, entityId: string): Promise<Found | null> {
  const id = entityIdOf(entityId);
  return id === null ? null : db.read((tx) => foundIn(tx, id));
}

/** The default entity and its row in one read; null when the tenant has none. */
function findDefault(db: TenantDb): Promise<Found | null> {
  return db.read(async (tx) => {
    const [row] = await tx.query<{ id: string }>(
      `select id::text as id from tenant.legal_entities
        where tenant_id = $1::uuid and is_default`,
      [tx.tenantId],
    );
    return row ? foundIn(tx, row.id) : null;
  });
}

function packOf({ entity, row }: Found): KnownEntityAnswer {
  const answer = packRegistry().packFor(entity.country);
  if (!answer.ok) return { ok: false, reason: answer.reason };
  return { ok: true, pack: answer.pack, applied: row?.packId === answer.pack.id ? row : null };
}

/** The pack of the entity's country and what was applied of it, or why there is none. */
export async function entityPack(db: TenantDb, entityId: string): Promise<EntityPackAnswer> {
  const found = await find(db, entityId);
  return found ? packOf(found) : { ok: false, reason: 'unknown_entity' };
}

/** The applied pack of every entity of the tenant that has one, archived entities too. */
export function appliedPacks(db: TenantDb): Promise<AppliedPack[]> {
  return db.read(appliedPacksIn);
}

/**
 * The gate before work for an entity: its pack holds what `area` needs and is applied, with every
 * registered part of the area installed. An older applied version passes: an update must never
 * stop invoicing. Whether an archived entity may get new documents is the caller's rule.
 */
export async function requirePack(
  ctx: { db: TenantDb },
  entityId: string,
  area: PackArea,
): Promise<{ entity: LegalEntity; pack: CountryPack; applied: AppliedPack }> {
  const refusal = (code: string) => new ValidationError([{ path: 'legalEntityId', code }]);
  const found = await find(ctx.db, entityId);
  if (!found) throw new MoneyEntityNotFound();
  const answer = packOf(found);
  if (!answer.ok) {
    throw refusal(answer.reason === 'no_country' ? 'entity_country_missing' : 'no_country_pack');
  }
  const { pack, applied } = answer;
  if (AREA_NEEDS[area].some((section) => pack[section] === undefined)) {
    throw refusal('not_in_pack');
  }
  const installed = (part: string) => applied !== null && Object.hasOwn(applied.parts, part);
  const needed = packAppliers().filter((applier) => applier.areas?.includes(area));
  if (!applied || !needed.every(({ part }) => installed(part))) throw refusal('pack_not_applied');
  return { entity: found.entity, pack, applied };
}

/** Where an entity (without an id: the default one) stands with its country's pack. */
export async function packStatus(
  ctx: { db: TenantDb },
  legalEntityId?: string,
): Promise<PackStatus> {
  const found = await (legalEntityId === undefined
    ? findDefault(ctx.db)
    : find(ctx.db, legalEntityId));
  if (!found) throw new MoneyEntityNotFound();
  const base = {
    legalEntityId: found.entity.id,
    country: found.entity.country,
    rowVersion: found.row?.version ?? 0,
  };
  const answer = packOf(found);
  if (!answer.ok) {
    return { ...base, packId: null, status: answer.reason, applied: null, latestVersion: null };
  }
  const { pack, applied } = answer;
  return {
    ...base,
    packId: pack.id,
    status: !applied ? 'not_applied' : isUpToDate(applied, pack) ? 'ready' : 'outdated',
    applied: applied && {
      version: applied.packVersion,
      parts: applied.parts,
      appliedAt: applied.appliedAt,
    },
    latestVersion: pack.version,
  };
}
