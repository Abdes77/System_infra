// What the route loaders of the pages share (QNAV2.1; the pattern of TNAV2S01 and TNAV2S02).

import type { BlockRegistry } from '@erp/blocks';
import type { ResolvedConfig } from '@erp/config';
import { CONFIG_GRANT_KEYS } from '@erp/permissions/contract';
import {
  createRuntimeQueryClient,
  landingPageOf,
  loadPage,
  loadPersonalCode,
  lockedPagesOf,
  openablePages,
  personalLayer,
  personalOf,
} from '@erp/runtime';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { api, configQuery, errorCode, meQuery, queryClient } from './api';
import { deviceBootFor } from './device';
import { lockedModuleOf } from './gate';
import { isAppHost } from './host';
import { isAway, offlineEnding } from './offline-view';

/**
 * The `me` the sign-in check has put in the cache, or none (the app host never fetches it, so a
 * loader that reads it loads nothing there). A loader never fetches `me` itself.
 */
export const cachedMe = () => queryClient.getQueryData(meQuery().queryKey);

/**
 * Runs `prefetch` (a `prefetchQuery` or `prefetchInfiniteQuery`, which never throw), so a fresh
 * answer, or its error, is in the cache before the page shows. An error stays there for the page
 * to draw (its query says `retryOnMount: false`), except `UNAUTHENTICATED`: that query is
 * removed, so the page asks again once the app listens for it and goes to the sign-in page.
 */
export async function loadFresh(queryKey: QueryKey, prefetch: () => Promise<void>): Promise<void> {
  await prefetch();
  if (errorCode(queryClient.getQueryState(queryKey)?.error) === 'UNAUTHENTICATED') {
    queryClient.removeQueries({ queryKey, exact: true });
  }
}

// ---------- the runtime's pages (QDSN.8, TDSNS15) ----------

/** The runtime's query client, shared by the shell and the page route, and whose cache it is. */
let runtime: { client: QueryClient; owner: string } | undefined;
const ownerOf = (me: { tenant: { id: string }; user: { id: string } }) =>
  `${me.tenant.id} ${me.user.id}`;

/**
 * The query client of the page runtime for this user: the one `TenantShell` hands to `AppRuntime`
 * and the page route's loader reads into, so a page's blocks find what the loader read. Created
 * when there is none, or when it was another user's; one client at a time, never a second cache.
 */
export function runtimeClient(me: { tenant: { id: string }; user: { id: string } }): QueryClient {
  if (runtime?.owner !== ownerOf(me)) {
    runtime = { client: createRuntimeQueryClient({ owner: me }), owner: ownerOf(me) };
  }
  return runtime.client;
}

/** The runtime's client held for this user, or none yet; never another user's. */
export const heldRuntimeClient = (me: {
  tenant: { id: string };
  user: { id: string };
}): QueryClient | undefined => (runtime?.owner === ownerOf(me) ? runtime.client : undefined);

/**
 * Keeps `client` as the runtime's client while a shell shows it for `me` (`TenantShell`; again
 * after the second mount of a strict render). The returned function lets it go when the shell
 * goes, so the next shell starts with a client of its own and an empty cache, as before.
 */
export function holdRuntimeClient(
  client: QueryClient,
  me: { tenant: { id: string }; user: { id: string } },
): () => void {
  runtime = { client, owner: ownerOf(me) };
  return () => {
    if (runtime?.client === client) runtime = undefined;
  };
}

/** The answer of `config.resolved` the sign-in check cached; none on the app host. */
const cachedAnswer = () =>
  isAppHost() ? undefined : queryClient.getQueryData(configQuery().queryKey);
/** The resolved configuration of that answer. */
const cachedConfig = () => cachedAnswer()?.config;

