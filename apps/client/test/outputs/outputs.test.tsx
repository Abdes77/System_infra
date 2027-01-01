// "My files" (`/outputs`, step TUI10S08): the list and its states, download and its refusals,
// reading again while a file is made, attaching to a record, and two people in one browser. The
// app's API is a fake; the page stands in the real block runtime, so the download guard and the
// record search are the real ones. The catalog is the real English one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { type RuntimeApi, RuntimeDataProvider } from '@erp/runtime';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import OutputsScreen, { access, loadData } from '../../src/screens/outputs';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// biome-ignore lint/suspicious/noExplicitAny: a fake is loosely typed
type Fn = ReturnType<typeof vi.fn<(...args: any[]) => any>>;

const stub = vi.hoisted(() => ({
  client: undefined as unknown,
  me: undefined as unknown,
  config: undefined as unknown,
  list: undefined as unknown,
  download: undefined as unknown,
  attach: undefined as unknown,
}));

vi.mock('../../src/api', async () => {
  const { queryOptions } = await import('@tanstack/react-query');
  return {
    get queryClient() {
      return stub.client;
    },
    meQuery: () => queryOptions({ queryKey: ['me'], queryFn: async () => stub.me }),
    configQuery: () => queryOptions({ queryKey: ['config'], queryFn: async () => stub.config }),
    api: {
      print: {
        outputList: (input: unknown) => (stub.list as Fn)(input),
        outputAttach: (input: unknown) => (stub.attach as Fn)(input),
      },
    },
  };
});

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));
const i18n = await initI18n({
  lang: 'en',
  fetcher: async () => ({ ok: true, json: async () => en }),
  loadPath: '/locales/{{lng}}.json',
});
const files = en.print.files;

class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly data?: unknown,
  ) {
    super(`server words for ${code}`);
  }
}
const invalid = (path: string, code: string) =>
  new ApiError('VALIDATION', { issues: [{ path, code }] });

type Row = Record<string, unknown> & { id: string };
const file = (id: string, over: Record<string, unknown> = {}): Row => ({
  id,
  source: 'print',
  format: 'pdf',
  state: 'done',
  title: `Sheet ${id}`,
  createdAt: '2026-03-01T10:00:00.000Z',
  finishedAt: '2026-03-01T10:00:05.000Z',
  expiresAt: '2026-03-08T10:00:00.000Z',
  size: 2_500,
  error: null,
  notices: [],
  attached: false,
  ...over,
});
const page = (items: Row[], nextCursor: string | null = null) => ({ items, nextCursor });

const attachmentField = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  key: id,
  typeId: 'deal',
  type: 'attachment',
  name: { en: `Field ${id}` },
  order: 1,
  readonly: false,
  ...over,
});
const recordType = (
  id: string,
  fields: unknown[] = [attachmentField('papers')],
  update = true,
) => ({
  id,
  key: id,
  name: { en: `Type ${id}` },
  pluralName: { en: `Types ${id}` },
  storage: 'generic',
  labelFieldId: 'title',
  fields,
  access: { update: { allow: update } },
});

const meOf = (user = 'u1', features?: string[]) => ({
  user: { id: user, email: `${user}@b.c`, name: user },
  tenant: { id: 't1', name: 'T', subdomain: 't' },
  roles: [],
  grants: {},
  features: features ?? ['core', 'print.templates', 'files.attachments'],
  permissionsVersion: 1,
  configVersion: 1,
  billingAlert: null,
  locked: false,
  support: null,
});

const record = (id: string, typeId: string, version: number) => ({
  id,
  typeId,
  ownerId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  createdBy: 'u1',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: 'u1',
  version,
  values: {},
});

let client: QueryClient;
let host: HTMLElement;
let root: Root;
let list: Fn;
let attach: Fn;
let download: Fn;
let recordGet: Fn;
let runtimeMe: Fn;
let runtimeClient: QueryClient;
let assign: ReturnType<typeof vi.spyOn>;
let version = 3;

const tick = (ms = 1) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
async function settle() {
  for (let i = 0; i < 5; i += 1) await tick();
}

