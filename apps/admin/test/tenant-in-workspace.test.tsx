// The tabs Configuration and Audit of a customer (T12HS11): the staff app reads neither any more. Each says
// where it is, in the customer's workspace after a support sign-in, and its button opens the Members tab,
// where that sign-in is, by mouse and by keyboard. The rollback of an upgrade stays in the first.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  accessProblems,
  button,
  buttonsIn,
  click,
  endCase,
  i18n,
  loadStaff,
  press,
  renderStaff,
  settle,
  staffApi,
  tx,
  until,
} from './care-support';

vi.mock('@orpc/client', async (actual) => ({
  ...(await actual<object>()),
  createORPCClient: (await import('./care-support')).orpcMock.createORPCClient,
}));

const T1 = '11111111-1111-4111-8111-111111111111';
const TENANT = {
  id: T1,
  name: 'Globex Holdings',
  subdomain: 'globex',
  status: 'active',
  planKey: 'pro',
  planName: 'Pro',
  createdAt: '2025-01-02T03:04:05.000Z',
  closedAt: null,
  hostnames: [],
  billing: {
    pastDueSince: null,
    graceDays: 14,
    graceUntil: null,
    locked: false,
    billingUserId: null,
  },
  features: [],
  limits: {},
  members: [{ userId: 'u1', name: 'Ann Member', email: 'ann@globex.test', joinedAt: '2025-02-01' }],
  config: null,
};
const STAFF = ['tenants.read', 'audit.read', 'config.edit', 'support.signin', 'upgrades.run'];
await loadStaff(`/tenants/${T1}`);

let page: Awaited<ReturnType<typeof renderStaff>> | null = null;
afterEach(async () => {
  await endCase();
  page = null;
});

async function open(tab: string, permissions = STAFF) {
  const staff = staffApi({ 'tenants.get': TENANT, 'tenants.plans': { plans: [] } }, permissions);
  page = await renderStaff(`/tenants/${T1}?tab=${tab}`);
  await until(() => expect(shown()).not.toBeNull());
  await settle();
  return staff;
}
const shown = () => document.querySelector<HTMLElement>('[data-slot="in-workspace"]');
const tab = () => document.querySelector<HTMLElement>('[role="tab"][data-state="active"]');
const toMembers = () => button(shown() as HTMLElement, tx('tenant.inWorkspace.toMembers'));

describe.each([
  ['configuration', ['tenantConfig.draftGet', 'tenantConfig.versions', 'tenants.objectNames']],
  ['audit', ['audit.list']],
] as const)('the tab %s', (name, procedures) => {
  it('says where it is in one sentence, and asks for nothing of the customer', async () => {
    const staff = await open(name);
    expect(tab()?.textContent).toBe(tx(`tenant.tabs.${name}`));
    expect(shown()?.querySelector('h2')?.textContent).toBe(tx(`tenant.inWorkspace.${name}`));
    expect(buttonsIn(shown() as HTMLElement, tx('tenant.inWorkspace.toMembers'))).toHaveLength(1);
    for (const path of procedures) expect(staff.count(path), path).toBe(0);
    expect(accessProblems(shown() as HTMLElement)).toEqual([]);
  });

  it.each(['click', 'Enter', ' '])('its button opens the Members tab: %s', async (how) => {
    await open(name);
    toMembers().focus();
    if (how === 'click') await click(toMembers());
    else await press(how);
    await until(() => expect(tab()?.textContent).toBe(tx('tenant.tabs.members')));
    // The button went with its tab: the focus is on the tab that came, not on the page.
    await until(() => expect(document.activeElement).toBe(tab()));
    expect(page?.router.state.location.search).toMatchObject({ tab: 'members' });
    expect(button(document.body, tx('members.signInAs'))).toBeDefined();
  });
});

describe('the two tabs', () => {
  it('keeps the rollback of the newest upgrade', async () => {
    await open('configuration');
    expect(document.querySelector('[data-slot="upgrade-rollback"]')).not.toBeNull();
  });

  it('names the page of the log as the workspace does', async () => {
    await open('audit');
    expect(shown()?.textContent).toContain(i18n.t('access:audit.menu'));
  });
});
