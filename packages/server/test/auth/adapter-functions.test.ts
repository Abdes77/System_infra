// The function adapter of the client sign-in instance (finding F-01, ./census.test.ts for the
// keys): paging past 200 rows and 200 ids, the conditions applied in JavaScript with the rules of
// the SQL adapter (uuid columns, case-insensitive mode, `ne` and `not_in` with null), and the
// sessions of a user (migration 0108) read without their token. Run as erp_client; fixtures are
// written as erp_migrator, every id from newId().
import { type AuthDb, authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { BetterAuthOptions } from 'better-auth';
import { organization } from 'better-auth/plugins';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  AUTH_PAGE,
  functionAdapter,
  matches,
  matchesAll,
} from '../../src/auth/adapter-functions.ts';
import { sql } from './support.ts';

const RUN = newId().slice(-12);
const array = (values: readonly string[]): string => `{${values.join(',')}}`;

const adapterOver = (db: AuthDb) =>
  functionAdapter(db)({ plugins: [organization()] } as unknown as BetterAuthOptions);

/** A database whose statements are recorded; `answer` gives the rows of each. */
function fakeDb(answer: (text: string, params: readonly unknown[]) => unknown[]) {
  const sent: { text: string; params: readonly unknown[] }[] = [];
  const db = {
    sent,
    async query(text: string, params: readonly unknown[] = []) {
      sent.push({ text, params });
      return answer(text, params) as never[];
    },
    async transaction<T>(fn: (tx: AuthDb) => Promise<T>): Promise<T> {
      return fn(db as unknown as AuthDb);
    },
  };
  return db;
}

describe('paging: no row is cut off at 200', () => {
  const identifier = `af-page:${RUN}`;
  let users: string[];
  beforeAll(async () => {
    // 201 rows of one identifier, and 201 users.
    await sql(
      `insert into auth.verification (id, identifier, value, expires_at)
       select x, $2, 'v', now() + interval '1 hour' from unnest($1::uuid[]) x`,
      [array(Array.from({ length: AUTH_PAGE + 1 }, () => newId())), identifier],
    );
    users = Array.from({ length: AUTH_PAGE + 1 }, () => newId());
    await sql(
      `insert into auth."user" (id, name, email)
       select x, 'af page', 'af.page.' || x::text || '@example.test' from unnest($1::uuid[]) x`,
      [array(users)],
    );
  });

  it('reads, counts and deletes the 201 rows of one key', async () => {
    const adapter = adapterOver(authDb('client'));
    const where = [{ field: 'identifier', value: identifier }];
    const rows = await adapter.findMany<{ id: string; expiresAt: Date }>({
      model: 'verification',
      where,
      limit: 1000,
    });
    expect(rows).toHaveLength(AUTH_PAGE + 1);
    expect(new Set(rows.map((r) => r.id)).size).toBe(AUTH_PAGE + 1);
    expect(rows[0]?.expiresAt).toBeInstanceOf(Date);
    expect(await adapter.count({ model: 'verification', where })).toBe(AUTH_PAGE + 1);
    expect(await adapter.deleteMany({ model: 'verification', where })).toBe(AUTH_PAGE + 1);
    expect(await adapter.count({ model: 'verification', where })).toBe(0);
  });

  it('reads 201 users by their 201 ids', async () => {
    const adapter = adapterOver(authDb('client'));
    const rows = await adapter.findMany<{ id: string }>({
      model: 'user',
      where: [{ field: 'id', value: users, operator: 'in' }],
      limit: 1000,
    });
    expect(rows.map((r) => r.id).sort()).toEqual([...users].sort());
  });

  it('calls a list function page by page until a short page, and sends ids in chunks of 200', async () => {
    const db = fakeDb((text, params) => {
      if (text.includes('auth_verification_by_identifier')) {
        const offset = Number(params[2]);
        const n = offset === 0 ? AUTH_PAGE : offset === AUTH_PAGE ? 1 : 0;
        return Array.from({ length: n }, (_, i) => ({
          r: { id: `${offset + i}`, identifier: 'k' },
        }));
      }
      return [];
    });
    const adapter = adapterOver(db as unknown as AuthDb);
    await adapter.findMany({ model: 'verification', where: [{ field: 'identifier', value: 'k' }] });
    expect(db.sent.map((s) => [s.params[1], s.params[2]])).toEqual([
      [AUTH_PAGE, 0],
      [AUTH_PAGE, AUTH_PAGE],
    ]);

    db.sent.length = 0;
    await adapter.findMany({
      model: 'user',
      where: [{ field: 'id', value: users, operator: 'in' }],
    });
    expect(db.sent.map((s) => (s.params[0] as string[]).length)).toEqual([AUTH_PAGE, 1]);
    expect(db.sent.every((s) => s.text.includes('platform_api.auth_user_get($1::uuid[])'))).toBe(
      true,
    );
  });
});

