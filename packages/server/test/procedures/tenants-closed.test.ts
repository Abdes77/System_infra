// `tenants.mine` says which workspaces of the person are closed, since when and why (track TUI08,
// closed workspace): in a list of its own, so that a page of before offers none of them; for members
// only. A hand-off to a closed one stays refused.
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { type SeededTenant, seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../auth/support.ts';

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const mail = (name: string) => `${unique(name)}@example.test`;

const [me, leaver, invited, stranger] = [mail('me'), mail('leaver'), mail('invited'), mail('no')];
let open: SeededTenant;
let shut: SeededTenant;
let ended: SeededTenant;
let appHost: string;

interface Mine {
  tenants: { id: string }[];
  closed: Record<string, unknown>[];
}
async function mine(email: string): Promise<Mine> {
  const session = await signInAs(email, appHost);
  const res = await testApp().as(session, appHost).call('tenants.mine');
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Mine;
}
async function handoff(email: string, tenantId: string) {
  const session = await signInAs(email, appHost);
  return testApp().as(session, appHost).call('tenants.handoff', { tenantId });
}

beforeAll(async () => {
  const seed = (name: string, users: string[]) =>
    seedTenant({ subdomain: unique(name), plan: 'standard', users });
  open = await seed('cwo', [me]);
  shut = await seed('cws', [me, leaver]);
  ended = await seed('cwe', [me]);
  appHost = `app.${open.host.slice(open.subdomain.length + 1)}`;
  await sql(
    `update platform.tenants set status = 'closed', closed_at = '2026-12-01T10:00:00Z' where id = $1::uuid`,
    [shut.tenantId],
  );
  // Read-only for 30 days, over since a day, and not stored by any sweep yet.
  await sql(
    `insert into platform.tenant_billing (tenant_id, trial_ends_at) values ($1::uuid, now() - interval '31 days')
     on conflict (tenant_id) do update set trial_ends_at = excluded.trial_ends_at`,
    [ended.tenantId],
  );
  await sql(
    `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
     values (gen_random_uuid(), $1::uuid, $2, 'member', 'pending', now() + interval '2 days', $3::uuid)`,
    [shut.tenantId, invited, shut.users[me]],
  );
});

describe('tenants.mine', () => {
  it('lists the closed workspaces of a member beside the open ones: name, since when, why, no address', async () => {
    const answer = await mine(me);
    expect(answer.tenants.map((t) => t.id)).toEqual([open.tenantId]);
    expect(answer.closed).toHaveLength(2);
    expect(answer.closed).toEqual(
      expect.arrayContaining([
        {
          id: shut.tenantId,
          name: expect.stringContaining(shut.subdomain),
          closedAt: '2026-12-01T10:00:00.000Z',
          reason: 'closed',
        },
        {
          id: ended.tenantId,
          name: expect.stringContaining(ended.subdomain),
          closedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
          reason: 'trial_ended',
        },
      ]),
    );
    expect(JSON.stringify(answer.closed)).not.toContain(shut.host);
  });

  it('a stranger, an invited person and a removed member get the same answer, with nothing in it', async () => {
    expect((await mine(leaver)).closed.map((t) => t.id)).toEqual([shut.tenantId]);
    await sql('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
      shut.tenantId,
      shut.users[leaver],
    ]);
    const nothing = { tenants: [], closed: [] };
    for (const email of [stranger, invited, leaver]) expect(await mine(email)).toEqual(nothing);
  });

  it('a hand-off to a closed workspace is not found, for its member too, like one that never was', async () => {
    const unknown = await handoff(me, crypto.randomUUID());
    expect(unknown.status).toBe(404);
    for (const [email, id] of [
      [me, shut.tenantId],
      // Its own address refuses it already, though no sweep has stored that.
      [me, ended.tenantId],
      [invited, shut.tenantId],
      [stranger, shut.tenantId],
    ] as const) {
      const res = await handoff(email, id);
      expect([res.status, res.data]).toEqual([404, unknown.data]);
    }
    expect((await handoff(me, open.tenantId)).status).toBe(200);
  });
});