async function mount({
  me = meOf(),
  types = [recordType('deal')],
}: {
  me?: ReturnType<typeof meOf>;
  types?: unknown[];
} = {}) {
  stub.me = me;
  stub.config = { version: 1, config: { recordTypes: types } };
  runtimeMe = vi.fn(async () => stub.me);
  runtimeClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const api = {
    me: { get: runtimeMe },
    records: {
      get: recordGet,
      list: vi.fn(async () => ({ rows: [record('r1', 'deal', version)], nextCursor: null })),
      labels: vi.fn(async () => ({ r1: 'First record' })),
    },
    print: { outputGet: vi.fn(), outputDownload: download },
  } as unknown as RuntimeApi;
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <RuntimeDataProvider api={api} queryClient={runtimeClient}>
            <OutputsScreen />
          </RuntimeDataProvider>
        </QueryClientProvider>
      </I18nextProvider>,
    );
  });
  await settle();
}

beforeAll(async () => {
  await import('../../src/outputs/AttachDialog');
  // Loaded at the first press; its transform does not run on a faked clock.
  await import('../../../../packages/runtime/src/data/print/access.ts');
});

beforeEach(async () => {
  vi.useFakeTimers();
  version = 3;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { followOwner } = await import('@erp/runtime');
  followOwner(client, {
    forget: (c) => {
      c.removeQueries({ type: 'inactive', predicate: (q) => q.queryKey[0] !== 'me' });
      void c.resetQueries({ type: 'active', predicate: (q) => q.queryKey[0] !== 'me' });
    },
  });
  stub.client = client;
  list = vi.fn(async () => page([file('o1')]));
  attach = vi.fn(async () => ({ row: record('r1', 'deal', 4) }));
  download = vi.fn(async () => ({
    url: 'https://files.example.test/o1.pdf',
    expiresAt: '2026-01-01T00:01:00Z',
  }));
  recordGet = vi.fn(async () => record('r1', 'deal', version));
  stub.list = list;
  stub.attach = attach;
  assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const text = () => document.body.textContent ?? '';
const rowOf = (id: string) => host.querySelector<HTMLElement>(`[data-output="${id}"]`);
const rows = () => [...host.querySelectorAll('[data-output]')];
const button = (name: string, scope: ParentNode = document.body) =>
  [...scope.querySelectorAll('button')].find(
    (b) => b.textContent === name || b.getAttribute('aria-label') === name,
  );
const press = async (element: HTMLElement | undefined) => {
  expect(element).toBeDefined();
  await act(async () => {
    element?.focus();
    element?.click();
  });
  await settle();
};
const key = async (element: Element | null | undefined, name: string) => {
  expect(element).toBeTruthy();
  await act(async () => {
    element?.dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
    );
  });
  await settle();
};
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const combobox = () => dialog()?.querySelector<HTMLInputElement>('input[role="combobox"]');
const confirm = () => button(files.confirm, dialog() ?? document.body);
const alerts = () =>
  [...document.querySelectorAll('[role="alert"]')].map((a) => a.textContent).filter(Boolean);
const openAttach = (id = 'o1') =>
  press(button(`Attach to record: Sheet ${id}`, rowOf(id) as Node & ParentNode));
/** Chooses the first record of the search by keyboard. */
const chooseRecord = async () => {
  await act(async () => combobox()?.focus());
  await key(combobox(), 'ArrowDown');
  await key(combobox(), 'Enter');
};
/** Opens the select labelled `label` in the dialog and takes the option `option`. */
const choose = async (label: string, option: string) => {
  const trigger = [...(dialog()?.querySelectorAll('label') ?? [])]
    .filter((l) => l.textContent === label)
    .map((l) => document.getElementById(l.htmlFor))[0];
  await act(async () => trigger?.focus());
  await key(trigger, 'Enter');
  const item = [...document.querySelectorAll('[role="option"]')].find(
    (o) => o.textContent === option,
  );
  await act(async () => (item as HTMLElement | undefined)?.focus());
  await key(item, 'Enter');
};
const selectLabels = () =>
  [...(dialog()?.querySelectorAll('[role="combobox"]') ?? [])].map(
    (c) => dialog()?.querySelector(`label[for="${c.id}"]`)?.textContent,
  );

describe('the list', () => {
  it('shows skeleton rows while it loads, then the files', async () => {
    list.mockImplementation(() => new Promise(() => {}));
    await mount();
    expect(host.querySelector('[data-slot="files-loading"]')?.getAttribute('role')).toBe('status');
    expect(text()).toContain(files.loading);
    expect(host.querySelector('table')).toBeNull();
  });

  it('says there is no file yet', async () => {
    list.mockImplementation(async () => page([]));
    await mount();
    expect(text()).toContain(files.empty);
    expect(host.querySelector('table')).toBeNull();
  });

  it('shows title, kind, state, asked, kept until and size, with table roles', async () => {
    list.mockImplementation(async () =>
      page([
        file('o1'),
        file('o2', { source: 'report', format: 'xlsx', size: 3_400_000, title: '' }),
      ]),
    );
    await mount();
    expect(rowOf('o1')?.textContent).toContain('Sheet o1');
    expect(rowOf('o1')?.textContent).toContain('Document, PDF');
    expect(rowOf('o1')?.textContent).toContain('Ready');
    expect(rowOf('o1')?.textContent).toContain('Mar 1, 2026');
    expect(rowOf('o1')?.textContent).toContain('Mar 8, 2026');
    expect(rowOf('o1')?.textContent).toContain('3 kB');
    expect(rowOf('o2')?.textContent).toContain('Report, Spreadsheet');
    expect(rowOf('o2')?.textContent).toContain('3.4 MB');
    expect(rowOf('o2')?.querySelector('[role="rowheader"]')?.textContent).toBe('Document');
    expect(host.querySelector('[role="table"] caption')?.textContent).toBe('My files');
    expect(
      host.querySelector('section[aria-labelledby="files-caption"]')?.getAttribute('tabindex'),
    ).toBe('0');
    // A report file has no attach button.
    expect(button('Attach to record: Document', rowOf('o2') as ParentNode)).toBeUndefined();
  });

  it('draws each state, with download only for a ready file', async () => {
    list.mockImplementation(async () =>
      page([
        file('q', { state: 'queued', size: null }),
        file('r', { state: 'running', size: null }),
        file('d'),
        file('f', { state: 'failed', size: null, error: 'renderer_timeout' }),
        file('g', { state: 'failed', size: null, error: 'something odd' }),
        file('rl', { source: 'report', state: 'failed', size: null, error: 'report_too_large' }),
        file('ro', { source: 'report', state: 'failed', size: null, error: 'something odd' }),
        file('e', { state: 'expired' }),
        file('a', { attached: true }),
      ]),
    );
    await mount();
    const says = (id: string, words: string) => expect(rowOf(id)?.textContent).toContain(words);
    says('q', 'Waiting');
    says('r', 'Being made');
    says('d', 'Ready');
    says('f', en.print.error.renderer_timeout);
    says('g', en.print.error.renderer_failed);
    // A report says its own reason: "Try again" would not help one that is too large.
    says('rl', en.reports.error.report_too_large);
    says('ro', en.reports.error.renderer_failed);
    says('e', 'Expired');
    says('a', files.attached);
    says('a', files.withRecord);
    const withButtons = rows()
      .filter((r) => r.querySelector('button'))
      .map((r) => r.getAttribute('data-output'));
    expect(withButtons).toEqual(['d', 'a']);
    expect(button('Attach to record: Sheet a', rowOf('a') as ParentNode)).toBeUndefined();
  });

  it('says a failure and reads again on "Try again"', async () => {
    list.mockImplementation(async () => {
      throw new ApiError('INTERNAL_SERVER_ERROR');
    });
    await mount();
    expect(alerts()).toEqual([files.loadFailed]);
    expect(text()).not.toContain('server words');
    list.mockImplementation(async () => page([file('o1')]));
    await press(button(files.tryAgain));
    expect(rows()).toHaveLength(1);
    expect(alerts()).toEqual([]);
  });

  it('loads more, and keeps the loaded rows when a later page fails', async () => {
    list.mockImplementation(async (input: { cursor?: string }) => {
      if (input.cursor === 'c2') throw new ApiError('INTERNAL_SERVER_ERROR');
      return page([file('o1')], 'c2');
    });
    await mount();
    expect(list).toHaveBeenCalledWith({ limit: 20 });
    await press(button(files.more));
    expect(list).toHaveBeenLastCalledWith({ limit: 20, cursor: 'c2' });
    expect(rows()).toHaveLength(1);
    expect(alerts()).toEqual([files.loadFailed]);
    list.mockImplementation(async (input: { cursor?: string }) =>
      input.cursor ? page([file('o2')]) : page([file('o1')], 'c2'),
    );
    await press(button(files.tryAgain));
    expect(rows().map((r) => r.getAttribute('data-output'))).toEqual(['o1', 'o2']);
    expect(button(files.more)).toBeUndefined();
  });

  it('drops the rows after a refused read, and a later fault does not bring them back', async () => {
    await mount();
    expect(rows()).toHaveLength(1);
    for (const code of ['FORBIDDEN', 'INTERNAL_SERVER_ERROR']) {
      list.mockImplementation(async () => {
        throw new ApiError(code);
      });
      await act(async () => void client.refetchQueries({ queryKey: ['outputs'] }));
      await settle();
      expect(rows(), code).toHaveLength(0);
      expect(text()).not.toContain('Sheet o1');
    }
  });

  it('is read by the loader for the signed-in user, and every member may open it', async () => {
    stub.list = list;
    await loadData(meOf('u7') as never, client);
    expect(list).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(['outputs', 'u7'])).toBeDefined();
    await loadData(meOf('u7') as never, client);
    expect(list).toHaveBeenCalledTimes(2);
    expect(access).toBe('member');
  });
});

