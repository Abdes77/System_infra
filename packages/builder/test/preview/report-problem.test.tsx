// A calculated column with a problem in the preview (QU10.8, QU10.13): the builder reads under the
// heading why; seen as a role the column is left out and nothing says so.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Preview, type PreviewApi, ROLE_PREVIEW_FEATURE } from '../../src/index.tsx';
import { click, type Mounted, mount } from '../forms/helpers.tsx';

const uid = (n: number) => `0190f300-0000-7000-8000-${String(n).padStart(12, '0')}`;
const PAGE = uid(1);
const TYPE = uid(2);
const STAGE = uid(3);
const ROLE = uid(4);

const config = {
  recordTypes: [
    {
      id: TYPE,
      key: 'deal',
      name: { en: 'Deal' },
      pluralName: { en: 'Deals' },
      storage: 'json',
      access: { read: true, create: false, update: false, delete: false, transfer: false },
      fields: [
        {
          id: STAGE,
          key: 'stage',
          typeId: TYPE,
          type: 'choice',
          name: { en: 'Stage' },
          options: [{ id: 'open', label: { en: 'Open' } }],
          order: 1,
          readonly: false,
        },
      ],
    },
  ],
  navigation: [{ id: uid(50), key: 'report', label: { en: 'Report' }, pageId: PAGE, children: [] }],
  pages: [
    {
      id: PAGE,
      key: 'report',
      title: { en: 'Report' },
      params: [],
      vars: [],
      root: {
        id: uid(10),
        type: 'report.table',
        v: 1,
        settings: {
          typeId: TYPE,
          groupBy: { field: STAGE },
          measures: [{ key: 'count', fn: 'count' }],
          calculated: [{ key: 'w', label: { en: 'Wrong' }, formula: 'nope + 1', format: 'number' }],
        },
      },
    },
  ],
  roles: [],
  heldRoleIds: [ROLE],
  grants: {},
};
const client = (groups: object[]) =>
  ({
    me: {
      get: vi.fn(async () => ({
        user: { id: 'u', email: 'a@b.c', name: 'A' },
        tenant: { id: 't', name: 'T', subdomain: 't' },
        roles: [],
        grants: {},
        features: ['core', 'builder', 'reports.pages', ROLE_PREVIEW_FEATURE],
        permissionsVersion: 1,
        configVersion: 1,
        billingAlert: null,
        locked: false,
        support: null,
      })),
    },
    records: {
      totals: vi.fn(async () => ({ groups })),
    },
    config: { resolved: vi.fn(async () => ({ version: 1, config })) },
  }) as unknown as PreviewApi;

const registry = createRegistry();
registerStandardBlocks(registry);

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

const waitFor = async (check: () => boolean) => {
  for (let i = 0; i < 60 && !check(); i++) {
    await act(async () => new Promise((r) => setTimeout(r, 50)));
  }
  expect(check()).toBe(true);
};

describe('a calculated column with a problem, in the preview', () => {
  it.each([
    ['with rows', [{ key: 'open', values: [3] }], 'table'],
    // The starter's page opens on this month, which may have no record yet.
    ['without any row', [], '[data-slot="report-frame"][data-state="empty"]'],
  ])('%s stands with its problem under the heading; "View as" leaves it out', async (...of) => {
    const [, groups, seenAs] = of;
    mounted = mount();
    const { host } = mounted;
    await mounted.render(
      <Preview
        api={client(groups)}
        apiFor={() => client(groups)}
        registry={registry}
        pageId={PAGE}
        rev={1}
        features={['core', 'builder', 'reports.pages', ROLE_PREVIEW_FEATURE]}
        roles={[{ id: ROLE, key: 'sales', name: { en: 'Sales' } }]}
      />,
    );
    const problem = () => host.querySelector('[data-slot="report-problem"]');
    await waitFor(() => problem() !== null);
    expect(problem()?.textContent).toContain('nope');
    expect(problem()?.closest('th')?.textContent).toContain('Wrong');

    const search = host.querySelector('[role="combobox"]') as HTMLInputElement;
    await act(async () => search.focus());
    await click(host.querySelector('[role="option"][data-role-key="sales"]'));
    await waitFor(() => host.querySelector('[data-slot="preview-viewing-as"]') !== null);
    await waitFor(() => host.querySelector(seenAs) !== null);
    expect(problem()).toBeNull();
    expect(host.textContent).not.toMatch(/Wrong|nope/);
  });
});
