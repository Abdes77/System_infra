// One visitor's conversation: the session, sending, polling and recovery. In a browser on another
// site a refusal cannot be told from being offline (autobuild/archive/TWEM/steps/TWEM-wire.md, section 3), so
// failed lists lead to a session check, whose answer says whether the session still lives.
//
// Resuming goes through `POST session`, and with an ended token the server starts a new session
// instead, without a name; a name can only be given when a session begins. A page that wants one
// (`nameRequired`) therefore pays such a visitor twice: the empty session, thrown away, and the one
// with the start form. That is two of the 10 new sessions an hour an address has.
//
// Ported from the owner's repository Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/widget-embed/src/browser/main.ts
// (`startSession`, `schedule`, `poll`, `post` and `sendText` in `boot`).

import { WidgetClientError, type WidgetErrorCode } from './errors.ts';
import {
  checkProfile,
  checkText,
  isWidgetKey,
  lengthOf,
  parseBaseUrl,
  type WidgetProfile,
} from './input.ts';
import { createMessageList, type OwnMessage, type WidgetMessage } from './messages.ts';
import type { ClockPort, FetchPort, StoragePort } from './ports.ts';
import { createTokenStore } from './store.ts';
import { createTransport, type Outcome } from './transport.ts';
import {
  AFTER_MAX,
  LIST_LIMIT,
  type ListResponse,
  type PostResponse,
  type SessionResponse,
} from './wire.ts';

/** `profile`: only with `nameRequired`; the conversation waits for a `start` with a name. */
export type WidgetStatus =
  | 'idle'
  | 'starting'
  | 'live'
  | 'reconnecting'
  | 'profile'
  | 'refused'
  | 'stopped';

export interface WidgetClientOptions {
  /** The origin of the API. */
  baseUrl: string;
  /** The widget key. */
  key: string;
  storage: StoragePort;
  fetch: FetchPort;
  clock: ClockPort;
  /** 0 to 1: spreads each backoff by 20 % either way. Without it nothing is spread. */
  random?: () => number;
  /**
   * No conversation begins without a name: where a new session would, the status is `profile` and
   * everything waits for `start` with one.
   */
  nameRequired?: boolean;
}

export interface WidgetStart {
  greeting: string;
  resumed: boolean;
  /** The server stored the start form: only a new session does. */
  profileTaken: boolean;
}

export interface WidgetPeek {
  /** The stored session answered. A refusal and a lost connection look alike: both are false. */
  alive: boolean;
  /** Something by the team or the assistant came that the visitor was not shown. */
  unread: boolean;
}

export type WidgetListener = (messages: readonly WidgetMessage[], status: WidgetStatus) => void;

export interface WidgetClient {
  /** This visitor was here before, as far as the storage knows. Makes no call. */
  hasStoredSession(): boolean;
  /** Looks once whether something new came in, and never makes a session. It never rejects. */
  peek(): Promise<WidgetPeek>;
  /** With `nameRequired` it may end in the status `profile`: then it is called again with a name. */
  start(profile?: WidgetProfile): Promise<WidgetStart>;
  send(text: string): Promise<{ messageId: string }>;
  /** Sends a `failed` message again, as a new send in its place. */
  retry(id: string): Promise<{ messageId: string }>;
  /** Takes a `failed` message out of the list. */
  discard(id: string): void;
  /** The listener is called at once, then on each change. Returns the way to end it. */
  onMessages(listener: WidgetListener): () => void;
  /** Starts visible. `true` again means "ask now", for the page's `online` event. */
  setVisible(visible: boolean): void;
  stop(): void;
}

const SECOND = 1000;
const VISIBLE_PAUSE = 3 * SECOND;
const HIDDEN_PAUSE = 30 * SECOND;
const LIST_BACKOFF = { first: 3 * SECOND, most: 60 * SECOND };
const CHECK_BACKOFF = { first: 6 * SECOND, most: 300 * SECOND };
/** A send asks for a session check no sooner than this after the last one. */
const CHECK_APART = 3 * SECOND;
/** Pages of a long conversation asked for without a pause: a cursor that moves for ever is no loop. */
const PAGES_AT_ONCE = 50;
const RENEW_AFTER = 12 * 60 * 60 * SECOND;

/** One pause of its own length, never a comparison of two readings of the clock. */
class Timer {
  private handle: { id?: unknown } | null = null;
  private readonly clock: ClockPort;

