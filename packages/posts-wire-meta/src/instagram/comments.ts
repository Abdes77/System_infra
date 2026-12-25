// The comments under a medium of the account and the answers below a comment: `ig.comments.*` of
// docs/research/posting-meta.md. No comment names its account, so every request carries it.
import type { CommentWire, FoundComment, WireAccount, WireRequest } from '@erp/posts';
import { FIELDS, objectAccount } from '../account-of.ts';
import { readAnswer } from '../errors.ts';
import { checkAnswer, LIMIT, readComments, readMade } from '../facebook/comments.ts';
import { readInstagramNotice, verifyNotice } from '../notice.ts';
import { at, idOf, objectIdOf, textOf } from '../read.ts';
import { get, post } from '../request.ts';
import { metaInstant } from '../time.ts';

/** The id of a medium or comment; never the account or its Page. */
function idIn(account: WireAccount, value: string): string {
  const id = idOf(value);
  if (id === null) throw new TypeError('the id must be 1 to 20 digits');
  if (id === account.externalId || id === account.parentExternalId) {
    throw new TypeError('the id of the account is no medium and no comment');
  }
  return id;
}

/** Meta gives `user` only when the account wrote the comment: an id, or an object with one. */
const hasUser = (value: unknown): boolean =>
  idOf(at(value, 'user')) !== null || idOf(at(value, 'user', 'id')) !== null;

/** null without its id or time. One that names nobody is not known to be a stranger's. */
function commentOf(
  account: WireAccount,
  medium: string,
  under: string | null,
  value: unknown,
): FoundComment | null {
  const externalId = objectIdOf(at(value, 'id'));
  const time = metaInstant(at(value, 'timestamp'));
  if (externalId === null || time === null) return null;
  const authorRef = idOf(at(value, 'from', 'id'));
  const hidden = at(value, 'hidden');
  return {
    externalId,
    postExternalId: medium,
    parentExternalId: objectIdOf(at(value, 'parent_id')) ?? under,
    authorRef,
    authorName: textOf(at(value, 'from', 'username')) ?? textOf(at(value, 'username')),
    text: textOf(at(value, 'text')) ?? '',
    at: time,
    own: hasUser(value) || authorRef === account.externalId,
    hidden: typeof hidden === 'boolean' ? hidden : null,
  };
}

export const comments = {
  hook: { verify: verifyNotice, read: readInstagramNotice },
  list: {
    /**
     * Meta gives the comments of a medium newest first and names no order for the answers below one. An
     * entry that names nobody has `own` false and `authorRef` null: not known, never a stranger.
     */
    request(
      account: WireAccount,
      medium: string,
      under: string | null,
      page: string | null,
    ): WireRequest {
      // The medium is looked at below a comment too: the reader writes it into every entry.
      const mediumId = idIn(account, medium);
      const id = under === null ? mediumId : idIn(account, under);
      const [edge, fields] =
        under === null
          ? ['comments', FIELDS.instagram.comments.comments]
          : ['replies', FIELDS.instagram.replies.replies];
      const query = { fields, limit: LIMIT, after: page };
      return get(`/${id}/${edge}`, query, objectAccount(account, id, false));
    },
    read: (r, account, medium, under, page) =>
      readComments(r, page, (value) => commentOf(account, medium, under, value)),
  },
  one: {
    request(account: WireAccount, comment: string): WireRequest {
      const id = idIn(account, comment);
      return get(
        `/${id}`,
        { fields: FIELDS.instagram[''].comment },
        objectAccount(account, id, false),
      );
    },
    // At an ad `media.id` can be the ad's medium: the caller goes by the notice's post.
    read: (r, account, comment) =>
      readAnswer(r, (json) => {
        const medium = objectIdOf(at(json, 'media', 'id'));
        if (medium === null || objectIdOf(at(json, 'id')) !== comment) return null;
        // With neither, our own answer would count as a visitor's.
        if (!hasUser(json) && idOf(at(json, 'from', 'id')) === null) return null;
        return commentOf(account, medium, null, json);
      }),
  },
  answer: {
    request(
      account: WireAccount,
      to: { post: string; comment: string },
      text: string,
    ): WireRequest {
      checkAnswer(to, text);
      const id = idIn(account, to.comment);
      return post(
        `/${id}/replies`,
        { message: text },
        { account: objectAccount(account, id, false) },
      );
    },
    read: readMade,
  },
  hide(account: WireAccount, comment: string, hidden: boolean): WireRequest {
    const id = idIn(account, comment);
    if (typeof hidden !== 'boolean') throw new TypeError('hidden must be true or false');
    return post(`/${id}`, null, {
      account: objectAccount(account, id, false),
      query: { hide: hidden },
    });
  },
} satisfies CommentWire;
