// Calls the real internet through the gate. Run with `LIVE_EGRESS=1 pnpm test:live egress` on a
// hosted machine (no proxy in between); skipped otherwise.
import { writeSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { egressFromEnv } from '../../src/index.ts';

const ready = Boolean(process.env.LIVE_EGRESS);
if (!ready) {
  writeSync(
    2,
    'live egress: skipped, LIVE_EGRESS is not set (run on a hosted machine: docs/HUMAN_TODO.md section 9)\n',
  );
}

describe.skipIf(!ready)('live egress', () => {
  const egress = egressFromEnv();
  const policy = { hosts: ['example.com'] };

  it('reaches example.com from a public address', async () => {
    const res = await egress.request({ method: 'GET', url: 'https://example.com/' }, policy);
    expect(res.status).toBe(200);
    expect(res.address).not.toMatch(/^(10\.|127\.|169\.254\.|192\.168\.)/);
  });

  it('refuses the metadata address over http and https', async () => {
    await expect(
      egress.request({ method: 'GET', url: 'http://169.254.169.254/' }, policy),
    ).rejects.toMatchObject({ code: 'scheme' });
    await expect(
      egress.request({ method: 'GET', url: 'https://169.254.169.254/' }, policy),
    ).rejects.toMatchObject({ code: 'ip_literal' });
  });

  it('refuses a host outside the policy', async () => {
    await expect(
      egress.request({ method: 'GET', url: 'https://example.org/' }, policy),
    ).rejects.toMatchObject({ code: 'host_not_allowed' });
  });
});
