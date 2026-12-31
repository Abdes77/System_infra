// The page `/settings/voice` (TAS3S06b): who sees the switch and who only the list, what is asked
// of the API and what never is, the switch with its versions and refusals, the list with its
// pages, and removing with where the focus goes. The API is stubbed; the catalog is the real one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const stub = vi.hoisted(() => ({
  me: null as unknown,
  get: vi.fn(),
  set: vi.fn(),
  list: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('../src/api', async () => {
  const { QueryClient, queryOptions } = await import('@tanstack/react-query');
  return {
    errorCode: (e: unknown) => (e as { code?: string } | null)?.code,
    meQuery: () => queryOptions({ queryKey: ['me'], queryFn: async () => stub.me }),
    // Read when the device module loads (`src/page-data.ts` imports it).
    configQuery: () => queryOptions({ queryKey: ['config'], queryFn: async () => null }),
    brandingQuery: () => queryOptions({ queryKey: ['branding'], queryFn: async () => null }),
    onAppEvent: () => () => {},
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    api: {
      settings: { module: { get: stub.get, set: stub.set } },
      voice: { recordingList: stub.list, recordingRemove: stub.remove },
    },
  };
});

import { queryClient } from '../src/api';
import type { PageMe } from '../src/page-chunk';
import { loadData, VoicePage } from '../src/views/settings/voice';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Tree = { [key: string]: string | Tree };
const catalog = (lang: string) =>
  JSON.parse(readFileSync(join(process.cwd(), `packages/i18n/locales/${lang}.json`), 'utf8')) as {
    assistant: { voice: { keepRecordings: string; keepRecordingsHelp: string; page: Tree } };
  };
const catalogs: Record<string, ReturnType<typeof catalog>> = {
  en: catalog('en'),
  'ar-XB': catalog('ar-XB'),
};
const texts = (catalogs.en as ReturnType<typeof catalog>).assistant.voice;
const page = texts.page as Record<string, string>;
const i18n = await initI18n({
  lang: 'en',
  fetcher: async (url) => ({ ok: true, json: async () => catalogs[url.slice(9, -5)] }),
});

const FEATURES = ['core', 'assistant.voice', 'settings.module'];
const meOf = (over: Record<string, unknown> = {}) => ({
  user: { id: 'u1' },
  tenant: { id: 't1' },
  features: FEATURES,
  grants: { customize: true },
  support: null,
  ...over,
});
const MEMBER = meOf({ grants: { customize: false } });

const failure = (code: string) => Object.assign(new Error(code), { code });

/** What the fake server stores: the setting, and the pages of the list. */
let stored: { value: boolean; version: number | null };
type Row = { id: string; seconds: number; lang: string; createdAt: string; expiresAt: string };
let pages: Row[][];

const row = (n: number, over: Partial<Row> = {}): Row => ({
  id: `r${n}`,
  seconds: 65,
  lang: 'sv',
  createdAt: `2026-12-${String(24 - n).padStart(2, '0')}T10:00:00.000Z`,
  expiresAt: `2027-01-${String(23 - n).padStart(2, '0')}T10:00:00.000Z`,
  ...over,
});
const when = (r: Row) =>
  new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'medium' }).format(
    new Date(r.createdAt),
  );

let host: HTMLElement;
let root: Root;

beforeEach(async () => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  queryClient.clear();
  await i18n.changeLanguage('en');
  stub.me = meOf();
  stored = { value: false, version: null };
  pages = [[]];
  stub.get.mockReset().mockImplementation(async () => ({
    module: 'assistant',
    hash: 'h',
    issues: [],
    settings: [
      {
        key: 'voice.keep_recordings',
        labelKey: 'assistant:voice.keepRecordings',
        helpKey: 'assistant:voice.keepRecordingsHelp',
        value: stored.value,
        tenantVersion: stored.version,
      },
    ],
  }));
  stub.set.mockReset().mockImplementation(async ({ value }: { value: boolean }) => {
    stored = { value, version: (stored.version ?? 0) + 1 };
    return { version: stored.version, changed: true };
  });
  stub.list.mockReset().mockImplementation(async ({ cursor }: { cursor?: string }) => {
    const n = cursor ? Number(cursor) : 0;
    return {
      recordings: pages[n] ?? [],
      nextCursor: n + 1 < pages.length ? String(n + 1) : null,
      keeping: stored.value,
    };
  });
  stub.remove.mockReset().mockImplementation(async ({ id }: { id: string }) => {
    pages = pages.map((p) => p.filter((r) => r.id !== id));
    return { ok: true };
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

async function settle() {
  for (let i = 0; i < 6; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

/** The page as the shell draws it: in a query client of its own, its data from the app's. */
async function render() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <VoicePage />
        </QueryClientProvider>
      </I18nextProvider>,
    );
  });
  await settle();
}

/** A call held until the test answers it. */
function held<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const text = () => host.textContent ?? '';
const card = () => host.querySelector('[data-slot="voice-keeping"]');
const recordings = () => host.querySelector('[data-slot="voice-recordings"]');
const toggle = () => host.querySelector<HTMLButtonElement>('[role="switch"]');
const checked = () => toggle()?.getAttribute('aria-checked');
const rowTexts = () =>
  [...host.querySelectorAll('[data-slot="voice-recording"]')].map((r) => r.textContent ?? '');
const dialog = () => document.querySelector('[role="dialog"]');
const heading = () => host.querySelector('#voice-recordings-title');
const said = (part: Element | null) => part?.querySelector('[role="status"]')?.textContent;
const alertOf = (part: Element | null) => part?.querySelector('[role="alert"]')?.textContent ?? '';

function button(name: string, within: ParentNode | null = host): HTMLButtonElement {
  const found = [...(within?.querySelectorAll('button') ?? [])].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  );
  if (!found) throw new Error(`no button "${name}"`);
  return found;
}

