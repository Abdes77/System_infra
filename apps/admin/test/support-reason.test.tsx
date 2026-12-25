// The reason of a support sign-in belongs to the staff member who typed it (order 501, point 3):
// two staff members in one browser share the session, and the page learns of the second one only
// from its next `me`. The console's own query client, its real `Root` and the real members tab; the
// staff API is a fake that answers as `support.start` does.
import type { TenantDetail } from '@erp/api-contract-admin';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  api: { staff: { me: vi.fn() }, support: { start: vi.fn() } },
}));
vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));

const { forgetSession, meQuery, queryClient } = await import('../src/api');
const { Root: AppRoot } = await import('../src/views/root');
const { MembersTab } = await import('../src/views/tenants/members');

const meOf = (staffId: string) => ({
  staffId,
  roleKey: 'support',
  permissions: ['support.signin'],
});
const tenant = {
  id: 't1',
  members: [{ userId: 'u1', name: 'Ann', email: 'ann@x.test', joinedAt: '2026-12-01T00:00:00Z' }],
} as unknown as TenantDetail;
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => ({}) }) });
const open = vi.fn();
let host: HTMLElement;
let root: Root;
/** Whose session the browser holds now. */
let signedIn: string;

function Page() {
  const me = useQuery(meQuery());
  return <MembersTab tenant={tenant} canSignInAs staffId={me.data?.staffId ?? null} />;
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
const reason = () => document.querySelector<HTMLInputElement>('#support-reason');

async function openForm(): Promise<void> {
  await act(async () => host.querySelector<HTMLButtonElement>('[data-member] button')?.click());
  expect(reason()).not.toBeNull();
}
async function type(text: string): Promise<void> {
  await act(async () => {
    const input = reason() as HTMLInputElement;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    set?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const submit = () =>
  act(async () =>
    reason()?.closest('form')?.querySelector<HTMLButtonElement>('[type="submit"]')?.click(),
  );

beforeEach(async () => {
  signedIn = 's1';
  open.mockReset();
  fake.api.staff.me.mockReset().mockImplementation(async () => meOf(signedIn));
  fake.api.support.start.mockReset().mockImplementation(async (input: { staffId: string }) => {
    if (input.staffId === signedIn) return { url: 'https://acme.test/link' };
    throw Object.assign(new Error('other staff'), {
      code: 'CONFLICT',
      data: { reason: 'other_staff' },
    });
  });
  vi.stubGlobal('open', open);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ design: 'default' }))),
  );
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const rootRoute = createRootRoute({ component: AppRoot });
  const page = createRoute({ getParentRoute: () => rootRoute, path: '/', component: Page });
  const router = createRouter({
    routeTree: rootRoute.addChildren([page]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  queryClient.setQueryData(['me'], meOf('s1'));
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router as never} />
        </I18nextProvider>
      </QueryClientProvider>,
    );
  });
  await settle();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  forgetSession();
  queryClient.clear();
  vi.unstubAllGlobals();
});

describe('the reason of a support sign-in', () => {
  it('goes out with the staff member who typed it, and opens the workspace', async () => {
    await openForm();
    await type(' Ticket 1 ');
    await submit();
    await settle();
    expect(fake.api.support.start.mock.calls.map(([input]) => input)).toEqual([
      { tenantId: 't1', userId: 'u1', reason: 'Ticket 1', staffId: 's1' },
    ]);
    expect(open).toHaveBeenCalledTimes(1);
    expect(reason()).toBeNull();
  });

  it('typed before somebody else signed in: still named as the first one’s, and the page is the second one’s', async () => {
    await openForm();
    await type('Typed by the first');
    signedIn = 's2';
    await submit();
    await settle();
    expect(fake.api.support.start.mock.calls.map(([input]) => input.staffId)).toEqual(['s1']);
    expect(open).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(['me'])).toEqual(meOf('s2'));
    expect(reason()).toBeNull();
    // The second one starts from an empty form, under their own name.
    await openForm();
    expect(reason()?.value).toBe('');
    await type('Typed by the second');
    await submit();
    await settle();
    expect(fake.api.support.start.mock.calls.at(-1)?.[0]).toMatchObject({
      reason: 'Typed by the second',
      staffId: 's2',
    });
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('a form opened by the first stays the first one’s when the console holds another name by then', async () => {
    // The tab alone, with the name handed to it: whoever opened the form is who it is sent for.
    const draw = (staffId: string) =>
      act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <I18nextProvider i18n={i18n}>
              <MembersTab tenant={tenant} canSignInAs staffId={staffId} />
            </I18nextProvider>
          </QueryClientProvider>,
        );
      });
    await draw('s1');
    await openForm();
    await type('Typed by the first');
    signedIn = 's2';
    await draw('s2');
    expect(reason()?.value).toBe('Typed by the first');
    await submit();
    await settle();
    expect(fake.api.support.start.mock.calls.map(([input]) => input.staffId)).toEqual(['s1']);
    expect(open).not.toHaveBeenCalled();
  });

  it('what was typed is gone when the form is closed, also for the next member', async () => {
    await openForm();
    await type('Typed by the first');
    await act(async () => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    await settle();
    expect(reason()).toBeNull();
    await openForm();
    expect(reason()?.value).toBe('');
  });

  it('nobody known to be signed in: the form does not open', async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <I18nextProvider i18n={i18n}>
            <MembersTab tenant={tenant} canSignInAs staffId={null} />
          </I18nextProvider>
        </QueryClientProvider>,
      );
    });
    expect(host.querySelector<HTMLButtonElement>('[data-member] button')?.disabled).toBe(true);
  });

  it.each([
    ['this page knows it', true],
    ['in another tab, unknown to this page', false],
  ])('a link answered after somebody else signed in is not opened: %s', async (_name, known) => {
    let answer = (_link: { url: string }) => {};
    fake.api.support.start.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await openForm();
    await type('Typed by the first');
    await submit();
    signedIn = 's2';
    if (known) {
      await act(async () => {
        queryClient.setQueryData(['me'], meOf('s2'));
      });
    }
    await act(async () => answer({ url: 'https://acme.test/link' }));
    await settle();
    expect(open).not.toHaveBeenCalled();
  });
});
