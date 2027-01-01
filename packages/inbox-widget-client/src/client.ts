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

import { WidgetClientError } from './errors.ts';
import { checkFile, type FileFacts } from './files.ts';
import {
  checkProfile,
  checkText,
  fault,
  isWidgetKey,
  lengthOf,
  parseBaseUrl,
  type WidgetProfile,
} from './input.ts';
import {
  createMessageList,
  type OwnMessage,
  type WidgetMessage,
  type WidgetMessageFile,
} from './messages.ts';
import {
  CHECK_APART,
  CHECK_BACKOFF_FIRST,
  CHECK_BACKOFF_MOST,
  HIDDEN_PAUSE,
  LIST_BACKOFF_FIRST,
  LIST_BACKOFF_MOST,
  PAGES_AT_ONCE,
  RENEW_AFTER,
  VISIBLE_PAUSE,
} from './pace.ts';
import type { ClockPort, FetchPort, StoragePort } from './ports.ts';
import { createTokenStore } from './store.ts';
import { createTransport, errorOf, type Failure, type Outcome } from './transport.ts';
import { createUploads, type Upload, type UploadPorts } from './upload.ts';
import {
  AFTER_MAX,
  LIST_LIMIT,
  type ListResponse,
  type PostResponse,
  type SessionResponse,
  TOKEN_TTL_MS,
} from './wire.ts';

/** `profile`: only with `nameRequired`; the conversation waits for a `start` with a name. */
export type WidgetStatus =
  | 'idle'
  | 'starting'
  | 'live'
  | 'reconnecting'
  | 'profile'
  | 'refused'
  | 'closed'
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
  /** What sending a file takes. Without it, as on a page that is not secure, none can be sent. */
  upload?: UploadPorts;
}