describe('reading again while a file is made', () => {
  const working = () => page([file('o1', { state: 'running', size: null })]);

  it('asks every 2 s and stops when the file is ready', async () => {
    list.mockImplementation(async () => working());
    await mount();
    const first = list.mock.calls.length;
    await tick(2_000);
    expect(list.mock.calls.length).toBe(first + 1);
    list.mockImplementation(async () => page([file('o1')]));
    await tick(2_000);
    expect(rowOf('o1')?.textContent).toContain('Ready');
    const ended = list.mock.calls.length;
    await tick(30_000);
    expect(list.mock.calls.length).toBe(ended);
  });

  it('gives up after two minutes', async () => {
    list.mockImplementation(async () => working());
    await mount();
    await tick(121_000);
    const ended = list.mock.calls.length;
    expect(ended).toBeGreaterThan(50);
    await tick(30_000);
    expect(list.mock.calls.length).toBe(ended);
  });

  it('stops when a read is refused', async () => {
    list.mockImplementation(async () => working());
    await mount();
    list.mockImplementation(async () => {
      throw new ApiError('FORBIDDEN');
    });
    await tick(2_000);
    expect(rows()).toHaveLength(0);
    const ended = list.mock.calls.length;
    await tick(30_000);
    expect(list.mock.calls.length).toBe(ended);
  });

  it('does not ask while the tab is hidden', async () => {
    const { focusManager } = await import('@tanstack/react-query');
    list.mockImplementation(async () => working());
    await mount();
    focusManager.setFocused(false);
    const before = list.mock.calls.length;
    await tick(10_000);
    expect(list.mock.calls.length).toBe(before);
    focusManager.setFocused(undefined);
  });

  it('asks again for who comes back to a tab that was hidden for longer than two minutes', async () => {
    const { focusManager } = await import('@tanstack/react-query');
    list.mockImplementation(async () => working());
    await mount();
    try {
      await act(async () => focusManager.setFocused(false));
      await tick(180_000);
      expect(rowOf('o1')?.textContent).toContain('Being made');
      list.mockImplementation(async () => page([file('o1')]));
      await act(async () => focusManager.setFocused(true));
      await tick(2_000);
      expect(rowOf('o1')?.textContent).toContain('Ready');
      // Who looks on without an end gets two minutes, not more.
      list.mockImplementation(async () => working());
      await act(async () => void client.refetchQueries({ queryKey: ['outputs'] }));
      await tick(121_000);
      const ended = list.mock.calls.length;
      await tick(30_000);
      expect(list.mock.calls.length).toBe(ended);
    } finally {
      focusManager.setFocused(undefined);
    }
  });
});

