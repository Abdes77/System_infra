// `APP_DOMAIN` with a port (the local stack sets `localhost:3000`): request hostnames carry no
// port, so the host stage and the sign-in instance compare with the domain without it.
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { appDomain } from '../../src/domain.ts';
import { testApp } from '../../src/testing.ts';
import { APP_HOST } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

afterEach(() => vi.unstubAllEnvs());

const DOMAIN = APP_HOST.slice('app.'.length);

describe('APP_DOMAIN', () => {
  it('is read in lower case, trimmed and without a port', () => {
    vi.stubEnv('APP_DOMAIN', ' Localhost:3000 ');
    expect(appDomain()).toBe('localhost');
    vi.stubEnv('APP_DOMAIN', 'erp.example');
    expect(appDomain()).toBe('erp.example');
    vi.stubEnv('APP_DOMAIN', '');
    expect(appDomain()).toBe('');
    expect(appDomain('localhost')).toBe('localhost');
  });

  it('app.<domain> is the app host when APP_DOMAIN carries a port', async () => {
    vi.stubEnv('APP_DOMAIN', `${DOMAIN}:3000`);
    const res = await testApp().fetch(
      new Request(`https://${APP_HOST}:3000/api/rpc/tenants/mine`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      }),
    );
    // Recognised as the app host, a scope-app procedure asks for a session instead of 404.
    expect(res.status).toBe(401);
  });
});
