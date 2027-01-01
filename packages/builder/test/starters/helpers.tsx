// A tenant with two record types for the tests of "New page" and of the inner print blocks: a
// memory source that applies the operations with the real `applyOps`.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import {
  applyOps,
  type BlockNode,
  type ConfigDoc,
  type ConfigLayer,
  type ConfigObject,
  type DraftOp,
  effectiveConfig,
  type PageBody,
} from '@erp/config';
import { act } from 'react';
import { vi } from 'vitest';
import {
  allGrants,
  Builder,
  type BuilderApi,
  type DraftSource,
  type DraftState,
} from '../../src/index.tsx';
import { click, type Mounted, mount } from '../forms/helpers.tsx';

export const id = (n: number) => `0190f400-0000-7000-8000-${String(n).padStart(12, '0')}`;
export const DEAL = id(10);
/** A record type without any field. */
export const EMPTY_TYPE = id(11);
/** Seven fields, in this order. */
export const FIELDS = [1, 2, 3, 4, 5, 6, 7].map((n) => id(20 + n));
export const AMOUNT = FIELDS[1] as string;

const field = (fieldId: string, n: number): ConfigObject =>
  ({
    id: fieldId,
    kind: 'field',
    key: n === 2 ? 'amount' : `f${n}`,
    rev: 1,
    body: {
      typeId: DEAL,
      type: n === 2 ? 'money' : 'text',
      name: { en: n === 2 ? 'Amount' : `Field ${n}` },
      order: n,
    },
  }) as ConfigObject;

export const recordType = (typeId: string, key: string, name: string): ConfigObject =>
  ({
    id: typeId,
    kind: 'record_type',
    key,
    rev: 1,
    body: { name: { en: name }, pluralName: { en: `${name}s` }, storage: 'json' },
  }) as ConfigObject;

export const pageObject = (pageId: string, key: string, body: PageBody): ConfigObject =>
  ({ id: pageId, kind: 'page', key, rev: 1, body }) as ConfigObject;

export const home: PageBody = {
  title: { en: 'Home' },
  params: [],
  vars: [],
  root: { id: id(900), type: 'text', v: 1, settings: { text: { en: 'Hello' } } },
};

export const emailPage = (body: BlockNode[] = []): PageBody => ({
  title: { en: 'Mail' },
  params: [{ name: 'id', type: 'id', required: true }],
  vars: [],
  feature: 'print.emails',
  root: {
    id: id(910),
    type: 'email.document',
    v: 1,
    settings: { typeId: DEAL, subject: { en: 'About a deal' } },
    slots: { body },
  },
});

export const objects = (): ConfigObject[] => [
  recordType(DEAL, 'deal', 'Deal'),
  recordType(EMPTY_TYPE, 'empty', 'Empty'),
  ...FIELDS.map((f, i) => field(f, i + 1)),
  pageObject(id(30), 'home', home),
];

export function memorySource(extra: ConfigObject[] = [], keyPrefix?: string) {
  const layer: ConfigLayer = {
    templateId: id(9),
    version: 1,
    doc: { schemaVersion: 1, objects: [...objects(), ...extra] } satisfies ConfigDoc,
  };
  let state: DraftState = {
    open: false,
    baseVersion: 1,
    rev: 0,
    doc: { schemaVersion: 1, objects: [] },
    layers: [layer],
    issues: [],
    grants: allGrants(),
  };
  const calls: DraftOp[][] = [];
  const source: DraftSource & {
    calls: DraftOp[][];
    live(): ReturnType<typeof effectiveConfig>['objects'];
    refuse: Error | null;
  } = {
    ...(keyPrefix === undefined ? {} : { keyPrefix }),
    calls,
    refuse: null,
    live: () => effectiveConfig({ layers: [layer], doc: state.doc }).objects,
    load: async () => structuredClone(state),
    async apply(now, ops) {
      if (source.refuse) throw source.refuse;
      if (now.rev !== state.rev) throw new Error('stale rev');
      calls.push(structuredClone(ops));
      const doc = applyOps(
        {
          owner: 'tenant',
          layers: [layer],
          base: { schemaVersion: 1, objects: [] },
          doc: state.doc,
        },
        ops,
      );
      state = { ...state, open: true, rev: state.rev + 1, doc };
      return structuredClone(state);
    },
    discard: async () => structuredClone(state),
    publish: async () => {},
  };
  return source;
}

export const registry = createRegistry();
registerStandardBlocks(registry);

export const api = (features: readonly string[]) =>
  ({ me: { get: vi.fn(async () => ({ features })) }, builder: {} }) as unknown as BuilderApi;

export const settle = (ms = 30) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

export async function openBuilder(
  features: readonly string[],
  source = memorySource(),
): Promise<{ view: Mounted; host: HTMLElement; source: ReturnType<typeof memorySource> }> {
  const view = mount();
  await view.render(<Builder api={api(features)} registry={registry} source={source} />);
  await settle();
  return { view, host: view.host, source };
}

export async function selectPage(host: HTMLElement, title: string): Promise<void> {
  await click(
    [...host.querySelectorAll('[data-slot="page-list"] li button')].find(
      (b) => b.textContent === title,
    ),
  );
  await settle();
}

/** The catalog is the test's: a control named by its text. */
export const byText = (root: ParentNode, selector: string, text: string) =>
  [...root.querySelectorAll<HTMLElement>(selector)].find((el) => el.textContent === text);

export async function waitFor(check: () => boolean): Promise<void> {
  for (let i = 0; i < 80 && !check(); i++) await settle(50);
  if (!check()) throw new Error(`waitFor: never true: ${check}`);
}