describe('a file whose time ends while the page is open', () => {
  const inAnHour = () => new Date(Date.now() + 3_600_000).toISOString();

  it('is read again at that moment and is then "Expired", without a button', async () => {
    const expiresAt = inAnHour();
    // As the server answers: `expired` from the moment it is.
    list.mockImplementation(async () =>
      page([
        file('o1', { expiresAt, state: Date.parse(expiresAt) <= Date.now() ? 'expired' : 'done' }),
      ]),
    );
    await mount();
    expect(rowOf('o1')?.textContent).toContain('Ready');
    const reads = list.mock.calls.length;
    await tick(3_590_000);
    expect(rowOf('o1')?.textContent).toContain('Ready');
    expect(list.mock.calls.length).toBe(reads);
    await tick(12_000);
    expect(rowOf('o1')?.textContent).toContain('Expired');
    expect(rowOf('o1')?.querySelectorAll('button')).toHaveLength(0);
  });

  it('is read again also when the page is drawn anew in the second after that moment', async () => {
    const expiresAt = inAnHour();
    list.mockImplementation(async () =>
      page([
        file('o1', { expiresAt, state: Date.parse(expiresAt) <= Date.now() ? 'expired' : 'done' }),
      ]),
    );
    await mount();
    await tick(Date.parse(expiresAt) - Date.now() + 300);
    // A press that fails draws the page again before the list was read.
    download.mockImplementation(async () => {
      throw new ApiError('INTERNAL_SERVER_ERROR');
    });
    await press(button('Download Sheet o1'));
    expect(alerts()).toEqual([files.downloadFailed]);
    await tick(2_000);
    expect(rowOf('o1')?.textContent).toContain('Expired');
  });

  it('asks once when the clock of the server is behind', async () => {
    const expiresAt = inAnHour();
    list.mockImplementation(async () => page([file('o1', { expiresAt })]));
    await mount();
    const reads = list.mock.calls.length;
    await tick(3_610_000);
    expect(list.mock.calls.length).toBe(reads + 1);
    await tick(60_000);
    expect(list.mock.calls.length).toBe(reads + 1);
  });

  it('says of an attached one only that it is with the record', async () => {
    list.mockImplementation(async () => page([file('o1', { state: 'expired', attached: true })]));
    await mount();
    expect(rowOf('o1')?.textContent).toContain(files.attached);
    expect(rowOf('o1')?.textContent).toContain(files.withRecord);
    expect(rowOf('o1')?.textContent).not.toContain('Expired');
    expect(rowOf('o1')?.querySelectorAll('button')).toHaveLength(0);
  });
});

