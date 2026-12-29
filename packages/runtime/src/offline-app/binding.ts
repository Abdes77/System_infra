// Offline use of one signed-in profile in one tab (docs/design/part-21.md 2.9, 2.10, 2.12, 2.17,
// 4.3; Q21.38): T21A's queue on IndexedDB and its replayer, bound to the API, the cache and the
// other tabs of the profile.
//
// One writer. The tab that holds the Web Lock `erp.offline.<tenant id>:<user id>` alone writes the
// queue and sends it: the storage of every other tab refuses a write, and what a user changes there
// goes over the channel of the same name to the holder (`route`). After each write the holder tells
// the others, which read the queue again. A request is asked again when another tab takes over; its
// id is the command id of the item it makes, so a change that already reached the queue or the
// server is not made twice. A holder that stops gives the lock back only after its last write
// ended. Without locks or a channel the tab is alone and is the writer.
//
// Who sends (2.17). The replayer sees the connection as `offline` until `me.get` answered, in this
// page and since the connection last returned, that the session is the queue's tenant and user. A
// `me` from the device or from a cache never confirms anything; one that names somebody else stops
// the sending. All tabs of a browser share one session, and a sign-in in another tab changes it
// while the connection stays up; so `me.get` is asked again directly before a send, unless it was
// asked within the last second (`SESSION_FRESH_MS`). Before the first send of each connection
// `offline.check` is asked as well, and again before a change that waited in the queue once that
// answer is a minute old: a device an admin revoked sends nothing it kept (permissions §5.6).
// Every command goes through `records.create`, `records.update` or `records.remove` under the
// session's own rights.
//
// A sign-in that is too old or too weak (`SIGNIN_REQUIRED`; TUI01S14b) ends no session: the change
// stays `pending` in its place, the app is asked once to have the person sign in (`onSignin`), and
// nothing is wiped. The sending goes on when `me.get` names this profile with a newer sign-in, or,
// where the second factor was missing, answers at all (setting it up keeps the sign-in's time). No
// timer tries the refused sign-in again; "send again" does, once. The person may sign in again in a
// tab that does not send: when its page reads `me` it tells the writer, which asks `me.get` itself.
//
// An answer about the whole workspace is none about the change. From a network the workspace does not
// allow (`NETWORK_NOT_ALLOWED`) the sending stops until `me.get` answers again; while its database is
// moved or out of reach (`TENANT_MOVING`, `SERVICE_UNAVAILABLE`) the change waits its back-off. Neither
// fails or drops a queued change, or shows it as a conflict.
//
// Fresh (2.8). Each tab keeps the profile's working sets fresh (`createWorksetFreshness`): on the
// timers of `workset-schedule.ts`, and with each answer of the tenant's change feed (`onFeed`; no
// poller here). A change of its own that the server took is checked as one the feed names, so that a
// start without a connection does not show the record as it was before.
//
// The end (2.16; T21CS10a). A grant that is not `active` (the feature gone counts as `unknown`) goes
// to `applyGrant` of wipe.ts, in every tab (`over`). Revoked by an admin: sending stops first, in
// every tab, and everything of the profile is wiped. Otherwise the replay goes on, and once no change
// is left the writer wipes the queue and the grant; a change that needs the user's attention keeps
// both. Nothing is shown from the device from the moment the answer is heard, also when IndexedDB
// fails the wipe, which is then tried again. An answer counts only when `me.get`, asked after it
// came, still names this profile (`ownSession`), and so do the rows of a check or a download.
//
// Nothing here logs; the offline key goes to `idbQueueStorage` and nowhere else.
import type { TenantContract } from '@erp/api-contract';
import type { ResolvedRecordType } from '@erp/config';
import { newId as freshId } from '@erp/db/id';
import type { RecordRow, Values, ValuesPatch } from '@erp/records/model';
import type { ContractRouterClient } from '@orpc/contract';
import type { QueryClient } from '@tanstack/react-query';
import { markFresh, ownerOf } from '../data/cache.ts';
import { errorCodeOf, OfflineError, RuntimeDataError } from '../data/errors.ts';
import { type FeedChannel, type FeedLocks, onFeed, pageChannel, pageLocks } from '../data/feed.ts';
import { ME_KEY, typeKey } from '../data/keys.ts';
import { isResting, restedSince, restMark } from '../data/live/rest.ts';
import { onRest } from '../data/live/resting.ts';
import { dropRow, replaceRow } from '../data/optimistic.ts';
import { refusesUser } from '../device/boot.ts';
import { retryDelay } from '../offline/backoff.ts';
import { classify } from '../offline/classify.ts';
import type { Connection, ConnectionState } from '../offline/connection.ts';
import type { PendingView } from '../offline/overlay.ts';
import { createOfflineQueue, type OfflineQueue, type QueueProfile } from '../offline/queue.ts';
import { createReplayer, REPLAY_TIMEOUT_MS } from '../offline/replay.ts';
import type { QueueItem, QueueState, QueueStorage, SendOutcome } from '../offline/types.ts';
import {
  fromWireError,
  type Landed,
  type OfflineMessage,
  offlineTabsName,
  type QueueOp,
  readOfflineMessage,
  toWireError,
} from './channel.ts';
import { closeWindow, type OfflineCheckAnswer } from './grant.ts';
import { idbQueueStorage, isRow } from './idb-queue.ts';
import type { OfflineRuntime, SubmitAnswer } from './runtime.ts';
import { createReadSource } from './source.ts';
import { applyGrant, wipeOnPermissions } from './wipe.ts';
import {
  type CheckedSets,
  createWorkingSets,
  createWorksetFreshness,
  type OfflineGrantAnswer,
  type WorkingSetPolicy,
  type WorkingSetSync,
  type WorkingSets,
} from './workset.ts';
import { createWorksetSchedule } from './workset-schedule.ts';

/** Loaded with the binding (`loadOfflineUse`): only a device with a grant needs any of them. */
export { loadGrant, noteSeen, sealsWith, unwrapDeviceKey, wrapDeviceKey } from './grant.ts';
export { createWorkingSets };

/** A request the holder has not answered for this long is asked again. */
const ASK_AGAIN_MS = REPLAY_TIMEOUT_MS + 5_000;
/** How many answered requests the holder remembers, to answer a repeated one from memory. */
const ANSWERS_KEPT = 200;

