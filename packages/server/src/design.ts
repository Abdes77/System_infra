// Which design pack a host shows (QDSN.3, track TDSNS). The platform keeps one default chosen by
// staff (`platform.design_settings`, read through `platform_api.design_default()`); a workspace
// may keep its own choice (`tenant.design_settings`, read through its tenant database), which
// counts only while the tenant has the feature `design.packs`. Each side is read on its own: no
// SQL joins the two schemas. A key the registry does not know is never answered.
import type { FeatureKey } from '@erp/config';
import { DEFAULT_DESIGN_PACK_KEY, isDesignPackKey } from '@erp/config/design';
import { getTenantDb, platformApi } from '@erp/db';
import type { TenantInfo } from './middleware/context.ts';
import { type RuntimeReader, runtimeReader } from './middleware/tenant-state.ts';

/** The feature that lets a workspace's own choice win over the platform default. */
export const DESIGN_PACKS_FEATURE: FeatureKey = 'design.packs';

/** The request path's reading of the tenant's state (`tenant_runtime`, 30 s cache). */
const sharedRuntime: RuntimeReader = runtimeReader();

/** The platform's default pack: the stored key when the registry knows it, else `default`. */
export async function platformDesignPack(): Promise<string> {
  const pack = await platformApi().design_default();
  return isDesignPackKey(pack) ? pack : DEFAULT_DESIGN_PACK_KEY;
}

/** A fixed mode of the workspace's design; null shows the pack in its own `appearance`. */
export type DesignModeChoice = 'light' | 'dark' | null;

const isMode = (value: unknown): value is 'light' | 'dark' => value === 'light' || value === 'dark';

/**
 * The workspace's own stored choice: `pack` null without a row, for a reset (null) or an unknown
 * key; `mode` null without a row or a fixed mode.
 */
export async function tenantDesign(
  tenantId: string,
): Promise<{ pack: string | null; mode: DesignModeChoice }> {
  const rows = await getTenantDb(tenantId).read((tx) =>
    tx.query<{ pack: string | null; mode: string | null }>(
      'select pack, mode from tenant.design_settings where tenant_id = $1',
      [tx.tenantId],
    ),
  );
  const pack = rows[0]?.pack;
  const mode = rows[0]?.mode;
  return { pack: isDesignPackKey(pack) ? pack : null, mode: isMode(mode) ? mode : null };
}

/** The workspace's own stored pack; null without a row, for a reset (null) or an unknown key. */
export async function tenantDesignPack(tenantId: string): Promise<string | null> {
  return (await tenantDesign(tenantId)).pack;
}

/**
 * The pack the tenant's host shows: its own valid choice while it has the feature
 * `design.packs` (its features as the request path reads them), otherwise the platform default.
 * `runtime` is the reader of the tenant's state; the shared one by default.
 */
export async function designOf(
  tenant: TenantInfo,
  runtime: RuntimeReader = sharedRuntime,
): Promise<string> {
  return (await designChoiceOf(tenant, runtime)).design;
}

/**
 * What the tenant's host shows: `design` as `designOf` answers it, and `mode`, the workspace's
 * fixed mode (null: the pack's own appearance). Both count only while the tenant has the feature
 * `design.packs`; without it the mode is null, whatever is stored.
 */
export async function designChoiceOf(
  tenant: TenantInfo,
  runtime: RuntimeReader = sharedRuntime,
): Promise<{ design: string; mode: DesignModeChoice }> {
  const state = await runtime.get(tenant.id);
  if (state?.features.includes(DESIGN_PACKS_FEATURE)) {
    const own = await tenantDesign(tenant.id);
    return { design: own.pack ?? (await platformDesignPack()), mode: own.mode };
  }
  return { design: await platformDesignPack(), mode: null };
}
