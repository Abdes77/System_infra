// The bar of the preview (T04S03): a read-only mark always; the switch "Live actions" only for a
// holder of `config.publish` with a client for live actions, off at first; switched on, the
// preview draws again from the live client.
import {
  type AnyBlockDefinition,
  createRegistry,
  loadBlock,
  registerStandardBlocks,
  useAddressOpener,
} from '@erp/blocks';
import { AppShell, MainAction, PageHeader } from '@erp/ui';
import { act } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { Preview, type PreviewApi, type PreviewApiFor } from '../../src/index.tsx';
import { type Mounted, mount } from '../forms/helpers.tsx';

const PAGE = '0190f200-0000-7000-8000-000000000001';
const config = {
  recordTypes: [],
  navigation: [
    {
      id: '0190f200-0000-7000-8000-000000000050',
      key: 'dash',
      label: { en: 'Dash' },
      pageId: PAGE,
      children: [],
    },
  ],
  pages: [
    {
      id: PAGE,
      key: 'dashboard',
      title: { en: 'Dashboard' },
      params: [],
      vars: [],
      root: {
        id: '0190f200-0000-7000-8000-000000000100',
        type: 'text',
        v: 1,
        settings: { text: { en: 'Intro' } },
      },
    },
  ],
  roles: [],
  heldRoleIds: [],
  grants: {},
};
const client = () =>
  ({
    me: {
      get: vi.fn(async () => ({
        user: { id: 'u', email: 'a@b.c', name: 'A' },
        tenant: { id: 't', name: 'T', subdomain: 't' },
        roles: [],
        grants: {},
        features: ['core', 'builder'],
        permissionsVersion: 1,
        configVersion: 1,
        billingAlert: null,
        locked: false,
        support: null,
      })),
    },
    records: {},
    config: { resolved: vi.fn(async () => ({ version: 1, config })) },
  }) as unknown as PreviewApi;

const registry = createRegistry();
registerStandardBlocks(registry);
// A block is loaded when it is first drawn, which takes the machine's time: it is here before.
beforeAll(() => loadBlock(registry.get('text') as AnyBlockDefinition));

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

async function draw(props: { apiFor?: PreviewApiFor; canGoLive?: boolean }, api = client()) {
  mounted = mount();
  await mounted.render(<Preview api={api} registry={registry} pageId={PAGE} rev={1} {...props} />);
  return { host: mounted.host, api };
}