/** Presses a button as the keyboard does: it has the focus first. */
async function press(target: HTMLElement | null) {
  if (!target) throw new Error('nothing to press');
  await act(async () => {
    target.focus();
    target.click();
  });
  await settle();
}

const removeButton = (r: Row) => button(`${page.remove}: ${when(r)}`);
/** Opens the dialog of a recording and presses "Remove" in it. */
async function removeIt(r: Row) {
  await press(removeButton(r));
  await press(button(page.remove as string, dialog()));
}

describe('who sees what', () => {
  it('shows the not-found page and asks nothing when the feature is off', async () => {
    stub.me = meOf({ features: ['core', 'settings.module'] });
    await loadData(stub.me as PageMe, queryClient);
    await render();
    expect(text()).toContain('Page not found');
    // Nothing of the page: the only slots are the not-found page's own head and its two places for
    // buttons, which are empty.
    const slots = [...host.querySelectorAll('[data-slot]')];
    expect(slots.map((e) => e.getAttribute('data-slot'))).toEqual([
      'page-header',
      'page-actions-page',
      'page-actions-main',
    ]);
    expect(stub.list).not.toHaveBeenCalled();
    expect(stub.get).not.toHaveBeenCalled();
  });

  for (const [name, me] of [
    ['without settings.module', meOf({ features: ['core', 'assistant.voice'] })],
    ['without the grant customize', MEMBER],
  ] as const) {
    it(`shows the list and no trace of the switch ${name}`, async () => {
      stub.me = me;
      stored.value = true;
      await loadData(me as unknown as PageMe, queryClient);
      await render();
      expect(card()).toBeNull();
      expect(toggle()).toBeNull();
      expect(text()).not.toContain(texts.keepRecordings);
      expect(text()).toContain(page.keepingOn);
      expect(text()).toContain(page.empty);
      expect(stub.list).toHaveBeenCalledTimes(1);
      expect(stub.get).not.toHaveBeenCalled();
    });
  }

  it('tells staff in a support session why nothing is shown, and asks nothing', async () => {
    stub.me = meOf({ support: { staffId: 's1', expiresAt: '2026-12-24T12:00:00.000Z' } });
    pages = [[row(1)]];
    await loadData(stub.me as PageMe, queryClient);
    await render();
    expect(host.querySelector('h1')?.textContent).toBe(page.title);
    expect(text()).toBe(`${page.title}${page.support}`);
    expect(toggle()).toBeNull();
    expect(stub.list).not.toHaveBeenCalled();
    expect(stub.get).not.toHaveBeenCalled();
  });

  it('draws at once with what the loader read, and asks once', async () => {
    pages = [[row(1)]];
    await loadData(stub.me as PageMe, queryClient);
    expect(stub.list).toHaveBeenCalledTimes(1);
    expect(stub.get).toHaveBeenCalledTimes(1);
    await render();
    expect(checked()).toBe('false');
    expect(rowTexts()).toHaveLength(1);
    expect(stub.list).toHaveBeenCalledTimes(1);
    expect(stub.get).toHaveBeenCalledTimes(1);
  });

  it('never shows recordings of an earlier visit when they cannot be read again', async () => {
    pages = [[row(1)]];
    await loadData(stub.me as PageMe, queryClient);
    stub.list.mockRejectedValue(failure('INTERNAL_SERVER_ERROR'));
    await loadData(stub.me as PageMe, queryClient);
    await render();
    expect(rowTexts()).toEqual([]);
    expect(alertOf(recordings())).toContain(page.loadFailed);
  });
});

