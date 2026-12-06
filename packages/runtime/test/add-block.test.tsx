// A block type added from outside: defined here, registered, and drawn by the runtime on a page
// with data from `useRecords`. It imports only the public entries of `@erp/blocks` and
// `@erp/runtime`; passing with no edit to `runtime`, `config` or `records` is the proof that a
// new block type needs no change there (R40).
import {
  type BlockProps,
  createRegistry,
  defineBlock,
  registerStandardBlocks,
  useRecords,
} from '@erp/blocks';
import { AppRuntime, type RuntimeApi } from '@erp/runtime';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settings = z.object({ typeId: z.string(), heading: z.string() });
type Settings = z.infer<typeof settings>;

function TitleList({ settings: s }: BlockProps<Settings>) {
  const records = useRecords({ typeId: s.typeId, sort: [{ field: 'title', dir: 'asc' }] });
  return (
    <section data-testid="title-list">
      <h2>{s.heading}</h2>
      <ul>
        {records.rows.map((r) => (
          <li key={r.id}>{String(r.values.title ?? '')}</li>
        ))}
      </ul>
    </section>
  );
}

const titleList = defineBlock<Settings>({
  type: 'acme.titleList',
  version: 1,
  feature: 'core',
  settings,
  migrate: (s) => settings.parse(s),
  data: (s) => [{ source: 'records', kind: 'list', typeId: s.typeId }],
  component: async () => ({ default: TitleList }),
});

const row = (id: string, title: string) => ({
  id,
  typeId: 'task',
  ownerId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  createdBy: 'u1',
  updatedAt: '2026-01-01T00:00:00.000Z',
  updatedBy: 'u1',
  version: 1,
  values: { title },
});

it('renders a block type defined outside the runtime with data from useRecords', async () => {
  const list = vi.fn(async () => ({
    rows: [row('a', 'Alpha'), row('b', 'Beta')],
    nextCursor: null,
  }));
  const api = {
    me: {
      get: async () => ({
        user: { id: 'u1', email: 'a@b.c', name: 'A' },
        tenant: { id: 't1', name: 'T', subdomain: 't' },
        roles: [],
        grants: {},
        features: ['core'],
        permissionsVersion: 1,
        configVersion: 1,
        billingAlert: null,
        locked: false,
        support: null,
      }),
    },
    records: { list },
  } as unknown as RuntimeApi;

  const registry = createRegistry();
  registerStandardBlocks(registry);
  registry.register(titleList);

  const config = {
    recordTypes: [],
    navigation: [
      { id: 'nav', key: 'tasks', label: { en: 'Tasks' }, pageId: 'tasks', children: [] },
    ],
    pages: [
      {
        id: 'tasks',
        key: 'tasks',
        title: { en: 'Tasks' },
        params: [],
        vars: [],
        root: {
          id: 'n1',
          type: 'acme.titleList',
          v: 1,
          settings: { typeId: 'task', heading: 'All tasks' },
        },
      },
    ],
    roles: [],
    heldRoleIds: [],
    grants: {},
  } as unknown as Parameters<typeof AppRuntime>[0]['config'];

  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(
      <AppRuntime
        config={config}
        registry={registry}
        api={api}
        location="/p/tasks"
        navigate={() => {}}
      />,
    );
  });
  for (let i = 0; i < 8; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }

  expect(host.querySelector('h1')?.textContent).toBe('Tasks');
  const block = host.querySelector('[data-testid="title-list"]');
  expect(block?.querySelector('h2')?.textContent).toBe('All tasks');
  expect([...(block?.querySelectorAll('li') ?? [])].map((li) => li.textContent)).toEqual([
    'Alpha',
    'Beta',
  ]);
  expect(list).toHaveBeenCalledWith({ typeId: 'task', sort: [{ field: 'title', dir: 'asc' }] });

  await act(async () => root.unmount());
  host.remove();
});
