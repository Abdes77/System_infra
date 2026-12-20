// F-12 (docs/security/findings.json): error reports and logs carry no email address, token,
// connection URL credentials or payment key. The staff API's default reporter is tested in
// packages/server-admin/test/security/F-12-reporter.test.ts.
import { randomUUID } from 'node:crypto';
import { platformApi } from '@erp/db';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { scrubSecrets } from '../../src/adapters/index.ts';
import { envelopeOf } from '../../src/middleware/report.ts';
import { CRON_CURSOR, cronRoute } from '../../src/routes/cron.ts';
import { testApp } from '../../src/testing.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const TOKEN = 'a1b2c3d4'.repeat(8);
const SECRETS = [
  'a@b.co',
  TOKEN,
  'erp_client:pw@',
  'postgres://erp_client:pw@db/x',
  'sk_test_abc123',
  'whsec_xyz',
];
const TEXT = `failed for a@b.co with ${TOKEN} at postgres://erp_client:pw@db/x using sk_test_abc123 and whsec_xyz`;

afterEach(() => vi.restoreAllMocks());

describe('F-12: secrets are scrubbed from reports and logs', () => {
  it('F-12: envelopeOf of an Error naming an address, token, URL credentials, key and secret contains none of them', () => {
    const error = new Error(TEXT);
    error.stack = `Error: ${TEXT}\n    at somewhere (file.ts:1:1)`;
    const envelope = envelopeOf(error, 'req-12345678', 'https://k@sentry.test/1');
    for (const secret of SECRETS) expect(envelope).not.toContain(secret);
    for (const marker of ['[email]', '[token]', '[credentials]', '[secret]']) {
      expect(envelope).toContain(marker);
    }
    // What is not secret stays.
    expect(envelope).toContain('req-12345678');
    const event = JSON.parse(envelope.split('\n')[2] as string);
    expect(event.exception.values[0].stacktrace.frames).toContainEqual(
      expect.objectContaining({ filename: 'file.ts', function: 'somewhere', lineno: 1, colno: 1 }),
    );
  });

  it('F-12: scrubSecrets replaces each kind and leaves other text alone', () => {
    expect(scrubSecrets(TEXT)).toBe(
      'failed for [email] with [token] at postgres://[credentials]@db/x using [secret] and [secret]',
    );
    expect(scrubSecrets('rk_live_ABC sk_live_x rk_test_y')).toBe('[secret] [secret] [secret]');
    expect(scrubSecrets('nothing to hide: 12345 abcdef')).toBe('nothing to hide: 12345 abcdef');
    // A hex string of another length is not a token.
    expect(scrubSecrets('a1b2c3d4'.repeat(4))).toBe('a1b2c3d4'.repeat(4));
  });

  it('F-12: scrubSecrets of a 2 MB text without a match takes linear time', () => {
    // An error message can hold a whole request body (up to 2 MB, F-09); a pattern retried at
    // every position took minutes on such a text and blocked the server.
    const size = 2 * 1024 * 1024;
    for (const unit of ['a', 'a.', 'a@', 'a@b.', 'a://', 'a://x:', 'f']) {
      const text = `${unit.repeat(Math.ceil(size / unit.length))}!`;
      const started = performance.now();
      scrubSecrets(text);
      expect([unit, performance.now() - started < 2000]).toEqual([unit, true]);
    }
    // A scheme that starts after a digit still loses its credentials.
    expect(scrubSecrets('x1postgres://u:p@db')).toBe('x1postgres://[credentials]@db');
    expect(scrubSecrets('see a.b@c.example.com.')).toBe('see [email].');
  });

  it('F-12: the error of a failed usage write reaches the console scrubbed', async () => {
    const { writeUsage, UsageCounters } = await import('../../src/usage.ts');
    const logged: unknown[][] = [];
    vi.spyOn(console, 'error').mockImplementation((...args) => void logged.push(args));
    const counters = new UsageCounters();
    counters.add('api_calls', 1);
    await writeUsage(
      async () => {
        throw new Error(TEXT);
      },
      '0190f300-0000-7000-8000-000000000001',
      counters,
    );
    expect(logged).toHaveLength(1);
    const text = logged[0]?.map(String).join(' ') ?? '';
    for (const secret of SECRETS) expect(text).not.toContain(secret);
    expect(text).toContain('[email]');
  });

  it('F-12: the error of a failed cron job reaches the console scrubbed', async () => {
    const logged: unknown[][] = [];
    vi.spyOn(console, 'error').mockImplementation((...args) => void logged.push(args));
    vi.stubEnv('CRON_SECRET', 'f12-cron-secret');
    const api = platformApi();
    // A cursor of this test only, so the walk never moves the shared `cron.sweep` under another
    // test file running in parallel on the same database.
    const cursorName = `${CRON_CURSOR}.test-f12-${randomUUID()}`;
    const cursor = await api.job_cursor_get(cursorName);
    try {
      const app = testApp({
        routes: [
          cronRoute({
            drain: false,
            cursor: cursorName,
            budgetMs: 0,
            jobs: [
              {
                name: 'failing',
                async run() {
                  throw new Error(TEXT);
                },
              },
            ],
          }),
        ],
      });
      const res = await app.fetch(
        new Request('https://app.erp.test/api/internal/cron', {
          method: 'POST',
          headers: { 'x-cron-secret': 'f12-cron-secret' },
        }),
      );
      expect(res.status).toBe(200);
    } finally {
      await api.job_cursor_set(cursorName, cursor ?? '');
      vi.unstubAllEnvs();
    }
    const text = logged.map((args) => args.map(String).join(' ')).join('\n');
    expect(text).toContain('cron: job failing failed');
    for (const secret of SECRETS) expect(text).not.toContain(secret);
    expect(text).toContain('[credentials]');
  });
});
