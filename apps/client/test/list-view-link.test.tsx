// A list with a saved view under the real runtime and the real oRPC client of `src/api.ts`; only the
// link is a fake, so what is seen is what the client would send: with the view its filter and sort,
// and without the view (QU05.42) no `records.*` call.
import { readFileSync } from 'node:fs';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
  useBlockRuntime,
} from '@erp/blocks';
import type { ResolvedView } from '@erp/config';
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
  answer: (_path: string): unknown => undefined,
}));
vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    async call(path: readonly string[], input: unknown) {
      const name = path.join('.');
      fake.calls.push({ path: name, input });
      return fake.answer(name);
    }
  },
}));

const TYPE = '0190a2c4-0000-7000-8000-000000000001';
const TITLE = '0190a2c4-0000-7000-8000-000000000011';
const VIEW = '0190a2c4-0000-7000-8000-0000000000c1';
const ID = '0190a2c4-0000-7000-8000-000000000101';
const at = '2030-01-01T00:00:00.000Z';

const type = {
  id: TYPE,
  key: 'x_item',
  name: { en: 'Item' },
  pluralName: { en: 'Items' },
  storage: 'json',
  labelFieldId: TITLE,
  fields: [
    { id: TITLE, key: 'title', typeId: TYPE, type: 'text', name: { en: 'Title' }, order: 1 },
  ],
  access: {
    read: { allow: true },
    create: { allow: false },
    update: { allow: false },
    delete: { allow: false },
  },
};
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
const filter: ResolvedView['filter'] = {
  v: 1,
  root: { op: 'eq', left: { field: TITLE }, right: { value: 'One' } },
};
const view: ResolvedView = {
  id: VIEW,
  key: 'ones',
  name: { en: 'Ones' },
  typeId: TYPE,
  filter,
  sort: [{ field: TITLE, dir: 'desc' }],
  columns: [TITLE],
};
const answers: Record<string, unknown> = {
  'me.get': {
    user: { id: 'u1', email: 'a@b.c', name: 'A' },
    tenant: { id: 't1', name: 'T', subdomain: 't' },
    roles: [],
    grants: {},
    features: ['core', 'views.core'],
    permissionsVersion: 1,
    configVersion: 1,
    billingAlert: null,
    locked: false,
    support: null,
  },
  'formulas.plans': { types: {} },
  'records.list': { rows: [row], nextCursor: null },
};
fake.answer = (path) => {
  if (path in answers) return answers[path];
  throw new ORPCError('NOT_FOUND');
};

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

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
  fake.calls.length = 0;
});

/** Draws the list for a reader who is given `views`, until it shows `selector`. */
async function draw(views: readonly ResolvedView[], selector: string): Promise<HTMLElement> {
  const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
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
  const node = { id: ID, type: 'list', v: 2, settings: { typeId: TYPE, viewId: VIEW } };
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <RuntimeDataProvider
          api={api}
          queryClient={createRuntimeQueryClient()}
          views={views}
          fallback={null}
        >
          <WithScope>
            <BlockBoundary registry={registry} node={node as never} emit={() => {}} />
          </WithScope>
        </RuntimeDataProvider>
      </I18nextProvider>,
    );
  });
  for (let i = 0; i < 100 && !host.querySelector(selector); i++) {
    await act(async () => void (await new Promise((r) => setTimeout(r, 5))));
  }
  return host;
}
const recordCalls = () => fake.calls.filter((c) => c.path.startsWith('records.'));

describe('a list with a saved view over the oRPC client', () => {
  it('sends the filter and sort of the view, and shows its rows', async () => {
    const host = await draw([view], 'tbody tr');
    expect(host.querySelector('tbody')?.textContent).toContain('One');
    const lists = recordCalls();
    expect(lists.length).toBeGreaterThan(0);
    for (const { path, input } of lists) {
      expect(path).toBe('records.list');
      expect(input).toEqual({ typeId: TYPE, filter, sort: view.sort, limit: 25 });
    }
  });

  it('sends no records call when the reader is not given the view (QU05.42)', async () => {
    const host = await draw([], '[data-view-state="unavailable"]');
    expect(host.textContent).toBe('This view is not available to you');
    expect(fake.calls.map((c) => c.path)).toContain('me.get');
    expect(recordCalls()).toEqual([]);
  });
});
