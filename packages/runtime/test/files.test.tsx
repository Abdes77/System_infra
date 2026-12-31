// The files of a record's `attachment` field (TUI23S07, QU23.17): the block `detail` over the real
// data layer and a made-up API. When the list and the addresses are asked for, and what the tab gets.
import type { RecordFile } from '@erp/blocks';
import type { QueryClient } from '@tanstack/react-query';
import { focusManager, onlineManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeApi } from '../src/index.ts';
import { deferred, FakeApiError, fakeApi, flush, row, tick } from './data/helpers.tsx';
import { fieldIdOf, type MountedBlock, mountBlock, typeIdOf } from './mount-block.tsx';

const TYPE = typeIdOf('inbox_message');
const BODY = fieldIdOf('inbox_message', 'body');
const FIELD = fieldIdOf('inbox_message', 'attachments');
const FEATURES = ['core', 'files.attachments'];
const RECORD = '0190a2c4-0000-7000-8000-000000000007';
const NOW = Date.parse('2026-12-30T12:00:00.000Z');

const file = (id: string, over: Partial<RecordFile> = {}): RecordFile => ({
  id,
  name: `${id}.pdf`,
  size: 12_345,
  contentType: 'application/pdf',
  status: 'clean',
  createdAt: '2026-12-23T08:00:00.000Z',
  ...over,
});

interface Tab {
  opener: unknown;
  closed: boolean;
  close: ReturnType<typeof vi.fn>;
  followed: { href: string; rel: string }[];
  /** What its session storage holds: a tab that a script opens begins with a copy of the opener's. */
  copy: Map<string, string>;
}
let tabs: Tab[] = [];
/** The browser gives a new tab no session storage. */
let refusesStorage = false;
function openTab(): Window {
  const tab: Tab = {
    opener: window,
    closed: false,
    close: vi.fn(),
    followed: [],
    copy: new Map(Object.entries({ ...window.sessionStorage })),
  };
  Object.defineProperty(tab, 'sessionStorage', {
    get() {
      if (refusesStorage) throw new DOMException('refused', 'SecurityError');
      return { clear: () => tab.copy.clear() };
    },
  });
  const createElement = () => {
    const link = {
      href: '',
      rel: '',
      click: () => tab.followed.push({ href: link.href, rel: link.rel }),
    };
    return link;
  };
  tabs.push(tab);
  return Object.assign(tab, {
    document: { createElement, body: { append() {} } },
  }) as unknown as Window;
}

let opened: ReturnType<typeof vi.spyOn>;
let mounted: MountedBlock | undefined;

// Loaded by the first field with a file; here ahead, for its transform does not run on a faked clock.
beforeAll(async () => {
  await import('../src/data/files.ts');
});
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  tabs = [];
  refusesStorage = false;
  opened = vi.spyOn(window, 'open').mockImplementation(openTab);
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** An API whose record holds `ids` and whose `files.info` answers `files`. */
function apiWith(files: RecordFile[], ids = files.map((f) => f.id)) {
  const record = { ...row(RECORD, { [BODY]: 'Words' }), typeId: TYPE };
  const setIds = (next: string[]) => {
    record.values = { ...record.values, [FIELD]: next };
    record.version += 1;
  };
  setIds(ids);
  const fake = fakeApi([record]);
  fake.get.mockImplementation(async () => ({ ...record }));
  const info = vi.fn(async (_input: unknown) => ({ files: [...files] }));
  let links = 0;
  const download = vi.fn(async ({ fileId }: { fileId: string }) => {
    links += 1;
    return { url: `https://files.example.test/${fileId}?n=${links}`, expiresAt: '' };
  });
  const api = { ...fake.api, files: { info, download } } as unknown as RuntimeApi;
  return { api, info, download, setIds };
}

async function show(
  api: RuntimeApi,
  options: { features?: string[]; hide?: string[]; client?: QueryClient } = {},
) {
  mounted = await mountBlock({
    type: 'detail',
    settings: {
      typeId: TYPE,
      recordId: { value: RECORD },
      sections: [{ fields: [BODY, FIELD] }],
    },
    api,
    features: options.features ?? FEATURES,
    ...(options.client ? { client: options.client } : {}),
    ...(options.hide ? { access: { inbox_message: { hide: options.hide } } } : {}),
  });
  await flush();
  await flush();
}