describe('each part has its own states', () => {
  it('loads the list while the switch is there, and the other way round', async () => {
    const list = held<unknown>();
    stub.list.mockReturnValueOnce(list.promise);
    await render();
    expect(checked()).toBe('false');
    expect(said(card())).toBe('');
    expect(said(recordings())).toBe(page.loading);
    expect(text()).not.toContain(page.empty);
    await act(async () => list.resolve({ recordings: [], nextCursor: null, keeping: false }));
    await settle();
    expect(said(recordings())).toBe('');
    expect(text()).toContain(page.empty);
    expect(text()).toContain(page.keepingOff);

    await act(async () => root.unmount());
    root = createRoot(host);
    queryClient.clear();
    const setting = held<unknown>();
    stub.get.mockReturnValueOnce(setting.promise);
    await render();
    expect(said(card())).toBe(page.settingLoading);
    expect(toggle()).toBeNull();
    expect(text()).toContain(page.empty);
  });

  it('shows the list when the setting fails, and reads the setting alone again', async () => {
    pages = [[row(1)]];
    stub.get.mockRejectedValueOnce(failure('INTERNAL_SERVER_ERROR'));
    await render();
    expect(alertOf(card())).toContain(page.settingLoadFailed);
    expect(toggle()).toBeNull();
    expect(rowTexts()).toHaveLength(1);
    await press(button(page.retry as string, card()));
    expect(card()?.querySelector('[role="alert"]')).toBeNull();
    expect(checked()).toBe('false');
    expect(document.activeElement).toBe(card()?.querySelector('h2'));
    expect(stub.get).toHaveBeenCalledTimes(2);
    expect(stub.list).toHaveBeenCalledTimes(1);
  });

  it('shows the switch when the list fails, and reads the list alone again', async () => {
    pages = [[row(1)]];
    stub.list.mockRejectedValueOnce(failure('INTERNAL_SERVER_ERROR'));
    await render();
    expect(alertOf(recordings())).toContain(page.loadFailed);
    expect(text()).not.toContain(page.empty);
    expect(checked()).toBe('false');
    await press(button(page.retry as string, recordings()));
    expect(recordings()?.querySelector('[role="alert"]')).toBeNull();
    expect(rowTexts()).toHaveLength(1);
    expect(document.activeElement).toBe(heading());
    expect(stub.list).toHaveBeenCalledTimes(2);
    expect(stub.get).toHaveBeenCalledTimes(1);
  });
});

describe('the switch', () => {
  it('has the texts of the setting and says what switching off does', async () => {
    await render();
    const label = host.querySelector('label[for="voice-keep"]');
    expect(label?.textContent).toBe(texts.keepRecordings);
    const help = host.querySelector(`#${toggle()?.getAttribute('aria-describedby')}`);
    expect(help?.textContent).toBe(`${texts.keepRecordingsHelp}${page.switchingOff}`);
  });

  it('goes on and off with the version it read, keeps the focus, and the list follows', async () => {
    await render();
    expect(text()).toContain(page.keepingOff);
    await press(toggle());
    const set = { module: 'assistant', key: 'voice.keep_recordings' };
    expect(stub.set.mock.calls).toEqual([[{ ...set, value: true, expectedVersion: null }]]);
    expect(checked()).toBe('true');
    expect(said(card())).toBe(page.saved);
    expect(document.activeElement).toBe(toggle());
    expect(text()).toContain(page.keepingOn);
    expect(stub.get).toHaveBeenCalledTimes(2);
    expect(stub.list).toHaveBeenCalledTimes(2);

    await press(toggle());
    expect(stub.set).toHaveBeenLastCalledWith({ ...set, value: false, expectedVersion: 1 });
    expect(checked()).toBe('false');
    expect(text()).toContain(page.keepingOff);
    expect(document.activeElement).toBe(toggle());
  });

  it('sends nothing for a second press while it saves, and is never disabled', async () => {
    const answer = held<unknown>();
    stub.set.mockReturnValueOnce(answer.promise);
    await render();
    await press(toggle());
    expect(toggle()?.getAttribute('aria-busy')).toBe('true');
    expect(toggle()?.disabled).toBe(false);
    expect(said(card())).toBe(page.saving);
    await press(toggle());
    expect(stub.set).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(toggle());
    stored = { value: true, version: 1 };
    await act(async () => answer.resolve({ version: 1, changed: true }));
    await settle();
    expect(toggle()?.getAttribute('aria-busy')).toBe('false');
    expect(checked()).toBe('true');
  });

  it('shows the newest value when someone else changed it, and saves with its version', async () => {
    await render();
    stub.set.mockRejectedValueOnce(failure('CONFLICT'));
    stored = { value: true, version: 7 };
    await press(toggle());
    expect(alertOf(card())).toBe(page.conflict);
    expect(checked()).toBe('true');
    expect(text()).toContain(page.keepingOn);
    expect(document.activeElement).toBe(toggle());
    await press(toggle());
    expect(stub.set.mock.calls[1]?.[0]).toMatchObject({ value: false, expectedVersion: 7 });
    expect(card()?.querySelector('[role="alert"]')).toBeNull();
  });

  it('does not promise the newest value when it could not be read after a conflict', async () => {
    await render();
    stub.set.mockRejectedValueOnce(failure('CONFLICT'));
    stub.get.mockRejectedValueOnce(failure('INTERNAL_SERVER_ERROR'));
    await press(toggle());
    expect(text()).not.toContain(page.conflict);
    expect(text()).toContain(page.saveFailed);
    expect(text()).toContain(page.settingLoadFailed);
    expect(checked()).toBe('false');
  });

  it('shows what is stored after another error', async () => {
    await render();
    stub.set.mockRejectedValueOnce(failure('INTERNAL_SERVER_ERROR'));
    await press(toggle());
    expect(alertOf(card())).toBe(page.saveFailed);
    expect(said(card())).toBe('');
    expect(checked()).toBe('false');
    expect(document.activeElement).toBe(toggle());
  });

  it('shows what was saved also when it cannot be read again', async () => {
    await render();
    stub.get.mockRejectedValueOnce(failure('INTERNAL_SERVER_ERROR'));
    await press(toggle());
    expect(checked()).toBe('true');
    expect(alertOf(card())).toContain(page.settingLoadFailed);
    await press(toggle());
    expect(stub.set.mock.calls[1]?.[0]).toMatchObject({ value: false, expectedVersion: 1 });
  });
});