describe('the sessions of a user (0108)', () => {
  let userId: string;
  let otherId: string;
  const tokens: string[] = [];
  beforeAll(async () => {
    userId = newId();
    otherId = newId();
    for (const [id, label] of [
      [userId, 'a'],
      [otherId, 'b'],
    ] as const) {
      await sql(`insert into auth."user" (id, name, email) values ($1::uuid, 'af', $2)`, [
        id,
        `af.sessions.${label}.${RUN}@example.test`,
      ]);
    }
    for (const owner of [userId, userId, otherId]) {
      const token = `af-${newId()}`;
      tokens.push(token);
      await sql(
        `insert into auth.session (id, expires_at, token, updated_at, user_id)
         values ($1::uuid, now() + interval '1 hour', $2, now(), $3::uuid)`,
        [newId(), token, owner],
      );
    }
  });

  it('are listed without their token, and deleted by user only', async () => {
    const adapter = adapterOver(authDb('client'));
    const where = [{ field: 'userId', value: userId }];
    const listed = await adapter.findMany<Record<string, unknown>>({ model: 'session', where });
    expect(listed).toHaveLength(2);
    for (const s of listed) {
      expect(s.userId).toBe(userId);
      expect(s.token).toBeUndefined();
    }
    // A session read by its user cannot be written: it has no token.
    await expect(
      adapter.updateMany({ model: 'session', where, update: { updatedAt: new Date() } }),
    ).rejects.toThrow(/AUTH_WRITE_NOT_ALLOWED/);
    expect(await adapter.deleteMany({ model: 'session', where })).toBe(2);
    expect(await adapter.findMany({ model: 'session', where })).toEqual([]);
    const left = await adapter.findOne<{ userId: string }>({
      model: 'session',
      where: [{ field: 'token', value: tokens[2] as string }],
    });
    expect(left?.userId).toBe(otherId);
  });

  it('auth_session_delete_by_user deletes only the listed sessions of its user; more than 200 ids are refused', async () => {
    const [row] = await sql('select id::text from auth.session where token = $1', [tokens[2]]);
    const sessionId = String(row?.id);
    const client = authDb('client');
    const call = async (user: string | null, ids: string[] | null) =>
      Number(
        (
          await client.query<{ n: number }>(
            'select platform_api.auth_session_delete_by_user($1::uuid, $2::uuid[]) as n',
            [user, ids],
          )
        )[0]?.n,
      );
    expect(await call(userId, [sessionId])).toBe(0);
    expect(await call(otherId, null)).toBe(0);
    expect(await call(otherId, [])).toBe(0);
    await expect(
      call(
        otherId,
        Array.from({ length: AUTH_PAGE + 1 }, () => newId()),
      ),
    ).rejects.toThrow(/AUTH_TOO_MANY_KEYS/);
    expect(await call(otherId, [sessionId])).toBe(1);
    expect(await sql('select 1 from auth.session where token = $1', [tokens[2]])).toEqual([]);
  });

  it('auth_session_by_user pages and never returns a token', async () => {
    const client = authDb('client');
    const rows = await client.query<{ r: Record<string, unknown> }>(
      'select r from platform_api.auth_session_by_user($1::uuid, $2::int, $3::int) as r',
      [otherId, 500, 0],
    );
    for (const { r } of rows) expect(Object.keys(r)).not.toContain('token');
    expect(
      await client.query(
        'select r from platform_api.auth_session_by_user(null::uuid, 200, 0) as r',
      ),
    ).toEqual([]);
  });
});

