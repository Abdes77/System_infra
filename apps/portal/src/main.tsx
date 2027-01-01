import './link-token';
import '@erp/ui/styles.css';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { queryClient } from './api';
import { openPortal } from './portal';
import { router } from './router';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');

// Bootstrap and the texts are asked for side by side; the root view waits for the first by itself.
openPortal();
const i18n = await initI18n({ lang: 'en' });
// `portal` is in the file that was just read, but not among the namespaces every app starts with.
await i18n.loadNamespaces('portal');

createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nextProvider>
  </StrictMode>,
);
