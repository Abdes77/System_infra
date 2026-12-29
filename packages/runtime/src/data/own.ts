// What a screen goes on doing after an `await` is the work of the person who began it: once somebody
// else is signed in in this browser, its next request would go out in their name. Work asked through
// these is given up then, before a request is sent and once its answer is there. Whose turn it is
// says `OwnCache.mine` (`cache.ts`); nothing here holds a second opinion.
import type { OwnCache } from './cache.ts';
import { RuntimeDataError } from './errors.ts';

/** `call()` and its answer, or its refusal as it came; else `UNAUTHENTICATED`. */
export type Ask = <T>(call: () => Promise<T>) => Promise<T>;

/** Asks for the user `cache` was made for, and for nobody after them. */
export function askFor({ mine }: Pick<OwnCache, 'mine'>): Ask {
  const mineOnly = (): void => {
    if (!mine()) throw new RuntimeDataError('UNAUTHENTICATED', 'Somebody else is signed in');
  };
  return async (call) => {
    mineOnly();
    const [answer] = await Promise.allSettled([call()]);
    mineOnly();
    if (answer.status === 'rejected') throw answer.reason;
    return answer.value;
  };
}

/** `node` of an API client and everything below it, with every call made through `ask`. */
export function askedThrough<T extends object>(node: T, ask: Ask): T {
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
