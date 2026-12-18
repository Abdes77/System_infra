// Proves the Cloudflare sandbox against the real Workers for Platforms account (design part 19,
// section 8 items 2 to 4): deploys a script that calls nothing and returns a constant, runs it
// through the operator's dispatch Worker, deploys and runs one whose fetch targets another host
// and checks that it did not reach it, and removes both. Run with `pnpm test:live scripts`;
// skipped unless ERP_LIVE=1 (which `pnpm test:live` sets) and the five Cloudflare variables are
// set. No run token exists before T19C, so the run carries a placeholder token and API base:
// neither script calls the platform.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { compileScript } from '../../src/compile.ts';
import { sandboxFromEnv } from '../../src/env.ts';
import { DEFAULT_LIMITS } from '../../src/limits.ts';
import { deploymentName, type RunRequest } from '../../src/types.ts';

const ready =
  process.env.ERP_LIVE === '1' &&
  [
    process.env.CF_ACCOUNT_ID,
    process.env.CF_API_TOKEN,
    process.env.CF_DISPATCH_NAMESPACE,
    process.env.SCRIPT_DISPATCH_URL,
    process.env.SCRIPT_DISPATCH_SECRET,
  ].every((v) => typeof v === 'string' && v.trim() !== '');

const CONSTANT = `export default async () => ({ live: 'scripts', answer: 42 });\n`;
const OTHER_HOST = `export default async () => {
  try {
    const res = await fetch('https://example.com/');
    return { reached: true, status: res.status };
  } catch {
    return { reached: false };
  }
};\n`;

function compiled(source: string): string {
  const result = compileScript(source);
  if (!result.ok) throw new Error(`the live script does not compile: ${JSON.stringify(result)}`);
  return result.js;
}

function request(name: string): RunRequest {
  return {
    name,
    input: null,
    token: 'erps1_live_check_placeholder',
    apiBase: 'https://live-check.invalid/api',
    limits: DEFAULT_LIMITS,
    run: {
      id: randomUUID(),
      key: `live-${randomUUID()}`,
      attempt: 1,
      trigger: 'test',
      readOnly: true,
    },
  };
}

describe.skipIf(!ready)('live Cloudflare script sandbox', () => {
  it('deploys, runs and removes scripts; a call to another host does not leave', async () => {
    const sandbox = sandboxFromEnv({ ...process.env, SCRIPT_SANDBOX: 'cloudflare' });
    expect(sandbox.kind).toBe('cloudflare');
    const constant = deploymentName(randomUUID());
    const other = deploymentName(randomUUID());
    let checked = false;
    try {
      await sandbox.deploy(constant, compiled(CONSTANT));
      const first = await sandbox.run(request(constant));
      expect(first.status, JSON.stringify(first)).toBe('ok');
      expect(first.output).toEqual({ live: 'scripts', answer: 42 });

      await sandbox.deploy(other, compiled(OTHER_HOST));
      const second = await sandbox.run(request(other));
      expect(second.status, JSON.stringify(second)).toBe('ok');
      expect(second.output).toEqual({ reached: false });
      checked = true;
    } finally {
      // Both removals are tried even when one fails, so no Worker is left in the namespace; a
      // failed removal fails the check only when nothing failed before it.
      const removed = await Promise.allSettled([sandbox.remove(constant), sandbox.remove(other)]);
      const failed = removed.find((r) => r.status === 'rejected');
      if (checked) expect(failed, 'both scripts are removed').toBeUndefined();
    }
  }, 120_000);
});
