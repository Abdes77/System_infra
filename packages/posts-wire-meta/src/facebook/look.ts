// What stands on the Page: `fb.look.feed` for a post of words or pictures, `fb.look.reel` for a Reel, of
// docs/research/posting-meta.md. What a look says decides whether a post is published a second time: a list
// or a state that cannot be read is `unclear`, never "not there". The parts that Instagram's list of media
// shares stand here too.
//
// For the caller: an error in answer to a look is no move, whatever its class. It refuses the question, not
// the post: `refused` is never the state `refused`, and `not_found` never `draft_gone`.
import type {
  LookAnswer,
  LookPost,
  Prepared,
  SendPlan,
  WireAnswer,
  WireRequest,
  WireResponse,
} from '@erp/posts';
import { accountId, FIELDS } from '../account-of.ts';
import { failed, readAnswer } from '../errors.ts';
import { at, idOf, objectIdOf, pageOf, textOf } from '../read.ts';
import { get } from '../request.ts';
import { metaInstant, msOf } from '../time.ts';
import { askStatus, isAbout, otherIdsIn, reelState } from './reel.ts';

/** Meta's clock and ours differ: a post this much older than the sending can still be ours. */
const BEFORE_MS = 2 * 60_000;

/** The oldest moment a post looked for can have; a TypeError for a time that is none. */
export const sinceOf = (t: SendPlan): number => msOf(t.sentAt ?? t.now) - BEFORE_MS;

/** The signs that end a sentence or a quote, and the brackets that close one. */
const SENTENCE_ENDS = ".,;:!?'…»”’";
const BRACKETS = ')]}';

/** Sign for sign from the end: a pattern takes seconds for a long run of dots, and visitors write here too. */
function withoutEnds(address: string): string {
  const ends = address.includes('(') ? SENTENCE_ENDS : SENTENCE_ENDS + BRACKETS;
  let to = address.length;
  while (to > 0 && ends.includes(address.charAt(to - 1))) to -= 1;
  return address.slice(0, to);
}

