// `design`: the workspace's own design pack (QDSN.3, QDSN.6). The request path has checked the
// feature `design.packs` and the grant `customize` before a handler runs, so the tenant's valid
// choice is what its host shows (`designOf`); without one the host shows the platform default.
// Every set is one `commitChange` on the tenant's database, like `device.settingsSet`. The mode
// (owner's mockup 28) is stored beside the pack; a set that omits it keeps the stored one.
import { designPackList, isDesignPackKey } from '@erp/config/design';
import { commitChange } from '@erp/db';
import { type DesignModeChoice, platformDesignPack, tenantDesign } from '../design.ts';
import { tenantContext } from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';

registerShellEntries({
  key: 'design',
  place: 'settings',
  labelKey: 'shell:design.menu',
  icon: 'palette',
  opens: { route: '/settings/design' },
  feature: 'design.packs',
  right: 'customize',
  order: 60,
});

/** The answer of both procedures for a stored choice (`null`: none). */
async function settings(pack: string | null, mode: DesignModeChoice) {
  const platform = await platformDesignPack();
  return { pack, mode, effective: pack ?? platform, platform, packs: designPackList() };
}

export const design = {
  settingsGet: impl.design.settingsGet.handler(async ({ context }) => {
    const t = tenantContext(context);
    const own = await tenantDesign(t.tenant.id);
    return settings(own.pack, own.mode);
  }),

  settingsSet: impl.design.settingsSet.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    const after = input.pack;
    if (after !== null && !isDesignPackKey(after)) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'pack', code: 'unknown_pack' }] } });
    }
    const stored = await commitChange(t.db, {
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
          `insert into tenant.design_settings (tenant_id, pack, mode, updated_at, updated_by)
           values ($1, $2, $3, now(), $4)
           on conflict (tenant_id) do nothing
           returning tenant_id`,
          [tx.tenantId, after, input.mode ?? null, t.user.id],
        );
        if (inserted.length > 0) {
          const modeAfter = input.mode ?? null;
          const modeBefore: DesignModeChoice = null;
          return { before: null as string | null, after, modeBefore, modeAfter };
        }
        const rows = await tx.query<{ pack: string | null; mode: DesignModeChoice }>(
          'select pack, mode from tenant.design_settings where tenant_id = $1 for update',
          [tx.tenantId],
        );
        const before = rows[0]?.pack ?? null;
        const modeBefore = rows[0]?.mode ?? null;
        const modeAfter = input.mode === undefined ? modeBefore : input.mode;
        await tx.query(
          `update tenant.design_settings set pack = $2, mode = $3, updated_at = now(),
                  updated_by = $4
            where tenant_id = $1`,
          [tx.tenantId, after, modeAfter, t.user.id],
        );
        return { before, after, modeBefore, modeAfter };
      },
      audit: (result) => result,
      events: (result) => [
        {
          topic: 'design.settings_changed',
          payload: { pack: result.after, mode: result.modeAfter },
        },
      ],
    });
    return settings(after, stored.modeAfter);
  }),
};
