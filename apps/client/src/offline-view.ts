// What the shell and the page loaders see of offline use (T21CS09e, docs/design/part-21.md 2.15,
// 4.3): whose it is, and whether another user's is still ending. The connection and the binding
// themselves are in offline.ts, which is loaded only once a device copy started (K6).
import type { OfflineRuntime } from '@erp/runtime';
import { useSyncExternalStore } from 'react';

/** Who a `me` names. */
export interface Owner {
  tenant: { id: string };
  user: { id: string };
}

export const profileOf = (me: Owner): string => `${me.tenant.id}:${me.user.id}`;

/** What a sign-out needs of a device with a grant. */
export interface SignOutCheck {
  /** The device's enrolment on the server. */
  deviceId: string;
  /** Asks the user when changes are not sent yet; false when they do not want to sign out. */
  maySignOut: () => Promise<boolean>;
}

/** Offline use as it is now; a new object at each change. */
interface View {
  /** The profile with offline use in this page. */
  held: (SignOutCheck & { profile: string; offline: OfflineRuntime }) | null;
  /** For a page without a binding (its start failed, or is not done yet): what it may still lose. */
  onDevice: () => Promise<SignOutCheck | null>;
  /** The profile whose offline use is ending, and when it has. */
  ending: { profile: string; ended: Promise<void> } | null;
}

let view: View = { held: null, onDevice: async () => null, ending: null };
const listeners = new Set<() => void>();

export const offlineView = (): View => view;

export function showOffline(next: Partial<View>): void {
  view = { ...view, ...next };
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** When another user's offline use has ended; null when none is ending. `me` is shown only then. */
export function offlineEnding(me: Owner): Promise<void> | null {
  const { ending } = view;
  return ending && ending.profile !== profileOf(me) ? ending.ended : null;
}

/** True for a page with offline use that has no connection: the server is not worth waiting for. */
export const isAway = (): boolean => view.held?.offline.connection.state() === 'offline';

/** Offline use of `me`, for the runtime; `waiting` while another user's is still ending. */
export function useOfflineApp(me: Owner | undefined): {
  offline: OfflineRuntime | undefined;
  waiting: boolean;
} {
  const { held } = useSyncExternalStore(subscribe, offlineView, offlineView);
  const offline = me && held?.profile === profileOf(me) ? held.offline : undefined;
  return { offline, waiting: me !== undefined && offlineEnding(me) !== null };
}
