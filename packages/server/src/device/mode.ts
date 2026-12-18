// Whether a request may receive a device key (docs/design/part-13.md §2.7, §2.8). The tenant's
// own setting lives in `tenant.device_settings` (no row means `device`) and is read through the
// request's tenant database. The feature `device.copy` is checked by each procedure's meta.
import { PREVIEW_HEADER, PREVIEW_VALUES } from '../context.ts';
import type { TenantContext } from '../middleware/context.ts';

export type DeviceMode = 'device' | 'memory';

/** The values of the preview header that make a request a preview (`previewOptions`). */
const PREVIEW_ASKED: ReadonlySet<string> = new Set(Object.values(PREVIEW_VALUES));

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
 * True when the request asks for a preview: the preview header with either of its values
 * (`PREVIEW_VALUES`: `1`, read-only, and `live`, configuration.md §8.3), whether the request path
 * honoured it or not, also when it names roles to preview as. A preview's schema and configuration
 * may be the draft's, so what keeps data on a device or sets the tenant's offline use refuses it.
 */
export function previewAsked(headers: Pick<Headers, 'get'>): boolean {
  return PREVIEW_ASKED.has(headers.get(PREVIEW_HEADER) ?? '');
}

/**
 * `memory` for a support session, for any request with the preview header (honoured or not) and
 * for a tenant whose setting is `memory`; otherwise `device` (`previewAsked` says what a preview is).
 */
export async function deviceMode(
  ctx: Pick<TenantContext, 'db' | 'session' | 'headers'>,
): Promise<DeviceMode> {
  if (ctx.session.supportStaffId) return 'memory';
  if (previewAsked(ctx.headers)) return 'memory';
  return readDeviceSetting(ctx);
}
