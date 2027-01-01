// What a screen of the app sends and keeps for the person who opened it (`askFor` of the runtime): a
// screen that waits for an answer may go on after somebody else signed in in this browser.
import { type Ask, askedThrough, askFor, type OwnCache, ownCache } from '@erp/runtime';
import { api, meQuery, queryClient } from './api';

export interface OwnWork {
  /** The app's API: every call goes through `ask`. */
  api: typeof api;
  /** The app's cache, which finds and takes nothing once it is another person's. */
  cache: OwnCache;
  /** `call()` and its answer, or its refusal, for this person only; else `UNAUTHENTICATED`. */
  ask: Ask;
}

/** The work of the person signed in now: a screen takes it once, as it opens. */
export function ownWork(): OwnWork {
  const cache = ownCache(queryClient);
  const ask = askFor(cache);
  return { api: askedThrough(api, ask), cache, ask };
}

/**
 * Whether the person of this page is still the one the server knows, asked now: somebody else who
 * signed in in another tab is unknown to this one, and what is sent would be sent in his name.
 */
export async function sameUser(work: OwnWork, userId: string): Promise<boolean> {
  const me = await work.ask(() => queryClient.fetchQuery({ ...meQuery(), staleTime: 0 }));
  return me.user.id === userId && work.cache.mine();
}
