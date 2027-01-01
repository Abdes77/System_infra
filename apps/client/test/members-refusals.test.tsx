// The members page when the server refuses roles (TUI02S08b): the sentence stands at the role, in
// the dialog that changes roles and in the invitation form; the dialog stays open until the server
// agreed, with what was chosen. The API is stubbed; the catalog is the real English one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { I18nextProvider, initI18n } from '@erp/i18n';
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

const stub = vi.hoisted(() => ({
  setRoles: vi.fn(),
  invite: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('../src/api', async () => {
  const { QueryClient, queryOptions } = await import('@tanstack/react-query');
  const member = (userId: string, name: string, roleIds: string[]) => ({
    userId,
    name,
    email: `${name.toLowerCase()}@example.test`,
    roleIds,
    joinedAt: '2026-01-01T00:00:00.000Z',
  });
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
        queryFn: async () => ({
          config: {
            roles: [
              { id: 'r-admin', name: { en: 'Admin' } },
              { id: 'r-sales', name: { en: 'Sales' } },
              { id: 'r-viewer', name: { en: 'Viewer' } },
              { id: 'r-customer', name: { en: 'Customer' }, audience: 'portal' },
            ],
            recordTypes: [{ id: 't1', fields: [{ id: 'f1', key: 'pay', name: { en: 'Pay' } }] }],
          },
        }),
      }),
    brandingQuery: () => queryOptions({ queryKey: ['branding'], queryFn: async () => null }),
    onAppEvent: () => () => {},
    api: {
      members: {
        ...stub,
        list: async () => ({
          members: [member('u2', 'Bea', ['r-viewer']), member('u3', 'Cem', ['r-sales'])],
          invitations: [],
          seats: { used: 2, limit: null },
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

const ROLE =
  'You cannot give or take away this role: it holds more than you hold yourself. If it opens a data source, a workflow or an approval, one of your own roles must open it too. If it follows the units or groups of the person, yours must reach as far, or every record where the person has not joined yet or a company directory places them.';
const OTHER =
  'This goes beyond what you may do yourself. If the role opens a data source, a workflow or an approval, one of your own roles must open it too. If it follows the units or groups of the person, yours must reach as far, or every record where the person has not joined yet or a company directory places them.';
const LAST = 'Nobody would be left who can manage members.';
const MANY = 'This person would hold more roles than this workspace allows.';

type Issue = { path: string; code: string; message?: string; fieldId?: string };
const refusal = (...issues: Issue[]) =>
  Object.assign(new Error('Invalid input'), { code: 'VALIDATION', data: { issues } });
const exceeds = (id: string): Issue => ({ path: `roleIds.${id}`, code: 'exceeds_own_rights' });

let host: HTMLElement;
let root: Root;
const settle = async () => {
  for (let i = 0; i < 6; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};
beforeEach(async () => {
  for (const call of Object.values(stub)) call.mockReset().mockResolvedValue({});
  queryClient.clear();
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
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const button = (name: string, within: ParentNode = document) =>
  [...within.querySelectorAll('button')].find((b) => b.textContent === name);
const press = async (name: string, within?: ParentNode) => {
  const found = button(name, within);
  if (!found) throw new Error(`no button ${name}`);
  found.focus();
  await act(async () => found.click());
  await settle();
};
const box = (id: string) => document.getElementById(id) as HTMLElement;
const choose = async (id: string) => {
  await act(async () => box(id).click());
};
const chosen = (prefix: string) =>
  [...document.querySelectorAll(`button[id^="${prefix}-"][data-state="checked"]`)].map((b) => b.id);
const described = (id: string) =>
  document.getElementById(box(id).getAttribute('aria-describedby') ?? '')?.textContent;
const alerts = (within: ParentNode | null) =>
  [...(within?.querySelectorAll('[role="alert"]') ?? [])].map((a) => a.textContent);
const change = async (member: string) => {
  const row = host.querySelector(`[data-member="${member}@example.test"]`) as HTMLElement;
  await press('Change roles', row);
};

describe('the dialog that changes roles', () => {
  it('says a refused role under its checkbox and keeps the choice and the focus', async () => {
    stub.setRoles.mockRejectedValueOnce(refusal(exceeds('r-admin'), exceeds('r-viewer')));
    await change('bea');
    await choose('edit-role-r-admin');
    await choose('edit-role-r-viewer');
    await press('Save roles');
    expect(stub.setRoles).toHaveBeenCalledWith({ userId: 'u2', roleIds: ['r-admin'] });
    expect(described('edit-role-r-admin')).toBe(ROLE);
    expect(described('edit-role-r-viewer')).toBe(ROLE);
    expect(box('edit-role-r-sales').hasAttribute('aria-describedby')).toBe(false);
    expect(alerts(dialog())).toEqual([ROLE, ROLE]);
    expect(chosen('edit-role')).toEqual(['edit-role-r-admin']);
    expect(document.activeElement).toBe(button('Save roles'));
    // Nothing of it stands on the page behind.
    expect(alerts(host)).toEqual([]);
    expect(host.querySelector('[data-member="bea@example.test"]')?.textContent).toContain('Viewer');
  });

  it('names the field that a role would open beside the others, unless it is hidden', async () => {
    const opens = { ...exceeds('r-admin'), message: 'field_opened' };
    stub.setRoles.mockRejectedValueOnce(refusal({ ...opens, fieldId: 'f1' }));
    await change('bea');
    await choose('edit-role-r-admin');
    await press('Save roles');
    expect(described('edit-role-r-admin')).toContain('see or change the field “Pay” where you may');
    stub.setRoles.mockRejectedValueOnce(refusal(opens));
    await press('Save roles');
    expect(described('edit-role-r-admin')).toContain('a field that is hidden from you');
  });

  it('tries again: the sentence of a changed role goes, and the dialog when it is saved', async () => {
    stub.setRoles.mockRejectedValueOnce(refusal(exceeds('r-admin'), exceeds('r-viewer')));
    await change('bea');
    await choose('edit-role-r-admin');
    await choose('edit-role-r-viewer');
    await press('Save roles');
    await choose('edit-role-r-admin');
    expect(alerts(dialog())).toEqual([ROLE]);
    await choose('edit-role-r-viewer');
    await choose('edit-role-r-sales');
    expect(alerts(dialog())).toEqual([]);
    await press('Save roles');
    expect(stub.setRoles).toHaveBeenLastCalledWith({
      userId: 'u2',
      roleIds: ['r-viewer', 'r-sales'],
    });
    expect(dialog()).toBeNull();
    // Opened again it holds nothing of the refusal.
    await change('bea');
    expect(alerts(dialog())).toEqual([]);
  });

  it('drops what Check access kept, so that it is not answered from before the change', async () => {
    const list = ['access', 'viewers', 'type', 'record'];
    queryClient.setQueryData(list, { pages: [], pageParams: [] });
    await change('bea');
    await choose('edit-role-r-sales');
    await press('Save roles');
    expect(queryClient.getQueryState(list)?.isInvalidated).toBe(true);
  });

  it.each([
    [[{ path: 'roleIds', code: 'last_admin' }], LAST],
    [[{ path: 'roleIds', code: 'out_of_range' }], MANY],
    // A role that is not among the choices is not named.
    [[exceeds('r-gone')], OTHER],
    [[exceeds('r-customer')], OTHER],
    [[{ path: 'roleIds', code: 'made_up_yesterday' }], 'The change was not saved. Try again.'],
  ])('says %j above the list', async (issues, sentence) => {
    stub.setRoles.mockRejectedValueOnce(refusal(...(issues as Issue[])));
    await change('bea');
    await choose('edit-role-r-sales');
    await press('Save roles');
    expect(alerts(dialog())).toEqual([sentence]);
    const list = box('edit-role-r-admin');
    const alert = dialog()?.querySelector('[role="alert"]') as HTMLElement;
    expect(alert.compareDocumentPosition(list)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(dialog()?.textContent).not.toMatch(/r-gone|Customer|roleIds|last_admin|out_of_range/);
  });

  it('stays open and takes nothing in while it saves', async () => {
    let answer = (_value: unknown) => {};
    stub.setRoles.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await change('bea');
    await choose('edit-role-r-sales');
    await press('Save roles');
    expect(dialog()?.querySelector('[role="status"]')?.textContent).toBe('Saving…');
    expect((box('edit-role-r-admin') as HTMLButtonElement).disabled).toBe(true);
    await press('Save roles');
    expect(stub.setRoles).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(button('Save roles'));
    await act(async () => answer({}));
    await settle();
    expect(dialog()).toBeNull();
  });

  it('closed and opened again for the same person while it saves, it is the dialog it was', async () => {
    let refuse = (_error: unknown) => {};
    stub.setRoles.mockReturnValueOnce(new Promise((_resolve, reject) => (refuse = reject)));
    await change('bea');
    await choose('edit-role-r-admin');
    await press('Save roles');
    await press('Cancel');
    await change('bea');
    expect(dialog()?.querySelector('[role="status"]')?.textContent).toBe('Saving…');
    await act(async () => refuse(refusal(exceeds('r-admin'))));
    await settle();
    // The refusal stands at the role, which is a choice and not yet held: it can be sent again.
    expect(described('edit-role-r-admin')).toBe(ROLE);
    expect(chosen('edit-role')).toEqual(['edit-role-r-admin', 'edit-role-r-viewer']);
    expect(alerts(host)).toEqual([]);
    expect((button('Save roles') as HTMLButtonElement).disabled).toBe(false);
    // Taken back, there is nothing to save: the person holds what they held.
    await choose('edit-role-r-admin');
    expect((button('Save roles') as HTMLButtonElement).disabled).toBe(true);
    expect(stub.setRoles).toHaveBeenCalledTimes(1);
  });

  it('a refusal that comes after the dialog was closed stands on the page, not in the next one', async () => {
    let refuse = (_error: unknown) => {};
    stub.setRoles.mockReturnValueOnce(new Promise((_resolve, reject) => (refuse = reject)));
    await change('bea');
    await choose('edit-role-r-admin');
    await press('Save roles');
    await press('Cancel');
    await change('cem');
    await act(async () => refuse(refusal(exceeds('r-admin'))));
    await settle();
    expect(dialog()?.textContent).toContain('Roles of Cem');
    expect(alerts(dialog())).toEqual([]);
    expect(chosen('edit-role')).toEqual(['edit-role-r-sales']);
    expect(alerts(host)).toEqual([OTHER]);
  });
});

describe('the invitation form', () => {
  const fill = async (...roles: string[]) => {
    const input = box('invite-email') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        input,
        'dora@example.test',
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    for (const role of roles) await choose(`invite-role-${role}`);
  };

  it('says a refused role under its checkbox, and more roles than allowed above them', async () => {
    stub.invite.mockRejectedValueOnce(
      refusal(exceeds('r-admin'), { path: 'roleIds', code: 'out_of_range' }),
    );
    await fill('r-admin', 'r-sales');
    await press('Send invitation');
    expect(alerts(host)).toEqual([MANY, ROLE]);
    expect(described('invite-role-r-admin')).toBe(ROLE);
    expect(chosen('invite-role')).toEqual(['invite-role-r-admin', 'invite-role-r-sales']);
    expect((box('invite-email') as HTMLInputElement).value).toBe('dora@example.test');
    expect(document.activeElement).toBe(button('Send invitation'));

    await choose('invite-role-r-admin');
    expect(alerts(host)).toEqual([]);
    await press('Send invitation');
    expect(stub.invite).toHaveBeenLastCalledWith({
      email: 'dora@example.test',
      roleIds: ['r-sales'],
    });
    expect(host.textContent).toContain('Invitation sent to dora@example.test.');
  });

  it('takes nothing in while it sends', async () => {
    let answer = (_value: unknown) => {};
    stub.invite.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await fill('r-sales');
    await press('Send invitation');
    const input = box('invite-email') as HTMLInputElement;
    expect((box('invite-role-r-admin') as HTMLButtonElement).disabled).toBe(true);
    expect(input.readOnly).toBe(true);
    await choose('invite-role-r-admin');
    expect(chosen('invite-role')).toEqual(['invite-role-r-sales']);
    expect(document.activeElement).toBe(button('Send invitation'));
    await act(async () => answer({}));
    await settle();
    expect((box('invite-role-r-admin') as HTMLButtonElement).disabled).toBe(false);
    expect(input.readOnly).toBe(false);
    expect(input.value).toBe('');
  });

  it('says what is not about the roles at the head of the page, as before', async () => {
    stub.invite.mockRejectedValueOnce(refusal({ path: 'email', code: 'already_invited' }));
    await fill('r-sales');
    await press('Send invitation');
    expect(alerts(host)).toEqual(['That address has an open invitation already.']);
    expect(host.querySelector('form [role="alert"]')).toBeNull();
  });
});

it('a removal that would leave nobody who manages members says so', async () => {
  stub.remove.mockRejectedValueOnce(refusal({ path: 'userId', code: 'last_admin' }));
  const row = host.querySelector('[data-member="bea@example.test"]') as HTMLElement;
  await press('Remove', row);
  await press('Remove', dialog() as HTMLElement);
  expect(alerts(host)).toEqual([LAST]);
});
