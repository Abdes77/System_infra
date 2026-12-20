// `comments`: comments on a record and its timeline (docs/design/part-07.md 4.5, T07C). Each
// procedure answers only when the record store's `get` answers the record for the caller
// (`NOT_FOUND` otherwise); `edit` is the author's, `remove` the author's or that of a holder of
// grant `customize`; a support session writes nothing. The limits are the comment store's
// (packages/server/src/comments/store.ts), and `timelineEntrySchema` is its `TimelineEntry`: the
// server holds a compile-time assertion that the two types are the same.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const meta = { feature: 'records.comments', scope: 'tenant' } as const;

/** Characters (code points) of a comment body. */
export const COMMENT_BODY_MAX = 10_000;
/** Entries of a timeline page when `limit` is not given. */
export const TIMELINE_LIMIT_DEFAULT = 25;
/** Entries of a timeline page at most. */
export const TIMELINE_LIMIT_MAX = 50;
/** Characters of a cursor. */
export const COMMENTS_CURSOR_MAX = 300;

const personRef = z.object({ id: z.string(), name: z.string() });

/**
 * A body: not empty, at most `COMMENT_BODY_MAX` characters counted as code points (as the
 * database column counts them), so never more than twice as many UTF-16 units.
 */
const bodySchema = z
  .string()
  .min(1)
  .max(COMMENT_BODY_MAX * 2)
  .refine((body) => [...body].length <= COMMENT_BODY_MAX, { message: 'too_long' });

/** One entry of a record's timeline: a comment, or an activity entry with its text. */
export const timelineEntrySchema = z.discriminatedUnion('k', [
  z.object({
    k: z.literal('comment'),
    id: z.string(),
    at: z.string(),
    author: personRef,
    /** `''` for a deleted comment. */
    body: z.string(),
    /** `[]` for a deleted comment. */
    mentions: z.array(personRef),
    parentId: z.string().nullable(),
    editedAt: z.string().nullable(),
    deleted: z.boolean(),
    mine: z.boolean(),
  }),
  z.object({
    k: z.literal('event'),
    id: z.string(),
    at: z.string(),
    kind: z.string(),
    actor: personRef.nullable(),
    text: z.string(),
  }),
]);
export type TimelineEntryOutput = z.infer<typeof timelineEntrySchema>;

const commentEntrySchema = timelineEntrySchema.options[0];

export const comments = {
  /**
   * A page of the record's timeline, newest first: its comments (a deleted one only while it has
   * a reply, without body or mentions) and its activity entries. `cursor` is the `nextCursor` of
   * the page before; `limit` defaults to `TIMELINE_LIMIT_DEFAULT`.
   */
  list: procedure({ ...meta, effect: 'read' })
    .input(
      z.object({
        typeId: z.string(),
        recordId: z.string(),
        cursor: z.string().max(COMMENTS_CURSOR_MAX).optional(),
        limit: z.number().int().min(1).max(TIMELINE_LIMIT_MAX).optional(),
      }),
    )
    .output(z.object({ entries: z.array(timelineEntrySchema), nextCursor: z.string().nullable() })),

  /**
   * Posts a comment on the record, or a reply (`parentId`) to a comment of the same record that is
   * not itself a reply. A `commandId` seen before from the caller answers the first comment and
   * writes nothing.
   */
  create: procedure({ ...meta, effect: 'change' })
    .input(
      z.object({
        typeId: z.string(),
        recordId: z.string(),
        body: bodySchema,
        parentId: z.string().optional(),
        commandId: z.string().uuid().optional(),
      }),
    )
    .output(z.object({ entry: commentEntrySchema })),

  /** Changes the body of the caller's own comment; its mentions are read again. */
  edit: procedure({ ...meta, effect: 'change' })
    .input(z.object({ id: z.string(), body: bodySchema }))
    .output(z.object({ entry: commentEntrySchema })),

  /** Deletes a comment: the caller's own, or anyone's with grant `customize`. */
  remove: procedure({ ...meta, effect: 'change' })
    .input(z.object({ id: z.string() }))
    .output(z.object({ ok: z.literal(true) })),
};
