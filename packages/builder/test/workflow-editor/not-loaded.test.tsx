// The code of the section cannot be loaded: the tab says so, the builder stays, and opening the tab
// again asks anew. A file of its own: the lazy part must not have been loaded by an earlier test.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import {
  allGrants,
  Builder,
  type BuilderApi,
  type DraftSource,
  type DraftState,
} from '../../src/index.tsx';
import { click, i18n, mount } from '../forms/helpers.tsx';

const loads = vi.hoisted(() => ({ count: 0 }));
vi.mock('../../src/workflow-editor/Workflows.tsx', () => {
  loads.count += 1;
  if (loads.count === 1) throw new TypeError('Failed to fetch dynamically imported module');
  return { Workflows: () => <p data-slot="workflows">workflows</p> };
});

it('says that the section Workflows could not be loaded, and loads it when it is opened again', async () => {
  const registry = createRegistry();
  registerStandardBlocks(registry);
  const state: DraftState = {
    open: false,
    baseVersion: 1,
    rev: 0,
    doc: { schemaVersion: 2, objects: [] },
    layers: [],
    issues: [],
    grants: allGrants(),
  };
  const source = { load: async () => state } as unknown as DraftSource;
  const api = {
    me: { get: async () => ({ features: ['workflows.core'] }) },
    builder: {},
  } as unknown as BuilderApi;
  const shown = mount();
  await shown.render(<Builder api={api} registry={registry} source={source} />);
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  const slot = (name: string) => shown.host.querySelector(`[data-slot="${name}"]`);
  const open = async (key: string) => {
    const name = String(i18n.t(`builder:sections.${key}`));
    await click([...shown.host.querySelectorAll('nav button')].find((b) => b.textContent === name));
  };
  const until = async (name: string) => {
    for (let i = 0; i < 200 && slot(name) === null; i++) await settle();
    expect(slot(name), name).not.toBeNull();
  };
  await settle();

  await open('workflows');
  await until('section-not-loaded');
  expect(slot('section-not-loaded')?.getAttribute('role')).toBe('alert');
  expect(slot('builder')).not.toBeNull();

  await open('roles');
  await open('workflows');
  await until('workflows');
  expect(slot('section-not-loaded')).toBeNull();
  expect(loads.count).toBe(2);
  shown.unmount();
});