/** A file to send. The browser's `File` has all but `bytes`. */
export interface WidgetFile extends FileFacts {
  /** Read once for each attempt, and let go of after it. */
  bytes(): Promise<Uint8Array>;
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

/**
 * `whole`: the list has been read to its end, so what comes later is new and no history. A list
 * that is empty or ends with a full page shows it in no other way.
 */
export type WidgetListener = (
  messages: readonly WidgetMessage[],
  status: WidgetStatus,
  whole: boolean,
) => void;

export interface WidgetClient {
  /** This visitor was here before, as far as the storage knows. Makes no call. */
  hasStoredSession(): boolean;
  /** Looks once whether something new came in, and never makes a session. It never rejects. */
  peek(): Promise<WidgetPeek>;
  /** With `nameRequired` it may end in the status `profile`: then it is called again with a name. */
  start(profile?: WidgetProfile): Promise<WidgetStart>;
  send(text: string): Promise<{ messageId: string }>;
  /** Sends one file, with a text or alone. Files go one after another, beside the texts. */
  sendFile(file: WidgetFile, text?: string): Promise<{ messageId: string }>;
  /**
   * Stops a file on its way: it is then `failed`. Once its message is under way it is too late, and
   * the answer tells what became of it.
   */
  cancelFile(id: string): void;
  /** Sends a `failed` message again, as a new send in its place. */
  retry(id: string): Promise<{ messageId: string }>;
  /** Takes a `failed` or `unknown` message out of the list. */
  discard(id: string): void;
  /** The listener is called at once, then on each change. Returns the way to end it. */
  onMessages(listener: WidgetListener): () => void;
  /** Starts visible. `true` again means "ask now", for the page's `online` event. */
  setVisible(visible: boolean): void;
  stop(): void;
}

const nothing = (): WidgetPeek => ({ alive: false, unread: false });

/** One pause of its own length, never a comparison of two readings of the clock. */
function createTimer(clock: ClockPort) {
  let current: { id?: unknown } | null = null;
  const clear = (): void => {
    if (current) clock.clearTimeout(current.id);
    current = null;
  };
  return {
    running: () => current !== null,
    set(ms: number, run: () => void): void {
      clear();
      const mine: { id?: unknown } = {};
      current = mine;
      mine.id = clock.setTimeout(() => {
        if (current !== mine) return;
        current = null;
        run();
      }, ms);
    },
    clear,
  };
}
/** A message waiting for its turn or its answer. */
interface Job {
  own: OwnMessage;
  /** It was refused once and goes out a second and last time. */
  second: boolean;
  resolve(value: PostResponse): void;
  reject(error: WidgetClientError): void;
}

/** A file and its message. It leaves `files` when it was sent, failed or was given up. */
interface FileJob extends Job {
  abort: AbortController;
}

/**
 * Everything between one `start` and its end; an absent member is false. An answer for a run that is
 * over changes nothing.
 */
interface Run {
  /** The first session call was good. */
  started?: boolean;
  /** Nothing goes out until `start` is called with a name. */
  held?: boolean;
  abort: AbortController;
  jobs: Job[];
  posting?: boolean;
  /** The files that wait or are under way; the message of the first also stands in `jobs`. */
  files: FileJob[];
  /** The first of them is brought to the server, or the end of its last call is waited for. */
  bringing?: boolean;
  /** Tells a file that waits for its turn to look again. */
  wake?: () => void;
  /** The list under way. */
  listing?: AbortController | null;
  /** Ask again as soon as the list under way, or its `retry-after`, is over. */
  askAgain?: boolean;
  /** Lists in a row that said there is more. */
  pages: number;
  /** The first list of a new session went out without a pause: the next check waits for it. */
  owed: boolean;
  /** Lists in a row that ended `unreachable` or `server`, and `unreachable` alone. */
  failures: number;
  unreachable: number;
  /** No list was answered or failed since the last good session call. */
  unlisted: boolean;
  /** A session call is under way. */
  checking?: boolean;
  /** Sends and lists wait for a good session call. */
  recovering: boolean;
  /** The session call stands before a poll or send that was due. */
  renewing: boolean;
  checks: number;
  checkedAt: number;
  /** The wait after it is a `retry-after`. */
  checkLimited?: boolean;
  /** Someone asked during the session call under way: if it fails, the next one comes soon. */
  checkSoon?: boolean;
}

/** What the last session call left to answer `start` from. */
interface SessionInfo {
  greeting: string;
  resumed: boolean;
  /** The details the server stored with the session, as far as this client knows. */
  stored: WidgetProfile | null;
}

const same = <T>(a: T, b: T, members: readonly (keyof T)[]): boolean =>
  members.every((member) => a[member] === b[member]);

/** Without `file`: it never changes while the id stays. */
const sameMessages = (a: readonly WidgetMessage[], b: readonly WidgetMessage[]): boolean =>
  a.length === b.length &&
  a.every((m, i) => same(m, b[i] as WidgetMessage, ['id', 'state', 'body', 'at', 'author']));

/** What a run knows of trouble before there was any. */
const FRESH = {
  recovering: false,
  renewing: false,
  owed: false,
  failures: 0,
  unreachable: 0,
  checks: 0,
};

const isEmpty = (p: WidgetProfile): boolean => Object.keys(p).length === 0;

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
  // The pauses of the run; its end ends them.
  const pollPause = createTimer(clock);
  /** Runs during a `retry-after` of the list. */
  const pollHold = createTimer(clock);
  /** The wait after a session check. */
  const checkPause = createTimer(clock);
  let starting: Promise<SessionInfo> | null = null;
  let info: SessionInfo | null = null;
  /** The start form, for this and any later new session. */
  let profile: WidgetProfile = {};
  let token: string | null = null;
  let cursor = '';
  /** The walk through the list has reached its end at `cursor`; a new conversation is all read. */
  let caughtUp = false;
  /** The stored entry of that moment: when it differs, another tab may have been further since. */
  let storedThen = '';
  /** The last page held something: behind a message on its way, `cursor` does not cover it. */
  let beyond = false;
  /** When the last session call was good. */
  let sessionAt = 0;
  /** The token of this browser, and since when it is known here: it lives no longer than a day. */
  let met: string | null = null;
  let metAt = 0;
  /** By how much the visitor's clock was ahead of the server's then. */
  let ahead = 0;
  /** A new session no messages call has worked with yet: until one does, no check may make another. */
  let unproven = false;
  let peeking: { answer: Promise<WidgetPeek>; abort: AbortController } | null = null;

  const uploads = createUploads(
    // Without them no file comes in.
    options.upload as UploadPorts,
    transport,
    clock,
    list,
    () => clock.now() - ahead,
  );

  // --- The listeners ---------------------------------------------------------------------------

  const listeners = new Set<{ listener: WidgetListener }>();
  let told = { messages: [] as WidgetMessage[], status: status as WidgetStatus, whole: false };
  let telling = false;
  let changed = false;

