// `device`: the device copy (docs/design/part-13.md §4.1). The request path has checked the
// feature `device.copy` and, for the settings, the grant `customize` before a handler runs.
import { commitChange } from '@erp/db';
import { type DeviceMode, readDeviceSetting } from '../device/mode.ts';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

export const device = {
  settingsGet: impl.device.settingsGet.handler(async ({ context }) => {
    const t = tenantContext(context);
    return { mode: await readDeviceSetting(t) };
  }),

  settingsSet: impl.device.settingsSet.handler(async ({ context, input }) => {
    const t = tenantContext(context);
    const after: DeviceMode = input.mode;
    await commitChange(t.db, {
      actor: t.actor,
      action: 'device.settings_set',
      object: { kind: 'device_settings', id: t.tenant.id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        // The insert comes first: of two first writes that arrive together, the second waits here
        // until the first has committed and then takes the other path, so `before` is always
        // the mode that was stored when this write was applied.
        const inserted = await tx.query(
          `insert into tenant.device_settings (tenant_id, mode, updated_at, updated_by)
           values ($1, $2, now(), $3)
           on conflict (tenant_id) do nothing
           returning tenant_id`,
          [tx.tenantId, after, t.user.id],
        );
        if (inserted.length > 0) return { before: 'device' as DeviceMode, after };
        const rows = await tx.query<{ mode: string }>(
          'select mode from tenant.device_settings where tenant_id = $1 for update',
          [tx.tenantId],
        );
        const before: DeviceMode = rows[0]?.mode === 'memory' ? 'memory' : 'device';
        await tx.query(
          `update tenant.device_settings set mode = $2, updated_at = now(), updated_by = $3
            where tenant_id = $1`,
          [tx.tenantId, after, t.user.id],
        );
        return { before, after };
      },
      audit: (result) => result,
      events: (result) => [{ topic: 'device.settings_changed', payload: { mode: result.after } }],
    });
    return { mode: after };
  }),
};