describe('the page in the preview', () => {
  it('keeps its main button, which never lands in the page around it', async () => {
    const own = createRegistry();
    registerStandardBlocks(own);
    own.register({
      type: 'x_main',
      version: 1,
      feature: 'core',
      settings: z.object({}),
      migrate: () => ({}),
      component: async () => ({
        default: () => (
          <div data-slot="x-main">
            <MainAction>Save the deal</MainAction>
          </div>
        ),
      }),
    });
    const api = client();
    const drawn = structuredClone(config);
    Object.assign(drawn.pages[0]?.root as object, { type: 'x_main', settings: {} });
    vi.mocked(api.config.resolved).mockResolvedValue({ version: 1, config: drawn } as never);
    mounted = mount();
    await mounted.render(
      <AppShell
        nav={[]}
        user={{ name: 'A' }}
        toggleLabel="Toggle"
        sidebarTitle="Sidebar"
        sidebarDescription="Sidebar"
        closeLabel="Close"
      >
        <PageHeader title="Customize" />
        <MainAction suggested>Publish</MainAction>
        <Preview api={api} registry={own} pageId={PAGE} rev={1} />
      </AppShell>,
    );
    const { host } = mounted;
    const button = (name: string) =>
      [...host.querySelectorAll('button')].find((b) => b.textContent === name);
    await vi.waitFor(() => expect(button('Save the deal')).toBeDefined());
    expect(button('Save the deal')?.parentElement?.dataset.slot).toBe('x-main');
    expect(button('Save the deal')?.closest('[data-slot="preview-page"]')).not.toBeNull();
    // The page around it keeps its own.
    expect(button('Publish')?.parentElement?.dataset.slot).toBe('page-actions-main');
  });

  it('shows a record without "Who can see this?", also to a person who may ask it', async () => {
    const api = client();
    const TYPE = '0190f200-0000-7000-8000-000000000200';
    const NAME = '0190f200-0000-7000-8000-000000000201';
    const RECORD = '0190f200-0000-7000-8000-000000000202';
    const yes = { allow: true };
    const drawn = structuredClone(config);
    Object.assign(drawn, {
      recordTypes: [
        {
          id: TYPE,
          key: 'deal',
          name: { en: 'Deal' },
          pluralName: { en: 'Deals' },
          access: { read: yes, create: yes, update: yes, delete: yes },
          fields: [
            {
              id: NAME,
              key: 'name',
              type: 'text',
              name: { en: 'Name' },
              readonly: false,
              order: 1,
            },
          ],
        },
      ],
    });
    Object.assign(drawn.pages[0]?.root as object, {
      type: 'detail',
      settings: {
        typeId: TYPE,
        recordId: { value: RECORD },
        sections: [{ fields: [NAME] }],
        showPdf: true,
      },
    });
    vi.mocked(api.config.resolved).mockResolvedValue({ version: 1, config: drawn } as never);
    const me = await api.me.get();
    Object.assign(me, {
      features: [...me.features, 'access.explain'],
      grants: { manageMembers: true },
    });
    vi.mocked(api.me.get).mockResolvedValue(me);
    Object.assign(api.records, {
      get: async () => ({
        id: RECORD,
        typeId: TYPE,
        ownerId: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        createdBy: 'u',
        updatedAt: '2026-01-01T00:00:00.000Z',
        updatedBy: 'u',
        version: 1,
        values: { [NAME]: 'Big deal' },
      }),
      labels: async () => ({}),
    });
    const { host } = await draw({}, api);
    await vi.waitFor(() => expect(host.textContent).toContain('Big deal'));
    expect(host.querySelector('[data-slot="record-access"]')).toBeNull();
    expect(host.textContent).not.toMatch(/who can see/i);
  });
});

describe('a link in the preview', () => {
  it('opens a page, and stays where it is for an address that is no page', async () => {
    const own = createRegistry();
    registerStandardBlocks(own);
    const SECOND = '0190f200-0000-7000-8000-000000000002';
    own.register({
      type: 'x_goes',
      version: 1,
      feature: 'core',
      settings: z.object({}),
      migrate: () => ({}),
      component: async () => ({
        default: function Goes() {
          const open = useAddressOpener();
          return ['/settings/navigation', `/p/${SECOND}`].map((to) => (
            <button key={to} type="button" onClick={() => open?.(to)}>
              {to}
            </button>
          ));
        },
      }),
    });
    const api = client();
    const drawn = structuredClone(config);
    const [first] = drawn.pages as [(typeof drawn.pages)[number]];
    drawn.pages.push({
      ...structuredClone(first),
      id: SECOND,
      key: 'second',
      title: { en: 'Second' },
    });
    Object.assign(drawn.navigation[0] as object, {
      children: [
        {
          id: '0190f200-0000-7000-8000-000000000051',
          key: 'second',
          label: { en: 'Second' },
          pageId: SECOND,
          children: [],
        },
      ],
    });
    Object.assign(first.root, { type: 'x_goes', settings: {} });
    vi.mocked(api.config.resolved).mockResolvedValue({ version: 1, config: drawn } as never);
    mounted = mount();
    await mounted.render(<Preview api={api} registry={own} pageId={PAGE} rev={1} />);
    const { host } = mounted;
    const button = (name: string) =>
      [...host.querySelectorAll('button')].find((b) => b.textContent === name);
    await vi.waitFor(() => expect(button('/settings/navigation')).toBeDefined());
    await act(async () => button('/settings/navigation')?.click());
    expect(button('/settings/navigation')).toBeDefined();
    await act(async () => button(`/p/${SECOND}`)?.click());
    await vi.waitFor(() => expect(host.textContent).toContain('Intro'));
    expect(button('/settings/navigation')).toBeUndefined();
  });
});

