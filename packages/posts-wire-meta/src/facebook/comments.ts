// The comments under a post of the Page and the answers below a comment: `fb.comments.*` of
// docs/research/posting-meta.md. A post and a comment have ids of one form (`<a>_<b>`), so what is written
// refuses an id that may be a post. `hide` cannot tell a post of a Page of the new kind, which begins with
// another number, from a comment: only ids from a notice or a list are handed in.
import type {
  CommentWire,
  FoundComment,
  WireAccount,
  WireAnswer,
  WirePage,
  WireRequest,
  WireResponse,
} from '@erp/posts';
import { FIELDS, objectAccount } from '../account-of.ts';
import { readAnswer } from '../errors.ts';
import { lastNumber, readFacebookNotice, verifyNotice } from '../notice.ts';
import { at, idOf, objectIdOf, pageOf, textOf } from '../read.ts';
import { get, objectId, post } from '../request.ts';
import { metaInstant } from '../time.ts';
import { fields } from './fields.ts';

export const LIMIT = 50;

/** Whether `id` is the account or begins with its number: a post of the Page, or the Page itself. */
const isOfAccount = (account: WireAccount, id: string): boolean => {
  const first = id.split('_')[0];
  return first === account.externalId || id === account.parentExternalId;
};

/** What no caller may give to answer with, at both networks: an empty text, or the post as the comment. */
export function checkAnswer(to: { post: string; comment: string }, text: string): void {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new TypeError('an answer needs a text');
  }
  if (lastNumber(objectId(to.comment)) === lastNumber(objectId(to.post))) {
    throw new TypeError('the post is no comment');
  }
}

/** An id that cannot be read is `unclear`: the answer may stand there in public. */
export const readMade = (r: WireResponse): WireAnswer<{ externalId: string; url: string | null }> =>
  readAnswer(r, (json) => {
    const externalId = objectIdOf(at(json, 'id'));
    return externalId === null ? null : { externalId, url: null };
  });

/** A list of comments; one entry that `entry` cannot read makes the whole page unclear. */
export function readComments(
  r: WireResponse,
  asked: string | null,
  entry: (value: unknown) => FoundComment | null,
): WireAnswer<WirePage<FoundComment>> {
  return readAnswer(r, (json) => {
    const page = pageOf(json, asked);
    if (page === null) return null;
    const items = page.items.map(entry);
    return items.every((item) => item !== null) ? { items, next: page.after } : null;
  });
}

/** null without its id or time. One that names nobody is not known to be a stranger's. */
function commentOf(
  account: WireAccount,
  post: string,
  under: string | null,
  value: unknown,
): FoundComment | null {
  const externalId = objectIdOf(at(value, 'id'));
  const time = metaInstant(at(value, 'created_time'));
  if (externalId === null || time === null) return null;
  const authorRef = idOf(at(value, 'from', 'id'));
  return {
    externalId,
    postExternalId: post,
    parentExternalId: objectIdOf(at(value, 'parent', 'id')) ?? under,
    authorRef,
    authorName: textOf(at(value, 'from', 'name')),
    text: textOf(at(value, 'message')) ?? '',
    at: time,
    own: authorRef === account.externalId,
    hidden: null,
  };
}

export const comments = {
  hook: { verify: verifyNotice, read: readFacebookNotice },
  list: {
    /**
     * The newest first is asked for and not certain: Meta ranks the comments where they can be ranked,
     * whatever `order` says. So nobody may stop reading at the first old comment. An entry that names
     * nobody has `own` false and `authorRef` null: not known, never a stranger.
     */
    request(
      account: WireAccount,
      postId: string,
      under: string | null,
      page: string | null,
    ): WireRequest {
      // Looked at below a comment too: the reader writes it into every entry.
      objectId(postId);
      const parent = under ?? postId;
      const query = {
        fields: FIELDS.facebook.comments.comments,
        filter: 'toplevel',
        order: 'reverse_chronological',
        limit: LIMIT,
        after: page,
      };
      return get(
        `/${objectId(parent)}/comments`,
        query,
        objectAccount(account, parent, under === null),
      );
    },
    read: (r, account, postId, under, page) =>
      readComments(r, page, (value) => commentOf(account, postId, under, value)),
  },
  one: {
    request: (account: WireAccount, comment: string): WireRequest =>
      get(
        `/${objectId(comment)}`,
        { fields: FIELDS.facebook[''].comment },
        objectAccount(account, comment, false),
      ),
    // No page names a field for the post: a comment's id begins with its number. Without an author the
    // comment could be our own, so it is unclear and never a stranger's.
    read: (r, account, comment) =>
      readAnswer(r, (json) => {
        const [first, second] = comment.split('_');
        if (second === undefined || objectIdOf(at(json, 'id')) !== comment) return null;
        const found = commentOf(account, `${account.externalId}_${first}`, null, json);
        return found === null || found.authorRef === null ? null : found;
      }),
  },
  answer: {
    request(
      account: WireAccount,
      to: { post: string; comment: string },
      text: string,
    ): WireRequest {
      checkAnswer(to, text);
      if (isOfAccount(account, to.comment)) throw new TypeError('a post of the Page is no comment');
      // `@[<id>]` in the text is a mention, which Meta carries out: it goes as it is.
      return post(
        `/${to.comment}/comments`,
        { message: text },
        { account: objectAccount(account, to.comment, false) },
      );
    },
    read: readMade,
  },
  hide(account: WireAccount, comment: string, hidden: boolean): WireRequest {
    const id = objectId(comment);
    // An id of one number is a video to the guard, and no comment.
    if (isOfAccount(account, id) || !id.includes('_')) {
      throw new TypeError('only a comment can be hidden');
    }
    if (typeof hidden !== 'boolean') throw new TypeError('hidden must be true or false');
    return post(`/${id}`, { is_hidden: hidden }, { account: objectAccount(account, id, false) });
  },
  fields,
} satisfies CommentWire;