describe('the list', () => {
  it('shows time, length, language and last day, in the order of the answer', async () => {
    // Not in the order of time: the page sorts nothing.
    pages = [[row(3), row(1, { lang: 'qq' }), row(2, { lang: 'not a language', seconds: 1 })]];
    stub.me = MEMBER;
    await render();
    const day = (r: Row) =>
      new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(r.expiresAt));
    expect(rowTexts()).toEqual([
      `${when(row(3))}65 sec · Swedish${day(row(3))}Remove`,
      `${when(row(1))}65 sec · qq${day(row(1))}Remove`,
      `${when(row(2))}1 sec · not a language${day(row(2))}Remove`,
    ]);
    // Keeping is off and older ones are left: the list stays, and the text says so.
    expect(text()).toContain(page.keepingOffLeft);
    expect(text()).not.toContain(page.empty);
  });

  it('adds the next page with "Load more" and does not lose the focus with the button', async () => {
    pages = [[row(1), row(2)], [row(3)], [row(4)]];
    await render();
    expect(rowTexts()).toHaveLength(2);
    const next = held<unknown>();
    stub.list.mockReturnValueOnce(next.promise);
    await press(button(page.loadMore as string));
    // Once more while it loads: nothing is sent.
    await press(button(page.loadMore as string));
    expect(stub.list).toHaveBeenCalledTimes(2);
    expect(stub.list).toHaveBeenLastCalledWith({ cursor: '1' });
    await act(async () => next.resolve({ recordings: pages[1], nextCursor: '2', keeping: false }));
    await settle();
    expect(rowTexts().map((r) => r.slice(0, 12))).toEqual(
      [1, 2, 3].map((n) => when(row(n)).slice(0, 12)),
    );
    expect(said(recordings())).toBe((page.more as string).replace('{{shown}}', '3'));
    expect(document.activeElement).toBe(button(page.loadMore as string));

    await press(button(page.loadMore as string));
    expect(rowTexts()).toHaveLength(4);
    expect(() => button(page.loadMore as string)).toThrow();
    expect(document.activeElement).toBe(
      host.querySelectorAll('[data-slot="voice-recording"]')[3] ?? null,
    );
  });

  it('does not lose the focus when the last page comes empty', async () => {
    pages = [[row(1)], []];
    await render();
    await press(button(page.loadMore as string));
    expect(() => button(page.loadMore as string)).toThrow();
    expect(rowTexts()).toHaveLength(1);
    expect(said(recordings())).toBe((page.more as string).replace('{{shown}}', '1'));
    expect(document.activeElement).toBe(heading());
  });

  it('keeps the rows when the next page fails', async () => {
    pages = [[row(1)], [row(2)]];
    await render();
    stub.list.mockRejectedValueOnce(failure('INTERNAL_SERVER_ERROR'));
    await press(button(page.loadMore as string));
    expect(rowTexts()).toHaveLength(1);
    expect(alertOf(recordings())).toContain(page.loadFailed);
    await press(button(page.loadMore as string));
    expect(rowTexts()).toHaveLength(2);
    expect(recordings()?.querySelector('[role="alert"]')).toBeNull();
  });
});

