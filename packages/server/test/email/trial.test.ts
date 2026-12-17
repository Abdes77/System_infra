// The trial rule (T09CS05, design part 9, 2.29; KC5): with the limit `email.external` at 0, an
// external message is `held` with its row and never sent; mail to members is sent.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFakeInbox, sendEmail } from '../../src/adapters/index.ts';
import {
  address,
  content,
  dropTenant,
  freshEnv,
  messageRows,
  restoreEnv,
  setLimits,
  tenant,
  usageSpy,
} from './tenant-support.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

let t: { tenantId: string; subdomain: string };
let open: { tenantId: string; subdomain: string };
beforeAll(async () => {
  [t, open] = await Promise.all([tenant('trial'), tenant('paid')]);
  await setLimits(t.tenantId, { 'email.external': 0 });
}, 60_000);
afterAll(async () => {
  await dropTenant(t?.tenantId);
  await dropTenant(open?.tenantId);
});
beforeEach(freshEnv);
afterEach(restoreEnv);

describe('a tenant whose email.external is 0', () => {
  it('holds external mail: a held row, nothing sent, no emails_sent', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const to = address();
    const usage = usageSpy();
    const result = await sendEmail(
      { ...content(to), tenant: { id: t.tenantId, audience: 'external', kind: 'invoice' } },
      { usage },
    );
    expect(result).toEqual({ status: 'held', messageId: expect.any(String) });
    expect((await messageRows(t.tenantId)).filter((r) => r.id === result.messageId)).toEqual([
      expect.objectContaining({ status: 'held', audience: 'external', sender: null }),
    ]);
    expect(await readFakeInbox(to)).toEqual([]);
    expect(usage).not.toHaveBeenCalled();
  });

  it('sends mail to members', async () => {
    const to = address();
    const usage = usageSpy();
    const result = await sendEmail(
      { ...content(to), tenant: { id: t.tenantId, audience: 'member', kind: 'invitation' } },
      { usage },
    );
    expect(result.status).toBe('sent');
    expect(await readFakeInbox(to)).toHaveLength(1);
    expect(usage).toHaveBeenCalledTimes(1);
  });
});

describe('a tenant without the limit', () => {
  it('sends external mail', async () => {
    const to = address();
    const result = await sendEmail({
      ...content(to),
      tenant: { id: open.tenantId, audience: 'external', kind: 'invoice' },
    });
    expect(result.status).toBe('sent');
    expect(await readFakeInbox(to)).toHaveLength(1);
  });
});
