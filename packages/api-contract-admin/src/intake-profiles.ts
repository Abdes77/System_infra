// `staff.intakeProfiles.*` (track TIMPL1; docs/design/part-40-changes.md L4 to L9 and section 7):
// staff review the import profiles workspaces offer and publish, replace, rename and retire them.
// No answer holds the workspace an offer came from, its name or the person who offered, and none
// says how many workspaces stand behind a profile.
//
// The inputs of the four changing procedures are strict: the staff audit keeps the raw request
// (`summarizeInput` of @erp/server-admin) and redacts members by name, so a member nobody knows
// would be kept there word for word.
import { z } from 'zod';
import { adminProcedure } from './meta.ts';

const procedure = adminProcedure('intake.profiles');

export const intakeOfferStateSchema = z.enum(['offered', 'published', 'rejected', 'withdrawn']);
export const intakeProfileStateSchema = z.enum(['published', 'retired', 'withdrawn']);
/** Why staff reject an offer (the check of migration 4030). */
export const intakeRejectReasonSchema = z.enum([
  'not_a_known_system',
  'looks_like_data',
  'duplicate',
  'wrong_mapping',
]);

/** A learned body (`learnedBodySchema` of @erp/server); null when it is gone or fails the format. */
const bodySchema = z.record(z.string(), z.unknown()).nullable();

export const intakeOfferRowSchema = z.object({
  id: z.string(),
  state: intakeOfferStateSchema,
  offeredAt: z.string(),
  reviewedAt: z.string().nullable(),
  reason: intakeRejectReasonSchema.nullable(),
  profileId: z.string().nullable(),
  /** The template's key; null when the text is gone or fails the format, as is `tables`. */
  template: z.string().nullable(),
  tables: z.number().int().nullable(),
  /** How many headers are unfamiliar, those that are not shown (`hidden` of `offer`) included. */
  unfamiliar: z.number().int(),
});

export const intakeProfileRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  version: z.number().int(),
  state: intakeProfileStateSchema,
  /** When its present text was published. */
  publishedAt: z.string(),
  updatedAt: z.string(),
  /** Null when the text is gone or fails the format. */
  tables: z.number().int().nullable(),
});

const profileId = z.string();
const offerId = z.string();

export const intakeProfiles = {
  /** The offers of one state (default `offered`), oldest first, 50 a page. */
  offers: procedure
    .input(z.object({ state: intakeOfferStateSchema.optional(), cursor: z.string().optional() }))
    .output(z.object({ rows: z.array(intakeOfferRowSchema), nextCursor: z.string().nullable() })),
  /** One offer with its text, and the published profiles that share a signature with it. */
  offer: procedure.input(z.object({ offerId })).output(
    intakeOfferRowSchema.extend({
      body: bodySchema,
      /** False when the text is gone or fails the format; it is then not shown. */
      readable: z.boolean(),
      /** The headers to confirm: the offer's list joined with what the staff side finds itself. */
      unfamiliar: z.array(z.string()),
      /** Entries of the offer's list that look like data or are no stored header: not shown. */
      hidden: z.number().int(),
      /** At most 20, those that share the most signatures first. */
      profiles: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          version: z.number().int(),
          body: bodySchema,
        }),
      ),
    }),
  ),
  /**
   * Publishes an offer as a new profile, or (`profileId`) lets it stand behind a published one that
   * shares a signature; only `replace` puts the offer's text and `name` into that one. Without
   * `replace` the `name` of a joining offer changes nothing and may be empty. `confirmHeaders` is
   * exactly the list `unfamiliar` of `offer`.
   */
  publish: procedure
    .input(
      z.strictObject({
        offerId,
        name: z.string(),
        confirmHeaders: z.array(z.string()),
        profileId: profileId.optional(),
        replace: z.boolean().optional(),
      }),
    )
    .output(z.object({ profileId: z.string(), version: z.number().int() })),
  /** Refuses an open offer; its text is deleted. */
  reject: procedure
    .input(z.strictObject({ offerId, reason: intakeRejectReasonSchema }))
    .output(z.object({})),
  /** The profiles, of one state or of all, oldest first, 50 a page. */
  list: procedure
    .input(z.object({ state: intakeProfileStateSchema.optional(), cursor: z.string().optional() }))
    .output(z.object({ rows: z.array(intakeProfileRowSchema), nextCursor: z.string().nullable() })),
  get: procedure
    .input(z.object({ profileId }))
    .output(intakeProfileRowSchema.extend({ signatures: z.array(z.string()), body: bodySchema })),
  /** Every workspace that uses the profile reads its name: it names the system, never a customer. */
  rename: procedure
    .input(z.strictObject({ profileId, name: z.string() }))
    .output(z.object({ profileId: z.string(), name: z.string() })),
  /** A published profile is no longer answered to any workspace. */
  retire: procedure
    .input(z.strictObject({ profileId }))
    .output(z.object({ profileId: z.string() })),
};
