// Calls Calendly's API through the gate with a personal access token: `current_user`, then
// `event_types` for that user. Run with `CALENDLY_LIVE_TOKEN=... pnpm test:live schedule-calendly`;
// skipped without it (docs/HUMAN_TODO.md).
import { writeSync } from 'node:fs';
import { egressFromEnv } from '@erp/egress';
import { describe, expect, it } from 'vitest';
import { calendly, policyFor } from '../../src/connectors/index.ts';

const token = process.env.CALENDLY_LIVE_TOKEN;
if (!token) {
  writeSync(2, 'live schedule-calendly: skipped, CALENDLY_LIVE_TOKEN is not set\n');
}

async function run(operation: string, input: Record<string, unknown>) {
  const op = calendly.operations.find((o) => o.key === operation);
  if (!op) throw new Error(`${operation} missing`);
  const { policy: extra, ...req } = op.build(
    { host: 'api.calendly.com', settings: {} },
    input as never,
  );
  const res = await egressFromEnv().request(
    { ...req, secrets: { token: token as string } },
    { ...policyFor(calendly, {}), ...extra },
  );
  return { res, read: op.read(res) };
}

describe.skipIf(!token)('live schedule-calendly', () => {
  it('reads the user and lists the event types', async () => {
    const user = await run('current_user', {});
    expect(user.res.status).toBe(200);
    expect(String(user.read.userUri)).toMatch(/^https:\/\/api\.calendly\.com\/users\//);
    expect(typeof user.read.organizationUri).toBe('string');

    const types = await run('event_types', { userUri: user.read.userUri });
    expect(types.res.status).toBe(200);
    expect(Array.isArray(types.read.eventTypes)).toBe(true);
  });
});
