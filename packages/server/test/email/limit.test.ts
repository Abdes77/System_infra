// The daily limit (T09CS05, design part 9, 2.29): with `email.perDay` at 2 the third external
// message of the UTC day is `limited`; mail to members is not limited; a message of yesterday is
// not counted. The default is 2,000.

import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFakeInbox, sendEmail } from '../../src/adapters/index.ts';
import { addressHash } from '../../src/email/hash.ts';
import { EMAIL_LIMIT_DEFAULTS, emailLimit } from '../../src/email/limits.ts';
import {
  address,
  content,
  dropTenant,
  freshEnv,
  inTenant,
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
beforeAll(async () => {
  t = await tenant('limit');
  await setLimits(t.tenantId, { 'email.perDay': 2 });
}, 60_000);
afterAll(async () => {
  await dropTenant(t?.tenantId);
});
beforeEach(freshEnv);
afterEach(restoreEnv);

const external = () => ({ id: t.tenantId, audience: 'external' as const, kind: 'workflow' });

describe('email.perDay', () => {
  it('defaults to 2,000 and reads a set value', () => {
    expect(EMAIL_LIMIT_DEFAULTS['email.perDay']).toBe(2000);
    expect(EMAIL_LIMIT_DEFAULTS['email.domains_max']).toBe(5);
    expect(emailLimit({}, 'email.perDay')).toBe(2000);
    expect(emailLimit(null, 'email.domains_max')).toBe(5);
    expect(emailLimit({ 'email.perDay': 2 }, 'email.perDay')).toBe(2);
    expect(emailLimit({ 'email.perDay': -1 }, 'email.perDay')).toBe(2000);
    expect(emailLimit({}, 'email.external')).toBe(Number.POSITIVE_INFINITY);
  });

  it('at 2: yesterday does not count, the third external message today is limited, members go on', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    // A sent external message of yesterday (UTC).
    const old = address('old');
    await inTenant(
      t.tenantId,
      (q) =>
        q(
          `insert into tenant.email_messages
             (tenant_id, id, idempotency_key, kind, audience, recipient, recipient_hash, sender,
              via, status, created_at)
           values ($1::uuid, $2::uuid, $2, 'workflow', 'external', $3, $4, 'x@example.test',
                   'fallback', 'delivered',
                   (date_trunc('day', now() at time zone 'utc') at time zone 'utc')
                     - interval '1 minute')`,
          [t.tenantId, newId(), old, addressHash(t.tenantId, old)],
        ),
      true,
    );
    const usage = usageSpy();
    const to = address();
    const first = await sendEmail({ ...content(to), tenant: external() }, { usage });
    const second = await sendEmail({ ...content(to), tenant: external() }, { usage });
    const third = await sendEmail({ ...content(to), tenant: external() }, { usage });
    expect([first.status, second.status, third.status]).toEqual(['sent', 'sent', 'limited']);
    expect(await readFakeInbox(to)).toHaveLength(2);
    expect((await messageRows(t.tenantId)).find((r) => r.id === third.messageId)).toMatchObject({
      status: 'limited',
      sender: null,
    });
    expect(usage).toHaveBeenCalledTimes(2);

    const memberTo = address('member');
    const member = await sendEmail(
      { ...content(memberTo), tenant: { id: t.tenantId, audience: 'member', kind: 'invitation' } },
      { usage },
    );
    expect(member.status).toBe('sent');
    expect(await readFakeInbox(memberTo)).toHaveLength(1);
    // Refused messages do not count either: still limited, not more.
    expect((await sendEmail({ ...content(to), tenant: external() })).status).toBe('limited');
  });
});
