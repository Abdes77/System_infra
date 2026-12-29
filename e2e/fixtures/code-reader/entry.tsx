// The page of `e2e/code-reader.spec.ts`: the code reader inside a form, loaded when the page is there,
// as a screen loads it. `?lang=ar-XB` gives language and direction. It is built by
// `e2e/code-reader-page.ts` and never shipped. The page keeps two things for the test: each code it
// was given, as JSON (U+001D cannot be seen in a text), and how often the form was sent.
import '@erp/ui/styles.css';
import { dirOf, I18nextProvider, initI18n } from '@erp/i18n';
import type { CodeReaderProps } from '@erp/ui/code-reader';
import { type ComponentType, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

function Page() {
  // By hand and not by `lazy`: React shows what a `Suspense` waited for 0.3 s late, on every load.
  const [Reader, setReader] = useState<ComponentType<CodeReaderProps> | null>(null);
  useEffect(() => {
    void import('@erp/ui/code-reader').then(({ CodeReader }) => setReader(() => CodeReader));
  }, []);
  const [codes, setCodes] = useState<{ text: string; format: string }[]>([]);
  const [sent, setSent] = useState(0);
  return (
    <main className="p-4">
      <form
        data-sent={sent}
        onSubmit={(event) => {
          event.preventDefault();
          setSent((times) => times + 1);
        }}
      >
        {Reader && (
          <Reader
            label="Code"
            onCode={(text, format) => setCodes((before) => [...before, { text, format }])}
          />
        )}
        <button type="submit">Send</button>
      </form>
      <pre data-codes>{JSON.stringify(codes)}</pre>
    </main>
  );
}

const lang = new URLSearchParams(location.search).get('lang') ?? 'en';
document.documentElement.lang = lang;
document.documentElement.dir = dirOf(lang);
const i18n = await initI18n({ lang });
const root = document.getElementById('root');
if (!root) throw new Error('missing #root');
createRoot(root).render(
  <I18nextProvider i18n={i18n}>
    <Page />
  </I18nextProvider>,
);
