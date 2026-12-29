// The rest between the two factors of a sign-in (TUI01S14). Whoever signs in again over an open page
// has no session from the first factor until the authenticator's code is accepted: the browser's
// cookie, which every tab of the address shares, is gone meanwhile. A page that asked the server in
// that time would hear that its session ended, and would empty itself and the device. So it rests:
// what reads by itself waits, and is read once afterwards.
//
// Here is what the reads of a page ask, part of the shell's first load (K6). Beginning and ending a
// rest is in `resting.ts`, which is loaded with whoever does it.
import type { QueryClient } from '@tanstack/react-query';
import { errorCodeOf } from '../errors.ts';

/** The rest as it is now; only `resting.ts` changes it, but for `byItself`. */
export const rest = {
  /** Grows when a rest begins and when it ends. */
  turn: 0,
  /** Nothing is read; false again while it is asked who is signed in. */
  deep: false,
  /**
   * From the beginning until it is known who is signed in: ends when a read may go out. `who`: the
   * read says who is signed in, so it need not wait for that. `signal` is asked for only by a read
   * that waits.
   */
  hold: undefined as ((who?: boolean, signal?: () => AbortSignal) => Promise<void>) | undefined,
  /** True while a read that nobody pressed for is being started. */
  byItself: false,
};

/** True from the beginning of a rest until it is known who is signed in. */
export const isResting = (): boolean => !!rest.hold;

/** The moment a request is made, for `restedSince`. */
export const restMark = (): number => rest.turn;

/**
 * True when the page rested at some time since `mark`: an `UNAUTHENTICATED` that answers a request
 * of then says nothing of the session there is now.
 */
export const restedSince = (mark: number): boolean => rest.deep || rest.turn !== mark;

/** Asked when a request is made: whether it is a read the page makes by itself, not a press. */
export const readsByItself = (): boolean => rest.byItself;

/**
 * What `read` answers, for a read the page makes by itself: it waits while the page rests, and is
 * made again when the rest was the reason of its `UNAUTHENTICATED`. `who` and `signal` as `hold`
 * takes them.
 */
export async function whenAwake<T>(
  read: () => T | Promise<T>,
  who?: boolean,
  signal?: () => AbortSignal,
): Promise<T> {
  for (;;) {
    if (rest.hold) await rest.hold(who, signal);
    const mark = rest.turn;
    try {
      rest.byItself = true;
      const answer = read();
      rest.byItself = false;
      return await answer;
    } catch (error) {
      rest.byItself = false;
      if (errorCodeOf(error) !== 'UNAUTHENTICATED' || !restedSince(mark)) throw error;
    }
  }
}

type ReadFn = (context: { queryKey: readonly unknown[]; signal: AbortSignal }) => unknown;

/** What `restReads` made of each query function: the same one for the same one. */
const gated = new WeakMap<ReadFn, ReadFn>();

/**
 * From now on every query of `client`, whoever asks it, is read through `whenAwake`: each passes
 * `defaultQueryOptions` before it is read. The two that say who is signed in are `me` and, on the
 * platform address, `owner`. Call it once, before anything is read.
 */
export function restReads(client: QueryClient): void {
  const plain = client.defaultQueryOptions.bind(client);
  client.defaultQueryOptions = ((options: Parameters<typeof plain>[0]) => {
    const given = plain(options) as { queryFn?: ReadFn };
    const read = given.queryFn;
    // Options that passed here before are given back as they are; `skipToken` is no function.
    if (given !== options && typeof read === 'function') {
      let made = gated.get(read);
      if (!made) {
        made = (context) =>
          whenAwake(
            () => read(context),
            /^(me|owner)$/.test(`${context.queryKey[0]}`),
            // TanStack Query cancels a query whose signal was looked at when nobody shows it.
            () => context.signal,
          );
        gated.set(read, made);
      }
      given.queryFn = made;
    }
    return given;
  }) as typeof client.defaultQueryOptions;
}
