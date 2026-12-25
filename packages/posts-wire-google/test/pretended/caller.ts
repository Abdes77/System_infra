// A caller of one target that goes by section 6 of docs/design/part-58.md, "Exactly once", for the
// tests alone: the sender itself is TPO2's. It takes the wire as an argument, has a clock of its own and
// speaks to whatever answers like a pretended network. What it keeps passes through JSON after every
// call, as it would pass through a database.
import {
  type LookAnswer,
  type LookPost,
  NOTHING_PREPARED,
  normalText,
  type PostWire,
  type SendPlan,
  type WireRequest,
  type WireResponse,
} from '@erp/posts';
import type { SmallGoogle } from './google.ts';

const MINUTE = 60_000;
/** An answer later than this counts as none. */
const NO_ANSWER_AFTER = 2 * MINUTE;
/** So long after the end of a try the looks are made. */
const LOOKS = [1, 5, 15, 60].map((minutes) => minutes * MINUTE);
/** So many tries again where nothing was done, and none later than so long after the first try. */
const AGAIN_AT_MOST = 5;
const AGAIN_WITHIN = 6 * 60 * MINUTE;

export interface Kept {
  /** `waiting`: nothing went out. `unsure`: it may have, also while it is still looked for. */
  state: 'waiting' | 'sending' | 'unsure' | 'published' | 'refused';
  /** The beginning of the first try. */
  sentAt: string | null;
  externalId: string | null;
  /** The last list that was read showed a post that may be ours and is not yet public. */
  isWorking: boolean;
  /** The tries again of the sending that is under way, and the instant of its first try. */
  again: { since: string; times: number };
  /** `isRead`: it was answered readably, to the end of the list. */
  looks: { at: string; isRead: boolean }[];
}

/** Whether a post of the list may be the one that was sent. */
export function fits(post: LookPost, plan: SendPlan, sentAt: string): boolean {
  // Without an instant it may be any post of any year.
  if (post.at === null || Date.parse(post.at) < Date.parse(sentAt) - 2 * MINUTE) return false;
  if (plan.linkCode !== null) return post.link?.includes(plan.linkCode) ?? false;
  return post.text !== null && normalText(post.text) === normalText(plan.text);
}

export interface Start {
  /** What is to go out; `now`, `sentAt` and `externalId` are the caller's to fill. */
  plan: SendPlan;
  token: string;
  now: string;
}

