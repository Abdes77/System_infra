// @vitest-environment node
// The caller that TPO2 will be, in short: it keeps every line of docs/DECISIONS.md that begins or goes on
// with "for TPO2", and sends through the two wires against the small Graph (`graph/`), with every fault at
// every call. Nothing may be made twice, or be taken for ours that is not. Its own care hides faults of the
// wire, so the tests hold what the wire answered too, not only how it ended.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { NOTHING_PREPARED } from '../../posts/src/limits.ts';
import type { PostForm } from '../../posts/src/rules.ts';
import type { FaultKind } from '../../posts/src/stand-in/index.ts';
import { DAY, HOUR, KINDS, SECOND, UNREADABLE } from '../../posts/src/stand-in/sending.ts';
import { normalText } from '../../posts/src/text.ts';
import type {
  LookAnswer,
  LookPost,
  Prepared,
  PublishAnswer,
  SendPlan,
  WireAnswer,
  WireRequest,
  WireResponse,
  WireWait,
} from '../../posts/src/wire.ts';
import { json } from '../../posts/test/walk/run.ts';
import { mediaOf } from './graph/files.ts';
import type { GraphOptions } from './graph/graph.ts';
import { ACCOUNT, APP, FORMS, PAGE, planOf, stageOf, TOKEN, WIRES } from './graph/stage.ts';
import { spoken } from './lost.ts';

const NETWORKS = ['facebook', 'instagram'] as const;
type Network = (typeof NETWORKS)[number];
const MINUTE = 60 * SECOND;
/** When it looks, in minutes after a sending without a known end; a look of several steps is one look. */
const LOOKS = [1, 5, 15, 60];
/** Two looks that say `not_public` lie at least so far apart before the second step is done again. */
const APART = 5 * MINUTE;
/** What is repeated while preparing, all together, and how often the day's limit is asked again. */
const MOST_REPEATS = 5;
const MOST_QUOTAS = 24;
/** The list of Instagram, asked for once more before anything is made anew. */
const LIST = 'media';

// ---------- the caller ----------

type End = 'found' | 'refused' | 'held' | 'unsure';
/** All that outlives a call, as the database would hold it: plain JSON. */
interface Kept {
  state: 'preparing' | 'sending' | 'looking' | 'ended';
  end: End | null;
  /** The post that was found; null beside `found`: public for certain, and Meta did not name it. */
  id: string | null;
  /** What the person is shown as perhaps ours. It is neither changed nor deleted. */
  suggested: string[];
  done: Prepared;
  sentAt: string | null;
  externalId: string | null;
  /** A publishing went out whose end is not known. */
  isOpen: boolean;
  attempt: number;
  repeats: number;
  quotas: number;
  /** In a row. */
  waits: number;
  /** The next call comes no earlier. */
  due: number;
  /** Looks: `since` when, which one, and what this one has read so far. */
  since: number;
  looks: number;
  why: 'look' | 'gone' | 'again';
  step: string | null;
  posts: LookPost[];
  isPublic: boolean;
  /** The first look that said `not_public`, with nothing else said since. */
  quiet: number | null;
}
type Way = 'prepare' | 'publish' | 'look';
interface Met {
  way: Way;
  call: string;
  at: number;
  done: Prepared;
  sentAt: string | null;
  /** The answer as the wire read it; null: there was none, or nobody lived to read it. */
  said: WireAnswer<Prepared | WireWait | PublishAnswer | LookAnswer> | null;
}
class Killed extends Error {}

/** The post looked for, as TPO10S08c says it: public, not from before, and with our link or our words. */
function fits(post: LookPost, t: SendPlan): boolean {
  if (post.state !== 'public' || post.at === null || t.sentAt === null) return false;
  if (Date.parse(post.at) < Date.parse(t.sentAt) - 2 * MINUTE) return false;
  if (t.linkCode !== null) return (post.link ?? '').split(/[^\w-]/).includes(t.linkCode);
  const text = normalText(t.text);
  return normalText(post.text ?? '') === text && (text !== '' || post.ours === true);
}

class Caller {
  readonly network: Network;
  readonly #base: SendPlan;
  readonly #isReel: boolean;
  readonly graph: ReturnType<typeof stageOf>['network'];
  now: number;
  /** Between two calls that follow each other. */
  gap = SECOND;
  /** The process dies when this call is out, and another one goes on three minutes later. */
  kill = 0;
  /** Shown every call before it goes out. */
  before: (met: Met) => void = () => {};
  readonly met: Met[] = [];
  #kept: string;

