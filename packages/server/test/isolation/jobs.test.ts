// K1, the jobs of the product API: one case per job, titled `tenant job <name>: …`. The job runs
// for tenant A while tenants B and C hold marked rows (B: the isolation world's tenant; C: a
// tenant whose names and addresses carry its own mark) and pending invitations; nothing of B or C
// is read into what the job produces or changed by it, and an event of A that names B's or C's
// rows does nothing to them.
import './faults.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitChange, getTenantDb, type Json, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { inviteMember } from '../../src/auth/index.ts';
import { registerServerJobs } from '../../src/index.ts';
import { INVITATION_EMAIL_JOB } from '../../src/jobs/invitation-email.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import {
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  PLAN,
  type Tenant,
  type World,
} from './world.ts';

process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-k1-jobs-'));
delete process.env.RESEND_API_KEY;

const app = testApp();
let w: World;
/** Tenant C: its subdomain (the mark) is in its name and in every address of it. */
let c: {
  tenantId: string;
  ownerId: string;
  sentinel: string;
  invitationId: string;
  invitee: string;
};
let before: { b: Record<string, string>; c: Record<string, string> };

const inviteeOf = (t: Tenant) => `invitee.${t.sentinel}@example.test`;
/** Enough of a `Tenant` for `fingerprint`. */
const asTenant = (t: { tenantId: string; ownerId: string }) =>
  ({ ids: { tenantId: t.tenantId, ownerId: t.ownerId } }) as unknown as Tenant;

/** Writes the event `topic` with `payload` into tenant `tenantId`. */
const writeEventOf = (tenantId: string, topic: string, payload: { [key: string]: Json }) =>
  commitChange(getTenantDb(tenantId), {
    actor: { userId: null, staffId: null, requestId: newId() },
    action: 'k1jobs.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => writeEvent(tx, { topic, payload }),
    audit: () => ({}),
    events: () => [{ topic: 'k1jobs.noise', payload: {} }],
  });

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  w = await createWorld(app);
  const sentinel = `k1c${newId().replaceAll('-', '').slice(-10)}`;
  const ownerEmail = `owner.${sentinel}@example.test`;
  const seeded = await seedTenant({ subdomain: sentinel, plan: PLAN, users: [ownerEmail] });
  const owner = await signInAs(ownerEmail, seeded.host);
  const invitee = `invitee.${sentinel}@example.test`;
  const invitation = await inviteMember(
    new Headers({ cookie: owner.cookie, host: seeded.host }),
    seeded.tenantId,
    invitee,
    [],
  );
  c = {
    tenantId: seeded.tenantId,
    ownerId: seeded.users[ownerEmail] as string,
    sentinel,
    invitationId: invitation.id,
    invitee,
  };
  before = { b: await fingerprint(w.b), c: await fingerprint(asTenant(c)) };
}, 240_000);

afterAll(async () => {
  await closeJobsHarness();
  const ids = [w.a.ids.tenantId, w.b.ids.tenantId, c.tenantId];
  await withConn('dispatch', 'tenant', async (conn) => {
    await conn.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await conn.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  resetJobs();
}, 30_000);

const expectBAndCUnchanged = async () => {
  expect(changed(before.b, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  expect(changed(before.c, await fingerprint(asTenant(c))), 'what of tenant C changed').toEqual([]);
};

describe('tenant jobs', () => {
  it(`tenant job ${INVITATION_EMAIL_JOB}: A's invitation is mailed with A's data only; B's and C's are neither read nor changed, and A's event naming B's invitation sends nothing`, async () => {
    const tenantA = w.a.ids.tenantId;
    const ran = await runJobsUntilIdle({ tenantIds: [tenantA] });
    expect(ran.every((r) => r.tenantId === tenantA)).toBe(true);
    expect(ran.filter((r) => r.job === INVITATION_EMAIL_JOB).map((r) => r.outcome)).toEqual([
      'done',
    ]);

    // Control: A's own invitation is mailed, on A's host, with nothing of B or C in it.
    const mail = await readFakeInbox(inviteeOf(w.a));
    expect(mail).toHaveLength(1);
    expect(mail[0]?.text).toContain(`/accept-invitation?id=${w.a.ids.invitationId}`);
    expect(mail[0]?.text).toContain(w.a.ids.host);
    expect(leaksOf(mail, w.b)).toEqual([]);
    expect(JSON.stringify(mail)).not.toContain(c.sentinel);
    expect(JSON.stringify(mail)).not.toContain(c.invitationId);

    // B's and C's pending invitations are not mailed by A's run.
    expect(await readFakeInbox(inviteeOf(w.b))).toEqual([]);
    expect(await readFakeInbox(c.invitee)).toEqual([]);

    // An event of A that names B's (and C's) invitation sends nothing and changes nothing.
    await writeEventOf(tenantA, 'invitation.create', {
      id: w.b.ids.invitationId,
      email: inviteeOf(w.b),
    });
    await writeEventOf(tenantA, 'invitation.create', { id: c.invitationId, email: c.invitee });
    const forged = await runJobsUntilIdle({ tenantIds: [tenantA] });
    expect(forged.every((r) => r.tenantId === tenantA)).toBe(true);
    expect(forged.filter((r) => r.job === INVITATION_EMAIL_JOB).map((r) => r.outcome)).toEqual([
      'done',
      'done',
    ]);
    expect(await readFakeInbox(inviteeOf(w.b))).toEqual([]);
    expect(await readFakeInbox(c.invitee)).toEqual([]);
    expect(await readFakeInbox(inviteeOf(w.a))).toHaveLength(1);
    await expectBAndCUnchanged();
  }, 120_000);
});
