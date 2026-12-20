// `design`: the workspace's own design pack (QDSN.3, QDSN.6, track TDSNS). `settingsGet` and
// `settingsSet` need the feature `design.packs` and the grant `customize`. The tenant's choice is a
// pack key of the registry (`@erp/config/design`) or null, which follows the platform default that
// staff choose; the host shows `effective`.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const manage = { feature: 'design.packs', scope: 'tenant', grant: 'customize' } as const;

/** A fixed mode of the design: `light` or `dark`; null shows the pack in its own appearance. */
export const designModeSchema = z.enum(['light', 'dark']).nullable();

export const designSettingsInputSchema = z.object({
  /** A pack key of the registry; null follows the platform default. */
  pack: z.string().max(100).nullable(),
  /** The mode to store; omitted keeps the stored mode (owner's mockup 28). */
  mode: designModeSchema.optional(),
});

export const designSettingsSchema = z.object({
  /** The tenant's stored choice; null while it has none, after a reset or for an unknown key. */
  pack: z.string().nullable(),
  /** The tenant's stored mode; null: each pack in its own appearance. */
  mode: designModeSchema,
  /** The pack the tenant's host shows: its own choice, else the platform default. */
  effective: z.string(),
  /** The platform default chosen by staff. */
  platform: z.string(),
  /** Every pack of the registry with its catalog name, `default` first. */
  packs: z.array(z.object({ key: z.string(), nameKey: z.string() })),
});

export const design = {
  /** The tenant's choice, the platform default, what the host shows and the packs to choose from. */
  settingsGet: procedure({ ...manage, effect: 'read' }).output(designSettingsSchema),
  /**
   * Stores the tenant's choice (null resets it); every call writes one audit row
   * `design.settings_set`. A key the registry does not know: `VALIDATION` `unknown_pack`.
   */
  settingsSet: procedure({ ...manage, effect: 'change' })
    .input(designSettingsInputSchema)
    .output(designSettingsSchema),
};
