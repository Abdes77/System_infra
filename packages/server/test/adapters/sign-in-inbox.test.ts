// signInAs finds its code among the mail written since its send began (step TFX2S02): the shared
// fake inbox holds the mail of every test file of a run, and a sign-in that read all of it grew
// slower through a full run until a workspace of five members passed a test's time limit.
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { seedTenant, signInAs } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const saved = process.env.FAKE_INBOX_DIR;
afterEach(() => {
  vi.stubEnv('FAKE_INBOX_DIR', saved);
});

describe('signInAs and the fake inbox', () => {
  it('signs in without opening the mail written before its send', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'inbox-sign-in-'));
    vi.stubEnv('FAKE_INBOX_DIR', dir);
    const email = `${unique('inbox')}@example.test`;
    // Earlier mail of other files, as unreadable as can be: a reader that opened one would fail.
    const earlier = Date.now() - 60_000;
    for (let i = 0; i < 200; i++) {
      await writeFile(join(dir, `${earlier + i}-other-${i}.json`), '{', 'utf8');
    }
    // An earlier code for the same address is not the one used.
    const stale = {
      to: email,
      subject: 'Your sign-in code: 000000',
      html: '',
      text: '',
      sentAt: new Date(earlier + 500).toISOString(),
    };
    await writeFile(join(dir, `${earlier + 500}-stale.json`), JSON.stringify(stale), 'utf8');
    const tenant = await seedTenant({
      subdomain: unique('inbox'),
      plan: 'standard',
      users: [email],
    });

    const first = await signInAs(email, tenant.host);
    expect(first.userId).toBe(tenant.users[email]);
    expect(first.host).toBe(tenant.host);
    // A second sign-in uses its own new code, not the first one's (a code is used once).
    const second = await signInAs(email, tenant.host);
    expect(second.userId).toBe(first.userId);
    expect(second.cookie).not.toBe(first.cookie);
    // Reading the whole inbox, as signInAs did before, fails on the planted mail.
    await expect(readFakeInbox(email)).rejects.toThrow(SyntaxError);
  });
});
