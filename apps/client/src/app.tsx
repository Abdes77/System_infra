// The start of the client app, as an entry (`@erp/client/app`): `main.tsx` calls it for the
// customers' app, and an app of another address calls it with block types of its own.
import type { BlockRegistry } from '@erp/blocks';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { queryClient } from './api';
import { type AppKind, setAppKind } from './app-kind';
import { currentDeviceBoot, preloadStartScreen, startDevice } from './device';
import { isAppHost, learnHostKind } from './host';
import { registerServiceWorker, watchChunkErrors } from './pwa';
import { isChunkLoadError } from './pwa/chunk-errors';
import { router } from './router';
import { loadBlocks, registry } from './views/shell';

export interface MountClientAppOptions {
  root: HTMLElement;
  /**
   * Adds block types to the app's one registry: called once, after the standard blocks are in it and
   * before the first render, so the start of such an app waits for their code. Should that code not
   * load, the app starts all the same and the signed-in area asks for it again.
   */
  register?: (registry: BlockRegistry) => void;
  /**
   * Default `client`. A `workspace` app registers no service worker, and its sign-in page says
   * where the other ways to sign in are.
   */
  kind?: AppKind;
}

let called = false;

/**
 * Starts the app in `root`. Once per page: the registry, the router and the query cache are the
 * page's own, so a second call is refused.
 */
export async function mountClientApp(options: MountClientAppOptions): Promise<void> {
  if (called) throw new Error('mountClientApp was already called: a page holds one client app');
  called = true;
  const { root, register, kind = 'client' } = options;
  setAppKind(kind);
  if (register) {
    await loadBlocks(register).catch((error: unknown) => {
      if (!isChunkLoadError(error)) throw error;
    });
  }

  // The catalogs are fetched at run time, one file per language. Beside them the start from the
  // device copy seeds `me`, the configuration and the branding (never longer than its deadline), so
  // the router's loaders find them and ask nothing.
  // A start from the copy draws the stored page in its first render: the code of the page's blocks
  // is loaded before it (briefly bounded). Before the device start, once per address, the kind of
  // the address (workspace or the shared one) is learned from the API where its first label does
  // not say it (test hosting, `learnHostKind`; briefly bounded too): `startDevice` reads it, so on
  // the shared address it must not start a workspace's device copy.
  const [i18n] = await Promise.all([
    initI18n({ lang: 'en' }),
    learnHostKind()
      .then(() => {
        // Beside everything else; the signed-in area waits for it and shows its failure (router.tsx).
        if (!isAppHost()) loadBlocks().catch(() => {});
        return startDevice();
      })
      .then(async () => {
        // The same load as above; without a start from the copy nothing is waited for here.
        const definitions = currentDeviceBoot() ? loadBlocks() : undefined;
        await preloadStartScreen(registry, undefined, definitions);
      }),
  ]);

  createRoot(root).render(
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </I18nextProvider>
    </StrictMode>,
  );

  watchChunkErrors();
  if (kind === 'client') void registerServiceWorker();
}
