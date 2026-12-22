import { mkdtemp, readdir, readFile as readFileText } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitChange, getTenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, type TestTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  enqueueJob,
  MAX_FILE_BYTES,
  readFakeInbox,
  readFile,
  sendEmail,
  storeFile,
} from '../../src/adapters/index.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const actor = () => ({ userId: null, staffId: newId(), requestId: newId() });
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

describe('email', () => {
  it('round-trips through the fake inbox', async () => {
    vi.stubEnv('RESEND_API_KEY', undefined);
    vi.stubEnv('FAKE_INBOX_DIR', await mkdtemp(join(tmpdir(), 'inbox-')));
    const to = `${newId()}@example.test`;
    await sendEmail({ to, subject: 'Code', html: '<b>123456</b>', text: '123456', platform: true });
    await sendEmail({
      to: 'other@example.test',
      subject: 'x',
      html: 'x',
      text: 'x',
      platform: true,
    });
    const box = await readFakeInbox(to);
    expect(box).toHaveLength(1);
    expect(box[0]).toMatchObject({ to, subject: 'Code', html: '<b>123456</b>', text: '123456' });
  });

  it('keeps one message per idempotency key in the fake inbox', async () => {
    vi.stubEnv('RESEND_API_KEY', undefined);
    vi.stubEnv('FAKE_INBOX_DIR', await mkdtemp(join(tmpdir(), 'inbox-')));
    const to = `${newId()}@example.test`;
    // Platform mail (T09C: every send chooses); the key rides in the message.
    const message = { to, subject: 'Once', html: 'x', text: 'x', platform: true as const };
    await sendEmail({ ...message, idempotencyKey: 'job:1' });
    await sendEmail({ ...message, idempotencyKey: 'job:1' });
    expect(await readFakeInbox(to)).toHaveLength(1);
    await sendEmail({ ...message, idempotencyKey: 'job:2' });
    await sendEmail(message);
    // File names start with the millisecond: the last one is sent in a later one.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await sendEmail({ ...message, subject: 'Last' });
    expect(await readFakeInbox(to)).toHaveLength(4);
    // Readers that sort the file names (the browser tests) see the messages in sending order.
    const dir = process.env.FAKE_INBOX_DIR as string;
    const names = (await readdir(dir)).filter((n) => n.endsWith('.json')).sort();
    expect(names).toHaveLength(4);
    const last = JSON.parse(await readFileText(join(dir, names.at(-1) as string), 'utf8'));
    expect(last.subject).toBe('Last');
  });

  it('sends the idempotency key to Resend as the header Idempotency-Key', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('RESEND_API_KEY', 'test-key-not-real');
    try {
      const message = {
        to: 'a@example.test',
        subject: 's',
        html: 'h',
        text: 't',
        platform: true as const,
      };
      await sendEmail({ ...message, idempotencyKey: 'auth.invitation.email:1' });
      await sendEmail(message);
      await sendEmail(message);
      const headersOf = (n: number) =>
        new Headers((fetchMock.mock.calls[n] as unknown as [string, RequestInit])[1].headers);
      expect(headersOf(0).get('idempotency-key')).toBe('auth.invitation.email:1');
      // A message without a key gets one of its own (T09C, design 2.24): never another's, never
      // the same for two messages, so Resend never takes a new message for a repeat.
      const own = [headersOf(1).get('idempotency-key'), headersOf(2).get('idempotency-key')];
      expect(own[0]).toMatch(/^[0-9a-f-]{36}$/);
      expect(own[1]).toMatch(/^[0-9a-f-]{36}$/);
      expect(own[0]).not.toBe(own[1]);
      expect(own).not.toContain('auth.invitation.email:1');
    } finally {
      vi.stubEnv('RESEND_API_KEY', undefined);
      vi.unstubAllGlobals();
    }
  });
});

describe('files and jobs', () => {
  let t: TestTenant;
  beforeAll(async () => {
    t = await createTestTenant();
  });
  afterAll(async () => {
    await purgeTenant(t.tenantId);
  });

  it('stores and reads a PNG', async () => {
    const db = getTenantDb(t.tenantId);
    const id = await storeFile(db, actor(), { kind: 'logo', contentType: 'image/png', bytes: PNG });
    const file = await readFile(db, id);
    expect(file).toMatchObject({ id, kind: 'logo', contentType: 'image/png', size: PNG.length });
    expect([...(file?.bytes ?? [])]).toEqual([...PNG]);
    expect(await readFile(db, newId())).toBeNull();
  });

  it('rejects other types, wrong content and files over 512 kB', async () => {
    const db = getTenantDb(t.tenantId);
    const store = (contentType: string, bytes: Uint8Array) =>
      storeFile(db, actor(), { kind: 'logo', contentType, bytes });
    await expect(store('image/gif', PNG)).rejects.toBeInstanceOf(ValidationError);
    await expect(store('image/jpeg', PNG)).rejects.toBeInstanceOf(ValidationError);
    const big = new Uint8Array(MAX_FILE_BYTES + 1);
    big.set(PNG);
    await expect(store('image/png', big)).rejects.toBeInstanceOf(ValidationError);
    const max = new Uint8Array(MAX_FILE_BYTES);
    max.set(PNG);
    await expect(store('image/png', max)).resolves.toBeTypeOf('string');
  });

  const jobRows = (name: string) =>
    withConn('admin', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      const rows = await c.query(`select payload from tenant.outbox where topic = $1`, [
        `job.${name}`,
      ]);
      await c.query('rollback');
      return rows;
    });

  it('writes the job row in the caller transaction', async () => {
    const name = `j${newId().replaceAll('-', '')}`;
    const db = getTenantDb(t.tenantId);
    const change = (fail: boolean) => ({
      actor: actor(),
      action: 'test.job',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx: Parameters<typeof enqueueJob>[0]) => {
        await enqueueJob(tx, name, { n: 1 });
        if (fail) throw new Error('rollback');
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.job', payload: {} }],
    });
    await expect(commitChange(db, change(true))).rejects.toThrow('rollback');
    expect(await jobRows(name)).toHaveLength(0);
    await commitChange(db, change(false));
    expect(await jobRows(name)).toEqual([{ payload: { n: 1 } }]);
  });
});
