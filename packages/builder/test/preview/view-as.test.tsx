// "View as" in the preview bar (T04S04): offered with the feature `builder.role_preview` and the
// draft's roles; ticking roles draws the preview from the client of those roles, names them in a
// mark, and turns "Live actions" off and disables it while any role is ticked.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Preview,
  type PreviewApi,
  type PreviewRequest,
  type PreviewRole,
  ROLE_PREVIEW_FEATURE,
} from '../../src/index.tsx';
import { type Mounted, mount } from '../forms/helpers.tsx';

const PAGE = '0190f200-0000-7000-8000-000000000001';
const VIEWER = '0190f200-0000-7000-8000-000000002003';
const SALES = '0190f200-0000-7000-8000-000000002002';
const ROLES: PreviewRole[] = [
  { id: SALES, key: 'sales', name: { en: 'Sales' } },
  { id: VIEWER, key: 'viewer', name: { en: 'Viewer' } },
];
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
        features: ['core', 'builder', ROLE_PREVIEW_FEATURE],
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

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

/** A client per request, the same one for the same request. */
function clients() {
  const made = new Map<string, PreviewApi>();
  const apiFor = vi.fn((request: PreviewRequest) => {
    const key = JSON.stringify(request);
    const found = made.get(key) ?? client();
    made.set(key, found);
    return found;
  });
  return { apiFor, of: (request: PreviewRequest) => made.get(JSON.stringify(request)) };
}

async function draw(features: string[], canGoLive = true) {
  const { apiFor, of } = clients();
  mounted = mount();
  await mounted.render(
    <Preview
      api={client()}
      apiFor={apiFor}
      canGoLive={canGoLive}
      registry={registry}
      pageId={PAGE}
      rev={1}
      features={features}
      roles={ROLES}
    />,
  );
  return { host: mounted.host, apiFor, of };
}

const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)));
const box = (host: HTMLElement, name: string) => {
  const label = [...host.querySelectorAll('label')].find((l) => l.textContent === name);
  return host.querySelector(`[id="${label?.getAttribute('for')}"]`) as HTMLButtonElement;
};
const liveSwitch = (host: HTMLElement) =>
  host.querySelector('[role="switch"]') as HTMLButtonElement;

describe('"View as" in the preview bar', () => {
  it('is not offered without the feature `builder.role_preview`', async () => {
    const { host } = await draw(['core', 'builder']);
    expect(host.querySelector('[data-slot="preview-view-as"]')).toBeNull();
    expect(host.querySelectorAll('[role="checkbox"]')).toHaveLength(0);
  });

  it('lists the draft roles to tick under a label', async () => {
    const { host } = await draw(['core', 'builder', ROLE_PREVIEW_FEATURE]);
    const group = host.querySelector('[data-slot="preview-view-as"]') as HTMLElement;
    expect(group.tagName).toBe('FIELDSET');
    expect(group.querySelector('legend')?.textContent).toBe('View as');
    expect([...group.querySelectorAll('label')].map((l) => l.textContent)).toEqual([
      'Sales',
      'Viewer',
    ]);
    expect(box(host, 'Viewer').getAttribute('aria-checked')).toBe('false');
    expect(host.querySelector('[data-slot="preview-viewing-as"]')).toBeNull();
  });

  it('draws as the ticked roles, names them, and keeps "Live actions" off meanwhile', async () => {
    const { host, apiFor, of } = await draw(['core', 'builder', ROLE_PREVIEW_FEATURE]);
    // Live actions on first.
    await act(async () => liveSwitch(host).click());
    await settle();
    expect(liveSwitch(host).getAttribute('aria-checked')).toBe('true');

    await act(async () => box(host, 'Viewer').click());
    await settle();
    expect(apiFor).toHaveBeenLastCalledWith({ roles: [VIEWER] });
    expect(of({ roles: [VIEWER] })?.config.resolved).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-slot="preview-viewing-as"]')?.textContent).toBe(
      'Viewing as: Viewer',
    );
    expect(liveSwitch(host).getAttribute('aria-checked')).toBe('false');
    expect(liveSwitch(host).disabled).toBe(true);
    expect(host.querySelector('[data-slot="preview-read-only"]')).not.toBeNull();
    expect(host.querySelector('[data-slot="preview-live"]')).toBeNull();
    expect(host.textContent).toContain('Intro');

    await act(async () => box(host, 'Sales').click());
    await settle();
    expect(apiFor).toHaveBeenLastCalledWith({ roles: [SALES, VIEWER] });
    expect(host.querySelector('[data-slot="preview-viewing-as"]')?.textContent).toBe(
      'Viewing as: Sales, Viewer',
    );

    // Nothing ticked: the own read-only preview again, live actions off but available.
    await act(async () => box(host, 'Sales').click());
    await act(async () => box(host, 'Viewer').click());
    await settle();
    expect(host.querySelector('[data-slot="preview-viewing-as"]')).toBeNull();
    expect(liveSwitch(host).disabled).toBe(false);
    expect(liveSwitch(host).getAttribute('aria-checked')).toBe('false');
  });
});
