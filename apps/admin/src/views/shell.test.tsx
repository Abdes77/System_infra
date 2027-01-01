// The sidebar of the admin app against a fake staff session: Tenants, Templates, Upgrades, Email
// (track T09C) and Connectors (track T08A) are always there; Personal changes (track TUP5) needs `jobs.manage`, Operations `jobs.read`, Service credits `credits.read` and Staff
// `staff.manage`. Staff roles are rows that staff edit (track T12A), so a role can hold any mix of
// these, also none: an entry whose page would only answer "not allowed" is not offered.
import { readFileSync } from 'node:fs';
import { adminContract, contractToJson } from '@erp/api-contract-admin';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { __APP_ENV__?: string }).__APP_ENV__ = 'production';

const fake = vi.hoisted(() => ({
  permissions: [] as string[],
  roleKey: 'owner',
  navigate: vi.fn(async () => {}),
}));

vi.mock('../api', () => ({
  meQuery: () => ({
    queryKey: ['me'],
    queryFn: async () => ({
      staffId: 'staff-1',
      roleKey: fake.roleKey,
      permissions: fake.permissions,
    }),
  }),
  signOut: async () => {},
}));

vi.mock('@tanstack/react-router', () => ({
  Outlet: () => null,
  useRouter: () => ({ navigate: fake.navigate }),
  useRouterState: ({ select }: { select: (s: { location: { pathname: string } }) => unknown }) =>
    select({ location: { pathname: '/tenants' } }),
}));

const { StaffShell } = await import('./shell');

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

let host: HTMLElement;
let root: Root;
let client: QueryClient;

/** Renders the shell for a staff session with these permissions; the hrefs of its sidebar links. */
async function entries(permissions: string[], roleKey = 'custom'): Promise<string[]> {
  fake.permissions = permissions;
  fake.roleKey = roleKey;
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>
          <StaffShell />
        </I18nextProvider>
      </QueryClientProvider>,
    );
  });
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  const sidebar = host.querySelector('[data-slot="sidebar"]');
  expect(sidebar, 'the sidebar').not.toBeNull();
  return [...(sidebar as Element).querySelectorAll('a[href]')].map(
    (a) => a.getAttribute('href') as string,
  );
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  client.clear();
});

const ALWAYS = ['/tenants', '/templates', '/upgrades', '/email', '/connectors'];
/** The entries that `tenants.read` adds. */
const READER = ['/plans', '/billing-policies', '/trials', '/setting-presets', '/design'];
/** The same with `usage.read`: Limits stands before Design. */
const READER_WITH_LIMITS = [
  '/plans',
  '/billing-policies',
  '/trials',
  '/limits',
  '/setting-presets',
  '/design',
];

/** The permission a procedure of the staff contract names. */
const permissionOf = (path: string): string | undefined =>
  (
    contractToJson(adminContract).procedures.find((p) => p.path === path)?.meta as
      | { permission?: string }
      | undefined
  )?.permission;

