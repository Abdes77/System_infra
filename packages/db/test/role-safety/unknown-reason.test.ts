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
