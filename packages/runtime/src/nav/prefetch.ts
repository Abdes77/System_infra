// Prefetch of a page: when its navigation item is hovered or focused, the chunks of its blocks
// are loaded and the data they declare (`BlockDefinition.data`) is read into the query cache
// under the keys the data hooks use, so that a click shows the page at once. A prefetch only
// warms the cache: it never throws, and a failed read is simply read again by the block. A list
// is read with the sort the list block reads it with (`knownSort`): a sort on a field the user's
// record type does not have is refused by the record store, and would warm a key no block reads.
// The needs of a block see the user's record types and the browser's time zone, as the block does;
// those in a module of their own (`BlockDefinition.lazyData`) are loaded first.
// A block that names a view gets the user's views and declares the view's queries, or nothing when
// the user is not given that view. A view of a module (`source: 'module'`) is read the same way once
// the catalogue of the views is loaded (`viewAhead`).
// `loadPage` is the same work as a promise, for a route that keeps the previous page on screen
// until the next one has its blocks' code and declared data (QDSN.8, TDSNS15).
import {
  type BlockNode,
  blockShown,
  type DataNeed,
  knownSort,
  loadBlock,
  migrateNode,
} from '@erp/blocks';
import type { ResolvedPage } from '@erp/config';
import type { ScopeValue } from '@erp/records/expr';
import type { FetchQueryOptions, QueryClient, QueryKey } from '@tanstack/react-query';
import { PREFETCH_STALE_MS, readAhead } from '../data/ahead.ts';
import { ownCache, queryOf, refusedWithin } from '../data/cache.ts';
import { ME_KEY } from '../data/keys.ts';
import { viewAhead } from '../data/modules.ts';
import { browserTimeZone } from '../data/print.ts';
import { listOptions, recordOptions, totalsOptions } from '../data/queries.ts';
import { isVisible } from '../render/BlockTree.tsx';
import type { RuntimeShared } from '../render/context.tsx';
import { pageIdOf, parseHref, readParams } from '../render/location.ts';
import { initialVars } from '../render/OpenPageProvider.tsx';
import { loadRecordHead, openablePage } from '../render/PageView.tsx';
import { awaitsPeriods, loadPeriods } from '../render/periods.ts';

export { PREFETCH_STALE_MS };

/** The nodes of a block tree that `draws`, parents first; one that does not hides those inside it. */
function nodesOf(
  node: BlockNode,
  draws: (node: BlockNode) => boolean,
  into: BlockNode[] = [],
): BlockNode[] {
  if (!draws(node)) return into;
  into.push(node);
  for (const child of node.children ?? []) nodesOf(child, draws, into);
  for (const nodes of Object.values(node.slots ?? {}))
    for (const n of nodes) nodesOf(n, draws, into);
  return into;
}

/**
 * What a page's prefetch needs of the runtime: never its location or its way to navigate. `rootOf`:
 * the root the page is drawn by where that is not its own (a user's own order), so that what is read
 * ahead is what the drawn blocks read; which page opens is still judged by `config`.
 */
export type PageSource = Pick<RuntimeShared, 'config' | 'registry' | 'api' | 'openable' | 'rootOf'>;

/** The user a prefetch keys its reads by, as `me.get` answers it. */
export interface PrefetchMe {
  tenant: { id: string };
  user: { id: string };
  features: string[];
  /** Without them a view of a module that needs one is left to its block. */
  grants?: Partial<Record<string, boolean>>;
}

/**
 * Runs `read` of the query `queryKey` and gives what a page must await, as `prefetchNeed` says.
 * It never rejects.
 */
function startRead(
  client: QueryClient,
  queryKey: QueryKey,
  read: (staleTime: number) => Promise<void>,
): Promise<void> | undefined {
  const had = client.getQueryData(queryKey) !== undefined;
  // A refusal is as fresh as an answer: not asked again at every hover.
  const known = queryOf(client, queryKey);
  if (known && refusedWithin(known, PREFETCH_STALE_MS)) return undefined;
  const reading = read(PREFETCH_STALE_MS).catch(() => {});
  return had ? undefined : reading;
}

