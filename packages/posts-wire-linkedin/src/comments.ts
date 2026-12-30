// The comments under a post of an organisation, and answers to them (docs/research/posting-linkedin.md,
// `comments.*`). LinkedIn has no way to hide a comment, so there is no `hide`.
//
// There is no `fields` either. LinkedIn sends notices only after a subscription for each administrator and
// organisation (`## Subscription to notices` of the research page), which `CommentWire.fields` cannot carry:
// it knows neither our application's id nor the person nor the webhook address. Until the type of
// `@erp/posts` has a place for it, only `notices` (asking) works by itself.
import type { CommentWire, FoundComment, WireAccount } from '@erp/posts';
import { isReadable, readAnswer } from './errors.ts';
import { commentOf, isPostUrn, organizationIdOf, organizationUrn } from './ids.ts';
import { mayBeBy } from './look.ts';
import { names } from './names.ts';
import { notices, readNotice, verifyNotice } from './notice.ts';
import { at, countOf, pageOf, startOf, textAt, textOf } from './read.ts';
import { get, post as send, value } from './request.ts';
import { linkedInInstant } from './time.ts';

/** Asked for in one request. No page names a largest number, nor even these parameters for this address. */
const MOST = 50;
const ACTIVITY = /^urn:li:activity:\d{1,25}$/;

/** What a comment can stand under: a post of ours, or the `activity` that notices and samples name. */
const isThread = (x: unknown): x is string =>
  isPostUrn(x) || (typeof x === 'string' && ACTIVITY.test(x));

/** A comment's URN that a caller hands in, in its long form. */
function commentIn(x: string) {
  const comment = commentOf(x);
  if (comment === null) throw new TypeError('a comment must be named by its URN');
  return comment;
}

/** A post's id that a caller hands in. */
function postIn(x: string): string {
  if (!isPostUrn(x)) throw new TypeError('a post must be named by its URN');
  return x;
}

const under = (urn: string) => ['rest', 'socialActions', value(urn), 'comments'] as const;

/**
 * One comment of an answer; null when it cannot be read. Without id, author or time none is believed: an own
 * answer taken for a stranger's would be answered again. Nor is one with two ids, for the answer would go
 * under either. The author's name is asked apart (`names`).
 */
function foundIn(
  entry: unknown,
  account: WireAccount,
  postExternalId: string,
  parent: string | null,
): FoundComment | null {
  const raw = at(entry, 'id');
  const id = typeof raw === 'number' ? `${raw}` : raw;
  const actor = textOf(at(entry, 'actor'));
  const time = linkedInInstant(at(entry, 'created', 'time'));
  if (typeof id !== 'string' || !/^\d{1,25}$/.test(id) || actor === null || time === null) {
    return null;
  }
  // LinkedIn's page says that the object and the id always give a right key.
  const comment =
    commentOf(at(entry, 'commentUrn')) ??
    commentOf(`urn:li:comment:(${textOf(at(entry, 'object'))},${id})`);
  const words = textAt(entry, 'message', 'text');
  if (comment === null || comment.id !== id || words === undefined) return null;
  return {
    externalId: comment.urn,
    postExternalId,
    parentExternalId: commentOf(at(entry, 'parentComment'))?.urn ?? parent,
    authorRef: actor,
    authorName: null,
    // A comment can hold a picture and no words.
    text: words ?? '',
    at: time,
    // By who wrote it, also where a member wrote for the organisation; its older URN counts too.
    own: mayBeBy(actor, account.externalId),
    hidden: null,
  };
}

/**
 * **The newest first is not certain** (no page names an order), so nobody may stop reading at the first old
 * comment.
 */
const list: NonNullable<CommentWire['list']> = {
  request({ externalId }, post, parent, page) {
    const start = startOf(page);
    if (start === null) throw new TypeError('a page of comments must be one that a reader named');
    const target = postIn(post);
    return get(
      under(parent === null ? target : commentIn(parent).urn),
      { count: value(`${MOST}`), start: value(`${start}`) },
      externalId,
    );
  },
  read(r, account, post, parent, page) {
    // LinkedIn says that a post without comments answers 404. Under a comment or on a later page no page
    // says so, and the caller may be looking for an answer of its own that was lost.
    if (r.status === 404 && parent === null && page === null && isReadable(r)) {
      return { ok: true, value: { items: [], next: null } };
    }
    const start = startOf(page);
    const above = parent === null ? null : (commentOf(parent)?.urn ?? null);
    return readAnswer(r, 'comments', [200], (json) => {
      if (start === null || (parent !== null && above === null)) return null;
      const found = pageOf(json, start, countOf(json, MOST));
      if (found === null) return null;
      const items: FoundComment[] = [];
      for (const entry of found.items) {
        const comment = foundIn(entry, account, post, above);
        if (comment === null) return null;
        items.push(comment);
      }
      return { items, next: found.next === null ? null : `${found.next}` };
    });
  },
};

/**
 * One comment by its URN. **Where the thread is an `activity`, as a notice names it, a 404 proves nothing**
 * (`comment_one_activity` of the research page is open): no comment is taken for removed, and none is given
 * up after another error, before `list` of the post (for an answer to a comment, `list` with that one as
 * `under`), read to its end, does not have its id either. "Its id" is the number at the end of the URN: the
 * list can name the same comment under a `ugcPost` or `share` where the notice names the `activity`.
 */
const one: NonNullable<CommentWire['one']> = {
  request({ externalId }, comment) {
    const { thread, id } = commentIn(comment);
    return get([...under(thread), value(id)], {}, externalId);
  },
  read(r, account, comment) {
    const asked = commentOf(comment);
    return readAnswer(r, 'comment_one', [200], (json) => {
      // The comment's `object`, which can be an `activity`: the notice or the stored post knows better.
      const object = at(json, 'object');
      const found = isThread(object) ? foundIn(json, account, object, null) : null;
      const told = commentOf(found?.externalId);
      // Another number would be another comment, and so is the same one under another activity: an answer
      // would go out there. Under a post it proves nothing, for that has several names.
      if (told === null || told.id !== asked?.id) return null;
      const areActivities = [told.thread, asked.thread].every((x) => ACTIVITY.test(x));
      return areActivities && told.thread !== asked.thread ? null : found;
    });
  },
};

const answer: CommentWire['answer'] = {
  request({ externalId }, to, text) {
    const comment = commentIn(to.comment);
    if (!isThread(to.post)) throw new TypeError('a post must be named by its URN');
    if (typeof text !== 'string' || text === '') throw new TypeError('an answer must have words');
    // Plain text, not `little`: no sign is escaped.
    return send(under(comment.urn), {
      actor: organizationUrn(externalId),
      object: isPostUrn(to.post) ? to.post : comment.thread,
      parentComment: comment.urn,
      message: { text },
    });
  },
  read(r) {
    // No page names the status. `x-restli-id` holds the bare number without its thread and does not count.
    return readAnswer(r, 'answer', [200, 201], (json) => {
      const comment = commentOf(at(json, 'commentUrn'));
      const isOurs = organizationIdOf(at(json, 'actor')) !== null;
      // Unclear otherwise: it may stand there in public, and the caller finds it with `list` and `under`.
      return comment !== null && isOurs ? { externalId: comment.urn, url: null } : null;
    });
  },
};

export const comments: CommentWire = {
  hook: { verify: verifyNotice, read: readNotice },
  list,
  notices,
  one,
  answer,
  names,
};