  constructor(clock: ClockPort) {
    this.clock = clock;
  }

  get running(): boolean {
    return this.handle !== null;
  }

  set(ms: number, run: () => void): void {
    this.clear();
    const handle: { id?: unknown } = {};
    this.handle = handle;
    handle.id = this.clock.setTimeout(() => {
      if (this.handle !== handle) return;
      this.handle = null;
      run();
    }, ms);
  }

  clear(): void {
    if (this.handle) this.clock.clearTimeout(this.handle.id);
    this.handle = null;
  }
}

/** A message waiting for its turn or its answer. */
interface Job {
  own: OwnMessage;
  /** It was refused once and goes out a second and last time. */
  second: boolean;
  resolve(value: PostResponse): void;
  reject(error: WidgetClientError): void;
}

/** Everything between one `start` and its end. An answer for a run that is over changes nothing. */
interface Run {
  /** The first session call was good. */
  started: boolean;
  /** Nothing goes out until `start` is called with a name. */
  held: boolean;
  abort: AbortController;
  jobs: Job[];
  posting: boolean;
  /** The list under way. */
  listing: AbortController | null;
  /** Ask again as soon as the list under way, or its `retry-after`, is over. */
  askAgain: boolean;
  /** Lists in a row that said there is more. */
  pages: number;
  /** The first list of a new session went out without a pause: the next check waits for it. */
  owed: boolean;
  /** Lists in a row that ended `unreachable` or `server`, and `unreachable` alone. */
  failures: number;
  unreachable: number;
  /** No list was answered or failed since the last good session call. */
  unlisted: boolean;
  pollPause: Timer;
  /** Runs during a `retry-after` of the list. */
  pollHold: Timer;
  /** A session call is under way. */
  checking: boolean;
  /** Sends and lists wait for a good session call. */
  recovering: boolean;
  /** The session call stands before a poll or send that was due. */
  renewing: boolean;
  checks: number;
  checkedAt: number;
  /** The wait after a session check. */
  checkPause: Timer;
  /** That wait is a `retry-after`. */
  checkLimited: boolean;
  /** Someone asked during the session call under way: if it fails, the next one comes soon. */
  checkSoon: boolean;
}

/** What the last session call left to answer `start` from. */
interface SessionInfo {
  greeting: string;
  resumed: boolean;
  /** The details the server stored with the session, as far as this client knows. */
  stored: WidgetProfile | null;
}

const sameMessages = (a: readonly WidgetMessage[], b: readonly WidgetMessage[]): boolean =>
  a.length === b.length &&
  a.every((m, i) => {
    const n = b[i] as WidgetMessage;
    return (
      m.id === n.id &&
      m.state === n.state &&
      m.body === n.body &&
      m.at === n.at &&
      m.author === n.author
    );
  });

const isEmpty = (p: WidgetProfile): boolean => Object.keys(p).length === 0;
const sameProfile = (a: WidgetProfile, b: WidgetProfile): boolean =>
  a.name === b.name && a.email === b.email && a.phone === b.phone;

function errorOf(
  outcome: Exclude<Outcome<unknown>, { kind: 'ok' }>,
  localId?: string,
): WidgetClientError {
  const code: WidgetErrorCode = outcome.kind === 'aborted' ? 'stopped' : outcome.kind;
  return new WidgetClientError(code, {
    ...(outcome.kind === 'limited' ? { retryAfterMs: outcome.retryAfterMs } : {}),
    ...(localId === undefined ? {} : { localId }),
  });
}

