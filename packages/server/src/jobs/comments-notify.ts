// The job `comments.notify` (docs/design/part-07.md 4.5 and 5, T07C; autobuild/SPEC.md Q7.46),
// queued by `createComment` in the transaction that writes the comment, with payload
// `{ id: <comment id> }`. It reads the comment in the job's own tenant: an id that is not a
// uuid, of another tenant, or of a deleted comment ends the run with nothing written. The
// record's owner is learned through the author's record store (`recipientAccess` of the author,
// then `get`): never through the system policy and never by SQL on record tables, so an author
// who can no longer read the record tells no owner. `commentRecipients` keeps the people whose
// own store answers `get` for the record now; each kind with people gets one `commitNotify`
// with the dedupe key `comment:<id>`, so a second run creates nothing. A notification holds the
// comment's id only, never its text (2.4); `notify` writes nothing without `notifications.inbox`.
import { ForbiddenError } from '@erp/db';
import { defineJob, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { NotFoundError } from '@erp/records';
import { COMMENTS_NOTIFY_JOB } from '../comments/jobs.ts';
import { COMMENT_KINDS, type CommentKind, commentRecipients } from '../comments/recipients.ts';
import { commitNotify } from '../notifications/notify.ts';
import { recipientAccess } from '../notifications/recipient.ts';

export { COMMENTS_NOTIFY_JOB };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type CommentFacts = {
  type_id: string;
  record_id: string;
  author_id: string;
  mentions: unknown;
  parent_author_id: string | null;
};

/** A JSON array of ids as the driver returns it (parsed, or as text). */
function idsOf(value: unknown): string[] {
  const parsed = typeof value === 'string' ? (JSON.parse(value) as unknown) : value;
  return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
}

/** The comment `id` of the job's tenant that is not deleted, with its parent's author. */
async function commentOf(ctx: JobContext, id: string): Promise<CommentFacts | undefined> {
  const [row] = await ctx.db.read((tx) =>
    tx.query<CommentFacts>(
      `select c.type_id::text as type_id, c.record_id::text as record_id,
              c.author_id::text as author_id, to_jsonb(c.mentions) as mentions,
              p.author_id::text as parent_author_id
         from tenant.comments c
         left join tenant.comments p
           on p.tenant_id = c.tenant_id and p.id = c.parent_id
        where c.tenant_id = $1::uuid and c.id = $2::uuid and c.deleted_at is null`,
      [tx.tenantId, id],
    ),
  );
  return row;
}

/**
 * The record's owner as the author's record store reads it now, or null: when the author is no
 * longer a member or their store does not answer `get` for the record.
 */
async function ownerSeenByAuthor(ctx: JobContext, c: CommentFacts): Promise<string | null> {
  const author = await recipientAccess(ctx.db, ctx.tenantId, c.author_id, ctx.actor.requestId);
  if (!author) return null;
  try {
    return (await author.store.get(c.type_id, c.record_id))?.ownerId ?? null;
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof NotFoundError) return null;
    throw error;
  }
}

/** The handler of `comments.notify`. */
export async function notifyComment(ctx: JobContext): Promise<JobResult> {
  const id = (ctx.event?.payload as { id?: unknown } | null | undefined)?.id;
  if (typeof id !== 'string' || !UUID.test(id)) return;
  const commentId = id.toLowerCase();
  const comment = await commentOf(ctx, commentId);
  if (!comment) return;

  const ownerId = await ownerSeenByAuthor(ctx, comment);
  const recipients = await commentRecipients(
    {
      authorId: comment.author_id,
      mentions: idsOf(comment.mentions),
      parentAuthorId: comment.parent_author_id,
      ownerId,
      typeId: comment.type_id,
      recordId: comment.record_id,
    },
    async (userId) =>
      (await recipientAccess(ctx.db, ctx.tenantId, userId, ctx.actor.requestId))?.store ?? null,
  );
  const byKind = new Map<CommentKind, string[]>();
  for (const r of recipients) byKind.set(r.kind, [...(byKind.get(r.kind) ?? []), r.userId]);
  for (const kind of COMMENT_KINDS) {
    const userIds = byKind.get(kind);
    if (!userIds || userIds.length === 0) continue;
    await commitNotify(ctx.db, ctx.actor, {
      kind,
      userIds,
      actorUserId: comment.author_id,
      typeId: comment.type_id,
      recordId: comment.record_id,
      subject: { commentId },
      dedupeKey: `comment:${commentId}`,
    });
  }
}

/** Defines `comments.notify`, unless this process knows it already. */
export function registerCommentsNotifyJob(): void {
  if (jobByName(COMMENTS_NOTIFY_JOB)) return;
  defineJob({
    name: COMMENTS_NOTIFY_JOB,
    queue: 'interactive',
    feature: 'records.comments',
    handler: (ctx) => notifyComment(ctx),
  });
}
