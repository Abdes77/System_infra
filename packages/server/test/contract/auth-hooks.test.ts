// Frozen contract test: docs/contracts/tenancy.md §7.3 (R33, R34). Member, invitation and
// organization changes of the sign-in library write an audit row and an outbox row.
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { expect, it } from 'vitest';
import { authRouter, createAuth, provisionOrganization } from '../../src/auth/index.ts';
import { authRequest, signIn, unique } from './support.ts';

const AUDIT = `select id::text, action, object_kind, actor_user_id::text as actor
  from tenant.audit_log order by action`;
const OUTBOX = 'select id::text, topic from tenant.outbox order by topic';

it('each member, invitation and organization change is audited and announced (§7.3)', async () => {
  const codes = new Map<string, string>();
  const sendCode = async (m: { email: string; code: string }) => void codes.set(m.email, m.code);
  const auth = createAuth({ sendCode, sendInvitation: async () => {} });
  const router = authRouter(auth);
  const tenant = await createTestTenant();
  const organizationId = tenant.tenantId;
  const guestEmail = `${unique('guest')}@example.test`;
  const owner = await signIn(router, tenant.host, `${unique('owner')}@example.test`, codes);
  const guest = await signIn(router, tenant.host, guestEmail, codes);

  // Compares what the tenant's audit log and outbox gained since the last call.
  const seen = new Set<string>();
  const fresh = (rows: Record<string, unknown>[]) =>
    rows.filter((r) => !seen.has(String(r.id)) && seen.add(String(r.id)));
  const wrote = async (step: string, actor: string, actions: string[]) => {
    const [audit, outbox] = await withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      return [fresh(await c.query(AUDIT)), fresh(await c.query(OUTBOX))];
    });
    const rows = actions.map((action) => ({ action, object_kind: action.split('.')[0], actor }));
    expect(
      audit?.map(({ id, ...row }) => row),
      step,
    ).toEqual(rows);
    expect(
      outbox?.map((o) => o.topic),
      `${step}: an outbox row per audit row`,
    ).toEqual(actions);
  };
  const as = (user: { headers: Headers }, body: unknown) => ({ headers: user.headers, body });
  const invite = async (email: string): Promise<string> => {
    const invitation = { email, role: 'member', organizationId };
    return (await auth.api.createInvitation?.(as(owner, invitation)))?.id;
  };
  await wrote('sign-in is no such change', '', []);

  await provisionOrganization(tenant.tenantId, 'Acme', owner.userId, auth);
  await wrote('provision', owner.userId, ['member.add', 'organization.create']);

  const invitationId = await invite(guestEmail);
  await wrote('invite', owner.userId, ['invitation.create']);

  const accept = 'POST /organization/accept-invitation';
  const accepted = await router.fetch(
    authRequest(tenant.host, accept, { invitationId }, guest.cookie),
  );
  expect(accepted.status).toBe(200);
  await wrote('accept', guest.userId, ['invitation.accept', 'member.add']);

  const second = await invite(`${unique('late')}@example.test`);
  await auth.api.cancelInvitation?.(as(owner, { invitationId: second }));
  await wrote('invite and cancel', owner.userId, ['invitation.cancel', 'invitation.create']);

  await auth.api.updateOrganization?.(as(owner, { data: { name: 'Acme Ltd' }, organizationId }));
  await wrote('rename', owner.userId, ['organization.update']);

  await auth.api.removeMember?.(as(owner, { memberIdOrEmail: guestEmail, organizationId }));
  await wrote('remove', owner.userId, ['member.remove']);
  await purgeTenant(tenant.tenantId);
});