  constructor(network: Network, form: PostForm, options: Partial<GraphOptions> = {}) {
    this.network = network;
    this.#base = planOf(network, form);
    this.#isReel = network === 'facebook' && form === 'video';
    this.graph = stageOf(network, options).network;
    this.now = Date.parse(this.#base.now);
    this.#kept = JSON.stringify({
      state: 'preparing',
      end: null,
      id: null,
      suggested: [],
      done: NOTHING_PREPARED,
      sentAt: null,
      externalId: null,
      isOpen: false,
      attempt: 1,
      repeats: 0,
      quotas: 0,
      waits: 0,
      due: 0,
      since: 0,
      looks: 0,
      why: 'look',
      step: null,
      posts: [],
      isPublic: false,
      quiet: null,
    } satisfies Kept);
  }

  with(more: Partial<SendPlan>): this {
    Object.assign(this.#base, more);
    return this;
  }
  get kept(): Kept {
    return JSON.parse(this.#kept) as Kept;
  }
  #keep(k: Kept, more: Partial<Kept> = {}): this {
    this.#kept = JSON.stringify(Object.assign(k, more));
    return this;
  }
  #plan({ sentAt, externalId }: Kept): SendPlan {
    return { ...this.#base, now: new Date(this.now).toISOString(), sentAt, externalId };
  }

  run(until: (k: Kept) => boolean = () => false): this {
    for (let n = 0; this.kept.state !== 'ended' && !until(this.kept); n += 1) {
      if (n === 1_000) throw new Error('the caller comes to no end');
      this.#step();
    }
    return this;
  }
  /** *Send it again*, pressed by a person: a look first. */
  again(): this {
    const k = this.kept;
    if (k.end !== 'unsure') throw new Error(`nothing to send again: ${k.end}`);
    const fresh = { repeats: 0, quotas: 0, waits: 0, due: 0, attempt: k.attempt + 1 };
    this.#keep(k, { ...fresh, state: 'looking', end: null, why: 'again', step: null, posts: [] });
    return this.run();
  }

  /** One call at the most, from what is kept alone. */
  #step(): void {
    const k = this.kept;
    this.now = k.due > this.now ? k.due : this.now + this.gap;
    try {
      if (k.state === 'preparing') this.#prepare(k);
      else if (k.state === 'looking') this.#look(k);
      // The claim is old, and nobody wrote down what came back.
      else this.#unsure(k, 'unsure');
    } catch (error) {
      if (!(error instanceof Killed)) throw error;
      this.now += 3 * MINUTE;
    }
  }

  /** What the sender checks, the network, and the answers as the wire reads them; null: there was none. */
  #ask<T extends Prepared | WireWait | PublishAnswer | LookAnswer>(
    way: Way,
    k: Kept,
    r: WireRequest,
    read: (r: WireResponse) => WireAnswer<T>,
  ): WireAnswer<T> | null {
    const wire = WIRES[this.network];
    const { host } = new URL(r.url);
    const isMine =
      r.uploadOf === undefined
        ? wire.hosts.includes(host) && wire.accountOf(r) === this.#base.account.externalId
        : wire.uploadHosts.includes(host) && k.done.addresses[r.uploadOf] === r.url;
    if (!isMine) throw new Error(`a request the sender would not let out: ${spoken(r)}`);
    const { done, sentAt } = k;
    const met: Met = { way, call: spoken(r), at: this.now, done, sentAt, said: null };
    this.before(met);
    this.met.push(met);
    const answers = this.graph.handle(r, { now: new Date(this.now).toISOString(), token: TOKEN });
    if (this.met.length === this.kill) throw new Killed();
    const said = answers.map(({ response }) => read(response));
    if (JSON.stringify(said[0]) !== JSON.stringify(said.at(-1))) throw new Error('read two ways');
    this.now += answers[0]?.afterMs ?? 0;
    met.said = said[0] ?? null;
    return said[0] ?? null;
  }

  // ---------- before the publishing, the first or a second one ----------

  #prepare(k: Kept): this {
    const wire = WIRES[this.network];
    const { keptUntil } = k.done;
    const isPast = keptUntil !== null && this.now >= Date.parse(keptUntil);
    // A container that may be public already is asked, never dropped for its age.
    if (isPast && (this.network === 'facebook' || k.sentAt === null)) {
      return this.#repeat(Object.assign(k, { done: NOTHING_PREPARED, waits: 0 }), SECOND);
    }
    const t = this.#plan(k);
    const r = wire.prepare(t, k.done);
    if (r === null) return this.#publish(k);
    const said = this.#ask('prepare', k, r, (x) => wire.readPrepare(x, t, k.done));
    if (said?.ok && said.value.kind === 'prepared') {
      return this.#keep(k, { done: said.value, waits: 0 });
    }
    if (said?.ok) return this.#wait(k, said.value as WireWait);
    // An upload without an answer goes on after a minute at the earliest.
    const none = { class: 'unclear', code: 'none', retryAfterMs: r.uploadOf ? MINUTE : null };
    const { class: what, code, retryAfterMs } = said?.error ?? none;
    if (code === 'already_public') return this.#unsure(k, 'unsure');
    if (what === 'refused') return this.#stop(k, 'refused');
    if (what === 'sign_in') return this.#stop(k, 'held');
    if (what === 'not_found') return this.#gone(k);
    if (what === 'later') return this.#later(k, code, retryAfterMs);
    return this.#repeat(k, retryAfterMs ?? MINUTE);
  }

  #wait(k: Kept, { ms, most }: WireWait): this {
    k.waits += 1;
    if (k.waits <= most) return this.#keep(k, { due: this.now + ms });
    if (k.sentAt !== null) return this.#unsure(k, 'held');
    // A container that is nearly finished is kept; an upload that never gets whole is not.
    if (this.network === 'instagram') return this.#keep(k, { due: this.now + 15 * MINUTE });
    return this.#anew(k);
  }
  #later(k: Kept, code: string, ms: number | null): this {
    if (code !== 'quota') return this.#repeat(k, ms ?? MINUTE);
    k.quotas += 1;
    if (k.quotas > MOST_QUOTAS) return this.#stop(k, 'held');
    return this.#keep(k, { state: 'preparing', due: this.now + HOUR });
  }
  #repeat(k: Kept, ms: number): this {
    k.repeats += 1;
    if (k.repeats > MOST_REPEATS) return this.#stop(k, 'held');
    return this.#keep(k, { state: 'preparing', due: this.now + ms });
  }
  /** Nothing went out yet: `end`. Else what went out is looked for. */
  #stop(k: Kept, end: End): this {
    if (k.sentAt !== null) return this.#unsure(k, end);
    return this.#keep(k, { state: 'ended', end });
  }
  /** Meta says that the draft is gone. */
  #gone(k: Kept): this {
    if (k.sentAt === null || this.#isReel) return this.#anew(k);
    this.#unsure(k, 'unsure');
    return this.#keep(k, { why: 'gone', step: LIST, due: 0 });
  }
  #anew(k: Kept): this {
    const nothing = { done: NOTHING_PREPARED, externalId: null, isOpen: false, waits: 0 };
    return this.#repeat(Object.assign(k, nothing), SECOND);
  }

  // ---------- the publishing ----------

  #publish(k: Kept): this {
    const wire = WIRES[this.network];
    const isSecond = k.isOpen;
    k.sentAt ??= new Date(this.now).toISOString();
    const t = this.#plan(k);
    const r = wire.publish(t, k.done, `attempt-${k.attempt}`);
    // Written down before it goes out.
    this.#keep(k, { state: 'sending', isOpen: true, since: this.now });
    const said = this.#ask('publish', k, r, (x) => wire.readPublish(x, t, k.done));
    if (said?.ok) {
      const { state, externalId } = said.value;
      if (state === 'published')
        return this.#keep(k, { state: 'ended', end: 'found', id: externalId });
      return this.#unsure(Object.assign(k, { externalId }), 'unsure');
    }
    const { class: what, code, retryAfterMs } = said?.error ?? { class: 'unclear' as const };
    // It speaks of this one alone: of an earlier one nothing is known still.
    if (isSecond || what === 'unclear' || what === 'not_found') return this.#unsure(k, 'unsure');
    k.isOpen = false;
    if (what === 'later') return this.#later(k, code ?? '', retryAfterMs ?? null);
    return this.#keep(k, { state: 'ended', end: what === 'refused' ? 'refused' : 'held' });
  }

  // ---------- the looks ----------

  /** Looked for at 1, 5, 15 and 60 minutes. `end`: what it is where Meta could not even be asked. */
  #unsure(k: Kept, end: End): this {
    const nothing = this.#isReel && k.done.draftId === null && k.externalId === null;
    if (nothing) return this.#keep(k, { state: 'ended', end });
    const since = k.state === 'sending' ? k.since : this.now;
    k.sentAt ??= new Date(this.now).toISOString();
    const look = { why: 'look', step: null, posts: [], looks: 0, quiet: null } as const;
    const due = since + (LOOKS[0] as number) * MINUTE;
    return this.#keep(k, {
      ...look,
      posts: [],
      state: 'looking',
      isOpen: true,
      waits: 0,
      since,
      due,
    });
  }
  get #isLast(): boolean {
    return this.kept.looks === LOOKS.length - 1;
  }
  #next(k: Kept): this {
    k.looks += 1;
    const minutes = LOOKS[k.looks];
    if (minutes !== undefined) {
      const due = k.since + minutes * MINUTE;
      return this.#keep(k, { why: 'look', step: null, posts: [], due });
    }
    return this.#keep(k, { state: 'ended', end: k.isPublic ? 'found' : 'unsure' });
  }

  #look(k: Kept): this {
    const wire = WIRES[this.network];
    const t = this.#plan(k);
    const r = wire.look(t, k.done, k.step);
    const said = this.#ask('look', k, r, (x) => wire.readLook(x, t, k.done, k.step));
    if (!said?.ok) {
      // No move, whatever the class. What a person asked for does not go out before a look was read.
      if (k.why === 'again') return this.#keep(k, { state: 'ended', end: 'unsure' });
      return this.#next(k);
    }
    const { value } = said;
    // Once it is public, only its id is asked for.
    const isOfList = value.state === 'more' || value.state === 'candidates';
    if (k.isPublic && !isOfList && value.state !== 'published') return this.#next(k);
    switch (value.state) {
      case 'more':
        return this.#keep(k, { step: value.step, isPublic: k.isPublic || value.isPublic });
      case 'candidates':
        k.posts.push(...value.posts);
        return value.next === null ? this.#listed(k, t) : this.#keep(k, { step: value.next });
      case 'published':
        return this.#keep(k, { state: 'ended', end: 'found', id: value.externalId });
      case 'refused':
        return this.#keep(k, { state: 'ended', end: 'refused' });
      case 'draft_gone':
        if (this.#isReel) return this.#anew(k);
        return this.#keep(k, { why: 'gone', step: LIST, posts: [] });
      case 'not_yet':
        if (k.why === 'again') return this.#keep(k, { state: 'ended', end: 'unsure' });
        k.quiet = null;
        return this.#next(k);
      case 'not_public':
        if (k.why === 'again') return this.#keep(k, { state: 'preparing', waits: 0 });
        if (k.quiet !== null && this.now - k.quiet >= APART && k.repeats < MOST_REPEATS) {
          return this.#keep(k, { state: 'preparing', waits: 0, repeats: k.repeats + 1 });
        }
        k.quiet ??= this.now;
        return this.#next(k);
    }
  }

  /** A list was read to its end. */
  #listed(k: Kept, t: SendPlan): this {
    const all = k.posts.filter((one) => fits(one, t) && one.ours !== false);
    const ids = all.map(({ externalId }) => externalId);
    const ours = all.filter((one) => one.ours === true).map(({ externalId }) => externalId);
    const isNew = ids.some((id) => !k.suggested.includes(id));
    if (k.isPublic) {
      if (k.why === 'again') return this.#unsure(k, 'unsure');
      if (!this.#isLast) return this.#next(k);
      return this.#keep(k, {
        state: 'ended',
        end: 'found',
        id: ids.length === 1 ? (ids[0] ?? null) : null,
      });
    }
    if (ours.length === 1) {
      return this.#keep(k, { state: 'ended', end: 'found', id: ours[0] ?? null, suggested: [] });
    }
    k.suggested = ours.length > 0 || (k.why === 'gone' && ids.length > 1) ? [] : ids;
    if (k.why === 'gone') {
      if (ids.length === 0) return this.#anew(k);
      return this.#keep(k, { state: 'ended', end: 'unsure' });
    }
    if (k.why === 'look') return this.#next(k);
    // Sent again only past what the person was shown before.
    if (ours.length > 0 || isNew) return this.#keep(k, { state: 'ended', end: 'unsure' });
    return this.#keep(k, { state: 'preparing', waits: 0 });
  }
}

