// A layer that is loaded when a block first uses it (TUI17): the shell of the app holds only which
// members there are, the code comes in a chunk of its own. A hook of the layer suspends until the
// chunk is there (`BlockBoundary` shows the block as loading), so a component always runs all of
// its hooks or none; a call waits for it.
import { BlockChunkError } from '@erp/blocks';
import { use } from 'react';
import { toDataError } from '../errors.ts';
import type { Refusal } from './attempts.ts';

/** How long a failed load is kept: React draws a failed component again at once. */
const FAILED_MS = 5_000;

// biome-ignore lint/suspicious/noExplicitAny: any member of a layer
type Fn = (...args: any[]) => any;
type Members<T> = Record<keyof T, Fn>;

/** A call whose layer could not be loaded, or not in time: nothing was asked of the server, and that is known. */
const notLoaded = ({ cause }: BlockChunkError): Refusal => {
  const error = toDataError(cause);
  return Object.assign(error, { refusal: error.code, noAnswer: false });
};

/**
 * Loads one module once, also ahead of its first use with `load`. Called with `make`, it gives for
 * what that builds from the module the way to name a hook and a call before the module is there. Once
 * loaded nothing suspends again, also for a layer built anew.
 */
export function later<M>(load: () => Promise<M>) {
  let loaded: M | undefined;
  let loading: Promise<M> | undefined;
  const start = (): Promise<M> => {
    loading ??= load().then(
      (module) => {
        loaded = module;
        // As `use()` marks a promise that has ended: read from now on, it suspends nobody.
        const ended = loading as Promise<M> & { status?: 'fulfilled'; value?: M };
        ended.status = 'fulfilled';
        ended.value = module;
        return module;
      },
      (error: unknown) => {
        setTimeout(() => {
          loading = undefined;
        }, FAILED_MS);
        // The placeholder of a block then says that a part could not be loaded.
        throw new BlockChunkError('data layer', error);
      },
    );
    return loading;
  };
  /** `mine`: whether the client is still the user's these members are for. */
  const members = <T extends Members<T>>(make: (module: M) => T, mine: () => boolean) => {
    let made: T | undefined;
    const from = (module: M): T => {
      made ??= make(module);
      return made;
    };
    return {
      // Always through `use()`, also once loaded: a component that suspended with it and ends
      // without it is an error to React.
      hook: <K extends keyof T>(name: K): T[K] =>
        ((...args) => from(use(start()))[name](...args)) as T[K],
      /** Without its layer the call rejects with a `Refusal`, or answers what `unloaded` makes of it. */
      call: <K extends keyof T>(
        name: K,
        unloaded?: (error: Refusal) => Awaited<ReturnType<T[K]>>,
      ): T[K] =>
        (async (...args) => {
          // Once loaded without a wait: what a call does first stands before the press has ended.
          let module = loaded;
          try {
            module ??= await start();
            // Pressed by the user before, while the layer was loading: it is not sent as the next.
            if (!mine())
              throw new BlockChunkError('data layer', new Error('Another user signed in'));
          } catch (failed) {
            const error = notLoaded(failed as BlockChunkError);
            if (unloaded) return unloaded(error);
            throw error;
          }
          return from(module)[name](...args);
        }) as T[K],
    };
  };
  return Object.assign(members, { load: start });
}
