// The code of the visual editor cannot be loaded: the page says so in its place, the builder stays,
// and switching to the visual mode again asks anew.
import { act } from 'react';
import { expect, it, vi } from 'vitest';
import { Builder, type BuilderApi } from '../../src/index.tsx';
import { click, i18n, mount } from '../forms/helpers.tsx';
import { memorySource, registry } from './session.tsx';

const loads = vi.hoisted(() => ({ count: 0 }));
vi.mock('../../src/puck/PuckEditor.tsx', () => {
  loads.count += 1;
  if (loads.count === 1) throw new TypeError('Failed to fetch dynamically imported module');
  return { PuckEditor: () => <p data-slot="visual-editor">visual</p> };
});

it('the page editor stays when the visual mode cannot be loaded, and loads it the next time', async () => {
  const body = {
    title: { en: 'Sample' },
    params: [],
    vars: [],
    root: {
      id: '0190f200-0000-7000-8000-000000000001',
      type: 'text',
      v: 1,
      settings: { text: { en: 'Top' } },
    },
  };
  const api = {
    me: { get: async () => ({ features: ['core', 'builder', 'editor.visual'] }) },
    builder: {},
  } as unknown as BuilderApi;
  const shown = mount();
  await shown.render(<Builder api={api} registry={registry} source={memorySource(body)} />);
  const find = (selector: string) => shown.host.querySelector(selector);
  const until = (selector: string) =>
    vi.waitFor(async () => {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 10));
      });
      expect(find(selector)).not.toBeNull();
    });
  await until('[data-slot="page-list"] button');
  await click(find('[data-slot="page-list"] button'));
  await until('[data-mode="visual"]');

  await click(find('[data-mode="visual"]'));
  await until('[data-slot="section-not-loaded"]');
  expect(find('[data-slot="section-not-loaded"]')?.textContent).toBe(
    String(i18n.t('common:serviceUnavailable')),
  );
  // The builder, the switch and the page's own settings are still there.
  for (const slot of ['builder', 'editor-mode', 'page-settings']) {
    expect(find(`[data-slot="${slot}"]`), slot).not.toBeNull();
  }
  expect(loads.count).toBe(1);

  await click(find('[data-mode="tree"]'));
  expect(find('[data-slot="block-tree"]')).not.toBeNull();
  await click(find('[data-mode="visual"]'));
  await until('[data-slot="visual-editor"]');
  expect(find('[data-slot="section-not-loaded"]')).toBeNull();
  expect(loads.count).toBe(2);
  shown.unmount();
});