// ---------- helpers ----------

const start = (network: Network, form: PostForm, options: Partial<GraphOptions> = {}) =>
  new Caller(network, form, options);
/** Everything public on every account a day later, when whatever was late has come. */
const there = (c: Caller) => c.graph.standing(new Date(c.now + DAY).toISOString());
const publishings = (c: Caller) => c.met.filter(({ way }) => way === 'publish').length;
const calls = (c: Caller, part: string) => c.met.filter(({ call }) => call.includes(part));
const classOf = (met: Met | undefined) => {
  if (!met?.said) return 'no answer';
  if (!met.said.ok) return `${met.said.error.class}, ${met.said.error.code}`;
  const { value } = met.said;
  return 'kind' in value ? value.kind : value.state;
};
/** What the wire said of the calls of a kind, in a row. */
const saidOf = (c: Caller, way: Way) => c.met.filter((one) => one.way === way).map(classOf);

const EACH_FORM = NETWORKS.flatMap((network) => FORMS[network].map((form) => ({ network, form })));
/** Those with something unseen that can be asked for its state. */
const hasDraft = (one: { network: Network; form: PostForm }) =>
  one.network === 'instagram' || one.form === 'video';
const EACH_DRAFT = EACH_FORM.filter(hasDraft);

// ---------- every fault at every call ----------

/** `lost`: nobody lived to read the answer to that very call. */
type Place = Way | `${Way}, lost`;
type Ends = Readonly<Partial<Record<Place, End>>>;
/**
 * How it ends, by the call the fault meets; not named: found. A post on a Page has nothing unseen to ask:
 * where it may be that nothing went out, a person decides. A draft is whole still, and goes out again.
 */
const ENDS: Readonly<Record<FaultKind, { post: Ends; draft: Ends }>> = {
  lost_before: { post: { publish: 'unsure', 'publish, lost': 'unsure' }, draft: {} },
  lost_after: { post: {}, draft: {} },
  acts_late: { post: {}, draft: {} },
  late: { post: {}, draft: {} },
  twice: { post: {}, draft: {} },
  rate: { post: { 'publish, lost': 'unsure' }, draft: {} },
  sign_in: {
    post: { prepare: 'held', publish: 'held', 'publish, lost': 'unsure' },
    draft: { prepare: 'held', publish: 'held' },
  },
  server_before: { post: { publish: 'unsure', 'publish, lost': 'unsure' }, draft: {} },
  server_after: { post: {}, draft: {} },
  unreadable_after: { post: {}, draft: {} },
};
const EACH_FAULT = EACH_FORM.flatMap((one) => [
  ...KINDS.map((kind) => ({ ...one, kind, ms: undefined, fault: `${kind}` })),
  { ...one, kind: 'acts_late' as const, ms: 5.5 * MINUTE, fault: 'acts_late after 5.5 minutes' },
]).map((one) => {
  const isDraft = hasDraft(one);
  const ends = ENDS[one.kind][isDraft ? 'draft' : 'post'];
  const words = Object.entries(ends).map(([place, end]) => `${end} at ${place}`);
  return { ...one, isDraft, ends, name: ['found', ...words].join('; ') };
});

/** Judged by what stands there, on every account: the end the test names, and never two. */
function judge(c: Caller, end: End, what = '', hasId = true): void {
  const { end: is, id } = c.kept;
  const posts = there(c);
  const own = c.network === 'facebook' ? PAGE : ACCOUNT;
  expect(new Set([own, ...posts.map(({ account }) => account)]), what).toEqual(new Set([own]));
  const many = end === 'found' ? 1 : 0;
  expect({ end: is, posts: posts.length }, what).toEqual({ end, posts: many });
  expect(id, what).toBe(hasId ? (posts[0]?.id ?? null) : null);
}

