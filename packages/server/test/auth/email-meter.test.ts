// The callers of `sendEmail` that know their tenant pass it (T11BS03): the sign-in code email on a
// tenant's host and the default invitation email add `emails_sent` 1 to that tenant's UTC day.
// The invitation email is the job `auth.invitation.email` (T02A), so that case runs the jobs.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeConnections, createTestTenant, restoreProcessEnv } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as email from '../../src/adapters/email.ts';
import { authRouter } from '../../src/auth/index.ts';
import { registerServerJobs } from '../../src/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { answer, crmWorkspace } from '../procedures/support.ts';
import { post, sql, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

vi.mock('../../src/adapters/email.ts', async (original) => {
  const real = await original<typeof import('../../src/adapters/email.ts')>();
  return { ...real, sendEmail: vi.fn(real.sendEmail) };
});

const appHost = `app.${process.env.APP_DOMAIN ?? 'erp.test'}`;
const savedInbox = process.env.FAKE_INBOX_DIR;
const today = () => new Date().toISOString().slice(0, 10);

beforeAll(() => {
  process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'erp-inbox-'));
});
afterAll(() => {
  if (savedInbox === undefined) delete process.env.FAKE_INBOX_DIR;
  else process.env.FAKE_INBOX_DIR = savedInbox;
});

const sentOf = async (tenantId: string, day: string): Promise<number> =>
  (
    await sql(
      `select value from platform.usage_daily
        where tenant_id = $1 and metric = 'emails_sent' and day = $2`,
      [tenantId, day],
    )
  ).reduce((sum, r) => sum + Number(r.value), 0);

const sent = vi.mocked(email.sendEmail);
const callsTo = (to: string) => sent.mock.calls.filter(([m]) => m.to === to);

describe('the sign-in code email', () => {
  it('on a tenant host adds emails_sent 1 to that tenant, and the code still signs in', async () => {
    const day = today();
    const tenant = await createTestTenant();
    const before = await sentOf(tenant.tenantId, day);
    const to = `${unique('meter')}@example.test`;
    const session = await signInAs(to, tenant.host);
    expect(session.cookie).toMatch(/session_token=/);
    expect(await sentOf(tenant.tenantId, day)).toBe(before + 1);
    expect(callsTo(to).map(([m]) => m.tenantId)).toEqual([tenant.tenantId]);
  });

  it('on app.<domain> goes out with no tenantId and writes no usage', async () => {
    const to = `${unique('apphost')}@example.test`;
    const res = await authRouter().fetch(
      post(appHost, '/email-otp/send-verification-otp', { email: to, type: 'sign-in' }),
    );
    expect(res.status).toBe(200);
    const calls = callsTo(to);
    expect(calls).toHaveLength(1);
    const [message, options] = calls[0] ?? [];
    expect(message && 'tenantId' in message).toBe(false);
    expect(options).toBeUndefined();
    const inbox = await email.readFakeInbox(to);
    expect(inbox).toHaveLength(1);
    expect(inbox[0]?.tenantId).toBeNull();
  });
});

describe('the invitation email', () => {
  beforeAll(() => {
    resetJobs();
    registerServerJobs();
  });
  afterAll(async () => {
    await closeJobsHarness();
    resetJobs();
  }, 30_000);

  it('sent through members.invite with the default sender adds emails_sent 1 to its tenant', async () => {
    const day = today();
    const ws = await crmWorkspace();
    const before = await sentOf(ws.tenantId, day);
    const guest = `${unique('invited')}@example.test`;
    const made = await answer<{ id: string }>(
      testApp()
        .as(ws.members.admin.session, ws.host)
        .call('members.invite', { email: guest, roleIds: [] }),
    );
    expect(made.status).toBe(200);
    await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    expect(await email.readFakeInbox(guest)).toHaveLength(1);
    expect(callsTo(guest).map(([m]) => m.tenantId)).toEqual([ws.tenantId]);
    expect(await sentOf(ws.tenantId, day)).toBe(before + 1);
  });
});
