// The client's start from the device copy (docs/design/part-13.md 2.10, 2.11, 4.1; Q13.9, Q13.11).
// `startDevice` runs before the router renders. With a stored profile that `device.open` confirmed
// it seeds the app's query client with `me`, the configuration and the branding, so the router's
// loaders ask nothing, and keeps the boot for the shell, which hands it to `AppRuntime`. Without
// one the app starts as today and, once `me` lists `device.copy` outside a support session, opens
// a profile in the background and starts writing. Whatever happens, the start never waits longer
// than `BOOT_DEADLINE_MS` and never fails because of the copy.
import {
  BOOT_DEADLINE_MS,
  BOOT_OPEN_TIMEOUT_MS,
  type Branding,
  bootDevice,
  bootWithoutCopy,
  type DeviceBoot,
  type DeviceMe,
  persistQueries,
} from '@erp/runtime';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { api, brandingQuery, configQuery, meQuery, queryClient } from './api';
import { isAppHost } from './host';

/** The feature without which nothing is kept on the device. */
const DEVICE_FEATURE = 'device.copy';
/** The limit of the background start without a profile (`device.open`, then the store). */
const BACKGROUND_LIMIT_MS = BOOT_OPEN_TIMEOUT_MS + BOOT_DEADLINE_MS;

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

function setBoot(boot: DeviceBoot): void {
  current = boot;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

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
 * `BOOT_DEADLINE_MS`; on `app.<domain>` it does nothing.
 */
export async function startDevice(client: QueryClient = queryClient): Promise<void> {
  let decided = false;
  const work = (async () => {
    if (isAppHost()) {
      decided = true;
      return;
    }
    const boot = await bootDevice({ open: (input) => api.device.open(input) });
    // Past the deadline today's start has begun: a late boot is not used.
    if (decided) return;
    decided = true;
    if (boot) seed(client, boot);
    else followWithoutCopy(client);
  })();
  await within(work, BOOT_DEADLINE_MS, undefined);
  if (decided) return;
  decided = true;
  try {
    followWithoutCopy(client);
  } catch {
    // The copy is an optimisation: the app starts as today.
  }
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

/**
 * Writes `client`'s `me` and configuration into the profile (the boot's store and rules), and the
 * branding whenever `brandingQuery` succeeds.
 */
function follow(client: QueryClient, boot: DeviceBoot): void {
  persistQueries(client, boot.store, boot.rules(client));
  client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success' || event.action.manual) return;
    if (!sameKey(event.query.queryKey, BRANDING_KEY)) return;
    void boot.store.setBranding(event.query.state.data as Branding).catch(() => undefined);
  });
}

/**
 * Reads the seeded configuration and branding again, once, in the background: the stored values
 * were confirmed by versions and features, but the branding has no version. Called after the
 * shell's first render; a locked workspace asks neither.
 */
export function refreshAfterStart(client: QueryClient = queryClient): void {
  if (refreshed || seeded.length === 0) return;
  refreshed = true;
  const keys = seeded;
  seeded = [];
  if (client.getQueryData<Me>(ME_KEY)?.locked === true) return;
  for (const key of keys) {
    if (sameKey(key, CONFIG_KEY)) void client.prefetchQuery({ ...configQuery(), staleTime: 0 });
    if (sameKey(key, BRANDING_KEY)) void client.prefetchQuery({ ...brandingQuery(), staleTime: 0 });
  }
}

/**
 * Today's start: once a successful `me` lists `device.copy` and is no support session,
 * `device.open` is asked once, with no index, in the background; its profile is then written.
 */
function followWithoutCopy(client: QueryClient): void {
  let started = false;
  const consider = (me: Me | undefined) => {
    if (started || !me) return;
    if (!me.features.includes(DEVICE_FEATURE) || me.support != null) return;
    started = true;
    unsubscribe();
    void openInBackground(client).catch(() => undefined);
  };
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    if (!sameKey(event.query.queryKey, ME_KEY)) return;
    consider(event.query.state.data as Me | undefined);
  });
  const held = client.getQueryState<Me>(ME_KEY);
  if (held?.status === 'success') consider(held.data);
}

async function openInBackground(client: QueryClient): Promise<void> {
  const boot = await within(
    (async () => bootWithoutCopy(await api.device.open({ storeId: null, index: null })))(),
    BACKGROUND_LIMIT_MS,
    null,
  );
  if (!boot) return;
  // The user may have signed out or changed meanwhile: the profile is only for this `me`.
  const me = client.getQueryData<DeviceMe>(ME_KEY);
  if (!me || me.tenant.id !== boot.me.tenant.id || me.user.id !== boot.me.user.id) return;
  follow(client, boot);
  const branding = client.getQueryState<Branding>(BRANDING_KEY);
  if (branding?.status === 'success' && branding.data) {
    void boot.store.setBranding(branding.data).catch(() => undefined);
  }
  setBoot(boot);
}