describe('every fault at every call, and a death after every call', () => {
  it.each(EACH_FAULT)('$network, $form, $fault: $name', (one) => {
    const { network, form, kind, ms, isDraft, ends } = one;
    let histories = 0;
    for (const secondPublish of isDraft ? (['same', 'refused', 'doubles'] as const) : [undefined]) {
      for (const listedAfterMs of [0, 2 * MINUTE]) {
        for (let kill = 0, most = 1; kill <= most; kill += 1) {
          for (let fault = 1; ; fault += 1) {
            const c = start(network, form, {
              listedAfterMs,
              ...(secondPublish && { secondPublish }),
            });
            c.kill = kill;
            c.graph.fault({ kind, skip: fault - 1, ...(ms && { ms }) });
            c.run();
            most = Math.max(most, c.met.length);
            const met = c.met[fault - 1];
            if (met === undefined) break;
            histories += 1;
            const place: Place = fault === kill ? `${met.way}, lost` : met.way;
            const what = `${secondPublish}, ${listedAfterMs} ms, dies at ${kill}, fault at ${fault}`;
            // Public for certain, and the list was not to be read at the last look.
            const sent = c.met.find(({ way }) => way === 'publish')?.at ?? met.at;
            const isLast = network === 'instagram' && met.at - sent >= HOUR;
            const hasId = !isLast || place !== 'look' || kind === 'late' || kind === 'twice';
            judge(c, ends[place] ?? 'found', what, hasId);
          }
        }
      }
    }
    expect(histories).toBeGreaterThanOrEqual(isDraft ? 100 : 8);
  });
});

describe('several faults in one history, and a person who sends again', () => {
  const kinds = fc.record({
    kind: fc.constantFrom(...KINDS),
    op: fc.constantFrom(undefined, 'prepare' as const, 'publish' as const, 'look' as const),
    skip: fc.nat(8),
    times: fc.integer({ min: 1, max: 5 }),
    // Never later than a second publishing can go out: two looks lie 5 minutes apart, the first after one.
    // A first one that acts behind the second is seen by nobody, and doubles where Meta takes both.
    ms: fc.constantFrom(30, 90, 330),
  });
  const histories = fc.record({
    faults: fc.array(kinds, { minLength: 2, maxLength: 5 }),
    kill: fc.nat(20),
    secondPublish: fc.constantFrom('same' as const, 'refused' as const, 'doubles' as const),
    listedAfterMs: fc.constantFrom(0, 2 * MINUTE, 20 * MINUTE),
    presses: fc.nat(2),
  });
  it.each(EACH_DRAFT)('$network, $form: never two, and no end beside the truth', async (one) => {
    const check = fc.property(histories, ({ faults, kill, presses, ...options }) => {
      const c = start(one.network, one.form, options);
      c.kill = kill;
      for (const { op, ms, ...fault } of faults) {
        c.graph.fault({ ...fault, ms: ms * SECOND, ...(op && { op }) });
      }
      c.run();
      for (let n = 0; n < presses && c.kept.end === 'unsure'; n += 1) c.again();
      const { end, id } = c.kept;
      const ids = there(c).map((post) => post.id);
      expect(ids.length).toBeLessThanOrEqual(1);
      if (end === 'found') expect(ids).toEqual([id ?? ids[0]]);
      if (end === 'refused' || end === 'held') expect(ids).toEqual([]);
    });
    await fc.assert(check, { seed: 14, numRuns: 300 });
  });
});

// ---------- by hand ----------

/** Runs `act` once, before the first call that fits. */
function once(c: Caller, fits: (met: Met) => boolean, act: (met: Met) => void): Caller {
  let isDone = false;
  c.before = (met) => {
    if (isDone || !fits(met)) return;
    isDone = true;
    act(met);
  };
  return c;
}
/** The call that is about to go out gets this answer; with `acts` Meta does what it asks all the same. */
const tellNext = (c: Caller, answer: WireResponse, acts = false) =>
  c.graph.tell(c.graph.requests + 1, answer, acts);
const errorSaid = (status: number, code: number, error_subcode?: number) =>
  json(status, {
    error: { message: 'Text', type: 'OAuthException', code, error_subcode, fbtrace_id: 'AbC' },
  });
const isState = ({ call }: Met) => /fields=status/.test(call);
const isAgain = (met: Met) => met.way === 'prepare' && met.sentAt !== null;
/** So many videos were begun, or containers made, without the three pictures of a row. */
const begun = (c: Caller, form: PostForm) => {
  const all = calls(c, 'POST').filter(({ call }) => /\/media$|, start$/.test(call)).length;
  return form === 'pictures' ? all - 3 : all;
};
/** Nobody can look at the four times after the publishing, so the end is unsure. */
function unread(c: Caller): Caller {
  c.run((k) => k.state === 'looking');
  c.graph.fault({ kind: 'server_before', op: 'look', times: LOOKS.length });
  c.run();
  expect(c.kept.end).toBe('unsure');
  expect(saidOf(c, 'look').slice(-LOOKS.length)).toEqual(LOOKS.map(() => 'unclear, unknown'));
  return c;
}
const sentOf = (c: Caller) => c.met.find(({ way }) => way === 'publish')?.at ?? Number.NaN;

describe.each(EACH_DRAFT)('$network, $form: what Meta does late', ({ network, form }) => {
  const isReel = network === 'facebook';
  /** The state is asked although a `ready` is kept, says public, and nothing goes out. */
  function heldBack(c: Caller, look: number) {
    judge(c, 'found');
    const at = c.met.findIndex((met) => met.at === look);
    expect(classOf(c.met[at])).toBe('not_public');
    const next = c.met[at + 1];
    expect(next).toMatchObject({ way: 'prepare', at: look + 2 * SECOND });
    expect(next && isState(next)).toBe(true);
    expect(next?.done.values.ready).toEqual(expect.any(String));
    const said = c.met.slice(at + 1).filter(({ way }) => way === 'prepare');
    expect(said.map(classOf)).toEqual([
      ...(isReel ? ['unclear, unknown'] : []),
      'unclear, already_public',
    ]);
    expect(publishings(c)).toBe(1);
  }

  it('the first publishing acts a second after the look of minute 15', () => {
    const c = start(network, form, { secondPublish: 'doubles' });
    c.gap = 2 * SECOND;
    c.graph.fault({ kind: 'acts_late', op: 'publish', ms: 15 * MINUTE + SECOND });
    c.run();
    heldBack(c, sentOf(c) + 15 * MINUTE);
  });

  it('a person sends again, and the first one acts a second after the look before it', () => {
    const c = start(network, form, { secondPublish: 'doubles' });
    c.gap = 2 * SECOND;
    c.graph.fault({ kind: 'acts_late', op: 'publish', ms: 70 * MINUTE + SECOND });
    unread(c);
    const look = sentOf(c) + 70 * MINUTE;
    c.now = look - c.gap;
    c.again();
    heldBack(c, look);
  });

  it('it acts between the last question and the second publishing, which is refused', () => {
    // When the second one goes out, where the first never does.
    const other = start(network, form);
    other.gap = 2 * SECOND;
    other.graph.fault({ kind: 'lost_before', op: 'publish' });
    const [first, second] = other.run().met.filter(({ way }) => way === 'publish');
    const ms = (second?.at ?? 0) - (first?.at ?? 0) - SECOND;
    const c = start(network, form, { secondPublish: 'refused' });
    c.gap = 2 * SECOND;
    c.graph.fault({ kind: 'acts_late', op: 'publish', ms });
    c.run();
    expect(saidOf(c, 'publish')).toEqual(['no answer', 'unclear, unknown']);
    expect(begun(c, form)).toBe(1);
    expect(c.met.at(-1)?.way).toBe('look');
    judge(c, 'found');
  });

  const questions = isReel ? ['fields=status'] : ['fields=status', 'content_publishing_limit'];
  const refusals = questions.flatMap((part) => [
    { part, status: 400, code: 100 },
    { part, status: 403, code: 200 },
  ]);
  it.each(refusals)('$code to $part before the second publishing', ({ part, status, code }) => {
    const c = start(network, form);
    c.graph.fault({ kind: 'lost_before', op: 'publish' });
    let refused: Met | null = null;
    once(
      c,
      (met) => isAgain(met) && met.call.includes(part),
      (met) => {
        refused = met;
        tellNext(c, errorSaid(status, code));
      },
    ).run();
    expect(classOf(refused ?? undefined)).toMatch(/^unclear, /);
    expect(publishings(c)).toBe(2);
    expect(begun(c, form)).toBe(1);
    judge(c, 'found');
  });

  it('it is public before the caller has sent anything', () => {
    const wire = WIRES[network];
    const last = start(network, form).run().met.findLastIndex(isStateBefore);
    const c = start(network, form);
    c.before = ({ at, done }) => {
      if (c.met.length !== last) return;
      const now = new Date(at).toISOString();
      const ready = { ...done, values: { ...done.values, ready: now } };
      const r = wire.publish(planOf(network, form, { now, sentAt: now }), ready, 'another');
      c.graph.handle(r, { now, token: TOKEN });
    };
    c.run();
    expect(saidOf(c, 'prepare').at(-1)).toBe('unclear, already_public');
    expect(publishings(c)).toBe(0);
    judge(c, 'found');
  });
});
/** The last question for the state before the first publishing. */
function isStateBefore(met: Met): boolean {
  return met.way === 'prepare' && isState(met);
}

