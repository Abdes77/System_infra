// A list of calculated values under the real runtime and the real oRPC client of `src/api.ts`;
// only the link is a fake, so a call the client would not send is seen. The list sorts by a field
// that is being calculated: it says so, asks again, and shows the rows with their computed values.
import { readFileSync } from 'node:fs';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
  useBlockRuntime,
} from '@erp/blocks';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { createRuntimeQueryClient, RuntimeDataProvider } from '@erp/runtime';
import { ORPCError } from '@orpc/client';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/api.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  /** Each call the link was given, by procedure path. */
  calls: [] as { path: string; input: unknown }[],
  answer: (_path: string, _input: unknown): unknown => undefined,
}));
vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    async call(path: readonly string[], input: unknown) {
      const name = path.join('.');
      fake.calls.push({ path: name, input });
      return fake.answer(name, input);
    }
  },
}));

const TYPE = '0190a2c4-0000-7000-8000-000000000001';
const TITLE = '0190a2c4-0000-7000-8000-000000000011';
const AGE = '0190a2c4-0000-7000-8000-000000000021';
const ID = '0190a2c4-0000-7000-8000-000000000101';

const type = {
  id: TYPE,
  key: 'x_item',
  name: { en: 'Item' },
  pluralName: { en: 'Items' },
  storage: 'json',
  labelFieldId: TITLE,
  fields: [
    { id: TITLE, key: 'title', typeId: TYPE, type: 'text', name: { en: 'Title' }, order: 1 },
    {
      id: AGE,
      key: 'age',
      typeId: TYPE,
      type: 'number',
      name: { en: 'Age' },
      order: 2,
      computed: { formula: '1' },
    },
  ],
  access: {
    read: { allow: true },
    create: { allow: false },
    update: { allow: false },
    delete: { allow: false },
  },
};

const at = '2030-01-01T00:00:00.000Z';
const row = {
  id: ID,
  typeId: TYPE,
  ownerId: null,
  createdAt: at,
  createdBy: 'u1',
  updatedAt: at,
  updatedBy: 'u1',
  version: 1,
  values: { [TITLE]: 'One' },
};

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
  vi.useRealTimers();
});

function WithScope({ children }: { children: React.ReactNode }) {
  const runtime = useBlockRuntime();
  const scope = {
    pageId: ID,
    scope: { user: { id: 'u1' }, now: at, page: {}, vars: {} },
    recordTypes: [type as never],
    setVariable: () => {},
  };
  return (
    <BlockRuntimeContext.Provider value={{ ...runtime, usePageScope: () => scope }}>
      {children}
    </BlockRuntimeContext.Provider>
  );
}

const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe('a list of calculated values over the oRPC client', () => {
  it('waits for a field that is being calculated, then shows the rows and computed values', async () => {
    const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
    const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
    let ready = false;
    let stored: Record<string, unknown> = {};
    let entry: unknown = { value: 42, partial: true };
    fake.answer = (path) => {
      switch (path) {
        case 'me.get':
          return {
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
          };
        case 'formulas.plans':
          return {
            types: {
              [TYPE]: {
                computed: { [AGE]: { plan: {}, mode: 'job' } },
                defaults: {},
                showWhen: {},
                rules: [],
              },
            },
          };
        case 'records.list':
          if (!ready) {
            throw new ORPCError('VALIDATION', {
              data: { issues: [{ path: 'sort.0.field', code: 'field_not_ready' }] },
            });
          }
          return { rows: [{ ...row, values: { ...row.values, ...stored } }], nextCursor: null };
        case 'records.computed':
          return { [ID]: entry ? { [AGE]: entry } : {} };
        default:
          throw new ORPCError('NOT_FOUND');
      }
    };
    vi.useFakeTimers();
    const registry = createRegistry();
    registerStandardBlocks(registry);
    await registry.get('list')?.component();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    unmount = async () => {
      await act(async () => root.unmount());
      host.remove();
    };
    const node = {
      id: ID,
      type: 'list',
      v: 1,
      settings: {
        typeId: TYPE,
        columns: [{ field: TITLE }, { field: AGE }],
        sort: [{ field: AGE, dir: 'asc' }],
        pageSize: 10,
      },
    };
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RuntimeDataProvider api={api} queryClient={createRuntimeQueryClient()} fallback={null}>
            <WithScope>
              <BlockBoundary registry={registry} node={node as never} emit={() => {}} />
            </WithScope>
          </RuntimeDataProvider>
        </I18nextProvider>,
      );
    });
    for (let i = 0; i < 10; i++) await tick(1);
    const filling = () => host.querySelector('[data-slot="list-filling"]');
    expect(filling()?.textContent).toContain('This field is being calculated.');
    const lists = () => fake.calls.filter((c) => c.path === 'records.list').length;
    expect(lists()).toBe(1);

    ready = true;
    await tick(5_000);
    for (let i = 0; i < 10; i++) await tick(1);
    expect(lists()).toBe(2);
    expect(filling()).toBeNull();
    expect(host.querySelector('tbody')?.textContent).toContain('One');
    expect(host.querySelector(`tbody td[data-column="${AGE}"]`)?.textContent).toBe(
      '42*Based only on the records you may see',
    );
    expect(fake.calls.find((c) => c.path === 'records.computed')?.input).toEqual({
      typeId: TYPE,
      ids: [ID],
    });

    // The field is calculated again: the list says so, and shows the new value as soon as it is
    // ready, without waiting for its own next read of the rows.
    entry = { value: 42, partial: false, stale: true };
    await tick(30_000);
    const cell = () => host.querySelector(`tbody td[data-column="${AGE}"]`)?.textContent;
    expect(cell()).toBe('42…Being calculated again');
    entry = null;
    stored = { [AGE]: 43 };
    await tick(5_000);
    for (let i = 0; i < 10; i++) await tick(1);
    expect(cell()).toBe('43');
  });
});
