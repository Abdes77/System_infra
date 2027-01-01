// Whether there is a portal to show, and what it looks like (QU23.4, QU23.5): the answer of
// bootstrap, kept outside React and outside the query clients, so that emptying a cache (a sign-out,
// another person) never takes the company's look, or the page under it, away.
import { useSyncExternalStore } from 'react';
import { type Bootstrap, bootstrap } from './api';

/**
 * What the root view shows: nothing yet; the page; or why there is none (no portal at this address,
 * shut for now, could not be loaded).
 */
export type PortalPhase = 'waiting' | 'open' | 'none' | 'locked' | 'unreachable';

export interface PortalState {
  phase: PortalPhase;
  /** What bootstrap last answered: the look stays while the portal cannot be reached. */
  portal: Bootstrap | null;
  /** Bootstrap is being asked. */
  asking: boolean;
}

let state: PortalState = { phase: 'waiting', portal: null, asking: false };
const listeners = new Set<() => void>();

function set(next: PortalState): void {
  state = next;
  for (const notify of listeners) notify();
}

/** Asks bootstrap; `found` is what the page shows when there is a portal that is open. */
async function ask(found: 'open' | 'unreachable'): Promise<void> {
  if (state.asking) return;
  set({ ...state, asking: true });
  try {
    const portal = await bootstrap();
    const phase = portal === null ? 'none' : portal.locked ? 'locked' : found;
    set({ phase, portal, asking: false });
  } catch {
    set({ ...state, phase: 'unreachable', asking: false });
  }
}

/** The first question; asked once, however often it is called. */
export function openPortal(): void {
  if (state.phase === 'waiting') void ask('open');
}

/** "Try again" of a portal that could not be loaded. */
export function askPortalAgain(): void {
  void ask('open');
}

/**
 * The API said that the portal of the open page is not there: the page is taken away at once and
 * bootstrap says what is shown instead. When it still answers a portal, something else is wrong,
 * and the page says that it could not be loaded rather than ask for the same thing in a circle.
 */
export function portalGone(): void {
  if (state.phase !== 'open') return;
  set({ ...state, phase: 'waiting' });
  void ask('unreachable');
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};

/** What the root view shows, and the look of it. */
export const usePortalState = (): PortalState => useSyncExternalStore(subscribe, () => state);

/** The company's bootstrap; null while there is none. */
export const usePortal = (): Bootstrap | null => usePortalState().portal;
