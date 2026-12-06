import '@erp/ui/styles.css';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { queryClient } from './api';
import { registerServiceWorker, watchChunkErrors } from './pwa';
import { router } from './router';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');

// The catalogs are fetched at run time, one file per language.
const i18n = await initI18n({ lang: 'en' });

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