/** A send begins at most this long after the question whose answer confirmed the session. */
export const SESSION_FRESH_MS = 1_000;
/** A change that waited this long is sent only on an answer about the grant that is not older. */
export const GRANT_FRESH_MS = 60_000;
/** The device's own changes that landed within this time are checked together. */
const LANDED_MS = 1_000;

type Client = ContractRouterClient<TenantContract>;
type Me = Awaited<ReturnType<Client['me']['get']>>;

/** The part of the tenant API the binding calls. */
export interface OfflineApi {
  records: Pick<Client['records'], 'create' | 'update' | 'remove' | 'get'>;
  me: Pick<Client['me'], 'get'>;
  /** Without it nothing renews the window and no working set is kept fresh. */
  offline?: Pick<Client['offline'], 'check'>;
}

export interface StartOfflineOptions {
  api: OfflineApi;
  /** The runtime's query client at this moment, or none yet: rows and re-reads go there. */
  client: () => QueryClient | undefined;
  connection: Connection;
  /** Whose queue it is: the signed-in tenant and user. */
  profile: QueueProfile;
  /** The offline key of the profile's grant (`loadGrant`). */
  offlineKey: CryptoKey;
  /** The record types of the user's configuration, for the lists shown without a connection. */
  recordTypes?: () => readonly ResolvedRecordType[];
  /** The profile's working sets (`createWorkingSets`); without them only the window is renewed. */
  workingSets?: WorkingSets;
  /** Asks `offline.policy`: which working sets the device keeps. Without it none is downloaded. */
  policy?: () => Promise<WorkingSetPolicy>;
  /**
   * Hears every grant the server answers that is not `active`, in place of the wipe rules (2.16):
   * without it the binding applies them itself.
   */
  onGrant?: (grant: OfflineGrantAnswer) => void;
  /** Default: the browser's (`pageLocks`, `pageChannel`); without both the tab is alone. */
  locks?: FeedLocks;
  channel?: FeedChannel;
  now?: () => number;
  newId?: () => string;
  /** The session ended: the queue is kept, and the user signs in again. */
  onAuth: () => void;
  /**
   * A queued change waits because the sign-in is too old (`fresh`) or lacks the second factor: the
   * app asks the person. Called once until the sending goes on again.
   */
  onSignin?: (reason: 'fresh' | 'second-factor') => void;
  /** The server needs a newer build of the app: the queue is kept. */
  onRefresh: () => void;
  /**
   * `me.get` refused the user (`refusesUser`): the queue is kept and the question is asked again.
   * What else is on the device is the app's to wipe, by its own `me.get` (2.16).
   */
  onRefused?: () => void;
}

export type OfflineBinding = OfflineRuntime & {
  /**
   * The queue as this tab sees it. A change made through it is made by the writing tab; only the
   * binding's own replayer marks and settles items.
   */
  queue: OfflineQueue;
  /** Re-checks everything the device keeps; an `active` answer renews the window (2.6, 2.8). */
  recheckAll(): Promise<CheckedSets>;
  /** After an enrolment, and "Update now": re-checks and downloads at once, on any connection. */
  syncNow(): Promise<WorkingSetSync>;
  /** The app's own `me` of this profile: other rights than at the last re-check start one. */
  sawRights(permissionsVersion: number): void;
  /**
   * Ends offline use in this tab; resolves once it writes nothing more and the lock is free. With
   * `signedOut` the profile's other tabs end theirs too, and wipe what they still wrote.
   */
  stop(signedOut?: boolean): Promise<void>;
};

/** A final outcome of a send, with the error the send ended in. */
interface Settled {
  item: QueueItem;
  outcome: SendOutcome;
  error: unknown;
}

/** A submit that follows its item: `seen` until it knows which one, `done` from then on. */
interface Watch {
  seen: Settled[];
  commandId: string | null;
  done: ((settled: Settled | null) => void) | null;
}

/** A change this tab asked for and has no answer to yet. */
interface Asked {
  op: QueueOp;
  /** The holder said that the change is in the queue. */
  taken: { item: QueueItem | null } | null;
  /** Cancels asking again. */
  cancel: () => void;
  resolve: (answer: SubmitAnswer) => void;
  reject: (error: unknown) => void;
}

/** The feature of a tenant whose changes the runtime's feed tells (docs/design/part-06.md). */
const FEED_FEATURE = 'changes.feed';

const noop = (): void => {};

/** What the wipe rules read of a grant. */
type Refusal = Pick<OfflineGrantAnswer, 'state' | 'reason'>;

/** What `offline.check` stands for when the feature is gone (`NOT_FOUND`). */
const FEATURE_GONE: OfflineCheckAnswer = {
  grant: { state: 'unknown', reason: null, until: null, maxDays: 0 },
  permissionsVersion: 0,
  configVersion: 0,
  types: [],
  same: [],
  changed: [],
  checkedAt: '',
};

function safely(callback: () => void): void {
  try {
    callback();
  } catch {
    // The caller's own failure is its own.
  }
}

/**
 * Starts offline use of `profile` in this tab. Resolves once the queue is read; the lock, the
 * server's confirmation and the first send follow by themselves.
 */
