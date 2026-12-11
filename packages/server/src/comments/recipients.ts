// Who a new comment concerns (docs/design/part-07.md 4.5 and 5, T07C; autobuild/SPEC.md Q7.46):
// the members it mentions, the author of the comment it replies to and the record's owner, in
// that order of preference, each once and never its author. A candidate is kept only when their
// own record store (`storeOf`, built as a request of theirs builds it) answers `get` for the
// record now: someone who may not read the record, who is no longer a member or who belongs to
// another tenant is never told. This file loads no sign-in code, so the permission matrix can call
// it with stores of its own; the job `comments.notify` gives it `recipientAccess`.
import { ForbiddenError } from '@erp/db';
import { NotFoundError, type RecordStore } from '@erp/records';

export type CommentKind = 'comment.mention' | 'comment.reply' | 'comment.on_owned';

/** The kinds in their order of preference: a person gets the first that fits them. */
export const COMMENT_KINDS: readonly CommentKind[] = [
  'comment.mention',
  'comment.reply',
  'comment.on_owned',
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether `store` answers `get` for the record: a refusal or no row is "no". */
async function reads(store: RecordStore, typeId: string, recordId: string): Promise<boolean> {
  try {
    return (await store.get(typeId, recordId)) !== null;
  } catch (error) {
    // A type the reader may not read at all, or one that does not exist for them.
    if (error instanceof ForbiddenError || error instanceof NotFoundError) return false;
    throw error;
  }
}

/**
 * The people to notify of a comment and the kind each gets: mentioned members
 * (`comment.mention`), then the parent comment's author (`comment.reply`), then the record's owner
 * (`comment.on_owned`); the author never; each person once, with the first kind that names them;
 * only those whose store from `storeOf` is not null and answers `get(typeId, recordId)`. Ids are
 * compared and returned in lower case; an id that is not a uuid is nobody.
 */
export async function commentRecipients(
  c: {
    authorId: string;
    mentions: readonly string[];
    parentAuthorId: string | null;
    ownerId: string | null;
    typeId: string;
    recordId: string;
  },
  storeOf: (userId: string) => Promise<RecordStore | null>,
): Promise<{ userId: string; kind: CommentKind }[]> {
  const candidates: [string | null, CommentKind][] = [
    ...c.mentions.map((id): [string, CommentKind] => [id, 'comment.mention']),
    [c.parentAuthorId, 'comment.reply'],
    [c.ownerId, 'comment.on_owned'],
  ];
  const seen = new Set<string>([c.authorId.toLowerCase()]);
  const out: { userId: string; kind: CommentKind }[] = [];
  for (const [candidate, kind] of candidates) {
    if (typeof candidate !== 'string' || !UUID.test(candidate)) continue;
    const userId = candidate.toLowerCase();
    // Once looked at, a person is settled: a mentioned member who may not read the record is
    // not asked again as the owner (the same store would give the same answer).
    if (seen.has(userId)) continue;
    seen.add(userId);
    const store = await storeOf(userId);
    if (store && (await reads(store, c.typeId, c.recordId))) out.push({ userId, kind });
  }
  return out;
}
