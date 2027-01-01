// The modules in the data layer (design part 60, 4.3): `BlockRuntime.modules`. A block names a view;
// the catalogue of the app says which procedure answers it, what its columns are and whose it is.
// This file is in the shell of the app. The catalogue and the code that reads a view
// (`modules/access.ts`) are files of their own and are loaded with the first use of a view, so a page
// that uses none loads nothing more: until they are there `view` answers null and the hooks are
// `pending`, then the member (and so the runtime) is a new object once.
// `viewAhead` gives the reading ahead of a page the same query, so a click finds the first rows.
import type { ModuleViewRow } from '@erp/api-contract';
import {
  type DataNeed,
  MODULE_ROW_UNAVAILABLE,
  MODULE_ROWS_UNAVAILABLE,
  type ModuleOneState,
  type ModuleRow,
  type ModuleRowsState,
  type ModulesAccess,
} from '@erp/blocks';
import type { CatalogueEntry } from '@erp/module-registry/catalogue';
import { type QueryClient, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { type OwnCache, ownCache } from './cache.ts';
import { toDataError } from './errors.ts';
import { MODULE_NOT_ASKED_KEY, type moduleQueryKey } from './keys.ts';
import { later } from './live/later.ts';

// The row of the hooks and the row of the contract have the same members, also the optional ones, and
// of the same types: `pnpm typecheck` fails on a drift. What a column holds the contract leaves open
// (`unknown`), because each view has its own; the field type of the column says it.
type Same<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Members<R> = { [K in keyof R]: K extends 'values' ? keyof R[K] : Readonly<R[K]> };
export const MODULE_ROW_MATCHES_CONTRACT: Same<Members<ModuleRow>, Members<ModuleViewRow>> = true;

// ---------- what is loaded later ----------

/** The entries by name: a map, so that `__proto__` is a name like any other. */
export type ModuleNames = ReadonlyMap<string, CatalogueEntry>;

/** The catalogue and the code over it. Nothing in it is anybody's: it is the same for every person. */
interface Loaded {
  readonly names: ModuleNames;
  readonly views: typeof import('./modules/access.ts');
}

/** Loads the catalogue: for the views here and for the settings (`module-settings.ts`). */
export async function loadNames(): Promise<ModuleNames> {
  const { default: entries } = await import('@erp/module-registry/catalogue.json');
  // The generator wrote the file from these types; TypeScript reads `kind` in it as `string`.
  return new Map((entries as unknown as CatalogueEntry[]).map((entry) => [entry.name, entry]));
}

const layer = later(async (): Promise<Loaded> => {
  const [views, names] = await Promise.all([import('./modules/access.ts'), loadNames()]);
  return { views, names };
});

/**
 * What was loaded where a page's rows were read ahead (`viewAhead`): its first drawing finds the view
 * with the rows, not after another round. By client, so that no page depends on one before it.
 */
const readAheadOf = new WeakMap<QueryClient, Loaded>();

/** What is loaded as one drawing sees it; a new object when it came or could not be loaded. */
export interface ModuleCatalogue extends Partial<Loaded> {
  /** Why it could not be loaded. */
  readonly failed?: Error;
  /** Loads it; while a load is under way, or failed a moment ago, nothing more. */
  load(): void;
}

/** The catalogue for one provider. It loads nothing by itself. */
export function useModuleCatalogue(): ModuleCatalogue {
  const [found, setFound] = useState<Omit<ModuleCatalogue, 'load'>>({});
  return useMemo(
    () => ({
      ...found,
      load: () =>
        void layer.load().then(
          // The same answer again, for the next block that asked, draws nothing.
          (got) => setFound((held) => (held.names ? held : got)),
          (error: Error) => setFound((held) => (held.failed === error ? held : { failed: error })),
        ),
    }),
    [found],
  );
}

// ---------- reading ahead ----------

/** What a person is asked for before a view is; `me.grants` where there are none counts as none. */
export interface Rights {
  /** The tenant's feature keys. */
  features: readonly string[];
  /** `me.grants` */
  grants?: Readonly<Partial<Record<string, boolean>>> | undefined;
}

/** `RuntimeApi.call` */
export type Call = (procedure: string, input: unknown) => Promise<unknown>;

/** For whom and with what views are read. */
export interface ViewsInput extends Rights {
  call: Call;
  tenantId: string;
  client: QueryClient;
  /** Made before anything is loaded: the client may be another user's by then. */
  cache: OwnCache;
}

/** Reads one page or one row into the cache; never rejects. */
export type ReadView = (staleTime: number) => Promise<void>;
export interface ViewAhead {
  queryKey: ReturnType<typeof moduleQueryKey>;
  read: ReadView;
}

/**
 * The first read of a view a page declares, once the catalogue and the code are there; null for a
 * client without `call`, a view that is not for this person or of the other kind, and when somebody
 * else signed in meanwhile. Rejects when they cannot be loaded.
 */
export async function viewAhead(
  { api, ...input }: Omit<ViewsInput, 'call' | 'cache'> & { api: { call?: Call } },
  need: Extract<DataNeed, { source: 'module' }>,
): Promise<ViewAhead | null> {
  // As in the provider: an oRPC client answers every name.
  if (!Object.hasOwn(api, 'call')) return null;
  const cache = ownCache(input.client);
  const loaded = await layer.load();
  if (!cache.mine()) return null;
  readAheadOf.set(input.client, loaded);
  const call: Call = (...asked) => (api as { call: Call }).call(...asked);
  return loaded.views.viewRead({ ...input, call, cache }, loaded.names, need);
}

// ---------- the member ----------

export interface ModulesAccessInput extends ViewsInput {
  /** Whose member it is: another person gets another one. */
  userId: string;
  catalogue: ModuleCatalogue;
}

const asksNothing = {
  queryKey: MODULE_NOT_ASKED_KEY,
  queryFn: async () => null,
  enabled: false,
} as const;

/** What a hook answers that asks nothing of the server: not given a query, or nothing loaded yet. */
function unread<S extends ModuleRowsState | ModuleOneState>(
  none: boolean,
  { failed, load }: ModuleCatalogue,
  unavailable: S,
): S {
  if (none) return { ...unavailable, status: 'success' };
  if (!failed) return { ...unavailable, status: 'pending' };
  return { ...unavailable, status: 'error', error: toDataError(failed.cause), refetch: load };
}

// The React hooks of `useRows` and of `useOne` in `modules/access.ts`, in the same order and with as
// many dependencies (a number is never one of theirs): a block goes from these to those while drawn.

function useUnread(none: boolean, catalogue: ModuleCatalogue): ModuleRowsState {
  useInfiniteQuery({ ...asksNothing, initialPageParam: 0, getNextPageParam: () => null });
  useMemo(() => null, [0]);
  return useMemo(
    () => unread(none, catalogue, MODULE_ROWS_UNAVAILABLE),
    [0, none, catalogue, 0, 0, 0, 0],
  );
}

function useUnreadOne(none: boolean, catalogue: ModuleCatalogue): ModuleOneState {
  useQuery(asksNothing);
  return useMemo(() => unread(none, catalogue, MODULE_ROW_UNAVAILABLE), [0, none, catalogue, 0, 0]);
}

/** The member `modules` of the runtime, but for the settings. */
export function createModulesAccess(input: ModulesAccessInput): ModulesAccess {
  const { client, catalogue } = input;
  let made: ReturnType<Loaded['views']['createViews']> | undefined;

  /** The views, or undefined as long as nothing is loaded. The first name asked for loads it. */
  function views() {
    const { names, views: code } = catalogue.names ? catalogue : (readAheadOf.get(client) ?? {});
    if (names && code) made ??= code.createViews(input, names);
    else catalogue.load();
    return made;
  }

  return {
    view: (name) => views()?.view(name) ?? null,
    useRows(query) {
      const there = query && views();
      return there ? there.useRows(query) : useUnread(query === null, catalogue);
    },
    useOne(query) {
      const there = query && views();
      return there ? there.useOne(query) : useUnreadOne(query === null, catalogue);
    },
    // TBLK3 fills in the operations; `withModuleSettings` puts the settings over this.
    operation: () => null,
    run: async () => ({ status: 'unavailable' }),
    settings: () => null,
    settingsHref: () => null,
  };
}