describe('download', () => {
  it('opens the link the server gives', async () => {
    await mount();
    await press(button('Download Sheet o1'));
    expect(download).toHaveBeenCalledWith({ outputId: 'o1' });
    expect(assign).toHaveBeenCalledWith('https://files.example.test/o1.pdf');
  });

  it.each([
    [invalid('outputId', 'print_stale'), files.stale],
    [invalid('outputId', 'print_not_ready'), en.print.error.print_not_ready],
    [invalid('outputId', 'print_unavailable'), en.print.error.print_unavailable],
    [invalid('outputId', 'print_preview'), en.print.error.print_preview],
    [new ApiError('FORBIDDEN'), files.notAvailable],
    [new ApiError('NOT_FOUND'), files.notAvailable],
    [new ApiError('INTERNAL_SERVER_ERROR'), files.downloadFailed],
  ])('says the refusal by its code (%#)', async (error, words) => {
    download.mockImplementation(async () => {
      throw error;
    });
    await mount();
    const reads = list.mock.calls.length;
    await press(button('Download Sheet o1'));
    expect(alerts()).toEqual([words]);
    expect(text()).not.toContain('server words');
    expect(assign).not.toHaveBeenCalled();
    // A file that is not there for them, or whose time may have ended: the list is read again.
    expect(list.mock.calls.length > reads).toBe(
      [files.notAvailable, en.print.error.print_not_ready].includes(words),
    );
  });
});

