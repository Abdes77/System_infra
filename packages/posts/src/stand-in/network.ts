// One pretended network: it keeps files, drafts and posts, refuses what its rule file refuses, and loses,
// delays or repeats answers on command. It has no clock and no chance: `now` comes with every call and ids
// count up, so the same calls give the same bytes, and `save` / `load` carry it over a restart.
import type { AccountFacts } from '../doc.ts';
import { NO_ACCOUNT_FACTS } from '../limits.ts';
import type { ChannelRules, FigureKey, PostForm } from '../rules.ts';
import { instantOf, msOf } from '../time.ts';
import type { CommentNotice, SendMedia, WireRequest, WireResponse } from '../wire.ts';
import {
  actOnComments,
  type Figures,
  figuresOf,
  type KeptComment,
  type Note,
  no,
  noticeOfComment,
  type Said,
  told,
} from './beside.ts';
import {
  type FileNumbers,
  filesWay,
  formOfKinds,
  hostOf,
  isAccepted,
  lastPartPublishes,
  needsDraft,
  type PostBody,
  PRETENDED_SECRET,
  SIGNATURE_HEADER,
  signatureOf,
  uploadHostOf,
} from './form.ts';
import { isPartRight, judgeFile, judgePost } from './judge.ts';
import { type Call, opOf, type PartCall, readCall } from './read.ts';
import type { Refusal } from './refusals.ts';
import { placesIn } from './words.ts';

export interface PretendedAccount {
  externalId: string;
  parentExternalId: string | null;
  name: string;
  token: string;
  /** What the network says of it. `postedToday` counts all the time on top of what is posted here. */
  facts: AccountFacts;
  /** Why it cannot be used, as the list of accounts says it; default: it can. */
  blocked?: string | null;
  /** What the sign-in was allowed; default: publishing, comments and figures. */
  granted?: readonly string[];
}
export interface PretendedOptions {
  /** Default: one, id 'page-1', token 'token-1', nothing blocked. */
  accounts?: readonly PretendedAccount[];
  /** A new post appears in lists only after this. */
  listedAfterMs?: number;
  /** Containers, videos and accepted posts take this long. */
  worksForMs?: number;
  /**
   * A second publishing of one draft (`two_step`). Default `same` for YouTube, else `doubles`: that
   * Instagram refuses it is not confirmed (design part 58, 3.4).
   */
  secondPublish?: 'same' | 'refused' | 'doubles';
  /** The app's secret the notices are signed with. */
  secret?: string;
}
export type FaultKind =
  | 'lost_before' // no act, no answer
  | 'lost_after' // the act, no answer
  | 'acts_late' // no answer, and the act takes place `ms` later (default 60 000)
  | 'late' // the answer comes `ms` later (default 20 000)
  | 'twice' // two answers
  | 'rate' // 429, no act
  | 'sign_in' // 401, no act
  | 'server_before' // 500, no act
  | 'server_after' // the act and 500
  | 'unreadable_after'; // the act, and 200 with half a body
export type PretendedOp =
  | 'accounts'
  | 'prepare'
  | 'publish'
  | 'look'
  | 'edit'
  | 'remove'
  | 'comments'
  | 'figures';
