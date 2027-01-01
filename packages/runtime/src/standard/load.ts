// What the route of a page that ships with the app awaits, so that the page before stays on screen
// until this one can be drawn (as `loadPage` for a page of the configuration).
import { getI18n } from '@erp/i18n';
import type { QueryClient } from '@tanstack/react-query';
import { ownCache } from '../data/cache.ts';
import { loadPageBlocks, type PageSource, type PrefetchMe } from '../nav/prefetch.ts';
import { type RouteParams, readParams } from '../render/location.ts';
import type { StandardPages } from './file.ts';
import { drawnWith } from './key.ts';
import { openStandard } from './opened.ts';

export interface StandardPageLoad {
  /** As `loadPage` takes it: the configuration of the person, the blocks and the API. */
  source: PageSource;
  /** The runtime's client, where the blocks look for what was read. */
  client: QueryClient;
  me: PrefetchMe;
  /** What `StandardPage` gets from the route. */
  params?: RouteParams;
  /** The query of the address, for the parameters the route does not give. */
  query?: URLSearchParams;
}

/**
 * Loads the file of the page, its texts, the code of its blocks and what they read first. Without
 * `on` only the file and its texts. Never rejects: the page says itself what is wrong, and a visit
 * after a failed one tries again.
 */
export async function loadStandardPage(
  pages: StandardPages,
  name: string,
  on?: StandardPageLoad,
): Promise<void> {
  const mine = on && ownCache(on.client).mine;
  const opened = await openStandard(pages, name, getI18n());
  // Somebody else may have signed in meanwhile: nothing is read in their name.
  if (!opened || !on || !mine?.()) return;
  const [page] = opened;
  const { source, client, me, params, query = new URLSearchParams() } = on;
  const given = readParams(page.params, query, '', params);
  await loadPageBlocks(source, client, page, given, me, drawnWith(me.features));
}
