// Offline use in the client app (docs/design/part-21.md 2.14, 2.15, 4.3; Q21.39, Q21.44): the page's
// one connection, and the binding of the signed-in profile when this device has a grant.
//
// This module is a chunk of its own, loaded once a start has a device copy (device.ts); what the
// shell and the loaders ask is in offline-view.ts. The connection is made then: it probes
// `GET /api/health` while offline, hears the answers and failures of the API client (api.ts), and
// TanStack Query's `onlineManager` follows it. The binding (the queue, the reads of this device,
// the working sets) is loaded only on a device that holds a grant. Neither is in the shell's first
// load (K6).
//
// Whose binding it is. It belongs to one tenant and user and ends as soon as this page learns that
// the session is over or somebody else's; the shell hands out another user's runtime client only
// once `stop()` has ended (`offlineEnding`). A sign-in in another tab, which this page learns later,
// is the binding's own matter: it asks `me.get` before it sends.
//
// What ends it on this device (docs/design/part-21.md 2.16): the binding applies the grants the
// server answers; this module asks before a sign-out loses unsent changes (`setAskSignOut`), empties
// what another user left, and starts the binding also where no copy is kept any more
// (`offlineWithoutCopy`), so that a queue is still sent.
//
// Nothing here logs, and the device key goes to `wrapDeviceKey` and Web Crypto only.
import { getI18n } from '@erp/i18n';
import {
  BOOT_DEADLINE_MS,
  bootDevice,
  CONNECTION_PROBE_HIDDEN_MS,
  CONNECTION_PROBE_MS,
  type Connection,
  clearRuntimeCache,
  createConnection,
  type DeviceBoot,
  type DeviceOpenAnswer,
  followConnection,
  hasOfflineGrant,
  idbQueueStorage,
  isResting,
  keepsProfile,
  latestProfile,
  listDeviceProfiles,
  loadOfflineUse,
  type OfflineBinding,
  type OfflineGrant,
  refusesUser,
  restedSince,
  restMark,
  wipeOtherProfiles,
} from '@erp/runtime';
import type { QueryClient } from '@tanstack/react-query';
import {
  api,
  brandingQuery,
  configQuery,
  emitAppEvent,
  meQuery,
  onAppEvent,
  queryClient,
  queueApi,
  watchRequests,
} from './api';
import { type Owner, offlineView, profileOf, type SignOutCheck, showOffline } from './offline-view';
import { heldRuntimeClient } from './page-data';

/** The longest anything waits for a binding to end (IndexedDB may hang); it is deaf by then. */
const STOP_LIMIT_MS = 2_000;
/** The limit of `device.open` asked again after a start without a connection: nobody waits. */
const OPEN_AGAIN_TIMEOUT_MS = 15_000;

/**
 * How often the clock guard is raised (`noteSeen` writes no oftener). `OFFLINE_SEEN_WRITE_MS` of the
 * runtime, not imported: its module belongs to offline use and would come into the shell with it.
 */
const SEEN_MS = 60_000;

const noop = (): void => undefined;

// ---------- the connection ----------

let connection: Connection | null = null;

/** True when the server itself answers: a captive portal answers everything with its own page. */
async function probe(): Promise<boolean> {
  const answer = await fetch('/api/health', {
    cache: 'no-store',
    headers: { 'x-build-id': __BUILD_ID__ },
    signal: AbortSignal.timeout(CONNECTION_PROBE_MS),
  });
  return answer.ok && ((await answer.json()) as { ok?: unknown } | null)?.ok === true;
}

/** The page's one connection, made on first use. */
function theConnection(): Connection {
  if (!connection) {
    const made = createConnection({ probe, now: () => Date.now(), events: window });
    followConnection(made);
    watchRequests({ answered: made.reportAnswer, failed: made.reportFailure });
    connection = made;
  }
  return connection;
}

/** A request got no answer within the time its caller gave it. */
function noteNoAnswer(): void {
  theConnection().reportFailure(new DOMException('no answer', 'TimeoutError'));
}

/**
 * Runs `ask` whenever the connection is there, until it answers true: at each return of the
 * connection, and at the probe's pace while the connection is there but `ask` came to nothing.
 */
