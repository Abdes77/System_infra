// The builder by grant (design part 4, 4.6): a section shows only with its grant and the first
// shown one opens; publish, discard and rollback show only with `config.publish`; the tenant
// source reads the grants from `me.get`; the roles editor lists the seven grants.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { GRANT_KEYS, type GrantKey, type Grants } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  allGrants,
  Builder,
  type BuilderApi,
  noGrants,
  tenantSource,
  type VersionEntry,
} from '../../src/index.tsx';
import { catalog, click, type Mounted, mount } from '../forms/helpers.tsx';
import { memorySource, settle } from '../schema-editor/helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const only = (...keys: GrantKey[]): Grants => ({
  ...noGrants(),
  ...Object.fromEntries(keys.map((k) => [k, true])),
});

const versions: VersionEntry[] = [
  {
    version: 2,
    source: 'publish',
    note: null,
    createdAt: '2026-03-02T10:15:00.000Z',
    createdBy: null,
    author: null,
  },
  {
    version: 1,
    source: 'provision',
    note: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    createdBy: null,
    author: null,
  },
];

async function open(grants: Grants, more: readonly string[] = []) {
  const source = Object.assign(memorySource(grants), {
    versions: vi.fn(async () => structuredClone(versions)),
    rollback: vi.fn(async () => undefined),
  });
  view = mount();
  const features = ['core', 'builder', ...more];
  const api = { me: { get: vi.fn(async () => ({ features })) }, builder: {} };
  await view.render(
    <Builder api={api as unknown as BuilderApi} registry={registry} source={source} />,
  );
  await settle();
  const host = view.host;
  const tabs = () => [...host.querySelectorAll('nav[aria-label="Sections"] button')];
  const tabNames = () => tabs().map((b) => b.textContent);
  const current = () =>
    tabs().find((b) => b.getAttribute('aria-current') === 'page')?.textContent ?? null;
  const button = (name: string) =>
    [...host.querySelectorAll('header button')].find((b) => b.textContent === name);
  return { host, tabNames, current, button, tabs };
}

describe('sections by grant', () => {
  it('the row of sections wraps, so it does not widen the page at 390 px (QU05.38)', async () => {
    const b = await open(allGrants());
    // jsdom has no layout: e2e/a11y/formulas.spec.ts measures the page in a browser.
    expect(b.tabs()[0]?.parentElement?.className.split(' ')).toContain('flex-wrap');
  });

  it('shows pages, navigation and versions with config.edit.pages, and no publish or discard', async () => {
    const b = await open(only('config.edit.pages'));
    expect(b.tabNames()).toEqual(['Pages', 'Navigation', 'Versions']);
    expect(b.current()).toBe('Pages');
    expect(b.host.querySelector('[data-slot="schema-editor"]')).toBeNull();
    expect(b.button('Publish')).toBeUndefined();
    expect(b.button('Discard draft')).toBeUndefined();
  });

  it('opens the first shown section: data for config.edit.data, roles for config.edit.roles', async () => {
    const data = await open(only('config.edit.data'));
    expect(data.tabNames()).toEqual(['Data', 'Versions']);
    expect(data.current()).toBe('Data');
    expect(data.host.querySelector('[data-slot="schema-editor"]')).not.toBeNull();
    // Without the grant of pages the data section offers no pages for a type.
    expect(data.host.textContent).not.toContain('Create pages');
    view?.unmount();
    const roles = await open(only('config.edit.roles'));
    expect(roles.tabNames()).toEqual(['Roles', 'Versions']);
    expect(roles.current()).toBe('Roles');
  });

  it('gives config.publish the history with its rollback, and the publish and discard buttons', async () => {
    const b = await open(only('config.publish'));
    // One section: no tabs, the version history is open.
    expect(b.tabNames()).toEqual([]);
    await settle();
    const rows = [...b.host.querySelectorAll('[data-slot="version-row"]')];
    expect(rows).toHaveLength(2);
    expect(b.host.querySelector('[aria-label="Roll back to version 1"]')).not.toBeNull();
    expect(b.button('Publish')).toBeDefined();
    expect(b.button('Discard draft')).toBeDefined();
  });

  it('shows the history without a rollback to a user who may not publish', async () => {
    const b = await open(only('config.edit.workflows'));
    expect(b.tabNames()).toEqual([]);
    await settle();
    expect(b.host.querySelectorAll('[data-slot="version-row"]')).toHaveLength(2);
    expect(b.host.querySelector('[aria-label="Roll back to version 1"]')).toBeNull();
  });

  it('shows the data sources with config.edit.workflows and the feature datasources.core', async () => {
    const feature = ['datasources.core'];
    const b = await open(only('config.edit.workflows'), feature);
    expect(b.tabNames()).toEqual(['Data sources', 'Versions']);
    expect(b.current()).toBe('Data sources');
    expect(b.host.querySelector('[data-slot="data-source-editor"]')).not.toBeNull();
    view?.unmount();
    const other = await open(only('config.edit.pages', 'config.edit.data'), feature);
    expect(other.tabNames()).not.toContain('Data sources');
  });

  it('shows everything with customize and with every grant', async () => {
    for (const grants of [allGrants(), only('customize', ...GRANT_KEYS)]) {
      const b = await open(grants);
      expect(b.tabNames()).toEqual(['Pages', 'Navigation', 'Data', 'Roles', 'Versions']);
      expect(b.button('Publish')).toBeDefined();
      view?.unmount();
      view = undefined;
    }
  });
});