/**
 * Starts one declared read. Returns what a page that waits for it must await: the read, which
 * settles when it has answered (it never rejects), or nothing when the cache already holds an
 * answer under its key: the block draws that answer at first paint while it is refreshed.
 */
function prefetchNeed(
  rt: PageSource,
  client: QueryClient,
  { tenant: { id: tenantId }, features, grants }: PrefetchMe,
  need: DataNeed,
): Promise<void> | undefined {
  if (need.source === 'module') {
    return viewAhead({ api: rt.api, client, tenantId, features, grants }, need).then(
      (ahead) => ahead && startRead(client, ahead.queryKey, ahead.read),
      // The block says that a part could not be loaded.
      () => {},
    ) as Promise<void>;
  }
  let options: { queryKey: QueryKey };
  if (need.kind === 'list') {
    const { source: _s, kind: _k, ...declared } = need;
    const type = rt.config.recordTypes.find((t) => t.id === declared.typeId);
    const query =
      type && declared.sort ? { ...declared, sort: knownSort(type, declared.sort) } : declared;
    options = listOptions(rt.api, tenantId, query);
  } else if (need.kind === 'record') {
    options = recordOptions(rt.api, tenantId, need.typeId, need.id);
  } else {
    const { source: _s, kind: _k, ...query } = need;
    options = totalsOptions(rt.api, tenantId, query, features);
  }
  return startRead(client, options.queryKey, (staleTime) =>
    need.kind === 'list'
      ? client.prefetchInfiniteQuery({
          ...(options as ReturnType<typeof listOptions>),
          staleTime,
        })
      : client.prefetchQuery({ ...(options as FetchQueryOptions), staleTime }),
  );
}

/**
 * Loads a block's needs and starts their reads; resolves once those have answered, and never
 * rejects. Nothing is asked when somebody else signed in while the module was on its way: the
 * request would go out in their name.
 */
async function prefetchLazily(
  load: () => Promise<readonly DataNeed[]>,
  mine: () => boolean,
  start: (need: DataNeed) => Promise<void> | undefined,
): Promise<void> {
  try {
    const needs = await load();
    if (mine()) await Promise.all(needs.map(start));
  } catch {
    // The block loads the same module and says what is wrong.
  }
}

/**
 * Starts the work of the page behind `href`: the chunk of each of its blocks and the reads they
 * declare, as promises that never reject (a read already answered in the cache is refreshed without
 * a promise to wait for). Nothing for another address, a page that does not open,
 * or without a user (`me`, by default the `me.get` answer in `client`). `wide`: nobody pointed at the
 * page, so what its blocks read beside records (`BlockDefinition.ahead`) is left to its opening.
 */
function startPage(
  rt: PageSource,
  client: QueryClient,
  href: string,
  given?: PrefetchMe,
  wide = false,
): Promise<void>[] {
  try {
    const where = parseHref(href);
    const page = openablePage(rt, pageIdOf(where.pathname));
    const me = given ?? client.getQueryData<PrefetchMe>(ME_KEY);
    if (!page || !me) return [];
    return startBlocks(rt, client, page, readParams(page.params, where.query), me, { wide });
  } catch {
    return [];
  }
}

/**
 * `startPage` for a page that is at hand, with its parameters. `drawnWith`: the features its blocks
 * are drawn by where those are not the user's own (`StandardPage`); what is read goes by the user's.
 */
