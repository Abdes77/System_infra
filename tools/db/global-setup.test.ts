// pruneFakeInbox removes the messages and the idempotency markers of earlier runs, and nothing
// a run in progress still needs.
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emailProvider } from '../../packages/server/src/adapters/email-provider.ts';
import { deleteStaleTestTenants, pruneFakeInbox, SETUP_DELETE } from './global-setup.mjs';

const saved = { key: process.env.RESEND_API_KEY, inbox: process.env.FAKE_INBOX_DIR };
const dirs: string[] = [];
afterEach(async () => {
  for (const [name, value] of [
    ['RESEND_API_KEY', saved.key],
    ['FAKE_INBOX_DIR', saved.inbox],
  ] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function inbox(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'inbox-global-setup-'));
  dirs.push(dir);
  return dir;
}

/** Sets the last write of every file of `dir` to `minutes` ago. */
async function age(dir: string, minutes: number): Promise<void> {
  const then = new Date(Date.now() - minutes * 60_000);
  for (const name of await readdir(dir)) await utimes(join(dir, name), then, then);
}

const message = (idempotencyKey: string) => ({
  from: 'platform@example.test',
  to: 'someone@example.test',
  subject: 'Hello',
  html: '<p>Hi</p>',
  text: 'Hi',
  headers: {},
  idempotencyKey,
  tags: {},
});

describe('pruneFakeInbox', () => {
  it('removes the messages and the idempotency markers of earlier runs', async () => {
    const dir = await inbox();
    delete process.env.RESEND_API_KEY;
    process.env.FAKE_INBOX_DIR = dir;
    await emailProvider().send(message('key-old-1'));
    await emailProvider().send(message('key-old-2'));
    expect((await readdir(dir)).filter((n) => n.endsWith('.json'))).toHaveLength(2);
    expect(await readdir(join(dir, '.keys'))).toHaveLength(2);
    await age(join(dir, '.keys'), 6);
    await age(dir, 6);

    pruneFakeInbox(5, dir);

    expect(await readdir(dir)).toEqual(['.keys']);
    expect(await readdir(join(dir, '.keys'))).toEqual([]);
  });

  it('keeps what a run in progress wrote: a repeated key is still sent once', async () => {
    const dir = await inbox();
    delete process.env.RESEND_API_KEY;
    process.env.FAKE_INBOX_DIR = dir;
    const first = await emailProvider().send(message('key-new'));

    pruneFakeInbox(5, dir);

    expect((await readdir(dir)).filter((n) => n.endsWith('.json'))).toHaveLength(1);
    expect(await readdir(join(dir, '.keys'))).toHaveLength(1);
    expect(await emailProvider().send(message('key-new'))).toEqual({ ...first, repeated: true });
    expect((await readdir(dir)).filter((n) => n.endsWith('.json'))).toHaveLength(1);
  });

  it('leaves other files of the inbox alone and takes a missing folder as empty', async () => {
    const dir = await inbox();
    await mkdir(join(dir, 'other'));
    await writeFile(join(dir, 'notes.txt'), 'kept', 'utf8');
    await age(dir, 60);

    pruneFakeInbox(5, dir);
    pruneFakeInbox(5, join(dir, 'missing'));

    expect((await readdir(dir)).sort()).toEqual(['notes.txt', 'other']);
    expect(existsSync(join(dir, 'missing'))).toBe(false);
  });

  it("removes a message's temporary left by a stopped send, once it is old", async () => {
    const dir = await inbox();
    await writeFile(join(dir, '.1-old.json.tmp'), '{"to"', 'utf8');
    await age(dir, 6);
    await writeFile(join(dir, '.2-new.json.tmp'), '{"to"', 'utf8');

    pruneFakeInbox(5, dir);

    expect(await readdir(dir)).toEqual(['.2-new.json.tmp']);
  });
});

describe('the delete of stale test tenants in the setup', () => {
  it('uses the long cutoffs and a time limit of at most 60 seconds', () => {
    expect(SETUP_DELETE.closedMinutes).toBe(60);
    expect(SETUP_DELETE.createdMinutes).toBe(120);
    expect(SETUP_DELETE.timeLimitMs).toBeGreaterThan(0);
    expect(SETUP_DELETE.timeLimitMs).toBeLessThanOrEqual(60_000);
  });

  it('is logged and returns 0 when the guard refuses, never failing the run', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const saved = process.env.PGSERVICE;
    process.env.PGSERVICE = 'production';
    try {
      expect(await deleteStaleTestTenants()).toBe(0);
    } finally {
      if (saved === undefined) delete process.env.PGSERVICE;
      else process.env.PGSERVICE = saved;
      const message = String(warn.mock.calls[0]?.[0]);
      warn.mockRestore();
      expect(message).toContain('prune-test-tenants: refused');
    }
  });
});