/** The state of a Reel with its upload complete. */
const reelSays = (video: string, processing: string, publishing: string | undefined) =>
  json(200, {
    id: '80001',
    status: {
      video_status: video,
      uploading_phase: { status: 'complete' },
      processing_phase: { status: processing },
      publishing_phase: { status: publishing },
    },
  });

describe('a Reel at Facebook', () => {
  it('for 90 seconds after a late finish Meta says only that it works on the file', () => {
    const c = start('facebook', 'video', { secondPublish: 'doubles', quietMs: 90 * SECOND });
    c.gap = 2 * SECOND;
    c.graph.fault({ kind: 'acts_late', op: 'publish', ms: 15 * MINUTE + SECOND });
    c.run();
    judge(c, 'found');
    const second = c.met.filter(isAgain).map(classOf);
    expect(second[0]).toBe('wait');
    expect([...new Set(second)]).toEqual(['wait', 'unclear, already_public']);
    expect(publishings(c)).toBe(1);
  });

  it('says `expired`, then `error`, beside a publishing on its way, and is public then', () => {
    const c = start('facebook', 'video');
    c.graph.fault({ kind: 'lost_after', op: 'publish' });
    const told = [
      reelSays('expired', 'completed', 'in_progress'),
      reelSays('error', 'completed', 'in_progress'),
    ];
    c.before = ({ way }) => {
      const answer = way === 'look' ? told.shift() : undefined;
      if (answer !== undefined) tellNext(c, answer);
    };
    c.run();
    expect(saidOf(c, 'look')).toEqual(['not_yet', 'not_yet', 'published']);
    expect(begun(c, 'video')).toBe(1);
    expect(publishings(c)).toBe(1);
    judge(c, 'found');
  });

  it.each([
    ['expired', 'completed'],
    ['error', 'completed'],
    ['expired', undefined],
    ['error', undefined],
  ])('says `%s` after a lost finish, and of the publishing only %s: nothing anew', (video, is) => {
    const c = start('facebook', 'video');
    c.graph.fault({ kind: 'lost_after', op: 'publish' });
    once(
      c,
      ({ way }) => way === 'look',
      () => tellNext(c, reelSays(video, 'completed', is)),
    ).run();
    expect(saidOf(c, 'look')[0]).toBe('unclear, unknown');
    expect(begun(c, 'video')).toBe(1);
    expect(publishings(c)).toBe(1);
    judge(c, 'found');
  });

  it.each(['expired', 'error', 'processing', 'ready'])(
    'says `%s` beside a publishing on its way, before the second finish',
    (video) => {
      const c = start('facebook', 'video');
      c.graph.fault({ kind: 'acts_late', op: 'publish', ms: 15 * MINUTE + 500 });
      once(c, isAgain, () => tellNext(c, reelSays(video, 'completed', 'in_progress'))).run();
      const second = c.met.filter(isAgain).map(classOf);
      expect(second).toEqual(['unclear, unknown', 'unclear, already_public']);
      expect(begun(c, 'video')).toBe(1);
      expect(publishings(c)).toBe(1);
      judge(c, 'found');
    },
  );

  it('an upload that never gets whole is begun anew after the fifth wait', () => {
    const c = start('facebook', 'video');
    let waits = 0;
    c.before = (met) => {
      if (!isStateBefore(met) || waits === 6) return;
      waits += 1;
      const uploading_phase = { status: 'in_progress' };
      const none = { status: 'not_started' };
      const status = {
        video_status: 'uploading',
        uploading_phase,
        processing_phase: none,
        publishing_phase: none,
      };
      tellNext(c, json(200, { id: '80001', status }));
    };
    c.run();
    expect(begun(c, 'video')).toBe(2);
    expect(publishings(c)).toBe(1);
    judge(c, 'found');
  });

  it('in `unsure` without a `ready`: a person sends again, and one finish is taken', () => {
    // The first video expires unpublished, and Meta works on the second one longer than five waits.
    const c = start('facebook', 'video', { worksForMs: 20 * MINUTE });
    c.graph.fault({ kind: 'lost_before', op: 'publish' });
    const expired = reelSays('expired', 'completed', 'not_started');
    once(
      c,
      ({ way }) => way === 'look',
      () => tellNext(c, expired),
    ).run((k) => k.state === 'looking' && begun(c, 'video') === 2);
    expect(c.met.filter(isAgain).slice(-6).map(classOf)).toEqual(Array(6).fill('wait'));
    unread(c);
    expect(c.kept.done.values.ready).toBeUndefined();
    c.again();
    expect(saidOf(c, 'publish')).toEqual(['no answer', 'accepted']);
    expect(begun(c, 'video')).toBe(2);
    judge(c, 'found');
  });
});

/** The state of a container, without its `id`, as if Meta left it out. */
const containerSays = (status_code: string, status: string) => json(200, { status_code, status });

