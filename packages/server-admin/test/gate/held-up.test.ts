// A save of the staff app that waited too long for the swap of a tenant restore is told to try again
// (docs/DECISIONS.md KR3-23): 429 `TENANT_BUSY` with `Retry-After: 5`, in a procedure and before it,
// and not reported as a failure; any other error stays a reported 500.
import { adminTestApp } from '@erp/server-admin/testing';
import { describe, expect, it } from 'vitest';
import { markHeldUp } from '../../../db/src/connection-failure.ts';
import { impl } from '../../src/procedures/base.ts';

const session = { staffId: 'staff-held', roleKey: 'held', secondFactor: true as const };

async function answer(error: Error, where: 'gate' | 'procedure') {
  const reported: unknown[] = [];
  const fail = () => {
    throw error;
  };
  const app = adminTestApp({
    session,
    reportError: (e) => void reported.push(e),
    rolePermissions: where === 'gate' ? fail : () => ['staff.manage'],
    router: { staffRoles: { list: impl.staffRoles.list.handler(fail) } } as never,
  });
  const res = await app.fetch(
    new Request('https://admin.erp.test/api/rpc/staffRoles/list', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }),
  );
  const { json } = (await res.json()) as { json: { code: string; data?: unknown } };
  return {
    status: res.status,
    retry: res.headers.get('retry-after'),
    code: json.code,
    data: json.data,
    reported: reported.length,
  };
}

describe('a staff save held up by a restore', () => {
  for (const where of ['gate', 'procedure'] as const) {
    it(`${where}: is told to try again`, async () => {
      const held = new Error('canceling statement due to statement timeout');
      markHeldUp(held);
      expect(await answer(held, where)).toEqual({
        status: 429,
        retry: '5',
        code: 'TENANT_BUSY',
        data: { retryAfterSeconds: 5 },
        reported: 0,
      });
      expect(await answer(new Error('other'), where)).toMatchObject({ status: 500, reported: 1 });
    });
  }
});