const host = () => (mounted as MountedBlock).host;
const field = () => host().querySelector(`[data-field="${FIELD}"] dd`);
const items = () => [...host().querySelectorAll<HTMLElement>('ul > li')];
const words = (el: Element | null | undefined) =>
  (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const button = (at = 0) => items()[at]?.querySelector('button') as HTMLButtonElement;
const press = async (el: HTMLButtonElement) => {
  await act(async () => el.click());
  await flush();
};

describe('nothing is asked for', () => {
  it('without a file in the field', async () => {
    const { api, info } = apiWith([], []);
    await show(api);
    expect(words(field())).toBe('—');
    await tick(65_000);
    expect(info).not.toHaveBeenCalled();
  });

  it('for a field the person may not see', async () => {
    const { api, info } = apiWith([file('a')]);
    await show(api, { hide: ['attachments'] });
    expect(host().textContent).toContain('Words');
    expect(field()).toBe(null);
    expect(info).not.toHaveBeenCalled();
  });

  it('without the feature, or with a client that has no files: their number is said', async () => {
    const { api, info } = apiWith([file('a'), file('b')]);
    await show(api, { features: ['core'] });
    expect(words(field())).toBe('2 files');
    await mounted?.unmount();
    const { files: _, ...without } = api;
    await show(without);
    expect(words(field())).toBe('2 files');
    expect(info).not.toHaveBeenCalled();
  });
});

describe('the list', () => {
  it('is asked for once, with the field, and by no poll, focus or connection', async () => {
    const { api, info, download } = apiWith([file('b', { status: 'scanning' }), file('a')]);
    await show(api);
    expect(items().map(words)).toEqual([
      'b.pdf12 kBThis file is being checked.',
      'a.pdf12 kBDownload',
    ]);
    expect(info.mock.calls).toEqual([[{ typeId: TYPE, recordId: RECORD, fieldId: FIELD }]]);
    await tick(95_000);
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
    });
    await tick(35_000);
    expect(info).toHaveBeenCalledTimes(1);
    expect(download).not.toHaveBeenCalled();
  });

  it('is asked for again when the ids change, not when only their order or the record does', async () => {
    const files = [file('a'), file('b')];
    const { api, info, setIds } = apiWith(files);
    await show(api);
    setIds(['b', 'a']);
    await tick(31_000);
    expect(items().map(words)).toEqual(['b.pdf12 kBDownload', 'a.pdf12 kBDownload']);
    expect(info).toHaveBeenCalledTimes(1);
    files.push(file('c'));
    setIds(['b', 'a', 'c', 'gone']);
    await tick(31_000);
    expect(items().map(words)).toEqual([
      'b.pdf12 kBDownload',
      'a.pdf12 kBDownload',
      'c.pdf12 kBDownload',
      'This file is not there anymore.',
    ]);
    expect(info).toHaveBeenCalledTimes(2);
  });

  it('is kept when the record is opened again, unless a file was not checked yet', async () => {
    const files = [file('a', { status: 'scanning' })];
    const { api, info } = apiWith(files);
    await show(api);
    const client = (mounted as MountedBlock).client;
    await mounted?.unmount();
    files[0] = file('a');
    await show(api, { client });
    expect(items().map(words)).toEqual(['a.pdf12 kBDownload']);
    expect(info).toHaveBeenCalledTimes(2);
    await mounted?.unmount();
    await show(api, { client });
    expect(items().map(words)).toEqual(['a.pdf12 kBDownload']);
    expect(info).toHaveBeenCalledTimes(2);
  });

  it('that lacked a file of the field is read again when the record is opened again', async () => {
    const files = [file('a')];
    const { api, info } = apiWith(files, ['a', 'b']);
    await show(api);
    expect(items().map(words)).toEqual(['a.pdf12 kBDownload', 'This file is not there anymore.']);
    await tick(65_000);
    expect(info).toHaveBeenCalledTimes(1);
    const client = (mounted as MountedBlock).client;
    await mounted?.unmount();
    files.push(file('b'));
    await show(api, { client });
    expect(items().map(words)).toEqual(['a.pdf12 kBDownload', 'b.pdf12 kBDownload']);
    expect(info).toHaveBeenCalledTimes(2);
  });

  it('shows that it is read, and the record beside it', async () => {
    const { api, info } = apiWith([file('a')]);
    const answer = deferred<{ files: RecordFile[] }>();
    info.mockReturnValueOnce(answer.promise);
    await show(api);
    expect(words(field())).toBe('Loading the files…');
    expect(host().textContent).toContain('Words');
    await act(async () => answer.resolve({ files: [file('a')] }));
    await flush();
    expect(items().map(words)).toEqual(['a.pdf12 kBDownload']);
  });

  it('that answers NOT_FOUND is not available here, and is not asked again', async () => {
    const { api, info } = apiWith([file('a')]);
    info.mockRejectedValue(new FakeApiError('NOT_FOUND'));
    await show(api);
    expect(words(field())).toBe('Files are not available here.');
    expect(field()?.querySelector('button')).toBe(null);
    await tick(95_000);
    expect(info).toHaveBeenCalledTimes(1);
  });

  it('that failed is asked again by "Try again" only', async () => {
    const { api, info } = apiWith([file('a')]);
    info.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await show(api);
    expect(words(field())).toBe('The files could not be loaded.Try again');
    await tick(65_000);
    expect(info).toHaveBeenCalledTimes(1);
    const again = field()?.querySelector('button') as HTMLButtonElement;
    again.focus();
    await press(again);
    expect(items().map(words)).toEqual(['a.pdf12 kBDownload']);
    expect(info).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(host().querySelector('[data-slot="record-files"]'));
  });
});

