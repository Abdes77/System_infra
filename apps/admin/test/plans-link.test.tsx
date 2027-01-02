// `/plans` with the app's real API client: only oRPC's link, the part that sends, is a fake under
// it. So a call is what the client really makes of `api.plans.save(input)`: a call that is prepared
// and never sent, or success shown before the answer, fails here.
import { type Plan, type PlanSaveInput, planSaveInputSchema } from '@erp/api-contract-admin';
import type { ReactNode } from 'react';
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
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/plans">{children}</a>,
}));

const { PlanPage, PlansPage } = await import('../src/routes/plans/page');

const STANDARD: Plan = {
  key: 'standard',
  name: 'Standard',
  description: {},
  status: 'active',
  public: false,
  sort: 1,
  seatMin: 1,
  seatMax: null,
  billingPolicy: null,
  features: [],
  limits: {},
  tenantCount: 0,
  version: 'v1',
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
    if (path === 'plans.list') return { plans: [STANDARD] };
    if (path === 'billingPolicies.list') return { policies: [] };
    if (path === 'tenants.plans') return { plans: [] };
    if (path !== 'plans.save') throw new Error(`not asked for: ${path}`);
    const { expectedVersion: _, ...values } = input as PlanSaveInput;
    await new Promise<void>((resolve) => {
      answerSave = resolve;
    });
    return { ...STANDARD, ...values, version: 'v1' };
  };
});
afterEach(async () => {
  await page.unmount();
});

it('a save sends one request with what was typed, and says so only after its answer', async () => {
  page = await mount(<PlansPage />);
  await click(button(page.host, tx('plansPage.create')));
  await type(field(dialog(), tx('plansPage.name')), 'Small');
  await type(field(dialog(), tx('plansPage.key')), 'small');
  await click(button(dialog(), 'Save'));
  await settle(20);

  const saves = () => link.sent.filter(({ path }) => path === 'plans.save');
  const wanted = {
    key: 'small',
    name: 'Small',
    description: {},
    public: false,
    sort: 0,
    seatMin: 1,
    seatMax: null,
    billingPolicy: null,
    nextFamily: null,
    status: 'active',
    expectedVersion: 'new',
  };
  expect(saves().map(({ input }) => input)).toEqual([wanted]);
  expect(planSaveInputSchema.parse(saves()[0]?.input)).toEqual(wanted);

  // On its way: the drawer is open, the list has no new row and nothing says "saved".
  const said = () => page.host.querySelector('[data-slot="page-said"]')?.textContent;
  const row = () => page.host.querySelector('tr[data-plan="small"]');
  expect(dialogs()).toBe(1);
  expect(said()).toBe('');
  expect(row()).toBeNull();

  answerSave();
  await settle();
  expect(dialogs()).toBe(0);
  expect(said()).toBe(tx('plansPage.saved', { name: 'Small' }));
  expect(row()?.textContent).toContain('Small');
  expect(saves()).toHaveLength(1);
});

it('two changes of one plan go one after the other, so no answer hides the other change', async () => {
  let held: Plan = STANDARD;
  const answers: (() => void)[] = [];
  const base = link.answer;
  link.answer = async (path, input) => {
    if (path === 'plans.get') return held;
    if (path !== 'plans.setFeature' && path !== 'plans.setLimit') return base?.(path, input);
    held =
      path === 'plans.setFeature'
        ? { ...held, features: [(input as { feature: string }).feature] }
        : { ...held, limits: { [(input as { limitKey: string }).limitKey]: 4 } };
    const answer = held;
    await new Promise<void>((resolve) => {
      answers.push(resolve);
    });
    return answer;
  };
  page = await mount(<PlanPage planKey="standard" />);
  const toggle = () => page.host.querySelector<HTMLElement>('[id="feature-design.packs"]');
  const changes = () =>
    link.sent.filter(({ path }) => path.startsWith('plans.set')).map(({ path }) => path);
  await click(toggle() as HTMLElement);
  await type(field(page.host, tx('plansPage.value')), '4');
  await click(button(page.host, tx('plansPage.addLimit')));
  await settle(20);
  expect(changes()).toEqual(['plans.setFeature']);
  expect(page.host.querySelector('tr[data-limit]')).toBeNull();

  answers.shift()?.();
  await settle(20);
  expect(changes()).toEqual(['plans.setFeature', 'plans.setLimit']);
  answers.shift()?.();
  await settle(20);
  expect(toggle()?.getAttribute('aria-checked')).toBe('true');
  expect(page.host.querySelectorAll('tr[data-limit]')).toHaveLength(1);
});
