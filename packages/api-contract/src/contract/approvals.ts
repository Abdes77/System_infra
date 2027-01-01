// `approvals`: the approvals a workflow asks of the caller (docs/design/part-08.md 2.37, 4.5).
// Every procedure works on the caller's own assignments only: an approval the caller is not an
// assignee of answers exactly as one that does not exist (`NOT_FOUND`). `title` is the author's
// text drawn for the caller; `record` and its label are given only when the caller's record store
// reads the record, else `record: null`. Feature `workflows.approvals`, any member.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const member = { feature: 'workflows.approvals', scope: 'tenant' } as const;

/** Approvals in one page of `list`: default and most. */
export const APPROVALS_LIMIT_DEFAULT = 20;
export const APPROVALS_LIMIT_MAX = 50;
/** The `open` count stops here (a badge shows "99+"). */
export const APPROVALS_OPEN_MAX = 100;
/** Characters of a cursor. */
export const APPROVALS_CURSOR_MAX = 300;
/**
 * UTF-16 units of a comment: the server takes at most 1,000 characters (code points), which is
 * at most 2,000 units; longer is `VALIDATION` code `too_long` at path `comment`.
 */
export const APPROVAL_COMMENT_UNITS_MAX = 2000;

/** A lower-case UUID, as `newId()` makes them. */
const idSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

/** `open` until decided; `cancelled` when its run was cancelled. */
export const approvalStateSchema = z.enum(['open', 'approved', 'rejected', 'cancelled']);
export const approvalDecisionSchema = z.enum(['approve', 'reject']);

export const approvalItemSchema = z.object({
  id: z.string(),
  /** The author's text drawn for the caller; a record label only when the caller may see it. */
  title: z.string(),
  createdAt: z.string(),
  dueAt: z.string().nullable(),
  state: approvalStateSchema,
  /** The workflow's name in the published configuration; `''` when it is no longer there. */
  workflowName: z.string(),
  /** The record the approval is about, when the caller's store reads it; else null. */
  record: z.object({ typeId: z.string(), recordId: z.string(), label: z.string() }).nullable(),
  /** The caller's own decision, if any. */
  myDecision: approvalDecisionSchema.nullable(),
});
export type ApprovalItem = z.infer<typeof approvalItemSchema>;

export const approvalAssigneeSchema = z.object({
  id: z.string(),
  /** The member's name; `''` for someone no longer a member. */
  name: z.string(),
  decision: approvalDecisionSchema.nullable(),
  decidedAt: z.string().nullable(),
  /** The comment they gave with the decision, if any; only the people asked can read it. */
  comment: z.string().nullable(),
});

export const approvals = {
  /**
   * The caller's approvals, newest first: `open` (the task is open and the caller has not
   * decided) or `decided` (everything else), in pages of `limit` (default 20) after the opaque
   * `cursor`; `open` counts the caller's open approvals up to 100.
   */
  list: procedure({ ...member, effect: 'read' })
    .input(
      z.object({
        filter: z.enum(['open', 'decided']),
        cursor: z.string().max(APPROVALS_CURSOR_MAX).optional(),
        limit: z.number().int().min(1).max(APPROVALS_LIMIT_MAX).optional(),
      }),
    )
    .output(
      z.object({
        items: z.array(approvalItemSchema),
        nextCursor: z.string().nullable(),
        open: z.number().int(),
      }),
    ),
  /** One approval of the caller with its assignees and their comments; `NOT_FOUND` for anyone else's. */
  get: procedure({ ...member, effect: 'read' })
    .input(z.object({ id: z.string().max(64) }))
    .output(approvalItemSchema.extend({ assignees: z.array(approvalAssigneeSchema) })),
  /**
   * The caller's decision on an approval assigned to them. `NOT_FOUND` for a non-assignee or an
   * unknown id; `CONFLICT` (`reason` `not_open` or `decided`) when the task is no longer open or
   * the caller decided the other way. The same decision again answers the current state.
   */
  decide: procedure({ ...member, effect: 'change' })
    .input(
      z.object({
        id: z.string().max(64),
        decision: approvalDecisionSchema,
        comment: z.string().max(APPROVAL_COMMENT_UNITS_MAX).optional(),
        commandId: idSchema,
      }),
    )
    .output(z.object({ state: approvalStateSchema })),
};
