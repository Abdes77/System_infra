// The staff app registers the port of the advertising money when it starts (track TADY, Q41.523):
// its procedures reach code that asks for it, and no missing variable may keep the app from starting.
import { readFileSync } from 'node:fs';
import { closeConnections } from '@erp/db/testing';
import { type FundsPort, fundsPort, registerFundsPort } from '@erp/server';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createAdminApp } from '../../src/app.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const example = readFileSync(new URL('../../../../.env.example', import.meta.url), 'utf8');
const names = [...example.matchAll(/^#?\s*([A-Z][A-Z0-9_]*)=/gm)].map(([, name]) => `${name}`);

describe('funds port: staff app', () => {
  it('createAdminApp() starts hosted without a Stripe variable, and registers the port', () => {
    expect(fundsPort()).toBeNull();
    vi.stubEnv('APP_ENV', 'production');
    for (const name of ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_MOCK_URL']) {
      vi.stubEnv(name, undefined);
    }
    expect(() => createAdminApp()).not.toThrow();
    expect(fundsPort()).not.toBeNull();
  });

  it('also with no variable of .env.example but the databases, and in place of another port', () => {
    const never = () => Promise.reject(new Error('the foreign port was used'));
    const foreign: FundsPort = {
      view: never,
      setBudget: never,
      summary: never,
      stop: never,
      bookSpend: never,
    };
    registerFundsPort(foreign);
    expect(names).toContain('STRIPE_SECRET_KEY');
    for (const name of names) if (!name.endsWith('DATABASE_URL')) vi.stubEnv(name, undefined);
    expect(() => createAdminApp()).not.toThrow();
    expect(fundsPort()).not.toBe(foreign);
  });
});
