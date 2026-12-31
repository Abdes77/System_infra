// The delivery events route (T09CS06, design part 9, 2.30 and 4.4): `POST /api/email/events` is
// open to the internet, so a forged, unsigned, replayed or changed call answers `401` and
// changes no row; an event of an unknown type or message answers `204` and changes nothing; the
// status of a message moves forward only, in its own tenant, with one audit row and one outbox
// event per change; a bounce or complaint suppresses the address for the tenant's next message.
import { platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { signFakeEvent } from '../../src/adapters/email-provider.ts';
import { sendEmail } from '../../src/adapters/index.ts';
import { addressHash } from '../../src/email/hash.ts';
import { EMAIL_EVENT_MAX_BYTES, EMAIL_EVENTS_PATH } from '../../src/routes/email-events.ts';
import { postFakeEmailEvent, testApp } from '../../src/testing.ts';
import {
  address,
  content,
  dropTenant,
  freshEnv,
  inTenant,
  messageRows,
  restoreEnv,
  tenant,
} from './tenant-support.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

let a: { tenantId: string; subdomain: string };
let b: { tenantId: string; subdomain: string };
const savedSecret = process.env.EMAIL_WEBHOOK_SECRET;

beforeAll(async () => {
  [a, b] = await Promise.all([tenant('eva'), tenant('evb')]);
}, 60_000);
afterAll(async () => {
  await dropTenant(a?.tenantId);
  await dropTenant(b?.tenantId);
});
beforeEach(async () => {
  await freshEnv();
  vi.stubEnv('EMAIL_WEBHOOK_SECRET', undefined);
});
afterEach(() => {
  restoreEnv();
  vi.stubEnv('EMAIL_WEBHOOK_SECRET', savedSecret);
});

/** A message of the tenant sent through the tenant path: its id and the provider's id. */
async function sent(
  tenantId: string,
  to = address(),
  audience: 'member' | 'external' = 'external',
): Promise<{ messageId: string; providerId: string; to: string }> {
  const result = await sendEmail({
    ...content(to),
    tenant: { id: tenantId, audience, kind: 'workflow', ref: { kind: 'deal', id: 'deal-1' } },
  });
  if (result.status !== 'sent' || !result.messageId || !result.providerId) {
    throw new Error(`the message was not sent: ${result.status}`);
  }
  return { messageId: result.messageId, providerId: result.providerId, to };
}

/** Every row of the tenant the route could touch. */
const snapshot = (tenantId: string) =>
  inTenant(tenantId, async (q) => ({
    messages: await q(
      `select * from tenant.email_messages where tenant_id = $1::uuid order by created_at, id`,
      [tenantId],
    ),
    suppressions: await q(
      `select * from tenant.email_suppressions where tenant_id = $1::uuid order by address_hash`,
      [tenantId],
    ),
    audit: await q(`select id from tenant.audit_log where tenant_id = $1::uuid order by id`, [
      tenantId,
    ]),
    outbox: await q(`select id from tenant.outbox where tenant_id = $1::uuid order by id`, [
      tenantId,
    ]),
  }));

const statusOf = async (tenantId: string, messageId: string) =>
  (await messageRows(tenantId)).find((r) => r.id === messageId)?.status;

const statusAudit = (tenantId: string, messageId: string) =>
  inTenant(tenantId, (q) =>
    q(
      `select action, actor_user_id, actor_staff_id, request_id, detail from tenant.audit_log
        where action = 'email.status' and object_id = $1 order by at, id`,
      [messageId],
    ),
  );

const statusEvents = (tenantId: string, messageId: string) =>
  inTenant(tenantId, (q) =>
    q(
      `select topic, payload from tenant.outbox
        where topic = 'email.status' and payload->>'messageId' = $1 order by created_at, id`,
      [messageId],
    ),
  );

describe('a call that is not proven', () => {
  it('a wrong secret, no signature, a replay older than 5 minutes or a changed body: 401, nothing changed', async () => {
    const m = await sent(a.tenantId);
    const before = await snapshot(a.tenantId);
    const forgeries = [
      { secret: 'whsec_d3Jvbmctc2VjcmV0LWZvci10ZXN0cw==' },
      { unsigned: true },
      { ageSeconds: 6 * 60 },
      { changeBody: true },
    ];
    for (const options of forgeries) {
      const res = await postFakeEmailEvent('bounced', m.providerId, options);
      expect(res.status, JSON.stringify(options)).toBe(401);
      const body = (await res.json()) as { json: { code: string } };
      expect(body.json.code).toBe('UNAUTHENTICATED');
    }
    expect(await snapshot(a.tenantId)).toEqual(before);
  });

  it('a signature within 5 minutes is taken', async () => {
    const m = await sent(a.tenantId);
    const res = await postFakeEmailEvent('delivered', m.providerId, { ageSeconds: 4 * 60 });
    expect(res.status).toBe(204);
    expect(await statusOf(a.tenantId, m.messageId)).toBe('delivered');
  });

  it('with Resend and no EMAIL_WEBHOOK_SECRET, the public test secret is refused', async () => {
    const m = await sent(a.tenantId);
    const before = await snapshot(a.tenantId);
    vi.stubEnv('RESEND_API_KEY', 're_dummy_key_for_tests');
    const res = await postFakeEmailEvent('bounced', m.providerId);
    expect(res.status).toBe(401);
    expect(await snapshot(a.tenantId)).toEqual(before);
  });

  it('with Resend and EMAIL_WEBHOOK_SECRET, an event signed with it is taken', async () => {
    const m = await sent(a.tenantId);
    vi.stubEnv('RESEND_API_KEY', 're_dummy_key_for_tests');
    vi.stubEnv('EMAIL_WEBHOOK_SECRET', 'whsec_cmVzZW5kLXdlYmhvb2stc2VjcmV0LXRlc3Q=');
    expect((await postFakeEmailEvent('delivered', m.providerId)).status).toBe(204);
    expect(await statusOf(a.tenantId, m.messageId)).toBe('delivered');
  });

  it('refuses a body over 1 MiB with 413, even when it is signed, and changes nothing', async () => {
    const m = await sent(a.tenantId);
    const before = await snapshot(a.tenantId);
    const body = JSON.stringify({
      type: 'email.bounced',
      data: { email_id: m.providerId, padding: 'x'.repeat(EMAIL_EVENT_MAX_BYTES) },
    });
    const res = await testApp().fetch(
      new Request(`https://app.${process.env.APP_DOMAIN ?? 'erp.test'}${EMAIL_EVENTS_PATH}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...signFakeEvent(body) },
        body,
      }),
    );
    expect(res.status).toBe(413);
    expect(await snapshot(a.tenantId)).toEqual(before);
  });
});

describe('a proven call that names nothing known', () => {
  it('an unknown event type: 204, nothing changed', async () => {
    const m = await sent(a.tenantId);
    const before = await snapshot(a.tenantId);
    const res = await postFakeEmailEvent('bounced', m.providerId, { type: 'email.opened' });
    expect(res.status).toBe(204);
    expect(await snapshot(a.tenantId)).toEqual(before);
  });

  it('an unknown provider id: 204, nothing changed', async () => {
    const before = await snapshot(a.tenantId);
    const res = await postFakeEmailEvent('bounced', `unknown-${a.tenantId}`);
    expect(res.status).toBe(204);
    expect(await snapshot(a.tenantId)).toEqual(before);
  });

  it('a provider id the database cannot hold (U+0000) is an unknown message: 204, not an error', async () => {
    const m = await sent(a.tenantId);
    const before = await snapshot(a.tenantId);
    const res = await postFakeEmailEvent('bounced', `${m.providerId}\u0000`);
    expect(res.status).toBe(204);
    expect(await snapshot(a.tenantId)).toEqual(before);
  });
});

describe('a proven call about a message of a tenant that is not active', () => {
  it('every status: 204, nothing changed, and taken again once it is active', async () => {
    const c = await tenant('evc');
    const setStatus = (status: 'active' | 'closed') =>
      withConn('migrator', 'platform', (conn) =>
        conn.query('update platform.tenants set status = $2 where id = $1::uuid', [
          c.tenantId,
          status,
        ]),
      );
    try {
      const m = await sent(c.tenantId);
      const before = await snapshot(c.tenantId);
      await setStatus('closed');
      for (const status of ['delayed', 'delivered', 'bounced', 'complained'] as const) {
        const res = await postFakeEmailEvent(status, m.providerId);
        expect(res.status, status).toBe(204);
        expect(await res.text()).toBe('');
        expect(await snapshot(c.tenantId), status).toEqual(before);
      }
      await setStatus('active');
      expect((await postFakeEmailEvent('bounced', m.providerId)).status).toBe(204);
      expect(await statusOf(c.tenantId, m.messageId)).toBe('bounced');
    } finally {
      await dropTenant(c.tenantId);
    }
  });
});

describe('the status of a message', () => {
  it('moves forward with one audit row and the event row in the outbox', async () => {
    const m = await sent(a.tenantId);
    expect((await postFakeEmailEvent('delivered', m.providerId)).status).toBe(204);
    const [row] = (await messageRows(a.tenantId)).filter((r) => r.id === m.messageId);
    expect(row).toMatchObject({ status: 'delivered' });
    expect(new Date(row?.status_at as string).getTime()).toBeGreaterThanOrEqual(
      new Date(row?.created_at as string).getTime(),
    );
    expect(await statusAudit(a.tenantId, m.messageId)).toEqual([
      {
        action: 'email.status',
        actor_user_id: null,
        actor_staff_id: null,
        request_id: 'email-events',
        detail: { messageId: m.messageId, status: 'delivered', kind: 'workflow' },
      },
    ]);
    const events = await statusEvents(a.tenantId, m.messageId);
    expect(events.at(-1)).toEqual({
      topic: 'email.status',
      payload: {
        messageId: m.messageId,
        status: 'delivered',
        kind: 'workflow',
        ref: { kind: 'deal', id: 'deal-1' },
      },
    });
  });

  it('never moves backward: delivered then sent keeps delivered, with no second audit row', async () => {
    const m = await sent(a.tenantId);
    await postFakeEmailEvent('delivered', m.providerId);
    const before = await snapshot(a.tenantId);
    for (const status of ['sent', 'delayed', 'delivered'] as const) {
      expect((await postFakeEmailEvent(status, m.providerId)).status).toBe(204);
    }
    expect(await statusOf(a.tenantId, m.messageId)).toBe('delivered');
    expect(await snapshot(a.tenantId)).toEqual(before);
  });

  it('bounced and complained are final', async () => {
    const m = await sent(a.tenantId);
    await postFakeEmailEvent('bounced', m.providerId);
    const before = await snapshot(a.tenantId);
    await postFakeEmailEvent('complained', m.providerId);
    await postFakeEmailEvent('delivered', m.providerId);
    expect(await statusOf(a.tenantId, m.messageId)).toBe('bounced');
    expect(await snapshot(a.tenantId)).toEqual(before);
  });
});

describe('a bounce or complaint', () => {
  const suppressionsOf = (tenantId: string, to: string) =>
    inTenant(tenantId, (q) =>
      q(
        `select reason, message_id::text as message_id from tenant.email_suppressions
          where tenant_id = $1::uuid and address_hash = $2`,
        [tenantId, addressHash(tenantId, to)],
      ),
    );

  it('a bounce posted twice writes the suppression once; the next external and member messages are suppressed', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const m = await sent(a.tenantId);
    expect((await postFakeEmailEvent('bounced', m.providerId)).status).toBe(204);
    expect((await postFakeEmailEvent('bounced', m.providerId)).status).toBe(204);
    expect(await suppressionsOf(a.tenantId, m.to)).toEqual([
      { reason: 'bounce', message_id: m.messageId },
    ]);
    expect(await statusAudit(a.tenantId, m.messageId)).toHaveLength(1);
    const kinds = { kind: 'workflow' };
    const external = await sendEmail({
      ...content(m.to.toUpperCase()),
      tenant: { id: a.tenantId, audience: 'external', ...kinds },
    });
    const member = await sendEmail({
      ...content(m.to),
      tenant: { id: a.tenantId, audience: 'member', ...kinds },
    });
    expect(external.status).toBe('suppressed');
    expect(member.status).toBe('suppressed');
  });

  it('a complaint suppresses with reason complaint', async () => {
    const m = await sent(a.tenantId);
    await postFakeEmailEvent('delivered', m.providerId);
    expect((await postFakeEmailEvent('complained', m.providerId)).status).toBe(204);
    expect(await statusOf(a.tenantId, m.messageId)).toBe('complained');
    expect(await suppressionsOf(a.tenantId, m.to)).toEqual([
      { reason: 'complaint', message_id: m.messageId },
    ]);
  });

  it("an event of A's message changes no row of B, and B's address stays open", async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const to = address('shared');
    const inA = await sent(a.tenantId, to);
    const inB = await sent(b.tenantId, to);
    const before = await snapshot(b.tenantId);
    expect((await postFakeEmailEvent('bounced', inA.providerId)).status).toBe(204);
    expect(await statusOf(a.tenantId, inA.messageId)).toBe('bounced');
    expect(await snapshot(b.tenantId)).toEqual(before);
    expect(await statusOf(b.tenantId, inB.messageId)).toBe('sent');
    const again = await sendEmail({
      ...content(to),
      tenant: { id: b.tenantId, audience: 'external', kind: 'workflow' },
    });
    expect(again.status).toBe('sent');
    expect(await platformApi().email_send_find(inA.providerId)).toEqual({
      tenantId: a.tenantId,
      messageId: inA.messageId,
    });
  });
});
