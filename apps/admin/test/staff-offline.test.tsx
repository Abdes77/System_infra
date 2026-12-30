// No staff save is sent by itself later, or for somebody else (TUI08): without a connection a save
// of the app's query client fails at once and is said, and the upgrades of many tenants, one call
// each, stop when another member of staff is signed in. The app's real API client; only oRPC's
// link is a fake under it.
import type { TenantDetail } from '@erp/api-contract-admin';
import { I18nextProvider } from '@erp/i18n';
import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
  RouterProvider,
} from '@tanstack/react-router';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../src/api';
import { CreditsMonthPage } from '../src/routes/credits/month';
import { UpgradesPage } from '../src/routes/upgrades/page';
import { OverviewTab } from '../src/views/tenants/overview';
import { button, click, dialog, field, i18n, mount, settle, tx, type } from './staff-page';

const link = vi.hoisted(() => ({
  sent: [] as { path: string; input: unknown }[],
  answer: null as ((path: string, input: unknown) => Promise<unknown>) | null,
}));

vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    call(path: readonly string[], input: unknown): Promise<unknown> {
      const name = path.join('.');
      link.sent.push({ path: name, input });
      return link.answer?.(name, input) ?? Promise.reject(new Error(`no answer for ${name}`));
    }
  },
}));

const sent = (path: string) => link.sent.filter((c) => c.path === path);
let done: (() => Promise<void>) | undefined;

beforeEach(() => {
  link.sent.length = 0;
  link.answer = null;
});
afterEach(async () => {
  onlineManager.setOnline(true);
  await done?.();
  done = undefined;
  queryClient.clear();
});