describe('removing', () => {
  beforeEach(() => {
    pages = [[row(1), row(2)]];
  });

  it('asks first, naming the time; "Cancel" sends nothing and gives the focus back', async () => {
    await render();
    await press(removeButton(row(2)));
    expect(dialog()?.textContent).toContain(page.removeTitle);
    expect(dialog()?.textContent).toContain(when(row(2)));
    expect(stub.remove).not.toHaveBeenCalled();
    await press(button('Cancel', dialog()));
    expect(dialog()).toBeNull();
    expect(stub.remove).not.toHaveBeenCalled();
    expect(rowTexts()).toHaveLength(2);
    expect(document.activeElement).toBe(removeButton(row(2)));
  });

  it('removes one, says so, reads the list again and focuses its heading', async () => {
    await render();
    await removeIt(row(1));
    expect(stub.remove.mock.calls).toEqual([[{ id: 'r1' }]]);
    expect(dialog()).toBeNull();
    expect(said(recordings())).toBe(page.removed);
    expect(rowTexts()).toHaveLength(1);
    expect(rowTexts()[0]).toContain(when(row(2)));
    expect(stub.list).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(heading());
  });

  it('does not show a removed one when the list cannot be read again', async () => {
    await render();
    stub.list.mockRejectedValueOnce(failure('INTERNAL_SERVER_ERROR'));
    await removeIt(row(1));
    expect(rowTexts()).toHaveLength(1);
    expect(said(recordings())).toBe(page.removed);
    expect(alertOf(recordings())).toContain(page.loadFailed);
  });

  it('ends the same way when it is no longer there', async () => {
    await render();
    stub.remove.mockRejectedValueOnce(failure('NOT_FOUND'));
    pages = [[row(2)]];
    await removeIt(row(1));
    expect(said(recordings())).toBe(page.gone);
    expect(rowTexts()).toHaveLength(1);
    expect(stub.list).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(heading());
  });

  it('keeps the row and the focus on its button after another error', async () => {
    await render();
    stub.remove.mockRejectedValueOnce(failure('INTERNAL_SERVER_ERROR'));
    await removeIt(row(1));
    expect(dialog()).toBeNull();
    expect(alertOf(recordings())).toBe(page.removeFailed);
    expect(rowTexts()).toHaveLength(2);
    expect(document.activeElement).toBe(removeButton(row(1)));
  });

  it('sends one removal however often its button is pressed', async () => {
    const answer = held<unknown>();
    stub.remove.mockReturnValueOnce(answer.promise);
    await render();
    await removeIt(row(1));
    await press(button(page.removing as string, dialog()));
    // The dialog waits for the answer: "Cancel" could not take the removal back any more.
    await press(button('Cancel', dialog()));
    expect(dialog()).not.toBeNull();
    expect(stub.remove).toHaveBeenCalledTimes(1);
    pages = [[row(2)]];
    await act(async () => answer.resolve({ ok: true }));
    await settle();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(heading());
  });
});

describe('the catalogs', () => {
  it('hold every text the page and its menu entry name', () => {
    const source = readFileSync(
      join(process.cwd(), 'apps/client/src/views/settings/voice.tsx'),
      'utf8',
    );
    const named = [...source.matchAll(/'voice\.page\.(\w+)'/g)].map((m) => m[1] as string);
    // Named through `voice.page.${note}`.
    named.push('menu', 'saveFailed', 'conflict');
    expect(new Set(named)).toEqual(new Set(Object.keys(page)));
    for (const lang of Object.keys(catalogs)) {
      const have = catalogs[lang]?.assistant.voice.page ?? {};
      for (const key of named) expect(have[key], `${lang}: ${key}`).toMatch(/\S/);
    }
  });

  it('draw the page in the test language', async () => {
    pages = [[row(1)]];
    await i18n.changeLanguage('ar-XB');
    await render();
    const there = catalogs['ar-XB']?.assistant.voice.page as Record<string, string>;
    expect(host.querySelector('h1')?.textContent).toBe(there.title);
    expect(rowTexts()).toHaveLength(1);
    expect(text()).not.toContain('voice.page.');
  });
});
