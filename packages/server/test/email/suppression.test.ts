// Suppression (T09CS05, design part 9, 2.29 and 2.32): a suppressed address gets no mail of the
// tenant, external or member, whatever its case; the fingerprint includes the tenant id, so A's
// suppression does not touch B's mail to the same address.

import { createHash } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFakeInbox, sendEmail } from '../../src/adapters/index.ts';
import { addressHash } from '../../src/email/hash.ts';
import {
  address,
  content,
  dropTenant,
  freshEnv,
  messageRows,
  restoreEnv,
  suppress,
  tenant,
  usageSpy,
} from './tenant-support.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

let a: { tenantId: string; subdomain: string };
let b: { tenantId: string; subdomain: string };
beforeAll(async () => {
  [a, b] = await Promise.all([tenant('supa'), tenant('supb')]);
}, 60_000);
afterAll(async () => {
  await dropTenant(a?.tenantId);
  await dropTenant(b?.tenantId);
});
beforeEach(freshEnv);
afterEach(restoreEnv);

describe('the fingerprint', () => {
  it('is the hex SHA-256 of <tenant id>:<trimmed, lower-cased address>', () => {
    const expected = createHash('sha256').update('t-1:ann@example.test').digest('hex');
    expect(addressHash('t-1', '  Ann@Example.TEST ')).toBe(expected);
    expect(addressHash('t-2', 'ann@example.test')).not.toBe(expected);
  });
});

describe('a suppressed address', () => {
  it('gets neither external nor member mail of the tenant, in any case', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const to = address('sup');
    await suppress(a.tenantId, to);
    const usage = usageSpy();
    const externalResult = await sendEmail(
      {
        ...content(to.toUpperCase()),
        tenant: { id: a.tenantId, audience: 'external', kind: 'workflow' },
      },
      { usage },
    );
    const memberResult = await sendEmail(
      { ...content(to), tenant: { id: a.tenantId, audience: 'member', kind: 'invitation' } },
      { usage },
    );
    expect([externalResult.status, memberResult.status]).toEqual(['suppressed', 'suppressed']);
    const rows = (await messageRows(a.tenantId)).filter((r) =>
      [externalResult.messageId, memberResult.messageId].includes(r.id as string),
    );
    expect(rows.map((r) => r.status)).toEqual(['suppressed', 'suppressed']);
    expect(rows.map((r) => r.recipient_hash)).toEqual([
      addressHash(a.tenantId, to),
      addressHash(a.tenantId, to),
    ]);
    expect(await readFakeInbox(to)).toEqual([]);
    expect(usage).not.toHaveBeenCalled();
  });

  it("A's suppression does not touch B's mail to the same address", async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const to = address('shared');
    await suppress(a.tenantId, to);
    const fromB = await sendEmail({
      ...content(to),
      tenant: { id: b.tenantId, audience: 'external', kind: 'workflow' },
    });
    expect(fromB.status).toBe('sent');
    expect((await messageRows(b.tenantId)).find((r) => r.id === fromB.messageId)).toMatchObject({
      status: 'sent',
    });
    const fromA = await sendEmail({
      ...content(to),
      tenant: { id: a.tenantId, audience: 'external', kind: 'workflow' },
    });
    expect(fromA.status).toBe('suppressed');
    expect(await readFakeInbox(to)).toHaveLength(1);
  });
});
