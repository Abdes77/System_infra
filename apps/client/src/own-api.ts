// What a screen sends and keeps for the person who opened it. A screen that waits for an answer may
// go on after somebody else signed in in this browser: its next request would go out in their name,
// and the answer into their cache. Work begun through `ownWork()` is given up then, before a request
// is sent and once its answer is there. Whose turn it is says the runtime (`ownCache`), for its own
// clients and for the app's alike.
import { type OwnCache, ownCache } from '@erp/runtime';
import { api, queryClient } from './api';

export interface OwnWork {
  /** The app's API: every call goes through `ask`. */
  api: typeof api;
  /** The app's cache, which finds and takes nothing once it is another person's. */
  cache: OwnCache;
  /** `call()` and its answer, or its refusal, for this person only; else `UNAUTHENTICATED`. */
  ask<T>(call: () => Promise<T>): Promise<T>;
}

/** What nobody hears of who is signed in now: the screen that asked is gone. */
const notTheirs = () =>
  Object.assign(new Error('Somebody else is signed in'), { code: 'UNAUTHENTICATED' });

/** `node` of an API client and everything below it, with every call made through `ask`. */
function askedThrough<T extends object>(node: T, ask: OwnWork['ask']): T {
  // The same object for the same name, as the client itself gives: components depend on it.
  const below = new Map<PropertyKey, unknown>();
  return new Proxy(node, {
    get(target, name) {
      if (!below.has(name)) {
        const value: unknown = Reflect.get(target, name);
        const wraps = (typeof value === 'object' && value !== null) || typeof value === 'function';
        below.set(name, wraps ? askedThrough(value as object, ask) : value);
      }
      return below.get(name);
    },
    apply: (target, _self, input) =>
      ask(() => Reflect.apply(target as unknown as () => Promise<unknown>, undefined, input)),
  });
}

/** The work of the person signed in now: a screen takes it once, as it opens. */
export function ownWork(): OwnWork {
  const cache = ownCache(queryClient);
  const ask: OwnWork['ask'] = async (call) => {
    if (!cache.mine()) throw notTheirs();
    const [answer] = await Promise.allSettled([call()]);
    if (!cache.mine()) throw notTheirs();
    if (answer.status === 'rejected') throw answer.reason;
    return answer.value;
  };
  return { api: askedThrough(api, ask), cache, ask };
}
