// The members page (T20BS03, item 8): the roles a member can be given are the member roles. A role
// of the customer portal is offered neither in the invitation form nor in the dialog that changes
// roles; its name is still shown where a member holds one. A member is signed out of the workspace
// from the menu of their line, and the sign-in rules are linked while there are some to read
// (TUI01S17). The API is stubbed; the catalog is the real English one.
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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
    policyGet: vi.fn(),
    sessionsEnd: vi.fn(),
    stage: 'ok',
    invite: vi.fn(),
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
          stage: stub.stage,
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
      signin: {
        policyGet: () => stub.policyGet(),
        sessionsEnd: (input: unknown) => stub.sessionsEnd(input),
      },
      members: {
        setRoles: (input: unknown) => stub.setRoles(input),
        invite: (input: unknown) => stub.invite(input),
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

const refusal = (code: string) => Object.assign(new Error(code), { code });

let host: HTMLElement;
let root: Root;

async function settle() {
  for (let i = 0; i < 6; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

async function render() {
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
  await settle();
}

beforeEach(async () => {
  stub.policyGet.mockReset().mockRejectedValue(refusal('NOT_FOUND'));
  stub.sessionsEnd.mockReset();
  await render();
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
  // In the dialog, which stays open with the choice, and nowhere else.
  const alerts = () => [...document.querySelectorAll('[role="alert"]')].map((a) => a.textContent);
  expect(alerts()).toEqual([en.shell.members.errors.portalRole]);
  expect(dialogText()).toContain(en.shell.members.errors.portalRole);
  // Opened again for the same person: nothing of the refusal, and the portal role is still left out.
  await pressed(en.shell.members.cancel);
  await pressed(en.shell.members.changeRoles);
  expect(alerts()).toEqual([]);
  await pressed(en.shell.members.saveRoles);
  expect(stub.setRoles).toHaveBeenLastCalledWith({ userId: 'u2', roleIds: ['r-viewer'] });
});

it('says it at the invitation too', async () => {
  stub.invite.mockRejectedValue(
    Object.assign(new Error('no'), {
      code: 'VALIDATION',
      data: { issues: [{ path: 'roleIds', code: 'portal_role' }] },
    }),
  );
  await act(async () => {
    const email = host.querySelector<HTMLInputElement>('form input[type="email"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
      email,
      'cal@example.test',
    );
    email?.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => host.querySelector('form')?.requestSubmit());
  for (let i = 0; i < 3; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
  const alerts = [...document.querySelectorAll('[role="alert"]')].map((a) => a.textContent);
  expect(alerts).toEqual([en.shell.members.errors.portalRole]);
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

describe('signing a member out of the workspace', () => {
  const text = () => document.body.textContent ?? '';
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const button = (label: string, within: ParentNode = document) =>
    [...within.querySelectorAll('button')].find(
      (b) => b.textContent === label || b.getAttribute('aria-label') === label,
    );
  const line = (email: string) => host.querySelector(`[data-member="${email}"]`) as HTMLElement;
  const again = async () => {
    act(() => root.unmount());
    host.remove();
    queryClient.clear();
    await render();
  };

  beforeEach(async () => {
    const one = { roleIds: ['r-viewer'], joinedAt: '2026-01-01T00:00:00.000Z' };
    stub.members = [
      { ...one, userId: 'u1', name: 'Ada', email: 'ada@example.test' },
      { ...one, userId: 'u2', name: 'Bea', email: 'bea@example.test' },
    ];
    stub.stage = 'ok';
    await again();
  });

  /** Opens Bea's menu and chooses the only entry; the question is open then. */
  async function ask() {
    const more = button('More for Bea') as HTMLElement;
    await act(async () => {
      more.focus();
      more.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await settle();
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items.map((i) => i.textContent)).toEqual(['Sign out of this workspace']);
    await act(async () => items[0]?.click());
    await settle();
  }
  const confirm = async () => {
    await act(async () => button('Sign out', dialog() as HTMLElement)?.click());
    await settle();
  };

  it.each([
    [3, 'Ended 3 sign-ins of Bea.'],
    [1, 'Ended 1 sign-in of Bea.'],
    [0, 'Bea was not signed in.'],
  ])(
    'names the person, says what follows, and that %i sign-ins were ended',
    async (ended, says) => {
      stub.sessionsEnd.mockResolvedValue({ ended });
      await ask();
      const said = dialog()?.textContent ?? '';
      expect(said).toContain('Sign Bea out of this workspace?');
      expect(said).toContain('Bea can sign in again at once.');
      expect(said).toContain('remove them from the workspace');
      expect(stub.sessionsEnd).not.toHaveBeenCalled();
      await confirm();
      expect(stub.sessionsEnd.mock.calls).toEqual([[{ userId: 'u2' }]]);
      expect(dialog()).toBeNull();
      expect(host.querySelector('[role="status"]')?.textContent).toBe(says);
      // The person stays a member, and the keyboard is back at the line.
      expect(line('bea@example.test')).not.toBeNull();
      expect(document.activeElement).toBe(button('More for Bea'));
    },
  );

  it('ends nothing when it is cancelled', async () => {
    await ask();
    await act(async () => button(en.common.cancel, dialog() as HTMLElement)?.click());
    await settle();
    expect(dialog()).toBeNull();
    expect(stub.sessionsEnd).not.toHaveBeenCalled();
  });

  it('says what went wrong', async () => {
    stub.sessionsEnd.mockRejectedValue(refusal('NOT_FOUND'));
    await ask();
    await confirm();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      en.shell.members.errors.notFound,
    );
  });

  it('is not there for oneself, and is there in a read-only workspace', async () => {
    expect(button('More for Ada')).toBeUndefined();
    expect(line('ada@example.test').textContent).not.toContain(en.shell.members.more);
    stub.stage = 'restricted';
    await again();
    expect(button('More for Bea')).toBeDefined();
    expect(text()).not.toContain('More for Ada');
  });
});

describe('the way to the sign-in rules', () => {
  const link = () => host.querySelector('a[href="/settings/sign-in"]');

  it('is there while the rules can be read, and not without', async () => {
    expect(stub.policyGet).toHaveBeenCalledTimes(1);
    expect(link()).toBeNull();
    // It is no problem of this page.
    expect(host.querySelector('[role="alert"]')).toBeNull();
    act(() => root.unmount());
    host.remove();
    queryClient.clear();
    stub.policyGet.mockResolvedValue({ policy: {}, editable: false });
    await render();
    expect(link()?.textContent).toBe(en.shell.members.signInRules);
  });
});