export async function startOffline(options: StartOfflineOptions): Promise<OfflineBinding> {
  const { api, connection, profile } = options;
  const { offline } = api;
  const { tenantId, userId } = profile;
  const now = options.now ?? Date.now;
  const makeId = options.newId ?? freshId;
  const name = offlineTabsName(profile);

  let stopped = false;
  /** This tab may write: it holds the lock, or is alone. */
  let writer = false;
  /** The writer has taken over: it answers requests and replays. */
  let ready = false;
  /** The queue takes nothing more and is never sent again: it is wiped, or about to be. */
  let closed = false;
  /** The grant that ended offline use: what is queued is sent first. */
  let leaving: Refusal | null = null;

  // ---------- timers ----------

  const timers = new Set<ReturnType<typeof setTimeout>>();
  /** Runs `work` after `ms` unless the binding stopped; answers the way to cancel it. */
  function later(work: () => void, ms: number): () => void {
    if (stopped) return noop;
    const timer = setTimeout(() => {
      timers.delete(timer);
      work();
    }, ms);
    timers.add(timer);
    return () => {
      timers.delete(timer);
      clearTimeout(timer);
    };
  }

  // ---------- the channel ----------

  function post(message: OfflineMessage): void {
    // A closed channel takes nothing; whoever waits asks the next holder.
    safely(() => channel?.postMessage({ tenantId, userId, ...message }));
  }

  // ---------- the storage: only the writer writes, and every write is told ----------

  const profileName = `${tenantId}:${userId}`;
  const stored = idbQueueStorage({ profile: profileName, key: options.offlineKey });
  /** While the queue is created: its first load must not touch what another tab is sending. */
  let opening = true;
  /** Settles when the storage call under way ended. */
  let writing: Promise<unknown> = Promise.resolve();
  /** The items as last read or written, for what a write says of its types. */
  let known = new Map<number, { typeId: string; state: QueueState }>();
  /** While another tab is the writer: the items this tab has read and not been told are gone. */
  let followed: QueueItem[] = [];
  /** The items the writer said are gone; a read that began before it removed them still has them. */
  const toldGone = new Set<number>();

  function asWriter<T>(work: () => Promise<T>): Promise<T> {
    if (!writer || stopped || closed) return Promise.reject(new OfflineError());
    const run = work();
    writing = run.then(noop, noop);
    return run;
  }

  const storage: QueueStorage = {
    async load() {
      // Ended: what a failed wipe left behind is shown to nobody.
      if (closed) return [];
      const items = await stored.load();
      if (!writer && !opening) {
        // The storage may be ahead of the messages. An item stays until its writer's message says
        // it is gone: the row the server answered came with the message before that one.
        const read = new Set(items.map((i) => i.seq));
        items.push(...followed.filter((i) => !read.has(i.seq) && !toldGone.has(i.seq)));
        followed = items;
      }
      known = new Map(items.map((i) => [i.seq, { typeId: i.typeId, state: i.state }]));
      return items;
    },
    async write(put, remove) {
      if (opening) return;
      await asWriter(() => stored.write(put, remove));
      // A command that left the queue, or whose send ended, may have changed the server's rows.
      const types = new Set<string>();
      for (const seq of remove) {
        const was = known.get(seq);
        if (was) types.add(was.typeId);
        known.delete(seq);
      }
      for (const { seq, typeId, state } of put) {
        if (known.get(seq)?.state === 'sending' && state !== 'sending') types.add(typeId);
        known.set(seq, { typeId, state });
      }
      post({ kind: 'wrote', types: [...types], gone: [...remove] });
    },
    nextSeq: () => asWriter(() => stored.nextSeq()),
    bytes: () => stored.bytes(),
  };

  // ---------- the queue ----------

  /** The request being carried out: its id becomes the command id of what it adds. */
  let commandFor: string | null = null;
  const queue = await createOfflineQueue({
    storage,
    profile,
    newId: () => {
      const id = commandFor;
      commandFor = null;
      return id ?? makeId();
    },
    now,
  });
  opening = false;

  const listeners = new Set<() => void>();
  const tell = (): void => {
    for (const listener of [...listeners]) safely(listener);
  };
  let view: PendingView | null = null;
  queue.subscribe(() => {
    view = null;
    tell();
    void leaveWhenSent();
  });
  const byCommand = (commandId: string): QueueItem | null =>
    queue.items().find((item) => item.commandId === commandId) ?? null;

  const device = await createReadSource({
    profile,
    now,
    recordTypes: options.recordTypes ?? (() => []),
    workingSets: options.workingSets,
    onChange: tell,
  });

  // From here to the last `reload` nothing waits, so no message finds half a binding.
  const locks = options.locks ?? pageLocks();
  const channel = locks ? (options.channel ?? pageChannel(name)) : undefined;

  // ---------- the cache ----------

  /** The `me` in `client` is another tenant or user than the queue's. */
  function namesSomebodyElse(client: QueryClient): boolean {
    // Whose the client is it knows also while its `me` is being read anew for the next user.
    const me =
      ownerOf(client) ??
      client.getQueryData<{ tenant?: { id?: string }; user?: { id?: string } }>(ME_KEY);
    if (!me) return false;
    return me.tenant?.id !== tenantId || me.user?.id !== userId;
  }

  /** Puts the server's answer in place of the row; reads under way cannot put the old one back. */
  async function place({ kind, typeId, recordId, row }: Landed): Promise<void> {
    const client = stopped ? undefined : options.client();
    // Never into the cache of somebody else: the row was read under this user's rights.
    if (!client || namesSomebodyElse(client)) return;
    await client.cancelQueries({ queryKey: typeKey(tenantId, typeId) });
    if (stopped || namesSomebodyElse(client)) return;
    if (kind === 'remove') dropRow(client, tenantId, typeId, recordId);
    else if (row) replaceRow(client, tenantId, row);
  }

  function readAgain(typeId: string): void {
    const client = stopped ? undefined : options.client();
    if (!client) return;
    markFresh(client, tenantId, typeId);
    void client.invalidateQueries({ queryKey: typeKey(tenantId, typeId) });
  }

  // ---------- who the session is ----------

  /** The server confirmed the profile, in this page and since the connection last returned. */
  let confirmed = false;
  let confirming = false;
  /** Raised when the connection goes: an answer asked for before that confirms nothing. */
  let epoch = 0;
  let confirmTries = 0;
  let cancelConfirm = noop;
  /** The server refused this build: nothing more is sent from this page. */
  let outdated = false;
  /** The last send stopped because the session is not the queue's profile. */
  let turnedAway = false;
  /** The connection (`epoch`) in which the server last said what becomes of this device's queue. */
  let heardIn = -1;
  /** When that was. */
  let heardAt = Number.NEGATIVE_INFINITY;
  /** When the server was asked for the answer that last confirmed the session. */
  let confirmedAt = Number.NEGATIVE_INFINITY;
  /** When the session of the last answer that named this profile was signed in. */
  let signedInAt = 0;
  /** The sign-in was refused: nothing is sent until there is a better one. */
  let wanted: { reason: 'fresh' | 'second-factor'; since: number; asked: boolean } | null = null;

  const signedAt = (me: Me): number => Date.parse(me.signIn?.authenticatedAt ?? '') || 0;

  /** Holds the sending for the sign-in; asks the person once, if anything waits. */
  function signinWanted(refusal: unknown): void {
    const reason = refusal === 'second-factor' ? refusal : 'fresh';
    wanted = { reason, since: signedInAt, asked: wanted?.asked ?? false };
    if (wanted.asked || !queue.items().some((item) => item.state === 'pending')) return;
    wanted.asked = true;
    safely(() => options.onSignin?.(reason));
  }

  /** A change in the queue was refused for the sign-in and waits: every tab reads that. */
  const waitsForSignin = (): boolean =>
    queue
      .items()
      .some((item) => item.state === 'pending' && item.problem?.code === 'SIGNIN_REQUIRED');

  /** The session is the queue's user in its tenant, and no staff member's support session. */
  const isProfile = (me: Me): boolean =>
    me?.tenant?.id === tenantId && me.user?.id === userId && me.support == null;

  /** The connection as the replayer sees it: none until the profile is confirmed. */
  const linkListeners = new Set<(state: ConnectionState) => void>();
  const linkState = (): ConnectionState => (confirmed ? connection.state() : 'offline');
  let toldState: ConnectionState = 'offline';
  function tellLink(): void {
    const state = linkState();
    if (state === toldState) return;
    toldState = state;
    for (const listener of [...linkListeners]) safely(() => listener(state));
  }
  const link: Connection = {
    state: linkState,
    subscribe(listener) {
      linkListeners.add(listener);
      return () => {
        linkListeners.delete(listener);
      };
    },
    // A send this tab itself ended (`stop`, `end`) says nothing of the connection.
    reportFailure: (error) => {
      if (!stopped && !closed) connection.reportFailure(error);
    },
    reportAnswer: (ms) => {
      if (!stopped) connection.reportAnswer(ms);
    },
    stop: noop,
  };

  function setConfirmed(value: boolean): void {
    confirmed = value;
    tellLink();
  }

  /**
   * What `call` answers. Between the two factors of a sign-in nothing is asked, and an answer from
   * then says nothing: it counts as none, and what asked tries again later.
   */
  async function awake<T>(call: () => Promise<T>): Promise<T> {
    if (isResting()) throw new OfflineError();
    const mark = restMark();
    try {
      return await call();
    } catch (error) {
      if (errorCodeOf(error) === 'UNAUTHENTICATED' && restedSince(mark)) throw new OfflineError();
      throw error;
    }
  }

  /** What `call` answers; after `ms` its signal is aborted and this rejects. */
  async function within<T>(ms: number, call: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const abort = new AbortController();
    let cancel = noop;
    const late = new Promise<never>((_resolve, reject) => {
      cancel = later(() => {
        const error = new DOMException('timeout', 'TimeoutError');
        reject(error);
        abort.abort(error);
      }, ms);
    });
    try {
      return await Promise.race([call(abort.signal), late]);
    } finally {
      cancel();
    }
  }

  const askMe = () =>
    awake(() => within(REPLAY_TIMEOUT_MS, (signal) => api.me.get(undefined, { signal })));

  /**
   * The `permissionsVersion` of the session, when the server says now that it is this profile's.
   * Rejects for anybody else: an answer that came before is then not this profile's to keep.
   */
  async function ownSession(): Promise<number | undefined> {
    const askedAt = now();
    const me = await askMe();
    if (!isProfile(me)) throw new OfflineError();
    confirmedAt = askedAt;
    return me.permissionsVersion;
  }

  /** Asks the server who the session is; the replay runs only once it is the queue's profile. */
  async function confirm(): Promise<void> {
    if (stopped || closed || !ready || confirmed || confirming || outdated || isResting()) return;
    if (connection.state() === 'offline') return;
    cancelConfirm();
    confirming = true;
    const began = epoch;
    const askedAt = now();
    let me: Me;
    try {
      me = await askMe();
    } catch (error) {
      confirming = false;
      if (stopped) return;
      // Asked before the connection went: that it failed says nothing of the connection now.
      if (began === epoch) notConfirmed(error);
      else void confirm();
      return;
    }
    confirming = false;
    if (stopped || closed) return;
    if (began !== epoch) {
      void confirm();
      return;
    }
    confirmTries = 0;
    if (!isProfile(me)) {
      // Somebody else is signed in: nothing is sent and the queue stays for its own user.
      release();
      return;
    }
    // The sign-in that was refused is not tried again.
    if (wanted?.reason === 'fresh' && signedAt(me) <= wanted.since) {
      release();
      return;
    }
    wanted = null;
    signedInAt = signedAt(me);
    confirmedAt = askedAt;
    setConfirmed(true);
    void fresh.sawRights(me.permissionsVersion, true);
    replayer.start();
  }

  function notConfirmed(error: unknown): void {
    release();
    const code = errorCodeOf(error);
    if (code === 'UNAUTHENTICATED') {
      safely(options.onAuth);
      return;
    }
    if (code === 'SIGNIN_REQUIRED') {
      // No session ended: nothing is wiped, and no timer asks. The next sign-in is heard of.
      signinWanted((error as { data?: { reason?: unknown } } | null)?.data?.reason);
      return;
    }
    if (code === 'REFRESH_REQUIRED') {
      outdated = true;
      safely(options.onRefresh);
      return;
    }
    if (refusesUser(error)) safely(() => options.onRefused?.());
    connection.reportFailure(error);
    // Without a connection its return asks again.
    confirmLater();
  }

  function confirmLater(): void {
    confirmTries += 1;
    cancelConfirm();
    cancelConfirm = later(() => void confirm(), retryDelay(confirmTries, Math.random));
  }

  /** The runtime's own `me` names somebody else (a sign-in in another tab): it may only stop. */
  function seesSomebodyElse(): boolean {
    const client = options.client();
    return client !== undefined && namesSomebodyElse(client);
  }

  // ---------- the replay ----------

  /** The command of the send under way. */
  let sending: string | null = null;
  /** Ends the send under way; no promise, though the lint rule takes it for one (hence `void`). */
  let abortSend = noop;
  /** When the last command was sent, for a refusal between the two factors of a sign-in. */
  let sentAt = 0;
  /** The error each command's last send ended in, until its outcome is stored. */
  const sendErrors = new Map<string, unknown>();

  /** Ends a send before anything went out; `turnedAway` tells it from a refusal of the server. */
  function turnAway(): never {
    turnedAway = true;
    throw new RuntimeDataError('UNAUTHENTICATED', 'The session is not the one of the queue.');
  }

  /** Throws unless the session is known to be the profile of `item`. */
  function checkProfile(item: QueueItem): void {
    const own = item.tenantId === tenantId && item.userId === userId;
    if (!own || !confirmed || seesSomebodyElse()) turnAway();
  }

  /**
   * Throws unless the server says that the session is the profile of `item`, asked at most
   * `SESSION_FRESH_MS` ago. What remains is that time and the command's own way to the server, which
   * cannot be told whom the command is meant for. Before the first send of a connection, and before a
   * change that waited when the last answer is old, the device's grant is asked too: an admin may
   * have revoked it meanwhile, and then nothing may go out.
   */
  async function confirmSession(item: QueueItem, signal?: AbortSignal): Promise<void> {
    sentAt = restMark();
    checkProfile(item);
    let askedAt = now();
    let me: Me;
    try {
      const old = (at: number) => Math.abs(now() - at) >= GRANT_FRESH_MS;
      if (offline && (heardIn !== epoch || (old(Date.parse(item.madeAt)) && old(heardAt)))) {
        await fresh.askGrant();
        if (stopped || closed || signal?.aborted) throw new DOMException('stopped', 'AbortError');
        checkProfile(item);
        askedAt = now();
      }
      const age = askedAt - confirmedAt;
      if (age >= 0 && age < SESSION_FRESH_MS) return;
      me = await api.me.get(undefined, signal && { signal });
    } catch (error) {
      const { kind } = classify(error, item);
      // The question was refused, not the command: that says nothing against the user's change.
      if (
        error instanceof OfflineError ||
        kind === 'refused' ||
        kind === 'conflict' ||
        kind === 'verify'
      ) {
        confirmLater();
        turnAway();
      }
      throw error;
    }
    // Given up meanwhile (`stop`, the time limit): nothing may go out any more.
    if (stopped || closed || signal?.aborted) throw new DOMException('stopped', 'AbortError');
    if (!isProfile(me)) turnAway();
    checkProfile(item);
    signedInAt = signedAt(me);
    confirmedAt = askedAt;
    void fresh.sawRights(me.permissionsVersion, true);
  }

  async function send(item: QueueItem, signal?: AbortSignal): Promise<RecordRow | null> {
    turnedAway = false;
    await confirmSession(item, signal);
    sending = item.commandId;
    const abort = new AbortController();
    const end = () => abort.abort(signal?.reason);
    signal?.addEventListener('abort', end);
    abortSend = end;
    const { typeId, recordId: id, commandId } = item;
    const call = { signal: abort.signal };
    // An update or a remove always has the version it was made on.
    const expectedVersion = item.base ?? 0;
    try {
      if (item.kind === 'create') {
        const values = item.values as Values;
        return (await api.records.create({ typeId, id, values, commandId }, call)) as RecordRow;
      }
      if (item.kind === 'update') {
        const values = item.values as ValuesPatch;
        const input = { typeId, id, expectedVersion, values, commandId };
        return (await api.records.update(input, call)) as RecordRow;
      }
      await api.records.remove({ typeId, id, expectedVersion, commandId }, call);
      return null;
    } catch (thrown) {
      if (errorCodeOf(thrown) === 'NETWORK_NOT_ALLOWED') {
        // The session was refused, not the change: `me.get` tells when it is answered again.
        confirmLater();
        turnAway();
      }
      const error = answersLater(withReadableCurrent(thrown));
      sendErrors.set(commandId, error);
      throw error;
    } finally {
      abortSend = noop;
      signal?.removeEventListener('abort', end);
    }
  }

  async function verifyCreate(item: QueueItem): Promise<boolean> {
    await confirmSession(item);
    const row = await api.records.get({ typeId: item.typeId, id: item.recordId });
    checkProfile(item);
    return row !== null && row.createdBy === userId;
  }

  const replayer = createReplayer({
    queue: {
      ...queue,
      async settle(seq, outcome) {
        if (outcome.kind !== 'applied') return queue.settle(seq, outcome);
        const item = queue.items().find((i) => i.seq === seq);
        if (!item) return queue.settle(seq, outcome);
        const { kind, typeId, recordId } = item;
        const landed: Landed = { kind, typeId, recordId, row: outcome.row };
        // The row first, in every tab: once the item is gone, nothing covers the old one on screen.
        post({ kind: 'landed', landed });
        await place(landed);
        try {
          await queue.settle(seq, outcome);
        } finally {
          readAgain(typeId);
          checkLanded(typeId, recordId);
        }
      },
    },
    send,
    verifyCreate,
    connection: link,
    now,
    // `settle` above put the row into the cache and asked for the type again.
    onApplied: noop,
    onSettled(item, outcome) {
      const error = sendErrors.get(item.commandId);
      sendErrors.delete(item.commandId);
      if (sending === item.commandId) sending = null;
      emit({ item, outcome, error });
      if (outcome.kind === 'applied') merged.delete(item.commandId);
    },
    onAuth(problem) {
      if (problem) {
        turnedAway = false;
        setConfirmed(false);
        release();
        // A refusal from between the two factors says nothing of the sign-in there is now.
        if (!restedSince(sentAt)) signinWanted(problem.reason);
        return;
      }
      const refused = !turnedAway && !restedSince(sentAt);
      turnedAway = false;
      setConfirmed(false);
      release();
      if (refused) safely(options.onAuth);
    },
    onRefresh() {
      outdated = true;
      setConfirmed(false);
      release();
      safely(options.onRefresh);
    },
  });

  // ---------- following a submitted change ----------

  const watches = new Set<Watch>();
  /** Commands that carry more than one change: a refusal keeps them, whoever is waiting. */
  const merged = new Set<string>();

  function emit(settled: Settled): void {
    for (const watch of [...watches]) {
      if (!watch.done) watch.seen.push(settled);
      else if (watch.commandId === settled.item.commandId) watch.done(settled);
    }
  }

  /** Nothing is sent for now: whoever waits gets `queued`, except for a send still under way. */
  function release(all = false): void {
    for (const watch of [...watches]) {
      if (all || watch.commandId !== sending) watch.done?.(null);
    }
  }

  /** What the send of `commandId` came to; null when it did not end in time. */
  function outcomeOf(watch: Watch, commandId: string): Promise<Settled | null> {
    const seen = watch.seen.find((settled) => settled.item.commandId === commandId);
    if (seen) return Promise.resolve(seen);
    return new Promise((resolve) => {
      const cancel = later(() => resolve(null), REPLAY_TIMEOUT_MS);
      watch.commandId = commandId;
      watch.done = (settled) => {
        cancel();
        resolve(settled);
      };
    });
  }

  // ---------- the writer's side ----------

  let turns: Promise<unknown> = Promise.resolve();
  /** One request at a time: `commandFor` belongs to the request being carried out. */
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const run = turns.then(work);
    turns = run.then(noop, noop);
    return run;
  }

  /** Makes the change `op` in the queue; answers the item that carries it. */
  function change(request: string, op: QueueOp): Promise<QueueItem | null> {
    return inTurn(async () => {
      if (closed) throw new OfflineError();
      commandFor = request;
      try {
        switch (op.op) {
          case 'submit':
          case 'enqueue':
            // Asked of an earlier holder, which put it into the queue before it went.
            return byCommand(request) ?? (await queue.enqueue(op.change));
          case 'resolve':
            return await queue.resolveConflict(op.seq, op.keep);
          case 'retry': {
            const again = await queue.retry(op.seq);
            // Pressed by a person: the sign-in there is now is tried once more.
            wanted = null;
            return again;
          }
          case 'discard':
            await queue.discard(op.seq);
            return null;
        }
      } finally {
        commandFor = null;
      }
    });
  }

  /**
   * Removes the refused command `item` of a user who is looking at it; false when it could not be.
   * With a create go the later changes of its record: whoever waits for one hears the same error.
   * When one of them was already answered `queued`, or carries more than one change, the create
   * stays for the user to look at: nobody would hear that the change is gone.
   */
  function discardRefused({ item, outcome, error }: Settled): Promise<boolean> {
    return inTurn(async () => {
      const after = queue
        .items()
        .filter((i) => i.typeId === item.typeId && i.recordId === item.recordId)
        .filter((i) => i.seq > item.seq);
      if (item.kind === 'create') {
        const waiting = [...watches].filter((watch) => watch.done);
        const heard = new Set(waiting.map((watch) => watch.commandId));
        if (after.some((i) => merged.has(i.commandId) || !heard.has(i.commandId))) {
          // They wait behind the refused create: nothing is sent within the time of a submit.
          const held = new Set<string | null>(after.map((i) => i.commandId));
          for (const watch of waiting) if (held.has(watch.commandId)) watch.done?.(null);
          return false;
        }
      }
      await queue.discard(item.seq);
      const left = new Set(queue.items().map((i) => i.seq));
      for (const gone of after) if (!left.has(gone.seq)) emit({ item: gone, outcome, error });
      return true;
    }).catch(() => false);
  }

  /** Carries out a request; `taken` hears that the change is in the queue. */
  async function run(
    request: string,
    op: QueueOp,
    taken: (item: QueueItem | null) => void = noop,
  ): Promise<SubmitAnswer> {
    const watch: Watch = { seen: [], commandId: null, done: null };
    watches.add(watch);
    try {
      const item = await change(request, op);
      const queued = (): SubmitAnswer => ({
        kind: 'queued',
        item: item && (byCommand(item.commandId) ?? item),
      });
      taken(item);
      const adds = op.op === 'submit' || op.op === 'enqueue';
      if (adds && item && item.commandId !== request) merged.add(item.commandId);
      if (confirmed) replayer.kick();
      else void confirm();
      if (op.op !== 'submit' || !item || !goesNow(item)) return queued();

      const settled = await outcomeOf(watch, item.commandId);
      if (settled?.outcome.kind === 'applied') return { kind: 'applied', row: settled.outcome.row };
      if (settled?.outcome.kind !== 'conflict' && settled?.outcome.kind !== 'refused') {
        return queued();
      }
      // A command that carries an earlier change too stays for the user to look at.
      if (merged.has(item.commandId) || !(await discardRefused(settled))) return queued();
      throw settled.error;
    } finally {
      watches.delete(watch);
    }
  }

  /** True when `item` may be sent within the time a submit waits. */
  function goesNow(item: QueueItem): boolean {
    if (stopped || outdated || wanted || isResting() || connection.state() === 'offline')
      return false;
    if (item.state !== 'pending') return false;
    const { nextAttemptAt } = item;
    return nextAttemptAt === null || Date.parse(nextAttemptAt) <= now() + REPLAY_TIMEOUT_MS;
  }

  /** The requests of other tabs and what each came to, so that a repeated one is not done twice. */
  const answered = new Map<string, Promise<OfflineMessage>>();

  function onAsk(request: string, op: QueueOp): void {
    let answer = answered.get(request);
    if (!answer) {
      answer = run(request, op, (item) => post({ kind: 'taken', request, item })).then(
        (value): OfflineMessage => ({ kind: 'answer', request, answer: value }),
        (error: unknown): OfflineMessage => ({ kind: 'error', request, error: toWireError(error) }),
      );
      answered.set(request, answer);
      for (const old of answered.keys()) {
        if (answered.size <= ANSWERS_KEPT) break;
        answered.delete(old);
      }
    }
    void answer.then(post);
  }

  // ---------- the other tabs' side ----------

  const asked = new Map<string, Asked>();

  /** Has the change made by the writer: here, or by the tab that holds the lock. */
  function route(op: QueueOp): Promise<SubmitAnswer> {
    if (stopped) return Promise.reject(new OfflineError());
    const request = makeId();
    if (ready) return run(request, op);
    return new Promise((resolve, reject) => {
      asked.set(request, { op, taken: null, cancel: noop, resolve, reject });
      ask(request);
    });
  }

  function ask(request: string): void {
    const waiting = asked.get(request);
    if (!waiting || ready) return;
    post({ kind: 'ask', request, op: waiting.op });
    waiting.cancel();
    waiting.cancel = later(() => void askAgain(request), ASK_AGAIN_MS);
  }

  async function askAgain(request: string): Promise<void> {
    if (!asked.has(request)) return;
    if (!(await answerFromQueue(request))) ask(request);
  }

  /** Answers a request whose change is known to be in the queue; false when it is not. */
  async function answerFromQueue(request: string): Promise<boolean> {
    await queue.reload().catch(noop);
    const waiting = asked.get(request);
    if (!waiting) return true;
    const item = byCommand(request) ?? waiting.taken?.item ?? null;
    if (!item && !waiting.taken) return false;
    asked.delete(request);
    waiting.resolve({ kind: 'queued', item: item && (byCommand(item.commandId) ?? item) });
    return true;
  }

  async function onMessage(message: OfflineMessage): Promise<void> {
    if (stopped) return;
    if (message.kind === 'ask') {
      // Not the writer: the next one says so, and the request comes again.
      if (ready) onAsk(message.request, message.op);
      return;
    }
    if (message.kind === 'kick') {
      void confirm();
      return;
    }
    if (message.kind === 'over') {
      fresh.rest();
      await end({ state: 'revoked', reason: message.all ? 'admin' : 'user' });
      return;
    }
    if (message.kind === 'landed') {
      await place(message.landed);
      return;
    }
    if (message.kind === 'wrote') {
      for (const seq of message.gone) toldGone.add(seq);
      await queue.reload().catch(noop);
      for (const typeId of message.types) readAgain(typeId);
      return;
    }
    if (ready) return;
    if (message.kind === 'holder') {
      // What the last writer removed without a word is told by nobody: the storage says it.
      followed = [];
      await queue.reload().catch(noop);
      for (const [request, waiting] of [...asked]) {
        if (!waiting.taken || !(await answerFromQueue(request))) ask(request);
      }
      return;
    }
    const waiting = asked.get(message.request);
    if (!waiting) return;
    if (message.kind === 'taken') {
      const { item } = message;
      waiting.taken = { item };
      if (!item || toldGone.has(item.seq)) return;
      // What this tab asked for shows in its own queue until the writer says that it is gone, even
      // when the writer sent it before this tab read the storage.
      followed = [...followed.filter((other) => other.seq !== item.seq), item];
      await queue.reload().catch(noop);
      return;
    }
    // This tab's queue first: what is on screen is made of the cached row and of `pending()`.
    await queue.reload().catch(noop);
    if (!asked.delete(message.request)) return;
    if (message.kind === 'answer') waiting.resolve(message.answer);
    else waiting.reject(fromWireError(message.error));
  }

  let heard: Promise<unknown> = Promise.resolve();
  channel?.addEventListener('message', (event) => {
    const message = readOfflineMessage(event.data, profile);
    if (!message) return;
    // In order: a row is there before its item goes, an answer comes after the write it follows.
    heard = heard.then(() => onMessage(message)).catch(noop);
  });

  // ---------- the lock ----------

  /** This tab is the writer from here on. */
  async function takeOver(tries = 1): Promise<void> {
    if (stopped) return;
    writer = true;
    try {
      await queue.reload();
      for (const item of queue.items()) {
        // Cut off mid-send with the tab that held the lock: it may have landed, so the attempt
        // counts, and it is sent again under its own command id.
        if (item.state === 'sending') await queue.settle(item.seq, { kind: 'verify' });
      }
    } catch {
      later(() => void takeOver(tries + 1), retryDelay(tries, Math.random));
      return;
    }
    if (stopped) return;
    ready = true;
    post({ kind: 'holder' });
    for (const [request, { op, taken, resolve, reject }] of [...asked]) {
      if (taken && (await answerFromQueue(request))) continue;
      if (asked.delete(request)) run(request, op).then(resolve, reject);
    }
    void confirm();
    void leaveWhenSent();
  }

  const waitingForLock = new AbortController();
  let giveLock = noop;
  if (locks && channel) {
    locks
      .request(name, { signal: waitingForLock.signal }, () => {
        if (stopped) return undefined;
        return new Promise<void>((resolve) => {
          giveLock = resolve;
          void takeOver();
        });
      })
      .catch(() => {
        // Refused by the browser, not given up by `stop`: nobody can hold it, so the tab is alone.
        void takeOver();
      });
    post({ kind: 'kick' });
  } else {
    void takeOver();
  }

  const unfollow: () => void = connection.subscribe((state) => {
    if (state === 'offline') {
      epoch += 1;
      setConfirmed(false);
      release();
    } else if (confirmed) {
      tellLink();
    } else {
      confirmTries = 0;
      void confirm();
    }
    void device.reread();
  });

  // Between the two factors of a sign-in there is no session to ask or to send under: as without a
  // connection the changes wait here, and who the session is, is asked anew afterwards.
  const unrest = onRest((rests) => {
    if (rests) {
      epoch += 1;
      setConfirmed(false);
      release();
    } else {
      confirmTries = 0;
      void confirm();
    }
  });

  // ---------- the working sets ----------

  const askPolicy = options.policy;
  const fresh = createWorksetFreshness({
    check:
      offline &&
      (async (input, ms) => {
        const asked = epoch;
        try {
          const answer = await awake(() =>
            within(ms, (signal) => offline.check(input, { signal })),
          );
          // Only the device's own user is ever answered `active`.
          if (answer.grant.state === 'active') {
            heardIn = asked;
            heardAt = now();
          }
          return answer;
        } catch (error) {
          if (errorCodeOf(error) !== 'NOT_FOUND') throw error;
          return FEATURE_GONE;
        }
      }),
    profile,
    sets: options.workingSets,
    policy: askPolicy && (() => awake(() => within(REPLAY_TIMEOUT_MS, () => askPolicy()))),
    now,
    scope: device.source.scope,
    typeOf: device.source.type,
    somebodyElse: seesSomebodyElse,
    session: ownSession,
    wipe: () => wipeOnPermissions(profileName),
    onRenewed() {
      // The user may work offline again: what is left stays.
      if (!closed) {
        leaving = null;
        device.shut(false);
      }
      return device.reread();
    },
    onGrant(grant) {
      if (options.onGrant) safely(() => options.onGrant?.(grant));
      else void end(grant, true).catch(noop);
    },
  });
  const schedule = createWorksetSchedule({
    fresh,
    connection,
    hasFeed() {
      const me = options.client()?.getQueryData<{ features?: unknown }>(ME_KEY);
      return Array.isArray(me?.features) && me.features.includes(FEED_FEATURE);
    },
  });
  let unhear = noop;

  function keepFresh(): void {
    if (!offline) return;
    unhear = onFeed((answer, tenantId) => {
      if (tenantId !== profile.tenantId) return;
      void fresh.onFeedAnswer(answer);
      void fresh.sawRights(answer.permissionsVersion, false);
    });
    schedule.start();
  }

  /** What the server took of the queue, by type, until the working sets are checked for it. */
  let landedIds = new Map<string, Set<string>>();
  function checkLanded(typeId: string, recordId: string): void {
    if (landedIds.size === 0) {
      later(() => {
        const types = [...landedIds].map(([id, ids]) => ({
          typeId: id,
          ids: [...ids],
          partial: false,
        }));
        landedIds = new Map();
        void fresh.onFeedAnswer({ all: false, reset: false, subjects: [], types });
      }, LANDED_MS);
    }
    landedIds.set(typeId, (landedIds.get(typeId) ?? new Set()).add(recordId));
  }

  // ---------- the end ----------

  /** Wipes by `grant`; again later when IndexedDB fails even the last resort. */
  async function wipe(grant: Refusal, sent = false, tries = 1): Promise<void> {
    // Allowed again before a later try.
    if (!leaving) return;
    try {
      await applyGrant(profileName, grant, sent);
    } catch {
      later(() => void wipe(grant, sent, tries + 1), retryDelay(tries, Math.random));
    }
  }

  /** Whoever waits for the writer's answer gets one. */
  function dropAsked(): void {
    for (const { taken, resolve, reject } of asked.values()) {
      if (taken) resolve({ kind: 'queued', item: taken.item });
      else reject(new OfflineError());
    }
    asked.clear();
  }

  /** Offline use ended with `grant` (2.16); with `tell` this tab says so to the others. */
  async function end(grant: Refusal, tell = false): Promise<void> {
    if (stopped) return;
    if (closed) {
      // Another tab finished what this one began, or this one did already.
      await device.reread();
      return;
    }
    leaving = grant;
    heardIn = epoch;
    heardAt = now();
    // What is on the device is over now, whatever the wipe below comes to.
    device.shut(true);
    const all = grant.state === 'revoked' && grant.reason === 'admin';
    if (all) {
      // Nothing more is sent: before the first wait, and before anything is wiped.
      closed = true;
      replayer.stop();
      void abortSend();
      setConfirmed(false);
      release(true);
      dropAsked();
    }
    if (tell) post({ kind: 'over', all });
    // What this tab was writing would land after the wipe.
    if (all) await writing;
    // First the window: the grant stays while the queue waits, and longer when the wipe fails; no
    // later start may show what is left, or what comes back meanwhile.
    await closeWindow(profileName).catch(noop);
    await wipe(grant);
    if (all) {
      // No writer tells a tab that follows it: what the storage lacks is gone.
      followed = [];
      await queue.reload().catch(noop);
    }
    await leaveWhenSent();
    await device.reread();
  }

  /** The rest of "sent first, then wiped": the writer's, once no change is left in the queue. */
  async function leaveWhenSent(): Promise<void> {
    const over = () => !leaving || closed || stopped || !ready || queue.items().length > 0;
    if (over()) return;
    await inTurn(async () => {
      await queue.reload();
      if (over() || !leaving) return;
      closed = true;
      await writing;
      await wipe(leaving, true);
      post({ kind: 'over', all: false });
      await device.reread();
    }).catch(noop);
  }

  let ending: Promise<void> | null = null;
  function stop(signedOut = false): Promise<void> {
    if (ending) return ending;
    if (signedOut) post({ kind: 'over', all: true });
    stopped = true;
    writer = false;
    ready = false;
    replayer.stop();
    void abortSend();
    unfollow();
    unrest();
    unhear();
    schedule.stop();
    const freshEnded = fresh.stop();
    device.stop();
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    release(true);
    dropAsked();
    waitingForLock.abort();
    ending = Promise.all([writing, freshEnded]).then(() => {
      giveLock();
      safely(() => channel?.close());
    });
    return ending;
  }

  const byReplayer = (): Promise<never> =>
    Promise.reject(new TypeError('Only the replayer of the binding marks and settles items.'));
  const itemOf = (answer: SubmitAnswer): QueueItem | null =>
    answer.kind === 'queued' ? answer.item : null;

  // What another tab wrote before this one listened: no message tells it.
  followed = [];
  await queue.reload().catch(noop);
  if (!stopped) keepFresh();

  return {
    owner: { tenant: { id: tenantId }, user: { id: userId } },
    connection,
    source: device.source,
    pending: () => {
      view ??= queue.pending();
      return view;
    },
    subscribe(listener) {
      const own = () => listener();
      listeners.add(own);
      return () => {
        listeners.delete(own);
      };
    },
    writes: {
      active: () => !closed && device.granted(),
      submit: (submitted) => route({ op: 'submit', change: submitted }),
    },
    queue: {
      ...queue,
      enqueue: async (added) => itemOf(await route({ op: 'enqueue', change: added })),
      resolveConflict: async (seq, keep) =>
        itemOf(await route({ op: 'resolve', seq, keep: { ...keep } })),
      discard: async (seq) => {
        await route({ op: 'discard', seq });
      },
      retry: async (seq) => itemOf(await route({ op: 'retry', seq })) as QueueItem,
      markSending: byReplayer,
      settle: byReplayer,
    },
    recheckAll: fresh.recheckAll,
    syncNow: fresh.syncNow,
    sawRights: (permissionsVersion) => {
      void fresh.sawRights(permissionsVersion, false);
      // The app read its `me` anew: perhaps after the sign-in the queue waits for.
      if (wanted) void confirm();
      // Another tab sends, and its page need not read `me` now: it is told, and asks itself.
      else if (!ready && !stopped && waitsForSignin()) post({ kind: 'kick' });
    },
    stop,
  };
}

