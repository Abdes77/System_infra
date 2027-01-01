// "View as" in the preview bar (T04S04): offered with the feature `builder.role_preview` and the
// draft's roles; ticking roles draws the preview from the client of those roles, names in a mark
// the ones the server answered as, and turns "Live actions" off and disables it while any role is
// ticked. A block sees `building` in the preview as oneself, and not while any role is ticked.
import {
  type AnyBlockDefinition,
  createRegistry,
  loadBlock,
  registerStandardBlocks,
  useBlockRuntime,
} from '@erp/blocks';
import { act } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  Preview,
  type PreviewApi,
  type PreviewRequest,
  type PreviewRole,
  ROLE_PREVIEW_FEATURE,
} from '../../src/index.tsx';
import { click, type Mounted, mount } from '../forms/helpers.tsx';

const PAGE = '0190f200-0000-7000-8000-000000000001';
const VIEWER = '0190f200-0000-7000-8000-000000002003';
const SALES = '0190f200-0000-7000-8000-000000002002';
const OWN = '0190f200-0000-7000-8000-000000002001';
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
        children: [
          { id: '0190f200-0000-7000-8000-000000000101', type: 'probe', v: 1, settings: {} },
        ],
      },
    },
  ],
  roles: [],
  heldRoleIds: [],
  grants: {},
};
/** A client whose configuration is the one the server resolved as `heldRoleIds`. */
const client = (heldRoleIds: readonly string[] = []) =>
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
    config: {
      resolved: vi.fn(async () => ({ version: 1, config: { ...config, heldRoleIds } })),
    },
  }) as unknown as PreviewApi;

const registry = createRegistry();
registerStandardBlocks(registry);
// A block is loaded when it is first drawn, which takes the machine's time: it is here before.
beforeAll(() => loadBlock(registry.get('text') as AnyBlockDefinition));
/** Shows `BlockRuntime.building` as a block sees it. */
registry.register({
  type: 'probe',
  version: 1,
  feature: 'core',
  settings: z.object({}),
  migrate: () => ({}),
  component: async () => ({
    default: () => <output data-testid="building">{String(useBlockRuntime().building)}</output>,
  }),
});

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

/**
 * A client per request, the same one for the same request. As the server does, it answers as the
 * roles asked for that are in `live`; with none of them, as the user's own roles (`OWN`).
 */
function clients(live: readonly string[] = [SALES, VIEWER]) {
  const made = new Map<string, PreviewApi>();
  const apiFor = vi.fn((request: PreviewRequest) => {
    const key = JSON.stringify(request);
    const viewed = (request.roles ?? []).filter((id) => live.includes(id));
    const found = made.get(key) ?? client(viewed.length > 0 ? viewed : [OWN]);
    made.set(key, found);
    return found;
  });
  return { apiFor, of: (request: PreviewRequest) => made.get(JSON.stringify(request)) };
}

