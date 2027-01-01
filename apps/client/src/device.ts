// The client's start from the device copy (docs/design/part-13.md 2.10, 2.11, 4.1; Q13.9, Q13.11).
// `startDevice` runs before the router renders. With a stored profile that `device.open` confirmed
// it seeds the app's query client with `me`, the configuration and the branding, so the router's
// loaders ask nothing, and keeps the boot for the shell, which hands it to `AppRuntime`. Without
// one the app starts as today and, once `me` lists `device.copy` outside a support session, opens
// a profile in the background and starts writing. Whatever happens, the start never waits longer
// than `BOOT_DEADLINE_MS` (with offline use, `OFFLINE_USE_WAIT_MS` more) and never fails because of
// the copy. While the app runs (design 2.9) the copy follows the app's `me` (the feature gone or a
// support session wipes it, new versions drop the old entries), a sign-out or a refused session lets
// the boot go, and the tenant's mode is asked again when the page is shown and about every 15
// minutes: `memory`, or a refusal that is no time-out, network error, 5xx or `TENANT_LOCKED`, wipes
// every profile and stops writing. A `me.get` that refuses the user does the same (`followRefusals`).
//
// Without a connection a device with offline use starts from its copy alone (`bootOffline`,
// docs/design/part-21.md 2.15; Q21.44): it seeds as any boot does, and `device.open` is asked again
// whenever the connection is there (`openAgain` in offline.ts). Its answer takes T13A's path: what it
// confirmed replaces what was shown. Every answer of `device.open` also goes to offline.ts
// (`startOfflineApp`).
import { type BlockNode, type BlockRegistry, blockShown, preloadBlock } from '@erp/blocks';
import {
  BOOT_DEADLINE_MS,
  BOOT_OPEN_TIMEOUT_MS,
  type Branding,
  bootDevice,
  bootWithoutCopy,
  type DeviceBoot,
  type DeviceMe,
  type DeviceOpenAnswer,
  hasOfflineGrant,
  isResting,
  keepsProfile,
  landingPageOf,
  loadBootOffline,
  loadPersonalCode,
  lockedPagesOf,
  pageIdOf,
  personalLayer,
  refusesUser,
  restedSince,
  restMark,
  wipeAllDeviceCopies,
  wipeOnRefusal,
} from '@erp/runtime';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import {
  api,
  brandingQuery,
  configQuery,
  type DeviceMode,
  emitAppEvent,
  meQuery,
  onAppEvent,
  queryClient,
} from './api';
import { isAppHost } from './host';
import { offlineView, profileOf, showOffline } from './offline-view';

/** The feature without which nothing is kept on the device. */
const DEVICE_FEATURE = 'device.copy';
/** The limit of the background start without a profile (`device.open`, then the store). */
const BACKGROUND_LIMIT_MS = BOOT_OPEN_TIMEOUT_MS + BOOT_DEADLINE_MS;
/** The longest the first render of a start from the copy waits for its page's block code. */
export const START_BLOCKS_WAIT_MS = 300;
/** The longest the first render waits for offline use to be there, past the start itself. */
export const OFFLINE_USE_WAIT_MS = 1500;
/** About how often the tenant's mode is asked again while the app is open. */
export const MODE_RECHECK_MS = 15 * 60_000;

const ME_KEY: QueryKey = meQuery().queryKey;
const CONFIG_KEY: QueryKey = configQuery().queryKey;
const BRANDING_KEY: QueryKey = brandingQuery().queryKey;

type Me = Awaited<ReturnType<typeof api.me.get>>;
type ResolvedAnswer = Awaited<ReturnType<typeof api.config.resolved>>;

/** The boot the shell hands to `AppRuntime`; null for today's way of working. */
let current: DeviceBoot | null = null;
const listeners = new Set<() => void>();
/** The keys seeded from the copy, read again once after the first render. */
let seeded: QueryKey[] = [];
let refreshed = false;
/** The app's client the copy follows; null on `app.<domain>` and before `startDevice`. */
let appClient: QueryClient | null = null;
/** Stops what writes the app's client into the current boot's profile. */
let stopApp: (() => void) | null = null;
/** Stops the wait for a `me` that lets the background start run. */
let stopBackground: (() => void) | null = null;
/** True once the tenant's mode is watched (page shown, the 15-minute timer). */
let watching = false;
let rechecking = false;
/**
 * Counts the stops (`memory`, a refusal, "keep nothing" saved): a background open begun before
 * one is not used.
 */