export interface StandingPost {
  id: string;
  account: string;
  text: string;
  title: string | null;
  /** What came in the field of the link; one in the text stands only in `text`. */
  link: { url: string; title: string | null } | null;
  /** `ai`: the network's own mark; null: it has none for this file. */
  media: readonly (Omit<SendMedia, 'format' | 'ai' | 'url' | 'codec'> & {
    format: string;
    ai: boolean | null;
  })[];
  options: Readonly<Record<string, string>>;
  /** Since when it is public. */
  at: string;
  /** The key it was sent with, where the network takes one. */
  key: string | null;
  edited: boolean;
}
export interface PretendedNetwork {
  /** Usually one answer; none: it was lost; two: it came twice. */
  handle(
    r: WireRequest,
    at: { now: string; token: string | null },
  ): readonly { afterMs: number; response: WireResponse }[];
  /**
   * The next request that fits gets this fault. `skip`: so many that fit go by first; `times`: so many
   * get it (default 1); `ms`: for `acts_late` and `late`. Of two faults that fit, the older one is taken.
   */
  fault(f: { kind: FaultKind; op?: PretendedOp; skip?: number; times?: number; ms?: number }): void;
  /** What is public at this moment, the oldest first. */
  standing(now: string, account?: string): readonly StandingPost[];
  /** Drafts nobody sees, whole or not, that the network still keeps. */
  drafts(now: string, account?: string): readonly { id: string }[];
  /** The account's token is dead from now on; one signed in anew has another. */
  endSignIn(account: string): void;
  /**
   * Someone comments a public post; `under`: a comment of it that is answered. An author whose `ref` is the
   * post's account wrote as the account. This and the three below throw a TypeError for what is not there,
   * and at a network without comments.
   */
  comment(
    post: string,
    said: {
      text: string;
      author: { ref: string; name: string | null };
      now: string;
      under?: string;
    },
  ): CommentNotice;
  editComment(comment: string, change: { text: string; now: string }): CommentNotice;
  removeComment(comment: string, now: string): CommentNotice;
  hideComment(comment: string, hidden: boolean, now: string): CommentNotice;
  /** The notice as the webhook would bring it, signed with the app's secret. */
  noticeOf(notice: CommentNotice): { headers: Record<string, string>; body: Uint8Array };
  /** What the network counts for a post from now on. What was never set, it does not know. */
  setFigures(post: string, values: Figures): void;
  /** Plain JSON; `load` puts it back into a network made with the same rules and options. */
  save(): unknown;
  load(state: unknown): void;
}

interface KeptFile {
  id: string;
  account: string;
  made: number;
  file: FileNumbers;
  /** The end of every part received; the last one is `file.bytes` when it is whole. */
  ends: number[];
  /** When it was whole; null: not yet. */
  whole: number | null;
}
interface KeptDraft {
  id: string;
  account: string;
  made: number;
  form: PostForm;
  post: PostBody;
  files: FileNumbers[];
  /** The upload it waits for. */
  upload: string | null;
}
interface KeptPost {
  n: number;
  account: string;
  form: PostForm;
  post: PostBody;
  files: FileNumbers[];
  draft: string | null;
  key: string | null;
  at: number;
  /** From when on it is public. */
  shown: number;
  edited: boolean;
  removed: boolean;
}
interface Fault {
  kind: FaultKind;
  op: PretendedOp | null;
  skip: number;
  times: number;
  ms: number | null;
}
interface State {
  format: 1;
  network: string;
  /** The last number given away. */
  count: number;
  files: KeptFile[];
  drafts: KeptDraft[];
  posts: KeptPost[];
  /** Requests whose act takes place later. */
  late: { at: number; call: Call }[];
  faults: Fault[];
  ended: { account: string; token: string }[];
  comments: KeptComment[];
  /** What happened to comments, for the networks that keep such a list. */
  notes: Note[];
  /** By id of a post. */
  figures: Record<string, Figures>;
}

const DAY = 86_400_000;
/** So many posts stand on one page of a list. */
const PAGE = 3;
/** So many accounts stand on one page. */
const ACCOUNTS_PAGE = 2;
const GRANTED = ['publish', 'comments', 'figures'];
const DEFAULT_ACCOUNT: PretendedAccount = {
  externalId: 'page-1',
  parentExternalId: null,
  name: 'Page 1',
  token: 'token-1',
  facts: NO_ACCOUNT_FACTS,
};

const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const later = (code: Refusal, ms: number): Said => ({
  ...no(429, code),
  headers: { 'retry-after': `${Math.max(1, Math.ceil(ms / 1_000))}` },
});

function respond({ status, body, headers }: Said, isHalf = false): WireResponse {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  return {
    status,
    headers: { 'content-type': 'application/json', ...headers },
    body: isHalf ? bytes.slice(0, Math.floor(bytes.length / 2)) : bytes,
  };
}

