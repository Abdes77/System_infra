// The census of the keys the client sign-in instance reaches schema `auth` by (finding F-01,
// docs/design/part-01.md section 9). census.json is the sorted, de-duplicated list of every
// (model, operation, key) the server suites and the sign-in, members, seats and support browser
// specs made while `AUTH_CENSUS_FILE` was set. Every key must be one of `AUTH_KEYS`, every model of
// `AUTH_KEYS` must be used, and a query on no key fails closed: `AUTH_KEY_REQUIRED`, no SQL sent.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AuthDb } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import type { BetterAuthOptions } from 'better-auth';
import { organization, twoFactor } from 'better-auth/plugins';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuthKeyRequiredError, functionAdapter } from '../../src/auth/adapter-functions.ts';
import { authRouter, createAuth } from '../../src/auth/index.ts';
import {
  AUTH_KEYS,
  type AuthCall,
  type AuthModelKeys,
  authFunctions,
} from '../../src/auth/keys.ts';
import { codeBox, cookieOf, get, post, sql, unique } from './support.ts';
import { SoftwareAuthenticator } from './webauthn-fake.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const here = new URL('.', import.meta.url).pathname;
const census = JSON.parse(readFileSync(join(here, 'census.json'), 'utf8')) as AuthCall[];
const models = AUTH_KEYS as Record<string, AuthModelKeys>;

/** A database that answers nothing and remembers every statement it was sent. */
function recordingDb(): AuthDb & { sent: string[] } {
  const sent: string[] = [];
  const db = {
    sent,
    async query(text: string) {
      sent.push(text);
      return [];
    },
    async transaction<T>(fn: (tx: AuthDb) => Promise<T>): Promise<T> {
      return fn(db as AuthDb);
    },
  };
  return db as AuthDb & { sent: string[] };
}

const adapterOver = (db: AuthDb) =>
  functionAdapter(db)({
    plugins: [organization(), twoFactor()],
  } as unknown as BetterAuthOptions);

describe('the census (census.json)', () => {
  it('is a sorted, de-duplicated array of {model, operation, key}', () => {
    expect(Array.isArray(census)).toBe(true);
    expect(census.length).toBeGreaterThan(0);
    const lines = census.map((c) =>
      JSON.stringify({ model: c.model, operation: c.operation, key: c.key }),
    );
    expect(lines).toEqual([...new Set(lines)].sort());
    for (const c of census) expect(Object.keys(c).sort()).toEqual(['key', 'model', 'operation']);
  });

  it('names only keys of AUTH_KEYS', () => {
    const outside = census.filter((c) => !Object.hasOwn(models[c.model]?.keys ?? {}, c.key));
    expect(outside).toEqual([]);
  });

  it('uses every model of AUTH_KEYS', () => {
    const used = new Set(census.map((c) => c.model));
    expect(Object.keys(AUTH_KEYS).filter((m) => !used.has(m))).toEqual([]);
  });
});

