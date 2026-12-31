// The guards of the tenant path, the events route and the domain add that need the database
// package and the provider watched (T09CS13, design part 9, 2.24, 2.29, 2.30, 2.33 and 5):
// no tenant transaction is open while the provider is called; no log line, header or tag holds
// a subject or a body; a read or a write that fails is a transient error with no row and nothing
// sent; an event whose signature fails reads nothing at all; a clean-up that fails after a
// refused domain add never replaces the refusal.

import type { Actor, TenantReadTx } from '@erp/db';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type EmailProvider, fakeEmailProvider } from '../../src/adapters/email-provider.ts';
import { readFakeInbox, sendEmail } from '../../src/adapters/index.ts';
import { addEmailDomain, EmailDomainRefused } from '../../src/email/domains.ts';
import { postFakeEmailEvent } from '../../src/testing.ts';
import {
  address,
  content,
  dropTenant,
  freshEnv,
  messageRows,
  RUN,
  restoreEnv,
  setLimits,
  tenant,
} from './tenant-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const watch = vi.hoisted(() => ({
  /** Tenant transactions open right now (reads and `commitChange`). */
  open: 0,
  /** Tenant transactions opened since the last reset. */
  opened: 0,
  /** `open` at each call of the provider's `send`. */
  atSend: [] as number[],
  /** The headers and tags of each send. */
  requests: [] as { headers: Record<string, string>; tags: Record<string, string> }[],
  /** Calls of `email_send_find`. */
  finds: 0,
  /** The next `email_tenant_info` fails. */
  failInfo: false,
  /** The next `commitChange` fails. */
  failCommit: false,
  /** The next `email_domain_remove` fails. */
  failRemove: false,
  /** The next send is refused for good by the provider with this status. */
  refuseSend: null as number | null,
}));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const track = async <T>(run: () => Promise<T>): Promise<T> => {
    watch.open += 1;
    watch.opened += 1;
    try {
      return await run();
    } finally {
      watch.open -= 1;
    }
  };
  return {
    ...real,
    getTenantDb: ((tenantId: string, role?: Parameters<typeof real.getTenantDb>[1]) => {
      // The same handle (commitChange knows it), its reads counted.
      const db = real.getTenantDb(tenantId, role);
      const read = db.read.bind(db);
      Object.assign(db, {
        read: <T>(fn: (tx: TenantReadTx) => Promise<T>) => track(() => read(fn)),
      });
      return db;
    }) as typeof real.getTenantDb,
    commitChange: ((db, change) => {
      if (watch.failCommit) {
        watch.failCommit = false;
        return Promise.reject(new Error('injected write failure'));
      }
      return track(() => real.commitChange(db, change));
    }) as typeof real.commitChange,
    platformApi: ((...args: Parameters<typeof real.platformApi>) => {
      const api = real.platformApi(...args);
      return {
        ...api,
        async email_tenant_info(tenantId: string) {
          if (watch.failInfo) {
            watch.failInfo = false;
            throw new Error('injected platform failure');
          }
          return api.email_tenant_info(tenantId);
        },
        async email_send_find(providerId: string) {
          watch.finds += 1;
          return api.email_send_find(providerId);
        },
        async email_domain_remove(tenantId: string, domain: string) {
          if (watch.failRemove) {
            watch.failRemove = false;
            throw new Error('injected clean-up failure');
          }
          return api.email_domain_remove(tenantId, domain);
        },
      };
    }) as typeof real.platformApi,
  };
});

vi.mock('../../src/adapters/email-provider.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/adapters/email-provider.ts')>();
  return {
    ...real,
    emailProvider: (): EmailProvider => {
      const provider = real.emailProvider();
      return {
        ...provider,
        async send(m) {
          watch.atSend.push(watch.open);
          watch.requests.push({ headers: { ...m.headers }, tags: { ...m.tags } });
          if (watch.refuseSend !== null) {
            const status = watch.refuseSend;
            watch.refuseSend = null;
            throw new real.EmailProviderError(`email: Resend answered ${status}`, status);
          }
          return provider.send(m);
        },
      };
    },
  };
});

