import '@erp/ui/styles.css';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { queryClient } from './api';
import { preloadStartScreen, startDevice } from './device';
import { learnHostKind } from './host';
import { registerServiceWorker, watchChunkErrors } from './pwa';
import { router } from './router';
import { registry } from './views/shell';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');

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
    .then(() => startDevice())
    .then(() => preloadStartScreen(registry)),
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
void registerServiceWorker();
