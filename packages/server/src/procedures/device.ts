// `device`: the device copy (docs/design/part-13.md §4.1). The request path has checked the
// feature `device.copy` and, for the settings, the grant `customize` before a handler runs.
// `open` derives the key from the server's own session (never from input), opens the sealed
// index itself and shows nothing of it that `getMany` of the caller's own store did not give back
// (permissions.md §5.2, §5.3). Nothing here logs, and no error it raises carries the key or the
// index.
import { commitChange } from '@erp/db';
import { GET_MANY_IDS_MAX, type RecordRow, type TypePolicy } from '@erp/records';
import { offDeviceFields, typeDigest } from '../device/digest.ts';
import {
  DEVICE_CHANGED_MAX,
  DEVICE_INDEX_MAX,
  DEVICE_INDEX_TYPES_MAX,
  deriveDevice,
  type IndexItem,
  openIndex,
} from '../device/key.ts';
import { type DeviceMode, deviceMode, readDeviceSetting } from '../device/mode.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';
import { buildMe } from './me.ts';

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

/** The stored version of an id that the index lists more than once with different versions. */
const AMBIGUOUS = -1;

/**
 * `getMany` of the caller's own store for ids taken from the opened index. A failure is raised
 * again without its message, stack or cause: a database error may repeat the ids it was given,
 * and the request path hands a handler's error to the error reporter (design part 13, 5.2: the
 * index never reaches a log or a report). Only the error's name and a Postgres code stay.
 */
async function checkIds(ctx: TenantContext, typeId: string, ids: string[]): Promise<RecordRow[]> {
  try {
    return await ctx.store.getMany(typeId, ids);
  } catch (error) {
    const name = error instanceof Error ? error.name : 'unknown';
    const code = (error as { code?: unknown } | null)?.code;
    const pg = typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? ` ${code}` : '';
    throw new Error(`device.open: the store check failed (${name}${pg})`);
  }
}

/** The policy of a type the caller may read, or null (also `offline.policy`'s working sets). */
export function readablePolicy(ctx: TenantContext, typeId: string): TypePolicy | null {
  const policy = ctx.policy.types[typeId] ?? ctx.policy.all;
  return policy?.read?.allow === true ? policy : null;
}

/**
 * The ids of the index per type, each once with its stored version (`AMBIGUOUS` when it arrived
 * with two versions), in the order of their first occurrence.
 */
function byType(items: IndexItem[]): Map<string, Map<string, number>> {
  const types = new Map<string, Map<string, number>>();
  for (const item of items) {
    let ids = types.get(item.t);
    if (!ids) {
      ids = new Map();
      types.set(item.t, ids);
    }
    const seen = ids.get(item.i);
    ids.set(item.i, seen === undefined || seen === item.v ? item.v : AMBIGUOUS);
  }
  return types;
}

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
    const readable = new Set<string>();
    const types: { typeId: string; digest: string; offDevice: string[] }[] = [];
    for (const type of ctx.schema.types) {
      const policy = readablePolicy(ctx, type.id);
      if (!policy) continue;
      readable.add(type.id);
      types.push({
        typeId: type.id,
        digest: typeDigest(type, policy),
        offDevice: offDeviceFields(type),
      });
    }
    const answer = { mode, storeId, key: key.toString('base64url'), me, types };

    const items =
      input.index !== null && input.storeId === storeId ? openIndex(key, input.index) : null;
    if (items === null) {
      return { ...answer, fresh: true, same: [], changed: [], checkedAt: checkedAt() };
    }
    const stored = byType(items);
    if (items.length > DEVICE_INDEX_MAX || stored.size > DEVICE_INDEX_TYPES_MAX) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'index', code: 'index_too_large' }] } });
    }

    const same: { typeId: string; ids: string[] }[] = [];
    const changed: RecordRow[] = [];
    for (const [typeId, versions] of stored) {
      // Items of a type the caller may not read (or that does not exist) are dropped.
      if (!readable.has(typeId)) continue;
      const ids = [...versions.keys()];
      const kept: string[] = [];
      for (let at = 0; at < ids.length; at += GET_MANY_IDS_MAX) {
        for (const row of await checkIds(ctx, typeId, ids.slice(at, at + GET_MANY_IDS_MAX))) {
          const version = versions.get(row.id);
          if (version === undefined) continue;
          if (version !== AMBIGUOUS && version === row.version) kept.push(row.id);
          else if (changed.length < DEVICE_CHANGED_MAX) changed.push(row);
        }
      }
      if (kept.length > 0) same.push({ typeId, ids: kept });
    }
    return { ...answer, fresh: false, same, changed, checkedAt: checkedAt() };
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
