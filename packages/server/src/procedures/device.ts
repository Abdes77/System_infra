// `device`: the device copy (docs/design/part-13.md §4.1). The request path has checked the
// feature `device.copy` and, for the settings, the grant `customize` before a handler runs.
// `open` derives the key from the server's own session (never from input), opens the sealed
// index itself and shows nothing of it that `getMany` of the caller's own store did not give back
// (permissions.md §5.2, §5.3). Nothing here logs, and no error it raises carries the key or the
// index.
import { commitChange } from '@erp/db';
import { checkItems } from '../device/check.ts';
import {
  DEVICE_CHANGED_MAX,
  DEVICE_INDEX_MAX,
  DEVICE_INDEX_TYPES_MAX,
  deriveDevice,
  openIndex,
} from '../device/key.ts';
import { type DeviceMode, deviceMode, readDeviceSetting } from '../device/mode.ts';
import { tenantContext } from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';
import { buildMe } from './me.ts';

// `readablePolicy` lives with the shared check; `offline.policy` imports it from here.
export { readablePolicy } from '../device/check.ts';

registerShellEntries({
  key: 'device',
  place: 'settings',
  labelKey: 'device:menu',
  icon: 'smartphone',
  opens: { route: '/settings/device' },
  feature: 'device.copy',
  right: 'customize',
  order: 100,
});

export const device = {
  open: impl.device.open.handler(async ({ context, input, errors }) => {
    const ctx = tenantContext(context);
    const mode = await deviceMode(ctx);
    const me = await buildMe(ctx);
    const checkedAt = (): string => new Date().toISOString();
    if (mode === 'memory') {
      return {
        mode,
        storeId: null,
        key: null,
        fresh: true,
        me,
        types: [],
        same: [],
        changed: [],
        checkedAt: checkedAt(),
      };
    }

    const { key, storeId } = deriveDevice(ctx.session.sessionId, ctx.user.id, ctx.tenant.id);
    const items =
      input.index !== null && input.storeId === storeId ? openIndex(key, input.index) : null;
    if (
      items !== null &&
      (items.length > DEVICE_INDEX_MAX ||
        new Set(items.map((item) => item.t)).size > DEVICE_INDEX_TYPES_MAX)
    ) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'index', code: 'index_too_large' }] } });
    }
    // The one check `offline.check` also runs (`../device/check.ts`); a fresh start checks no id.
    const checked = await checkItems(
      ctx,
      (items ?? []).map((item) => ({ typeId: item.t, id: item.i, version: item.v })),
      { changedMax: DEVICE_CHANGED_MAX },
    );
    const answer = { mode, storeId, key: key.toString('base64url'), me, types: checked.types };
    if (items === null) {
      return { ...answer, fresh: true, same: [], changed: [], checkedAt: checkedAt() };
    }
    return {
      ...answer,
      fresh: false,
      same: checked.same,
      changed: checked.changed,
      checkedAt: checkedAt(),
    };
  }),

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