function whenConnected(ask: () => Promise<boolean>): void {
  const link = theConnection();
  let asking = false;
  let over = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = async (): Promise<void> => {
    if (asking || over) return;
    clearTimeout(timer);
    asking = true;
    over = await ask().catch(() => false);
    asking = false;
    if (over) stop();
    else if (link.state() !== 'offline') {
      const hidden = document.visibilityState === 'hidden';
      timer = setTimeout(run, hidden ? CONNECTION_PROBE_HIDDEN_MS : CONNECTION_PROBE_MS);
    }
  };
  const stop = link.subscribe((state) => {
    clearTimeout(timer);
    if (state !== 'offline') void run();
  });
  if (link.state() !== 'offline') void run();
}

// ---------- after a start without a connection ----------

/** The start without a connection, as device.ts holds it. */
export interface OfflineStart {
  /** False once its boot was let go or replaced. */
  isCurrent(): boolean;
  /** Whether the page has a boot at all. */
  hasBoot(): boolean;
  /** Puts `next` in the place of the start's boot, seeded as any boot is. */
  take(next: DeviceBoot): void;
  /**
   * Lets the boot go and wipes its copy; with `memory` (the tenant's mode) writing stops too, with
   * `refused` (`refusesUser`) the working sets and every `wrap` go first.
   */
  letGo(memory: boolean, refused: boolean): Promise<void>;
  /** The app's query client, which the start seeded. */
  client: QueryClient;
}

/** The configuration and the branding the start seeded are read from the server. */
function readAgain(client: QueryClient, me: { locked?: boolean } | undefined): void {
  if (me?.locked === true) return;
  for (const { queryKey } of [configQuery(), brandingQuery()]) {
    void client.invalidateQueries({ queryKey, exact: true });
  }
}

/**
 * The server spoke against the copy (its answer, when it gave one), or there is no copy any more:
 * nothing of it stays on screen.
 */
async function refused(
  start: OfflineStart,
  { answer, error }: { answer?: DeviceOpenAnswer; error?: unknown },
): Promise<void> {
  const { client } = start;
  const { queryKey } = meQuery();
  await start.letGo(answer?.mode === 'memory', refusesUser(error));
  if (answer) client.setQueryData<unknown>(queryKey, answer.me);
  else void client.invalidateQueries({ queryKey, exact: true });
  readAgain(client, answer?.me);
  clearRuntimeCache();
}

/** Asks `device.open` whenever the connection is there, until the server has spoken. */
export function openAgainWhenConnected(start: OfflineStart): void {
  whenConnected(() => openAgain(start));
}

/**
 * Asks `device.open` and, when it answers, puts what it confirmed in place of what was shown. True
 * once there is nothing more to ask.
 */
async function openAgain(start: OfflineStart): Promise<boolean> {
  if (!start.isCurrent()) return true;
  // Between the two factors of a sign-in the server would refuse the user: asked again later.
  if (isResting()) return false;
  const mark = restMark();
  let asked = false;
  const heard: { answer?: DeviceOpenAnswer; error?: unknown } = {};
  const next = await bootDevice({
    async open(input) {
      asked = true;
      try {
        heard.answer = await api.device.open(input);
        return heard.answer;
      } catch (error) {
        // `bootDevice` keeps the copy when there was no answer.
        if (restedSince(mark)) throw new DOMException('between two factors', 'AbortError');
        heard.error = error;
        // `bootDevice` wipes on this error: what still runs ends first (of this start, not of a
        // session that began meanwhile).
        if (refusesUser(error) && start.isCurrent()) {
          leave();
          await offlineView().ending?.ended;
        }
        throw error;
      }
    },
    timeoutMs: OPEN_AGAIN_TIMEOUT_MS,
    deadlineMs: OPEN_AGAIN_TIMEOUT_MS + BOOT_DEADLINE_MS,
  });
  // The session ended meanwhile: nothing is left behind for it, but a newer boot keeps its copy.
  if (!start.isCurrent()) {
    if (next && !start.hasBoot()) await next.wipe().catch(noop);
    return true;
  }
  if (next) {
    // The runtime reads a boot only when it mounts: the client on screen takes this one here.
    const shown = heldRuntimeClient(next.me);
    if (shown) next.hydrate(shown);
    start.take(next);
    readAgain(start.client, next.me);
    return true;
  }
  const { answer, error } = heard;
  if (restedSince(mark) && !answer) return false;
  if (asked && !answer && (error === undefined || keepsProfile(error))) {
    if (error === undefined) noteNoAnswer();
    return false;
  }
  await refused(start, heard);
  return true;
}