/** Draws `node` with the app's own query client and a router. */
async function draw(node: ReactNode) {
  const rootRoute = createRootRoute({ component: () => node });
  const router = createRouter({
    routeTree: rootRoute,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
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
  done = async () => {
    await act(async () => root.unmount());
    host.remove();
  };
  return host;
}

const tenant = {
  id: 't1',
  name: 'Acme',
  subdomain: 'acme',
  status: 'active',
  hostnames: [],
  planKey: 'pro',
  billing: { locked: false, pastDueSince: null },
  template: null,
  configVersion: 1,
  createdAt: '2026-12-01T00:00:00.000Z',
  closedAt: null,
} as unknown as TenantDetail;

describe('a staff save without a connection', () => {
  it('fails at once, is said, and is not sent when the connection is back', async () => {
    link.answer = () => Promise.reject(new TypeError('Failed to fetch'));
    const host = await draw(<OverviewTab tenant={tenant} canClose />);
    await click(button(host, tx('close.open')));
    await act(async () => onlineManager.setOnline(false));
    await click(button(dialog(), tx('close.confirm')));
    expect(sent('tenants.close')).toHaveLength(1);
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(tx('close.failed'));
    expect(button(dialog(), tx('close.confirm')).disabled).toBe(false);
    await act(async () => onlineManager.setOnline(true));
    await settle();
    expect(sent('tenants.close')).toHaveLength(1);
  });
});

describe('upgrades of several tenants', () => {
  it('stop when another member of staff is signed in meanwhile', async () => {
    let staffId = 'staff-a';
    const planned = (tenantId: string) => ({
      tenantId,
      ok: true,
      from: { templateId: 'tpl', version: 1 },
      to: { templateId: 'tpl', version: 2 },
      items: [],
      issues: [],
      hasDraft: false,
      draftIssues: [],
    });
    link.answer = async (path, input) => {
      const ids = (input as { tenantIds?: string[] })?.tenantIds ?? [];
      if (path === 'staff.me') {
        return { staffId, roleKey: 'owner', permissions: ['upgrades.run'] };
      }
      if (path === 'templates.list') {
        return { templates: [{ id: 'tpl', key: 'crm', name: 'CRM', latestVersion: 2 }] };
      }
      if (path === 'templates.versions') return { versions: [{ version: 2 }] };
      if (path === 'upgrades.candidates') {
        return {
          tenants: ['t1', 't2'].map((id) => ({ id, name: id, subdomain: id, version: 1 })),
        };
      }
      if (path === 'upgrades.plan') return { results: ids.map(planned) };
      if (path === 'upgrades.apply') {
        // Somebody else signs in, in another tab, while the first tenant is upgraded.
        staffId = 'staff-b';
        const { from, to } = planned(ids[0] as string);
        return { results: [{ tenantId: ids[0], ok: true, from, to }] };
      }
      throw new Error(`no answer for ${path}`);
    };
    // The tabs above the page are links, so it stands in a router.
    const router = createRouter({
      routeTree: createRootRoute(),
      history: createMemoryHistory({ initialEntries: ['/upgrades'] }),
    });
    const page = await mount(
      <RouterContextProvider router={router as never}>
        <UpgradesPage />
      </RouterContextProvider>,
    );
    done = page.unmount;
    const template = page.host.querySelector('select') as HTMLSelectElement;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
      set?.call(template, 'tpl');
      template.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await settle();
    await click(
      page.host.querySelector<HTMLElement>(
        `[aria-label="${tx('upgradesPage.selectAll')}"]`,
      ) as HTMLElement,
    );
    await click(button(page.host, tx('upgradesPage.showChanges')));
    await click(button(page.host, tx('upgradesPage.apply', { count: 2 })));
    await settle();
    expect(
      sent('upgrades.apply').map((c) => (c.input as { tenantIds: string[] }).tenantIds),
    ).toEqual([['t1']]);
  });
});

describe('the credits of a month, page by page', () => {
  it('stop when another member of staff is signed in meanwhile', async () => {
    let staffId = 'staff-a';
    link.answer = async (path) => {
      if (path === 'staff.me') {
        return { staffId, roleKey: 'owner', permissions: ['credits.read', 'credits.manage'] };
      }
      if (path === 'credits.apply') {
        const next = sent(path).length === 1 ? 't1' : sent(path).length === 2 ? 't2' : null;
        // Somebody else signs in, in another tab, while the second page is applied.
        if (next === 't2') staffId = 'staff-b';
        return { applied: 1, failed: [], done: next === null, next };
      }
      if (path === 'credits.months') {
        const state = { held: false, source: 'computed', tenants: 3, totals: [] };
        const at = { computedAt: null, appliedAt: null };
        return {
          items: [{ month: '2026-11', availabilityPct: 99, ...state, ...at }],
          nextCursor: null,
        };
      }
      return { items: [], nextCursor: null };
    };
    const host = await draw(<CreditsMonthPage month="2026-11" />);
    await click(button(host, tx('creditsPage.apply')));
    await click(button(dialog(), tx('creditsPage.applyConfirm')));
    await settle();
    expect(sent('credits.apply').map((c) => c.input)).toEqual([
      { month: '2026-11' },
      { month: '2026-11', after: 't1' },
    ]);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(tx('creditsPage.issue.unknown'));
  });

  it("a reason to waive one is stored as nobody else's who is signed in by then", async () => {
    let staffId = 'staff-a';
    const row = { tenantId: 't1', name: 'Acme', feeMinor: 1000, currency: 'EUR', creditPct: 10 };
    link.answer = async (path) => {
      if (path === 'staff.me') {
        if (staffId === '') throw new TypeError('Failed to fetch');
        return { staffId, roleKey: 'owner', permissions: ['credits.read', 'credits.manage'] };
      }
      if (path === 'credits.waive') return { ok: true };
      if (path === 'credits.months') {
        const month = { month: '2026-11', availabilityPct: 99, held: false, source: 'computed' };
        const more = { tenants: 1, totals: [], computedAt: null, appliedAt: null };
        return { items: [{ ...month, ...more }], nextCursor: null };
      }
      return {
        items: [row].map((r) => ({
          ...r,
          month: '2026-11',
          creditMinor: 100,
          state: 'computed',
          appliedAt: null,
          reason: null,
        })),
        nextCursor: null,
      };
    };
    const host = await draw(<CreditsMonthPage month="2026-11" />);
    await click(button(host, tx('creditsPage.waiveName', { name: 'Acme' })));
    await type(field(dialog(), tx('creditsPage.waiveReason')), 'Agreed on the phone');
    // Unread: the reason stays where it is, and is not kept to be sent later.
    staffId = '';
    await click(button(dialog(), tx('creditsPage.waiveConfirm')));
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
      tx('pageParts.issue.who_unread'),
    );
    // Somebody else: the page is theirs from here on (`followStaff`), the reason is gone.
    staffId = 'staff-b';
    await click(button(dialog(), tx('creditsPage.waiveConfirm')));
    expect(sent('credits.waive')).toEqual([]);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});
