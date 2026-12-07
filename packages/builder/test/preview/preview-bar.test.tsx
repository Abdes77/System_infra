// The bar of the preview (T04S03): a read-only mark always; the switch "Live actions" only for a
// holder of `config.publish` with a client for live actions, off at first; switched on, the
// preview draws again from the live client.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
