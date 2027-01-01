// Opening a closed tenant again from its overview. The app's real API client is used; only oRPC's
// link, the part that sends, is a fake under it.
import type { TenantDetail } from '@erp/api-contract-admin';
import { QueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { act, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OverviewTab } from '../src/views/tenants/overview';
import { ReopenTenant } from '../src/views/tenants/reopen';
import {
  accessProblems,
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  field,
  mount,
  refusal,
  refusalAt,
  settle,
  tx,
  type,
} from './staff-page';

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
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useNavigate: () => async () => {},
}));

const CLOSED_AT = '2026-12-01T10:00:00.123Z';
const closed = (over: Partial<TenantDetail> = {}): TenantDetail =>
  ({
    id: 't1',
    name: 'Acme',
    subdomain: 'acme',
    status: 'closed',
    planKey: 'pro',
    planName: 'Pro',
    hostnames: [],
    billing: { locked: true, pastDueSince: null },
    config: null,
    createdAt: '2026-10-01T00:00:00.000Z',
    closedAt: CLOSED_AT,
    reopen: { needsUntil: true, deletionStarted: false },
    ...over,
  }) as unknown as TenantDetail;

/** The staff member signed in now, and what the server answers to the reopening. */
let staffId: string;
let reopened: () => Promise<unknown>;
let stored: TenantDetail;
let page: Awaited<ReturnType<typeof mount>> | undefined;

beforeEach(() => {
  link.sent.length = 0;
  staffId = 's1';
  stored = closed();
  reopened = async () => {
    stored = closed({ status: 'active', closedAt: null, reopen: null });
    return { id: 't1' };
  };
  link.answer = async (path) => {
    if (path === 'staff.me') return { staffId, permissions: ['tenants.write'] };
    if (path === 'tenants.get') return stored;
    if (path === 'tenants.reopen') return reopened();
    throw new Error(`no answer for ${path}`);
  };
});
afterEach(async () => {
  await page?.unmount();
  page = undefined;
});

let redraw: (next: TenantDetail) => void = () => {};
function Overview({
  first,
  canClose,
  canSetTrialEnd,
}: {
  first: TenantDetail;
  canClose: boolean;
  canSetTrialEnd: boolean;
}): ReactNode {
  const [tenant, setTenant] = useState(first);
  redraw = setTenant;
  return <OverviewTab tenant={tenant} canClose={canClose} canSetTrialEnd={canSetTrialEnd} />;
}
async function draw(tenant = stored, canClose = true, canSetTrialEnd = true) {
  page = await mount(
    <>
      <h1 tabIndex={-1}>Acme</h1>
      <Overview first={tenant} canClose={canClose} canSetTrialEnd={canSetTrialEnd} />
    </>,
  );
  return page.host;
}
const sent = () => link.sent.filter((c) => c.path === 'tenants.reopen').map((c) => c.input);
const confirm = () => button(dialog(), tx('reopen.open'));
const until = () => field(dialog(), tx('reopen.until'));
const reason = () => field(dialog(), tx('reopen.reason'));
const problem = () => dialog().querySelector('[role="alert"]')?.textContent;
/** Opens the dialog and fills it in; `at` is local time, as the field takes it. */
async function fill(host: HTMLElement, at = '2099-01-02T03:04') {
  await click(button(host, tx('reopen.open')));
  await type(until(), at);
  await type(reason(), ' They will pay ');
}

