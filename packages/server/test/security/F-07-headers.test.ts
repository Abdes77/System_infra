// F-07 (docs/security/findings.json), the client side: both apps carry the six headers for every
// path in vercel.json, and every answer of the client API carries nosniff, DENY and no-referrer
// (the admin API is tested in packages/server-admin/test/security/F-07-08-09-admin-api.test.ts).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { APP_HOST, unique } from '../request-path/support.ts';

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
const EXPECTED: Record<string, string> = {
  'Content-Security-Policy': CSP,
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

interface VercelConfig {
  headers: { source: string; headers: { key: string; value: string }[] }[];
}

describe('F-07: headers of the apps and the API', () => {
  for (const app of ['client', 'admin']) {
    it(`F-07: apps/${app}/vercel.json carries the six headers for /(.*) with the exact values`, () => {
      const file = resolve(import.meta.dirname, `../../../../apps/${app}/vercel.json`);
      const config = JSON.parse(readFileSync(file, 'utf8')) as VercelConfig;
      const entries = config.headers.filter((h) => h.source === '/(.*)');
      expect(entries).toHaveLength(1);
      const found = Object.fromEntries(entries[0]?.headers.map((h) => [h.key, h.value]) ?? []);
      expect(found).toEqual(EXPECTED);
    });
  }

  it('F-07: GET /api/health, an unknown path and a refused call of the client API carry nosniff, DENY and no-referrer', async () => {
    const app = testApp();
    const answers = [
      await app.fetch(new Request(`https://${APP_HOST}/api/health`)),
      await app.fetch(new Request(`https://${APP_HOST}/api/nothing-here`)),
      await app.fetch(
        new Request(`https://${unique('x')}.erp.test/api/rpc/me/get`, { method: 'POST' }),
      ),
    ];
    for (const res of answers) {
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    }
    expect(answers[1]?.status).toBe(404);
  });
});
