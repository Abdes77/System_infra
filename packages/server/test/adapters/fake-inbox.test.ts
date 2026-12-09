// The fake inbox while another test run prunes it: a message listed by `readdir` and removed
// before it is read is skipped, never an error (tools/db/global-setup.mjs removes old messages).
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const phantom = vi.hoisted(() => ({ names: [] as string[] }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    // Lists the messages there are and the ones `phantom.names` says were there a moment ago.
    readdir: async (dir: string) => [...(await actual.readdir(dir)), ...phantom.names],
  };
});

const { readFakeInbox, sendEmail } = await import('../../src/adapters/email.ts');

const saved = process.env.FAKE_INBOX_DIR;
afterEach(() => {
  phantom.names = [];
  if (saved === undefined) delete process.env.FAKE_INBOX_DIR;
  else process.env.FAKE_INBOX_DIR = saved;
});

describe('readFakeInbox', () => {
  it('skips a message removed between listing and reading', async () => {
    delete process.env.RESEND_API_KEY;
    process.env.FAKE_INBOX_DIR = await mkdtemp(join(tmpdir(), 'inbox-pruned-'));
    const to = 'pruned@example.test';
    await sendEmail({ to, subject: 'Code', html: '<b>1</b>', text: '1', platform: true });
    phantom.names = ['0000000000000-gone.json'];
    const box = await readFakeInbox(to);
    expect(box).toHaveLength(1);
    expect(box[0]).toMatchObject({ to, subject: 'Code' });
  });

  it('still fails on a message it cannot read for another reason', async () => {
    process.env.FAKE_INBOX_DIR = await mkdtemp(join(tmpdir(), 'inbox-broken-'));
    // A directory with a message's name: reading it is EISDIR, not a removed file.
    const { mkdir } = await import('node:fs/promises');
    await mkdir(join(process.env.FAKE_INBOX_DIR, '0000000000001-dir.json'));
    await expect(readFakeInbox('x@example.test')).rejects.toMatchObject({ code: 'EISDIR' });
  });
});