describe('AUTH_KEYS', () => {
  // The title stays as the test-count baseline (tools/test/count-baseline.json) names it. Since
  // T05S03b it reads the 01xx and 05xx migrations: the 40 functions of 0100, 0107 and 0108 and
  // the 14 keyed functions of 0501 (passkeys, authenticators, the writes of `account`), 54.
  it('names the 40 keyed functions of migrations 0100, 0107 and 0108, and nothing else', () => {
    const dir = join(here, '../../../db/migrations/platform');
    const created = new Set<string>();
    for (const file of readdirSync(dir).filter((f) => /^0[15]\d\d_.*\.sql$/.test(f))) {
      const text = readFileSync(join(dir, file), 'utf8');
      for (const m of text.matchAll(/create function platform_api\.(auth_[a-z_]+)\s*\(/g)) {
        created.add(m[1] as string);
      }
    }
    expect(created.size).toBe(54);
    expect(authFunctions()).toEqual([...created].sort());
  });

  it('every write key is a key of its model', () => {
    for (const [model, spec] of Object.entries(models)) {
      if (spec.writes) expect(Object.keys(spec.keys), model).toContain(spec.writes.key);
    }
  });
});

describe('fail closed: a query on no key throws AUTH_KEY_REQUIRED and sends no SQL', () => {
  const noKey = [{ field: 'name', value: 'x' }];
  const cases: [string, (a: ReturnType<typeof adapterOver>) => Promise<unknown>][] = [
    ['findOne', (a) => a.findOne({ model: 'user', where: noKey })],
    ['findMany', (a) => a.findMany({ model: 'user', where: noKey })],
    ['findMany without a where', (a) => a.findMany({ model: 'session' })],
    ['count', (a) => a.count({ model: 'organization', where: noKey })],
    ['update', (a) => a.update({ model: 'user', where: noKey, update: { name: 'y' } })],
    [
      'updateMany',
      (a) => a.updateMany({ model: 'organization', where: noKey, update: { name: 'y' } }),
    ],
    ['delete', (a) => a.delete({ model: 'member', where: [{ field: 'role', value: 'member' }] })],
    [
      'deleteMany',
      (a) =>
        a.deleteMany({
          model: 'verification',
          where: [{ field: 'expiresAt', value: new Date(), operator: 'lt' }],
        }),
    ],
    [
      'consumeOne',
      (a) => a.consumeOne({ model: 'verification', where: [{ field: 'value', value: 'x' }] }),
    ],
    [
      'incrementOne',
      (a) =>
        a.incrementOne({
          model: 'invitation',
          where: [{ field: 'email', value: 'a@example.test' }],
          increment: {},
          set: { status: 'accepted' },
        }),
    ],
    [
      'a key compared with an operator other than eq or in',
      (a) =>
        a.findMany({
          model: 'user',
          where: [{ field: 'email', value: 'a', operator: 'contains' }],
        }),
    ],
    [
      'a key only in the OR group',
      (a) =>
        a.findMany({
          model: 'user',
          where: [
            { field: 'name', value: 'x' },
            { field: 'id', value: '0190d0c0-0000-7000-8000-000000000000', connector: 'OR' },
          ],
        }),
    ],
    [
      'a key equal to null',
      (a) => a.findOne({ model: 'session', where: [{ field: 'token', value: null }] }),
    ],
    [
      'a session by its user id is a key, its user agent is not',
      (a) => a.findMany({ model: 'session', where: [{ field: 'userAgent', value: 'x' }] }),
    ],
    [
      'an authenticator is changed by its id only, never by its user',
      (a) =>
        a.update({
          model: 'twoFactor',
          where: [{ field: 'userId', value: '0190d0c0-0000-7000-8000-000000000002' }],
          update: { verified: true },
        }),
    ],
    [
      'an authenticator id with a further condition is no key of a change',
      (a) =>
        a.update({
          model: 'twoFactor',
          where: [
            { field: 'id', value: '0190d0c0-0000-7000-8000-000000000003' },
            { field: 'verified', value: false },
          ],
          update: { verified: true },
        }),
    ],
    [
      'an authenticator counted up without its id',
      (a) =>
        a.incrementOne({
          model: 'twoFactor',
          where: [{ field: 'userId', value: '0190d0c0-0000-7000-8000-000000000002' }],
          increment: { failedVerificationCount: 1 },
        }),
    ],
  ];

  it.each(cases)('%s', async (_, run) => {
    const db = recordingDb();
    const adapter = adapterOver(db);
    const error = await run(adapter).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(AuthKeyRequiredError);
    expect((error as AuthKeyRequiredError).code).toBe('AUTH_KEY_REQUIRED');
    expect(String((error as Error).message)).toMatch(/^AUTH_KEY_REQUIRED/);
    expect(db.sent).toEqual([]);
  });

  it('a key with a malformed uuid reaches no row and sends no SQL', async () => {
    const db = recordingDb();
    const adapter = adapterOver(db);
    expect(
      await adapter.findOne({ model: 'user', where: [{ field: 'id', value: 'not-a-uuid' }] }),
    ).toBe(null);
    expect(db.sent).toEqual([]);
  });

  it('a write the model has no function for is refused and sends no SQL', async () => {
    const db = recordingDb();
    const adapter = adapterOver(db);
    const userId = '0190d0c0-0000-7000-8000-000000000001';
    for (const run of [
      () => adapter.delete({ model: 'user', where: [{ field: 'id', value: userId }] }),
      () => adapter.delete({ model: 'organization', where: [{ field: 'id', value: userId }] }),
      // An authenticator's atomic change only with the conditions its function knows.
      () =>
        adapter.incrementOne({
          model: 'twoFactor',
          where: [
            { field: 'id', value: userId },
            { field: 'secret', value: 'x' },
          ],
          increment: {},
          set: { verified: true },
        }),
      // An account only of a password, Google or Microsoft.
      () =>
        adapter.create({
          model: 'account',
          data: {
            accountId: 'a',
            providerId: 'p',
            userId,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        }),
    ]) {
      await expect(run()).rejects.toThrow(/AUTH_WRITE_NOT_ALLOWED/);
    }
    expect(db.sent).toEqual([]);
  });
});

describe('passkeys through the keyed functions (the field credentialID is the column credential_id)', () => {
  // The passkey routes are dormant behind the router (`passkey` is not built): the library is
  // called itself, as server code may, on the platform address its relying party names. The
  // session hook (T05S04) accepts a passkey sign-in only where the host's policy does, so the
  // method counts as built for this instance and is switched on while these cases run.
  const box = codeBox();
  const auth = createAuth({ sendCode: box.sendCode, builtMethods: ['passkey'] });
  beforeAll(() => {
    vi.stubEnv('SIGNIN_METHODS', 'passkey');
  });
  afterAll(() => {
    vi.unstubAllEnvs();
  });
  const host = `app.${process.env.APP_DOMAIN ?? 'erp.test'}`;
  const library = async (request: Request) => {
    const res = await auth.handler(request);
    const text = await res.text();
    return { res, status: res.status, body: text ? JSON.parse(text) : null };
  };
  const passkeysOf = async (userId: string) =>
    (
      await sql(
        'select credential_id, counter::int as counter, name from auth.passkey where user_id = $1::uuid',
        [userId],
      )
    ).map((r) => ({ credentialId: r.credential_id, counter: r.counter, name: r.name }));

  it('registers, signs in with, and deletes a passkey', async () => {
    const email = `${unique('pk')}@example.test`;
    const router = authRouter(auth);
    await router.fetch(post(host, '/email-otp/send-verification-otp', { email, type: 'sign-in' }));
    const signedIn = await library(
      post(host, '/sign-in/email-otp', { email, otp: box.codes.get(email) }),
    );
    expect(signedIn.status).toBe(200);
    const cookie = cookieOf(signedIn.res);
    const userId = String(signedIn.body.user.id);
    const key = new SoftwareAuthenticator({ origin: `https://${host}`, rpID: host });

    const options = await library(get(host, '/passkey/generate-register-options', cookie));
    expect(options.status).toBe(200);
    const challenge = [cookie, cookieOf(options.res)].join('; ');
    const registered = await library(
      post(
        host,
        '/passkey/verify-registration',
        { response: key.register(options.body), name: 'laptop' },
        challenge,
      ),
    );
    expect(registered.status).toBe(200);
    expect(registered.body.credentialID).toBe(key.credentialId);
    expect(await passkeysOf(userId)).toEqual([
      { credentialId: key.credentialId, counter: 1, name: 'laptop' },
    ]);

    // Found by its credential id, its counter moved on.
    const start = await library(get(host, '/passkey/generate-authenticate-options'));
    const used = await library(
      post(
        host,
        '/passkey/verify-authentication',
        { response: key.authenticate(start.body) },
        cookieOf(start.res),
      ),
    );
    expect(used.status).toBe(200);
    expect(used.body.session.userId).toBe(userId);
    expect(await passkeysOf(userId)).toEqual([
      { credentialId: key.credentialId, counter: 2, name: 'laptop' },
    ]);

    const [row] = await sql('select id from auth.passkey where user_id = $1::uuid', [userId]);
    const deleted = await library(post(host, '/passkey/delete-passkey', { id: row?.id }, cookie));
    expect(deleted.status).toBe(200);
    expect(await passkeysOf(userId)).toEqual([]);
  });
});
