// A workspace on a template with one data source, for the tests of the data source editor: the
// draft is kept in memory and changed with the real `applyOps`, its issues are those of
// `stackIssues`, as on the server.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import {
  applyOps,
  type ConfigDoc,
  type ConfigLayer,
  type ConfigObject,
  type DataSourceBody,
  type DraftOp,
  effectiveConfig,
  type Grants,
  stackIssues,
} from '@erp/config';
import { act } from 'react';
import { vi } from 'vitest';
import {
  allGrants,
  Builder,
  type BuilderApi,
  type BuilderProps,
  type DraftSource,
  type DraftState,
} from '../../src/index.tsx';
import { byLabel, click, mount, setValue } from '../forms/helpers.tsx';
import { settle } from '../schema-editor/helpers.tsx';

export const id = (n: number) => `0190f500-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(9);
export const RATES = id(50);
export const ORDERS = id(51);
export const ADMIN = id(40);
export const SALES = id(41);
export const FEATURES = ['core', 'builder', 'datasources.core', 'connectors.core'];

export const ratesBody: DataSourceBody = {
  name: { en: 'Rates' },
  kind: 'connector',
  connectionKey: 'bank',
  operation: 'request',
  input: { method: 'GET', path: '/rates' },
  params: [],
  rows: { format: 'json', pointer: '/rates' },
  columns: [{ key: 'code', name: { en: 'Code' }, type: 'text', from: '/code' }],
};
/** Own members in an order and with values the form would not write itself. */
export const ordersBody: DataSourceBody = {
  kind: 'connector',
  name: { en: 'Orders', de: 'Bestellungen' },
  roles: [SALES],
  connectionKey: 'shop',
  operation: 'request',
  input: {
    path: ' /orders/{{param:customer}}',
    method: 'GET',
    trace: { on: true },
    headers: { accept: 'application/json' },
  },
  params: [
    { required: true, name: 'customer', type: 'text' },
    { name: 'year', type: 'number', required: false },
  ],
  rows: { format: 'json', pointer: '/data/items' },
  cacheSeconds: 120,
  columns: [
    { key: 'number', name: { en: 'Number' }, type: 'text', from: '/number' },
    { key: 'placed', name: { en: 'Placed' }, type: 'datetime', from: '/at' },
  ],
};

const role = (roleId: string, key: string, name: string): ConfigObject => ({
  id: roleId,
  kind: 'role',
  key,
  rev: 1,
  body: { name: { en: name }, grants: {}, rules: {} },
});
export const object = (
  objectId: string,
  kind: 'data_source' | 'page',
  key: string,
  body: unknown,
): ConfigObject => ({ id: objectId, kind, key, rev: 1, body }) as ConfigObject;

const layer: ConfigLayer = {
  templateId: TEMPLATE,
  version: 1,
  doc: {
    schemaVersion: 1,
    objects: [
      role(ADMIN, 'admin', 'Admin'),
      role(SALES, 'sales', 'Sales'),
      object(RATES, 'data_source', 'rates', ratesBody),
    ],
  },
};

export interface SourceOptions {
  own?: ConfigObject[];
  layers?: ConfigLayer[];
  grants?: Grants;
}

export function draftSource({ own = [], layers = [layer], grants = allGrants() }: SourceOptions) {
  const base: ConfigDoc = { schemaVersion: 1, objects: own };
  const issuesOf = (doc: ConfigDoc) => stackIssues({ layers, doc });
  let state: DraftState = {
    open: false,
    baseVersion: 1,
    rev: 0,
    doc: base,
    layers,
    issues: issuesOf(base),
    grants,
  };
  const calls: DraftOp[][] = [];
  const source = {
    calls,
    refusal: null as unknown,
    state: () => state,
    load: vi.fn(async () => structuredClone(state)),
    async apply(now: DraftState, ops: DraftOp[]) {
      if (now.rev !== state.rev) throw new Error('stale rev');
      if (source.refusal) throw source.refusal;
      calls.push(ops);
      const doc = applyOps({ owner: 'tenant', layers, base, doc: state.doc }, ops);
      state = { ...state, open: true, rev: state.rev + 1, doc, issues: issuesOf(doc) };
      return structuredClone(state);
    },
    discard: vi.fn(async () => {
      state = { ...state, open: false, rev: state.rev + 1, doc: base, issues: issuesOf(base) };
      return structuredClone(state);
    }),
    publish: vi.fn(async () => undefined),
    /** The data source as the draft resolves it now. */
    live(objectId: string) {
      const { objects } = effectiveConfig({ layers, doc: state.doc });
      return objects.find((o) => o.id === objectId);
    },
  };
  return source satisfies DraftSource;
}

const field = (name: string, type: string, more: object = {}) => ({
  name,
  type,
  labelKey: `connectors:http.operations.request.${name}`,
  ...more,
});
/** As `connections.types` answers for the HTTP connector and one without rows. */
export const types = [
  {
    key: 'http',
    nameKey: 'connectors:http.name',
    enabled: true,
    hosts: { fromSetting: 'baseUrl' },
    settings: [],
    secrets: [],
    operations: [
      {
        key: 'request',
        labelKey: 'connectors:http.operations.request.label',
        input: [
          field('method', 'choice', { required: true, options: ['GET', 'POST'] }),
          field('path', 'text', { max: 2048 }),
          field('query', 'json'),
          field('headers', 'json'),
        ],
        output: 'declared',
      },
      {
        key: 'ping',
        labelKey: 'connectors:slack.operations.post_message.label',
        input: [],
        output: [],
      },
    ],
  },
  {
    key: 'slack',
    nameKey: 'connectors:slack.name',
    enabled: false,
    hosts: { fixed: [] },
    settings: [],
    secrets: [],
    operations: [],
  },
];
const connection = (key: string, name: string, connector = 'http', status = 'active') => ({
  id: key,
  key,
  name,
  connector,
  status,
});
export const items = [
  connection('shop', 'Web shop'),
  connection('bank', 'The bank', 'http', 'disabled'),
  connection('chat', 'Chat', 'slack'),
];

export function connectionsClient() {
  return {
    list: vi.fn(async (): Promise<{ items: unknown[] }> => ({ items })),
    types: vi.fn(async (): Promise<{ types: unknown[] }> => ({ types })),
  };
}

const registry = createRegistry();
registerStandardBlocks(registry);

export interface OpenOptions extends SourceOptions {
  features?: string[];
  /** Null: a host without a connections client. */
  connections?: ReturnType<typeof connectionsClient> | null;
  section?: string;
  /** The preview client, for "Try it". */
  previewApi?: unknown;
}

export async function openBuilder(options: OpenOptions = {}) {
  const { features = FEATURES, connections = connectionsClient(), section, previewApi } = options;
  const source = draftSource(options);
  const view = mount();
  const api = {
    me: { get: vi.fn(async () => ({ features })) },
    builder: {},
    ...(connections ? { connections } : {}),
  };
  await view.render(
    <Builder
      api={api as unknown as BuilderApi}
      registry={registry}
      source={source}
      previewApi={previewApi as BuilderProps['previewApi']}
    />,
  );
  await settle();
  const { host } = view;
  const tab = (name: string) =>
    [...host.querySelectorAll<HTMLElement>('nav[aria-label="Sections"] button')].find(
      (b) => b.textContent === name,
    );
  if (section !== '') {
    await click(tab(section ?? 'Data sources'));
    await settle();
  }
  return { view, host, source, connections, tab };
}
export type Opened = Awaited<ReturnType<typeof openBuilder>>;

/** The first button with this text or this name, in the page or a dialog over it. */
export const press = (name: string, root: ParentNode = document): HTMLElement | undefined =>
  [...root.querySelectorAll<HTMLElement>('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  );
export const pressed = async (name: string, root?: ParentNode) => {
  await click(press(name, root));
  await settle();
};
export const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
export const form = (host: ParentNode) =>
  host.querySelector('[data-slot="data-source-form"]') as HTMLElement;
export const card = (host: ParentNode, key: string) =>
  host.querySelector(`[data-slot="data-source-card"][data-source-key="${key}"]`) as HTMLElement;

/** The element that holds the control and the mistakes of a place of the body. */
export const place = (host: ParentNode, name: string, n = 0): HTMLElement => {
  const found = [...host.querySelectorAll<HTMLElement>('[data-place],[data-input]')].filter((p) =>
    p.dataset.input !== undefined
      ? `input.${p.dataset.input}` === name
      : p.dataset.place?.replace(/^(params|columns)\.[^.]+\./, '$1.') === name,
  )[n];
  if (!found) throw new Error(`no place ${name} ${n}`);
  return found;
};
export const control = (host: ParentNode, name: string, n = 0) =>
  place(host, name, n).querySelector('input, select, textarea') as HTMLInputElement;
export const mistake = (host: ParentNode, name: string, n = 0): string =>
  place(host, name, n).querySelector('[data-slot="field-errors"]')?.textContent ?? '';

/** Fills a control as a person does: into it, typing, and out again. */
export async function fill(el: HTMLElement, value: string): Promise<void> {
  await act(async () => el.focus());
  await setValue(el, value);
  await act(async () => el.blur());
}
export { byLabel };