describe('a closed tenant', () => {
  it('is opened again with a reason and the new end of its trial, and the page says so', async () => {
    const host = await draw();
    expect(buttonsIn(host, tx('close.open'))).toHaveLength(0);
    await click(button(host, tx('reopen.open')));
    expect(confirm().disabled).toBe(true);
    await type(reason(), ' They will pay ');
    expect(confirm().disabled).toBe(true);
    await type(until(), '2099-01-02T03:04');
    expect(accessProblems(dialog())).toEqual([]);
    await click(confirm());
    expect(sent()).toEqual([
      {
        tenantId: 't1',
        reason: 'They will pay',
        expectedClosedAt: CLOSED_AT,
        until: new Date('2099-01-02T03:04').toISOString(),
      },
    ]);
    await act(async () => redraw(stored));
    await settle();
    expect(dialogs()).toBe(0);
    expect(host.querySelector('[data-slot="overview-said"]')?.textContent).toBe(tx('reopen.said'));
    expect(buttonsIn(host, tx('reopen.open'))).toHaveLength(0);
    expect(buttonsIn(host, tx('close.open'))).toHaveLength(1);
  });

  it('that had no such trial is not asked for an end; an overdue payment is named', async () => {
    stored = closed({
      reopen: { needsUntil: false, deletionStarted: false },
      billing: { locked: true, pastDueSince: '2026-11-01T00:00:00.000Z' } as never,
    });
    const host = await draw();
    await click(button(host, tx('reopen.open')));
    expect(dialog().textContent).toContain(tx('reopen.textOverdue'));
    expect(dialog().querySelector('input')).toBeNull();
    await type(reason(), 'x');
    await click(confirm());
    expect(sent()).toEqual([{ tenantId: 't1', reason: 'x', expectedClosedAt: CLOSED_AT }]);
  });

  it.each([
    ['ends', { ended: false, at: '2026-12-20T10:00:00.000Z' }],
    ['ended', { ended: true, at: null }],
    // Over, and a debt decides: no day is answered, so none is named.
    ['ended', { ended: false, at: null, cancelled: true }],
  ] as const)(
    'says before it opens what happens to its payment: %s',
    async (what, subscription) => {
      stored = closed({
        reopen: { needsUntil: false, deletionStarted: false },
        billing: { locked: true, pastDueSince: null, subscription } as never,
      });
      const host = await draw();
      await click(button(host, tx('reopen.open')));
      const text = dialog().querySelector('[data-slot="reopen-payment"]')?.textContent ?? '';
      const [before = '', after = ''] = tx(`reopen.payment.${what}`).split('{{when}}');
      expect(text.startsWith(before) && text.endsWith(after)).toBe(true);
      expect(text).not.toContain('{{');
      if (what === 'ends') expect(text).toContain('2026');
      expect(accessProblems(dialog())).toEqual([]);
    },
  );

  it.each(['goes_on', 'ends', 'ended', 'pending'])(
    'says after it opened what became of its subscription: %s',
    async (subscription) => {
      stored = closed({ reopen: { needsUntil: false, deletionStarted: false } });
      reopened = async () => ({ id: 't1', subscription });
      const host = await draw();
      await click(button(host, tx('reopen.open')));
      await type(reason(), 'x');
      await click(confirm());
      expect(host.querySelector('[data-slot="overview-said"]')?.textContent).toBe(
        `${tx('reopen.said')} ${tx(`reopen.after.${subscription}`)}`,
      );
    },
  );

  it.each(['ended', undefined])(
    'that stays shut says that nobody can use it yet, not that it reaches its members (%s)',
    async (subscription) => {
      stored = closed({ reopen: { needsUntil: false, deletionStarted: false } });
      reopened = async () => ({ id: 't1', shut: true, subscription });
      const host = await draw();
      await click(button(host, tx('reopen.open')));
      expect(dialog().textContent).not.toContain('Billing tab does not show');
      await type(reason(), 'x');
      await click(confirm());
      const after = subscription ? ` ${tx(`reopen.after.${subscription}`)}` : '';
      expect(host.querySelector('[data-slot="overview-said"]')?.textContent).toBe(
        `${tx('reopen.saidShut')}${after}`,
      );
    },
  );

  it('whose deletion has begun says so and has no button, nor has a role that may not close', async () => {
    stored = closed({ reopen: { needsUntil: true, deletionStarted: true } });
    let host = await draw();
    expect(host.textContent).toContain(tx('reopen.deletionStarted'));
    expect(buttonsIn(host, tx('reopen.open'))).toHaveLength(0);
    await page?.unmount();
    host = await draw(closed(), false);
    expect(buttonsIn(host, tx('reopen.open'))).toHaveLength(0);
  });

  it('whose trial needs a new end says so to a role that may not set one; any other opens for it', async () => {
    let host = await draw(stored, true, false);
    expect(host.textContent).toContain(tx('reopen.needsRight'));
    expect(buttonsIn(host, tx('reopen.open'))).toHaveLength(0);
    await page?.unmount();
    host = await draw(
      closed({ reopen: { needsUntil: false, deletionStarted: false } }),
      true,
      false,
    );
    expect(host.textContent).not.toContain(tx('reopen.needsRight'));
    expect(buttonsIn(host, tx('reopen.open'))).toHaveLength(1);
  });

  it('is not opened for somebody else who signed in meanwhile', async () => {
    const host = await draw();
    await fill(host);
    staffId = 's2';
    await click(confirm());
    expect(sent()).toEqual([]);
    expect(problem()).toBe(tx('pageParts.issue.other_staff'));
  });

  it.each(['stale', 'deletion_started', 'restore_open'])(
    'says why when the server refuses: %s',
    async (why) => {
      reopened = async () => {
        throw refusal('CONFLICT', { reason: why });
      };
      const host = await draw();
      await fill(host);
      await click(confirm());
      expect(problem()).toBe(tx(`reopen.issue.${why}`));
      expect(host.querySelector('[data-slot="overview-said"]')?.textContent).toBe('');
    },
  );

  it('says at the field that the end is over, and keeps what was typed', async () => {
    reopened = async () => {
      throw refusal('VALIDATION', { issues: [{ path: 'until', code: 'not_future' }] });
    };
    const host = await draw();
    await fill(host, '2020-01-02T03:04');
    await click(confirm());
    expect(refusalAt(until())).toBe(tx('reopen.issue.not_future'));
    expect(until().value).toBe('2020-01-02T03:04');
  });

  it('without an answer the tenant is read again: opened all the same, not opened, or not known', async () => {
    const lost = async () => {
      throw new TypeError('Failed to fetch');
    };
    reopened = lost;
    const host = await draw();
    await fill(host);
    await click(confirm());
    expect(problem()).toBe(tx('pageParts.issue.unknown'));

    const answer = link.answer;
    link.answer = async (path, input) => {
      if (path === 'tenants.get') return lost();
      return answer?.(path, input);
    };
    await click(confirm());
    expect(problem()).toBe(tx('reopen.issue.unchecked'));

    link.answer = answer;
    stored = closed({ status: 'active', closedAt: null, reopen: null });
    await click(confirm());
    expect(host.querySelector('[data-slot="overview-said"]')?.textContent).toBe(tx('reopen.said'));
  });

  it.each([
    [refusal('CONFLICT', { reason: 'not_closed' }), 'delete.refused.not_closed'],
    [new TypeError('Failed to fetch'), 'delete.unsure'],
  ])(
    'a deletion that is refused or fails says so, and the tenant is read anew: %s',
    async (error, words) => {
      const answer = link.answer;
      link.answer = async (path, input) => {
        if (path === 'tenants.delete') throw error;
        return answer?.(path, input);
      };
      const host = await draw();
      const open = async () => click(button(host, tx('delete.open')));
      await open();
      await type(field(dialog(), tx('delete.confirmLabel', { subdomain: 'acme' })), 'acme');
      await click(button(dialog(), tx('delete.confirm')));
      expect(problem()).toBe(tx(words));
      const reads = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
      await click(button(dialog(), tx('delete.cancel')));
      expect(reads).toHaveBeenCalledWith({ queryKey: ['tenants'] });
      reads.mockRestore();
      // Begun anew, the dialog tells nothing of before.
      await open();
      expect(problem()).toBeUndefined();
    },
  );

  it('an open tenant shows nothing of it', async () => {
    page = await mount(
      <ReopenTenant
        tenant={closed({ status: 'active', closedAt: null, reopen: null })}
        onSaved={() => {}}
      />,
    );
    expect(page.host.textContent).toBe('');
  });
});

describe('closing a tenant', () => {
  const YES = () => button(dialog(), tx('close.confirm'));
  const open = () => closed({ status: 'active', closedAt: null, reopen: null });

  it('says what happens to the payment before it is done', async () => {
    const host = await draw(open());
    await click(button(host, tx('close.open')));
    expect(dialog().querySelector('[data-slot="close-payment"]')?.textContent).toBe(
      tx('close.payment'),
    );
    expect(accessProblems(dialog())).toEqual([]);
  });

  it.each(['stripe_no_answer', 'stripe_refused', 'stripe_not_found', 'subscription_changed'])(
    'says why when the server refuses: %s',
    async (why) => {
      const others = link.answer;
      link.answer = async (path, input) => {
        if (path !== 'tenants.close') return others?.(path, input);
        throw refusal('CONFLICT', { reason: why, fields: ['sub_1'] });
      };
      const host = await draw(open());
      await click(button(host, tx('close.open')));
      await click(YES());
      expect(problem()).toBe(tx(`close.refused.${why}`).replace('{{subscription}}', 'sub_1'));
      expect(YES().disabled).toBe(false);
    },
  );
});
