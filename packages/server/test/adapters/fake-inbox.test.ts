// The fake inbox while another test run prunes it: a message listed by `readdir` and removed
// before it is read is skipped, never an error (tools/db/global-setup.mjs removes old messages).
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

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

const phantom = vi.hoisted(() => ({ names: [] as string[], written: [] as string[] }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    // Lists the messages there are and the ones `phantom.names` says were there a moment ago.
    readdir: async (dir: string) => [...(await actual.readdir(dir)), ...phantom.names],
    // Records the path of every file written, then writes it.
    writeFile: (async (file: string, ...rest: unknown[]) => {
      phantom.written.push(String(file));
      return (actual.writeFile as (...args: unknown[]) => unknown)(file, ...rest);
    }) as typeof actual.writeFile,
  };
});

const email = await import('../../src/adapters/email.ts');
const { readFakeInbox, readFakeInboxSince, sendEmail } = email;

const saved = process.env.FAKE_INBOX_DIR;
afterEach(() => {
  phantom.names = [];
  phantom.written = [];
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

describe('readFakeInbox, again', () => {
  it("opens another address's message once, and finds what each address got since", async () => {
    delete process.env.RESEND_API_KEY;
    const dir = await mkdtemp(join(tmpdir(), 'inbox-again-'));
    process.env.FAKE_INBOX_DIR = dir;
    const send = (to: string, subject: string) =>
      sendEmail({ to, subject, html: '', text: '', platform: true });
    const subjects = async (to: string) => (await readFakeInbox(to)).map((m) => m.subject);
    await send('Mine@example.test', 'First');
    const theirs = { to: 'theirs@example.test', subject: 'Theirs', html: '', text: '' };
    const file = join(dir, `${Date.now()}-theirs.json`);
    await writeFile(file, JSON.stringify({ ...theirs, sentAt: new Date().toISOString() }), 'utf8');
    expect(await subjects('mine@example.test')).toEqual(['First']);
    expect(await subjects('theirs@example.test')).toEqual(['Theirs']);

    // Now a reader that opened it would fail.
    await writeFile(file, '{', 'utf8');
    await send('mine@example.test', 'Second');
    expect(await subjects('MINE@example.test')).toEqual(['First', 'Second']);
    await expect(readFakeInbox('theirs@example.test')).rejects.toThrow(SyntaxError);
  });
});

describe('the order of the inbox', () => {
  it('is the order of the sends, also of twenty in one millisecond', async () => {
    delete process.env.RESEND_API_KEY;
    process.env.FAKE_INBOX_DIR = await mkdtemp(join(tmpdir(), 'inbox-order-'));
    const to = 'order@example.test';
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now());
    const wanted = Array.from({ length: 20 }, (_, i) => `Message ${i}`);
    try {
      for (const subject of wanted) {
        await sendEmail({ to, subject, html: '', text: '', platform: true });
      }
    } finally {
      now.mockRestore();
    }
    expect((await readFakeInbox(to)).map((m) => m.subject)).toEqual(wanted);
  });
});

describe('readFakeInboxSince', () => {
  it('opens only the messages written since the time given, and those that do not say when', async () => {
    delete process.env.RESEND_API_KEY;
    const dir = await mkdtemp(join(tmpdir(), 'inbox-since-'));
    process.env.FAKE_INBOX_DIR = dir;
    const to = 'since@example.test';
    const earlier = Date.now() - 60_000;
    // Older mail: one message to the same address, and one that is not whole JSON, which would
    // fail any reader that opened it.
    const old = { to, subject: 'Old', html: '', text: '', sentAt: new Date(earlier).toISOString() };
    await writeFile(join(dir, `${earlier}-old.json`), JSON.stringify(old), 'utf8');
    await writeFile(join(dir, `${earlier + 1}-broken.json`), '{', 'utf8');
    // A name without the time of its send is read whatever `since` is.
    const undated = { ...old, subject: 'Undated', sentAt: new Date(earlier + 2).toISOString() };
    await writeFile(join(dir, 'undated.json'), JSON.stringify(undated), 'utf8');
    const since = Date.now();
    await sendEmail({ to, subject: 'New', html: '<b>2</b>', text: '2', platform: true });
    await sendEmail({
      to: 'other@example.test',
      subject: 'Other',
      html: '',
      text: '',
      platform: true,
    });

    const box = await readFakeInboxSince(to, since);
    expect(box.map((m) => m.subject)).toEqual(['Undated', 'New']);
    expect(await readFakeInboxSince(to, Date.now() + 60_000)).toEqual([box[0]]);
    // The whole-inbox reader opens every message, the broken one too.
    await expect(readFakeInbox(to)).rejects.toThrow(SyntaxError);
  });
});

describe('the fake provider', () => {
  it('puts a message in the inbox whole: written under a name no reader lists, then renamed', async () => {
    delete process.env.RESEND_API_KEY;
    const dir = await mkdtemp(join(tmpdir(), 'inbox-whole-'));
    process.env.FAKE_INBOX_DIR = dir;
    const to = 'whole@example.test';
    await sendEmail({ to, subject: 'Whole', html: '<b>3</b>', text: '3', platform: true });

    const { readdir } = await import('node:fs/promises');
    // The messages only: the provider keeps its idempotency markers in `.keys` beside them.
    const names = (await readdir(dir)).filter((n) => n !== '.keys');
    expect(names).toHaveLength(1);
    const [name] = names as [string];
    expect(name).toMatch(/^\d+-[0-9a-f-]{36}\.json$/);
    // The one file written was the temporary; the message's own name was never half written.
    expect(phantom.written.filter((f) => dirname(f) === dir)).toEqual([join(dir, `.${name}.tmp`)]);
    expect((await readFakeInbox(to)).map((m) => m.subject)).toEqual(['Whole']);
  });
});