class Pretended implements PretendedNetwork {
  readonly #rules: ChannelRules;
  readonly #accounts: readonly PretendedAccount[];
  readonly #listedAfter: number;
  readonly #works: number;
  readonly #second: 'same' | 'refused' | 'doubles';
  readonly #secret: string;
  #state: State;

  constructor(rules: ChannelRules, options: PretendedOptions) {
    this.#rules = rules;
    this.#accounts = options.accounts ?? [DEFAULT_ACCOUNT];
    this.#listedAfter = options.listedAfterMs ?? 0;
    this.#works = options.worksForMs ?? 0;
    this.#second = options.secondPublish ?? (rules.network === 'youtube' ? 'same' : 'doubles');
    this.#secret = options.secret ?? PRETENDED_SECRET;
    this.#state = {
      format: 1,
      network: rules.network,
      count: 0,
      files: [],
      drafts: [],
      posts: [],
      late: [],
      faults: [],
      ended: [],
      comments: [],
      notes: [],
      figures: {},
    };
  }

  handle(r: WireRequest, at: { now: string; token: string | null }) {
    const now = msOf(at.now);
    const state = this.#state;
    this.#settle(state, now);
    const call = readCall(r, at.token, this.#rules.network);
    const fault = this.#nextFault(opOf(r, this.#rules.network));
    const act = () => this.#act(state, call, now);
    const one = (said: Said, afterMs = 0, isHalf = false) => ({
      afterMs,
      response: respond(said, isHalf),
    });
    switch (fault?.kind) {
      case undefined:
        return [one(act())];
      case 'lost_before':
        return [];
      case 'lost_after':
        act();
        return [];
      case 'acts_late':
        state.late.push({ at: now + (fault?.ms ?? 60_000), call: copy(call) });
        return [];
      case 'late':
        return [one(act(), fault?.ms ?? 20_000)];
      case 'twice': {
        const said = act();
        return [one(said), one(said)];
      }
      case 'rate':
        return [one(later('rate', 60_000))];
      case 'sign_in':
        return [one(no(401, 'signed_out'))];
      case 'server_before':
        return [one(told(500, { failed: true }))];
      case 'server_after':
        act();
        return [one(told(500, { failed: true }))];
      case 'unreadable_after':
        return [one({ ...act(), status: 200 }, 0, true)];
    }
  }

  fault(f: Parameters<PretendedNetwork['fault']>[0]): void {
    const { kind, op = null, skip = 0, times = 1, ms = null } = f;
    if (times > 0) this.#state.faults.push({ kind, op, skip, times, ms });
  }

  standing(now: string, account?: string): readonly StandingPost[] {
    const at = msOf(now);
    return this.#at(at)
      .posts.filter((one) => !one.removed && one.shown <= at)
      .filter((one) => account === undefined || one.account === account)
      .map((one) => ({
        id: `post-${one.n}`,
        account: one.account,
        text: one.post.text,
        title: one.post.title,
        link: copy(one.post.link),
        media: one.files.map(({ name, url: _url, codec: _codec, ...file }) => ({
          mediaId: name,
          ...file,
        })),
        options: { ...one.post.options },
        at: instantOf(one.shown),
        key: one.key,
        edited: one.edited,
      }));
  }

  drafts(now: string, account?: string): readonly { id: string }[] {
    const at = msOf(now);
    const { drafts, posts } = this.#at(at);
    return drafts
      .filter((one) => account === undefined || one.account === account)
      .filter((one) => at < one.made + DAY && !posts.some((post) => post.draft === one.id))
      .map(({ id }) => ({ id }));
  }

  endSignIn(account: string): void {
    const found = this.#accounts.find((one) => one.externalId === account);
    if (found === undefined) throw new TypeError(`no account ${account}`);
    this.#state.ended.push({ account, token: found.token });
  }

  comment(post: string, said: Parameters<PretendedNetwork['comment']>[1]): CommentNotice {
    const now = this.#commenting(said.now);
    const found = this.#state.posts.find((one) => `post-${one.n}` === post && !one.removed);
    if (found === undefined || found.shown > now) throw new TypeError(`no public post ${post}`);
    const under = said.under === undefined ? null : this.#kept(said.under);
    if (under !== null && under.post !== post) throw new TypeError(`no comment of ${post}`);
    this.#state.count += 1;
    const made: KeptComment = {
      n: this.#state.count,
      account: found.account,
      post,
      parent: said.under ?? null,
      ref: said.author.ref,
      name: said.author.name,
      text: said.text,
      at: now,
      hidden: false,
      removed: false,
    };
    this.#state.comments.push(made);
    return noticeOfComment(this.#state, this.#rules, made, 'added', now);
  }

  editComment(comment: string, change: { text: string; now: string }): CommentNotice {
    const now = this.#commenting(change.now);
    const found = this.#kept(comment);
    found.text = change.text;
    return noticeOfComment(this.#state, this.#rules, found, 'edited', now);
  }

  removeComment(comment: string, now: string): CommentNotice {
    const at = this.#commenting(now);
    const found = this.#kept(comment);
    found.removed = true;
    return noticeOfComment(this.#state, this.#rules, found, 'removed', at);
  }

  hideComment(comment: string, hidden: boolean, now: string): CommentNotice {
    const at = this.#commenting(now);
    const found = this.#kept(comment);
    found.hidden = hidden;
    const change = hidden ? 'hidden' : 'shown';
    return noticeOfComment(this.#state, this.#rules, found, change, at);
  }

  noticeOf(notice: CommentNotice): { headers: Record<string, string>; body: Uint8Array } {
    const body = new TextEncoder().encode(JSON.stringify({ notices: [notice] }));
    const signature = signatureOf(body, this.#secret);
    return {
      headers: { 'content-type': 'application/json', [SIGNATURE_HEADER]: signature },
      body,
    };
  }

  setFigures(post: string, values: Figures): void {
    const isThere = this.#state.posts.some((one) => `post-${one.n}` === post && !one.removed);
    const isKnown = Object.keys(values).every((key) =>
      this.#rules.figures.includes(key as FigureKey),
    );
    if (!isThere || !isKnown) throw new TypeError(`no such figures for ${post}`);
    this.#state.figures[post] = { ...this.#state.figures[post], ...values };
  }

  save(): unknown {
    return copy(this.#state);
  }

  load(state: unknown): void {
    const read = copy(state) as Partial<State> | null;
    if (read?.format !== 1 || read.network !== this.#rules.network) {
      throw new TypeError(`not a saved state of ${this.#rules.network}`);
    }
    this.#state = read as State;
  }

  /** The instant of something done to comments; what was due by then has happened. */
  #commenting(now: string): number {
    if (this.#rules.comments === 'none') throw new TypeError('the network has no comments');
    const at = msOf(now);
    this.#settle(this.#state, at);
    return at;
  }

  /** A comment that is there, on a post that is. */
  #kept(id: string): KeptComment {
    const { comments, posts } = this.#state;
    const found = comments.find((one) => `comment-${one.n}` === id && !one.removed);
    const post = posts.find((one) => `post-${one.n}` === found?.post);
    if (found === undefined || post === undefined || post.removed)
      throw new TypeError(`no comment ${id}`);
    return found;
  }

  /** The state as it is at `now`, for looking alone: what looks ahead changes nothing. */
  #at(now: number): State {
    if (!this.#state.late.some((one) => one.at <= now)) return this.#state;
    const state = copy(this.#state);
    this.#settle(state, now);
    return state;
  }

  /** What was to act late and is due acts, each at its own time. */
  #settle(state: State, now: number): void {
    const due = state.late.filter((one) => one.at <= now).sort((a, b) => a.at - b.at);
    if (due.length === 0) return;
    state.late = state.late.filter((one) => one.at > now);
    for (const { at, call } of due) this.#act(state, call, at);
  }

  #nextFault(op: PretendedOp | null): Fault | null {
    const { faults } = this.#state;
    let taken: Fault | null = null;
    for (const fault of faults) {
      if (fault.op !== null && fault.op !== op) continue;
      if (fault.skip > 0) fault.skip -= 1;
      else if (taken === null) {
        fault.times -= 1;
        taken = { ...fault };
      }
    }
    this.#state.faults = faults.filter((fault) => fault.times > 0);
    return taken;
  }

  /** The account a call acts on, or the refusal. */
  #signedIn(state: State, { account, token }: Call): PretendedAccount | Said {
    const isAlive = (one: PretendedAccount) =>
      one.token === token &&
      !state.ended.some((end) => end.account === one.externalId && end.token === token);
    const found = this.#accounts.find((one) => one.externalId === account);
    if (found !== undefined && isAlive(found)) return found;
    // Another account's living token: it is known, and may not act here.
    const isStranger = found?.token !== token && this.#accounts.some(isAlive);
    return isStranger ? no(403, 'foreign_account') : no(401, 'signed_out');
  }

  #act(state: State, call: Call, now: number): Said {
    const { ask } = call;
    if (ask.do === 'refuse') return no(400, ask.code);
    if (ask.do === 'part') return this.#part(state, ask, now);
    if (ask.do === 'accounts') return this.#list(state, call.token, ask.from, now);
    if (ask.do === 'granted') return this.#granted(state, call.token);
    const who = this.#signedIn(state, call);
    if ('status' in who) return who;
    const me = who.externalId;
    switch (ask.do) {
      case 'file':
        return this.#file(state, who, ask.file, now);
      case 'draft':
        return this.#draft(state, who, ask.post, now);
      case 'post':
        return this.#post(state, who, ask.post, ask.key, now);
      case 'publish':
        return this.#publish(state, who, ask.id, now);
      case 'file_ready': {
        const file = state.files.find((one) => one.id === ask.id && one.account === me);
        if (file === undefined || now >= file.made + DAY) return no(404, 'file_gone');
        return told(200, { state: this.#fileState(file, now) });
      }
      case 'draft_ready':
      case 'look': {
        const draft = state.drafts.find((one) => one.id === ask.id && one.account === me);
        return draft === undefined ? no(404, 'unknown_draft') : this.#look(state, draft, now);
      }
      case 'facts':
        return told(200, { facts: this.#factsOf(state, who, now) });
      case 'edit':
        return this.#edit(state, who, ask.id, ask.text);
      case 'remove': {
        if (this.#rules.remove !== 'api') return no(400, 'unknown_address');
        const post = this.#postOf(state, me, ask.id);
        if (post === undefined) return no(404, 'unknown_post');
        post.removed = true;
        return told(200, { success: true });
      }
      case 'comments':
      case 'comment':
      case 'answer':
      case 'hide':
      case 'notices':
      case 'names':
        return actOnComments(state, this.#rules, me, ask, now);
      case 'figures':
        return figuresOf(state, this.#rules, me, ask.ids);
      case 'one': {
        const post = this.#postOf(state, me, ask.id);
        return post === undefined ? no(404, 'unknown_post') : told(200, this.#told(post, now));
      }
      case 'list': {
        const all = state.posts
          .filter((one) => !one.removed && one.account === me && one.at >= ask.since)
          .filter((one) => now >= one.at + this.#listedAfter)
          .filter((one) => ask.before === null || one.n < ask.before)
          .sort((a, b) => b.n - a.n);
        const page = all.slice(0, PAGE);
        const next = all.length > PAGE ? `${page.at(-1)?.n}` : null;
        return told(200, { posts: page.map((one) => this.#told(one, now)), next });
      }
    }
  }

  /** The accounts a sign-in reaches. */
  #reached(state: State, token: string | null): PretendedAccount[] {
    return this.#accounts.filter(
      (one) =>
        one.token === token &&
        !state.ended.some((end) => end.account === one.externalId && end.token === token),
    );
  }

  #list(state: State, token: string | null, from: number, now: number): Said {
    const mine = this.#reached(state, token);
    if (mine.length === 0) return no(401, 'signed_out');
    const to = from + ACCOUNTS_PAGE;
    const accounts = mine.slice(from, to).map((one) => ({
      id: one.externalId,
      parent: one.parentExternalId,
      name: one.name,
      blocked: one.blocked ?? null,
      facts: this.#factsOf(state, one, now),
    }));
    return told(200, { accounts, next: to < mine.length ? `${to}` : null });
  }

  #granted(state: State, token: string | null): Said {
    const mine = this.#reached(state, token);
    if (mine.length === 0) return no(401, 'signed_out');
    return told(200, { granted: [...new Set(mine.flatMap((one) => one.granted ?? GRANTED))] });
  }

  #postOf(state: State, account: string, id: string): KeptPost | undefined {
    return state.posts.find(
      (one) => `post-${one.n}` === id && one.account === account && !one.removed,
    );
  }

  /** A changed text is judged like a new post. */
  #edit(state: State, who: PretendedAccount, id: string, text: string): Said {
    if (this.#rules.edit !== 'text') return no(400, 'unknown_address');
    const post = this.#postOf(state, who.externalId, id);
    if (post === undefined) return no(404, 'unknown_post');
    const changed = { ...post.post, text };
    const wrong = judgePost(changed, post.files, this.#rules, who.facts);
    if (wrong !== null) return no(400, wrong);
    post.post = changed;
    post.edited = true;
    return told(200, { success: true });
  }

  #file(state: State, who: PretendedAccount, file: FileNumbers, now: number): Said {
    const wrong = judgeFile(file, this.#rules, who.facts);
    if (wrong !== null) return no(400, wrong);
    return told(201, this.#keep(state, who.externalId, file, now));
  }

  /** Keeps a file for 24 hours; one that is uploaded gets an address. */
  #keep(state: State, account: string, file: FileNumbers, now: number) {
    state.count += 1;
    const id = `file-${state.count}`;
    const isFetched = file.url !== null;
    state.files.push({ id, account, made: now, file, ends: [], whole: isFetched ? now : null });
    const address = isFetched ? null : `https://${uploadHostOf(this.#rules.network)}/files/${id}`;
    return { id, address, kept_until: instantOf(now + DAY) };
  }

  #fileState({ file, whole }: KeptFile, now: number): 'uploading' | 'working' | 'ready' {
    if (whole === null) return 'uploading';
    return file.kind === 'video' && now < whole + this.#works ? 'working' : 'ready';
  }

  #part(state: State, ask: PartCall, now: number): Said {
    const kept = state.files.find((one) => one.id === ask.file && one.file.url === null);
    if (kept === undefined || now >= kept.made + DAY) return no(404, 'address_gone');
    const { from, to, total } = ask;
    const { ends, file } = kept;
    if (total !== file.bytes || (ask.name !== null && ask.name !== file.name))
      return no(400, 'part');
    const got = ends.at(-1) ?? 0;
    const before = from === 0 ? -1 : ends.indexOf(from);
    // A part that was received already may come again: nobody sees it.
    const isAgain = (from === 0 || before >= 0) && ends[before + 1] === to;
    if (!isAgain) {
      const parts = file.kind === 'video' ? (this.#rules.video?.parts ?? null) : null;
      if (from !== got || !isPartRight(ask, ends[0] ?? null, parts)) return no(400, 'part');
    }
    const draft = state.drafts.find((one) => one.upload === kept.id);
    let published: Said | null = null;
    if (to === total && draft !== undefined && lastPartPublishes(this.#rules.network)) {
      const who = this.#accounts.find((one) => one.externalId === draft.account);
      published =
        who === undefined ? no(404, 'address_gone') : this.#makeOf(state, who, draft, now);
      if (published.status >= 400) return published;
    }
    if (!isAgain) {
      ends.push(to);
      if (to === total) kept.whole = now;
    }
    return published ?? told(200, { received: Math.max(got, to) });
  }

  /** The files of a post, those told with it or those kept before, or the refusal. */
  #filesOf(state: State, account: string, post: PostBody, now: number): FileNumbers[] | Said {
    if (post.files.length > 0 && post.ids.length > 0) return no(400, 'files_way');
    const files: FileNumbers[] = [...post.files];
    for (const id of post.ids) {
      const kept = state.files.find((one) => one.id === id && one.account === account);
      // The upload of a draft belongs to that draft.
      const isTaken = state.drafts.some((one) => one.upload === id);
      if (kept === undefined || isTaken || now >= kept.made + DAY) return no(404, 'file_gone');
      if (this.#fileState(kept, now) !== 'ready') return no(400, 'not_ready');
      files.push(kept.file);
    }
    return files;
  }

  /** What both a draft and a post are asked first. */
  #judged(
    state: State,
    who: PretendedAccount,
    post: PostBody,
    now: number,
  ): { form: PostForm; files: FileNumbers[] } | Said {
    const files = this.#filesOf(state, who.externalId, post, now);
    if ('status' in files) return files;
    const wrong = judgePost(post, files, this.#rules, who.facts);
    if (wrong !== null) return no(400, wrong);
    const kinds = files.map((file) => file.kind);
    const isApart = filesWay(this.#rules, kinds) === 'apart';
    const form = formOfKinds(kinds);
    if (form === null || isApart !== post.ids.length > 0) return no(400, 'files_way');
    return { form, files };
  }

  #draft(state: State, who: PretendedAccount, post: PostBody, now: number): Said {
    const judged = this.#judged(state, who, post, now);
    if ('status' in judged) return judged;
    const { form, files } = judged;
    if (!needsDraft(this.#rules, form)) return no(400, 'no_draft');
    const [file] = files;
    const isUploaded =
      file !== undefined &&
      filesWay(
        this.#rules,
        files.map(({ kind }) => kind),
      ) === 'with_draft';
    const upload = isUploaded ? this.#keep(state, who.externalId, file, now) : null;
    state.count += 1;
    const id = `draft-${state.count}`;
    state.drafts.push({
      id,
      account: who.externalId,
      made: now,
      form,
      post,
      files,
      upload: upload?.id ?? null,
    });
    return told(201, { id, address: upload?.address ?? null, kept_until: instantOf(now + DAY) });
  }

  #draftState(state: State, draft: KeptDraft, now: number): 'uploading' | 'working' | 'ready' {
    const upload = state.files.find((one) => one.id === draft.upload);
    if (upload !== undefined) return this.#fileState(upload, now);
    return now < draft.made + this.#works ? 'working' : 'ready';
  }

  #look(state: State, draft: KeptDraft, now: number): Said {
    const post = state.posts.find((one) => one.draft === draft.id);
    if (post?.removed) return no(404, 'unknown_post');
    if (post !== undefined) {
      const { id, url, state: seen } = this.#told(post, now);
      return told(200, seen === 'public' ? { state: seen, id, url } : { state: seen });
    }
    if (now >= draft.made + DAY) return no(404, 'draft_gone');
    return told(200, { state: this.#draftState(state, draft, now) });
  }

  #publish(state: State, who: PretendedAccount, id: string, now: number): Said {
    const draft = state.drafts.find((one) => one.id === id && one.account === who.externalId);
    if (draft === undefined) return no(404, 'unknown_draft');
    if (lastPartPublishes(this.#rules.network)) return no(400, 'unknown_address');
    const post = state.posts.find((one) => one.draft === id);
    if (post?.removed) return no(400, 'already_public');
    if (post !== undefined && this.#second === 'same') return this.#taken(post, now);
    if (post !== undefined && this.#second === 'refused') return no(400, 'already_public');
    return this.#makeOf(state, who, draft, now);
  }

  #post(
    state: State,
    who: PretendedAccount,
    post: PostBody,
    key: string | null,
    now: number,
  ): Said {
    const isKeyed = Object.values(this.#rules.once).includes('keyed');
    const kept = isKeyed ? key : null;
    const same = state.posts.find(
      (one) =>
        kept !== null && one.key === kept && one.account === who.externalId && now < one.at + DAY,
    );
    if (same !== undefined) return this.#taken(same, now);
    const judged = this.#judged(state, who, post, now);
    if ('status' in judged) return judged;
    if (needsDraft(this.#rules, judged.form)) return no(400, 'draft_missing');
    return this.#make(state, who, { ...judged, post, draft: null, key: kept }, now);
  }

  #makeOf(state: State, who: PretendedAccount, draft: KeptDraft, now: number): Said {
    if (now >= draft.made + DAY) return no(404, 'draft_gone');
    const isWhole = this.#draftState(state, draft, now) === 'ready';
    if (!isWhole && !lastPartPublishes(this.#rules.network)) return no(400, 'not_ready');
    const { form, files, post, id } = draft;
    return this.#make(state, who, { form, files, post, draft: id, key: null }, now);
  }

  /** The act that makes a post. */
  #make(
    state: State,
    who: PretendedAccount,
    what: Pick<KeptPost, 'form' | 'files' | 'post' | 'draft' | 'key'>,
    now: number,
  ): Said {
    const wait = this.#waitFor(state, who, what.form, now);
    if (wait !== null) return later('quota', wait);
    state.count += 1;
    const takes = isAccepted(this.#rules.network, what.form) ? this.#works : 0;
    const made: KeptPost = {
      n: state.count,
      account: who.externalId,
      ...what,
      at: now,
      shown: now + takes,
      edited: false,
      removed: false,
    };
    state.posts.push(made);
    return this.#taken(made, now);
  }

  /**
   * The posts of the last 24 hours that count. A number of the rules is for the forms that have one; what
   * the network says of an account, for all.
   */
  #countedOf(state: State, { externalId, facts }: PretendedAccount, now: number): KeptPost[] {
    const { perDay, perDayOf } = this.#rules;
    const isOwn = facts.perDay !== null;
    return state.posts.filter(
      (one) =>
        one.at > now - DAY &&
        (isOwn || perDay[one.form] !== null) &&
        ((!isOwn && perDayOf === 'app') || one.account === externalId),
    );
  }

  /** What the network says of an account now: `postedToday`, where it says it, with what was posted here. */
  #factsOf(state: State, who: PretendedAccount, now: number): AccountFacts {
    const { postedToday } = who.facts;
    if (postedToday === null) return who.facts;
    return { ...who.facts, postedToday: postedToday + this.#countedOf(state, who, now).length };
  }

  /** null: one more post is allowed; else in how many milliseconds it is. Over 24 rolling hours. */
  #waitFor(state: State, who: PretendedAccount, form: PostForm, now: number): number | null {
    const most = who.facts.perDay ?? this.#rules.perDay[form];
    if (most === null) return null;
    const counted = this.#countedOf(state, who, now);
    const over = counted.length + (who.facts.postedToday ?? 0) - most;
    if (over < 0) return null;
    const ends = counted.map((one) => one.at + DAY - now).sort((a, b) => a - b);
    return ends[over] ?? DAY;
  }

  /** The answer to a publishing. TikTok names no id: a look asks for the draft. */
  #taken(post: KeptPost, now: number): Said {
    const { id, url, state } = this.#told(post, now);
    if (lastPartPublishes(this.#rules.network)) return told(202, { state: 'working', id: null });
    if (state === 'public') return told(201, { state, id, url });
    return told(202, { state, id: post.draft === null ? id : null });
  }

  #told(post: KeptPost, now: number) {
    const id = `post-${post.n}`;
    const { text, link, options } = post.post;
    // An offer at Google has its address in an answer.
    const answer = Object.hasOwn(options, 'redeem_at') ? options.redeem_at : undefined;
    return {
      id,
      state: now >= post.shown ? 'public' : 'working',
      url: `https://${hostOf(this.#rules.network)}/posts/${id}`,
      text,
      link: link?.url ?? answer ?? null,
      links: placesIn(text).addresses.map(({ from, to }) => text.slice(from, to)),
      at: instantOf(post.at),
      app: 'app-1',
    };
  }
}

/** A pretended network that behaves by `rules`. Every request it takes stands in the form of `./wire.ts`. */
export function createPretendedNetwork(
  rules: ChannelRules,
  options: PretendedOptions = {},
): PretendedNetwork {
  return new Pretended(rules, options);
}