// ---------- the binding ----------

interface Held {
  profile: string;
  /** The enrolment the binding was made for. */
  deviceId: string;
  binding: OfflineBinding;
  /** The device key the working sets are sealed with; null when the grant had none. */
  deviceKey: CryptoKey | null;
  /** Stops the clock guard. */
  stopSeen: () => void;
}

let held: Held | null = null;

/** The profile of the last start; the app's `me` must keep naming it. */
let started: string | null = null;
/** Grows each time the session ended or changed: a start begun before that binds nothing. */
let left = 0;

/** Asks whether to sign out although `count` changes are not sent yet: they are deleted. */
type AskSignOut = (count: number) => boolean | Promise<boolean>;

let askSignOut: AskSignOut = (count) =>
  window.confirm(getI18n().t('offline:signOut.question', { count }));

/** Has the app ask in its own way. */
export function setAskSignOut(ask: AskSignOut): void {
  askSignOut = ask;
}

const mayLose = async (count: number): Promise<boolean> => count === 0 || askSignOut(count);

function show({ profile, deviceId, binding }: Held): void {
  const maySignOut = () => mayLose(binding.queue.items().length);
  showOffline({ held: { profile, deviceId, offline: binding, maySignOut } });
}

/**
 * The same for a page without a binding, read from the device: the start failed (the error page) or
 * is not done yet. Whose: the user `me` named, else the profile this browser used last. Null without
 * a grant of that profile, and in a support session.
 */
export async function signOutOnDevice(): Promise<SignOutCheck | null> {
  const me = queryClient.getQueryData<Me>(meQuery().queryKey);
  if (me?.support != null) return null;
  const profile = me ? profileOf(me) : latestProfile(await listDeviceProfiles())?.profile;
  if (!profile) return null;
  const { loadGrant } = await loadOfflineUse();
  const grant = await loadGrant(profile);
  if (!grant) return null;
  const items = await idbQueueStorage({ profile, key: grant.key }).load();
  return { deviceId: grant.deviceId, maySignOut: () => mayLose(items.length) };
}

/** Ends `held`; resolves once it writes nothing more, at the latest after `STOP_LIMIT_MS`. */
async function stopped({ binding, stopSeen }: Held, signedOut = false): Promise<void> {
  stopSeen();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, STOP_LIMIT_MS);
  });
  await Promise.race([binding.stop(signedOut).catch(noop), limit]);
  clearTimeout(timer);
}

/**
 * Ends offline use in this page: the session is over, or somebody else's. The queue is kept, unless
 * the user signed out (api.ts wipes it once this has ended).
 */
function leave(signedOut = false): void {
  left += 1;
  started = null;
  if (!held) return;
  const { profile } = held;
  const ended = Promise.all([offlineView().ending?.ended, stopped(held, signedOut)]).then(() => {
    if (offlineView().ending === ending) showOffline({ ending: null });
  });
  const ending = { profile, ended };
  held = null;
  showOffline({ held: null, ending });
}

onAppEvent('signed-out', () => leave(true));
onAppEvent('unauthenticated', () => leave());
onAppEvent('user-refused', () => leave());

let following = false;
/**
 * Ends the binding as soon as the app's `me` names somebody else, or a support session. The
 * configuration is resolved for one user's rights: somebody else's is read anew, never shown.
 */
function followMe(): void {
  if (following) return;
  following = true;
  const [key] = meQuery().queryKey;
  queryClient.getQueryCache().subscribe(({ type, query }) => {
    if (type !== 'updated' || query.queryKey[0] !== key || started === null) return;
    const me = query.state.data as Me | undefined;
    if (!me) return;
    const other = profileOf(me) !== started;
    if (other || me.support != null) leave();
    else held?.binding.sawRights(me.permissionsVersion);
    if (other && me.support == null) void emptyOthers(me);
    if (other) void queryClient.resetQueries({ queryKey: configQuery().queryKey, exact: true });
  });
}

type Me = Awaited<ReturnType<typeof api.me.get>>;

/** What another profile left goes, by the rule of its kind (2.16), once its binding has ended. */
async function emptyOthers(me: Owner): Promise<void> {
  await offlineView().ending?.ended;
  await wipeOtherProfiles(profileOf(me), Date.now()).catch(noop);
}