let stopped = 0;

function setBoot(boot: DeviceBoot): void {
  current = boot;
  for (const listener of listeners) listener();
  watchMode();
}

/**
 * Lets the current boot go: nothing more is written, its profile is wiped and the shell hands
 * the runtime no boot any more. With `again`, the background start waits for the next `me` that
 * allows a copy (another sign-in, the feature back).
 *
 * With `refused` the server refused the user (`refusesUser`). Offline use ends in this page first, so
 * that nothing under way writes after the wipe; then the working sets and every `wrap` go
 * (docs/design/part-21.md 2.16): `offline.check` is refused the same way, so no answer about the
 * grant would ever take them away. The profile goes last. False, and it stays, when that wipe
 * failed: the next start asks for it again.
 */
async function releaseBoot(again: boolean, refused = false): Promise<boolean> {
  const boot = current;
  current = null;
  stopApp?.();
  stopApp = null;
  for (const listener of listeners) listener();
  if (again && appClient) followWithoutCopy(appClient, false);
  if (refused) {
    emitAppEvent('user-refused');
    try {
      await offlineView().ending?.ended;
      await wipeOnRefusal();
    } catch {
      return false;
    }
  }
  if (boot) await boot.wipe().catch(() => undefined);
  return true;
}

/**
 * `memory`, or a refusal, while the app is open: every profile goes and nothing is written. With
 * `refused` offline use goes too (`releaseBoot`). After any other answer `offline.check` still tells
 * what becomes of it (`not_eligible` after `memory`), and the binding applies that. `again` as for
 * `releaseBoot`; false when the wipe of a refusal failed.
 */
async function stopCopy(refused = false, again = false): Promise<boolean> {
  stopped += 1;
  stopBackground?.();
  stopBackground = null;
  if (!(await releaseBoot(again, refused))) return false;
  await wipeAllDeviceCopies().catch(() => undefined);
  return true;
}

/**
 * `me.get` refused the user (`refusesUser`): the same as a refused re-check, once until a `me`
 * answers again. Every start asks `me.get`, and the shell goes on asking; `device.open` is asked
 * only for a profile row or a current boot, and a copy that went for another reason leaves working
 * sets without either. After a start without a connection `openAgain` (offline.ts) hears it. The
 * next `me` that allows a copy still opens one: somebody may sign in on this page.
 */
function followRefusals(client: QueryClient): void {
  let done = false;
  client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || !sameKey(event.query.queryKey, ME_KEY)) return;
    const { action } = event;
    if (action.type === 'success') done = false;
    if (action.type !== 'error' || done || current?.offline || !refusesUser(action.error)) return;
    done = true;
    void stopCopy(true, true).then((wiped) => {
      if (!wiped) done = false;
    });
  });
}

// Signed out, or a session the server refused: the boot belongs to that session (api.ts wipes
// every profile of the address).
onAppEvent('signed-out', () => void releaseBoot(true));
onAppEvent('unauthenticated', () => void releaseBoot(true));

/**
 * The settings page saved "keep nothing" (design 2.8): this browser stops writing and every
 * profile of the address is wiped at once, without waiting for a reload or the next check.
 */
export async function stopDeviceCopy(): Promise<void> {
  await stopCopy();
}

/** The generation (`stopped`) of the open `resumeDeviceCopy` has under way, if any. */
let resuming: number | null = null;

/**
 * The settings page saved "keep a copy": when no profile is open in this page, the background
 * start opens one at once (as it does for any `me` that allows a copy) instead of at the next start.
 * One save is heard twice (the event and the page), so nothing begins beside an open it began.
 */
export function resumeDeviceCopy(): void {
  if (!appClient || current || resuming === stopped) return;
  followWithoutCopy(appClient, true, (open) => {
    const generation = stopped;
    resuming = generation;
    void open.finally(() => {
      if (resuming === generation) resuming = null;
    });
  });
}