describe.each(EACH_DRAFT)('$network, $form: a state after a lost publishing', (one) => {
  const { network, form } = one;
  const isReel = network === 'facebook';
  const isLook = ({ way }: Met) => way === 'look';
  const lost = () => {
    const c = start(network, form, { secondPublish: 'doubles', worksForMs: SECOND });
    c.graph.fault({ kind: 'lost_before', op: 'publish' });
    return c;
  };
  const works = isReel
    ? reelSays('processing', 'in_progress', 'not_started')
    : containerSays('IN_PROGRESS', 'In Progress: Text');

  it('that says it failed: refused, and nothing is made anew', () => {
    const c = lost();
    const failed = isReel
      ? reelSays('error', 'error', 'not_started')
      : containerSays('ERROR', '2207026');
    once(c, isLook, () => tellNext(c, failed)).run();
    expect(saidOf(c, 'look')).toEqual(['refused']);
    expect(begun(c, form)).toBe(1);
    expect(publishings(c)).toBe(1);
    judge(c, 'refused');
  });

  it('that says it works between two that do not: the two are counted anew', () => {
    const c = lost();
    let looks = 0;
    c.before = (met) => {
      if (isLook(met) && ++looks === 2) tellNext(c, works);
    };
    c.run();
    expect(saidOf(c, 'look').slice(0, 4)).toEqual([
      'not_public',
      'not_yet',
      'not_public',
      'not_public',
    ]);
    const [first, second] = c.met.filter(({ way }) => way === 'publish');
    expect((second?.at ?? 0) - (first?.at ?? 0)).toBeGreaterThan(HOUR);
    judge(c, 'found');
  });

  it('that says it works when a person sends again: nothing goes out', () => {
    const c = unread(lost());
    once(c, isLook, () => tellNext(c, works)).again();
    expect(saidOf(c, 'look').at(-1)).toBe('not_yet');
    expect(c.met.at(-1)?.way).toBe('look');
    judge(c, 'unsure');
    c.again();
    expect(publishings(c)).toBe(2);
    judge(c, 'found');
  });

  it('that says, before the second publishing, what else would be made anew: it is not', () => {
    const c = lost();
    // Before the first publishing the wire itself begins anew once after these.
    const passes = isReel
      ? reelSays('upload_failed', 'not_started', 'not_started')
      : containerSays('ERROR', '2207032');
    let asked: Met | undefined;
    const second = (met: Met) => isAgain(met) && isState(met);
    once(c, second, (met) => {
      asked = met;
      tellNext(c, passes);
    }).run();
    expect(classOf(asked)).toMatch(/^refused, /);
    expect(c.met[c.met.indexOf(asked as Met) + 1]?.way).toBe('look');
    expect(begun(c, form)).toBe(1);
    judge(c, 'found');
  });
});

describe('Instagram', () => {
  it.each(
    FORMS.instagram.flatMap((form) => [
      { form, kind: 'lost_after' as const, name: 'the post is suggested, nothing new is made' },
      { form, kind: 'lost_before' as const, name: 'made anew, only after the list was read' },
    ]),
  )('$form, `EXPIRED` before the second publishing, $kind: $name', ({ form, kind }) => {
    const c = start('instagram', form);
    c.graph.fault({ kind, op: 'publish' });
    // The looks are told that it is not public, or no second publishing were ever tried.
    let isTold = false;
    c.before = (met) => {
      if (isTold || !isState(met) || met.sentAt === null) return;
      isTold = met.way === 'prepare';
      const [word, text] = isTold ? ['EXPIRED', 'Expired: Text'] : ['FINISHED', 'Finished: Text'];
      tellNext(c, containerSays(word as string, text as string));
    };
    c.run();
    const at = c.met.findIndex(isAgain);
    expect(classOf(c.met[at])).toBe('not_found, draft_gone');
    expect(c.met[at + 1]?.call).toContain('/media?');
    if (kind === 'lost_before') {
      // A row anew has its three pictures anew.
      expect(begun(c, form)).toBe(form === 'pictures' ? 5 : 2);
      return judge(c, 'found');
    }
    const posts = there(c);
    expect(posts).toHaveLength(1);
    expect(c.kept).toMatchObject({ end: 'unsure', id: null, suggested: [posts[0]?.id] });
    expect(begun(c, form)).toBe(1);
    expect(publishings(c)).toBe(1);
  });

  it('a Reel Meta works on for 7 minutes: one container, asked every 15 minutes in the end', () => {
    const c = start('instagram', 'video', { worksForMs: 7 * MINUTE }).run();
    const asked = c.met.filter(isState).map(({ at }) => at);
    const apart = asked.slice(1).map((at, i) => (at - (asked[i] as number)) / MINUTE);
    expect(apart).toEqual([1, 1, 1, 1, 1, 15]);
    expect(begun(c, 'video')).toBe(1);
    expect(publishings(c)).toBe(1);
    judge(c, 'found');
  });

  describe.each(FORMS.instagram)('%s: a container 25 hours old', (form) => {
    const old = (kind: FaultKind, options: Partial<GraphOptions> = {}) => {
      const c = start('instagram', form, options);
      c.graph.fault({ kind, op: 'publish' });
      unread(c);
      c.now += 25 * HOUR;
      return c;
    };
    it('that is public is found when a person sends again', () => {
      const c = old('lost_after').again();
      expect(begun(c, form)).toBe(1);
      expect(publishings(c)).toBe(1);
      judge(c, 'found');
    });
    it('that says `EXPIRED` although it is public: nothing new, and the post is suggested', () => {
      const c = old('lost_after', { forgetsPublished: true }).again();
      const [post] = there(c);
      expect(saidOf(c, 'look').slice(4)).toEqual(['draft_gone', 'candidates']);
      expect(c.kept).toMatchObject({ end: 'unsure', id: null, suggested: [post?.id] });
      expect(there(c)).toHaveLength(1);
      expect(begun(c, form)).toBe(1);
      expect(publishings(c)).toBe(1);
    });
    it('that is gone is made anew, only after the list was read', () => {
      const c = old('lost_before');
      once(
        c,
        ({ call }) => /\/media\?/.test(call),
        () => tellNext(c, json(500, {})),
      ).again();
      expect(c.kept.end).toBe('unsure');
      expect(publishings(c)).toBe(1);
      c.again();
      expect(publishings(c)).toBe(2);
      judge(c, 'found');
    });
  });
});

// ---------- whose post ----------

const LINK = 'https://ours.example.com/a?utm_source=post&utm_campaign=abc123';
const WORDS = { words: {}, link: { linkCode: 'abc123' } } as const;
const linked = (network: Network, form: PostForm): Partial<SendPlan> =>
  network === 'facebook' && form === 'text'
    ? { ...WORDS.link, link: { url: LINK, title: null } }
    : { ...WORDS.link, text: `Open on Saturday. ${LINK}` };