type T = { tenantId: string; subdomain: string };
let a: T;
let trial: T;
const actor: Actor = { userId: null, staffId: null, requestId: 'email-guards-test' };
const SECRETS = ['secret-subject', 'secret-html', 'secret-text'];

beforeAll(async () => {
  [a, trial] = await Promise.all([tenant('ga'), tenant('gtrial')]);
  await setLimits(trial.tenantId, { 'email.external': 0 });
}, 60_000);
afterAll(async () => {
  for (const t of [a, trial]) await dropTenant(t?.tenantId);
});
beforeEach(async () => {
  await freshEnv();
  Object.assign(watch, {
    open: 0,
    opened: 0,
    atSend: [],
    requests: [],
    finds: 0,
    failInfo: false,
    failCommit: false,
    failRemove: false,
    refuseSend: null,
  });
});
afterEach(restoreEnv);

const rowsTo = async (tenantId: string, to: string) =>
  (await messageRows(tenantId)).filter((r) => r.recipient === to);

describe('the send (design 2.24)', () => {
  it('no tenant transaction is open while the provider is called', async () => {
    const member = await sendEmail({
      ...content(address()),
      tenant: { id: a.tenantId, audience: 'member', kind: 'notification' },
    });
    const external = await sendEmail({
      ...content(address()),
      tenant: { id: a.tenantId, audience: 'external', kind: 'workflow' },
      idempotencyKey: newId(),
    });
    expect([member.status, external.status]).toEqual(['sent', 'sent']);
    expect(watch.atSend).toEqual([0, 0]);
    // The read before and the row after were counted: the watch saw the transactions.
    expect(watch.opened).toBeGreaterThanOrEqual(4);
    expect(watch.open).toBe(0);
  });

  it('no log line, header or tag holds the subject or a body, whatever the outcome', async () => {
    const lines: string[] = [];
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        lines.push(args.map((x) => (x instanceof Error ? String(x.stack) : String(x))).join(' '));
      });
    }
    const send = (to: string, tenantId: string, audience: 'member' | 'external') =>
      sendEmail({
        ...content(to),
        tenant: { id: tenantId, audience, kind: 'workflow' },
      }).catch((error: unknown) => error);
    // Sent, invalid, held, refused for good by the provider, and a transient failure.
    await send(address(), a.tenantId, 'external');
    await send('not an address', a.tenantId, 'external');
    await send(address(), trial.tenantId, 'external');
    watch.refuseSend = 422;
    await send(address(), a.tenantId, 'member');
    watch.failInfo = true;
    await send(address(), a.tenantId, 'member');
    watch.failCommit = true;
    await send(address(), a.tenantId, 'member');
    expect(lines.length).toBeGreaterThan(0);
    expect(watch.requests.length).toBeGreaterThanOrEqual(3);
    const seen = JSON.stringify([lines, watch.requests]);
    for (const secret of SECRETS) expect(seen).not.toContain(secret);
    for (const r of watch.requests) {
      expect(Object.keys(r.headers)).toEqual(['x-erp-message']);
      expect(Object.keys(r.tags).sort()).toEqual(['erp_message', 'erp_tenant']);
      expect(r.tags.erp_tenant).toBe(a.tenantId);
    }
  });
});

