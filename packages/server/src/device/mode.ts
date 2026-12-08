// Whether a request may receive a device key (docs/design/part-13.md §2.7, §2.8). The tenant's
// own setting lives in `tenant.device_settings` (no row means `device`) and is read through the
// request's tenant database. The feature `device.copy` is checked by each procedure's meta.
import { PREVIEW_HEADER } from '../context.ts';
import type { TenantContext } from '../middleware/context.ts';

export type DeviceMode = 'device' | 'memory';

/** The tenant's own setting; `device` when it has no row. */
export async function readDeviceSetting(ctx: Pick<TenantContext, 'db'>): Promise<DeviceMode> {
  const rows = await ctx.db.read((tx) =>
    tx.query<{ mode: string }>('select mode from tenant.device_settings where tenant_id = $1', [
      tx.tenantId,
    ]),
  );
  return rows[0]?.mode === 'memory' ? 'memory' : 'device';
}

/**
 * `memory` for a support session, for any request with the preview header (honoured or not) and
 * for a tenant whose setting is `memory`; otherwise `device`.
 */
export async function deviceMode(
  ctx: Pick<TenantContext, 'db' | 'session' | 'headers'>,
): Promise<DeviceMode> {
  if (ctx.session.supportStaffId) return 'memory';
  if (ctx.headers.get(PREVIEW_HEADER) === '1') return 'memory';
  return readDeviceSetting(ctx);
}
