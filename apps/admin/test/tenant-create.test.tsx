// The form for a new customer: a retired plan is not offered, and the server's refusal of one is said in words.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CreateTenant } from '../src/views/tenants/create';
import { button, click, dialog, mount, refusal, settle, tx, type } from './staff-page';

const link = vi.hoisted(() => ({
  answer: null as ((path: string, input: unknown) => Promise<unknown>) | null,
}));
vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    call(path: readonly string[], input: unknown): Promise<unknown> {
      return link.answer?.(path.join('.'), input) ?? Promise.reject(new Error('no answer'));
    }
  },
}));
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useRouter: () => ({ navigate: async () => {} }),
}));

const made: unknown[] = [];
let page: Awaited<ReturnType<typeof mount>> | undefined;
beforeEach(() => {
  made.length = 0;
  link.answer = async (path, input) => {
    if (path === 'tenants.plans') {
      return {
        plans: [
          { key: 'a_old', name: 'Old', retired: true },
          { key: 'pro', name: 'Pro' },
        ],
      };
    }
    made.push(input);
    throw refusal('VALIDATION', { issues: [{ path: 'planKey', code: 'plan_retired' }] });
  };
});
afterEach(async () => {
  await page?.unmount();
  page = undefined;
});

it('offers no retired plan, and says so when one was retired meanwhile', async () => {
  page = await mount(<CreateTenant />);
  await settle();
  await click(button(page.host, tx('create.open')));
  const plans = dialog().querySelector('#tenant-plan') as HTMLSelectElement;
  expect([...plans.options].map((o) => o.value)).toEqual(['pro']);
  for (const input of dialog().querySelectorAll('input')) {
    await type(input, input.type === 'email' ? 'a@b.test' : 'acme');
  }
  await click(dialog().querySelector('button[type="submit"]') as HTMLButtonElement);
  expect(made).toMatchObject([{ planKey: 'pro' }]);
  expect(dialog().textContent).toContain(tx('create.issue.plan_retired'));
});
