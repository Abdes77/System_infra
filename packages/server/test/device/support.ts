// Helpers shared by the suites of the device copy and of offline use.
import { createHash, randomBytes } from 'node:crypto';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { expect } from 'vitest';
import type { TestApp } from '../../src/testing.ts';
import { cookieOf } from '../contract/support.ts';
import type { Workspace } from '../procedures/support.ts';
import { supportStaffMember } from '../support/staff-member.ts';

/** A support hand-off as `support.start` writes it; redeemed into a support session's cookie. */
export async function supportSession(
  app: TestApp,
  userId: string,
  workspace: Workspace,
): Promise<{ cookie: string }> {
  const token = randomBytes(32).toString('hex');
  const staffId = await supportStaffMember();
  await withConn('admin', 'platform', (c) =>
    c.query(
      `insert into platform.handoffs
         (id, token_hash, kind, user_id, tenant_id, staff_id, staff_name, expires_at)
       values ($1, $2, 'support', $3, $4, $5, 'Test staff', now() + interval '60 seconds')`,
      [
        newId(),
        createHash('sha256').update(token).digest('hex'),
        userId,
        workspace.tenantId,
        staffId,
      ],
    ),
  );
  const res = await app.as(null, workspace.host).get(`/api/handoff/redeem?token=${token}`);
  expect(res.status).toBe(302);
  return { cookie: cookieOf(res) };
}
