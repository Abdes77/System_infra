// Prefetch of a page: when its navigation item is hovered or focused, the chunks of its blocks
// are loaded and the data they declare (`BlockDefinition.data`) is read into the query cache
// under the keys the data hooks use, so that a click shows the page at once. A prefetch only
// warms the cache: it never throws, and a failed read is simply read again by the block. A list
// is read with the sort the list block reads it with (`knownSort`): a sort on a field the user's
// record type does not have is refused by the record store, and would warm a key no block reads.
import { type BlockNode, type DataNeed, knownSort, migrateNode, preloadBlock } from '@erp/blocks';
import type { QueryClient } from '@tanstack/react-query';
import { ME_KEY } from '../data/keys.ts';
import { listOptions, recordOptions, totalsOptions } from '../data/queries.ts';
import { isVisible } from '../render/BlockTree.tsx';
import type { RuntimeShared } from '../render/context.tsx';
import { pageIdOf, parseHref, readParams } from '../render/location.ts';
import { initialVars } from '../render/OpenPageProvider.tsx';
import { openablePage } from '../render/PageView.tsx';

/** An answer this fresh is not asked for again by a prefetch. */
export const PREFETCH_STALE_MS = 10_000;

/** Every node of a block tree, parents first. */
function nodesOf(node: BlockNode, into: BlockNode[] = []): BlockNode[] {
  into.push(node);
  for (const child of node.children ?? []) nodesOf(child, into);
  for (const nodes of Object.values(node.slots ?? {})) for (const n of nodes) nodesOf(n, into);
  return into;
}

function prefetchNeed(rt: RuntimeShared, client: QueryClient, tenantId: string, need: DataNeed) {
  const ignore = () => {};
  const staleTime = PREFETCH_STALE_MS;
  switch (need.kind) {
    case 'list': {
      const { source: _s, kind: _k, ...declared } = need;
      const type = rt.config.recordTypes.find((t) => t.id === declared.typeId);
      const query =
        type && declared.sort ? { ...declared, sort: knownSort(type, declared.sort) } : declared;
      void client
        .prefetchInfiniteQuery({ ...listOptions(rt.api, tenantId, query), staleTime })
        .catch(ignore);
      return;
    }
    case 'record':
      void client
        .prefetchQuery({ ...recordOptions(rt.api, tenantId, need.typeId, need.id), staleTime })
        .catch(ignore);
      return;
    case 'totals': {
      const { source: _s, kind: _k, ...query } = need;
      void client
        .prefetchQuery({ ...totalsOptions(rt.api, tenantId, query), staleTime })
        .catch(ignore);
      return;
    }
  }
}

/**
 * Warms the page behind `href` (a `/p/<pageId>?…` link): loads the chunk of each of its blocks
 * and starts the reads they declare. Does nothing for another address, a page that does not
 * open, or before `me.get` has answered (the cache is keyed by tenant and user).
 */
export function prefetchPage(rt: RuntimeShared, client: QueryClient, href: string): void {
  try {
    const where = parseHref(href);
    const page = openablePage(rt, pageIdOf(where.pathname));
    const me = client.getQueryData<{
      tenant: { id: string };
      user: { id: string };
      features: string[];
    }>(ME_KEY);
    if (!page || !me) return;
    const scope = {
      user: { id: me.user.id },
      now: new Date().toISOString(),
      page: readParams(page.params, where.query),
      vars: initialVars(page.vars),
    };
    for (const node of nodesOf(page.root)) {
      const def = rt.registry.get(node.type);
      if (!def || !me.features.includes(def.feature) || !isVisible(node.visibleWhen, scope))
        continue;
      preloadBlock(def);
      try {
        const settings = migrateNode(def, node).settings;
        for (const need of def.data?.(settings, scope) ?? []) {
          prefetchNeed(rt, client, me.tenant.id, need);
        }
      } catch {
        // Settings that do not open are shown as a placeholder by the page itself.
      }
    }
  } catch {
    // A prefetch is an optimisation; nothing it meets is worth showing.
  }
}