/**
 * The loader of `/p/<pageId>` on a workspace: waits until the page's blocks have their code and
 * the data they declare, read into the runtime's client (`loadPage`), so the router keeps the
 * previous page on screen and then draws this one with its data (QDSN.8). It reads with the
 * configuration and the `me` the sign-in check cached, and reads nothing without them, on the app
 * host, for a workspace that only opens its payment page, or for a page that does not open (the
 * page shows `PageNotFound`). It never throws: a failed read is the block's own error state.
 * A start from the device copy (T13A) waits for nothing: before a shell holds the runtime's client
 * there is no previous content to keep, and with a boot for the cached `me` (`deviceBootFor`) the
 * runtime draws the stored rows the boot confirmed (or the blocks' own loading state) in its first
 * render (TDSNS14a). Nor does a page with offline use wait while it has no connection: its blocks
 * read this device. Another user's client is made only once the offline use of the one before ended.
 */
export async function loadRuntimePage(registry: BlockRegistry, href: string): Promise<void> {
  const me = cachedMe();
  const config = cachedConfig();
  // The page of a locked module is drawn as the module page: nothing of it is read.
  if (me && lockedModuleOf(me, href)) return;
  if (!me || me.locked || !config || (!runtime && deviceBootFor(me)) || isAway()) return;
  const ending = offlineEnding(me);
  if (ending) {
    await ending;
    return loadRuntimePage(registry, href);
  }
  const openable = openablePages(config);
  // The page is read as the shell will draw it: in the user's own order, without what they hid.
  const answer = cachedAnswer();
  const layer = personalLayer(answer, me.features);
  if (layer) {
    await loadPersonalCode();
    // Another user may have signed in meanwhile, or the answer changed: begin with what is so now.
    if (cachedMe() !== me || cachedAnswer() !== answer) return loadRuntimePage(registry, href);
  }
  const own = layer ? { rootOf: personalOf(layer).personalRoot } : {};
  await loadPage({ config, registry, api, openable, ...own }, runtimeClient(me), href, me);
}

/**
 * The page `/` of a workspace goes to (`landingPageOf`), from the configuration and the `me` the
 * sign-in check cached; none on the app host, or when no page opens for the user.
 */
export function homePageId(
  config: ResolvedConfig | undefined = cachedConfig(),
): string | undefined {
  if (isAppHost() || !config) return undefined;
  return landingPageOf(config, { locked: lockedPagesOf(cachedMe()?.shell) });
}

/** The latest in-app navigation of the runtime; an earlier one that is still loading is dropped. */
let latestNavigation = 0;

/**
 * Drops a page `navigateWhenLoaded` is still loading. For `/`, which may lead to the page that is
 * open already: the address is then the same as before, so it does not tell that the user went on.
 */
export function dropNavigation(): void {
  latestNavigation++;
}

/**
 * How the runtime goes to `href` (a sidebar link, an action, a drawer): the page behind it is
 * loaded first (`loadRuntimePage`), then the address changes with `push`. The address and the open
 * page then change together, so the address never names a page that is not on screen yet; the
 * route's loader finds the answers in the cache and does not wait again. A newer navigation drops
 * an older one that is still loading, and so does any other change of the address meanwhile (back,
 * forward, a link of the router): `where` is the address now, read again once the page loaded.
 * Never throws: a failed read is the block's own error state.
 */
export function navigateWhenLoaded(
  registry: BlockRegistry,
  href: string,
  push: (href: string) => void,
  where: () => string,
): void {
  const mine = ++latestNavigation;
  const from = where();
  void loadRuntimePage(registry, href).then(() => {
    if (mine === latestNavigation && where() === from) push(href);
  });
}

/**
 * Who may open the builder: a user holding one of the five `config.*` grants (design part 4, 4.6), in
 * the published configuration `me.get` reports. The caller also checks the feature `builder`. Here and
 * not in `@erp/builder`, which is loaded lazily: the start needs it, and so do pages of their own.
 */
export function canOpenBuilder(grants: Readonly<Record<string, boolean>>): boolean {
  return CONFIG_GRANT_KEYS.some((key) => grants[key] === true);
}
