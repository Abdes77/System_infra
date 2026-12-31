// The files of an `attachment` field in the block `detail` (TUI23S07, QU23.17), over a made-up
// member `recordFiles`: what each state shows and what a press says. The data layer behind it is
// tested in `packages/runtime/test/files.test.tsx`.
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  BlockChunkError,
  type BlockRegistry,
  BlockRuntimeContext,
  createRegistry,
  type FilesState,
  type RecordFile,
  type RecordFilesAccess,
  registerStandardBlocks,
} from '../../src';
import { detailBlock } from '../../src/blocks/detail/definition.ts';
import { i18n, type Mounted, mount } from '../contract/helpers.tsx';
import { click, formRuntime, formType, row, TITLE, TYPE } from '../form/helpers.tsx';

const DOCS = '0190a2c4-0000-7000-8000-000000000017';
const A = '0190a2c4-0000-7000-8000-0000000000a1';
const B = '0190a2c4-0000-7000-8000-0000000000a2';
const base = formType();
const type = {
  ...base,
  fields: [
    ...base.fields,
    { ...base.fields[0], id: DOCS, key: 'x_docs', type: 'attachment', name: { en: 'Documents' } },
  ],
} as ResolvedRecordType;

const file = (id: string, over: Partial<RecordFile> = {}): RecordFile => ({
  id,
  name: 'offer.pdf',
  size: 12_345,
  contentType: 'application/pdf',
  status: 'clean',
  createdAt: '2026-12-23T08:00:00.000Z',
  ...over,
});
const refusal = (code: string, reason?: string) =>
  Object.assign(new Error('English of the server'), { code, ...(reason ? { reason } : {}) });

let view: Mounted;
let registry: BlockRegistry;
let state: FilesState;
let refetch: ReturnType<typeof vi.fn<() => void>>;
let useFiles: ReturnType<typeof vi.fn<RecordFilesAccess['useFiles']>>;
let open: ReturnType<typeof vi.fn<RecordFilesAccess['open']>>;

beforeAll(async () => {
  await detailBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  refetch = vi.fn();
  state = { status: 'success', files: [], error: null, refetch };
  useFiles = vi.fn(() => state);
  open = vi.fn(async () => {});
});
afterEach(async () => {
  view.unmount();
  vi.restoreAllMocks();
  await act(async () => void (await i18n.changeLanguage('en')));
});

const settings = {
  typeId: TYPE,
  recordId: { var: 'page.item' },
  sections: [{ fields: [TITLE, DOCS] }],
};

async function show(
  ids: string[] | null,
  options: { type?: ResolvedRecordType; without?: boolean } = {},
) {
  const { runtime, server } = formRuntime({ type: options.type ?? type });
  server.row = { ...row(7), values: { ...row(7).values, ...(ids ? { [DOCS]: ids } : {}) } };
  const node = { id: '0190a2c4-0000-7000-8000-0000000000b4', type: 'detail', v: 1, settings };
  await view.render(
    <BlockRuntimeContext.Provider
      value={options.without ? runtime : { ...runtime, recordFiles: { useFiles, open } }}
    >
      <BlockBoundary registry={registry} node={node as BlockNode} emit={() => {}} />
    </BlockRuntimeContext.Provider>,
  );
}
const showFiles = async (...files: RecordFile[]) => {
  state = { ...state, files };
  await show(files.map((f) => f.id));
};

