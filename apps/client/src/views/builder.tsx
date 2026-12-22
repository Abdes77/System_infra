// `/builder`: the builder, loaded as its own chunk and only for a user who may use it: the
// feature `builder` is on for the workspace and the user holds one of the five `config.*` grants
// (`me.get`, `canOpenBuilder`).
// The route's loader (`loadBuilderPage`) loads the builder's chunk and a fresh draft before the
// page shows, for the same user only, and hands the draft to the next mount of the page (QNAV2.1).
import type { DraftSource, describeError, tenantSource } from '@erp/builder';
import { useTranslation } from '@erp/i18n';
import { useQuery } from '@tanstack/react-query';
import { Suspense, useEffect, useState } from 'react';
import { api, errorCode, meQuery, previewApi, previewApiFor, queryClient } from '../api';
import { pageChunk } from '../page-chunk';
import { canOpenBuilder } from './builder-access';
import { NotFound } from './not-found';
import { registry } from './shell';

/** What the loader needs of the builder's chunk besides the page itself. */
let chunk: { tenantSource: typeof tenantSource; describeError: typeof describeError } | undefined;

// The dynamic import is what keeps the builder out of the first load.
const BuilderChunk = pageChunk(async () => {
  const builder = await import('@erp/builder');
  chunk = { tenantSource: builder.tenantSource, describeError: builder.describeError };
  return builder.Builder;
});

/** The latest loader run; an earlier run that ends later hands nothing over. */
let loaderRun = 0;
/** The one-shot slot: the tenant source with the latest run's draft (or its load error). */
let handed: DraftSource | undefined;

/**
 * The `/builder` route's loader. It decides from the `me` the sign-in check has just put in the
 * cache (none on the app host: it loads nothing there) with the page's own check, and fetches
 * nothing for a user the page does not let in. For one it does, it awaits the builder's chunk
 * (a chunk that cannot be loaded fails the route's load: the error view), then the draft. The
 * draft, or the error of its load, waits in the slot for the next mount of the page. A session
 * that has ended leaves the slot empty: the builder then loads itself once the app listens, and
 * the app goes to the sign-in page.
 */
export async function loadBuilderPage(): Promise<void> {
  const run = ++loaderRun;
  handed = undefined;
  const me = queryClient.getQueryData(meQuery().queryKey);
  if (!me || !(me.features.includes('builder') && canOpenBuilder(me.grants))) return;
  await BuilderChunk.load();
  if (!chunk) return;
  const source = chunk.tenantSource(api, { features: me.features });
  let ready: DraftSource | undefined;
  try {
    ready = { ...source, initial: await source.load() };
  } catch (error) {
    if (errorCode(error) !== 'UNAUTHENTICATED') {
      ready = { ...source, initialError: chunk.describeError(error) };
    }
  }
  if (run === loaderRun) handed = ready;
}

/** The builder's loading text: the route's pending view, and the page's while its chunk loads. */
export function BuilderPending() {
  const { t } = useTranslation('builder');
  return <p className="text-sm text-muted-foreground">{t('loading')}</p>;
}

export function BuilderPage() {
  const me = useQuery(meQuery());
  // The mount takes what the loader handed over and clears the slot (a remount under StrictMode
  // reads the same; a later mount without a new loader run finds it empty and loads itself).
  const [source] = useState(() => handed);
  useEffect(() => {
    if (source && handed === source) handed = undefined;
  }, [source]);
  if (!me.data) return null;
  if (!me.data.features.includes('builder') || !canOpenBuilder(me.data.grants)) {
    return <NotFound />;
  }
  return (
    <Suspense fallback={<BuilderPending />}>
      <BuilderChunk
        api={api}
        registry={registry}
        source={source}
        previewApi={previewApi}
        previewApiFor={previewApiFor}
      />
    </Suspense>
  );
}