// "Data on devices" saved from wherever (api.ts), also by a block of a company's page: this browser
// follows at once (Q13.15).
onAppEvent<DeviceMode>('device-mode', ({ mode }) => {
  if (mode === 'memory') void stopDeviceCopy();
  else resumeDeviceCopy();
});

const TIMED_OUT = Symbol('timed out');

/**
 * Asks `device.open` again, with no index, for the tenant's mode only (the answer is always
 * `fresh`; its key is not used): `memory`, or a refusal that is not a time-out, a network error,
 * a 5xx or `TENANT_LOCKED`, wipes every profile and stops writing. Only while a boot is current that
 * the server confirmed: after a start without a connection `openAgain` (offline.ts) asks.
 */
export async function recheckDeviceMode(): Promise<void> {
  const boot = current;
  if (!boot || boot.offline || rechecking || isResting()) return;
  const mark = restMark();
  rechecking = true;
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<typeof TIMED_OUT>((resolve) => {
      timer = setTimeout(() => resolve(TIMED_OUT), BOOT_OPEN_TIMEOUT_MS);
    });
    const outcome = await Promise.race([
      api.device.open({ storeId: boot.answer.storeId, index: null }).then(
        (answer) => ({ answer }),
        (error: unknown) => ({ error }),
      ),
      limit,
    ]).finally(() => clearTimeout(timer));
    if (outcome === TIMED_OUT || current !== boot) return;
    if ('error' in outcome) {
      // Between the two factors of a sign-in the server says nothing against the user.
      if (keepsProfile(outcome.error) || restedSince(mark)) return;
    } else if (outcome.answer?.mode !== 'memory') {
      const { storeId, key, me } = outcome.answer ?? {};
      // The key of another session does not open this copy: the page that starts with it wraps it.
      if (key && me && storeId === boot.answer.storeId) void followOffline(boot, { me, key });
      return;
    }
    // After a refusal too the next `me` that allows a copy opens one: back in a network the workspace
    // allows, this page sends what waits without being loaded again.
    const refused = 'error' in outcome && refusesUser(outcome.error);
    await stopCopy(refused, refused);
  } finally {
    rechecking = false;
  }
}

/** Asks for the tenant's mode whenever the page is shown again, and every `MODE_RECHECK_MS`. */
function watchMode(): void {
  if (watching || typeof document === 'undefined') return;
  watching = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void recheckDeviceMode();
  });
  setInterval(() => void recheckDeviceMode(), MODE_RECHECK_MS);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** No copy is kept for `me`: a device that still holds a grant goes on in offline.ts (2.16). */
async function withoutCopy(me: Me | undefined): Promise<void> {
  if (me && (await hasOfflineGrant())) {
    await (await import('./offline')).offlineWithoutCopy(me);
  }
}

showOffline({
  onDevice: async () =>
    (await hasOfflineGrant()) ? (await import('./offline')).signOutOnDevice() : null,
});

/** The boot of this start (or of the background start), when there is one. */
export function currentDeviceBoot(): DeviceBoot | null {
  return current;
}

/** Who a `me` names: its tenant and its user. */
type Owner = { tenant: { id: string }; user: { id: string } };

/**
 * The boot, only while `me` is its tenant and user: the boot lives as long as the page, and a
 * shell drawn later for another sign-in must not be handed (and hydrated from) another user's copy.
 */
export function deviceBootFor(me: Owner | null | undefined): DeviceBoot | null {
  const boot = current;
  if (!boot || !me) return null;
  if (me.tenant.id !== boot.me.tenant.id || me.user.id !== boot.me.user.id) return null;
  return boot;
}

/**
 * The boot for a component, while `me` is its tenant and user; it appears when the background
 * start opened a profile.
 */
export function useDeviceBoot(me: Owner | null | undefined): DeviceBoot | null {
  useSyncExternalStore(subscribe, currentDeviceBoot, currentDeviceBoot);
  return deviceBootFor(me);
}

const sameKey = (a: QueryKey, b: QueryKey) => JSON.stringify(a) === JSON.stringify(b);

