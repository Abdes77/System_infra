// readFakeInbox lists the inbox and then reads each file; a message that another test run's
// prune removes in between is skipped instead of failing the reader (the P00S08 flake).
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';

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

const vanish = new Set<string>();

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...real,
    readFile: (async (path: string, ...rest: unknown[]) => {
      if (typeof path === 'string' && vanish.has(path)) await real.rm(path);
      return (real.readFile as (...args: unknown[]) => unknown)(path, ...rest);
    }) as typeof real.readFile,
  };
});

const { readFakeInbox, sendEmail } = await import('../../src/adapters/email.ts');
const { readdir } = await import('node:fs/promises');

const saved = process.env.FAKE_INBOX_DIR;
afterAll(() => {
  if (saved === undefined) delete process.env.FAKE_INBOX_DIR;
  else process.env.FAKE_INBOX_DIR = saved;
});

describe('readFakeInbox', () => {
  it('skips a message removed between the listing and the read', async () => {
    delete process.env.RESEND_API_KEY;
    const dir = await mkdtemp(join(tmpdir(), 'inbox-prune-'));
    process.env.FAKE_INBOX_DIR = dir;
    const to = `${newId()}@example.test`;
    await sendEmail({ to, subject: 'old', html: 'old', text: 'old', platform: true });
    await new Promise((r) => setTimeout(r, 5));
    await sendEmail({ to, subject: 'new', html: 'new', text: 'new', platform: true });
    // The messages only: the fake provider keeps its idempotency markers in `.keys` beside them.
    const [oldest] = (await readdir(dir)).filter((n) => n.endsWith('.json')).sort();
    vanish.add(join(dir, oldest as string));

    const box = await readFakeInbox(to);
    expect(box.map((m) => m.subject)).toEqual(['new']);
    await rm(dir, { recursive: true, force: true });
  });
});
