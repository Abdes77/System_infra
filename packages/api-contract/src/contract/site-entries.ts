// `sites.entries`: what strangers sent to a tenant's website (track TWS8, step S04,
// autobuild/SPEC.md Q45.804, Q45.806). `list` and `get` need the grant `customize`; `forRecord` needs
// none: who may read a record may read what was sent for it. All three ask the record store of the
// caller for the lead of each entry. One the caller may not read leaves the entry with its time, its
// site and its state, `lead` null and `hidden` true, without the person and the answers. A field of
// the lead that is hidden from the caller is absent in `person`; null is one the sender left empty.
//
// What the answers hold is the text of strangers: it is shown as text and never followed.
//
// `accept` and `discard` are lock-exempt: an enquiry must not be lost over a bill. An id of another
// tenant is `NOT_FOUND`, as one that does not exist. `discard` is `CONFLICT` with the reason
// `site_entry_in_work` (its lead is being made), `site_entry_done` (there is a lead: delete that) or
// `site_entry_held` (its booking or order is not decided).
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { siteRowId } from './sites.ts';

const SITE_ENTRIES_PAGE_MAX = 50;
const SITE_ENTRIES_PAGE_DEFAULT = 25;

const read = { feature: 'sites.forms', scope: 'tenant', effect: 'read' } as const;
const decide = {
  feature: 'sites.forms',
  scope: 'tenant',
  grant: 'customize',
  effect: 'change',
  lockExempt: true,
} as const;

/**
 * `received`: it waits for its lead; with `suspect` for a person's yes, with `errorCode` for what the
 * code says. `held`: its booking or order is not decided. `done`: there is a lead. `failed`: it ended
 * without one.
 */
const entryState = z.enum(['received', 'held', 'done', 'failed']);

export const siteEntrySchema = z.object({
  id: siteRowId,
  siteId: siteRowId,
  /** The key of the page it was sent from. */
  page: z.string(),
  kind: z.enum(['form', 'booking', 'order']),
  /** The time of the booking, as the schedule names it, or the id of the order; null for a form. */
  reference: z.string().nullable(),
  state: entryState,
  suspect: z.boolean(),
  errorCode: z.string().nullable(),
  /** When it came. */
  at: z.string(),
  lead: z.object({ typeId: z.string(), recordId: z.string() }).nullable(),
  /** In the place of `person` and `answers`: the caller may not read the lead. */
  hidden: z.literal(true).optional(),
  /** Null: the entry was emptied. */
  person: z
    .object({
      name: z.string().nullable().optional(),
      email: z.string().nullable().optional(),
      phone: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  /** As they were asked on the page, in its language. */
  answers: z
    .array(
      z.object({
        label: z.string(),
        kind: z.enum(['message', 'text', 'longText', 'choice', 'yesNo', 'date']),
        /** Of `yesNo` a boolean, of the others a text. */
        value: z.union([z.string(), z.boolean()]),
      }),
    )
    .nullable()
    .optional(),
});

const entryInput = z.object({ entryId: siteRowId });

export const siteEntries = {
  /** The newest first. */
  list: procedure({ ...read, grant: 'customize' })
    .input(
      z.object({
        siteId: siteRowId.optional(),
        state: entryState.optional(),
        suspect: z.boolean().optional(),
        cursor: z.string().min(1).max(200).optional(),
        limit: z
          .number()
          .int()
          .min(1)
          .max(SITE_ENTRIES_PAGE_MAX)
          .default(SITE_ENTRIES_PAGE_DEFAULT),
      }),
    )
    .output(z.object({ entries: z.array(siteEntrySchema), nextCursor: z.string().nullable() })),
  /** `samePhone`: another lead the caller may read has the same number; absent otherwise. */
  get: procedure({ ...read, grant: 'customize' })
    .input(entryInput)
    .output(siteEntrySchema.extend({ samePhone: z.literal(true).optional() })),
  /** At most 50, the newest first. A record the caller may not read is `NOT_FOUND`. */
  forRecord: procedure(read)
    .input(z.object({ typeId: siteRowId, recordId: siteRowId }))
    .output(z.object({ entries: z.array(siteEntrySchema) })),
  /** `queued` false: there was nothing to accept and nothing to try again. */
  accept: procedure(decide)
    .input(entryInput)
    .output(z.object({ queued: z.boolean() })),
  /** Deletes what has no lead. */
  discard: procedure(decide)
    .input(entryInput)
    .output(z.object({ ok: z.literal(true) })),
};
