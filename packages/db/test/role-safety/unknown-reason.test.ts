// A reason the order of the reasons does not name refuses all the same (`refuse` of role-safety.ts).
import { expect, it, vi } from 'vitest';

const said = vi.hoisted(() => ({ reasons: [] as string[] }));
vi.mock('../../src/role-check.ts', async (original) => ({
  ...(await original<object>()),
  unsafeReason: async () => said.reasons.shift() ?? null,
}));
const { assertSafeDbRoleAt } = await import('../../src/role-safety.ts');

it('refuses for a reason that has no place in the order, after those that have one', async () => {
  said.reasons = ['a-later-reason'];
  await expect(assertSafeDbRoleAt('client', ['a'])).rejects.toMatchObject({
    reason: 'a-later-reason',
  });
  said.reasons = ['a-later-reason', 'may-create'];
  await expect(assertSafeDbRoleAt('client', ['a', 'b'])).rejects.toMatchObject({
    reason: 'may-create',
  });
  await expect(assertSafeDbRoleAt('client', ['a'])).resolves.toBeUndefined();
});

it.each([
  ['tenant-privilege', 'replica-mode', 'owns-tenant-table'],
  ['table-privilege', 'may-create', 'replica-mode'],
  ['system-function', 'has-setting', 'table-privilege'],
  ['parameter-privilege', 'has-setting', 'system-function'],
])('%s is told before %s and after %s', async (reason, later, sooner) => {
  const told = async (...reasons: string[]) => {
    said.reasons = reasons;
    return assertSafeDbRoleAt('client', ['a', 'b']).catch((e: { reason: string }) => e.reason);
  };
  expect(await told(later, reason)).toBe(reason);
  expect(await told(reason, sooner)).toBe(sooner);
});
