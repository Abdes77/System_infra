// The holder of a page that is a chunk of its own (TNAVS02; moved out of `router.tsx` so a page
// can use it too: the router imports the pages, so a page cannot import the router).
import { type ComponentType, use } from 'react';
import { emitAppEvent } from './api';
import { isChunkLoadError } from './pwa/chunk-errors';

/**
 * A page that is a chunk of its own (K6: not in the shell's first load). The route's `loader`
 * awaits `load()`, so the router keeps the current page, and the shell, on screen until the chunk
 * has arrived, then draws the page at once (QNAV.2). A chunk that cannot be loaded raises the
 * refresh prompt and fails the route's load (its error view, in the content area); the next visit
 * tries again. Should the page be drawn before its chunk is there, it suspends inside the shell's
 * content area.
 */
export function pageChunk<P extends object>(importer: () => Promise<ComponentType<P>>) {
  let Loaded: ComponentType<P> | undefined;
  let loading: Promise<void> | undefined;
  const load = (): Promise<void> => {
    if (Loaded) return Promise.resolve();
    loading ??= importer().then(
      (component) => {
        Loaded = component;
      },
      (error: unknown) => {
        loading = undefined;
        if (isChunkLoadError(error)) emitAppEvent('refresh-required');
        throw error;
      },
    );
    return loading;
  };
  function ChunkPage(props: P) {
    if (!Loaded) use(load());
    return Loaded ? <Loaded {...props} /> : null;
  }
  return Object.assign(ChunkPage, { load });
}
