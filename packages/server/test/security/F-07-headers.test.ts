// F-07 (docs/security/findings.json), the client side: both apps carry the six headers for every
// path in vercel.json, the portal keeps its devices closed, and every answer of the client API carries nosniff, DENY and no-referrer
// (the admin API is tested in packages/server-admin/test/security/F-07-08-09-admin-api.test.ts).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { APP_HOST, unique } from '../request-path/support.ts';

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
const ADMIN: Record<string, string> = {
  'Content-Security-Policy': CSP,
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
/**
 * The client alone may ask for the camera (Q48.1004), listens to the person and plays a sound made in
 * the page (Q46.78), and only its own pages may.
 */
const EXPECTED: Record<string, Record<string, string>> = {
  client: {
    ...ADMIN,
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
    'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
  },
  admin: ADMIN,
};

interface VercelConfig {
  headers: { source: string; headers: { key: string; value: string }[] }[];
}

/** The headers an app sends for every path. */
function headersOf(app: string): Record<string, string> {
  const file = resolve(import.meta.dirname, `../../../../apps/${app}/vercel.json`);
  const config = JSON.parse(readFileSync(file, 'utf8')) as VercelConfig;
  const entries = config.headers.filter((h) => h.source === '/(.*)');
  expect(entries).toHaveLength(1);
  return Object.fromEntries(entries[0]?.headers.map((h) => [h.key, h.value]) ?? []);
}

describe('F-07: headers of the apps and the API', () => {
  for (const app of ['client', 'admin']) {
    it(`F-07: apps/${app}/vercel.json carries the six headers for /(.*) with the exact values`, () => {
      expect(headersOf(app)).toEqual(EXPECTED[app]);
    });
  }

  it('F-07: apps/portal/vercel.json keeps the camera, the microphone and the location closed, with no media-src', () => {
    const found = headersOf('portal');
    expect(found['Permissions-Policy']).toBe('camera=(), microphone=(), geolocation=()');
    expect(found['Content-Security-Policy']).toBe(CSP);
    expect(CSP).not.toContain('media-src');
  });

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