/**
 * The server's `me` on a page that starts without a device copy (the tenant's mode, the feature, a
 * refusal): what others left goes, and a grant of this user's own still gets its binding, which
 * sends the queue and hears from `offline.check` whether offline use is over.
 */
export async function offlineWithoutCopy(me: Me): Promise<void> {
  if (me.support != null) return;
  await emptyOthers(me);
  await startOfflineApp(me, undefined);
}

type OfflineUse = Awaited<ReturnType<typeof loadOfflineUse>>;

/** The binding of `me`'s profile, whose grant is `grant`. */
async function bind(me: Owner, grant: OfflineGrant, use: OfflineUse): Promise<Held> {
  const profile = profileOf(me);
  const { createWorkingSets, noteSeen, startOffline, unwrapDeviceKey } = use;
  const deviceKey = await unwrapDeviceKey(profile);
  const now = () => Date.now();
  const binding = await startOffline({
    api: queueApi(),
    client: () => heldRuntimeClient(me),
    // The API client reports every answer already (`watchRequests`): a send counts once.
    connection: { ...theConnection(), reportAnswer: noop },
    profile: { tenantId: me.tenant.id, userId: me.user.id },
    offlineKey: grant.key,
    recordTypes: () => queryClient.getQueryData(configQuery().queryKey)?.config.recordTypes ?? [],
    ...(deviceKey ? { workingSets: createWorkingSets({ api, profile, deviceKey, now }) } : {}),
    policy: () => api.offline.policy(),
    now,
    onAuth: () => emitAppEvent('unauthenticated'),
    onSignin: (reason) => emitAppEvent('signin-again', { reason, queue: true }),
    onRefresh: () => emitAppEvent('refresh-required'),
    // The app's own `me.get`, asked now and not at its next poll, wipes (`followRefusals`, device.ts).
    onRefused: () =>
      void queryClient.fetchQuery({ ...meQuery(), staleTime: 0, retry: false }).catch(noop),
  });
  // The clock guard of the window (design 2.5): only a clock inside the window may raise it.
  const seen = setInterval(() => {
    if (binding.source.open()) void noteSeen(profile, Date.now()).catch(noop);
  }, SEEN_MS);
  return {
    profile,
    deviceId: grant.deviceId,
    binding,
    deviceKey,
    stopSeen: () => clearInterval(seen),
  };
}

async function begin(me: Owner, rawKey: string | null | undefined, since: number): Promise<void> {
  if (since !== left) return;
  const profile = profileOf(me);
  if (!(await hasOfflineGrant(profile))) return;
  const use = await loadOfflineUse();
  if (since !== left) return;
  if (rawKey) await use.wrapDeviceKey(profile, rawKey);
  const grant = await use.loadGrant(profile);
  if (!grant || since !== left) return;
  const before = held;
  const key = before?.deviceKey;
  if (
    before?.deviceId !== grant.deviceId ||
    (rawKey && !(key && (await use.sealsWith(key, rawKey))))
  ) {
    const next = await bind(me, grant, use);
    if (since !== left) {
      await stopped(next);
      return;
    }
    // Another session of the same user: the new one takes over before the old one goes, so what is
    // on screen keeps its source.
    held = next;
    show(next);
    if (before) await stopped(before);
  }
  // Not after a start without a connection (null). Where no copy is kept any more only this answer
  // says that offline use is over, and on a data saver no timer asks for it.
  if (rawKey !== null) void held?.binding.recheckAll().catch(noop);
}

let turn: Promise<void> = Promise.resolve();

/**
 * Starts, or follows up, offline use for `me`: after every answer of `device.open` with its device
 * key (wrapped for the next start without a connection; then the server re-checks what the device
 * keeps), after a start without a connection with null, and without a copy with none. Resolves once the binding is there, or
 * at once without a grant; never rejects.
 */
export function startOfflineApp(me: Owner, rawDeviceKey: string | null | undefined): Promise<void> {
  const first = connection === null;
  const link = theConnection();
  if (rawDeviceKey === null) noteNoAnswer();
  // The server has just answered (`device.open`, or the `me` of a page without a copy), before
  // anybody listened. A browser that says offline all the same is wrong, and its word would hold
  // every read of the page back until the first probe.
  else if (first) link.reportAnswer(0);
  followMe();
  const profile = profileOf(me);
  if (started !== null && started !== profile) leave();
  started = profile;
  const since = left;
  turn = turn.then(() => begin(me, rawDeviceKey, since)).catch(noop);
  return turn;
}