export function createCaller(wire: PostWire, network: Pick<SmallGoogle, 'handle'>, start: Start) {
  const { plan, token } = start;
  let now = Date.parse(start.now);
  let kept: Kept = {
    state: 'waiting',
    sentAt: null,
    externalId: null,
    isWorking: false,
    again: { since: start.now, times: 0 },
    looks: [],
  };

  const instant = () => new Date(now).toISOString();
  const planNow = (): SendPlan => ({
    ...plan,
    now: instant(),
    sentAt: kept.sentAt,
    externalId: kept.externalId,
  });

  /** One request and what the wire reads of its answer; null: no answer. */
  function call<T>(r: WireRequest, read: (answer: WireResponse) => T): T | null {
    const [first] = network.handle(r, { now: instant(), token });
    let said: T | null = null;
    if (first !== undefined && first.afterMs <= NO_ANSWER_AFTER) {
      now += first.afterMs;
      said = read(first.response);
    } else if (first !== undefined) {
      now += NO_ANSWER_AFTER;
    }
    kept = JSON.parse(JSON.stringify(kept));
    return said;
  }

  function published(externalId: string | null): void {
    kept.state = 'published';
    kept.externalId = externalId;
  }

  /** One question of a look; null: it was not answered readably. */
  function asked(step: string | null): LookAnswer | null {
    const t = planNow();
    const said = call(wire.look(t, NOTHING_PREPARED, step), (r) =>
      wire.readLook(r, t, NOTHING_PREPARED, step),
    );
    return said?.ok ? said.value : null;
  }

  /** null: not read; else whether nothing of ours stands there or is being worked on. */
  function lookById(): boolean | null {
    const said = asked(null);
    if (said?.state === 'published') published(said.externalId);
    else if (said?.state === 'refused') kept.state = 'refused';
    else if (said?.state !== 'not_yet') return null;
    return false;
  }

  /** The same by the list, which counts only when it was read to its end. */
  function lookInList(sentAt: string): boolean | null {
    const posts: LookPost[] = [];
    let step: string | null = null;
    do {
      const said = asked(step);
      if (said?.state !== 'candidates') return null;
      posts.push(...said.posts);
      step = said.next;
    } while (step !== null);
    const ours = posts.filter((post) => fits(post, plan, sentAt));
    kept.isWorking = ours.some(({ state }) => state === 'working');
    // Of two that fit nobody can say which is ours.
    const [only] = ours;
    if (ours.length === 1 && only !== undefined) {
      if (only.state === 'public') published(only.externalId);
      // By its text alone, what is not public is no find: it can be somebody else's.
      else if (plan.linkCode !== null && only.state === 'working')
        kept.externalId = only.externalId;
      else if (plan.linkCode !== null) kept.state = 'refused';
    }
    return ours.every(({ state }) => state === 'refused');
  }

  /** One look. True: it was read, and it shows nothing that would stand beside a new sending. */
  function look(sentAt: string): boolean {
    const at = instant();
    const isFree = kept.externalId === null ? lookInList(sentAt) : lookById();
    kept.looks.push({ at, isRead: isFree !== null });
    return isFree === true;
  }

  /**
   * The tries of one sending, and the looks where one of them may have made the post. `isAgain`: a sending
   * before this one may have made it too, and nobody knows. Then what this one is told says nothing about
   * that one: the target never ends as refused or as waiting, and each try begins with a look.
   */
  function deliver(isAgain: boolean): void {
    const sentAt = kept.sentAt ?? instant();
    kept.sentAt = sentAt;
    // A person who sends again later has the tries of a sending again; `sentAt` stays.
    kept.again = { since: instant(), times: 0 };
    for (;;) {
      kept.state = 'sending';
      const t = planNow();
      if (wire.prepare(t, NOTHING_PREPARED) !== null) throw new Error('nothing is to be prepared');
      const said = call(wire.publish(t, NOTHING_PREPARED, 'attempt'), (r) =>
        wire.readPublish(r, t, NOTHING_PREPARED),
      );
      if (said?.ok) {
        if (said.value.state === 'published') {
          published(said.value.externalId);
          return;
        }
        kept.externalId = said.value.externalId;
        break;
      }
      const error = said?.error;
      if (error?.class === 'refused') {
        kept.state = isAgain ? 'unsure' : 'refused';
        return;
      }
      // Only these two say that nothing was done.
      if (error?.class !== 'later' && error?.class !== 'sign_in') break;
      const next = now + (error.retryAfterMs ?? MINUTE);
      const { since, times } = kept.again;
      if (times >= AGAIN_AT_MOST || next - Date.parse(since) > AGAIN_WITHIN) {
        kept.state = isAgain ? 'unsure' : 'waiting';
        return;
      }
      now = next;
      kept.again.times += 1;
      if (isAgain) {
        kept.state = 'unsure';
        if (!look(sentAt) || kept.state !== 'unsure') return;
      }
    }
    kept.state = 'unsure';
    const ended = now;
    for (const after of LOOKS) {
      now = Math.max(now, ended + after);
      look(sentAt);
      if (kept.state !== 'unsure') return;
    }
  }

  return {
    send: (): void => deliver(false),
    /** A person presses *send it again*: one more look first. */
    sendAgain(): void {
      if (kept.state !== 'unsure' || kept.sentAt === null) return;
      if (look(kept.sentAt) && kept.state === 'unsure') deliver(true);
    },
    offersSendAgain: (): boolean =>
      kept.state === 'unsure' && kept.externalId === null && !kept.isWorking,
    /** The clock goes on to this instant; it never goes back. */
    passTo(instantThen: string): void {
      now = Math.max(now, Date.parse(instantThen));
    },
    now: instant,
    kept: (): Kept => JSON.parse(JSON.stringify(kept)),
  };
}
