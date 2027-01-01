// What a tenant's host shows, for every API that draws one (QDSN.3, TUI23S01): the parts of
// `design.ts` that the portal's function may load too. `design.ts` reads the tenant's state through
// `middleware/tenant-state.ts`, which loads `billing/`; nothing here does, so whoever asks brings the
// reader of the state. Each side is read on its own: no SQL joins the two schemas. A key the
// registry does not know is never answered.
import type { FeatureKey } from '@erp/config';
import { DEFAULT_DESIGN_PACK_KEY, isDesignPackKey } from '@erp/config/design';
import { getTenantDb, platformApi } from '@erp/db';
import type { TenantInfo } from './middleware/context.ts';
import type { RuntimeReader } from './middleware/runtime.ts';

/** The feature that lets a workspace's own choice win over the platform default. */
export const DESIGN_PACKS_FEATURE: FeatureKey = 'design.packs';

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

/**
 * What the tenant's host shows: `design`, its own valid choice while it has the feature
 * `design.packs`, otherwise the platform default, and `mode`, the workspace's fixed mode (null: the
 * pack's own appearance). Both count only while the tenant has that feature; without it the mode is
 * null, whatever is stored. `runtime` gives the tenant's state as the caller's request path reads it.
 */
export async function designChoiceOf(
  tenant: TenantInfo,
  runtime: RuntimeReader,
): Promise<{ design: string; mode: DesignModeChoice }> {
  const state = await runtime.get(tenant.id);
  if (state?.features.includes(DESIGN_PACKS_FEATURE)) {
    const own = await tenantDesign(tenant.id);
    return { design: own.pack ?? (await platformDesignPack()), mode: own.mode };
  }
  return { design: await platformDesignPack(), mode: null };
}
