// A search result is an in-app link (QNAV.3, QNAV.5): a plain click opens the record through the
// app's router without loading the document; a ctrl-click (a new tab) is left to the browser, as
// for every other in-app link (`inAppHref` of `@erp/ui`). The API client is a fake; the router is
// a spy. On a phone the box is a button that opens the field (TUI01S07). happy-dom follows an unprevented link click, so a bubbling listener on `document` records
// whether the click was prevented and then prevents it.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  push: vi.fn<(href: string) => void>(),
  api: {
    config: { resolved: vi.fn<() => Promise<unknown>>() },
    records: { search: vi.fn<(input: unknown) => Promise<unknown>>() },
  },
}));

vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useRouter: () => ({ history: { push: fake.push } }),
}));

const { queryClient: appClient } = await import('../src/api.ts');
const { SearchBox } = await import('../src/views/search.tsx');

const TYPE = '0190f200-0000-7000-8000-000000000103';
const RESOLVED = {
  version: 1,
  config: {
    recordTypes: [
      {
        id: TYPE,
        name: { en: 'Deal' },
        pluralName: { en: 'Deals' },
        labelFieldId: 'title',
        fields: [{ id: 'title', type: 'text', name: { en: 'Title' } }],
      },
    ],
    navigation: [],
    pages: [
      {
        id: 'p-deal',
        key: 'deal',
        title: { en: 'Deal' },
        params: [{ name: 'item' }],
        vars: [],
        root: {
          id: 'b1',
          type: 'detail',
          v: 1,
          settings: { typeId: TYPE, recordId: { var: 'page.item' } },
        },
      },
    ],
    roles: [],
    heldRoleIds: [],
    grants: {},
  },
};

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

let host: HTMLElement;
let root: Root;
/** `defaultPrevented` of every click that reached `document`, in order. */
let prevented: boolean[];

function record(event: Event) {
  prevented.push(event.defaultPrevented);
  event.preventDefault();
}

beforeEach(() => {
  prevented = [];
  fake.push.mockReset();
  fake.api.config.resolved.mockReset().mockResolvedValue(RESOLVED);
  fake.api.records.search.mockReset().mockResolvedValue({
    rows: [{ typeId: TYPE, id: 'rec-1', values: { title: 'Big deal' } }],
  });
  appClient.clear();
  document.addEventListener('click', record);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  document.removeEventListener('click', record);
  await act(async () => root.unmount());
  host.remove();
  window.history.replaceState(null, '', '/');
});

/** Types into the search box the way a person does (React listens to `input`). */
function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function click(target: Element, init: MouseEventInit = {}) {
  target.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }),
  );
}

it('opens a search result in the app on a plain click and leaves a ctrl-click to the browser', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <SearchBox />
        </QueryClientProvider>
      </I18nextProvider>,
    );
  });
  const input = host.querySelector<HTMLInputElement>('input[type="search"]');
  expect(input).not.toBeNull();
  await act(async () => {
    input?.focus();
    if (input) type(input, 'big');
  });
  // After the pause in typing, the result is a link to the page that shows the record.
  let link: HTMLAnchorElement | null = null;
  await vi.waitFor(async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    link = host.querySelector<HTMLAnchorElement>('a[href="/p/p-deal?item=rec-1"]');
    expect(link?.textContent).toBe('Big deal');
  });
  if (!link) throw new Error('no result link');
  const result: HTMLAnchorElement = link;

  // A ctrl-click (and a meta-click) is the browser's: nothing prevents it, the router is not asked.
  await act(async () => click(result, { ctrlKey: true }));
  await act(async () => click(result, { metaKey: true }));
  expect(prevented).toEqual([false, false]);
  expect(fake.push).not.toHaveBeenCalled();
  expect(result.isConnected).toBe(true);

  // A plain click opens the record through the router, without a document load.
  await act(async () => click(result));
  expect(prevented).toEqual([false, false, true]);
  expect(fake.push).toHaveBeenCalledTimes(1);
  expect(fake.push).toHaveBeenCalledWith('/p/p-deal?item=rec-1');
  expect(window.location.pathname).toBe('/');
  // The results close and the box is emptied.
  expect(host.querySelector('a[href="/p/p-deal?item=rec-1"]')).toBeNull();
  expect(input?.value).toBe('');
});

describe('on a phone', () => {
  const innerWidth = window.innerWidth;
  const setWidth = (value: number) =>
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value });
  beforeEach(() => setWidth(390));
  afterEach(() => setWidth(innerWidth));

  const opener = () => host.querySelector<HTMLButtonElement>('[data-slot="search-open"]');
  const field = () => host.querySelector<HTMLInputElement>('input[type="search"]');
  /** Presses a key; whether the browser then does its own part (in a search field, empties it). */
  const key = async (target: Element | null, name: string) => {
    const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
    await act(async () => {
      target?.dispatchEvent(event);
    });
    return !event.defaultPrevented;
  };
  const show = () =>
    act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={new QueryClient()}>
            <SearchBox />
            <button type="button" id="next">
              Next
            </button>
          </QueryClientProvider>
        </I18nextProvider>,
      );
    });

  it('is a button that lays the field over the header, and gets the focus back', async () => {
    await show();
    // No field without room to read what is typed: a button with the name of the search.
    expect(field()).toBeNull();
    expect(opener()?.getAttribute('aria-label')).toBe('Search records');
    expect(opener()?.className).toContain('size-[2.75rem]');
    await act(async () => opener()?.click());
    expect(document.activeElement).toBe(field());
    expect(opener()).toBeNull();

    await act(async () => {
      const input = field();
      if (input) type(input, 'big');
    });
    await vi.waitFor(async () => {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
      expect(host.querySelector('[role="dialog"] a')).not.toBeNull();
    });
    // Escape closes the results first, then the field.
    expect(await key(field(), 'Escape')).toBe(false);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(field()?.value).toBe('big');
    await key(field(), 'Escape');
    expect(field()).toBeNull();
    expect(document.activeElement).toBe(opener());
    // Opened again it is empty; its close button puts it away too.
    await act(async () => opener()?.click());
    expect(field()?.value).toBe('');
    const close = host.querySelector<HTMLButtonElement>('[data-slot="search-close"]');
    expect(close?.getAttribute('aria-label')).toBe('Close');
    await act(async () => close?.click());
    expect(document.activeElement).toBe(opener());
  });

  it('goes when the focus moves on to something else, which keeps it', async () => {
    await show();
    await act(async () => opener()?.click());
    await act(async () => host.querySelector<HTMLElement>('#next')?.focus());
    expect(field()).toBeNull();
    expect(document.activeElement?.id).toBe('next');
  });
});