describe('attach to record', () => {
  it('is not offered without files.attachments, the update right or a writable field', async () => {
    const cases: [string, Parameters<typeof mount>[0]][] = [
      ['feature', { me: meOf('u1', ['core', 'print.templates']) }],
      ['right', { types: [recordType('deal', undefined, false)] }],
      ['read-only', { types: [recordType('deal', [attachmentField('p', { readonly: true })])] }],
      ['no field', { types: [recordType('deal', [attachmentField('p', { type: 'text' })])] }],
      ['no type', { types: [] }],
    ];
    for (const [name, setup] of cases) {
      await act(async () => root.unmount());
      client.clear();
      root = createRoot(host);
      await mount(setup);
      expect(button('Download Sheet o1'), name).toBeDefined();
      expect(button('Attach to record: Sheet o1'), name).toBeUndefined();
    }
  });

  it('attaches with one type and field, by keyboard, with the version read', async () => {
    await mount();
    await openAttach();
    expect(dialog()?.textContent).toContain(en.print.attachNotice);
    expect(selectLabels()).toEqual(['Record type', 'Record']);
    expect(confirm()?.disabled).toBe(true);
    expect(dialog()?.contains(document.activeElement)).toBe(true);
    await chooseRecord();
    expect(combobox()?.value).toBe('First record');
    expect(confirm()?.disabled).toBe(false);
    list.mockImplementation(async () => page([file('o1', { attached: true })]));
    await press(confirm());
    expect(attach).toHaveBeenCalledWith({
      outputId: 'o1',
      typeId: 'deal',
      recordId: 'r1',
      fieldId: 'papers',
      expectedVersion: 3,
    });
    expect(dialog()).toBeNull();
    expect(rowOf('o1')?.textContent).toContain(files.attached);
    expect(button('Attach to record: Sheet o1')).toBeUndefined();
    // The button is gone: the list holds the focus.
    expect(document.activeElement?.getAttribute('aria-labelledby')).toBe('files-caption');
  });

  it('takes the writable field beside a read-only one, and has the records read again', async () => {
    await mount({
      types: [
        recordType('deal', [
          attachmentField('locked', { readonly: true }),
          attachmentField('papers'),
        ]),
      ],
    });
    const again = vi.spyOn(runtimeClient, 'invalidateQueries');
    await openAttach();
    expect(selectLabels()).toEqual(['Record type', 'Record']);
    await chooseRecord();
    await press(confirm());
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({ fieldId: 'papers' }));
    expect(again).toHaveBeenCalledWith({ queryKey: ['records'] });
  });

  it.each(['print_not_ready', 'print_stale'])('reads the list again after %s', async (code) => {
    attach.mockImplementation(async () => {
      throw invalid('outputId', code);
    });
    await mount();
    await openAttach();
    await chooseRecord();
    const reads = list.mock.calls.length;
    await press(confirm());
    expect(list.mock.calls.length).toBe(reads + 1);
  });

  it('asks for the type and the field when there are several', async () => {
    await mount({
      types: [
        recordType('deal'),
        recordType('case', [attachmentField('scan'), attachmentField('proof')]),
      ],
    });
    await openAttach();
    await choose('Record type', 'Type case');
    expect(selectLabels()).toEqual(['Record type', 'Record', 'Field']);
    await chooseRecord();
    await choose('Field', 'Field proof');
    await press(confirm());
    expect(attach).toHaveBeenCalledWith(
      expect.objectContaining({ typeId: 'case', fieldId: 'proof' }),
    );
  });

  it('closes the open list first and then the dialog on Escape, and gives the focus back', async () => {
    await mount();
    await openAttach();
    await act(async () => combobox()?.focus());
    await key(combobox(), 'ArrowDown');
    expect(combobox()?.getAttribute('aria-expanded')).toBe('true');
    await key(combobox(), 'Escape');
    expect(combobox()?.getAttribute('aria-expanded')).toBe('false');
    expect(dialog()).not.toBeNull();
    await key(combobox(), 'Escape');
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(button('Attach to record: Sheet o1'));
  });

  it.each([
    [invalid('outputId', 'print_not_ready'), en.print.error.print_not_ready],
    [invalid('outputId', 'print_stale'), files.stale],
    [invalid('values.papers', 'too_many'), files.refusal.too_many],
    [invalid('fieldId', 'read_only'), files.refusal.read_only],
    [invalid('fieldId', 'unknown_field'), files.refusal.unknown_field],
    [invalid('fieldId', 'not_attachment'), files.refusal.not_attachment],
    [new ApiError('FORBIDDEN'), files.refusal.forbidden],
    [new ApiError('NOT_FOUND'), files.refusal.notFound],
    [new ApiError('RECORD_TYPE_MOVING'), files.refusal.moving],
    [new ApiError('INTERNAL_SERVER_ERROR'), files.refusal.failed],
  ])('says the refusal by its code and stays open (%#)', async (error, words) => {
    attach.mockImplementation(async () => {
      throw error;
    });
    await mount();
    await openAttach();
    await chooseRecord();
    await press(confirm());
    expect(dialog()).not.toBeNull();
    expect(alerts()).toEqual([words]);
    expect(text()).not.toContain('server words');
  });

  it('reads the record again after a conflict and sends the newer version', async () => {
    attach.mockImplementationOnce(async () => {
      version = 8;
      throw new ApiError('CONFLICT');
    });
    await mount();
    await openAttach();
    await chooseRecord();
    await press(confirm());
    expect(alerts()).toEqual([files.refusal.conflict]);
    await press(confirm());
    expect(attach).toHaveBeenLastCalledWith(expect.objectContaining({ expectedVersion: 8 }));
    expect(dialog()).toBeNull();
  });

  it('says a record the person may not read is not available', async () => {
    recordGet.mockImplementation(async () => null);
    await mount();
    await openAttach();
    await chooseRecord();
    expect(alerts()).toEqual([files.refusal.notFound]);
    expect(confirm()?.disabled).toBe(true);
  });

  it('says a failed read of the record as a failure, and reads it on "Try again"', async () => {
    recordGet.mockImplementation(async () => {
      throw new ApiError('INTERNAL_SERVER_ERROR');
    });
    await mount();
    await openAttach();
    await chooseRecord();
    expect(alerts()).toEqual([en.records.detail.loadFailed]);
    expect(confirm()?.disabled).toBe(true);
    recordGet.mockImplementation(async () => record('r1', 'deal', 5));
    await press(button(files.tryAgain, dialog() as HTMLElement));
    expect(alerts()).toEqual([]);
    await press(confirm());
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: 5 }));
  });

  it.each([
    ['nothing', async () => null],
    [
      'a refusal',
      async () => {
        throw new ApiError('FORBIDDEN');
      },
    ],
  ])('sends no version of a record the read after a conflict answers with %s', async (_, again) => {
    attach.mockImplementationOnce(async () => {
      recordGet.mockImplementation(again);
      throw new ApiError('CONFLICT');
    });
    await mount();
    await openAttach();
    await chooseRecord();
    await press(confirm());
    expect(alerts()).toEqual([files.refusal.notFound]);
    expect(confirm()?.disabled).toBe(true);
  });

  it('leaves the dialog of another file open when an attach ends after its own was closed', async () => {
    let done: (value: unknown) => void = () => {};
    attach.mockImplementation(
      () =>
        new Promise((resolve) => {
          done = resolve;
        }),
    );
    list.mockImplementation(async () => page([file('o1'), file('o2')]));
    await mount();
    await openAttach();
    await chooseRecord();
    await press(confirm());
    await press(button(en.records.printButton.close, dialog() as HTMLElement));
    expect(dialog()).toBeNull();
    await openAttach('o2');
    await act(async () => done({ row: record('r1', 'deal', 4) }));
    await settle();
    expect(dialog()).not.toBeNull();
    expect(rowOf('o1')?.textContent).toContain(files.attached);
    expect(rowOf('o2')?.textContent).not.toContain(files.attached);
  });
});

