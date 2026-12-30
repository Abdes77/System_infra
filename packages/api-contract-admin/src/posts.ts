// `posts.*` of the staff API (track TPO1; docs/design/part-58.md section 10 and 14.3, screen 8):
// where posting on social networks is switched off, and the ceiling of what it may cost. The handlers
// are packages/server-admin/src/procedures/posts.ts.
//
// The inputs of the two changing procedures are strict: the staff audit keeps the raw request
// (`summarizeInput` of @erp/server-admin), so a member nobody knows would be stored there.
// `staffId` is who typed it: when the session is another's by now (two people, one browser), the
// answer is `CONFLICT` `other_staff` and nothing is written. Optional in the shape only, so that its
// absence answers `VALIDATION` (`staffId`, `required`) like every other refused field.
import { z } from 'zod';
import { adminProcedure } from './meta.ts';

/** The networks in the order they are shown: `NETWORKS` of `@erp/posts`, which a test compares. */
export const postNetworkSchema = z.enum([
  'facebook',
  'instagram',
  'linkedin',
  'google_business',
  'tiktok',
  'x',
  'youtube',
]);
/** What a ceiling of costs stands for: requests to X, and pictures made by a model. */
export const postCostPurposeSchema = z.enum(['x', 'pictures']);

/** One switch: posting is off (or on again) for `all`, `network:<network>` or `tenant:<id>`. */
export const postSwitchSchema = z.object({
  scope: z.string(),
  /** The company of `tenant:<id>`, in lower case; null for the others. */
  tenantId: z.string().nullable(),
  off: z.boolean(),
  reason: z.string(),
  setBy: z.string(),
  at: z.string(),
});
/** A switch in force (off), with the names a page shows; null for somebody or something gone. */
export const postSwitchInForceSchema = postSwitchSchema.omit({ off: true }).extend({
  tenantName: z.string().nullable(),
  setByName: z.string().nullable(),
});

/**
 * The ceiling of one purpose in one month, for all companies together, in millionths of a US dollar.
 * No ceiling (null) means that nothing is spent, never that there is no limit.
 */
export const postCostSchema = z.object({
  purpose: postCostPurposeSchema,
  /** `YYYY-MM`, in UTC. */
  month: z.string(),
  ceilingMicroUsd: z.number().int().nullable(),
  /** What is spent and what is reserved, together. */
  usedMicroUsd: z.number().int(),
  /** Counts the changes of the ceiling; 0 when none was ever set. */
  rev: z.number().int(),
});

export const postsStatusSchema = z.object({
  /** Those in force: `all` first, then the networks, then the companies, the newest first. */
  switches: z.array(postSwitchInForceSchema),
  /** For how many companies posting is on (`posts.core`). */
  tenants: z.number().int(),
  /** Every network, always all seven. */
  networks: z.array(
    z.object({
      network: postNetworkSchema,
      /** Whether our app is set up for it; null while no process has said so yet. */
      configured: z.boolean().nullable(),
      /** When that was last said. */
      configuredAt: z.string().nullable(),
      /** For how many companies posting on it is on (`posts.core` and `posts.<network>`). */
      tenants: z.number().int(),
    }),
  ),
  /** Both purposes, always for the month that is now. */
  costs: z.array(
    postCostSchema.extend({
      /** The part of `usedMicroUsd` that is reserved and not settled. */
      unsettledMicroUsd: z.number().int(),
    }),
  ),
});
export type PostSwitch = z.infer<typeof postSwitchSchema>;
export type PostSwitchInForce = z.infer<typeof postSwitchInForceSchema>;
export type PostCost = z.infer<typeof postCostSchema>;
export type PostsStatus = z.infer<typeof postsStatusSchema>;

export const posts = {
  /** What the staff page shows; no figure of a single company. */
  status: adminProcedure('posts.read').output(postsStatusSchema),
  /**
   * Switches posting off or on again, within ten seconds everywhere. `scope`: `all`,
   * `network:<network>` or `tenant:<id>`; `reason` 3 to 500 characters. An unknown company is
   * `NOT_FOUND`.
   */
  switch: adminProcedure('posts.manage')
    .input(
      z.strictObject({
        scope: z.string(),
        off: z.boolean(),
        reason: z.string(),
        staffId: z.string().optional(),
      }),
    )
    .output(postSwitchSchema),
  costs: {
    /**
     * Sets the ceiling of one purpose for the month that is now; null takes it away, so that nothing
     * is spent. `month` and `rev` are those the page showed (`posts.status`). `CONFLICT` with its
     * reason, and nothing changed: `month_over` (another month is now), `stale` (somebody changed the
     * ceiling meanwhile), `other_staff`.
     */
    set: adminProcedure('posts.manage')
      .input(
        z.strictObject({
          purpose: postCostPurposeSchema,
          month: z.string(),
          ceilingMicroUsd: z.number().int().min(0).nullable(),
          rev: z.number().int().min(0),
          staffId: z.string().optional(),
        }),
      )
      .output(postCostSchema),
  },
};
