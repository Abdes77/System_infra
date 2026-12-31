// Sends one real push through the push service of a real device's subscription. Run with
// `pnpm test:live push`; skipped without the three VAPID variables and LIVE_PUSH_ENDPOINT.
import { writeSync } from 'node:fs';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { sendPush } from '../../src/adapters/push.ts';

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

const ready = Boolean(
  process.env.VAPID_PUBLIC_KEY &&
    process.env.VAPID_PRIVATE_KEY &&
    process.env.VAPID_SUBJECT &&
    process.env.LIVE_PUSH_ENDPOINT,
);

// Vitest drops console output of a file whose tests are all skipped, so the line goes to fd 1.
if (!ready) writeSync(1, 'push live check skipped: no keys\n');

describe.skipIf(!ready)('live push', () => {
  it('sends one push to the device endpoint', async () => {
    delete process.env.FAKE_PUSH_DIR;
    await expect(sendPush(process.env.LIVE_PUSH_ENDPOINT as string)).resolves.toBe('sent');
  });
});