describe('another user on the same browser', () => {
  const signInAsSecond = async () => {
    stub.me = meOf('u2');
    await act(async () => {
      client.setQueryData(['me'], meOf('u2'));
      runtimeClient.setQueryData(['me'], meOf('u2'));
    });
    await settle();
  };

  it('is shown nothing of the first, also when a late answer comes', async () => {
    let late: (value: unknown) => void = () => {};
    await mount();
    list.mockImplementation(
      () =>
        new Promise((resolve) => {
          late = resolve;
        }),
    );
    await act(async () => void client.refetchQueries({ queryKey: ['outputs'] }));
    const first = late;
    list.mockImplementation(async () => page([file('mine', { title: 'Second file' })]));
    await signInAsSecond();
    await act(async () => first(page([file('o9', { title: 'Sheet of the first' })])));
    await settle();
    expect(text()).toContain('Second file');
    expect(text()).not.toContain('Sheet o1');
    expect(text()).not.toContain('Sheet of the first');
  });

  it('opens no download link that was asked for by the first', async () => {
    let link: (value: unknown) => void = () => {};
    download.mockImplementation(
      () =>
        new Promise((resolve) => {
          link = resolve;
        }),
    );
    await mount();
    await press(button('Download Sheet o1'));
    list.mockImplementation(async () => page([]));
    await signInAsSecond();
    await act(async () => link({ url: 'https://files.example.test/o1.pdf', expiresAt: '' }));
    await settle();
    expect(assign).not.toHaveBeenCalled();
    expect(alerts()).toEqual([]);
  });

  it('closes the dialog of the first and says nothing of a late refusal', async () => {
    let refuse: (error: unknown) => void = () => {};
    attach.mockImplementation(
      () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    );
    await mount();
    await openAttach();
    await chooseRecord();
    await press(confirm());
    list.mockImplementation(async () => page([]));
    await signInAsSecond();
    expect(dialog()).toBeNull();
    await act(async () => refuse(new ApiError('FORBIDDEN')));
    await settle();
    expect(alerts()).toEqual([]);
    expect(text()).toContain(files.empty);
  });

  it('has no list read for the first by a late answer to their download or attach', async () => {
    type Late = { resolve(value: unknown): void; reject(error: unknown): void };
    const cases: [string, 'download' | 'attach', (late: Late) => void][] = [
      ['refused download', 'download', (late) => late.reject(new ApiError('NOT_FOUND'))],
      ['refused attach', 'attach', (late) => late.reject(invalid('outputId', 'print_stale'))],
      ['attached', 'attach', (late) => late.resolve({ row: record('r1', 'deal', 4) })],
    ];
    for (const [name, call, answer] of cases) {
      await act(async () => root.unmount());
      client.clear();
      root = createRoot(host);
      list.mockImplementation(async () => page([file('o1')]));
      let late: Late | undefined;
      (call === 'download' ? download : attach).mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            late = { resolve, reject };
          }),
      );
      await mount();
      if (call === 'download') await press(button('Download Sheet o1'));
      else {
        await openAttach();
        await chooseRecord();
        await press(confirm());
      }
      list.mockImplementation(async () => page([]));
      await signInAsSecond();
      const reads = list.mock.calls.length;
      expect(late, name).toBeDefined();
      await act(async () => answer(late as Late));
      await settle();
      expect(list.mock.calls.length, name).toBe(reads);
      expect(text(), name).toContain(files.empty);
    }
  });

  it('is sent no attach of the first, pressed before the page is drawn anew', async () => {
    await mount();
    await openAttach();
    await chooseRecord();
    const send = confirm();
    list.mockImplementation(async () => page([]));
    stub.me = meOf('u2');
    await act(async () => {
      client.setQueryData(['me'], meOf('u2'));
      send?.click();
    });
    await settle();
    expect(attach).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });
});