/** `work`, or `fallback` when it fails or is still running after `ms`. */
function within<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([work.catch(() => fallback), limit]).finally(() => clearTimeout(timer));
}

/**
 * Starts from the device copy before the first render. Never throws, and never waits longer than
 * `BOOT_DEADLINE_MS`; on `app.<domain>` it does nothing. A start from the copy also waits, at most
 * `OFFLINE_USE_WAIT_MS`, until offline use is there (at once without a grant): a query that began
 * before it, without a connection, would stand still until the connection returns.
 */
export async function startDevice(client: QueryClient = queryClient): Promise<void> {
  let decided = false;
  let offlineUse: Promise<void> | undefined;
  const work = (async () => {
    if (isAppHost()) {
      decided = true;
      return;
    }
    appClient = client;
    followRefusals(client);
    const boot = await bootDevice({
      open: (input) => api.device.open(input),
      offline: async () => {
        const bootOffline = await loadBootOffline();
        return bootOffline(Date.now());
      },
    });
    // Past the deadline today's start has begun: a late boot is not used.
    if (decided) return;
    decided = true;
    if (!boot) {
      followWithoutCopy(client);
      return;
    }
    seed(client, boot);
    const use = followOffline(boot, boot.answer, client);
    offlineUse = hasOfflineGrant(profileOf(boot.me)).then((granted) => (granted ? use : undefined));
  })();
  await within(work, BOOT_DEADLINE_MS, undefined);
  if (offlineUse) await within(offlineUse, OFFLINE_USE_WAIT_MS, undefined);
  if (decided) return;
  decided = true;
  try {
    followWithoutCopy(client);
  } catch {
    // The copy is an optimisation: the app starts as today.
  }
}

/**
 * Hands an answer of `device.open`, or a start without one (no key), to offline use: the page's
 * connection and, on a device with a grant, the binding (offline.ts, a chunk of its own: K6). After
 * a start without a connection `device.open` is asked again whenever the connection is there.
 * Resolves once offline use is there; never rejects.
 */
async function followOffline(
  boot: DeviceBoot,
  { me, key }: Pick<DeviceOpenAnswer, 'me' | 'key'>,
  client: QueryClient = queryClient,
): Promise<void> {
  const offline = await import('./offline').catch(() => null);
  // Let go while the code was loaded: the session it was for may be over.
  if (!offline || current !== boot) return;
  const started = offline.startOfflineApp(me, key);
  if (boot.offline) {
    offline.openAgainWhenConnected({
      isCurrent: () => current === boot,
      hasBoot: () => current !== null,
      take(next) {
        stopApp?.();
        stopApp = null;
        seed(client, next);
        seeded = [];
        void followOffline(next, next.answer);
      },
      async letGo(memory, refused) {
        seeded = [];
        await (memory ? stopCopy() : releaseBoot(true, refused));
      },
      client,
    });
  }
  await started;
}

/** Every node of a block tree, parents first. */
function nodesOf(node: BlockNode, into: BlockNode[] = []): BlockNode[] {
  into.push(node);
  for (const child of node.children ?? []) nodesOf(child, into);
  for (const nodes of Object.values(node.slots ?? {})) for (const n of nodes) nodesOf(n, into);
  return into;
}

/**
 * Loads the code of the blocks of the page at the address (at `/`, where the installed app starts,
 * of the page it leads to, as `homePageId` finds it), by the configuration the start from
 * the copy confirmed, before the first render (KI1, T13AS10). A block whose code is there draws
 * its stored rows in the first render; one that is not shows a loading placeholder, and React then
 * holds the rows back until 300 ms after it appeared. So the first render waits for the code, but
 * never longer than `START_BLOCKS_WAIT_MS`, past which the placeholder costs no more than waiting.
 * (Definitions that are not there by then are waited for by the signed-in area itself, router.tsx.)
 * Only code is loaded; nothing is read or asked for. Resolves at once without a boot, without a
 * stored configuration, or for an address that is no page; never rejects. With `definitions`, the
 * promise of a registry that is still being filled, it waits for that first, within the same time.
 */
