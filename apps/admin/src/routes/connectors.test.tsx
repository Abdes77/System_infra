// The Connectors page against a fake staff API, with a connector of many operations and hosts:
// its lists wrap instead of widening the table, and the table, which scrolls sideways in a narrow
// window and holds nothing to focus, has a name and takes the keyboard focus itself. The browser
// suite scans the page (e2e/admin/connectors.spec.ts); this one needs no layout.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock('../api', () => ({ api: { connectorTypes: { list: fake.list } } }));

const { ConnectorsPage } = await import('./connectors');

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

const HOSTS = Array.from({ length: 12 }, (_, i) => `api-${i}.vendor.example`);
const OPERATIONS = Array.from({ length: 40 }, (_, i) => ({
  key: `import_${i}`,
  labelKey: `Read list ${i}`,
}));

let host: HTMLElement;
let root: Root;
let client: QueryClient;

beforeEach(async () => {
  fake.list.mockResolvedValue({
    types: [
      {
        key: 'vendor',
        nameKey: 'Vendor',
        feature: 'intake.vendor',
        hosts: { fixed: HOSTS },
        operations: OPERATIONS,
      },
    ],
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>
          <ConnectorsPage />
        </I18nextProvider>
      </QueryClientProvider>,
    );
  });
  await vi.waitFor(async () => {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(host.querySelector('[data-connector="vendor"]')).not.toBeNull();
  });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  client.clear();
});

describe('the Connectors page with a connector of many operations and hosts', () => {
  it('wraps the lists of hosts and operations', () => {
    const cells = [...host.querySelectorAll('[data-connector="vendor"] > td')];
    for (const [cell, text] of [
      [cells[3], HOSTS.join(', ')],
      [cells[4], OPERATIONS.map((op) => op.labelKey).join(', ')],
    ] as const) {
      expect(cell?.textContent).toBe(text);
      expect(cell?.classList.contains('whitespace-normal')).toBe(true);
      expect(cell?.classList.contains('whitespace-nowrap')).toBe(false);
    }
  });

  it('does not grow with its table', () => {
    // The page's outer element: without the containment a wide table widens the whole window.
    expect(host.firstElementChild?.contains(host.querySelector('h1'))).toBe(true);
    expect(host.firstElementChild?.classList.contains('contain-inline-size')).toBe(true);
  });

  it('gives the table a name and a tab stop inside its scroll container', () => {
    const table = host.querySelector<HTMLElement>('[data-slot="table-container"] > table');
    expect(table?.getAttribute('aria-label')).toBe('Connectors');
    // The attribute and not `focus()`: the DOM of this suite focuses any element, a browser does not.
    expect(table?.getAttribute('tabindex')).toBe('0');
  });
});
