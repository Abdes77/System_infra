// Whether a member may use the app offline (docs/design/part-21.md 2.4, 4.2; track T21B). Decided
// only from what the server holds: the request's own session (a support session), its preview
// header, the role ids the context loaded for the member and the tenant's settings; never from
// input. The reasons are checked in a fixed order, so one state always gives one reason: a support
// session, then a preview, then the tenant's consent, then the member's roles. T21C adds the
// device-copy conditions here.
import { previewAsked } from '../device/mode.ts';
import type { TenantContext } from '../middleware/context.ts';
import { type OfflineSettings, readSettings } from './settings.ts';

/** Why a member may not use the app offline (the reasons of `offline.policy`, design 4.2). */
export type OfflineReason = 'not_allowed' | 'role' | 'support' | 'preview';

export interface OfflineEligibility {
  eligible: boolean;
  /** Why not; null when eligible. */
  reason: OfflineReason | null;
}

/** What eligibility reads of the settings: no row reads as `allowed` false. */
export type EligibilitySettings = Pick<OfflineSettings, 'allowed' | 'roleIds'>;

type Ctx = Pick<TenantContext, 'db' | 'session' | 'headers' | 'config'>;

const refused = (reason: OfflineReason): OfflineEligibility => ({ eligible: false, reason });

/** The reasons of the request itself, which no setting changes: a support session, a preview. */
function requestReason(ctx: Ctx): OfflineReason | null {
  if (ctx.session.supportStaffId) return 'support';
  if (previewAsked(ctx.headers)) return 'preview';
  return null;
}

/** The answer for settings already read (inside a change, say). */
export function eligibilityOf(ctx: Ctx, settings: EligibilitySettings): OfflineEligibility {
  const reason = requestReason(ctx);
  if (reason !== null) return refused(reason);
  if (!settings.allowed) return refused('not_allowed');
  if (settings.roleIds !== null) {
    const allowed = new Set(settings.roleIds);
    if (!ctx.config.heldRoleIds.some((id) => allowed.has(id))) return refused('role');
  }
  return { eligible: true, reason: null };
}

/**
 * Whether the member of the request may use the app offline; reads the tenant's settings unless
 * they are given.
 */
export async function offlineEligibility(
  ctx: Ctx,
  settings?: EligibilitySettings,
): Promise<OfflineEligibility> {
  const reason = requestReason(ctx);
  if (reason !== null) return refused(reason);
  return eligibilityOf(ctx, settings ?? (await readSettings(ctx)));
}