describe('the conditions in JavaScript, as the SQL adapter decides them', () => {
  const id = '0190d0c0-0000-7000-8000-00000000abcd';
  const row = {
    id,
    email: 'Ann@Example.test',
    name: null,
    role: 'member',
    created_at: new Date('2026-01-02T03:04:05.000Z'),
    seats: 3,
  };
  const c = (field: string, value: unknown, operator = 'eq', mode = 'sensitive') => ({
    field,
    value,
    operator,
    connector: 'AND' as const,
    mode: mode as 'sensitive' | 'insensitive',
  });

  it('a uuid column compares without case; a malformed uuid matches nothing', () => {
    expect(matches(row, c('id', id.toUpperCase()))).toBe(true);
    expect(matches(row, c('id', 'nope'))).toBe(false);
    expect(matches(row, c('id', 'nope', 'ne'))).toBe(true);
    expect(matches(row, c('id', ['nope', id.toUpperCase()], 'in'))).toBe(true);
    expect(matches(row, c('id', ['nope'], 'in'))).toBe(false);
    expect(matches(row, c('id', ['nope'], 'not_in'))).toBe(true);
  });

  it('text compares with case unless the mode is insensitive', () => {
    expect(matches(row, c('email', 'ann@example.test'))).toBe(false);
    expect(matches(row, c('email', 'ann@example.test', 'eq', 'insensitive'))).toBe(true);
    expect(matches(row, c('email', 'ANN', 'starts_with', 'insensitive'))).toBe(true);
    expect(matches(row, c('email', 'ANN', 'starts_with'))).toBe(false);
    expect(matches(row, c('email', '%', 'contains'))).toBe(false);
    expect(matches(row, c('email', '.test', 'ends_with'))).toBe(true);
  });

  it('null: eq null is "is null", ne null is "is not null", ne a value is "is distinct from"', () => {
    expect(matches(row, c('name', null))).toBe(true);
    expect(matches(row, c('email', null))).toBe(false);
    expect(matches(row, c('name', null, 'ne'))).toBe(false);
    expect(matches(row, c('email', null, 'ne'))).toBe(true);
    expect(matches(row, c('name', 'x', 'ne'))).toBe(true);
    expect(matches(row, c('name', 'x'))).toBe(false);
    expect(matches(row, c('name', ['x'], 'not_in'))).toBe(false);
    expect(matches(row, c('role', ['admin', null], 'not_in'))).toBe(false);
    expect(matches(row, c('role', ['admin'], 'not_in'))).toBe(true);
    expect(matches(row, c('name', 'a', 'lt'))).toBe(false);
    expect(matches(row, c('seats', null, 'gt'))).toBe(false);
  });

  it('times and numbers compare by value', () => {
    expect(matches(row, c('createdAt', new Date('2026-01-02T03:04:05.000Z')))).toBe(true);
    expect(matches(row, c('createdAt', new Date('2026-01-03T00:00:00.000Z'), 'lt'))).toBe(true);
    expect(matches(row, c('createdAt', '2026-01-01T00:00:00.000Z', 'gte'))).toBe(true);
    expect(matches(row, c('seats', 3, 'lte'))).toBe(true);
    expect(matches(row, c('seats', 3, 'gt'))).toBe(false);
  });

  it('the AND clauses all hold, and one clause of the OR group', () => {
    const or = (x: ReturnType<typeof c>) => ({ ...x, connector: 'OR' as const });
    expect(matchesAll(row, [c('role', 'member'), or(c('seats', 1)), or(c('seats', 3))])).toBe(true);
    expect(matchesAll(row, [c('role', 'member'), or(c('seats', 1)), or(c('seats', 2))])).toBe(
      false,
    );
    expect(matchesAll(row, [c('role', 'admin'), or(c('seats', 3))])).toBe(false);
  });
});
