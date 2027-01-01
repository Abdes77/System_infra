// The runtime loads the code that reads a document at its first use, here once a record is chosen.
// While it comes the search stays; when it cannot be loaded the panel says so in the document's
// place, the builder stays, and another try loads it anew.
import type { PageBody } from '@erp/config';
import { afterEach, expect, it, vi } from 'vitest';
import { buildDocument } from '../../../print/src/html/index.ts';
import { headerFooter } from '../../../print/test/fixtures/samples.ts';
import { Builder, type BuilderApi, type PreviewApi } from '../../src/index.tsx';
import { click, type Mounted, mount } from '../forms/helpers.tsx';
import {
  byText,
  DEAL,
  id,
  memorySource,
  pageObject,
  registry,
  selectPage,
  settle,
  waitFor,
} from '../starters/helpers.tsx';

const loading = vi.hoisted(() => ({ gate: undefined as Promise<void> | undefined }));
vi.mock('../../../runtime/src/data/print/access.ts', async (original) => {
  await loading.gate;
  return original();
});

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
const features = ['core', 'builder', 'print.templates'];
const RECORD = id(500);
const preview = vi.fn(async () => ({
  ...buildDocument(headerFooter),
  title: 'Invoice',
  notices: [],
  strictProblems: [],
}));
const previewApi = {
  me: {
    get: async () => ({
      user: { id: 'u', email: 'a@b.c', name: 'A' },
      tenant: { id: 't', name: 'T', subdomain: 't' },
      roles: [],
      grants: {},
      features,
      permissionsVersion: 1,
      configVersion: 1,
      billingAlert: null,
      locked: false,
      support: null,
    }),
  },
  config: {
    resolved: async () => ({
      version: 1,
      config: {
        recordTypes: [
          {
            id: DEAL,
            key: 'deal',
            name: { en: 'Deal' },
            pluralName: { en: 'Deals' },
            labelFieldId: id(21),
            fields: [],
          },
        ],
        navigation: [],
        pages: [{ id: id(31), key: 'invoice', ...template }],
        roles: [],
        heldRoleIds: [],
        grants: {},
      },
    }),
  },
  records: {
    list: async () => ({
      rows: [{ id: RECORD, typeId: DEAL, version: 1, values: {} }],
      nextCursor: null,
    }),
    get: async () => null,
    labels: async () => ({ [RECORD]: 'Big deal' }),
  },
  print: { templates: async () => ({ templates: [] }), preview, outputGet: async () => null },
} as unknown as PreviewApi;

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  document.body.innerHTML = '';
});

it('is said in the place of the document, and another try draws it', async () => {
  let fail: (error: Error) => void = () => {};
  loading.gate = new Promise((_, reject) => {
    fail = reject;
  });
  const api = { me: { get: async () => ({ features }) }, builder: {} } as unknown as BuilderApi;
  view = mount();
  const source = memorySource([pageObject(id(31), 'invoice', template)]);
  await view.render(
    <Builder api={api} registry={registry} source={source} previewApi={previewApi} />,
  );
  await settle();
  const { host } = view;
  const panel = () => host.querySelector<HTMLElement>('[data-slot="document-preview-panel"]');
  const search = () => panel()?.querySelector<HTMLInputElement>('input[role="combobox"]');
  await selectPage(host, 'Invoice');
  await waitFor(() => panel() !== null);
  await click(panel()?.querySelector(':scope > button'));
  await waitFor(() => !!search());
  await click(search());
  await waitFor(() => !!panel()?.querySelector('[role="option"]'));
  await click(panel()?.querySelector('[role="option"]'));
  await waitFor(() => panel()?.textContent?.includes('Loading the document.') === true);
  const field = search();
  expect(field?.closest('[style*="display: none"]')).toBeNull();

  fail(new TypeError('Failed to fetch dynamically imported module'));
  await waitFor(() => !!panel()?.querySelector('[role="alert"]'));
  expect(search()).toBe(field);
  expect(host.querySelector('[data-slot="block-tree"]')).not.toBeNull();
  expect(preview).not.toHaveBeenCalled();

  // A failed load is kept for five seconds (`live/later.ts`).
  loading.gate = undefined;
  await settle(5_200);
  await click(byText(panel() as HTMLElement, 'button', 'Try again'));
  await waitFor(() => !!panel()?.querySelector('iframe'));
  expect(panel()?.querySelector('[role="alert"]')).toBeNull();
}, 20_000);
