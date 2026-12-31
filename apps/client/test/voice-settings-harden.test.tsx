// The page `/settings/voice` against hostile answers and bad moments (TAS3S08): two people one after
// another in the same tab, answers that come after the page or the session is gone, dates, languages
// and ids that are none, the same recording removed twice, a switch pressed ten times, and the feature
// or the right taken away while the page is open. What the server must refuse is in
// `packages/server/test/voice/harden-recordings.test.ts`.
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

const catalog = JSON.parse(
  readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'),
) as { assistant: { voice: { keepRecordingsHelp: string; page: Record<string, string> } } };
const texts = catalog.assistant.voice;
const page = texts.page as Record<string, string>;
const i18n = await initI18n({
  lang: 'en',
  fetcher: async () => ({ ok: true, json: async () => catalog }),
});

const person = (id: string, over: Record<string, unknown> = {}) => ({
  user: { id },
  tenant: { id: 't1' },
  features: ['core', 'assistant.voice', 'settings.module'],
  grants: { customize: true },
  support: null,
  ...over,
});
const failure = (code: string) => Object.assign(new Error(code), { code });

interface Row {
  id: string;
  seconds: number;
  lang: string;
  createdAt: string;
  expiresAt: string;
}
const row = (id: string, over: Partial<Row> = {}): Row => ({
  id,
  seconds: 65,
  lang: 'sv',
  createdAt: '2026-12-20T10:00:00.000Z',
  expiresAt: '2027-01-19T10:00:00.000Z',
  ...over,
});
const answer = (rows: Row[], keeping = true, nextCursor: string | null = null) => ({
  recordings: rows,
  nextCursor,
  keeping,
});
const setting = (value: boolean, version: number | null) => ({
  module: 'assistant',
  hash: 'h',
  issues: [],
  settings: [
    {
      key: 'voice.keep_recordings',
      labelKey: 'assistant:voice.keepRecordings',
      helpKey: 'assistant:voice.keepRecordingsHelp',
      value,
      tenantVersion: version,
    },
  ],
});

let host: HTMLElement;
let root: Root;
let stored: { value: boolean; version: number | null };

