// The code of the document preview cannot be loaded: it is said in its place, and the editor beside
// it stays, in the visual mode as in the tree.
import type { PageBody } from '@erp/config';
import { afterAll, expect, it, vi } from 'vitest';
import { Builder, type BuilderApi } from '../../src/index.tsx';
import { click, i18n, mount } from '../forms/helpers.tsx';
import { puckTimersOver } from '../puck/session.tsx';
import {
  DEAL,
  id,
  memorySource,
  pageObject,
  registry,
  selectPage,
  waitFor,
} from '../starters/helpers.tsx';

vi.mock('../../src/print/DocumentPreviewPanel.tsx', () => {
  throw new TypeError('Failed to fetch dynamically imported module');
});
afterAll(puckTimersOver);

const template: PageBody = {
  title: { en: 'Invoice' },
  params: [{ name: 'id', type: 'id', required: true }],
  vars: [],
  feature: 'print.templates',
  root: {
    id: id(920),
    type: 'print.document',
    v: 1,
    settings: { typeId: DEAL },
    slots: { header: [], body: [], footer: [] },
  },
};

it.each(['tree', 'visual'])('the editor stays, in the mode "%s"', async (mode) => {
  const features = ['core', 'builder', 'print.templates', 'editor.visual'];
  const api = { me: { get: async () => ({ features }) }, builder: {} } as unknown as BuilderApi;
  const shown = mount();
  const source = memorySource([pageObject(id(31), 'invoice', template)]);
  await shown.render(<Builder api={api} registry={registry} source={source} />);
  const { host } = shown;
  await selectPage(host, 'Invoice');
  if (mode === 'visual') await click(host.querySelector('[data-mode="visual"]'));
  await waitFor(() => host.querySelector('[data-slot="section-not-loaded"]') !== null);
  expect(host.querySelector('[data-slot="section-not-loaded"]')?.textContent).toBe(
    String(i18n.t('common:serviceUnavailable')),
  );
  const editor = mode === 'visual' ? 'visual-editor' : 'block-tree';
  for (const slot of ['builder', 'editor-mode', 'page-settings', editor]) {
    expect(host.querySelector(`[data-slot="${slot}"]`), slot).not.toBeNull();
  }
  shown.unmount();
});
