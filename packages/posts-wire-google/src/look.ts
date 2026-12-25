// Whether a post stands there, by its id or in the list of its place (docs/research/posting-google.md,
// `### look.one`, `### look.list`, `## States`). Google knows no key against doubling, so what a look says
// decides whether a person is offered to send again: whatever cannot be read is `unclear`, never "not
// found". An error in answer to a look refuses the question, not the post, and is handed on as it is.
import type {
  LookAnswer,
  LookPost,
  Prepared,
  SendPlan,
  WireAccount,
  WireAnswer,
  WireRequest,
  WireResponse,
} from '@erp/posts';
import { POSTS_HOST } from './constants.ts';
import { readAnswer } from './errors.ts';
import { placePath, postOf, standing } from './post.ts';
import { at, pageToken, placeName, textOf, webAddress } from './read.ts';
import { get } from './request.ts';
import { googleInstant } from './time.ts';

/** The most Google gives in one page. */
const POSTS_A_PAGE = 100;

/**
 * The path of a post of this place, below the account the channel has now: the one in the post's name is
 * that of the day it was made, and a place can move.
 */
export function postPath(account: WireAccount, externalId: string): string {
  const place = placePath(account);
  const named = postOf({ name: externalId }, account);
  if (named === null) throw new TypeError('not a post of this place');
  return `${place}/localPosts/${named.post}`;
}

/** By id once it is known, and `step` has no part in it then; else one page of the list of the place. */
export function look(t: SendPlan, _done: Prepared, step: string | null): WireRequest {
  if (t.externalId !== null) return get(POSTS_HOST, postPath(t.account, t.externalId), {});
  // An empty or missing token would ask for the first page again.
  if (pageToken(step, null) !== step) throw new TypeError('not a step of the list of posts');
  return get(POSTS_HOST, `${placePath(t.account)}/localPosts`, {
    pageSize: POSTS_A_PAGE,
    pageToken: step,
  });
}

function askedFor(json: unknown, t: SendPlan): LookAnswer | null {
  const asked = postOf({ name: t.externalId }, t.account);
  const found = postOf(json, t.account);
  if (asked === null || found === null || found.post !== asked.post) return null;
  switch (standing(found.state)) {
    case 'public':
      return { state: 'published', externalId: found.id, url: found.url };
    case 'working':
      return { state: 'not_yet' };
    case 'refused':
      return { state: 'refused', code: 'rejected' };
    default:
      return null;
  }
}

/** Whether `link` holds `code` as a whole: no letter or digit stands directly before or behind it. */
function holdsWhole(link: string, code: string): boolean {
  const literal = code.replace(/[$()*+.?[\\\]^{|}]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}])${literal}(?![\\p{L}\\p{N}])`, 'u').test(link);
}

/**
 * The address that holds our code as a whole; else one that holds it at all; else the first one there is.
 * An offer has its own in another member.
 */
function linkOf(entry: unknown, code: unknown): string | null {
  const links = [
    webAddress(at(entry, 'callToAction', 'url')),
    webAddress(at(entry, 'offer', 'redeemOnlineUrl')),
  ].filter((link) => link !== null);
  // A reader never throws: a code that is no text is none, and a pattern is made only of one that stands
  // in an address, so it is never longer than that.
  const holding = typeof code === 'string' ? links.filter((link) => link.includes(code)) : [];
  const whole = holding.find((link) => holdsWhole(link, code as string));
  return whole ?? holding[0] ?? links[0] ?? null;
}

/** An entry of the list; null: it cannot be read, and may be the post that is looked for. */
function candidateOf(entry: unknown, t: SendPlan): LookPost | null {
  const post = postOf(entry, t.account);
  const summary = at(entry, 'summary');
  if (post === null || (summary !== undefined && typeof summary !== 'string')) return null;
  return {
    externalId: post.id,
    // An unknown state never counts as published, and never hides the other posts of the page.
    state: standing(post.state) ?? 'working',
    url: post.url,
    // A picture without words has no summary; with null it would never be found again.
    text: textOf(summary) ?? '',
    link: linkOf(entry, t.linkCode),
    at: googleInstant(at(entry, 'createTime')),
    // Google does not say which app wrote a post.
    ours: null,
  };
}

/**
 * One page of the list. A page without the member `localPosts` proves nothing (question `list_empty`). No
 * page of Google names the order of the list (question `look_order`), so `next` is there as long as Google
 * names a token, however old the posts are.
 */
function candidatesOf(json: unknown, t: SendPlan, step: string | null): LookAnswer | null {
  const list = at(json, 'localPosts');
  const next = pageToken(at(json, 'nextPageToken'), step);
  if (!Array.isArray(list) || next === undefined) return null;
  const posts: LookPost[] = [];
  for (const entry of list) {
    const post = candidateOf(entry, t);
    if (post === null) return null;
    posts.push(post);
  }
  return { state: 'candidates', posts, next };
}

export function readLook(
  r: WireResponse,
  t: SendPlan,
  _done: Prepared,
  step: string | null,
): WireAnswer<LookAnswer> {
  return readAnswer(r, (json) => {
    // Without the place no answer can be held against it: an empty list would read as "not found".
    if (placeName(at(t, 'account', 'externalId')) === null) return null;
    return t.externalId === null ? candidatesOf(json, t, step) : askedFor(json, t);
  });
}
