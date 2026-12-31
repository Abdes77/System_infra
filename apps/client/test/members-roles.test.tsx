// The members page (T20BS03, item 8): the roles a member can be given are the member roles. A role
// of the customer portal is offered neither in the invitation form nor in the dialog that changes
// roles; its name is still shown where a member holds one. The API is stubbed; the catalog is the
// real English one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { followOwner } from '@erp/runtime';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { queryClient } from '../src/api';
import { MembersPage } from '../src/views/settings/members';

const stub = vi.hoisted(() => {
  const roles = [
    { id: 'r-sales', name: { en: 'Sales' } },
    { id: 'r-customer', name: { en: 'Customer' }, audience: 'portal' },
    { id: 'r-viewer', name: { en: 'Viewer' } },
  ];
  return {
    roles,
    setRoles: vi.fn(),
    members: [
      {
        userId: 'u2',
        name: 'Bea',
        email: 'bea@example.test',
        roleIds: ['r-viewer', 'r-customer'],
        joinedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
  };
});

vi.mock('../src/api', async () => {
  const { QueryClient, queryOptions } = await import('@tanstack/react-query');
  return {
    errorCode: (e: unknown) => (e as { code?: string } | null)?.code,
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    meQuery: () =>
      queryOptions({
        queryKey: ['me'],
        queryFn: async () => ({
          user: { id: 'u1' },
          features: [] as string[],
          grants: { manageMembers: true },
        }),
      }),
    configQuery: () =>
      queryOptions({
        queryKey: ['config'],
        queryFn: async () => ({ config: { roles: stub.roles } }),
      }),
    brandingQuery: () => queryOptions({ queryKey: ['branding'], queryFn: async () => null }),
    onAppEvent: () => () => {},
    api: {
      members: {
        setRoles: (input: unknown) => stub.setRoles(input),
        remove: async () => ({ userId: 'u2' }),
        list: async () => ({
          members: stub.members,
          invitations: [],
          seats: { used: 1, limit: null },
        }),
      },
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));
const i18n = await initI18n({
  lang: 'en',
  fetcher: async () => ({ ok: true, json: async () => en }),
  loadPath: '/locales/{{lng}}.json',
});

let host: HTMLElement;
let root: Root;

beforeEach(async () => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const router = createRouter({
    routeTree: createRootRoute({ component: MembersPage }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router as never} />
        </QueryClientProvider>
      </I18nextProvider>,
    );
  });
  for (let i = 0; i < 6; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const offered = (prefix: string) =>
  [...document.querySelectorAll(`label[for^="${prefix}-"]`)].map((l) => l.textContent);

it('offers only the roles of members, in the invitation and in the dialog', async () => {
  expect(offered('invite-role')).toEqual(['Sales', 'Viewer']);
  const change = [...host.querySelectorAll('button')].find(
    (b) => b.textContent === en.shell.members.changeRoles,
  );
  await act(async () => change?.click());
  expect(offered('edit-role')).toEqual(['Sales', 'Viewer']);
});

it('still names a portal role a member holds', () => {
  expect(host.querySelector('[data-slot="member-roles"]')?.textContent).toBe('Viewer, Customer');
});

const pressed = async (name: string) => {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent === name);
  await act(async () => button?.click());
  for (let i = 0; i < 3; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};
const dialogText = () => document.querySelector('[data-slot="dialog-content"]')?.textContent ?? '';

it('leaves a portal role an old row holds out of what the next save sends', async () => {
  stub.setRoles.mockResolvedValue({ userId: 'u2', roleIds: ['r-viewer'] });
  await pressed(en.shell.members.changeRoles);
  // Nothing was touched, and the save is open all the same.
  await pressed(en.shell.members.saveRoles);
  expect(stub.setRoles).toHaveBeenLastCalledWith({ userId: 'u2', roleIds: ['r-viewer'] });
});

it('says that a role for customers cannot be given to a colleague', async () => {
  stub.setRoles.mockRejectedValue(
    Object.assign(new Error('no'), {
      code: 'VALIDATION',
      data: { issues: [{ path: 'roleIds', code: 'portal_role' }] },
    }),
  );
  await pressed(en.shell.members.changeRoles);
  await pressed(en.shell.members.saveRoles);
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(
    en.shell.members.errors.portalRole,
  );
});

const links = en.shell.members.removeLinks.replace('{{name}}', 'Bea');

it('does not speak of public links without portal.links', async () => {
  await pressed(en.shell.members.remove);
  expect(dialogText()).toContain('Remove Bea?');
  expect(dialogText()).not.toContain(links);
});

it('says that the public links a removed member made end, with portal.links', async () => {
  await act(async () => {
    queryClient.setQueryData(['me'], {
      user: { id: 'u1' },
      features: ['portal.links'],
      grants: { manageMembers: true },
    });
  });
  await pressed(en.shell.members.remove);
  expect(dialogText()).toContain(links);
});

it('a change that fails after somebody else signed in puts no listing of the first back', async () => {
  let fail = (_error: Error) => {};
  stub.setRoles.mockImplementation(
    () =>
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
  );
  const press = async (text: string) => {
    const button = [...document.querySelectorAll('button')].find((b) => b.textContent === text);
    await act(async () => button?.click());
  };
  const user = (id: string) => ({
    user: { id },
    tenant: { id: 't1' },
    features: [],
    grants: { manageMembers: true },
  });
  // As the app's client does it.
  followOwner(queryClient, {
    owner: user('u1'),
    forget: (client) =>
      void client.resetQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'me' }),
  });
  await press(en.shell.members.changeRoles);
  await act(async () => document.querySelector<HTMLElement>('#edit-role-r-sales')?.click());
  await press(en.shell.members.saveRoles);
  expect(stub.setRoles).toHaveBeenCalledTimes(1);

  // The second may see other members.
  stub.members = [{ ...stub.members[0], userId: 'u3', name: 'Cem' } as never];
  await act(async () => {
    queryClient.setQueryData(['me'], user('u9'));
  });
  const states: string[] = [];
  const stop = queryClient.getQueryCache().subscribe(() => {
    states.push(JSON.stringify(queryClient.getQueryData(['members']) ?? null));
  });
  await act(async () => fail(new Error('no')));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
  stop();
  expect(states.filter((s) => s.includes('Bea'))).toEqual([]);
  expect(JSON.stringify(queryClient.getQueryData(['members']))).toContain('Cem');
});
