// `/billing-policies` with the app's real API client: only oRPC's link, the part that sends, is a
// fake under it. So a call is what the client really makes of `api.billingPolicies.save(input)`: a
// call that is prepared and never sent, or success shown before the answer, fails here.
import {
  type BillingPolicy,
  type BillingPolicySaveInput,
  billingPolicySaveInputSchema,
} from '@erp/api-contract-admin';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { button, click, dialog, dialogs, field, mount, settle, tx, type } from './staff-page';

const link = vi.hoisted(() => ({
  /** Every request, in order: `group.procedure` and its input. */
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

const { BillingPoliciesPage } = await import('../src/routes/billing-policies/page');

const DEFAULT: BillingPolicy = {
  key: 'default',
  name: 'Default',
  graceDays: 14,
  shutDays: 60,
  trialReadonlyDays: 7,
  reminderDays: [1, 3],
  trialReminderDays: [3, 1],
  readonlyFeatures: null,
  updatedAt: '2026-12-01T10:00:00.000Z',
  updatedBy: null,
  plans: [],
};

let page: Awaited<ReturnType<typeof mount>>;
/** Lets the held save answer. */
let answerSave: () => void;

beforeEach(() => {
  link.sent = [];
  link.answer = async (path, input) => {
    if (path === 'staff.me') {
      return { staffId: 's1', roleKey: 'owner', permissions: ['tenants.read', 'plans.write'] };
    }
    if (path === 'billingPolicies.list') return { policies: [DEFAULT] };
    if (path !== 'billingPolicies.save') throw new Error(`not asked for: ${path}`);
    const { expectedUpdatedAt: _, ...values } = input as BillingPolicySaveInput;
    await new Promise<void>((resolve) => {
      answerSave = resolve;
    });
    return { ...DEFAULT, ...values, updatedAt: '2026-12-23T10:00:00.000Z' };
  };
});
afterEach(async () => {
  await page.unmount();
});

it('a save sends one request with what was typed, and says so only after its answer', async () => {
  page = await mount(<BillingPoliciesPage />);
  await click(button(page.host, tx('policiesPage.changeName', { name: 'Default' })));
  await type(field(dialog(), tx('policiesPage.graceDays')), '21');
  await click(button(dialog(), 'Save'));
  await settle(20);

  const saves = () => link.sent.filter(({ path }) => path === 'billingPolicies.save');
  const { updatedAt, updatedBy: _by, plans: _plans, ...values } = DEFAULT;
  const wanted = { ...values, graceDays: 21, expectedUpdatedAt: updatedAt };
  expect(saves().map(({ input }) => input)).toEqual([wanted]);
  expect(billingPolicySaveInputSchema.parse(saves()[0]?.input)).toEqual(wanted);

  // On its way: the drawer is open, the table shows the old number and nothing says "saved".
  const said = () => page.host.querySelector('[data-slot="page-said"]')?.textContent;
  const row = () => page.host.querySelector('tr[data-policy="default"]')?.textContent;
  expect(dialogs()).toBe(1);
  expect(said()).toBe('');
  expect(row()).not.toContain('21');

  answerSave();
  await settle();
  expect(dialogs()).toBe(0);
  expect(said()).toBe(tx('policiesPage.saved', { name: 'Default' }));
  expect(row()).toContain('21');
  expect(saves()).toHaveLength(1);
});