const cell = () => view.host.querySelector<HTMLElement>(`[data-field="${DOCS}"]`);
const area = () => view.host.querySelector<HTMLElement>('[data-slot="record-files"]');
const items = () => [...view.host.querySelectorAll<HTMLElement>('ul > li')];
const words = (el: Element | null | undefined) =>
  (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const buttonIn = (el: Element | null | undefined) => el?.querySelector('button');
const said = () => words(items()[0]?.querySelector('[role="alert"]'));

describe('a field without a file, or without the ability', () => {
  it.each([[[]], [null]])('looks as before and asks nothing (%j)', async (ids) => {
    await show(ids);
    expect(words(cell()?.querySelector('dd'))).toBe('—');
    expect(cell()?.classList.contains('col-span-full')).toBe(false);
    expect(area()).toBe(null);
    expect(useFiles).not.toHaveBeenCalled();
  });

  it('that the person may not see is absent', async () => {
    const hidden = { ...type, fields: type.fields.filter((f) => f.id !== DOCS) };
    await show([A], { type: hidden });
    expect(cell()).toBe(null);
    expect(view.host.textContent).not.toContain(A);
    expect(useFiles).not.toHaveBeenCalled();
  });

  it('says how many files there are when the runtime offers none, never an id', async () => {
    await show([A], { without: true });
    expect(words(cell()?.querySelector('dd'))).toBe('1 file');
    await show([A, B], { without: true });
    expect(words(cell()?.querySelector('dd'))).toBe('2 files');
    expect(buttonIn(area())).toBe(undefined);
  });
});

describe('each file', () => {
  it('has its name, size and a "Download" that is tied to the name', async () => {
    await showFiles(file(A), file(B, { name: 'plan.png', size: 1_234_567 }));
    expect(useFiles).toHaveBeenCalledWith(TYPE, row(7).id, DOCS, [A, B]);
    expect(items().map(words)).toEqual(['offer.pdf12 kBDownload', 'plan.png1.2 MBDownload']);
    for (const item of items()) {
      const button = buttonIn(item);
      const name = document.getElementById(button?.getAttribute('aria-describedby') ?? '');
      expect(item.contains(name)).toBe(true);
      expect(name?.getAttribute('title')).toBe(name?.textContent);
      expect(name?.getAttribute('dir')).toBe('auto');
      expect(name?.className).toContain('truncate');
      expect(button?.className).toContain('max-md:h-11');
    }
    expect(view.host.innerHTML).not.toContain('<img');
  });

  it('is drawn as text, whatever its name', async () => {
    const name = '<img src=x onerror=alert(1)>.pdf';
    await showFiles(file(A, { name }));
    expect(items()[0]?.querySelector('[title]')?.textContent).toBe(name);
    expect(items()[0]?.querySelector('img')).toBe(null);
  });

  it.each([
    ['uploading', false, 'This file is being checked.'],
    ['scanning', false, 'This file is being checked.'],
    ['infected', false, 'This file was blocked because it is harmful.'],
    ['failed', false, 'This file could not be stored.'],
    ['failed', true, 'This file could not be checked, so it cannot be downloaded.'],
    ['a new state', false, 'This file is being checked.'],
  ])('that is %s (uncheckable: %s) has its sentence and no button', async (status, un, text) => {
    await showFiles(
      file(A, {
        status: status as RecordFile['status'],
        ...(un ? { uncheckable: true } : {}),
      }),
    );
    expect(words(items()[0])).toBe(`offer.pdf12 kB${text}`);
    expect(buttonIn(area())).toBe(null);
  });

  it('stands in the order of the field, and one that is not in the answer is gone', async () => {
    state = { ...state, files: [file(B, { name: 'b.pdf' })] };
    await show([A, B, A]);
    expect(items().map(words)).toEqual(['This file is not there anymore.', 'b.pdf12 kBDownload']);
    expect(view.host.textContent).not.toContain(A);
  });

  it('is worded in the other direction too', async () => {
    await act(async () => void (await i18n.changeLanguage('ar-XB')));
    await showFiles(file(A));
    expect(buttonIn(items()[0])?.textContent).toBe(i18n.t('records:files.download'));
  });
});

describe('a press on "Download"', () => {
  it('asks once for a double press, and again for a later one', async () => {
    let done = () => {};
    open.mockImplementationOnce(() => new Promise((resolve) => (done = resolve)));
    await showFiles(file(A));
    const button = buttonIn(items()[0]);
    await act(async () => {
      button?.click();
      button?.click();
    });
    await click(button);
    expect(open.mock.calls).toEqual([[TYPE, row(7).id, DOCS, A]]);
    expect(button?.getAttribute('aria-disabled')).toBe('true');
    await act(async () => done());
    expect(button?.getAttribute('aria-disabled')).toBe('false');
    await click(button);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['CONFLICT', 'file_not_ready', 'This file is not ready yet. Try again in a moment.', true],
    ['CONFLICT', 'files_not_configured', 'Files are not set up here.', true],
    ['CONFLICT', 'file_blocked', 'This file cannot be downloaded anymore.', false],
    [
      'CONFLICT',
      'file_not_checkable',
      'This file could not be checked, so it cannot be downloaded.',
      false,
    ],
    ['NOT_FOUND', undefined, 'This file is not there anymore.', false],
    ['TAB_BLOCKED', undefined, 'The file could not be opened. Try again.', true],
    ['UNKNOWN', undefined, 'The file could not be opened. Try again.', true],
  ])('that is refused (%s %s) says why', async (code, reason, sentence, stays) => {
    open.mockRejectedValueOnce(refusal(code, reason));
    await showFiles(file(A));
    const button = buttonIn(items()[0]);
    button?.focus();
    await click(button);
    expect(said()).toBe(sentence);
    expect(buttonIn(items()[0]) !== null).toBe(stays);
    // A button that goes leaves the keyboard at the files, not at the top of the page.
    expect(document.activeElement).toBe(stays ? button : area());
    if (!stays) return;
    await click(button);
    expect(said()).toBe('');
  });
});

describe('the list', () => {
  it('holds its place while it is read', async () => {
    state = { ...state, status: 'pending' };
    await show([A]);
    expect(words(area())).toBe('Loading the files…');
    expect(area()?.querySelector('[data-slot="skeleton"]')).not.toBe(null);
  });

  it('that is not available says so and offers no other try', async () => {
    state = { ...state, status: 'error', error: refusal('NOT_FOUND') };
    await show([A]);
    expect(words(area())).toBe('Files are not available here.');
    expect(buttonIn(area())).toBe(null);
  });

  it.each(['UNKNOWN', 'CONFLICT', 'RATE_LIMITED'])('that failed (%s) is asked again', async (c) => {
    state = { ...state, status: 'error', error: refusal(c) };
    await show([A]);
    expect(words(area()?.querySelector('[role="alert"]'))).toBe('The files could not be loaded.');
    expect(words(buttonIn(area()))).toBe('Try again');
    await click(buttonIn(area()));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('whose code does not load leaves the record readable and is tried again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let isLoaded = false;
    useFiles.mockImplementation(() => {
      if (!isLoaded) throw new BlockChunkError('data layer', new Error('no network'));
      return { ...state, files: [file(A)] };
    });
    await show([A]);
    expect(view.host.textContent).toContain('Item 7');
    expect(words(area())).toBe('The files could not be loaded.Try again');
    isLoaded = true;
    await click(buttonIn(area()));
    expect(items().map(words)).toEqual(['offer.pdf12 kBDownload']);
  });
});