describe('every exit is a row or a transient error with none (design 2.24)', () => {
  it('a platform read that fails: transient, no row, nothing sent; the retry sends once', async () => {
    const to = address();
    const message = {
      ...content(to),
      tenant: { id: a.tenantId, audience: 'external' as const, kind: 'workflow' },
      idempotencyKey: newId(),
    };
    watch.failInfo = true;
    await expect(sendEmail(message)).rejects.toMatchObject({
      name: 'EmailSendError',
      transient: true,
      code: 'unavailable',
    });
    expect(watch.atSend).toEqual([]);
    expect(await readFakeInbox(to)).toEqual([]);
    expect(await rowsTo(a.tenantId, to)).toEqual([]);
    expect((await sendEmail(message)).status).toBe('sent');
    expect(await readFakeInbox(to)).toHaveLength(1);
    expect(await rowsTo(a.tenantId, to)).toHaveLength(1);
  });

  it('the row of a refusal that cannot be written: transient, no row, nothing sent', async () => {
    const to = 'not an address';
    const key = newId();
    const message = {
      ...content(to),
      tenant: { id: a.tenantId, audience: 'member' as const, kind: 'workflow' },
      idempotencyKey: key,
    };
    watch.failCommit = true;
    await expect(sendEmail(message)).rejects.toMatchObject({
      name: 'EmailSendError',
      transient: true,
      code: 'unavailable',
    });
    expect(watch.atSend).toEqual([]);
    const byKey = async () =>
      (await messageRows(a.tenantId)).filter((r) => r.idempotency_key === key);
    expect(await byKey()).toEqual([]);
    expect(await sendEmail(message)).toMatchObject({ status: 'invalid', messageId: key });
    expect(await byKey()).toHaveLength(1);
  });

  it('a permanent refusal of the provider leaves its failed row and sends nothing again', async () => {
    const to = address();
    const message = {
      ...content(to),
      tenant: { id: a.tenantId, audience: 'member' as const, kind: 'workflow' },
      idempotencyKey: newId(),
    };
    watch.refuseSend = 422;
    await expect(sendEmail(message)).rejects.toMatchObject({
      transient: false,
      code: 'provider_422',
    });
    expect(await rowsTo(a.tenantId, to)).toEqual([
      expect.objectContaining({ status: 'failed', error_code: 'provider_422' }),
    ]);
    await expect(sendEmail(message)).rejects.toMatchObject({ transient: false });
    expect(watch.atSend).toHaveLength(1);
    expect(await rowsTo(a.tenantId, to)).toHaveLength(1);
  });
});

describe('the events route (design 2.30)', () => {
  it('an event whose signature fails reads nothing: no lookup, no tenant transaction', async () => {
    const sent = await sendEmail({
      ...content(address()),
      tenant: { id: a.tenantId, audience: 'external', kind: 'workflow' },
    });
    if (sent.status !== 'sent' || !sent.providerId) throw new Error(sent.status);
    const providerId = sent.providerId;
    watch.opened = 0;
    watch.finds = 0;
    const forgeries = [
      { secret: 'whsec_d3Jvbmctc2VjcmV0LWZvci10ZXN0cw==' },
      { unsigned: true },
      { ageSeconds: 5 * 60 + 2 },
      // Signed in the future, beyond the 5 minutes.
      { ageSeconds: -(5 * 60 + 2) },
      { changeBody: true },
    ];
    for (const options of forgeries) {
      const res = await postFakeEmailEvent('bounced', providerId, options);
      expect(res.status, JSON.stringify(options)).toBe(401);
    }
    expect(watch.finds).toBe(0);
    expect(watch.opened).toBe(0);
    // The proven event is looked up once and changes the message.
    expect((await postFakeEmailEvent('delivered', providerId)).status).toBe(204);
    expect(watch.finds).toBe(1);
    const row = (await messageRows(a.tenantId)).find((r) => r.id === sent.messageId);
    expect(row?.status).toBe('delivered');
  });
});

describe('the domain add (design 4.4)', () => {
  it('a clean-up that fails after the provider refused keeps the refusal provider_error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const name = `guard-${RUN}-${newId().slice(0, 8)}.example.test`;
    const provider: EmailProvider = {
      ...fakeEmailProvider(),
      async createDomain() {
        throw new Error('the provider is down');
      },
    };
    watch.failRemove = true;
    const error = await addEmailDomain(a.tenantId, actor, name, { provider }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(EmailDomainRefused);
    expect((error as EmailDomainRefused).code).toBe('provider_error');
    // The row the failed clean-up left is removed now.
    expect(await platformApi().email_domain_remove(a.tenantId, name)).toBe(true);
  });
});
