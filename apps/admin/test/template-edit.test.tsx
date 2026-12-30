// The page of the template editor (track TUI05, S26): who may write templates gets the builder, with
// the staff's own words for the "Views" tab and for the AI help; who may only read them (support)
// gets a refusal and no builder, also when the address is typed in. The staff API and the builder
// itself are fakes; the builder on a real server is e2e/a11y/template-assist.spec.ts.
import { readFileSync } from 'node:fs';
import type { BuilderProps } from '@erp/builder';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  permissions: [] as string[],
  /** The props of every render of the builder. */
  builder: [] as unknown[],
}));

vi.mock('../src/api', () => ({
  meQuery: () => ({
    queryKey: ['me'],
    queryFn: async () => ({ staffId: 's', roleKey: 'r', permissions: fake.permissions }),
  }),
  api: { templates: { get: async () => ({ id: 't', key: 'crm', name: 'CRM' }) } },
}));
vi.mock('@erp/builder', async (original) => ({
  ...(await original<typeof import('@erp/builder')>()),
  Builder: (props: unknown) => {
    fake.builder.push(props);
    return <div data-slot="builder" />;
  },
}));

const { EditPage } = await import('../src/routes/templates/edit');

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

let host: HTMLElement;
let root: Root;

async function open(permissions: string[]): Promise<void> {
  fake.permissions = permissions;
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <EditPage templateId="t" /> }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router as never} />
        </I18nextProvider>
      </QueryClientProvider>,
    );
  });
  // Each look is an `act` of its own: React draws what has loaded only when one ends.
  await vi.waitFor(async () => {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(host.querySelector('[role="alert"], [data-slot="builder"]')).not.toBeNull();
  });
}

beforeEach(() => {
  fake.builder.length = 0;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

it('QU05.93: who may only read templates gets no builder at the address of the editor', async () => {
  await open(['templates.read']);
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(
    'Your role may not edit templates.',
  );
  expect(fake.builder).toEqual([]);
});

it("QU05.66 and .93: the builder gets the staff's own words for the views and for the AI help", async () => {
  await open(['templates.read', 'templates.write']);
  const props = fake.builder.at(-1) as BuilderProps;
  expect(props.viewsNote).toBe(
    'A workspace needs the function "Saved views". Without it, a block with a view says that the view is not available.',
  );
  expect(props.assistTexts).toEqual({
    reads: 'It reads this template only, never the data of a customer.',
    dailyLimit: 'You have used your 200 AI requests for today. Try again tomorrow.',
  });
});
