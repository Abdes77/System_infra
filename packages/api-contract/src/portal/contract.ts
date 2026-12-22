// The contract of the portal API (docs/design/part-20.md 4.3), served under `/api/rpc` of a portal
// host only. Every procedure starts from `portalProcedure` (`meta.ts`). Track T20A gives
// `portal.me` and `portal.profileSet` (T20AS10); T20B and T20D add theirs.
import { z } from 'zod';
import { portalProcedure } from './meta.ts';

/** The longest name a portal user may give themselves (`portal_users.name`). */
export const PORTAL_NAME_MAX = 100;

/** Who the caller is on a portal host, and what the portal offers them (design 4.3). */
export const portalMeSchema = z.object({
  /** The signed-in portal user; null for a public link (T20D). */
  portalUser: z.object({ id: z.string(), name: z.string(), email: z.string() }).nullable(),
  /** The public link of the request (T20D); null for a signed-in portal user. */
  link: z.object({ id: z.string(), expiresAt: z.string() }).nullable(),
  tenant: z.object({ id: z.string(), name: z.string() }),
  /** The record the portal user stands for; `label` comes with T20B (null until then). */
  record: z.object({ typeId: z.string(), id: z.string(), label: z.string().nullable() }).nullable(),
  /** The tenant's feature keys a portal reads: `core` and the keys starting with `portal`. */
  features: z.array(z.string()),
  /** Changes whenever what the portal user may see changes; the client then clears its cache. */
  permissionsVersion: z.number().int(),
  /** The configuration version the access was resolved from; 0 until T20B. */
  configVersion: z.number().int(),
  /** The portal is shut for non-payment (`stage === 'shut'`). */
  locked: z.boolean(),
});

/** A portal user's own name: trimmed, 1 to 100 characters. */
export const portalProfileSetInputSchema = z.object({
  name: z.string().trim().min(1).max(PORTAL_NAME_MAX),
});

export const portalContract = {
  portal: {
    me: portalProcedure({ feature: 'portal', access: 'session-or-link', effect: 'read' }).output(
      portalMeSchema,
    ),
    profileSet: portalProcedure({ feature: 'portal', access: 'session', effect: 'change' })
      .input(portalProfileSetInputSchema)
      .output(z.object({ name: z.string() })),
  },
};

export type PortalContract = typeof portalContract;
