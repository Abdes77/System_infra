// The holder of a page that is a chunk of its own (TNAVS02; moved out of `router.tsx` so a page
// can use it too: the router imports the pages, so a page cannot import the router).
import { useTranslation } from '@erp/i18n';
import type { QueryClient } from '@tanstack/react-query';
import { type ComponentType, type ReactElement, use } from 'react';
import { emitAppEvent, queryClient } from './api';
import { cachedMe } from './page-data';
import { isChunkLoadError } from './pwa/chunk-errors';

/** The signed-in user a page's data loader decides with: the `me` the sign-in check cached. */
export type PageMe = NonNullable<ReturnType<typeof cachedMe>>;

/**
 * What a page's chunk may export as `loadData` (TNAV2S04): it puts the data the page draws at
 * first paint in the app's query client, for the user the page lets in (the page's own check,
 * copied), and never throws an API error. `deps` is what the route's loader passes to `load`.
 */
export type PageDataLoader<D = undefined> = (
  me: PageMe,
  client: QueryClient,
  deps: D,
) => Promise<void>;

/** What the route's loader passes to `load`: the third argument of the chunk's `loadData`. */
type DepsOf<M> = M extends { loadData: (me: PageMe, client: QueryClient, deps: infer D) => unknown }
  ? D
  : undefined;

/** A page that is its own chunk; `load` is what its route's loader awaits. */
export type PageChunk<P extends object, D = undefined> = ((props: P) => ReactElement | null) & {
  /** With `allow`, the data is loaded only when it answers true, asked once the chunk is there. */
  load: (deps?: D, allow?: () => Promise<boolean>) => Promise<void>;
  /** For a component that needs the module's exports before it draws the page: suspends. */
  ready: () => void;
};

/**
 * A page that is a chunk of its own (K6: not in the shell's first load). The route's `loader`
 * awaits `load()`, so the router keeps the current page, and the shell, on screen until the chunk
 * has arrived, then draws the page at once (QNAV.2). A chunk that cannot be loaded raises the
 * refresh prompt and fails the route's load (its error view, in the content area); the next visit
 * tries again. Should the page be drawn before its chunk is there, it suspends inside the shell's
 * content area.
 *
 * Given an importer of the page's whole module and how to pick the page from it (`(m) =>
 * m.Page`), `load(deps)` then also awaits the module's `loadData(me, queryClient, deps)` when it
 * exports one, with the `me` the sign-in check cached (none, as on the app host: no data), so the
 * page draws with its data on first paint (QNAV2.1). The data loader lives in the chunk, so the
 * shell never holds a page's query options (K6). A module without `loadData` (a test's stand-in)
 * loads only the chunk; the export is looked for with `in`, never read when missing.
 */
export function pageChunk<P extends object>(
  importer: () => Promise<ComponentType<P>>,
): PageChunk<P>;
export function pageChunk<M extends object, P extends object>(
  importer: () => Promise<M>,
  page: (mod: M) => ComponentType<P>,
): PageChunk<P, DepsOf<M>>;
export function pageChunk<P extends object>(
  importer: () => Promise<unknown>,
  page?: (mod: never) => ComponentType<P>,
): PageChunk<P, unknown> {
  let Loaded: ComponentType<P> | undefined;
  let loadData: PageDataLoader<unknown> | undefined;
  let loading: Promise<void> | undefined;
  /** The page's component, and its data loader when the module exports one. */
  const open = async (): Promise<ComponentType<P>> => {
    const mod = await importer();
    if (!page) return mod as ComponentType<P>;
    const component = (page as (mod: unknown) => ComponentType<P>)(mod);
    if (typeof mod === 'object' && mod !== null && 'loadData' in mod) {
      loadData = Reflect.get(mod, 'loadData') as PageDataLoader<unknown>;
    }
    return component;
  };
  const loadChunk = (): Promise<void> => {
    if (Loaded) return Promise.resolve();
    loading ??= open().then(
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
  const load = async (deps?: unknown, allow?: () => Promise<boolean>): Promise<void> => {
    await loadChunk();
    if (allow && !(await allow())) return;
    if (!loadData) return;
    const me = cachedMe();
    if (me) await loadData(me, queryClient, deps);
  };
  function ChunkPage(props: P) {
    if (!Loaded) use(loadChunk());
    return Loaded ? <Loaded {...props} /> : null;
  }
  const ready = () => {
    if (!Loaded) use(loadChunk());
  };
  return Object.assign(ChunkPage, { load, ready });
}

/**
 * The loading text of a settings page that is its own chunk, as its route's pending view: the
 * page's own catalog key, element and classes (the shell cannot import the page's chunk).
 */
export function chunkPending(namespace: string, key: string) {
  return function ChunkPending() {
    const { t } = useTranslation(namespace);
    return <p className="text-sm text-muted-foreground">{t(key)}</p>;
  };
}
