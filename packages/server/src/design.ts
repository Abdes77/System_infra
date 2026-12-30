// Which design pack a host shows (QDSN.3, track TDSNS). The platform keeps one default chosen by
// staff (`platform.design_settings`, read through `platform_api.design_default()`); a workspace
// may keep its own choice (`tenant.design_settings`, read through its tenant database), which
// counts only while the tenant has the feature `design.packs`. The rule itself is `design-choice.ts`,
// which the portal's API shares; here it gets the member API's reading of the tenant's state.
import * as choice from './design-choice.ts';
import type { TenantInfo } from './middleware/context.ts';
import { type RuntimeReader, runtimeReader } from './middleware/tenant-state.ts';

export {
  DESIGN_PACKS_FEATURE,
  type DesignModeChoice,
  platformDesignPack,
  tenantDesign,
} from './design-choice.ts';

/** The request path's reading of the tenant's state (`tenant_runtime`, 30 s cache). */
const sharedRuntime: RuntimeReader = runtimeReader();

/** The workspace's own stored pack; null without a row, for a reset (null) or an unknown key. */
export async function tenantDesignPack(tenantId: string): Promise<string | null> {
  return (await choice.tenantDesign(tenantId)).pack;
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

/** `designChoiceOf` of `design-choice.ts`, with the shared reader of the tenant's state by default. */
export async function designChoiceOf(
  tenant: TenantInfo,
  runtime: RuntimeReader = sharedRuntime,
): Promise<{ design: string; mode: choice.DesignModeChoice }> {
  return choice.designChoiceOf(tenant, runtime);
}