/** The addresses that stand in a text, without the signs that end a sentence or a bracket. */
export const addressesIn = (text: string | null): string[] =>
  Array.from((text ?? '').matchAll(/https?:\/\/[^\s<>"]+/gi), ([found]) => withoutEnds(found));

/** The first `https` address that holds the plan's code; null: none, or the plan has no code. */
export function withCode(t: SendPlan, addresses: readonly string[]): string | null {
  const { linkCode } = t;
  if (linkCode === null || linkCode === '') return null;
  return addresses.find((a) => /^https:\/\//i.test(a) && a.includes(linkCode)) ?? null;
}

/** An entry of a list; `post` null: it is there and not public, so it is left out. */
export interface Entry {
  at: string | null;
  post: LookPost | null;
}

/**
 * One page of a list of posts, newest first. An entry that `read` answers with null (it has no readable id)
 * spoils the page: it may be the post that was lost, and "not found" would lead a person to send it again.
 * The list ends with its last page, or where its last entry is older than what is looked for; an entry
 * without a time ends nothing.
 */
export function readList(
  json: unknown,
  t: SendPlan,
  asked: string | null,
  read: (entry: unknown) => Entry | null,
): { posts: LookPost[]; after: string | null } | null {
  const list = pageOf(json, asked);
  if (list === null) return null;
  const posts: LookPost[] = [];
  let last: string | null = null;
  for (const item of list.items) {
    const entry = read(item);
    if (entry === null) return null;
    if (entry.post !== null) posts.push(entry.post);
    last = entry.at;
  }
  const isPast = last !== null && msOf(last) < sinceOf(t);
  return { posts, after: isPast ? null : list.after };
}

/**
 * Whether our app wrote the entry `id` for this Page. Posts of visitors and of Pages that name this one
 * stand in the list too. null: the answer or the plan does not say. A `from` that is missing or cannot be
 * read is never a reason for false.
 */
function isOurs(entry: unknown, id: string, t: SendPlan): boolean | null {
  const app = idOf(at(entry, 'application', 'id'));
  const own = idOf(t.appId);
  const from = idOf(at(entry, 'from', 'id'));
  const isElsewhere = from !== null && from !== accountId(t.account);
  if (app !== null && own !== null) {
    if (app !== own) return false;
    // Our app writes for other customers too, and one of their Pages can name this one.
    return isElsewhere ? null : true;
  }
  // A Page of the new kind may write under another number than its own: the one its post begins with.
  return isElsewhere && from !== id.split('_')[0] ? false : null;
}

/** The address of a post: the one with our code first. It is only read, never opened. */
function linkOf(entry: unknown, text: string | null, t: SendPlan): string | null {
  const attached = at(entry, 'attachments', 'data');
  const all: unknown[] = Array.isArray(attached) ? attached : [];
  const named = (name: string) =>
    all.map((one) => at(one, name)).filter((a) => typeof a === 'string' && /^https?:\/\//i.test(a));
  const whole = named('unshimmed_url') as string[];
  const inText = addressesIn(text);
  const ours = withCode(t, [...whole, ...(named('url') as string[]), ...inText]);
  return textOf(ours ?? whole[0] ?? inText[0]);
}

function entryOf(entry: unknown, t: SendPlan): Entry | null {
  const id = objectIdOf(at(entry, 'id'));
  if (id === null || id === accountId(t.account)) return null;
  const written = metaInstant(at(entry, 'created_time'));
  const isPublished = at(entry, 'is_published');
  // Planned, or made for an ad: nobody sees it on the Page.
  if (isPublished === false || isPublished === 'false') return { at: written, post: null };
  const text = textOf(at(entry, 'message'));
  const post: LookPost = {
    externalId: id,
    state: 'public',
    url: `https://www.facebook.com/${id}`,
    text,
    link: linkOf(entry, text, t),
    at: written,
    ours: isOurs(entry, id, t),
  };
  return { at: written, post };
}

/** `step`: the cursor of the page, as the last answer named it. */
export function lookPost(t: SendPlan, step: string | null): WireRequest {
  // First: with a time that the reader cannot read, no answer would ever say anything.
  sinceOf(t);
  if (step === '') throw new TypeError('no step of a look');
  return get(`/${accountId(t.account)}/feed`, {
    fields: FIELDS.facebook.feed.look,
    limit: 50,
    after: step,
  });
}

/** The posts of one page of the Page's list. An error is no move (see the head of this file). */
export function readLookPost(
  r: WireResponse,
  t: SendPlan,
  step: string | null,
): WireAnswer<LookAnswer> {
  return readAnswer<LookAnswer>(r, (json) => {
    const list = readList(json, t, step, (entry) => entryOf(entry, t));
    return list && { state: 'candidates', posts: list.posts, next: list.after };
  });
}

/** The video of the Reel; once `done` holds none, the one that an earlier answer named. */
const videoOf = (t: SendPlan, done: Prepared): string | null => idOf(done.draftId ?? t.externalId);

export function lookReel(t: SendPlan, done: Prepared, step: string | null): WireRequest {
  const video = videoOf(t, done);
  if (video === null) throw new TypeError('there is no video to look for');
  if (step !== null) throw new TypeError('the look for a Reel has one step');
  return askStatus(accountId(t.account), video);
}

/**
 * The state of the Reel. `not_public` lets the caller finish it again, `draft_gone` and `refused` let it
 * begin anew: `reelState` alone says so, never of a Reel that is on its way to the Page. An error is no move
 * (see the head of this file).
 */
export function readLookReel(
  r: WireResponse,
  t: SendPlan,
  done: Prepared,
  step: string | null,
): WireAnswer<LookAnswer> {
  // `lookReel` asks nothing with another step.
  if (step !== null) return failed('unclear', 'unknown');
  return readAnswer<LookAnswer>(r, (json) => {
    const video = videoOf(t, done);
    if (video === null || !isAbout(json, video)) return null;
    const found = reelState(json);
    switch (found?.state) {
      case 'public': {
        const others = otherIdsIn(json, video, accountId(t.account));
        return { state: 'published', externalId: video, url: null, ...others };
      }
      case 'working':
        return { state: 'not_yet' };
      case 'unseen':
        return { state: found.uploaded ? 'not_public' : 'not_yet' };
      case 'failed':
        return { state: 'refused', code: 'media' };
      case 'upload_failed':
        return { state: 'refused', code: 'upload' };
      case 'gone':
        return { state: 'draft_gone' };
      default:
        return null;
    }
  });
}
