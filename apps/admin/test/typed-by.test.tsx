// The reason of a resumed tenant's mail and the note of a month's availability belong to the staff
// member who typed them (order 501, point 3; the support form: support-reason.test.tsx): each is
// sent with who that is, and when the staff API answers that somebody else is signed in by now, the
// page is drawn anew for that one. What refuses another's session is the server
// (packages/server-admin/test); that the page keeps who typed apart from who it knows now is a
// second layer these cases cannot tell apart, since `Root` draws a page anew for each. The console's own query client and its real `Root`; the staff
// API is a fake.
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fake = vi.hoisted(() => ({
  api: {
    staff: { me: vi.fn() },
    emailOps: { domains: vi.fn(), paused: vi.fn(), resume: vi.fn() },
    credits: { months: vi.fn(), schedule: vi.fn(), setUptime: vi.fn() },
  },
}));
vi.mock('@orpc/client', () => ({ createORPCClient: () => fake.api }));

const { forgetSession, queryClient } = await import('../src/api');
const { Root: AppRoot } = await import('../src/views/root');
const { EmailPage } = await import('../src/routes/email/page');
const { CreditsPage } = await import('../src/routes/credits/page');

const permissions = ['tenants.read', 'tenants.write', 'credits.read', 'credits.manage'];
const meOf = (staffId: string) => ({ staffId, roleKey: 'owner', permissions });
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => ({}) }) });
let host: HTMLElement;
let root: Root;
/** Whose session the browser holds now. */
let signedIn = 's1';

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 10)));

async function open(component: () => React.ReactNode): Promise<void> {
  signedIn = 's1';
  const answer = async (input: { staffId?: string }) => {
    if (input.staffId === signedIn) return { ok: true, month: '2026-11' };
    throw Object.assign(new Error('other staff'), { code: 'CONFLICT' });
  };
  fake.api.staff.me.mockImplementation(async () => meOf(signedIn));
  fake.api.emailOps.domains.mockResolvedValue({
    items: [],
    nextCursor: null,
    total: 0,
    byStatus: { pending: 0, verified: 0, failed: 0 },
  });
  fake.api.emailOps.paused.mockResolvedValue({
    items: [
      { tenantId: 't1', tenantName: 'Acme', pausedAt: '2026-12-01T00:00:00Z', pausedReason: 'x' },
    ],
  });
  fake.api.emailOps.resume.mockReset().mockImplementation(answer);
  fake.api.credits.months.mockResolvedValue({ items: [], nextCursor: null });
  fake.api.credits.schedule.mockResolvedValue({ bands: [] });
  fake.api.credits.setUptime.mockReset().mockImplementation(answer);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ design: 'default' }))),
  );
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const rootRoute = createRootRoute({ component: AppRoot });
  const page = createRoute({ getParentRoute: () => rootRoute, path: '/', component });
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
}
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  forgetSession();
  queryClient.clear();
  vi.unstubAllGlobals();
});

async function type(selector: string, text: string): Promise<void> {
  await act(async () => {
    const field = document.querySelector(selector) as HTMLInputElement | HTMLTextAreaElement;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set?.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function click(find: () => HTMLElement | null | undefined): Promise<void> {
  await act(async () => find()?.click());
  await settle();
}

const resumeButton = () => host.querySelector<HTMLElement>('[data-slot="email-paused"] button');
const lastButton = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')];
const confirm = () => lastButton().find((b) => /resume/i.test(b.textContent ?? ''));

describe('the reason of a resumed tenant', () => {
  it('goes out with who typed it; refused, the page is the next one’s, without the text', async () => {
    await open(EmailPage);
    await click(resumeButton);
    await type('#resume-reason-t1', 'Typed by the first');
    signedIn = 's2';
    await click(confirm);
    expect(fake.api.emailOps.resume.mock.calls.map(([input]) => input)).toEqual([
      { tenantId: 't1', reason: 'Typed by the first', staffId: 's1' },
    ]);
    expect(queryClient.getQueryData(['me'])).toEqual(meOf('s2'));
    await click(resumeButton);
    await type('#resume-reason-t1', 'Typed by the second');
    await click(confirm);
    expect(fake.api.emailOps.resume.mock.calls.at(-1)?.[0]).toMatchObject({
      reason: 'Typed by the second',
      staffId: 's2',
    });
  });
});

describe('the note of a month', () => {
  it('goes out with who typed it; refused, the page is the next one’s, without the text', async () => {
    await open(CreditsPage);
    const save = () =>
      host.querySelector<HTMLElement>('[data-slot="credit-uptime"] [type="submit"]');
    await type('#credit-month', '2026-11');
    await type('#credit-availability', '99.5');
    await type('#credit-note', 'Typed by the first');
    signedIn = 's2';
    await click(save);
    expect(fake.api.credits.setUptime.mock.calls.map(([input]) => input)).toEqual([
      { month: '2026-11', availabilityPct: 99.5, note: 'Typed by the first', staffId: 's1' },
    ]);
    expect(queryClient.getQueryData(['me'])).toEqual(meOf('s2'));
    expect(host.querySelector<HTMLInputElement>('#credit-note')?.value).toBe('');
  });
});