/** The workspace's database is being moved, or is out of reach for a moment. */
const LATER_CODES: ReadonlySet<unknown> = new Set(['TENANT_MOVING', 'SERVICE_UNAVAILABLE']);

/**
 * The error of a send as the engine reads it: an answer that asks for the same request again later is
 * a 503 to it, which it repeats with its back-off, whatever else the error carries.
 */
function answersLater(error: unknown): unknown {
  if (!LATER_CODES.has(errorCodeOf(error))) return error;
  return Object.assign(new Error('SERVICE_UNAVAILABLE'), {
    code: 'SERVICE_UNAVAILABLE',
    status: 503,
  });
}

/**
 * The error of a send, without a `current` that is not a record row: the queue could not store it,
 * and the command would stay in front of all others.
 */
function withReadableCurrent(error: unknown): unknown {
  const { status, message, data } = (error ?? {}) as {
    status?: unknown;
    message?: unknown;
    data?: { current?: unknown };
  };
  if (errorCodeOf(error) !== 'CONFLICT' || !data?.current || isRow(data.current)) return error;
  const { current: _current, ...rest } = data;
  return Object.assign(new Error(typeof message === 'string' ? message : 'CONFLICT'), {
    code: 'CONFLICT',
    status,
    data: rest,
  });
}