  const tell = ({ listener }: { listener: WidgetListener }): void => {
    try {
      listener(
        told.messages.map((m) => ({ ...m })),
        told.status,
        told.whole,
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
        const as = { messages, status, whole: caughtUp };
        if (same(as, told, ['status', 'whole']) && sameMessages(messages, told.messages)) continue;
        told = as;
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

  const meet = (): void => {
    const now = store.read() ?? token;
    if (now !== met) metAt = now === token ? sessionAt : clock.now();
    met = now;
  };

  // --- Pauses ----------------------------------------------------------------------------------

  const backoff = (first: number, most: number, times: number): number =>
    Math.min(first * 2 ** times, most) * (0.8 + 0.4 * random());

  const usualPause = (): number => (visible ? VISIBLE_PAUSE : HIDDEN_PAUSE);

  const listPause = (r: Run): number =>
    r.failures === 0
      ? usualPause()
      : Math.max(
          backoff(LIST_BACKOFF_FIRST, LIST_BACKOFF_MOST, r.failures - 1),
          visible ? 0 : HIDDEN_PAUSE,
        );

  const pollAfter = (r: Run, ms: number): void => pollPause.set(ms, () => poll(r));

  /** The session ends 24 hours after its last call; a clock that went backwards counts as due. */
  const renewDue = (): boolean => {
    const age = clock.now() - sessionAt;
    return age < 0 || age >= RENEW_AFTER;
  };

  /** A message leaves the queues without a good answer; the server may have it if that was lost. */
  const lose = (r: Run, job: Job, failure: Failure, answerLost?: boolean): void => {
    leave(r, job);
    list.fail(job.own, answerLost);
    job.reject(errorOf(failure, job.own.id));
  };

  const leave = (r: Run, job: Job): void => {
    r.jobs = r.jobs.filter((j) => j !== job);
    r.files = r.files.filter((j) => j !== job);
  };

  /** No list and no message may go out. */
  const blocked = (r: Run) => run !== r || r.held || r.recovering || r.checking;

  // --- The end of a run ------------------------------------------------------------------------

  const end = (r: Run, code: 'stopped' | 'refused' | 'closed'): void => {
    run = null;
    starting = null;
    status = code;
    for (const timer of [pollPause, pollHold, checkPause]) timer.clear();
    for (const file of r.files) file.abort.abort();
    // Only the first can be under way; the server may have it.
    const underWay = r.posting ? r.jobs[0] : null;
    if (underWay) uploads.answered(underWay.own, 'aborted');
    for (const job of new Set([...r.jobs, ...r.files])) {
      lose(r, job, { kind: code }, job === underWay);
    }
    r.wake?.();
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
      { key, ...(offered && { token: offered }), ...sent },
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
    caughtUp = false;
    // The other two pauses ended with the check.
    pollHold.clear();
    Object.assign(r, FRESH, { held: true });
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
      caughtUp = true;
      unproven = true;
    } else if (offered !== token) {
      list.doubt();
      cursor = '';
      caughtUp = false;
    }
    token = value.token;
    store.write(token, resumed ? store.seen() : null);
    r.held = false;
    sessionAt = clock.now();
    ahead = sessionAt + TOKEN_TTL_MS - Date.parse(value.expiresAt);
    r.unlisted = true;
    status = 'live';
    const goesOn = resumed && r.started ? info : null;
    info = goesOn ? { ...goesOn, greeting } : { greeting, resumed, stored: resumed ? null : sent };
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
      if (outcome.kind === 'refused' || outcome.kind === 'closed') end(r, outcome.kind);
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
    pollPause.clear();
    r.listing?.abort();
    r.listing = null;
    r.askAgain = false;
  };

  /**
   * Its session has ended, and the next one needs a name nobody here can be asked for now. Every tab
   * that slept for a day, or had no network for one, would else spend one of the new sessions an
   * address has.
   */
  const asleep = (): boolean => {
    meet();
    return !visible && nameRequired && !profile.name && clock.now() - metAt >= TOKEN_TTL_MS;
  };

  /** One session call of a running conversation. */
  async function check(r: Run): Promise<void> {
    if (r.checking) return;
    if (asleep()) {
      // Until it is seen, or another tab has a newer session. The wait of a 429 is over by now.
      r.checkLimited = false;
      checkPause.set(HIDDEN_PAUSE, () => void check(r));
      return;
    }
    r.checking = true;
    checkPause.clear();
    endList(r);
    // Another tab may have a newer session.
    const offered = store.read() ?? token;
    const { outcome, sent, nameless } = await askSession(r, offered);
    if (run !== r) return;
    r.checking = false;
    r.checkedAt = clock.now();
    r.checkLimited = outcome.kind === 'limited';
    if (outcome.kind === 'refused' || outcome.kind === 'closed') {
      end(r, outcome.kind);
      return publish();
    }
    const soon = r.checkSoon && outcome.kind !== 'ok';
    r.checkSoon = false;
    if (outcome.kind === 'ok' && nameless) {
      hold(r, outcome.value.greeting, offered);
      return publish();
    }
    let wait: number;
    if (outcome.kind === 'limited') wait = Math.max(outcome.retryAfterMs, CHECK_BACKOFF_FIRST);
    else {
      wait = backoff(CHECK_BACKOFF_FIRST, CHECK_BACKOFF_MOST, r.checks++);
      if (soon) wait = CHECK_APART;
    }
    checkPause.set(wait, () => {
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
    checkPause.set(CHECK_BACKOFF_FIRST, () => void check(r));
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
    else checkPause.set(CHECK_APART - since, () => void check(r));
  };

  // --- The list --------------------------------------------------------------------------------

  /** Asks for the list now, or as soon as it may. */
  function poll(r: Run): void {
    if (blocked(r)) return;
    if (r.listing || pollHold.running()) {
      r.askAgain = true;
      return;
    }
    pollPause.clear();
    if (ready(r)) void ask(r, token as string);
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
    checkPause.clear();
    unproven = false;
    status = 'live';
    meet();
    // With a longer one every later list would be refused.
    cursor = lengthOf(given) > AFTER_MAX ? asked : given;
    const moved = cursor !== asked;
    const news = list.take(items, moved);
    caughtUp = !moved || items.length < LIST_LIMIT;
    beyond = items.length > 0;
    // At the stored place with nothing beyond it: this page or another has shown all of it.
    if (visible || (!beyond && cursor === store.seen())) list.show();
    // A page closed on the way must not leave an older place than the one stored.
    if (caughtUp) {
      store.see(cursor, visible);
      storedThen = storedNow();
    }
    // Repeats behind a message that is stuck are no reason to ask without a pause.
    r.pages = moved && (items.length === 0 || news) ? r.pages + 1 : 0;
    if (r.askAgain || (r.pages > 0 && r.pages <= PAGES_AT_ONCE)) poll(r);
    else pollAfter(r, usualPause());
  }

  function listFailed(r: Run, outcome: Exclude<Outcome<ListResponse>, { kind: 'ok' }>): void {
    if (outcome.kind === 'closed') {
      end(r, 'closed');
      return;
    }
    if (outcome.kind === 'refused') {
      if (r.unlisted || unproven) end(r, 'refused');
      else recover(r);
      return;
    }
    r.unlisted = false;
    r.unreachable = outcome.kind === 'unreachable' ? r.unreachable + 1 : 0;
    if (outcome.kind === 'limited') {
      const wait = outcome.retryAfterMs;
      pollHold.set(wait, () => {
        if (r.askAgain) poll(r);
      });
      pollAfter(r, Math.max(wait, usualPause()));
      return;
    }
    r.failures++;
    if (r.unreachable >= 2) {
      if (unproven) status = 'reconnecting';
      else if (!checkPause.running()) {
        recover(r);
        return;
      }
    }
    if (r.askAgain) poll(r);
    else pollAfter(r, listPause(r));
  }

  // --- Sending ---------------------------------------------------------------------------------

  /** Whether a message may go out now; a session that is due is renewed first. */
  const ready = (r: Run): boolean => {
    if (blocked(r)) return false;
    if (!renewDue()) return true;
    renew(r);
    return false;
  };

  /** Sends the first waiting message, unless one is under way or the session has to come first. */
  function pump(r: Run): void {
    r.wake?.();
    const job = r.jobs[0];
    if (!job || r.posting || !ready(r)) return;
    const link = job.own.upload?.link;
    // A new session cannot send what another one brought up.
    if (link && !list.reaches(link.session)) dropFile(r, job, { kind: 'expired' });
    else void post(r, job, token as string);
  }

  async function post(r: Run, job: Job, bearer: string): Promise<void> {
    r.posting = true;
    list.begin(job.own);
    const { body, upload } = job.own;
    const outcome = await transport.post(bearer, body, r.abort.signal, upload?.link?.fileId);
    if (run !== r) return;
    r.posting = false;
    // Nothing was stored, of this message or of any after it: all of them can be sent again.
    if (outcome.kind === 'closed') {
      end(r, 'closed');
      return publish();
    }
    // A refusal proves that nothing was stored. A second try needs a session that can differ. A
    // file has none: no other session can send it, and its bytes may be what was refused.
    if (outcome.kind === 'refused' && !upload && !job.second && (bearer !== token || !unproven)) {
      job.second = true;
      if (bearer === token) recover(r);
      pump(r);
      return publish();
    }
    uploads.answered(job.own, outcome.kind);
    if (outcome.kind === 'ok') {
      if (bearer === token) {
        unproven = false;
        if (!r.recovering) status = 'live';
      }
      leave(r, job);
      list.answered(job.own, outcome.value.messageId);
      job.resolve(outcome.value);
    } else {
      const answerLost = outcome.kind === 'unreachable' || outcome.kind === 'server';
      lose(r, job, outcome, answerLost);
      if (answerLost) poll(r);
    }
    next(r);
  }

  /** Brings the first file to the server; its message then takes its place among the texts. */
  async function carry(r: Run): Promise<void> {
    const job = r.files[0];
    if (!job || r.bringing || r.jobs.includes(job)) return;
    const { signal } = job.abort;
    r.bringing = true;
    const outcome = await uploads.bring(job.own, signal, r.abort.signal, async (go) => {
      while (!signal.aborted) {
        if (ready(r)) return go(token as string);
        await new Promise<void>((resolve) => {
          r.wake = resolve;
        });
      }
      return { kind: 'aborted' };
    });
    if (run !== r) return;
    r.bringing = false;
    // Given up meanwhile: the next one.
    if (signal.aborted) return carry(r);
    if (outcome.kind === 'closed') {
      end(r, 'closed');
      return publish();
    }
    if (outcome.kind !== 'ok') return dropFile(r, job, outcome);
    r.jobs.push(job);
    pump(r);
    publish();
  }

  /** A file goes no further for now. Nothing of its message was sent. */
  function dropFile(r: Run, job: Job, failure: Failure): void {
    lose(r, job, failure);
    next(r);
  }

  const next = (r: Run): void => {
    pump(r);
    void carry(r);
    publish();
  };

  const running = (): Run => {
    if (!run?.started) throw new WidgetClientError('not_started');
    return run;
  };

  const compose = (body: string, file?: WidgetMessageFile, upload?: Upload): OwnMessage =>
    list.add(body, new Date(clock.now()).toISOString(), file, upload);

  const enqueue = (r: Run, own: OwnMessage): Promise<PostResponse> =>
    new Promise((resolve, reject) => {
      const job: Job = { own, second: false, resolve, reject };
      if (own.upload) {
        r.files.push({ ...job, abort: new AbortController() });
        void carry(r);
      } else r.jobs.push(job);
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
    if (bearer === null) return nothing();
    const outcome = await transport.list(bearer, store.seen() ?? '', signal);
    // A conversation that began meanwhile knows better.
    const known = remembered();
    if (known) return known;
    if (outcome.kind !== 'ok') return nothing();
    return { alive: true, unread: outcome.value.items.some((i) => i.author !== 'customer') };
  }

  // --- What the page calls ---------------------------------------------------------------------

  async function begin(given: WidgetProfile | undefined): Promise<WidgetStart> {
    const checked = checkProfile(given);
    if (run?.held && !starting && checked.name === undefined) {
      throw fault('name');
    }
    if (!isEmpty(checked)) profile = checked;
    const mine = profile;
    let answer = run?.started && !run.held ? info : null;
    if (!answer) {
      let shared = starting;
      if (!shared) {
        run ??= {
          abort: new AbortController(),
          jobs: [],
          files: [],
          pages: 0,
          ...FRESH,
          unlisted: true,
          checkedAt: -Infinity,
        };
        shared = open(run);
        starting = shared;
        status = 'starting';
        publish();
      }
      answer = await shared;
    }
    const { greeting, resumed, stored } = answer;
    const profileTaken =
      stored !== null && !isEmpty(mine) && same(mine, stored, ['name', 'email', 'phone']);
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
            .catch(nothing)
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
      return enqueue(r, compose(body));
    },
    async sendFile(file, text = '') {
      const r = running();
      const { name, type, size } = checkFile(file);
      // An empty field beside the file is no text.
      const body = `${text}`.trim() && checkText(text);
      if (!options.upload) throw fault('file');
      const upload = { type, read: () => file.bytes() };
      return enqueue(r, compose(body, Object.freeze({ name, size }), upload));
    },
    cancelFile(id) {
      const r = run;
      const job = r?.files.find((file) => file.own.id === id);
      if (!r || !job || (r.posting && r.jobs[0] === job)) return;
      job.abort.abort();
      dropFile(r, job, { kind: 'aborted' });
    },
    async retry(id) {
      const r = running();
      const own = list.find(id, 'failed');
      if (!own) throw new WidgetClientError('invalid_input');
      list.again(own);
      return enqueue(r, own);
    },
    discard(id) {
      const own = list.find(id, 'failed') ?? list.find(id, 'unknown');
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
      } else if (!same && pollPause.running()) {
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
