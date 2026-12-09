// A tenant on a template for the navigation and data editor tests: a memory source that applies
// the operations with the real `applyOps`, as the draft store of the server does.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import {
  applyOps,
  type ConfigDoc,
  type ConfigLayer,
  type DraftOp,
  effectiveConfig,
  type Grants,
  type LiveObject,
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
import { mount } from '../forms/helpers.tsx';

export const id = (n: number) => `0190f300-0000-7000-8000-${String(n).padStart(12, '0')}`;
export const TEMPLATE = id(9);
export const COMPANY = id(10);
export const NAME_FIELD = id(11);
export const HOME_PAGE = id(20);
export const COMPANIES_PAGE = id(21);
export const NAV_HOME = id(30);
export const NAV_SALES = id(31);
export const NAV_COMPANIES = id(32);
export const ADMIN = id(40);
export const SALES = id(41);

const text = (en: string) => ({ en });
const page = (title: string) => ({
  title: text(title),
  params: [],
  vars: [],
  root: { id: id(900 + title.length), type: 'text', v: 1, settings: { text: text(title) } },
});

export const layer: ConfigLayer = {
  templateId: TEMPLATE,
  version: 1,
  doc: {
    schemaVersion: 1,
    objects: [
      {
        id: COMPANY,
        kind: 'record_type',
        key: 'company',
        rev: 1,
        body: {
          name: text('Company'),
          pluralName: text('Companies'),
          storage: 'json',
          labelFieldId: NAME_FIELD,
        },
      },
      {
        id: NAME_FIELD,
        kind: 'field',
        key: 'name',
        rev: 1,
        body: { typeId: COMPANY, type: 'text', name: text('Name'), order: 10, required: true },
      },
      { id: HOME_PAGE, kind: 'page', key: 'home', rev: 1, body: page('Home') },
      { id: COMPANIES_PAGE, kind: 'page', key: 'companies', rev: 1, body: page('Companies list') },
      {
        id: NAV_HOME,
        kind: 'nav_item',
        key: 'nav_home',
        rev: 1,
        body: { label: text('Home'), order: 10, pageId: HOME_PAGE },
      },
      {
        id: NAV_SALES,
        kind: 'nav_item',
        key: 'nav_sales',
        rev: 1,
        body: { label: text('Sales'), order: 20 },
      },
      {
        id: NAV_COMPANIES,
        kind: 'nav_item',
        key: 'nav_companies',
        rev: 1,
        body: { label: text('Companies'), order: 10, parentId: NAV_SALES, pageId: COMPANIES_PAGE },
      },
      {
        id: ADMIN,
        kind: 'role',
        key: 'admin',
        rev: 1,
        body: {
          name: text('Admin'),
          grants: { customize: true },
          rules: { [COMPANY]: { read: { allow: true } } },
        },
      },
      {
        id: SALES,
        kind: 'role',
        key: 'sales',
        rev: 1,
        body: { name: text('Sales'), grants: {}, rules: {} },
      },
    ],
  } satisfies ConfigDoc,
};

/** A draft kept in memory; `grants`: the user's (default every key). */
export function memorySource(grants: Grants = allGrants()) {
  let state: DraftState = {
    open: false,
    baseVersion: 1,
    rev: 0,
    doc: { schemaVersion: 1, objects: [] },
    layers: [layer],
    issues: [],
    grants,
  };
  const calls: DraftOp[][] = [];
  const source: DraftSource & { calls: DraftOp[][]; state(): DraftState; refuse: boolean } = {
    calls,
    refuse: false,
    state: () => state,
    load: vi.fn(async () => structuredClone(state)),
    async apply(now, ops) {
      if (now.rev !== state.rev) throw new Error('stale rev');
      if (source.refuse) throw new Error('refused');
      calls.push(ops);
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
    discard: vi.fn(async () => state),
    publish: vi.fn(async () => undefined),
  };
  return source;
}
export type Source = ReturnType<typeof memorySource>;

/** The live objects of the draft as the server would resolve them. */
export function live(source: Source): LiveObject[] {
  return effectiveConfig({ layers: [layer], doc: source.state().doc }).objects;
}

const registry = createRegistry();
registerStandardBlocks(registry);

export const settle = (ms = 20) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

export async function openSection(section: 'navigation' | 'data', source = memorySource()) {
  const view = mount();
  const api = { me: { get: vi.fn(async () => ({ features: ['core', 'builder'] })) }, builder: {} };
  await view.render(
    <Builder api={api as unknown as BuilderApi} registry={registry} source={source} />,
  );
  await settle();
  const tab = [...view.host.querySelectorAll('nav button')].find(
    (b) =>
      b.getAttribute('aria-current') !== 'page' &&
      b.textContent === (section === 'data' ? 'Data' : 'Navigation'),
  ) as HTMLElement;
  await act(async () => tab.click());
  await settle();
  return { view, host: view.host, source };
}

export const byName = (host: ParentNode, name: string) =>
  host.querySelector(`[aria-label="${name}"]`) as HTMLElement | null;
export const buttonText = (host: ParentNode, name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === name) as
    | HTMLElement
    | undefined;
