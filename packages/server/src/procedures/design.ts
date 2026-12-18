// `design`: the workspace's own design pack (QDSN.3, QDSN.6). The request path has checked the
// feature `design.packs` and the grant `customize` before a handler runs, so the tenant's valid
// choice is what its host shows (`designOf`); without one the host shows the platform default.
// Every set is one `commitChange` on the tenant's database, like `device.settingsSet`.
import { designPackList, isDesignPackKey } from '@erp/config/design';
import { commitChange } from '@erp/db';
import { platformDesignPack, tenantDesignPack } from '../design.ts';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

/** The answer of both procedures for a stored choice (`null`: none). */
async function settings(pack: string | null) {
  const platform = await platformDesignPack();
  return { pack, effective: pack ?? platform, platform, packs: designPackList() };
}

export const design = {
  settingsGet: impl.design.settingsGet.handler(async ({ context }) => {
    const t = tenantContext(context);
    return settings(await tenantDesignPack(t.tenant.id));
  }),

  settingsSet: impl.design.settingsSet.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    const after = input.pack;
    if (after !== null && !isDesignPackKey(after)) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'pack', code: 'unknown_pack' }] } });
    }
    await commitChange(t.db, {
      actor: t.actor,
      action: 'design.settings_set',
      object: { kind: 'design_settings', id: t.tenant.id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        // The insert comes first: of two first writes that arrive together, the second waits here
        // until the first has committed and then takes the other path, so `before` is always the
        // pack that was stored when this write was applied. The row is never deleted.
        const inserted = await tx.query(
          `insert into tenant.design_settings (tenant_id, pack, updated_at, updated_by)
           values ($1, $2, now(), $3)
           on conflict (tenant_id) do nothing
           returning tenant_id`,
          [tx.tenantId, after, t.user.id],
        );
        if (inserted.length > 0) return { before: null as string | null, after };
        const rows = await tx.query<{ pack: string | null }>(
          'select pack from tenant.design_settings where tenant_id = $1 for update',
          [tx.tenantId],
        );
        const before = rows[0]?.pack ?? null;
        await tx.query(
          `update tenant.design_settings set pack = $2, updated_at = now(), updated_by = $3
            where tenant_id = $1`,
          [tx.tenantId, after, t.user.id],
        );
        return { before, after };
      },
      audit: (result) => result,
      events: (result) => [{ topic: 'design.settings_changed', payload: { pack: result.after } }],
    });
    return settings(after);
  }),
};