describe('the sidebar of the admin app', () => {
  it('offers neither Operations, Service credits nor Staff to a role that holds none of the three', async () => {
    expect(await entries(['tenants.read', 'usage.read'])).toEqual([
      ...ALWAYS,
      ...READER_WITH_LIMITS,
    ]);
  });

  it('offers Plans, Billing policies, Trials and Design to a role that holds tenants.read (the permission of plans.list, billingPolicies.list and design.platformGet)', async () => {
    expect(await entries(['tenants.read'])).toEqual([...ALWAYS, ...READER]);
    expect(permissionOf('billingPolicies.list')).toBe('tenants.read');
  });

  it('does not offer Plans, Billing policies, Trials or Design to a role without tenants.read', async () => {
    expect(await entries(['usage.read'])).toEqual([...ALWAYS, '/limits']);
  });

  it.each([
    ['usage.read', '/limits'],
    ['jobs.read', '/operations'],
    ['credits.read', '/credits'],
    ['automations.read', '/automations'],
    ['staff.manage', '/staff'],
  ])('offers the entry of %s, and only that one, to a role that holds it', async (name, href) => {
    expect(await entries([name])).toEqual([...ALWAYS, href]);
  });

  it('offers our catalogue of businesses, then Money, both and nothing else, to a role that holds advertising.read', async () => {
    expect(await entries(['advertising.read'])).toEqual([...ALWAYS, '/catalogue', '/money']);
  });

  it('does not take the manage names for the read names', async () => {
    // `jobs.manage` is the permission of an entry of its own (track TUP5), and of no other.
    expect(await entries(['jobs.manage', 'credits.manage'])).toEqual([
      ...ALWAYS,
      '/personal-switch',
    ]);
  });

  it('offers Personal changes to a role that holds jobs.manage, after Design and before Operations', async () => {
    expect(await entries(['tenants.read', 'jobs.read', 'jobs.manage'])).toEqual([
      ...ALWAYS,
      '/plans',
      '/billing-policies',
      '/trials',
      '/setting-presets',
      '/design',
      '/personal-switch',
      '/operations',
    ]);
    const link = host.querySelector('[data-slot="sidebar"] a[href="/personal-switch"]');
    expect(link?.textContent).toBe('Personal changes');
    // Both procedures of its page name that permission.
    expect(permissionOf('personalSwitch.get')).toBe('jobs.manage');
    expect(permissionOf('personalSwitch.set')).toBe('jobs.manage');
  });

  it('does not offer Personal changes to a role that holds every permission but jobs.manage', async () => {
    const all = contractToJson(adminContract).procedures.flatMap(
      (p) => (p.meta as { permission?: string } | undefined)?.permission ?? [],
    );
    expect(all).toContain('jobs.manage');
    const others = [...new Set(all)].filter((name) => name !== 'jobs.manage');
    const offered = await entries(others, 'owner');
    expect(offered).toContain('/operations');
    expect(offered).not.toContain('/personal-switch');
  });

  it('offers all eight, in order, to a role that holds the three', async () => {
    expect(await entries(['jobs.read', 'credits.read', 'staff.manage'], 'owner')).toEqual([
      ...ALWAYS,
      '/operations',
      '/credits',
      '/staff',
    ]);
  });

  // Connectors has no condition of its own in the shell. That is right only while its page reads
  // through the permission `staff.me` names: the router loads `staff.me` before the shell, so a
  // role without that permission never gets a sidebar, and no role is offered an entry whose page
  // would only answer "not allowed". A permission of its own for `connectorTypes.list` needs a
  // condition in the shell, as Operations has.
  it('offers Connectors without a condition because its page needs the permission of staff.me', () => {
    expect(permissionOf('connectorTypes.list')).toBe('tenants.read');
    expect(permissionOf('staff.me')).toBe(permissionOf('connectorTypes.list'));
  });

  // Email (track T09C) has no condition either, for the same reason: its page reads the two
  // reading procedures of `emailOps`, which name the permission of `staff.me`.
  it('offers Email without a condition because its page needs the permission of staff.me', () => {
    expect(permissionOf('emailOps.domains')).toBe(permissionOf('staff.me'));
    expect(permissionOf('emailOps.paused')).toBe(permissionOf('staff.me'));
  });

  it('offers "Your passkeys" in the user menu of every role', async () => {
    await entries([]);
    await act(async () => {
      host
        .querySelector('[data-slot="user-menu"]')
        ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items.map((item) => item.textContent)).toEqual(['Your passkeys', 'Sign out']);
    await act(async () => items[0]?.click());
    expect(fake.navigate).toHaveBeenCalledWith({ to: '/passkeys' });
  });

  it('labels Billing policies from the catalog', async () => {
    await entries(['tenants.read']);
    const link = host.querySelector('[data-slot="sidebar"] a[href="/billing-policies"]');
    expect(link?.textContent).toBe('Billing policies');
  });

  it('labels Limits from the catalog; its permission is that of limits.report', async () => {
    await entries(['usage.read']);
    const link = host.querySelector('[data-slot="sidebar"] a[href="/limits"]');
    expect(link?.textContent).toBe('Limits');
    expect(permissionOf('limits.report')).toBe('usage.read');
  });

  it('labels the three entries from the catalog', async () => {
    await entries(['jobs.read', 'credits.read', 'staff.manage'], 'owner');
    const label = (href: string) =>
      host.querySelector(`[data-slot="sidebar"] a[href="${href}"]`)?.textContent;
    expect(label('/operations')).toBe(i18n.t('admin:operations.nav'));
    expect(label('/credits')).toBe(i18n.t('admin:credits'));
    expect(label('/staff')).toBe(i18n.t('admin:staff'));
  });
});
