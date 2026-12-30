// The billing line of a customer's overview: what it says of a subscription that is over or set to end
// (review E3 of 24 December 2026), and that every other customer reads as before.
import type { TenantDetail } from '@erp/api-contract-admin';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OverviewTab } from '../src/views/tenants/overview';
import { accessProblems, mount } from './staff-page';

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useNavigate: () => async () => {},
}));
vi.mock('../src/api', () => ({ api: {}, issuesOf: () => [] }));

const AT = '2027-01-07T09:30:00.000Z';
const time = new Date(AT).toLocaleString('en');
type Billing = TenantDetail['billing'];
const paying: Billing = {
  pastDueSince: null,
  graceDays: 14,
  graceUntil: null,
  locked: false,
  billingUserId: null,
};

let page: Awaited<ReturnType<typeof mount>> | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
});

async function said(billing: Partial<Billing>): Promise<string | null | undefined> {
  const tenant: TenantDetail = {
    id: 't1',
    name: 'Globex Holdings',
    subdomain: 'globex',
    status: 'active',
    planKey: 'pro',
    planName: 'Pro',
    createdAt: '2026-12-01T00:00:00.000Z',
    closedAt: null,
    hostnames: [],
    billing: { ...paying, ...billing },
    features: [],
    limits: {},
    members: [],
    config: null,
  };
  page = await mount(<OverviewTab tenant={tenant} canClose={false} />);
  expect(accessProblems(page.host)).toEqual([]);
  const label = [...page.host.querySelectorAll('dt')].find((dt) => dt.textContent === 'Billing');
  return label?.nextElementSibling?.textContent;
}

describe('the billing line of the overview', () => {
  it.each<[string, Partial<Billing>, string]>([
    ['a paying, free or trial customer, or an older server', {}, 'No payment is overdue'],
    ['closed, and nothing is owed', { locked: true }, 'No payment is overdue'],
    [
      'closed after its subscription ended',
      { locked: true, subscription: { ended: true, at: AT } },
      `No subscription any more (ended ${time})`,
    ],
    [
      'ended',
      { subscription: { ended: true, at: AT } },
      `No subscription any more (ended ${time})`,
    ],
    [
      'ended, time unknown',
      { subscription: { ended: true, at: null } },
      'No subscription any more',
    ],
    [
      'cancelled and still running',
      { subscription: { ended: false, at: AT } },
      `The subscription ends on ${time}; nothing is charged after that`,
    ],
    [
      'overdue and cancelled',
      { pastDueSince: AT, subscription: { ended: false, at: AT } },
      `Payment overdue since ${time}`,
    ],
    [
      'locked and ended',
      { pastDueSince: AT, locked: true, subscription: { ended: true, at: AT } },
      'Locked: payment is overdue',
    ],
  ])('%s', async (_name, billing, text) => {
    expect(await said(billing)).toBe(text);
  });
});
