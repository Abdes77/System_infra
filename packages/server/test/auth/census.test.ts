// The census of the keys the client sign-in instance reaches schema `auth` by (finding F-01,
// docs/design/part-01.md section 9). census.json is the sorted, de-duplicated list of every
// (model, operation, key) the server suites and the sign-in, members, seats and support browser
// specs made while `AUTH_CENSUS_FILE` was set. Every key must be one of `AUTH_KEYS`, every model of
// `AUTH_KEYS` must be used, and a query on no key fails closed: `AUTH_KEY_REQUIRED`, no SQL sent.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AuthDb } from '@erp/db';
import type { BetterAuthOptions } from 'better-auth';
import { organization } from 'better-auth/plugins';
import { describe, expect, it } from 'vitest';
import { AuthKeyRequiredError, functionAdapter } from '../../src/auth/adapter-functions.ts';
import {
  AUTH_KEYS,
  type AuthCall,
  type AuthModelKeys,
  authFunctions,
} from '../../src/auth/keys.ts';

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
  functionAdapter(db)({ plugins: [organization()] } as unknown as BetterAuthOptions);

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
  it('names the 40 keyed functions of migrations 0100, 0107 and 0108, and nothing else', () => {
    const dir = join(here, '../../../db/migrations/platform');
    const created = new Set<string>();
    for (const file of readdirSync(dir).filter((f) => /^01\d\d_.*\.sql$/.test(f))) {
      const text = readFileSync(join(dir, file), 'utf8');
      for (const m of text.matchAll(/create function platform_api\.(auth_[a-z_]+)\s*\(/g)) {
        created.add(m[1] as string);
      }
    }
    expect(created.size).toBe(40);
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
      () =>
        adapter.update({
          model: 'account',
          where: [{ field: 'userId', value: userId }],
          update: { scope: 'x' },
        }),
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
