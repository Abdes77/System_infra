// `rolesHeldSince` (../../src/delegation.ts): the roles a member held when a version began and has
// every later change found them with, by the audit log. Whoever publishes a field that was taken out is judged with
// them (configuration.md §7.14). The tests run in order.
import { publishedVersionIn } from '@erp/config/server';
import { setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { rolesHeldSince } from '../../src/delegation.ts';
import { crmWorkspace, type Member, ROLE_IDS, type Workspace } from './support.ts';

const actor = { userId: null, staffId: null, requestId: 'roles-held-since' };
const { sales, admin } = ROLE_IDS;

describe('rolesHeldSince', () => {
  let ws: Workspace;
  let member: Member;
  let version = 0;
  beforeAll(async () => {
    ws = await crmWorkspace('standard');
    member = ws.members.admin;
    version = (await ws.db.read((tx) => publishedVersionIn(tx))) ?? 0;
  }, 120_000);
  const since = (userId: string, days?: number, of = version) =>
    ws.db.read((tx) => rolesHeldSince(tx, userId, of, days));
  const give = (roleIds: string[]) => setUserRoles(ws.db, actor, member.userId, roleIds);

  it('counts nothing that was given after the version began', async () => {
    await give([admin]);
    expect(await since(member.userId)).toEqual([]);
  });
  it('is nothing for somebody with neither roles nor a change', async () => {
    expect(await since(ROLE_IDS.sales)).toEqual([]);
  });
  it('cannot tell of a version that is unknown or too old', async () => {
    expect(await since(member.userId, undefined, version + 1)).toBeNull();
    expect(await since(member.userId, 0)).toBeNull();
  });
  it('is what every change found, whatever the order of the changes', async () => {
    const found = (lists: unknown[] | null, held: string[] = []) =>
      rolesHeldSince(
        {
          tenantId: ws.tenantId,
          query: (async (sql: string) =>
            sql.includes('as known')
              ? [{ known: true }]
              : sql.includes('user_roles')
                ? held.map((role_id) => ({ role_id }))
                : (lists ?? []).map((before) => ({ before }))) as never,
        },
        member.userId,
        1,
      );
    expect(await found(null, [sales])).toEqual([sales]);
    expect(await found([[sales]], [admin])).toEqual([sales]);
    expect(await found([[sales, admin], [sales]], [admin])).toEqual([sales]);
    expect(await found([[sales], []], [sales])).toEqual([]);
    // A row that does not tell what it found counts as nothing held, wherever it stands.
    for (const unread of [null, undefined, {}, sales]) {
      expect(await found([unread], [sales])).toEqual([]);
      expect(await found([[sales], unread], [sales])).toEqual([]);
    }
  });
});
