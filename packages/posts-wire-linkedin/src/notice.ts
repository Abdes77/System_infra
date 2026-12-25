// LinkedIn's notices about comments, sent to our webhook or asked for (docs/research/posting-linkedin.md,
// `comments.notice`, `notices.list`). The webhook's address is open to anybody, so nothing of a body counts
// before `verifyNotice` said yes. Neither reads nor checks ever throw.
//
// The route also has to answer LinkedIn's challenge (`challengeCode`) when the address is registered and
// every two hours after; that is the route's, not the wire's.
import type { CommentNotice, CommentWire } from '@erp/posts';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { readAnswer } from './errors.ts';
import { commentOf, isPostUrn, organizationIdOf, organizationUrn } from './ids.ts';
import { readJson } from './json.ts';
import { at, countOf, pageOf } from './read.ts';
import { get, list, record, value } from './request.ts';
import { msOf } from './time.ts';

const HEADER = 'x-li-signature';
/** Stands before the raw body in what LinkedIn signs, and not in the header. */
const PREFIX = 'hmacsha256=';
/** Asked for in one request of the list. No page names a largest number. */
const MOST = 50;

/** The actions that concern a comment; `LIKE`, `SHARE`, `SHARE_MENTION` and every unknown one do not. */
const CHANGES: Readonly<Record<string, CommentNotice['change']>> = {
  COMMENT: 'added',
  ADMIN_COMMENT: 'added',
  COMMENT_EDIT: 'edited',
  COMMENT_DELETE: 'removed',
};

/** The time depends on the length alone, not on where the texts differ. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let different = 0;
  for (let i = 0; i < a.length; i += 1) different |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return different === 0;
}

export function verifyNotice(
  headers: Readonly<Record<string, string>>,
  body: Uint8Array,
  secret: string,
): boolean {
  try {
    // Everybody knows the signature an empty secret gives.
    if (typeof secret !== 'string' || secret.trim() === '') return false;
    const sent = Object.entries(headers).filter(([name]) => name.toLowerCase() === HEADER);
    const signature: unknown = sent[0]?.[1];
    // Twice, in two cases of its name: nobody can say which one LinkedIn sent.
    if (sent.length !== 1 || typeof signature !== 'string') return false;
    if (!/^[0-9a-f]{64}$/.test(signature)) return false;
    const signed = concatBytes(utf8ToBytes(PREFIX), body);
    return sameText(signature, bytesToHex(hmac(sha256, utf8ToBytes(secret), signed)));
  } catch {
    return false;
  }
}

/**
 * One entry: the notice; `other` for an action that is a text of another kind; null when it cannot be read.
 * The comment itself is never taken from a notice: it has no time, so the caller asks `comments.one`.
 */
function noticeIn(entry: unknown, postExternalId: string | null): CommentNotice | 'other' | null {
  const action = at(entry, 'action');
  if (typeof action !== 'string' || action === '') return null;
  const change = Object.hasOwn(CHANGES, action) ? CHANGES[action] : undefined;
  if (change === undefined) return 'other';
  const accountExternalId = organizationIdOf(at(entry, 'organizationalEntity'));
  // `generatedActivity` alone: the decorated objects can be missing and name other things.
  const comment = commentOf(at(entry, 'generatedActivity'));
  if (accountExternalId === null || comment === null) return null;
  return { accountExternalId, change, externalId: comment.urn, postExternalId, comment: null };
}

/**
 * The same change twice has the same action, organisation, comment and time. Never told by
 * `notificationId`: different events carry the same one.
 */
function changeKey(entry: unknown, notice: CommentNotice): string {
  const time = at(entry, 'lastModifiedAt');
  const when = typeof time === 'number' || typeof time === 'string' ? `${time}` : '';
  return JSON.stringify([at(entry, 'action'), notice.accountExternalId, notice.externalId, when]);
}

/** The notices of the entries, each change once; `whole` is false when one could not be read. */
function noticesIn(
  entries: readonly unknown[],
  postOf: (entry: unknown) => string | null,
): { notices: CommentNotice[]; whole: boolean } {
  const seen = new Map<string, CommentNotice>();
  let whole = true;
  for (const entry of entries) {
    const notice = noticeIn(entry, postOf(entry));
    if (notice === null) whole = false;
    else if (notice !== 'other') {
      const key = changeKey(entry, notice);
      // The decorated post can be missing in one of the two: the one that names our post counts.
      if ((seen.get(key)?.postExternalId ?? null) === null) seen.set(key, notice);
    }
  }
  return { notices: [...seen.values()], whole };
}

/** The share the decorated post names; `sourcePost` names an `activity`, which is not the id of our post. */
function sharedPost(entry: unknown): string | null {
  const entity = at(entry, 'decoratedSourcePost', 'entity');
  return isPostUrn(entity) ? entity : null;
}

/** null: no notice about comments. An entry of ours that cannot be read is left out. */
export function readNotice(body: Uint8Array): readonly CommentNotice[] | null {
  const json = readJson(body);
  if (at(json, 'type') !== 'ORGANIZATION_SOCIAL_ACTION_NOTIFICATIONS') return null;
  const entries = at(json, 'notifications');
  return Array.isArray(entries) ? noticesIn(entries, sharedPost).notices : [];
}

const PAGE = /^\d{1,9}$/;
/** The row a page of the list begins at; null for a page no reader named. */
export const startOf = (page: string | null): number | null => {
  if (page === null) return 0;
  return PAGE.test(page) ? Number(page) : null;
};

export const notices: NonNullable<CommentWire['notices']> = {
  request({ externalId }, since, page) {
    const start = startOf(page);
    if (start === null) throw new TypeError('a page of notices must be one that a reader named');
    // LinkedIn keeps them 60 days; an older `since` goes as it is.
    return get(['rest', 'organizationalEntityNotifications'], {
      q: value('criteria'),
      actions: list(Object.keys(CHANGES).map(value)),
      organizationalEntity: value(organizationUrn(externalId)),
      timeRange: record([['start', value(`${msOf(since)}`)]]),
      count: value(`${MOST}`),
      start: value(`${start}`),
    });
  },
  read(r, _account, _since, page) {
    const start = startOf(page);
    return readAnswer(r, 'read', [200], (json) => {
      const found = start === null ? null : pageOf(json, start, countOf(json, MOST));
      if (found === null) return null;
      // These rows never name the share. A row that cannot be read spoils the page: nothing else would
      // tell of that comment.
      const { notices: items, whole } = noticesIn(found.items, () => null);
      return whole ? { items, next: found.next === null ? null : `${found.next}` } : null;
    });
  },
};