const VISITOR = '6001';
const BY = [
  { by: 'a visitor, by no app Meta names', from: VISITOR, app: null, isMaybe: false },
  { by: 'a visitor, by another app', from: VISITOR, app: '5002', isMaybe: false },
  { by: 'our Page, by another app', from: PAGE, app: '5002', isMaybe: false },
  { by: 'our Page, by hand', from: PAGE, app: null, isMaybe: true },
  // Our app writes for other customers too, and one of them can name our Page.
  { by: 'another Page, by our own app', from: '3002', app: APP, isMaybe: true },
];
const POSTS = (['text', 'picture', 'pictures'] as const).flatMap((form) =>
  (['words', 'link'] as const).map((what) => ({ form, what })),
);
describe.each(POSTS)('Facebook, $form: a copy with our $what', ({ form, what }) => {
  function copied(kind: FaultKind, { from, app }: (typeof BY)[number]) {
    const c = start('facebook', form);
    const more = what === 'link' ? linked('facebook', form) : {};
    c.with(more);
    const text = what === 'link' ? 'Words of his own.' : 'Open on Saturday.';
    const link = what === 'link' ? LINK : null;
    let id = '';
    const isFirst = ({ way }: Met) => way === 'publish';
    c.graph.fault({ kind, op: 'publish' });
    once(c, isFirst, ({ at }) => {
      id = c.graph.visit(PAGE, new Date(at).toISOString(), { from, app, text, link });
    }).run();
    // Read in lists, and never named in a request of ours.
    expect(calls(c, id)).toEqual([]);
    return { c, id };
  }
  it.each(BY)('alone, $by: never found', (by) => {
    const { c, id } = copied('lost_before', by);
    judge(c, 'unsure');
    expect(c.kept.suggested).toEqual(by.isMaybe ? [id] : []);
  });
  it.each(BY)('before ours, $by: ours is found', (by) => {
    const { c, id } = copied('lost_after', by);
    judge(c, 'found');
    expect(c.kept.id).not.toBe(id);
    expect(c.kept.suggested).toEqual([]);
  });
});

describe.each(POSTS)('Facebook, $form: our own post by its $what', ({ form, what }) => {
  it.each([
    { lacks: ['from'], end: 'found' },
    { lacks: ['application'], end: 'unsure' },
    { lacks: ['from', 'application'], end: 'unsure' },
  ] as const)('without $lacks: $end', ({ lacks, end }) => {
    const c = start('facebook', form, { feedLacks: lacks });
    c.with(what === 'link' ? linked('facebook', form) : {});
    c.graph.fault({ kind: 'lost_after', op: 'publish' });
    c.run();
    const posts = there(c);
    expect(posts).toHaveLength(1);
    const id = posts[0]?.id;
    expect(c.kept).toMatchObject(
      end === 'found' ? { end, id, suggested: [] } : { end, id: null, suggested: [id] },
    );
  });
});

describe('Facebook: posts of our own app with the same words', () => {
  const by = { from: PAGE, app: APP, text: 'Open on Saturday.', link: null };
  const isFirst = ({ way }: Met) => way === 'publish';
  it('one that is planned, and seen by nobody, is not taken for it', () => {
    const c = start('facebook', 'text');
    c.graph.fault({ kind: 'lost_before', op: 'publish' });
    once(c, isFirst, ({ at }) => {
      c.graph.visit(PAGE, new Date(at).toISOString(), { ...by, isPublished: false });
    }).run();
    expect(saidOf(c, 'look')).toContain('candidates');
    expect(c.kept).toMatchObject({ end: 'unsure', id: null, suggested: [] });
  });
  it.each([
    ['one of ten minutes before is not taken for it', 'lost_before', 10 * MINUTE, 0],
    ['two that fit are none', 'lost_after', 0, 1],
  ] as const)('%s', (_name, kind, before, many) => {
    const c = start('facebook', 'text');
    c.graph.fault({ kind, op: 'publish' });
    once(c, isFirst, ({ at }) => {
      c.graph.visit(PAGE, new Date(at - before).toISOString(), by);
    }).run();
    expect(there(c)).toHaveLength(many);
    expect(c.kept).toMatchObject({ end: 'unsure', id: null, suggested: [] });
  });
});

it.each(EACH_FORM.filter(({ form }) => form !== 'video'))(
  '$network, $form: ours stands on the second page of the list',
  ({ network, form }) => {
    const c = start(network, form);
    c.graph.fault({ kind: 'lost_after', op: 'publish' });
    const page = network === 'facebook' ? PAGE : ACCOUNT;
    const isLook = ({ way }: Met) => way === 'look';
    once(c, isLook, ({ at }) => {
      const by = { from: page, app: null, text: 'Other words.', link: null };
      for (let n = 0; n < 4; n += 1) c.graph.visit(page, new Date(at).toISOString(), by);
    }).run();
    judge(c, 'found');
  },
);

describe.each(FORMS.instagram)('Instagram, %s: a post made by hand', (form) => {
  const lists = (c: Caller) => calls(c, '/media?').length;
  function made(what: 'words' | 'link', copies: number, listedAfterMs = 0) {
    const c = start('instagram', form, { listedAfterMs });
    c.with(what === 'link' ? linked('instagram', form) : {});
    const text = what === 'link' ? `Words of his own. ${LINK}` : 'Open on Saturday.';
    const by = { from: ACCOUNT, app: null, link: null, text };
    c.graph.fault({ kind: 'lost_after', op: 'publish' });
    const isFirst = ({ way }: Met) => way === 'publish';
    return once(c, isFirst, ({ at }) => {
      for (let n = 0; n < copies; n += 1) c.graph.visit(ACCOUNT, new Date(at).toISOString(), by);
    }).run();
  }
  it.each(['words', 'link'] as const)('with our %s: two give no id', (what) => {
    // Alone in the list at the first three looks: ours stands there later.
    const c = made(what, 1, 30 * MINUTE);
    expect(lists(c)).toBe(LOOKS.length);
    judge(c, 'found', '', false);
    expect(publishings(c)).toBe(1);
  });
  it('without one, ours is taken by its words or link, at the last look alone', () => {
    for (const what of ['words', 'link'] as const) {
      const c = made(what, 0);
      expect(lists(c)).toBe(LOOKS.length);
      judge(c, 'found', what);
    }
  });
});

it.each(EACH_FORM.filter(({ form }) => form !== 'text' && form !== 'video'))(
  '$network, $form: a post without words',
  ({ network, form }) => {
    const c = start(network, form).with({ text: '' });
    c.graph.fault({ kind: 'lost_after', op: 'publish' });
    c.run();
    // Only at Facebook does the list say whose it is.
    judge(c, 'found', '', network === 'facebook');
  },
);

// ---------- a person sends again ----------

describe.each(EACH_FORM)('$network, $form: a person sends again', ({ network, form }) => {
  it('nothing goes out while the look before it cannot be read', () => {
    const c = start(network, form);
    c.graph.fault({ kind: 'lost_before', op: 'publish' });
    unread(c);
    const before = c.met.length;
    c.graph.fault({ kind: 'server_before', op: 'look' });
    c.again();
    expect(c.met.slice(before).map(({ way }) => way)).toEqual(['look']);
    judge(c, 'unsure');
    c.again();
    expect(publishings(c)).toBe(2);
    judge(c, 'found');
  });

  it('what went out is found, and nothing goes out', () => {
    const c = start(network, form);
    c.graph.fault({ kind: 'lost_after', op: 'publish' });
    unread(c).again();
    expect(publishings(c)).toBe(1);
    judge(c, 'found');
  });
});