describe('the section Workflows', () => {
  const withFeatures = async (grants: Grants, features: string[]) => {
    view = mount();
    const api = { me: { get: vi.fn(async () => ({ features })) }, builder: {} };
    await view.render(
      <Builder
        api={api as unknown as BuilderApi}
        registry={registry}
        source={memorySource(grants)}
      />,
    );
    await settle();
    return [...view.host.querySelectorAll('nav[aria-label="Sections"] button')].map(
      (b) => b.textContent,
    );
  };

  it('shows only with the grant config.edit.workflows and the feature workflows.core', async () => {
    const on = ['core', 'builder', 'workflows.core'];
    expect(await withFeatures(allGrants(), on)).toEqual([
      'Pages',
      'Navigation',
      'Data',
      'Roles',
      'Workflows',
      'Versions',
    ]);
    view?.unmount();
    expect(await withFeatures(allGrants(), ['core', 'builder'])).not.toContain('Workflows');
    view?.unmount();
    expect(await withFeatures(only('config.edit.pages', 'config.edit.data'), on)).not.toContain(
      'Workflows',
    );
  });
});

describe('the sections beside the workflows', () => {
  /** The names of all calls while each section but "Workflows" is opened once. */
  async function callsWith(features: string[]): Promise<string[]> {
    const calls: string[] = [];
    const at = (path: string[]): unknown =>
      new Proxy(() => {}, {
        apply: async () => {
          calls.push(path.join('.'));
          if (path.join('.') === 'me.get') return { features };
          throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' });
        },
        get: (_t, key) =>
          typeof key === 'string' && key !== 'then' ? at([...path, key]) : undefined,
      });
    view = mount();
    await view.render(
      <Builder
        api={at([]) as BuilderApi}
        registry={registry}
        source={Object.assign(memorySource(allGrants()), {
          versions: vi.fn(async () => structuredClone(versions)),
        })}
      />,
    );
    await settle();
    const { host } = view;
    const tabs = () => [...host.querySelectorAll<HTMLElement>('nav[aria-label="Sections"] button')];
    const names = tabs().map((b) => b.textContent);
    expect(names.includes('Workflows')).toBe(features.includes('workflows.core'));
    for (const name of names.filter((n) => n !== 'Workflows')) {
      const tab = tabs().find((b) => b.textContent === name) as HTMLElement;
      await click(tab);
      await settle();
    }
    view.unmount();
    view = undefined;
    return calls.sort();
  }

  // What is drawn in every section (`PublishRefusal`) asks nothing before something is refused, with
  // or without the workflows: a comparison of the two alone would not see it.
  it('ask for no functions, no check and no configuration while nothing is refused (TUI04S17)', async () => {
    const formulas = ['core', 'builder', 'records.formulas'];
    for (const features of [formulas, [...formulas, 'workflows.core']]) {
      const calls = await callsWith(features);
      expect(calls).toContain('me.get');
      expect(calls.filter((name) => /^(formulas\.|config\.resolved$)/.test(name))).toEqual([]);
    }
  });

  it('ask for nothing more where the workspace has the workflows (TUI04S17)', async () => {
    const without = await callsWith(['core', 'builder']);
    const withThem = await callsWith([
      'core',
      'builder',
      'workflows.core',
      'workflows.approvals',
      'workflows.incoming',
    ]);
    expect(withThem).toContain('me.get');
    expect(withThem).toEqual(without);
    expect(withThem.filter((name) => /^(workflow|approvals)/.test(name))).toEqual([]);
  });
});

describe('tenantSource', () => {
  const draft = {
    open: false,
    baseVersion: 1,
    rev: 3,
    doc: { schemaVersion: 1, objects: [] },
    issues: [],
  };
  const builder = {
    draftGet: vi.fn(async () => ({ draft, layers: [] })),
    draftApply: vi.fn(async () => ({ ...draft, open: true, rev: 4 })),
  };

  it('fills the grants from me.get and keeps them through a write', async () => {
    const grants = only('config.edit.pages');
    const me = { get: vi.fn(async () => ({ grants })) };
    const source = tenantSource({ builder, me } as unknown as BuilderApi);
    const state = await source.load();
    expect(state.grants).toEqual(grants);
    expect(me.get).toHaveBeenCalledTimes(1);
    const next = await source.apply(state, []);
    expect(next.grants).toEqual(grants);
  });

  it('takes given grants over me.get, and none without either', async () => {
    const me = { get: vi.fn(async () => ({ grants: only('config.edit.pages') })) };
    const given = tenantSource({ builder, me } as unknown as BuilderApi, { grants: allGrants() });
    expect((await given.load()).grants).toEqual(allGrants());
    expect(me.get).not.toHaveBeenCalled();
    const bare = tenantSource({ builder } as unknown as BuilderApi);
    expect((await bare.load()).grants).toEqual(noGrants());
  });
});

describe('the roles editor', () => {
  it('lists the seven grants, each with a catalog label', async () => {
    const b = await open(allGrants());
    const rolesTab = b.tabs().find((t) => t.textContent === 'Roles') as HTMLElement;
    await act(async () => rolesTab.click());
    await settle();
    await click(b.host.querySelector('[data-slot="role-list"] [data-role-key="admin"]'));
    await settle();
    const boxes = b.host.querySelectorAll('[data-slot="role-grants"] input[type="checkbox"]');
    expect(boxes).toHaveLength(GRANT_KEYS.length);
    const labels = (catalog.builder as { roles: { grant: Record<string, string> } }).roles.grant;
    const text = b.host.querySelector('[data-slot="role-grants"]')?.textContent ?? '';
    for (const key of GRANT_KEYS) {
      const label = labels[key.replaceAll('.', '_')];
      expect(label, key).toBeTruthy();
      expect(text).toContain(label);
    }
  });
});
