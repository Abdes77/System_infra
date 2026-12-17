// The `emails_sent` meter of `sendEmail` (design part 11, 2.19): a message sent for a tenant adds
// 1 to that tenant's UTC day after it was delivered; the write never fails or blocks a send.
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, type TestTenant, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFakeInbox, sendEmail } from '../../src/adapters/index.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const today = () => new Date().toISOString().slice(0, 10);
const message = (to: string) => ({
  to,
  subject: 'Hello',
  html: '<b>hi</b>',
  text: 'hi',
  platform: true as const,
});

let t: TestTenant;
const saved = { key: process.env.RESEND_API_KEY, inbox: process.env.FAKE_INBOX_DIR };
beforeAll(async () => {
  t = await createTestTenant();
});
afterAll(async () => {
  await purgeTenant(t.tenantId);
});
beforeEach(async () => {
  vi.stubEnv('RESEND_API_KEY', undefined);
  vi.stubEnv('FAKE_INBOX_DIR', await mkdtemp(join(tmpdir(), 'inbox-')));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const [name, value] of [
    ['RESEND_API_KEY', saved.key],
    ['FAKE_INBOX_DIR', saved.inbox],
  ] as const) {
    vi.stubEnv(name, value);
  }
});

const sentOf = async (tenantId: string, day: string): Promise<number> => {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      `select value from platform.usage_daily
        where tenant_id = $1 and metric = 'emails_sent' and day = $2`,
      [tenantId, day],
    ),
  );
  return rows.reduce((sum, r) => sum + Number(r.value), 0);
};

describe('emails_sent', () => {
  it('a message with a tenantId adds 1 to the tenant day through the real usage_add', async () => {
    const day = today();
    const before = await sentOf(t.tenantId, day);
    const to = `${newId()}@example.test`;
    await sendEmail({ ...message(to), tenantId: t.tenantId });
    expect(await readFakeInbox(to)).toHaveLength(1);
    expect(await sentOf(t.tenantId, day)).toBe(before + 1);
    await sendEmail({ ...message(to), tenantId: t.tenantId });
    expect(await sentOf(t.tenantId, day)).toBe(before + 2);
  });

  it('a repeat of an idempotency key the fake inbox already sent counts nothing', async () => {
    const usage = vi.fn(async (_batch: UsageItem[]) => {});
    const to = `${newId()}@example.test`;
    const keyed = { ...message(to), tenantId: t.tenantId, idempotencyKey: `usage:${to}` };
    await sendEmail(keyed, { usage });
    await sendEmail(keyed, { usage });
    expect(await readFakeInbox(to)).toHaveLength(1);
    expect(usage).toHaveBeenCalledTimes(1);
    await sendEmail({ ...keyed, idempotencyKey: `usage2:${to}` }, { usage });
    expect(await readFakeInbox(to)).toHaveLength(2);
    expect(usage).toHaveBeenCalledTimes(2);
  });

  it('a message without a tenantId writes nothing', async () => {
    const usage = vi.fn(async (_batch: UsageItem[]) => {});
    const to = `${newId()}@example.test`;
    await sendEmail(message(to), { usage });
    expect(await readFakeInbox(to)).toHaveLength(1);
    expect(usage).not.toHaveBeenCalled();
  });

  it('passes one emails_sent item of the UTC day to the writer it is given', async () => {
    const day = today();
    const usage = vi.fn(async (_batch: UsageItem[]) => {});
    await sendEmail({ ...message(`${newId()}@example.test`), tenantId: t.tenantId }, { usage });
    expect(usage.mock.calls).toEqual([
      [[{ tenantId: t.tenantId, day, metric: 'emails_sent', value: 1 }]],
    ]);
  });

  it('a rejected usage write is logged and swallowed; the message is delivered', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const to = `${newId()}@example.test`;
    const usage = async () => {
      throw new Error(`database down for ${to}`);
    };
    await expect(
      sendEmail({ ...message(to), tenantId: t.tenantId }, { usage }),
    ).resolves.toMatchObject({ status: 'sent', messageId: null });
    expect(await readFakeInbox(to)).toHaveLength(1);
    expect(log).toHaveBeenCalledTimes(1);
    const line = log.mock.calls[0]?.map(String).join(' ') ?? '';
    expect(line).toContain('usage.write_failed');
    expect(line).toContain('database down');
    // The error is scrubbed: the address does not reach the log.
    expect(line).not.toContain(to);
  });

  it('a failed send throws and writes no usage', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('no', { status: 500 })),
    );
    const usage = vi.fn(async (_batch: UsageItem[]) => {});
    await expect(
      sendEmail({ ...message(`${newId()}@example.test`), tenantId: t.tenantId }, { usage }),
    ).rejects.toThrow(/Resend answered 500/);
    expect(usage).not.toHaveBeenCalled();
  });

  it('sends Resend the same body as before: no tenantId in it', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
    const fetchSpy = vi.fn(
      async (_url: string, _init: RequestInit) => new Response('{}', { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchSpy);
    const usage = vi.fn(async (_batch: UsageItem[]) => {});
    const to = `${newId()}@example.test`;
    await sendEmail({ ...message(to), tenantId: t.tenantId }, { usage });
    const body = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body));
    expect(Object.keys(body).sort()).toEqual(['from', 'html', 'subject', 'text', 'to']);
    expect(usage).toHaveBeenCalledTimes(1);
  });
});
