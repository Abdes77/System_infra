// F-11 (docs/security/findings.json): a workspace can send 50 invitations in 24 hours; the 51st
// answers 422 with the issue rate_limited and sends nothing, also when earlier invitations were
// revoked. Another workspace is not affected.
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { registerServerJobs } from '../../src/index.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

const INVITATIONS_PER_DAY = 50;

// The invitation email is the job `auth.invitation.email`: the mails exist once the jobs ran.
beforeAll(() => {
  resetJobs();
  registerServerJobs();
});
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
});

describe('F-11: invitations per workspace and day', () => {
  it('F-11: 50 invitations succeed, the 51st answers 422 rate_limited with no email, also after revoking', async () => {
    const ws = await crmWorkspace();
    const app = testApp();
    const as = app.as(ws.members.admin.session, ws.host);
    const invite = (email: string) => as.call('members.invite', { email, roleIds: [] });
    const addresses = Array.from(
      { length: INVITATIONS_PER_DAY + 2 },
      () => `${unique('f11')}@example.test`,
    );

    const ids: string[] = [];
    for (const email of addresses.slice(0, INVITATIONS_PER_DAY)) {
      const res = await answer<{ id: string }>(invite(email));
      expect([email, res.status]).toEqual([email, 200]);
      ids.push(res.data.id);
    }
    const refused = addresses[INVITATIONS_PER_DAY] as string;
    const over = await invite(refused);
    expect(over.status).toBe(422);
    expect(JSON.stringify(over.data)).toContain('"code":"rate_limited"');
    expect(JSON.stringify(over.data)).toContain('"path":"email"');
    expect(await readFakeInbox(refused)).toEqual([]);

    // Revoking gives no place back.
    for (const invitationId of ids.slice(0, 5)) {
      expect((await as.call('members.revokeInvitation', { invitationId })).status).toBe(200);
    }
    const again = addresses[INVITATIONS_PER_DAY + 1] as string;
    const stillOver = await invite(again);
    expect(stillOver.status).toBe(422);
    expect(JSON.stringify(stillOver.data)).toContain('rate_limited');
    await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    expect(await readFakeInbox(refused)).toEqual([]);
    expect(await readFakeInbox(again)).toEqual([]);
    // The first five were revoked before the job ran, so they are not mailed; the others are.
    expect(await readFakeInbox(addresses[0] as string)).toEqual([]);
    expect((await readFakeInbox(addresses[5] as string)).length).toBe(1);

    // Another workspace can still invite.
    const other = await crmWorkspace();
    const email = `${unique('f11other')}@example.test`;
    const fine = await app
      .as(other.members.admin.session, other.host)
      .call('members.invite', { email, roleIds: [] });
    expect(fine.status).toBe(200);
    await runJobsUntilIdle({ tenantIds: [other.tenantId] });
    expect((await readFakeInbox(email)).length).toBe(1);
  }, 120_000);
});
