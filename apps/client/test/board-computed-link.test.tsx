// A board of calculated values under the real runtime and the real oRPC client of `src/api.ts`;
// only the link is a fake, so a call the client would not send is seen. The sum is of a field
// that is being calculated: the columns say so, ask again, and then show the sums. And a card that
// is moved shows the value computed after the move, or its old one when the move is refused.
import { readFileSync } from 'node:fs';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
  useAction,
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
const STATUS = '0190a2c4-0000-7000-8000-000000000014';
const AGE = '0190a2c4-0000-7000-8000-000000000021';
const COST = '0190a2c4-0000-7000-8000-000000000025';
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
      id: STATUS,
      key: 'status',
      typeId: TYPE,
      type: 'choice',
      name: { en: 'Status' },
      order: 2,
      options: [
        { id: 'open', label: { en: 'Open' } },
        { id: 'closed', label: { en: 'Closed' } },
      ],
    },
    {
      id: AGE,
      key: 'age',
      typeId: TYPE,
      type: 'number',
      name: { en: 'Age' },
      order: 3,
      computed: { formula: '1' },
    },
    {
      id: COST,
      key: 'cost',
      typeId: TYPE,
      type: 'money',
      name: { en: 'Cost' },
      order: 4,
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
  values: { [TITLE]: 'One', [STATUS]: 'open' },
};

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
  await unmount?.();
  unmount = undefined;
  vi.useRealTimers();
  fake.calls.length = 0;
});

const ME = {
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
const PLANS = {
  types: {
    [TYPE]: {
      computed: { [AGE]: { plan: {}, mode: 'read' }, [COST]: { plan: {}, mode: 'job' } },
      defaults: {},
      showWhen: {},
      rules: [],
    },
  },
};

/** The move of a card, as the board's drop makes it. */
let move: (() => Promise<unknown>) | undefined;
function Mover() {
  const { updateRecord } = useAction();
  move = () => updateRecord(TYPE, ID, 1, { [STATUS]: 'closed' });
  return null;
}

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

async function showBoard(): Promise<HTMLElement> {
  const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
  const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
  vi.useFakeTimers();
  const registry = createRegistry();
  registerStandardBlocks(registry);
  await registry.get('board')?.component();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  unmount = async () => {
    await act(async () => root.unmount());
    host.remove();
  };
  const node = {
    id: ID,
    type: 'board',
    v: 1,
    settings: {
      typeId: TYPE,
      columnFieldId: STATUS,
      titleFieldId: TITLE,
      cardFieldIds: [AGE],
      sumFieldId: COST,
      pageSize: 10,
    },
  };
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <RuntimeDataProvider api={api} queryClient={createRuntimeQueryClient()} fallback={null}>
          <WithScope>
            <BlockBoundary registry={registry} node={node as never} emit={() => {}} />
            <Mover />
          </WithScope>
        </RuntimeDataProvider>
      </I18nextProvider>,
    );
  });
  for (let i = 0; i < 10; i++) await tick(1);
  return host;
}

describe('a board of calculated values over the oRPC client', () => {
  it('shows computed cards and waits for a sum of a field that is being calculated', async () => {
    let ready = false;
    fake.answer = (path) => {
      switch (path) {
        case 'me.get':
          return ME;
        case 'formulas.plans':
          return PLANS;
        case 'records.list':
          return { rows: [row], nextCursor: null };
        case 'records.computed':
          return { [ID]: { [AGE]: { value: 42, partial: true } } };
        case 'records.totals':
          if (!ready) {
            throw new ORPCError('VALIDATION', {
              data: { issues: [{ path: 'measures.0.field', code: 'field_not_ready' }] },
            });
          }
          return {
            groups: [{ key: 'open', values: [[{ currency: 'EUR', amount: 4300 }]] }],
            truncated: false,
          };
        default:
          throw new ORPCError('NOT_FOUND');
      }
    };
    const host = await showBoard();
    const total = () => host.querySelector('[data-slot="board-column-total"]')?.textContent;
    expect(total()).toBe('Being calculated');
    expect(host.querySelector(`[data-field-id="${AGE}"]`)?.textContent).toBe(
      'Age42*Based only on the records you may see',
    );
    expect(fake.calls.find((c) => c.path === 'records.computed')?.input).toEqual({
      typeId: TYPE,
      ids: [ID],
    });
    const asked = () => fake.calls.filter((c) => c.path === 'records.totals').length;
    // Two columns, one read.
    const before = asked();
    expect(before).toBe(1);

    ready = true;
    await tick(5_000);
    for (let i = 0; i < 10; i++) await tick(1);
    expect(asked()).toBe(before + 1);
    expect(total()).toBe('€43.00');
  });

  it('shows a moved card with the value computed after the move, a refused one as before', async () => {
    let held = row;
    let refuse = true;
    fake.answer = (path) => {
      switch (path) {
        case 'me.get':
          return ME;
        case 'formulas.plans':
          return PLANS;
        case 'records.list':
          return { rows: [held], nextCursor: null };
        case 'records.computed':
          return { [ID]: { [AGE]: { value: held.version === 1 ? 42 : 7, partial: false } } };
        case 'records.totals':
          return {
            groups: [
              {
                key: held.version === 1 ? 'open' : 'closed',
                values: [[{ currency: 'EUR', amount: 4300 }]],
              },
            ],
            truncated: false,
          };
        case 'records.update':
          if (refuse) throw new ORPCError('FORBIDDEN');
          held = { ...row, version: 2, values: { ...row.values, [STATUS]: 'closed' } };
          return held;
        default:
          throw new ORPCError('NOT_FOUND');
      }
    };
    const host = await showBoard();
    const column = (id: string) => host.querySelector(`[data-column-id="${id}"]`);
    const shown = (id: string) => [
      column(id)?.querySelector(`[data-field-id="${AGE}"]`)?.textContent,
      column(id)?.querySelector('[data-slot="board-column-total"]')?.textContent,
    ];
    const settle = async () => {
      for (let i = 0; i < 10; i++) await tick(1);
    };
    expect([shown('open'), shown('closed')]).toEqual([
      ['Age42', '€43.00'],
      [undefined, '—'],
    ]);
    const refused = await act(async () => move?.().catch((e: { code: string }) => e.code));
    await settle();
    expect(refused).toBe('FORBIDDEN');
    expect([shown('open'), shown('closed')]).toEqual([
      ['Age42', '€43.00'],
      [undefined, '—'],
    ]);
    refuse = false;
    await act(async () => void (await move?.()));
    await settle();
    expect([shown('open'), shown('closed')]).toEqual([
      [undefined, '—'],
      ['Age7', '€43.00'],
    ]);
  });
});