describe('the page of a record in the preview', () => {
  it('keeps its own title, which the draft may be about, and shows the record below', async () => {
    const TYPE = '0190f200-0000-7000-8000-000000000101';
    const NAME = '0190f200-0000-7000-8000-000000000102';
    const ID = '0190f200-0000-7000-8000-000000000103';
    const api = client();
    const drawn = structuredClone(config) as unknown as { recordTypes: unknown[]; pages: object[] };
    drawn.recordTypes = [
      {
        id: TYPE,
        key: 'deal',
        name: { en: 'Deal' },
        pluralName: { en: 'Deals' },
        storage: 'json',
        labelFieldId: NAME,
        fields: [{ id: NAME, key: 'name', type: 'text', name: { en: 'Name' }, order: 1 }],
        access: Object.fromEntries(
          ['create', 'read', 'update', 'delete'].map((action) => [action, { allow: true }]),
        ),
      },
    ];
    Object.assign(drawn.pages[0] as object, {
      title: { en: 'Page of a deal' },
      params: [{ name: 'item', type: 'id' }],
      root: {
        id: '0190f200-0000-7000-8000-000000000104',
        type: 'detail',
        v: 1,
        settings: {
          typeId: TYPE,
          recordId: { var: 'page.item' },
          sections: [{ fields: [NAME] }],
        },
      },
    });
    vi.mocked(api.config.resolved).mockResolvedValue({ version: 1, config: drawn } as never);
    Object.assign(api.records, {
      get: vi.fn(async () => ({
        id: ID,
        typeId: TYPE,
        version: 1,
        values: { [NAME]: 'Big deal' },
      })),
    });
    mounted = mount();
    const { host } = mounted;
    await mounted.render(
      <Preview api={api} registry={registry} pageId={`${PAGE}?item=${ID}`} rev={1} />,
    );
    await vi.waitFor(async () => {
      await act(async () => new Promise((r) => setTimeout(r, 0)));
      expect(host.querySelector('[data-slot="detail-block"]')?.textContent).toContain('Big deal');
    });
    expect(host.querySelector('h1')?.textContent).toBe('Page of a deal');
    expect(host.querySelector('[data-slot="breadcrumb"]')).toBeNull();
  });
});

const liveSwitch = (host: HTMLElement) => host.querySelector('[role="switch"]');

describe('the preview bar', () => {
  it('shows the read-only mark and no switch without config.publish or a live client', async () => {
    const apiFor = vi.fn(() => client());
    for (const props of [{}, { canGoLive: true }, { apiFor, canGoLive: false }]) {
      const { host } = await draw(props);
      expect(host.querySelector('[data-slot="preview-read-only"]')?.textContent).toBe(
        'Read-only: saving, changing or deleting a record is refused.',
      );
      expect(liveSwitch(host)).toBeNull();
      mounted?.unmount();
      mounted = undefined;
    }
    expect(apiFor).not.toHaveBeenCalled();
  });

  it('offers "Live actions" off at first; switched on, draws from the live client', async () => {
    const live = client();
    const apiFor = vi.fn((request: { live?: boolean }) => (request.live ? live : client()));
    const { host, api } = await draw({ apiFor, canGoLive: true });
    const toggle = liveSwitch(host) as HTMLButtonElement;
    expect(toggle).not.toBeNull();
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(host.querySelector('label')?.textContent).toBe('Live actions');
    expect(api.config.resolved).toHaveBeenCalledTimes(1);
    expect(live.config.resolved).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Intro');

    await act(async () => toggle.click());
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(apiFor).toHaveBeenCalledWith({ live: true });
    expect(live.config.resolved).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-slot="preview-read-only"]')).toBeNull();
    expect(host.querySelector('[data-slot="preview-live"]')).not.toBeNull();
    expect(host.textContent).toContain('Intro');
  });
});