export function createWidgetClient(options: WidgetClientOptions): WidgetClient {
  const { key, clock, random = () => 0.5, nameRequired = false } = options;
  const origin = parseBaseUrl(options.baseUrl);
  if (!isWidgetKey(key)) throw new TypeError('invalid_key');
  const store = createTokenStore({ storage: options.storage, origin, key });
  const transport = createTransport({ origin, fetch: options.fetch, clock });
  const list = createMessageList();

  let status: WidgetStatus = 'idle';
  let visible = true;
  let run: Run | null = null;
  let starting: Promise<SessionInfo> | null = null;
  let info: SessionInfo | null = null;
  /** The start form, for this and any later new session. */
  let profile: WidgetProfile = {};
  let token: string | null = null;
  let cursor = '';
  /** The walk through the list has reached its end at `cursor`, unless that is empty again. */
  let caughtUp = false;
  /** The stored entry of that moment: when it differs, another tab may have been further since. */
  let storedThen = '';
  /** The last page held something: behind a message on its way, `cursor` does not cover it. */
  let beyond = false;
  /** When the last session call was good. */
  let sessionAt = 0;
  /** A new session no messages call has worked with yet: until one does, no check may make another. */
  let unproven = false;
  let peeking: { answer: Promise<WidgetPeek>; abort: AbortController } | null = null;

  // --- The listeners ---------------------------------------------------------------------------

  const listeners = new Set<{ listener: WidgetListener }>();
  let told: { messages: WidgetMessage[]; status: WidgetStatus } = { messages: [], status };
  let telling = false;
  let changed = false;

  const tell = ({ listener }: { listener: WidgetListener }): void => {
    try {
      listener(
        told.messages.map((m) => ({ ...m })),
        told.status,
      );
    } catch {
      // The page's own fault; the others and the conversation go on.
    }
  };

  /** Tells the listeners when something changed. A listener may call the client again. */
  const publish = (): void => {
    changed = true;
    if (telling) return;
    telling = true;
    try {
      while (changed) {
        changed = false;
        const messages = list.view();
        if (status === told.status && sameMessages(messages, told.messages)) continue;
        told = { messages, status };
        for (const entry of [...listeners]) {
          // What a listener changed is told next, to all, instead of the older state.
          if (changed) break;
          if (listeners.has(entry)) tell(entry);
        }
      }
    } finally {
      telling = false;
    }
  };

  // --- Pauses ----------------------------------------------------------------------------------

  const backoff = ({ first, most }: { first: number; most: number }, times: number): number =>
    Math.min(first * 2 ** times, most) * (0.8 + 0.4 * random());

  const usualPause = (): number => (visible ? VISIBLE_PAUSE : HIDDEN_PAUSE);

  const listPause = (r: Run): number =>
    r.failures === 0
      ? usualPause()
      : Math.max(backoff(LIST_BACKOFF, r.failures - 1), visible ? 0 : HIDDEN_PAUSE);

  const pollAfter = (r: Run, ms: number): void => r.pollPause.set(ms, () => poll(r));

  /** The session ends 24 hours after its last call; a clock that went backwards counts as due. */
  const renewDue = (): boolean => {
    const age = clock.now() - sessionAt;
    return age < 0 || age >= RENEW_AFTER;
  };

  // --- The end of a run ------------------------------------------------------------------------

  const end = (r: Run, code: 'stopped' | 'refused'): void => {
    run = null;
    starting = null;
    status = code;
    for (const timer of [r.pollPause, r.pollHold, r.checkPause]) timer.clear();
    r.jobs.forEach((job, index) => {
      // Only the first can be under way; the server may have it.
      list.fail(job.own, r.posting && index === 0);
      job.reject(new WidgetClientError(code, { localId: job.own.id }));
    });
    r.jobs = [];
    r.listing?.abort();
    r.abort.abort();
  };

  // --- The session -----------------------------------------------------------------------------

  interface Asked {
    outcome: Outcome<SessionResponse>;
    /** The start form that went with it. */
    sent: WidgetProfile;
    /** A new session without the name the page wants. */
    nameless: boolean;
  }

  async function askSession(r: Run, offered: string | null): Promise<Asked> {
    const sent = profile;
    const outcome = await transport.session(
      { key, ...(offered === null ? {} : { token: offered }), ...sent },
      r.abort.signal,
    );
    const nameless =
      nameRequired && outcome.kind === 'ok' && !outcome.value.resumed && sent.name === undefined;
    // The name came during the call.
    if (nameless && profile.name !== undefined) return askSession(r, null);
    return { outcome, sent, nameless };
  }

  const storedNow = (): string => `${store.read()} ${store.seen()}`;

  /** Nothing of a nameless new session is used: everything waits for a `start` with a name. */
  const hold = (r: Run, greeting: string, offered: string | null): SessionInfo => {
    // The token offered is dead; one another tab has stored since is not ours to take away.
    if (store.read() === offered) store.clear();
    // A send under way with the old token must not lead to a session check.
    token = null;
    info = null;
    list.forget();
    cursor = '';
    // The other two pauses ended with the check.
    r.pollHold.clear();
    r.held = true;
    r.recovering = false;
    r.renewing = false;
    r.owed = false;
    r.failures = 0;
    r.unreachable = 0;
    r.checks = 0;
    status = 'profile';
    return { greeting, resumed: false, stored: null };
  };

  /** A good session call: which conversation goes on, and from where. */
  const accept = (
    r: Run,
    value: SessionResponse,
    offered: string | null,
    sent: WidgetProfile,
  ): SessionInfo => {
    const { greeting, resumed } = value;
    if (!resumed) {
      list.forget();
      cursor = '';
      unproven = true;
    } else if (offered !== token) {
      list.doubt();
      cursor = '';
    }
    token = value.token;
    store.write(token, resumed ? store.seen() : null);
    r.held = false;
    sessionAt = clock.now();
    r.unlisted = true;
    status = 'live';
    if (!resumed) info = { greeting, resumed, stored: sent };
    else if (!r.started || !info) info = { greeting, resumed, stored: null };
    else info = { ...info, greeting };
    return info;
  };

  /** The first session call of a run, and the one that ends the wait for a name. */
  async function open(r: Run): Promise<SessionInfo> {
    const offered = store.read();
    const { outcome, sent, nameless } = await askSession(r, offered);
    if (run !== r) throw new WidgetClientError('stopped');
    starting = null;
    if (r.held) status = 'profile';
    if (outcome.kind !== 'ok') {
      if (outcome.kind === 'refused') end(r, 'refused');
      else if (!r.held) {
        run = null;
        status = 'idle';
      }
      publish();
      throw errorOf(outcome);
    }
    const answer = nameless
      ? hold(r, outcome.value.greeting, offered)
      : accept(r, outcome.value, offered, sent);
    r.started = true;
    poll(r);
    pump(r);
    publish();
    return answer;
  }

  /** No list runs or waits beside a session check. */
  const endList = (r: Run): void => {
    r.pollPause.clear();
    r.listing?.abort();
    r.listing = null;
    r.askAgain = false;
  };

  /** One session call of a running conversation. */
  async function check(r: Run): Promise<void> {
    if (r.checking) return;
    r.checking = true;
    r.checkPause.clear();
    endList(r);
    // Another tab may have a newer session.
    const offered = store.read() ?? token;
    const { outcome, sent, nameless } = await askSession(r, offered);
    if (run !== r) return;
    r.checking = false;
    r.checkedAt = clock.now();
    r.checkLimited = outcome.kind === 'limited';
    if (outcome.kind === 'refused') {
      end(r, 'refused');
      return publish();
    }
    const soon = r.checkSoon && outcome.kind !== 'ok';
    r.checkSoon = false;
    if (outcome.kind === 'ok' && nameless) {
      hold(r, outcome.value.greeting, offered);
      return publish();
    }
    let wait: number;
    if (outcome.kind === 'limited') wait = Math.max(outcome.retryAfterMs, CHECK_BACKOFF.first);
    else {
      wait = backoff(CHECK_BACKOFF, r.checks++);
      if (soon) wait = CHECK_APART;
    }
    r.checkPause.set(wait, () => {
      if (r.recovering) void check(r);
    });
    if (outcome.kind === 'ok') {
      accept(r, outcome.value, offered, sent);
      r.recovering = false;
      // A new session is tried at once: one that ends before it ever worked is not replaced.
      r.owed = unproven;
      if (r.renewing || unproven) poll(r);
      else pollAfter(r, listPause(r));
      r.renewing = false;
      pump(r);
    } else {
      r.recovering = true;
      status = 'reconnecting';
    }
    publish();
  }

  const recover = (r: Run): void => {
    if (r.recovering) return;
    r.recovering = true;
    status = 'reconnecting';
    if (!r.owed) return void check(r);
    // Sessions that end again and again make no more calls than a healthy page.
    r.owed = false;
    endList(r);
    r.checkPause.set(CHECK_BACKOFF.first, () => void check(r));
  };

  const renew = (r: Run): void => {
    r.renewing = true;
    void check(r);
  };

  /** Someone waits for the session check: it comes now, or as soon as it may. */
  const hurry = (r: Run): void => {
    if (r.checking) {
      // The call under way may have begun before the network was back.
      r.checkSoon = true;
      return;
    }
    if (r.checkLimited) return;
    const since = clock.now() - r.checkedAt;
    if (since < 0 || since >= CHECK_APART) void check(r);
    else r.checkPause.set(CHECK_APART - since, () => void check(r));
  };

  // --- The list --------------------------------------------------------------------------------

  /** Asks for the list now, or as soon as it may. */
  function poll(r: Run): void {
    if (run !== r || r.held || r.recovering || r.checking) return;
    if (r.listing || r.pollHold.running) {
      r.askAgain = true;
      return;
    }
    r.pollPause.clear();
    if (renewDue()) renew(r);
    else void ask(r, token as string);
  }

  async function ask(r: Run, bearer: string): Promise<void> {
    const listing = new AbortController();
    r.listing = listing;
    r.askAgain = false;
    const asked = cursor;
    const outcome = await transport.list(bearer, asked, listing.signal);
    if (run !== r || r.listing !== listing) return;
    r.listing = null;
    if (outcome.kind === 'ok') takeList(r, asked, outcome.value);
    else listFailed(r, outcome);
    publish();
  }

  function takeList(r: Run, asked: string, { items, cursor: given }: ListResponse): void {
    r.failures = 0;
    r.unreachable = 0;
    r.unlisted = false;
    r.checks = 0;
    r.checkPause.clear();
    unproven = false;
    status = 'live';
    // With a longer one every later list would be refused.
    cursor = lengthOf(given) > AFTER_MAX ? asked : given;
    const moved = cursor !== asked;
    const news = list.take(items, moved);
    caughtUp = !moved || items.length < LIST_LIMIT;
    beyond = items.length > 0;
    // At the stored place with nothing beyond it: this page or another has shown all of it.
    if (visible || (!beyond && cursor === store.seen())) list.show();
    // A page closed on the way must not leave an older place than the one stored.
    if (visible && caughtUp) store.see(cursor);
    if (caughtUp) storedThen = storedNow();
    // Repeats behind a message that is stuck are no reason to ask without a pause.
    r.pages = moved && (items.length === 0 || news) ? r.pages + 1 : 0;
    if (r.askAgain || (r.pages > 0 && r.pages <= PAGES_AT_ONCE)) poll(r);
    else pollAfter(r, usualPause());
  }

  function listFailed(r: Run, outcome: Exclude<Outcome<ListResponse>, { kind: 'ok' }>): void {
    if (outcome.kind === 'refused') {
      if (r.unlisted || unproven) end(r, 'refused');
      else recover(r);
      return;
    }
    r.unlisted = false;
    r.unreachable = outcome.kind === 'unreachable' ? r.unreachable + 1 : 0;
    if (outcome.kind === 'limited') {
      const wait = outcome.retryAfterMs;
      r.pollHold.set(wait, () => {
        if (r.askAgain) poll(r);
      });
      pollAfter(r, Math.max(wait, usualPause()));
      return;
    }
    r.failures++;
    if (r.unreachable >= 2) {
      if (unproven) status = 'reconnecting';
      else if (!r.checkPause.running) {
        recover(r);
        return;
      }
    }
    if (r.askAgain) poll(r);
    else pollAfter(r, listPause(r));
  }

  // --- Sending ---------------------------------------------------------------------------------

  /** Sends the first waiting message, unless one is under way or the session has to come first. */
  function pump(r: Run): void {
    const job = r.jobs[0];
    if (run !== r || !job || r.held || r.posting || r.recovering || r.checking) return;
    if (renewDue()) renew(r);
    else void post(r, job, token as string);
  }

  async function post(r: Run, job: Job, bearer: string): Promise<void> {
    r.posting = true;
    list.begin(job.own);
    const outcome = await transport.post(bearer, job.own.body, r.abort.signal);
    if (run !== r) return;
    r.posting = false;
    // A refusal proves that nothing was stored. A second try needs a session that can differ.
    if (outcome.kind === 'refused' && !job.second && (bearer !== token || !unproven)) {
      job.second = true;
      if (bearer === token) recover(r);
      pump(r);
      return publish();
    }
    r.jobs.shift();
    if (outcome.kind === 'ok') {
      if (bearer === token) {
        unproven = false;
        if (!r.recovering) status = 'live';
      }
      list.answered(job.own, outcome.value.messageId);
      job.resolve(outcome.value);
    } else {
      const answerLost = outcome.kind === 'unreachable' || outcome.kind === 'server';
      list.fail(job.own, answerLost);
      job.reject(errorOf(outcome, job.own.id));
      if (answerLost) poll(r);
    }
    pump(r);
    publish();
  }

  const running = (): Run => {
    if (!run?.started) throw new WidgetClientError('not_started');
    return run;
  };

  const enqueue = (r: Run, own: OwnMessage): Promise<PostResponse> =>
    new Promise((resolve, reject) => {
      r.jobs.push({ own, second: false, resolve, reject });
      if (r.recovering || r.checking) hurry(r);
      else pump(r);
      publish();
    });

  // --- A look without a session ----------------------------------------------------------------

  /** During a conversation; null without one. */
  const remembered = (): WidgetPeek | null =>
    run?.started && !run.held
      ? { alive: true, unread: (beyond || store.seen() !== cursor) && list.unread() }
      : null;

  async function look(signal: AbortSignal): Promise<WidgetPeek> {
    const bearer = store.read();
    if (bearer === null) return { alive: false, unread: false };
    const outcome = await transport.list(bearer, store.seen() ?? '', signal);
    // A conversation that began meanwhile knows better.
    const known = remembered();
    if (known) return known;
    if (outcome.kind !== 'ok') return { alive: false, unread: false };
    return { alive: true, unread: outcome.value.items.some((i) => i.author !== 'customer') };
  }

  // --- What the page calls ---------------------------------------------------------------------

  async function begin(given: WidgetProfile | undefined): Promise<WidgetStart> {
    const checked = checkProfile(given);
    if (run?.held && !starting && checked.name === undefined) {
      throw new WidgetClientError('invalid_input', { field: 'name' });
    }
    if (!isEmpty(checked)) profile = checked;
    const mine = profile;
    let answer = run?.started && !run.held ? info : null;
    if (!answer) {
      let shared = starting;
      if (!shared) {
        run ??= {
          started: false,
          held: false,
          abort: new AbortController(),
          jobs: [],
          posting: false,
          listing: null,
          askAgain: false,
          pages: 0,
          owed: false,
          failures: 0,
          unreachable: 0,
          unlisted: true,
          pollPause: new Timer(clock),
          pollHold: new Timer(clock),
          checking: false,
          recovering: false,
          renewing: false,
          checks: 0,
          checkedAt: Number.NEGATIVE_INFINITY,
          checkPause: new Timer(clock),
          checkLimited: false,
          checkSoon: false,
        };
        shared = open(run);
        starting = shared;
        status = 'starting';
        publish();
      }
      answer = await shared;
    }
    const { greeting, resumed, stored } = answer;
    const profileTaken = stored !== null && !isEmpty(mine) && sameProfile(mine, stored);
    return { greeting, resumed, profileTaken };
  }

  return {
    hasStoredSession: () => store.read() !== null,
    async peek() {
      const known = remembered();
      if (known) return known;
      if (!peeking) {
        const abort = new AbortController();
        const mine = {
          abort,
          answer: look(abort.signal)
            .catch(() => ({ alive: false, unread: false }))
            .finally(() => {
              if (peeking === mine) peeking = null;
            }),
        };
        peeking = mine;
      }
      return peeking.answer;
    },
    async start(given) {
      const before = run;
      try {
        return await begin(given);
      } catch (error) {
        if (error instanceof WidgetClientError) throw error;
        // A built-in the page has replaced does not do its work: nothing may go on unseen.
        starting?.catch(() => {});
        // Only the run of this call: a conversation that was there goes on.
        if (run && run !== before) {
          end(run, 'stopped');
          status = 'idle';
        }
        throw new WidgetClientError('unreachable');
      }
    },
    async send(text) {
      const r = running();
      const body = checkText(text);
      return enqueue(r, list.add(body, new Date(clock.now()).toISOString()));
    },
    async retry(id) {
      const r = running();
      const own = list.failed(id);
      if (!own) throw new WidgetClientError('invalid_input');
      list.again(own);
      return enqueue(r, own);
    },
    discard(id) {
      const own = list.failed(id);
      if (!own) return;
      list.remove(own);
      publish();
    },
    onMessages(listener) {
      const entry = { listener };
      listeners.add(entry);
      tell(entry);
      return () => {
        listeners.delete(entry);
      };
    },
    setVisible(value) {
      const same = value === visible;
      visible = value;
      const r = run;
      if (!r?.started) return;
      if (value) {
        list.show();
        if (caughtUp && storedNow() === storedThen) store.see(cursor);
        if (r.recovering || r.checking) hurry(r);
        else poll(r);
      } else if (!same && r.pollPause.running) {
        pollAfter(r, listPause(r));
      }
    },
    stop() {
      peeking?.abort.abort();
      peeking = null;
      if (run) end(run, 'stopped');
      status = 'stopped';
      publish();
    },
  };
}