describe('Facebook: a person sends again what no state tells of', () => {
  it('506 to the second sending: the looks find the first one', () => {
    const c = start('facebook', 'text', { listedAfterMs: 90 * MINUTE });
    c.graph.fault({ kind: 'lost_after', op: 'publish' });
    c.run();
    expect(c.kept.end).toBe('unsure');
    const again = ({ way, sentAt }: Met) => way === 'publish' && sentAt !== null;
    once(c, again, () => tellNext(c, errorSaid(400, 506))).again();
    expect(saidOf(c, 'publish')).toEqual(['no answer', 'refused, duplicate']);
    judge(c, 'found');
  });

  it.each(['picture', 'pictures'] as const)(
    '%s: 100/33 to the second sending, for the first one used them up, says nothing',
    (form) => {
      const c = start('facebook', form, { listedAfterMs: 90 * MINUTE });
      c.graph.fault({ kind: 'lost_after', op: 'publish' });
      c.run();
      expect(c.kept.end).toBe('unsure');
      const again = ({ way, sentAt }: Met) => way === 'publish' && sentAt !== null;
      once(c, again, () => tellNext(c, errorSaid(400, 100, 33))).again();
      expect(saidOf(c, 'publish')).toEqual(['no answer', 'unclear, unknown']);
      judge(c, 'found');
    },
  );

  it.each(['picture', 'pictures'] as const)('%s: after 25 hours they are uploaded anew', (form) => {
    const c = start('facebook', form);
    c.graph.fault({ kind: 'lost_before', op: 'publish' });
    c.run();
    const uploads = calls(c, '/photos').length;
    c.now += 25 * HOUR;
    c.again();
    // The look comes first.
    expect(c.met.filter(({ sentAt }) => sentAt !== null).map(({ way }) => way)).toEqual([
      'publish',
      ...LOOKS.map(() => 'look'),
      'look',
      ...Array(uploads).fill('prepare'),
      'publish',
    ]);
    judge(c, 'found');
  });

  it('past a suggestion he has not seen nothing goes out; past one he has, it does', () => {
    const c = start('facebook', 'text');
    c.graph.fault({ kind: 'lost_before', op: 'publish' });
    c.run();
    const by = { from: PAGE, app: null, text: 'Open on Saturday.', link: null };
    const id = c.graph.visit(PAGE, new Date(c.now).toISOString(), by);
    c.again();
    expect(c.kept.suggested).toEqual([id]);
    judge(c, 'unsure');
    c.again();
    expect(publishings(c)).toBe(2);
    judge(c, 'found');
  });
});

// ---------- answers that say nothing, and limits ----------

describe.each(EACH_FORM)('$network, $form: at the publishing', ({ network, form }) => {
  const isDraft = hasDraft({ network, form });
  const each = UNREADABLE.flatMap((answer) => {
    const body = answer.body.length === 0 ? 'an empty body' : 'a page of HTML';
    return [true, false].map((acts) => ({ answer, body, acts, status: answer.status }));
  });
  it.each(each)('$status with $body, it acts: $acts', ({ answer, acts }) => {
    const c = start(network, form);
    const isFirst = ({ way }: Met) => way === 'publish';
    once(c, isFirst, () => tellNext(c, answer, acts)).run();
    expect(saidOf(c, 'publish')[0]).toMatch(/^unclear, /);
    const [first, second] = c.met.filter(({ way }) => way === 'publish');
    expect(c.met[c.met.indexOf(first as Met) + 1]?.way).toBe('look');
    if (second) expect(second.at - (first?.at ?? 0)).toBeGreaterThan(15 * MINUTE);
    expect(publishings(c)).toBe(isDraft && !acts ? 2 : 1);
    judge(c, acts || isDraft ? 'found' : 'unsure');
  });
});

describe('what Meta refuses, with nothing sent before it', () => {
  it.each(
    EACH_FORM.flatMap((one) => [
      { ...one, code: 100, said: 'refused, invalid' },
      { ...one, code: 368, said: 'refused, blocked' },
    ]),
  )('$network, $form, $code to the publishing: refused, and not looked for', (one) => {
    const c = start(one.network, one.form);
    const isFirst = ({ way }: Met) => way === 'publish';
    once(c, isFirst, () => tellNext(c, errorSaid(400, one.code))).run();
    expect(saidOf(c, 'publish')).toEqual([one.said]);
    expect(c.met.at(-1)?.way).toBe('publish');
    judge(c, 'refused');
  });

  it.each(EACH_FORM.filter(({ form }) => form !== 'text'))(
    '$network, $form: a file it does not take: refused, and nothing goes out',
    ({ network, form }) => {
      const wrong = mediaOf(form === 'video' ? 'endless' : 'huge', '');
      const media = form === 'pictures' ? [mediaOf('boat', ''), wrong] : [wrong];
      // Else a Reel is finished while Meta works on it: the test below.
      const c = start(network, form, { worksForMs: 0 }).with({ media }).run();
      expect(saidOf(c, 'prepare').at(-1)).toBe('refused, media');
      expect(publishings(c)).toBe(0);
      judge(c, 'refused');
    },
  );

  it('a Reel at Facebook whose fault shows only after the finish was taken: refused', () => {
    const c = start('facebook', 'video', { worksForMs: 30 * SECOND });
    c.with({ media: [mediaOf('endless', '')] }).run();
    expect(saidOf(c, 'publish')).toEqual(['accepted']);
    expect(saidOf(c, 'look')).toEqual(['refused']);
    expect(begun(c, 'video')).toBe(1);
    judge(c, 'refused');
  });
});

describe('the limits of the caller', () => {
  const full = json(200, {
    data: [{ quota_usage: 50, config: { quota_total: 50, quota_duration: 86_400 } }],
  });
  it.each([
    ['for ever: held after 24 hours', Number.POSITIVE_INFINITY, 'held', 25],
    ['for 3 hours: one post', 3, 'found', 4],
  ] as const)('the day is full %s', (_name, times, end, asks) => {
    const c = start('instagram', 'picture');
    let told = 0;
    c.before = ({ call }) => {
      if (!call.includes('content_publishing_limit') || told === times) return;
      told += 1;
      tellNext(c, full);
    };
    c.run();
    const asked = calls(c, 'content_publishing_limit');
    expect(asked).toHaveLength(asks);
    expect((asked[1]?.at ?? 0) - (asked[0]?.at ?? 0)).toBeGreaterThanOrEqual(HOUR);
    judge(c, end);
  });

  it.each(EACH_FORM.filter(({ form }) => form !== 'text'))(
    '$network, $form: five repeats while preparing, then held',
    ({ network, form }) => {
      for (const kind of ['rate', 'server_after', 'lost_before'] as const) {
        const c = start(network, form);
        c.graph.fault({ kind, op: 'prepare', times: 100 });
        c.run();
        expect(c.met).toHaveLength(MOST_REPEATS + 1);
        judge(c, 'held', kind);
      }
    },
  );

  it.each(EACH_DRAFT)(
    '$network, $form: with a sending behind it, unsure instead of refused or held',
    ({ network, form }) => {
      for (const kind of ['rate', 'sign_in', 'server_before'] as const) {
        const c = start(network, form);
        c.graph.fault({ kind: 'lost_before', op: 'publish' });
        once(c, isAgain, () => c.graph.fault({ kind, times: 1_000 })).run();
        expect(publishings(c)).toBe(1);
        judge(c, 'unsure', kind);
      }
    },
  );
});