describe('a press on "Download"', () => {
  it('opens the tab at once and sends it to a new address, kept nowhere', async () => {
    const { api, download } = apiWith([file('a')]);
    await show(api);
    const answer = deferred<{ url: string; expiresAt: string }>();
    download.mockReturnValueOnce(answer.promise);
    // Within the press itself, or the browser would block the tab.
    act(() => button().click());
    expect(opened.mock.calls).toEqual([['', '_blank']]);
    expect(tabs[0]?.opener).toBe(null);
    act(() => button().click());
    expect(opened).toHaveBeenCalledTimes(1);
    expect(download.mock.calls).toEqual([
      [{ typeId: TYPE, recordId: RECORD, fieldId: FIELD, fileId: 'a' }],
    ]);
    const url = 'https://files.example.test/secret';
    await act(async () => answer.resolve({ url, expiresAt: '' }));
    await flush();
    expect(tabs[0]?.followed).toEqual([{ href: url, rel: 'noopener noreferrer' }]);
    expect(tabs[0]?.close).not.toHaveBeenCalled();
    expect(host().innerHTML).not.toContain('secret');
    const cached = (mounted as MountedBlock).client.getQueryCache().getAll();
    expect(JSON.stringify(cached.map((q) => [q.queryKey, q.state.data]))).not.toContain('secret');
    await press(button());
    expect(download).toHaveBeenCalledTimes(2);
    expect(tabs[1]?.followed).toHaveLength(1);
  });

  // The page behind a public link of the portal keeps its secret there.
  it('opens a tab that holds nothing of this one, before it waits for the address', async () => {
    window.sessionStorage.setItem('kept.here', 'secret');
    const { api, download } = apiWith([file('a')]);
    await show(api);
    const answer = deferred<{ url: string; expiresAt: string }>();
    download.mockReturnValueOnce(answer.promise);
    act(() => button().click());
    expect(tabs[0]?.followed).toEqual([]);
    expect([...(tabs[0]?.copy ?? [])]).toEqual([]);
    expect(window.sessionStorage.getItem('kept.here')).toBe('secret');
    await act(async () => answer.resolve({ url: 'https://files.example.test/a', expiresAt: '' }));
    await flush();
    expect(tabs[0]?.followed).toHaveLength(1);
    window.sessionStorage.clear();
  });

  it('opens the file where the browser refuses the storage', async () => {
    refusesStorage = true;
    const { api } = apiWith([file('a')]);
    await show(api);
    await press(button());
    expect(tabs[0]?.followed).toHaveLength(1);
    expect(tabs[0]?.close).not.toHaveBeenCalled();
    expect(items()[0]?.querySelector('[role="alert"]')).toBe(null);
  });

  it.each([
    ['CONFLICT', 'file_not_ready', 'This file is not ready yet. Try again in a moment.'],
    ['CONFLICT', 'file_blocked', 'This file cannot be downloaded anymore.'],
    [
      'CONFLICT',
      'file_not_checkable',
      'This file could not be checked, so it cannot be downloaded.',
    ],
    ['NOT_FOUND', undefined, 'This file is not there anymore.'],
  ])('that is refused (%s %s) closes the tab and says why', async (code, reason, sentence) => {
    const { api, download } = apiWith([file('a')]);
    download.mockRejectedValueOnce(new FakeApiError(code, reason ? { reason } : undefined));
    await show(api);
    await press(button());
    expect(tabs[0]?.close).toHaveBeenCalledTimes(1);
    expect(tabs[0]?.followed).toEqual([]);
    expect(words(items()[0]?.querySelector('[role="alert"]'))).toBe(sentence);
  });

  it('asks for no address when the browser opens no tab, and says so', async () => {
    const { api, download } = apiWith([file('a')]);
    opened.mockImplementation(() => null);
    await show(api);
    await press(button());
    expect(words(items()[0]?.querySelector('[role="alert"]'))).toBe(
      'The file could not be opened. Try again.',
    );
    expect(download).not.toHaveBeenCalled();
  });
});