export async function preloadStartScreen(
  registry: BlockRegistry,
  pathname = location.pathname,
  definitions?: Promise<unknown>,
): Promise<void> {
  // Whoever asked for them shows the failure.
  definitions?.catch(() => {});
  const boot = current;
  if (!boot || boot.config === null) return;
  askForOwnOrder(boot);
  const code = definitions
    ? definitions.then(
        () => loadStartCode(boot, registry, pathname),
        () => undefined,
      )
    : loadStartCode(boot, registry, pathname);
  await within(code, START_BLOCKS_WAIT_MS, undefined);
}

/**
 * Asks for the code that lays the user's own order (only for who has one), beside the definitions of
 * the blocks and not behind them: the first drawing waits for both, whatever page it is.
 */
function askForOwnOrder(boot: DeviceBoot): void {
  try {
    if (personalLayer(boot.config as ResolvedAnswer, boot.me.features)) void loadPersonalCode();
  } catch {
    // The copy is an optimisation: the shell asks for it as it draws.
  }
}

/** Loads the code of the blocks of the page at `pathname`; never rejects. */
async function loadStartCode(
  boot: DeviceBoot,
  registry: BlockRegistry,
  pathname: string,
): Promise<void> {
  const loads: Promise<unknown>[] = [];
  try {
    const answer = boot.config as ResolvedAnswer;
    const { config } = answer;
    const pageId =
      pathname === '/'
        ? landingPageOf(config, { locked: lockedPagesOf(boot.me.shell) })
        : pageIdOf(pathname);
    const page = config?.pages?.find((p) => p.id === pageId);
    if (!page) return;
    // A page the user arranged is drawn in their order from the first render on.
    if (personalLayer(answer, boot.me.features)) loads.push(loadPersonalCode());
    const view = { features: boot.me.features, recordTypes: config.recordTypes };
    for (const node of nodesOf(page.root)) {
      const def = registry.get(node.type);
      if (!def || !boot.me.features.includes(def.feature)) continue;
      if (!blockShown(def, node, view)) continue;
      // `preloadBlock` keeps the loaded component for the render; the same import tells when.
      preloadBlock(def);
      loads.push(Promise.resolve(def.component()).catch(() => undefined));
    }
  } catch {
    // The copy is an optimisation: the page loads its blocks as it renders.
    return;
  }
  if (loads.length === 0) return;
  // A task later, so that `preloadBlock` has noted each loaded component.
  await Promise.all(loads);
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Puts the confirmed `me`, configuration and branding into `client` and keeps the boot. */
function seed(client: QueryClient, boot: DeviceBoot): void {
  client.setQueryData(ME_KEY, boot.me);
  if (boot.config !== null) {
    client.setQueryData<ResolvedAnswer>(CONFIG_KEY, boot.config as ResolvedAnswer);
    seeded.push(CONFIG_KEY);
  }
  if (boot.branding !== null) {
    client.setQueryData<Branding>(BRANDING_KEY, boot.branding);
    seeded.push(BRANDING_KEY);
  }
  follow(client, boot);
  setBoot(boot);
}

/** True for a `me` under which a copy is kept: it lists `device.copy` outside a support session. */
const allowsCopy = (me: Me) => me.features.includes(DEVICE_FEATURE) && me.support == null;

/**
 * Writes `client`'s `me` and configuration into the profile (the boot's store and rules), and the
 * branding whenever `brandingQuery` succeeds; hands every new `me` of `client` to the boot: one
 * of another user or that allows no copy lets the boot go (its profile is wiped), new versions
 * drop the old entries.
 */
function follow(client: QueryClient, boot: DeviceBoot): void {
  stopApp?.();
  // Subscribed before the writer: a `me` under new versions is followed first, so the writer
  // stores that very answer under them.
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    const data = event.query.state.data;
    if (sameKey(event.query.queryKey, ME_KEY) && data) {
      if (current !== boot) return;
      const me = data as Me;
      // Another user or tenant (another tab signed in), no copy allowed, or a profile the
      // runtime's `me` already wiped: the boot goes; the next `me` that allows a copy opens one.
      if (
        me.tenant.id !== boot.me.tenant.id ||
        me.user.id !== boot.me.user.id ||
        !allowsCopy(me) ||
        boot.wiped
      ) {
        void releaseBoot(true);
      } else void boot.follow(me as DeviceMe);
      return;
    }
    if (event.action.manual || !sameKey(event.query.queryKey, BRANDING_KEY)) return;
    void boot.store.setBranding(data as Branding).catch(() => undefined);
  });
  const stopWriting = boot.persist(client);
  stopApp = () => {
    stopWriting();
    unsubscribe();
  };
}