function startBlocks(
  rt: PageSource,
  client: QueryClient,
  page: ResolvedPage,
  params: Record<string, ScopeValue>,
  me: PrefetchMe,
  { wide = false, drawnWith = me.features }: { wide?: boolean; drawnWith?: readonly string[] },
): Promise<void>[] {
  const work: Promise<void>[] = [];
  try {
    const { mine } = ownCache(client);
    // A report page starts from its periods: what it asks first hangs on them.
    if (awaitsPeriods(page.root)) {
      const started = loadPeriods().then(async () => {
        if (mine()) {
          await Promise.all(startBlocks(rt, client, page, params, me, { wide, drawnWith }));
        }
      });
      // The page loads the same module and says what is wrong.
      return [started.catch(() => {})];
    }
    const now = new Date().toISOString();
    const env = { timeZone: browserTimeZone() ?? 'UTC' };
    const scope = {
      user: { id: me.user.id },
      now,
      page: params,
      vars: initialVars(page, { now, ...env, features: drawnWith }),
    };
    if (page.params.length > 0) work.push(loadRecordHead());
    const view = { features: drawnWith, recordTypes: rt.config.recordTypes };
    const start = (need: DataNeed) => prefetchNeed(rt, client, me, need);
    const draws = (node: BlockNode): boolean => {
      const def = rt.registry.get(node.type);
      return (
        def !== undefined &&
        drawnWith.includes(def.feature) &&
        isVisible(node.visibleWhen, scope) &&
        blockShown(def, node, view)
      );
    };
    for (const node of nodesOf(rt.rootOf?.(page) ?? page.root, draws)) {
      const def = rt.registry.get(node.type);
      if (!def) continue;
      work.push(loadBlock(def));
      try {
        const settings = migrateNode(def, node).settings;
        for (const name of wide ? [] : (def.ahead?.(settings) ?? []))
          work.push(
            readAhead(
              name,
              {
                api: rt.api,
                client,
                tenantId: me.tenant.id,
                userId: me.user.id,
                features: me.features,
              },
              PREFETCH_STALE_MS,
            ),
          );
        const types = rt.config.recordTypes;
        for (const need of def.data?.(settings, scope, types, rt.config.views, env) ?? []) {
          const read = start(need);
          if (read) work.push(read);
        }
        const { lazyData } = def;
        if (lazyData) {
          const load = async () =>
            (await lazyData()).data(settings, scope, types, rt.config.views, env);
          work.push(prefetchLazily(load, mine, start));
        }
      } catch {
        // Settings that do not open are shown as a placeholder by the page itself.
      }
    }
  } catch {
    // A prefetch is an optimisation; nothing it meets is worth showing.
  }
  return work;
}

const cannotHover = (): boolean => globalThis.matchMedia?.('(hover: none)').matches === true;

/**
 * Warms the page behind `href` (a `/p/<pageId>?…` link): loads the chunk of each of its blocks
 * and starts the reads they declare. Does nothing for another address, a page that does not
 * open, or before `me.get` has answered (the cache is keyed by tenant and user). `wide`: see
 * `startPage`; so is every call on a device that cannot hover, where a finger that scrolls the menu
 * crosses its links and points at none (its tap reads what is left).
 */
export function prefetchPage(
  rt: PageSource,
  client: QueryClient,
  href: string,
  wide = false,
): void {
  // Not waited for: none of its promises rejects (`startPage`).
  void startPage(rt, client, href, undefined, wide || cannotHover());
}

/**
 * The awaitable form of `prefetchPage`: resolves once every block of the page behind `href` has
 * its code (or failed to load it) and every read the blocks declare has an answer in `client`,
 * under the keys the blocks' hooks read. A read already answered in the cache is not waited for:
 * the block draws that answer at once while it is refreshed, as without this wait. It never rejects: a failed read stays a failed query,
 * which the block reads again and shows as its own error state. `me` is the user to key the reads
 * by when `client` has no `me.get` answer yet (a first load, before the runtime is mounted).
 * Resolves at once for another address, a page that does not open, or without a user.
 */
export async function loadPage(
  rt: PageSource,
  client: QueryClient,
  href: string,
  me?: PrefetchMe,
): Promise<void> {
  await Promise.all(startPage(rt, client, href, me));
}

/** `loadPage` for a page that is at hand and in no configuration (`loadStandardPage`). */
export async function loadPageBlocks(
  rt: PageSource,
  client: QueryClient,
  page: ResolvedPage,
  params: Record<string, ScopeValue>,
  me: PrefetchMe,
  drawnWith: readonly string[],
): Promise<void> {
  await Promise.all(startBlocks(rt, client, page, params, me, { drawnWith }));
}
