// Meta's notices about comments: `feed` of a Page and `comments` of an Instagram account
// (docs/research/posting-meta.md, `fb.notice` and `ig.notice`). They arrive on an address that is open to
// anybody, so nothing in one counts before `verifyNotice` said yes, and no function here throws, whatever
// is sent.
import type { CommentNotice, FoundComment } from '@erp/posts';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { hexToBytes, isBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { readJson } from './json.ts';
import { at, idOf, objectIdOf, textOf } from './read.ts';
import { metaInstant } from './time.ts';

// The signature check is that of packages/ads-wire-meta/src/lead-hook.ts.
const HEADER = 'x-hub-signature-256';
const SIGNATURE = /^sha256=([0-9a-f]{64})$/;

/** Looks at every byte, so that the time taken does not tell how many of them fit. */
const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.reduce((diff, byte, i) => diff | (byte ^ (b[i] ?? 0)), a.length ^ b.length) === 0;

/** Over the raw bytes: Meta signs its own way of writing the JSON, which reading would lose. */
export function verifyNotice(
  headers: Readonly<Record<string, string>>,
  body: Uint8Array,
  secret: string,
): boolean {
  const header = at(headers, HEADER);
  const signature = typeof header === 'string' ? SIGNATURE.exec(header)?.[1] : undefined;
  // Anyone can sign with an empty secret.
  if (!signature || typeof secret !== 'string' || secret.trim() === '' || !isBytes(body)) {
    return false;
  }
  return sameBytes(hmac(sha256, utf8ToBytes(secret), body), hexToBytes(signature));
}

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

/** How one network's notice holds its comments. */
interface Form {
  object: 'page' | 'instagram';
  /** What of an entry may be a change. */
  changesOf(entry: unknown): readonly unknown[];
  isComment(change: unknown): boolean;
  /** null: the change is left out, for its comment or what was done to it cannot be read. */
  read(account: string, value: unknown, sentAt: unknown): CommentNotice | null;
}

/**
 * The notices in the order of the body; of several alike in account, change and id the last alone, in
 * its place. null: the body holds no change about a comment, so it is somebody else's notice.
 */
function noticesOf(body: Uint8Array, form: Form): readonly CommentNotice[] | null {
  const json = readJson(body);
  if (at(json, 'object') !== form.object) return null;
  const found = new Map<string, CommentNotice>();
  let isAboutComments = false;
  for (const entry of listOf(at(json, 'entry'))) {
    // The entry's id says whose account the notice is about.
    const account = idOf(at(entry, 'id'));
    for (const change of form.changesOf(entry)) {
      if (!form.isComment(change)) continue;
      isAboutComments = true;
      if (account === null) continue;
      const notice = form.read(account, at(change, 'value'), at(entry, 'time'));
      if (notice === null) continue;
      const key = `${account} ${notice.change} ${notice.externalId}`;
      // A `Map` keeps the first place of a key unless it is deleted before it is set again.
      found.delete(key);
      found.set(key, notice);
    }
  }
  return isAboutComments ? [...found.values()] : null;
}

/** Meta's verbs that say what happened to a comment; the others of the page's list are left out. */
const VERBS: ReadonlyMap<unknown, CommentNotice['change']> = new Map([
  ['add', 'added'],
  ['edit', 'edited'],
  ['edited', 'edited'],
  ['update', 'edited'],
  ['remove', 'removed'],
  ['delete', 'removed'],
  ['hide', 'hidden'],
  ['unhide', 'shown'],
]);

/**
 * The number an id ends with. No page says how the post is written in `parent_id`: `3001_9001`, `9001`
 * and, at a Page of the new kind, `7777_9001` are one post. A comment on it is `9001_<comment>`.
 */
export const lastNumber = (id: string): string => id.slice(id.indexOf('_') + 1);

/**
 * The whole of a new comment; null without its author, post or time, for then nobody can say whether the
 * Page wrote it itself, or where or when.
 */
function commentOf(
  account: string,
  externalId: string,
  post: string | null,
  value: unknown,
  sentAt: unknown,
): FoundComment | null {
  const authorRef = idOf(at(value, 'from', 'id'));
  const time = metaInstant(at(value, 'created_time')) ?? metaInstant(sentAt);
  if (authorRef === null || post === null || time === null) return null;
  const parent = objectIdOf(at(value, 'parent_id'));
  return {
    externalId,
    postExternalId: post,
    parentExternalId: parent !== null && lastNumber(parent) === lastNumber(post) ? null : parent,
    authorRef,
    authorName: textOf(at(value, 'from', 'name')),
    text: textOf(at(value, 'message')) ?? '',
    at: time,
    own: authorRef === account,
    hidden: null,
  };
}

const FACEBOOK: Form = {
  object: 'page',
  changesOf: (entry) => listOf(at(entry, 'changes')),
  isComment: (change) =>
    at(change, 'field') === 'feed' && at(change, 'value', 'item') === 'comment',
  read(account, value, sentAt) {
    const change = VERBS.get(at(value, 'verb'));
    const externalId = objectIdOf(at(value, 'comment_id'));
    if (change === undefined || externalId === null) return null;
    const postExternalId = objectIdOf(at(value, 'post_id'));
    // Not for `edited`: a notice that Meta sends again could bring an old text over a new one.
    const comment =
      change === 'added' ? commentOf(account, externalId, postExternalId, value, sentAt) : null;
    return { accountExternalId: account, change, externalId, postExternalId, comment };
  },
};

const INSTAGRAM: Form = {
  object: 'instagram',
  // With Facebook Login the changes stand in a list, with Instagram Login beside the entry's id.
  changesOf: (entry) => [...listOf(at(entry, 'changes')), entry],
  isComment: (change) => at(change, 'field') === 'comments',
  read(account, value) {
    const externalId = objectIdOf(at(value, 'comment_id')) ?? objectIdOf(at(value, 'id'));
    if (externalId === null) return null;
    // On an ad made from a post, `media.id` is the ad's medium and not the post.
    const postExternalId =
      objectIdOf(at(value, 'media', 'original_media_id')) ?? objectIdOf(at(value, 'media', 'id'));
    // The notice says neither when the comment was made nor whether the account wrote it itself.
    return {
      accountExternalId: account,
      change: 'added',
      externalId,
      postExternalId,
      comment: null,
    };
  },
};

export const readFacebookNotice = (body: Uint8Array): readonly CommentNotice[] | null =>
  noticesOf(body, FACEBOOK);

export const readInstagramNotice = (body: Uint8Array): readonly CommentNotice[] | null =>
  noticesOf(body, INSTAGRAM);
