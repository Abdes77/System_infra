// What the caller does when the answer to a sending was lost, as design part 58 section 6 has it. `walk` of
// the posts package stops there and never looks; this goes on from it, look by look. It is a model for the
// tests of this package: the sender itself is built by another track.
import {
  type LookPost,
  normalText,
  type PostWire,
  type SendPlan,
  type WireRequest,
  type WireResponse,
} from '@erp/posts';
import type { Walk } from '../../posts/test/walk/run.ts';
import { instantOf, msOf } from '../src/time.ts';

const MINUTE = 60_000;
/** When it looks, in minutes after the sending. */
export const LOOKS = [1, 5, 15, 60];

/** LinkedIn, as it answers a request at an instant. */
export type Network = (r: WireRequest, now: string) => WireResponse;

export interface Settled {
  /** `unsure`: not found at the last look. The author is asked; nothing is ever sent again by itself. */
  end: 'published' | 'unsure';
  externalId: string | null;
  /** One post fitted at the last whole look and was not public yet: it is probably ours. */
  mayAppear: boolean;
  /** `GET /path?query` of every call after the lost sending, in order. */
  calls: string[];
}

/** The link the post has to carry where it has no code: the one in its field, else none beside the text. */
function hasSameLink(post: LookPost, t: SendPlan): boolean {
  if (t.link !== null) return post.link === t.link.url;
  return post.link === null || t.text.includes(post.link);
}

/** Whether `post` can be the one that was sent. One without a time proves no age and does not count. */
function fits(post: LookPost, t: SendPlan, known: ReadonlySet<string>): boolean {
  const since = msOf(t.sentAt as string) - 2 * MINUTE;
  if (post.state === 'refused' || known.has(post.externalId)) return false;
  if (post.at === null || msOf(post.at) < since) return false;
  if (t.linkCode !== null) return post.link?.includes(t.linkCode) === true;
  return normalText(post.text ?? '') === normalText(t.text) && hasSameLink(post, t);
}

/**
 * Goes on from a walk that ended at a `publish` whose answer was `unclear`. `known`: ids that are already
 * another target's.
 */
export function settle(
  wire: PostWire,
  plan: SendPlan,
  w: Walk,
  network: Network,
  known: ReadonlySet<string> = new Set(),
): Settled {
  if (w.last.ok || w.last.error.class !== 'unclear' || !w.calls.at(-1)?.endsWith(' /rest/posts')) {
    throw new Error('the walk did not end at a lost sending');
  }
  // Written before the sending, so it is the time of the plan.
  const sentAt = plan.now;
  const settled: Settled = { end: 'unsure', externalId: null, mayAppear: false, calls: [] };

  /** Every page of one look, each id once; null when one of them was answered by an error. */
  const pagesAt = (t: SendPlan): LookPost[] | null => {
    const posts = new Map<string, LookPost>();
    let step: string | null = null;
    do {
      const r = wire.look(t, w.done, step);
      if (r.method !== 'GET') throw new Error('a look must not write');
      if (wire.accountOf(r) !== t.account.externalId) throw new Error('not this account');
      const { pathname, search } = new URL(r.url);
      settled.calls.push(`${r.method} ${pathname}${search}`);
      const said = wire.readLook(network(r, t.now), t, w.done, step);
      // An error refuses the question, not the post: no move, and the next look asks again.
      if (!said.ok) return null;
      if (said.value.state !== 'candidates') throw new Error(`not expected: ${said.value.state}`);
      for (const post of said.value.posts) posts.set(post.externalId, post);
      step = said.value.next;
    } while (step !== null);
    return [...posts.values()];
  };

  for (const minutes of LOOKS) {
    const t: SendPlan = { ...plan, sentAt, now: instantOf(msOf(sentAt) + minutes * MINUTE) };
    const posts = pagesAt(t);
    if (posts === null) continue;
    const fitting = posts.filter((post) => fits(post, t, known));
    const [one] = fitting;
    // Of two that fit nobody can say which is ours.
    const isOne = fitting.length === 1 && one !== undefined;
    if (isOne && one.state === 'public') {
      return { ...settled, end: 'published', externalId: one.externalId, mayAppear: false };
    }
    settled.mayAppear = isOne;
  }
  return settled;
}
