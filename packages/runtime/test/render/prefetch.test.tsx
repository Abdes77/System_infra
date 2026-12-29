import { type BlockDefinition, createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { ResolvedRecordType } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { offerAhead } from '../../src/data/ahead.ts';
import { PageView, RuntimeShell } from '../../src/index.ts';
import { FakeApiError, fakeApi, row } from '../data/helpers.tsx';
import { config, h1, type MountedApp, mountApp, nav, node, page, settle } from './helpers.tsx';

let app: MountedApp | undefined;
afterEach(async () => {
  await app?.unmount();
  app = undefined;
});

const settings = z.object({});
const component = vi.fn(async () => ({ default: () => <p>rows block</p> }));
/** A block that declares one list read and one record read. */
const rowsBlock: BlockDefinition<z.infer<typeof settings>> = {
  type: 'rows',
  version: 1,
  feature: 'core',
  settings,
  migrate: (s) => settings.parse(s),
  data: () => [
    { source: 'records', kind: 'list', typeId: 'task', sort: [], limit: 10 },
    { source: 'records', kind: 'record', typeId: 'task', id: 'a' },
  ],
  ahead: () => ['test.rows'],
  component,
};

const ahead = vi.fn(async () => {});
offerAhead('test.rows', ahead);

const pages = [
  page('home', 'Home', node('rows')),
  page(
    'other',
    'Other',
    node(
      'rows',
      {},
      { visibleWhen: { v: 1, root: { op: 'eq', left: { value: 1 }, right: { value: 2 } } } },
    ),
  ),
];
const navigation = [nav('i-home', 'Home', 'home'), nav('i-other', 'Other', 'other')];

async function mount(api = fakeApi()) {
  const registry = createRegistry();
  registry.register(rowsBlock);
  app = await mountApp(config(pages, navigation), '/p/other', {
    api: api.api,
    registry,
    children: (
      <RuntimeShell
        user={{ name: 'Ada' }}
        toggleLabel="Toggle"
        sidebarTitle="Sidebar"
        sidebarDescription="Mobile sidebar"
        closeLabel="Close"
      >
        <PageView />
      </RuntimeShell>
    ),
  });
  return api;
}

const link = (href: string) => document.querySelector(`[data-slot="sidebar"] a[href="${href}"]`);

describe('prefetch of a page from its navigation item', () => {
  it('loads the block chunk and reads the declared data when the link is hovered', async () => {
    const api = await mount();
    expect(h1()).toBe('Other');
    expect(component).not.toHaveBeenCalled();
    expect(api.list).not.toHaveBeenCalled();

    await act(async () => {
      link('/p/home')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    });
    await settle();
    expect(component).toHaveBeenCalled();
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api.get).toHaveBeenCalledTimes(1);

    // A second hover finds fresh answers and asks for nothing again.
    await act(async () => {
      link('/p/home')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    });
    await settle();
    expect(api.list).toHaveBeenCalledTimes(1);

    // The click shows the page from the cache: the block's own read starts from the same key.
    await act(async () => (link('/p/home') as HTMLElement).click());
    await settle();
    expect(h1()).toBe('Home');
    expect(document.body.textContent).toContain('rows block');
  });

  it('does not ask again at every hover for what the server refused', async () => {
    const api = await mount();
    api.list.mockRejectedValue(new FakeApiError('FORBIDDEN'));
    for (let hover = 0; hover < 3; hover += 1) {
      await act(async () => {
        link('/p/home')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      });
      await settle();
    }
    expect(api.list).toHaveBeenCalledTimes(1);
    // Not for ever: the server may answer now.
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now + 11_000);
    try {
      await act(async () => {
        link('/p/home')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      });
      await settle();
    } finally {
      clock.mockRestore();
    }
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it('starts what is read beside records where a pointer can hover, not for a finger on the menu', async () => {
    const api = await mount();
    ahead.mockClear();
    const over = () =>
      act(async () => {
        link('/p/home')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      });
    // A finger that scrolls the menu crosses its links as well.
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(hover: none)' }));
    await over();
    await settle();
    vi.unstubAllGlobals();
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(ahead).not.toHaveBeenCalled();
    await over();
    await settle();
    expect(ahead).toHaveBeenCalledTimes(1);
  });

  it('also runs on focus', async () => {
    const api = await mount();
    await act(async () => {
      link('/p/home')?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      (link('/p/home') as HTMLElement).focus();
    });
    await settle();
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it('does nothing for a block that is not visible', async () => {
    const api = await mount();
    await act(async () => {
      link('/p/other')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    });
    await settle();
    expect(api.list).not.toHaveBeenCalled();
  });
});

// The standard list block on a page whose stored sort names a field the record type does not have
// (the CRM template's Notes page sorts by `created_at`; the system field is `createdAt`).
describe('prefetch of a page with a list whose stored sort names an unknown field', () => {
  const TYPE = '0190a2c4-0000-7000-8000-000000000001';
  const TITLE = '0190a2c4-0000-7000-8000-000000000011';
  const noteType = {
    id: TYPE,
    key: 'x_note',
    name: { en: 'Note' },
    pluralName: { en: 'Notes' },
    storage: 'json',
    labelFieldId: TITLE,
    fields: [
      {
        id: TITLE,
        key: 'x_title',
        typeId: TYPE,
        type: 'text',
        name: { en: 'Title' },
        order: 10,
        readonly: false,
      },
    ],
    access: {
      read: { allow: true },
      create: { allow: false },
      update: { allow: false },
      delete: { allow: false },
    },
  } as unknown as ResolvedRecordType;
  const noteRow = (n: number) => ({ ...row(`n${n}`, { [TITLE]: `Note ${n}` }), typeId: TYPE });
  const list = (sort: unknown[]) =>
    node('list', { typeId: TYPE, columns: [{ field: TITLE }], sort, pageSize: 25 });

  async function mountNotes(sort: unknown[]) {
    const api = fakeApi([noteRow(1), noteRow(2)]);
    const registry = createRegistry();
    registerStandardBlocks(registry);
    registry.register(rowsBlock);
    const cfg = {
      ...config(
        [page('notes', 'Notes', list(sort)), page('other', 'Other', node('rows'))],
        [nav('i-notes', 'Notes', 'notes'), nav('i-other', 'Other', 'other')],
      ),
      recordTypes: [noteType],
    };
    app = await mountApp(cfg, '/p/other', {
      api: api.api,
      registry,
      children: (
        <RuntimeShell
          user={{ name: 'Ada' }}
          toggleLabel="Toggle"
          sidebarTitle="Sidebar"
          sidebarDescription="Mobile sidebar"
          closeLabel="Close"
        >
          <PageView />
        </RuntimeShell>
      ),
    });
    api.list.mockClear();
    return api;
  }

  const hover = async () => {
    await act(async () => {
      link('/p/notes')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    });
    await settle();
  };

  it('reads the list with the sort the list block asks with, so the click shows it from the cache', async () => {
    const api = await mountNotes([
      { field: 'created_at', dir: 'desc' },
      { field: TITLE, dir: 'asc' },
    ]);
    await hover();
    const asked = { typeId: TYPE, sort: [{ field: TITLE, dir: 'asc' }], limit: 25 };
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api.list.mock.calls[0]?.[0]).toEqual(asked);

    // From here on the server does not answer: what the page shows comes from the hover's read.
    api.list.mockImplementation(() => new Promise(() => {}));
    await act(async () => (link('/p/notes') as HTMLElement).click());
    for (let i = 0; i < 50 && !document.querySelector('[data-slot="list-block"] tbody tr'); i++) {
      await settle();
    }
    expect(h1()).toBe('Notes');
    expect(document.querySelectorAll('[data-slot="list-block"] tbody tr')).toHaveLength(2);
    // The block reads under the key the hover warmed: whatever it asks again is the same query.
    for (const call of api.list.mock.calls) expect(call[0]).toEqual(asked);
  });

  it('leaves a sort on fields the type has as it is', async () => {
    const api = await mountNotes([{ field: 'createdAt', dir: 'desc' }]);
    await hover();
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api.list.mock.calls[0]?.[0]).toEqual({
      typeId: TYPE,
      sort: [{ field: 'createdAt', dir: 'desc' }],
      limit: 25,
    });
  });
});
