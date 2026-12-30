// The code of a section cannot be loaded: the tab says so, the builder stays, and opening the tab
// again asks anew.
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
vi.mock('../../src/views-editor/ViewsSection.tsx', () => {
  loads.count += 1;
  if (loads.count === 1) throw new TypeError('Failed to fetch dynamically imported module');
  return { ViewsSection: () => <p data-slot="views-editor">views</p> };
});

it('QU05.50 says that the tab could not be loaded, keeps the builder, and loads it when it is opened again', async () => {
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
    me: { get: async () => ({ features: ['views.core'] }) },
    builder: {},
  } as unknown as BuilderApi;
  const shown = mount();
  await shown.render(<Builder api={api} registry={registry} source={source} />);
  const tab = async (key: string) => {
    const name = String(i18n.t(`builder:sections.${key}`));
    await vi.waitFor(async () => {
      const button = [...shown.host.querySelectorAll('nav button')].find(
        (b) => b.textContent === name,
      );
      expect(button).toBeDefined();
      await click(button);
    });
  };
  const slot = (name: string) => shown.host.querySelector(`[data-slot="${name}"]`);
  const until = (name: string) =>
    vi.waitFor(async () => {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 10));
      });
      expect(slot(name)).not.toBeNull();
    });

  await tab('views');
  await until('section-not-loaded');
  expect(slot('section-not-loaded')?.getAttribute('role')).toBe('alert');
  expect(slot('section-not-loaded')?.textContent).toBe(String(i18n.t('common:serviceUnavailable')));
  expect(slot('builder')).not.toBeNull();
  // Drawn, it does not go on asking.
  expect(loads.count).toBe(1);

  await tab('data');
  await tab('views');
  await until('views-editor');
  expect(slot('section-not-loaded')).toBeNull();
  expect(loads.count).toBe(2);
  shown.unmount();
});
