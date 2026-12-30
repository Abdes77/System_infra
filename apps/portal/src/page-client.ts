// The page runtime's client for the signed-in person, what the pages read into it before they show,
// and how the runtime goes from page to page; a part of the lazy entry `pages.tsx`.
import type { ResolvedConfig } from '@erp/config';
import {
  createRuntimeQueryClient,
  landingPageOf,
  loadPage,
  openablePages,
  type RuntimeApi,
} from '@erp/runtime';
import type { QueryClient } from '@tanstack/react-query';
import { portalApi, queryClient } from './api';
import { heldConfig } from './page-data';
import { registry } from './registry';
import { memberOf, portalRuntimeApi } from './runtime-api';
import { meQuery, onForget, type Person, personKey, sharedMe } from './session';

/** The runtime's own key of `me.get`. */
const ME_KEY = ['me'] as const;
const PLANS_KEY = (tenantId: string) => ['formulas', tenantId, 'plans'] as const;

/** The client of the API the runtime gets: it draws from the configuration the page holds. */
export const runtimeApi: RuntimeApi = portalRuntimeApi(
  portalApi,
  () => {
    const config = heldConfig();
    if (!config) throw new Error('portal.config: nobody is signed in');
    return config;
  },
  sharedMe,
);

/** The one query client of the runtime, and whose records it holds. */
let runtime: { client: QueryClient; owner: string } | undefined;

// Emptied without a new question: what is on screen of the person goes in the same moment.
onForget(() => {
  runtime?.client.clear();
  runtime = undefined;
});

/** The runtime's client of this person; it knows them before it asks. */
export function runtimeClient(person: Person): QueryClient {
  const owner = personKey(person);
  if (runtime?.owner !== owner) {
    runtime?.client.clear();
    const me = memberOf(person);
    runtime = { client: createRuntimeQueryClient({ owner: me }), owner };
    runtime.client.setQueryData(ME_KEY, me);
  }
  return runtime.client;
}

/**
 * Tells the runtime what `portal.me` answered, in the same moment the page hears it: with other
 * rights it empties itself of records.
 */
export const tellRuntime = (client: QueryClient, person: Person): void =>
  void client.setQueryData(ME_KEY, memberOf(person));

/**
 * The runtime keeps the plans of a configuration version for good. It may hear of a new version
 * before the configuration of it is here, so with each configuration the plans are made anew.
 */
export const renewPlans = (client: QueryClient, { tenant }: Person): Promise<void> =>
  client.invalidateQueries({ queryKey: PLANS_KEY(tenant.id) });

/** The page a person lands on; undefined when nothing is shared with them. */
export const landingPage = (
  config: ResolvedConfig | undefined = heldConfig(),
): string | undefined => config && landingPageOf(config);

/**
 * Waits until the blocks of the page behind `href` have their code and the data they declare, read
 * into the runtime's client, so the last page stays on screen until this one can be drawn. It waits
 * for nothing when no page is there yet or none opens. It never throws: a failed read is the block's
 * own state.
 */
export async function loadPageBehind(href: string): Promise<void> {
  const config = heldConfig();
  const person = queryClient.getQueryData(meQuery().queryKey);
  if (!config || !person || !runtime || runtime.owner !== personKey(person)) return;
  const source = { config, registry, api: runtimeApi, openable: openablePages(config) };
  await loadPage(source, runtime.client, href, memberOf(person));
}

/** The latest page asked for; an earlier one that is still loading is dropped. */
let latest = 0;

/** Drops the page `navigateWhenLoaded` is still loading: the person went on to another address. */
export function dropNavigation(): void {
  latest += 1;
}

/**
 * How the runtime goes to `href`: the page behind it is loaded first, then the address changes with
 * `push`, so the address never names a page that is not on screen. A newer page asked for drops this
 * one, and so does any other change of the address (`where`) meanwhile.
 */
export function navigateWhenLoaded(
  href: string,
  push: (href: string) => void,
  where: () => string,
): void {
  latest += 1;
  const mine = latest;
  const from = where();
  void loadPageBehind(href).then(() => {
    if (mine === latest && where() === from) push(href);
  });
}
