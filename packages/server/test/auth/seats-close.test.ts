// What joining does to the open invitations of the person, under the lock of the seats (review
// R7-13 of chain F): asked for by address in one statement. The list of all of the tenant's
// invitations, page by page, would hold the lock for as long as the tenant is large.
import type { SqlRunner } from '@erp/db';
import { expect, it } from 'vitest';
import { closeInvitations, type SeatRule } from '../../src/auth/seats.ts';

const TENANT = '0190f1a1-0000-7000-8000-000000000001';

it('asks by address, once, and notes what it closed', async () => {
  const asked: { sql: string; params: unknown[] }[] = [];
  const tx = {
    query: async (sql: string, params: unknown[]) => {
      asked.push({ sql, params });
      return [{ id: 'one', email: 'Ada@example.test', open: true, status: 'pending', n: 1 }];
    },
  } as unknown as SqlRunner;
  const rule: SeatRule = {
    tenantId: TENANT,
    check: async () => {},
    joining: { email: 'ada@example.test', closed: [] },
  };
  await closeInvitations(tx, rule);
  expect(asked).toHaveLength(1);
  expect(asked[0]?.params).toEqual([TENANT, 'ada@example.test']);
  expect(rule.joining?.closed).toEqual([{ id: 'one', email: 'Ada@example.test' }]);
});