async function draw(features: string[], canGoLive = true, live?: readonly string[]) {
  const { apiFor, of } = clients(live);
  mounted = mount();
  await mounted.render(
    <Preview
      api={client([OWN])}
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
/** Focuses the search box of the role picker (which opens the list) and toggles one role. */
async function tick(host: HTMLElement, key: string) {
  const search = host.querySelector('[role="combobox"]') as HTMLInputElement;
  await act(async () => search.focus());
  await click(host.querySelector(`[role="option"][data-role-key="${key}"]`));
}
const liveSwitch = (host: HTMLElement) =>
  host.querySelector('[role="switch"]') as HTMLButtonElement;

describe('"View as" in the preview bar', () => {
  it('is not offered without the feature `builder.role_preview`', async () => {
    const { host } = await draw(['core', 'builder']);
    expect(host.querySelector('[data-slot="preview-view-as"]')).toBeNull();
    expect(host.querySelector('[data-slot="role-picker"]')).toBeNull();
  });

  it('lists the draft roles to choose in a role picker under a label', async () => {
    const { host } = await draw(['core', 'builder', ROLE_PREVIEW_FEATURE]);
    const group = host.querySelector('[data-slot="role-picker"]') as HTMLElement;
    expect(group.tagName).toBe('FIELDSET');
    expect(group.querySelector('legend')?.textContent).toBe('View as');
    expect(group.getAttribute('aria-describedby')).toBeTruthy();
    await act(async () => (group.querySelector('[role="combobox"]') as HTMLElement).focus());
    expect(
      [...group.querySelectorAll('[role="option"]')].map((o) => o.getAttribute('data-role-key')),
    ).toEqual(['sales', 'viewer']);
    expect(
      [...group.querySelectorAll('[role="option"]')].map((o) => o.getAttribute('aria-selected')),
    ).toEqual(['false', 'false']);
    expect(host.querySelector('[data-slot="preview-viewing-as"]')).toBeNull();
  });

  it('draws as the ticked roles, names them, and keeps "Live actions" off meanwhile', async () => {
    const { host, apiFor, of } = await draw(['core', 'builder', ROLE_PREVIEW_FEATURE]);
    // Live actions on first.
    await act(async () => liveSwitch(host).click());
    await settle();
    expect(liveSwitch(host).getAttribute('aria-checked')).toBe('true');

    await tick(host, 'viewer');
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

    await tick(host, 'sales');
    await settle();
    expect(apiFor).toHaveBeenLastCalledWith({ roles: [SALES, VIEWER] });
    expect(host.querySelector('[data-slot="preview-viewing-as"]')?.textContent).toBe(
      'Viewing as: Sales, Viewer',
    );

    // Nothing ticked: the own read-only preview again, live actions off but available.
    await tick(host, 'sales');
    await tick(host, 'viewer');
    await settle();
    expect(host.querySelector('[data-slot="preview-viewing-as"]')).toBeNull();
    expect(liveSwitch(host).disabled).toBe(false);
    expect(liveSwitch(host).getAttribute('aria-checked')).toBe('false');
  });

  it('tells the blocks they are in the builder, except while a role is ticked', async () => {
    // Sales is ignored by the server; the preview then shows the user's own view, unmarked.
    const { host } = await draw(['core', 'builder', ROLE_PREVIEW_FEATURE], true, [VIEWER]);
    const building = async () => {
      await settle();
      await settle();
      return host.querySelector('[data-testid="building"]')?.textContent;
    };
    expect(await building()).toBe('true');
    await act(async () => liveSwitch(host).click());
    expect(await building()).toBe('true');
    await tick(host, 'viewer');
    expect(await building()).toBe('undefined');
    await tick(host, 'viewer');
    expect(await building()).toBe('true');
    await tick(host, 'sales');
    expect(await building()).toBe('undefined');
  });

  it('names only the roles the server answered as, and says which it did not', async () => {
    // Sales exists only in the draft and the user may not publish: the server ignores it.
    const { host, apiFor } = await draw(['core', 'builder', ROLE_PREVIEW_FEATURE], false, [VIEWER]);
    const mark = () => host.querySelector('[data-slot="preview-viewing-as"]');
    const notViewed = () => host.querySelector('[data-slot="preview-view-as-ignored"]');

    // Ignored alone: the preview is the user's own, and no mark says otherwise.
    await tick(host, 'sales');
    await settle();
    expect(apiFor).toHaveBeenLastCalledWith({ roles: [SALES] });
    expect(mark()).toBeNull();
    expect(notViewed()?.textContent).toBe(
      'Not viewed as: Sales. A role that is not published yet can be viewed only by someone who may publish.',
    );
    expect(notViewed()?.getAttribute('role')).toBe('status');

    // Beside a live role: the mark names the live one only.
    await tick(host, 'viewer');
    await settle();
    expect(apiFor).toHaveBeenLastCalledWith({ roles: [SALES, VIEWER] });
    expect(mark()?.textContent).toBe('Viewing as: Viewer');
    expect(notViewed()?.textContent).toContain('Not viewed as: Sales.');

    await tick(host, 'sales');
    await settle();
    expect(mark()?.textContent).toBe('Viewing as: Viewer');
    expect(notViewed()).toBeNull();
  });
});