/**
 * Reads the seeded configuration and branding again, once, in the background: the stored values
 * were confirmed by versions and features, but the branding has no version. Called after the
 * shell's first render; the reads wait until the first screen from the copy is drawn (the blocks
 * of a page load their code first), so nothing is asked before the stored rows are on screen. A
 * locked workspace asks neither.
 */
export function refreshAfterStart(client: QueryClient = queryClient): void {
  // Without a connection there is nobody to ask: offline.ts reads them when the server is back.
  if (refreshed || seeded.length === 0 || current?.offline) return;
  refreshed = true;
  const keys = seeded;
  seeded = [];
  if (client.getQueryData<Me>(ME_KEY)?.locked === true) return;
  const read = () => {
    for (const key of keys) {
      if (sameKey(key, CONFIG_KEY)) void client.prefetchQuery({ ...configQuery(), staleTime: 0 });
      if (sameKey(key, BRANDING_KEY)) {
        void client.prefetchQuery({ ...brandingQuery(), staleTime: 0 });
      }
    }
  };
  const boot = current;
  if (!boot) {
    read();
    return;
  }
  void within(boot.drawn(), BOOT_DEADLINE_MS, undefined).then(read);
}

/**
 * Today's start: once a successful `me` lists `device.copy` and is no support session,
 * `device.open` is asked once, with no index, in the background; its profile is then written.
 * With `held` false only a `me` that arrives from now on counts (after a boot was let go).
 * `opening` is handed the background open, when one begins.
 */
function followWithoutCopy(
  client: QueryClient,
  held = true,
  opening?: (open: Promise<void>) => void,
): void {
  stopBackground?.();
  let started = false;
  let without = false;
  const consider = (me: Me | undefined) => {
    if (started || !me) return;
    if (!allowsCopy(me)) {
      if (!without) void withoutCopy(me).catch(() => undefined);
      without = true;
      return;
    }
    started = true;
    stop();
    const open = openInBackground(client).catch(() => undefined);
    opening?.(open);
  };
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    if (!sameKey(event.query.queryKey, ME_KEY)) return;
    consider(event.query.state.data as Me | undefined);
  });
  const stop = () => {
    unsubscribe();
    if (stopBackground === stop) stopBackground = null;
  };
  stopBackground = stop;
  if (!held) return;
  const state = client.getQueryState<Me>(ME_KEY);
  if (state?.status === 'success') consider(state.data);
}

async function openInBackground(client: QueryClient): Promise<void> {
  const generation = stopped;
  const boot = await within(
    (async () => bootWithoutCopy(await api.device.open({ storeId: null, index: null })))(),
    BACKGROUND_LIMIT_MS,
    null,
  );
  if (!boot) return withoutCopy(client.getQueryData<Me>(ME_KEY));
  // The copy was stopped while `device.open` was on its way: nothing is written for this page.
  if (stopped !== generation) {
    await boot.wipe().catch(() => undefined);
    return;
  }
  // The user may have signed out or changed meanwhile: the profile is only for this `me`, and
  // none is left behind for a session that is gone.
  const me = client.getQueryData<Me>(ME_KEY);
  if (!me || me.tenant.id !== boot.me.tenant.id || me.user.id !== boot.me.user.id) {
    await boot.wipe().catch(() => undefined);
    return;
  }
  if (!allowsCopy(me)) {
    await boot.wipe().catch(() => undefined);
    followWithoutCopy(client, false);
    return;
  }
  follow(client, boot);
  const branding = client.getQueryState<Branding>(BRANDING_KEY);
  if (branding?.status === 'success' && branding.data) {
    void boot.store.setBranding(branding.data).catch(() => undefined);
  }
  setBoot(boot);
  void followOffline(boot, boot.answer);
}