beforeEach(async () => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  queryClient.clear();
  stub.me = person('anna');
  stored = { value: false, version: null };
  stub.get.mockReset().mockImplementation(async () => setting(stored.value, stored.version));
  stub.set.mockReset().mockImplementation(async ({ value }: { value: boolean }) => {
    stored = { value, version: (stored.version ?? 0) + 1 };
    return { version: stored.version, changed: true };
  });
  stub.list.mockReset().mockImplementation(async () => answer([]));
  stub.remove.mockReset().mockResolvedValue({ ok: true });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

async function settle() {
  for (let i = 0; i < 6; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}
/** Opens the page as the router does: the loader first, then the page in the shell's own client. */
async function open() {
  await act(async () => loadData(stub.me as PageMe, queryClient));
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
async function leave() {
  await act(async () => root.unmount());
  root = createRoot(host);
}
/** What a sign-out does to everything fetched (`signOut` of `src/api.ts`). */
async function signOut() {
  await leave();
  queryClient.clear();
}

function held<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const text = () => document.body.textContent ?? '';
const rows = () => host.querySelectorAll('[data-slot="voice-recording"]');
const toggle = () => host.querySelector<HTMLButtonElement>('[role="switch"]');
const list = () => host.querySelector('[data-slot="voice-recordings"]');
const card = () => host.querySelector('[data-slot="voice-keeping"]');
const alerts = (part: Element | null) =>
  [...(part?.querySelectorAll('[role="alert"]') ?? [])].map((a) => a.textContent ?? '').join(' ');
async function press(target: HTMLElement | null | undefined) {
  if (!target) throw new Error('nothing to press');
  await act(async () => {
    target.focus();
    target.click();
  });
  await settle();
}
const removeButton = (n = 0) =>
  rows()[n]?.querySelector<HTMLButtonElement>('button') as HTMLButtonElement;
const confirm = () =>
  [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
    (b) => b.textContent === page.remove,
  );

describe('two people one after another in the same tab', () => {
  it('the second sees no row of the first, also when their own list fails to load', async () => {
    stub.list.mockResolvedValue(answer([row('of-anna', { lang: 'de' })]));
    await open();
    expect(rows()).toHaveLength(1);
    await signOut();

    stub.me = person('bo');
    stub.list.mockRejectedValue(failure('INTERNAL_SERVER_ERROR'));
    await open();
    expect(rows()).toHaveLength(0);
    expect(text()).not.toContain('German');
    expect(alerts(list())).toContain(page.loadFailed);
  });

  it('nor when the first one’s cache was never cleared', async () => {
    stub.list.mockResolvedValue(answer([row('of-anna', { lang: 'de' })]));
    await open();
    await leave();
    stub.me = person('bo', { grants: { customize: false } });
    queryClient.removeQueries({ queryKey: ['me'] });
    stub.list.mockRejectedValue(failure('INTERNAL_SERVER_ERROR'));
    await open();
    expect(rows()).toHaveLength(0);
    // Nor the switch of an administrator.
    expect(toggle()).toBeNull();
  });

  it('nor when the first one’s answer comes after the change', async () => {
    const late = held<unknown>();
    stub.list.mockReturnValueOnce(late.promise);
    const loading = loadData(stub.me as PageMe, queryClient);
    await signOut();
    stub.me = person('bo');
    stub.list.mockResolvedValue(answer([row('of-bo')]));
    await open();
    expect(rows()).toHaveLength(1);
    await act(async () => late.resolve(answer([row('of-anna', { lang: 'de' }), row('two')])));
    await loading;
    await settle();
    expect(rows()).toHaveLength(1);
    expect(text()).toContain('Swedish');
    expect(text()).not.toContain('German');
  });
});

describe('answers that come after the page or the session is gone', () => {
  it('a save and a removal: nothing is drawn, nothing thrown, nothing asked again', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    stub.list.mockResolvedValue(answer([row('r1')]));
    for (const how of ['resolve', 'reject'] as const) {
      const saving = held<unknown>();
      const removing = held<unknown>();
      stub.set.mockReturnValueOnce(saving.promise);
      stub.remove.mockReturnValueOnce(removing.promise);
      await open();
      await press(toggle());
      await press(removeButton());
      await press(confirm());
      expect(stub.remove).toHaveBeenCalled();
      await signOut();
      const asked = [stub.list.mock.calls.length, stub.get.mock.calls.length];
      await act(async () => {
        if (how === 'resolve') {
          saving.resolve({ version: 1, changed: true });
          removing.resolve({ ok: true });
        } else {
          saving.reject(failure('UNAUTHENTICATED'));
          removing.reject(failure('UNAUTHENTICATED'));
        }
      });
      await settle();
      expect(host.textContent).toBe('');
      expect(queryClient.getQueryCache().getAll()).toEqual([]);
      expect([stub.list.mock.calls.length, stub.get.mock.calls.length]).toEqual(asked);
    }
    expect(errors).not.toHaveBeenCalled();
  });
});

describe('what stays on the device', () => {
  it('nothing: not the address, the title, a store of the browser or the console', async () => {
    const MARK = 'recording-4711';
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const openDb = vi.fn();
    vi.stubGlobal('indexedDB', { open: openDb });
    const said = (['log', 'info', 'warn', 'error'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    const before = [location.href, document.title, document.cookie];
    stub.list.mockResolvedValue(answer([row(MARK), row('other')]));
    try {
      await open();
      await press(removeButton());
      await press(confirm());
      stub.list.mockRejectedValue(failure(MARK));
      await press(removeButton());
      await press(confirm());
    } finally {
      vi.unstubAllGlobals();
    }
    expect(stub.remove).toHaveBeenCalledTimes(2);
    expect([location.href, document.title, document.cookie]).toEqual(before);
    expect(setItem).not.toHaveBeenCalled();
    expect(openDb).not.toHaveBeenCalled();
    for (const spy of said) expect(spy).not.toHaveBeenCalled();
    // An id is for the server only.
    expect(document.body.innerHTML).not.toContain(MARK);
  });
});

describe('answers that say nonsense', () => {
  it('a date, a language, a length or an id that is none never ends the page', async () => {
    const hostile = [
      row('a', { createdAt: 'yesterday', expiresAt: '' }),
      row('b', { createdAt: '2026-13-45T99:00:00Z', expiresAt: '+275761-01-01T00:00:00Z' }),
      row('c', { lang: '' }),
      row('d', { lang: '<img src=x onerror=alert(1)>' }),
      row('e', { lang: '__proto__' }),
      row('f', { lang: '\u202egnp' }),
      row('g', { seconds: Number.NaN }),
      row('h', { seconds: -1 }),
      row('<script>alert(1)</script>'),
    ];
    stub.list.mockResolvedValue(answer(hostile));
    await open();
    expect(rows()).toHaveLength(hostile.length);
    expect(host.querySelector('img, script')).toBeNull();
    expect(text()).toContain('<img src=x onerror=alert(1)>');
    // A time that is none is a dash, in the name of its button and in the question too.
    const strange = removeButton(0);
    expect(strange.getAttribute('aria-label')).toBe(`${page.remove}: –`);
    await press(strange);
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('–');
    await press(confirm());
    expect(stub.remove.mock.calls).toEqual([[{ id: 'a' }]]);
    // A text that turns the direction stays inside its own box.
    expect(rows()[5]?.querySelector('bdi')?.textContent).toBe('\u202egnp');
  });

  it('a cursor that never ends asks once for each press, never by itself', async () => {
    stub.list.mockImplementation(async () => answer([], true, 'again'));
    await open();
    expect(stub.list).toHaveBeenCalledTimes(1);
    const more = () =>
      [...host.querySelectorAll('button')].find((b) => b.textContent === page.loadMore);
    await press(more());
    await press(more());
    await settle();
    expect(stub.list).toHaveBeenCalledTimes(3);
  });
});

describe('the same thing twice', () => {
  it('a recording removed in another tab: said so, the row goes, one request', async () => {
    stub.list
      .mockResolvedValueOnce(answer([row('r1'), row('r2')]))
      .mockResolvedValue(answer([row('r2')]));
    stub.remove.mockRejectedValueOnce(failure('NOT_FOUND'));
    await open();
    await press(removeButton());
    await press(confirm());
    expect(list()?.querySelector('[role="status"]')?.textContent).toBe(page.gone);
    expect(rows()).toHaveLength(1);
    expect(stub.remove).toHaveBeenCalledTimes(1);
  });

  it('the switch pressed ten times fast: one save, and the page shows what is stored', async () => {
    await open();
    const target = toggle() as HTMLButtonElement;
    await act(async () => {
      for (let i = 0; i < 10; i++) target.click();
    });
    await settle();
    expect(stub.set).toHaveBeenCalledTimes(1);
    expect(stub.set.mock.calls[0]?.[0]).toMatchObject({ value: true, expectedVersion: null });
    expect(toggle()?.getAttribute('aria-checked')).toBe('true');
    expect(stored).toEqual({ value: true, version: 1 });
  });
});

describe('taken away while the page is open', () => {
  it.each(['NOT_FOUND', 'FORBIDDEN'])(
    '%s for everything: said in words, and no loop of requests',
    async (code) => {
      stub.list.mockResolvedValueOnce(answer([row('r1')]));
      await open();
      for (const call of [stub.get, stub.set, stub.list]) call.mockRejectedValue(failure(code));
      stub.remove.mockRejectedValue(failure(code));

      await press(toggle());
      expect(alerts(card())).toContain(page.saveFailed);
      // The value that was stored, never the one that was wanted.
      expect(toggle()?.getAttribute('aria-checked')).toBe('false');
      expect(alerts(list())).toContain(page.loadFailed);

      await press(removeButton());
      await press(confirm());
      const said = `${alerts(list())} ${list()?.querySelector('[role="status"]')?.textContent}`;
      expect(said).toContain(code === 'NOT_FOUND' ? page.gone : page.removeFailed);

      const asked = () => [stub.get, stub.set, stub.list].map((f) => f.mock.calls.length);
      const after = asked();
      for (let i = 0; i < 5; i++) await settle();
      expect(asked()).toEqual(after);
      expect(Math.max(...after)).toBeLessThanOrEqual(3);
    },
  );
});

describe('what the texts promise', () => {
  it('administrators see that somebody was recorded; no copy is said to be gone at once', () => {
    for (const said of [texts.keepRecordingsHelp, page.keepingOn]) {
      expect(said).toContain('Administrators can see');
      expect(said).toContain('never the sound');
    }
    for (const said of [texts.keepRecordingsHelp, page.removeText]) {
      expect(said).toContain('backup for up to 30 more days');
    }
    const all = [texts.keepRecordingsHelp, ...Object.values(page)].join('\n');
    expect(all).not.toMatch(/erase|deleted? (at once|immediately|forever)|permanent|immediately/i);
  });
});
