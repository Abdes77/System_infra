// F11, every sign-in method (docs/design/part-05.md section 3.2, migration 0501, step T05S02):
// each function called as erp_client. A key returns its rows and nothing else; an insert accepts
// only the table's columns and an update only its writable list; `auth_account_insert` takes only
// the providers `credential`, `google` and `microsoft` and never stores a token or a scope;
// `auth_session_update` cannot raise `expires_at` past `least(now() + idle, absolute end)` and no
// patch writes a new column; `signin_session_touch` sets the total limit of an old row at its
// first touch, honours the 90 % rule and skips support sessions; `signin_sessions_apply_policy`
// deletes, shortens, never lengthens, keeps `p_keep_token` and changes nothing with `p_dry_run`;
// the hand-off pair round-trips.
// Fixtures are written as erp_migrator; every id comes from newId().
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DbRole } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { createTestTenant, withConn } from '../src/testing.ts';

type Row = Record<string, unknown>;

const RUN = newId().slice(-12);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const at = (ms: number): string => new Date(Date.now() + ms).toISOString();
const time = (v: unknown): number =>
  v instanceof Date ? v.getTime() : new Date(String(v)).getTime();
const array = (values: readonly string[]): string => `{${values.join(',')}}`;
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));

/** `platform_api.<name>(...)` as erp_client: the rows, jsonb rows unwrapped. */
async function call(name: string, casts: string[], args: unknown[]): Promise<Row[]> {
  const params = casts.map((t, i) => `$${i + 1}::${t}`).join(', ');
  const rows = await sql(`select * from platform_api.${name}(${params})`, args, 'client');
  return rows.map((r) => {
    const value = r[name];
    return value !== null && typeof value === 'object' && !(value instanceof Date)
      ? (value as Row)
      : r;
  });
}
/** The single value a scalar function answers as erp_client. */
async function value(name: string, casts: string[], args: unknown[]): Promise<unknown> {
  const [row] = await call(name, casts, args);
  return row?.[name];
}
/** The error message (the code) a call as erp_client is refused with, or 'resolved'. */
const refusal = (name: string, casts: string[], args: unknown[]): Promise<string> =>
  call(name, casts, args).then(
    () => 'resolved',
    (e: { message?: string }) => String(e.message ?? e),
  );
const idsOf = (rows: Row[]): string[] => rows.map((r) => String(r.id)).sort();

const FUNCTIONS: Record<string, 'auth' | 'platform'> = {
  auth_passkey_get: 'auth',
  auth_passkey_by_user: 'auth',
  auth_passkey_by_credential: 'auth',
  auth_passkey_insert: 'auth',
  auth_passkey_update: 'auth',
  auth_passkey_delete: 'auth',
  auth_two_factor_by_user: 'auth',
  auth_two_factor_insert: 'auth',
  auth_two_factor_update: 'auth',
  auth_two_factor_increment: 'auth',
  auth_two_factor_delete_by_user: 'auth',
  auth_account_by_account_id: 'auth',
  auth_account_insert: 'auth',
  auth_account_update: 'auth',
  auth_user_update: 'auth',
  auth_session_insert: 'auth',
  auth_session_update: 'auth',
  signin_session_touch: 'auth',
  signin_session_add_passkey: 'auth',
  signin_sessions_of_user: 'auth',
  signin_session_end_one: 'auth',
  signin_sessions_end_others: 'auth',
  signin_sessions_end_weak: 'auth',
  signin_sessions_end_in_tenant: 'auth',
  signin_sessions_apply_policy: 'auth',
  signin_handoff_create: 'platform',
  signin_handoff_proof: 'platform',
  signin_invitation_open: 'auth',
  signin_user_name_first: 'auth',
};

async function insertUser(label: string): Promise<string> {
  const id = newId();
  await sql(`insert into auth."user" (id, name, email) values ($1::uuid, $2, $3)`, [
    id,
    `sf ${label}`,
    `sf.${label}.${RUN}@example.test`,
  ]);
  return id;
}

interface SessionOpts {
  tenantId?: string | null;
  support?: boolean;
  expiresIn?: number;
  createdAgo?: number;
  methods?: string[] | null;
  authenticatedAgo?: number | null;
  remember?: boolean | null;
  idleSeconds?: number | null;
  absoluteIn?: number | null;
}
/** A session written as erp_migrator; its token and id. */
async function insertSession(
  userId: string,
  o: SessionOpts = {},
): Promise<{ id: string; token: string }> {
  const id = newId();
  const token = `sf-${newId()}`;
  await sql(
    `insert into auth.session (id, expires_at, token, created_at, updated_at, user_id, tenant_id,
                               support_staff_id, handoff_id, methods, authenticated_at, remember,
                               idle_seconds, absolute_expires_at)
     values ($1::uuid, $2::timestamptz, $3, $4::timestamptz, $4::timestamptz, $5::uuid, $6::uuid,
             $7::uuid, $8::uuid, $9::text[], $10::timestamptz, $11::boolean, $12::int,
             $13::timestamptz)`,
    [
      id,
      at(o.expiresIn ?? HOUR),
      token,
      at(-(o.createdAgo ?? 0)),
      userId,
      o.tenantId ?? null,
      o.support ? newId() : null,
      o.support ? newId() : null,
      o.methods ? array(o.methods) : null,
      o.authenticatedAgo == null ? null : at(-o.authenticatedAgo),
      o.remember ?? null,
      o.idleSeconds ?? null,
      o.absoluteIn == null ? null : at(o.absoluteIn),
    ],
  );
  return { id, token };
}
async function sessionRow(id: string): Promise<Row | undefined> {
  return (await sql('select * from auth.session where id = $1::uuid', [id]))[0];
}

describe('the sign-in functions of migration 0501, as erp_client', () => {
  let a: string;
  let b: string;
  beforeAll(async () => {
    a = await insertUser('a');
    b = await insertUser('b');
  });

  it('the catalog: each function once, security definer, owned by erp_migrator, pg_temp last, executable by erp_client and erp_admin only', async () => {
    const rows = await sql(
      `select p.proname::text as name, p.prosecdef as definer,
              pg_get_userbyid(p.proowner)::text as owner,
              replace(array_to_string(p.proconfig, ';'), ' ', '') as config,
              (select string_agg(x.grantee::regrole::text, ',' order by x.grantee::regrole::text)
                 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                where x.privilege_type = 'EXECUTE' and x.grantee <> p.proowner) as grantees
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname = any ($1::text[])
        order by 1`,
      [array(Object.keys(FUNCTIONS))],
    );
    expect(rows.map((r) => r.name)).toEqual(Object.keys(FUNCTIONS).sort());
    for (const r of rows) {
      expect(r, String(r.name)).toEqual({
        name: r.name,
        definer: true,
        owner: 'erp_migrator',
        config: `search_path=pg_catalog,${FUNCTIONS[String(r.name)]},pg_temp`,
        grantees: 'erp_admin,erp_client',
      });
    }
  });

  describe('passkey', () => {
    it('inserts a row with its own time, reads it by id, user and credential only, updates counter and name, deletes by id', async () => {
      const id = newId();
      const credential = `sf-cred-${newId()}`;
      const [row] = await call(
        'auth_passkey_insert',
        ['jsonb'],
        [
          JSON.stringify({
            id,
            user_id: a,
            name: 'Laptop',
            public_key: 'pk',
            credential_id: credential,
            counter: 0,
            device_type: 'singleDevice',
            backed_up: false,
            transports: 'internal',
            created_at: at(-DAY),
          }),
        ],
      );
      expect(row?.id).toBe(id);
      // The freshness rule of signin_session_add_passkey: the time is the insert's own.
      expect(Math.abs(time(row?.created_at) - Date.now())).toBeLessThan(MINUTE);
      expect(
        await refusal(
          'auth_passkey_insert',
          ['jsonb'],
          [JSON.stringify({ id: newId(), user_id: a, owner: 'x' })],
        ),
      ).toBe('AUTH_COLUMN_NOT_WRITABLE');
      expect(idsOf(await call('auth_passkey_get', ['uuid'], [id]))).toEqual([id]);
      expect(idsOf(await call('auth_passkey_by_user', ['uuid'], [a]))).toEqual([id]);
      expect(await call('auth_passkey_by_user', ['uuid'], [b])).toEqual([]);
      expect(idsOf(await call('auth_passkey_by_credential', ['text'], [credential]))).toEqual([id]);
      for (const blank of [null, '', '%']) {
        expect(await call('auth_passkey_by_credential', ['text'], [blank])).toEqual([]);
      }
      const [updated] = await call(
        'auth_passkey_update',
        ['uuid', 'jsonb'],
        [id, JSON.stringify({ counter: 7, name: 'Phone' })],
      );
      expect([updated?.counter, updated?.name, updated?.public_key]).toEqual([7, 'Phone', 'pk']);
      for (const column of ['user_id', 'public_key', 'credential_id', 'created_at']) {
        expect(
          await refusal(
            'auth_passkey_update',
            ['uuid', 'jsonb'],
            [id, JSON.stringify({ [column]: b })],
          ),
          column,
        ).toBe('AUTH_COLUMN_NOT_WRITABLE');
      }
      expect(await call('auth_passkey_delete', ['uuid'], [newId()])).toEqual([]);
      expect(idsOf(await call('auth_passkey_delete', ['uuid'], [id]))).toEqual([id]);
      expect(await call('auth_passkey_get', ['uuid'], [id])).toEqual([]);
    });
  });

  describe('two_factor', () => {
    it('inserts, reads by user only, updates the writable list, deletes by user', async () => {
      const id = newId();
      const [row] = await call(
        'auth_two_factor_insert',
        ['jsonb'],
        [JSON.stringify({ id, user_id: a, secret: 's1', backup_codes: 'c1', verified: false })],
      );
      expect([row?.verified, row?.failed_verification_count]).toEqual([false, 0]);
      expect(idsOf(await call('auth_two_factor_by_user', ['uuid'], [a]))).toEqual([id]);
      expect(await call('auth_two_factor_by_user', ['uuid'], [b])).toEqual([]);
      const [updated] = await call(
        'auth_two_factor_update',
        ['uuid', 'jsonb'],
        [id, JSON.stringify({ secret: 's2', backup_codes: 'c2', verified: true })],
      );
      expect([updated?.secret, updated?.backup_codes, updated?.verified]).toEqual([
        's2',
        'c2',
        true,
      ]);
      expect(
        await refusal(
          'auth_two_factor_update',
          ['uuid', 'jsonb'],
          [id, JSON.stringify({ user_id: b })],
        ),
      ).toBe('AUTH_COLUMN_NOT_WRITABLE');
      expect(await call('auth_two_factor_delete_by_user', ['uuid'], [b])).toEqual([]);
      expect(idsOf(await call('auth_two_factor_delete_by_user', ['uuid'], [a]))).toEqual([id]);
      expect(await call('auth_two_factor_by_user', ['uuid'], [a])).toEqual([]);
    });

    it('auth_two_factor_increment: counts a failure, locks after n, unlocks after the lock, replaces the backup codes once', async () => {
      const id = newId();
      await call(
        'auth_two_factor_insert',
        ['jsonb'],
        [JSON.stringify({ id, user_id: b, secret: 's', backup_codes: 'old' })],
      );
      const inc = (increment: Row, set: Row, when: Row) =>
        call(
          'auth_two_factor_increment',
          ['uuid', 'jsonb', 'jsonb', 'jsonb'],
          [id, JSON.stringify(increment), JSON.stringify(set), JSON.stringify(when)],
        );
      const fail = { failed_verification_count: 1 };
      expect((await inc(fail, {}, {}))[0]?.failed_verification_count).toBe(1);
      const lockUntil = at(15 * MINUTE);
      const lock = { failed_verification_count_gte: 3 };
      expect(await inc({}, { locked_until: lockUntil }, lock)).toEqual([]);
      await inc(fail, {}, {});
      expect((await inc(fail, {}, {}))[0]?.failed_verification_count).toBe(3);
      const [locked] = await inc({}, { locked_until: lockUntil }, lock);
      expect(time(locked?.locked_until)).toBe(time(lockUntil));
      // The lock has not run out: nothing is cleared.
      const clear = { failed_verification_count: 0, locked_until: null };
      expect(await inc({}, clear, { locked_until_lte: at(0) })).toEqual([]);
      const [cleared] = await inc({}, clear, { locked_until_lte: at(16 * MINUTE) });
      expect([cleared?.failed_verification_count, cleared?.locked_until]).toEqual([0, null]);
      // A backup code is used once: the codes change only while they still equal the value read.
      expect(
        (await inc({}, { backup_codes: 'new' }, { backup_codes: 'old' }))[0]?.backup_codes,
      ).toBe('new');
      expect(await inc({}, { backup_codes: 'other' }, { backup_codes: 'old' })).toEqual([]);
      // Only the fixed lists.
      expect(
        await refusal(
          'auth_two_factor_increment',
          ['uuid', 'jsonb', 'jsonb', 'jsonb'],
          [id, '{"verified": 1}', '{}', '{}'],
        ),
      ).toBe('AUTH_COLUMN_NOT_WRITABLE');
      expect(
        await refusal(
          'auth_two_factor_increment',
          ['uuid', 'jsonb', 'jsonb', 'jsonb'],
          [id, '{}', JSON.stringify({ user_id: a }), '{}'],
        ),
      ).toBe('AUTH_COLUMN_NOT_WRITABLE');
      expect(
        await refusal(
          'auth_two_factor_increment',
          ['uuid', 'jsonb', 'jsonb', 'jsonb'],
          [id, '{}', '{}', JSON.stringify({ user_id: a })],
        ),
      ).toBe('AUTH_CONDITION_NOT_ALLOWED');
      // Another row's id changes nothing of this one.
      expect(
        await call(
          'auth_two_factor_increment',
          ['uuid', 'jsonb', 'jsonb', 'jsonb'],
          [newId(), JSON.stringify(fail), '{}', '{}'],
        ),
      ).toEqual([]);
      const [after] = await call('auth_two_factor_by_user', ['uuid'], [b]);
      expect([after?.failed_verification_count, after?.backup_codes]).toEqual([0, 'new']);
      await call('auth_two_factor_delete_by_user', ['uuid'], [b]);
    });
  });

  describe('account', () => {
    it('auth_account_insert refuses a provider outside credential, google, microsoft', async () => {
      for (const provider of ['github', 'Credential', '', null]) {
        expect(
          await refusal(
            'auth_account_insert',
            ['jsonb'],
            [
              JSON.stringify({
                id: newId(),
                account_id: a,
                provider_id: provider,
                user_id: a,
                updated_at: at(0),
              }),
            ],
          ),
          String(provider),
        ).toBe('AUTH_PROVIDER_NOT_ALLOWED');
      }
      expect(await sql('select 1 from auth.account where user_id = $1::uuid', [a])).toEqual([]);
    });

    it('auth_account_insert stores null in every token column and scope; a password only on a credential row', async () => {
      const tokens = {
        access_token: 'at',
        refresh_token: 'rt',
        id_token: 'it',
        access_token_expires_at: at(HOUR),
        refresh_token_expires_at: at(DAY),
        scope: 'openid email',
      };
      const credential = newId();
      const google = newId();
      const subject = `sf-sub-${newId()}`;
      await call(
        'auth_account_insert',
        ['jsonb'],
        [
          JSON.stringify({
            id: credential,
            account_id: a,
            provider_id: 'credential',
            user_id: a,
            password: 'hash',
            ...tokens,
          }),
        ],
      );
      await call(
        'auth_account_insert',
        ['jsonb'],
        [
          JSON.stringify({
            id: google,
            account_id: subject,
            provider_id: 'google',
            user_id: a,
            password: 'hash',
            ...tokens,
          }),
        ],
      );
      const stored = await sql(
        `select id::text, provider_id, password, access_token, refresh_token, id_token,
                access_token_expires_at, refresh_token_expires_at, scope
           from auth.account where user_id = $1::uuid order by provider_id`,
        [a],
      );
      const none = {
        access_token: null,
        refresh_token: null,
        id_token: null,
        access_token_expires_at: null,
        refresh_token_expires_at: null,
        scope: null,
      };
      expect(stored).toEqual([
        { id: credential, provider_id: 'credential', password: 'hash', ...none },
        { id: google, provider_id: 'google', password: null, ...none },
      ]);
      expect(
        await refusal(
          'auth_account_insert',
          ['jsonb'],
          [JSON.stringify({ id: newId(), provider_id: 'google', owner: 'x' })],
        ),
      ).toBe('AUTH_COLUMN_NOT_WRITABLE');
      // Read by the provider's subject id only.
      expect(idsOf(await call('auth_account_by_account_id', ['text'], [subject]))).toEqual([
        google,
      ]);
      for (const blank of [null, '', '%']) {
        expect(await call('auth_account_by_account_id', ['text'], [blank])).toEqual([]);
      }
      // A password changes on the credential row; never on a linked account, never a key.
      const [changed] = await call(
        'auth_account_update',
        ['uuid', 'jsonb'],
        [credential, JSON.stringify({ password: 'hash2', updated_at: at(0) })],
      );
      expect(changed?.password).toBe('hash2');
      expect(
        await refusal(
          'auth_account_update',
          ['uuid', 'jsonb'],
          [google, JSON.stringify({ password: 'hash3' })],
        ),
      ).toBe('AUTH_COLUMN_NOT_WRITABLE');
      for (const column of ['user_id', 'provider_id', 'account_id', 'access_token', 'scope']) {
        expect(
          await refusal(
            'auth_account_update',
            ['uuid', 'jsonb'],
            [credential, JSON.stringify({ [column]: 'x' })],
          ),
          column,
        ).toBe('AUTH_COLUMN_NOT_WRITABLE');
      }
      await sql('delete from auth.account where user_id = $1::uuid', [a]);
    });
  });

  it('auth_user_update writes two_factor_enabled', async () => {
    const [user] = await call(
      'auth_user_update',
      ['uuid', 'jsonb'],
      [b, JSON.stringify({ two_factor_enabled: true })],
    );
    expect(user?.two_factor_enabled).toBe(true);
    const [other] = await sql('select two_factor_enabled from auth."user" where id = $1::uuid', [
      a,
    ]);
    expect(other?.two_factor_enabled).toBe(false);
  });

  // Migration 0503 (review of T05S02): the two-factor plugin's default `twoFactorEnabled: false`
  // travels with every new user the library creates; the insert takes it and stores false.
  it('auth_user_insert takes two_factor_enabled and stores false whatever the row says', async () => {
    for (const flag of [false, true]) {
      const id = newId();
      const [user] = await call(
        'auth_user_insert',
        ['jsonb'],
        [
          JSON.stringify({
            id,
            name: 'sf new',
            email: `sf.new.${flag}.${RUN}@example.test`,
            email_verified: true,
            two_factor_enabled: flag,
          }),
        ],
      );
      expect([user?.id, user?.two_factor_enabled], String(flag)).toEqual([id, false]);
      const [stored] = await sql('select two_factor_enabled from auth."user" where id = $1::uuid', [
        id,
      ]);
      expect(stored?.two_factor_enabled, String(flag)).toBe(false);
      await sql('delete from auth."user" where id = $1::uuid', [id]);
    }
    expect(
      await refusal(
        'auth_user_insert',
        ['jsonb'],
        [JSON.stringify({ id: newId(), email: `sf.bad.${RUN}@example.test`, role: 'admin' })],
      ),
    ).toBe('AUTH_COLUMN_NOT_WRITABLE');
  });

  describe('session', () => {
    it('auth_session_insert accepts the six new columns and refuses any other', async () => {
      const id = newId();
      const [row] = await call(
        'auth_session_insert',
        ['jsonb'],
        [
          JSON.stringify({
            id,
            token: `sf-${newId()}`,
            user_id: a,
            expires_at: at(HOUR),
            updated_at: at(0),
            methods: ['password', 'totp'],
            authenticated_at: at(-MINUTE),
            remember: false,
            idle_seconds: 43200,
            absolute_expires_at: at(90 * DAY),
            pending: 'second-factor',
          }),
        ],
      );
      expect([row?.methods, row?.remember, row?.idle_seconds, row?.pending]).toEqual([
        ['password', 'totp'],
        false,
        43200,
        'second-factor',
      ]);
      expect(
        await refusal(
          'auth_session_insert',
          ['jsonb'],
          [JSON.stringify({ id: newId(), token: `sf-${newId()}`, user_id: a, owner: 'x' })],
        ),
      ).toBe('AUTH_COLUMN_NOT_WRITABLE');
    });

    it('auth_session_update cannot raise expires_at past least(now() + idle, absolute end); it may lower it', async () => {
      const idle = await insertSession(a, { idleSeconds: 3600, expiresIn: 30 * MINUTE });
      await call(
        'auth_session_update',
        ['text', 'jsonb'],
        [idle.token, JSON.stringify({ expires_at: at(30 * DAY) })],
      );
      const capped = time((await sessionRow(idle.id))?.expires_at);
      expect(capped).toBeGreaterThan(Date.now() + 55 * MINUTE);
      expect(capped).toBeLessThanOrEqual(Date.now() + HOUR);
      const total = await insertSession(a, { absoluteIn: 2 * HOUR, expiresIn: HOUR });
      await call(
        'auth_session_update',
        ['text', 'jsonb'],
        [total.token, JSON.stringify({ expires_at: at(30 * DAY) })],
      );
      expect(time((await sessionRow(total.id))?.expires_at)).toBe(
        time((await sessionRow(total.id))?.absolute_expires_at),
      );
      // A row already past its cap keeps its expiry on a raise.
      const past = await insertSession(a, { idleSeconds: 600, expiresIn: HOUR });
      const before = time((await sessionRow(past.id))?.expires_at);
      await call(
        'auth_session_update',
        ['text', 'jsonb'],
        [past.token, JSON.stringify({ expires_at: at(2 * HOUR) })],
      );
      expect(time((await sessionRow(past.id))?.expires_at)).toBe(before);
      const lower = at(5 * MINUTE);
      await call(
        'auth_session_update',
        ['text', 'jsonb'],
        [idle.token, JSON.stringify({ expires_at: lower })],
      );
      expect(time((await sessionRow(idle.id))?.expires_at)).toBe(time(lower));
    });

    it('auth_session_update: a patch naming one of the six new columns raises AUTH_COLUMN_NOT_WRITABLE', async () => {
      const s = await insertSession(a);
      const values: Row = {
        methods: ['passkey'],
        authenticated_at: at(0),
        remember: true,
        idle_seconds: 999999,
        absolute_expires_at: at(365 * DAY),
        pending: null,
      };
      for (const [column, v] of Object.entries(values)) {
        expect(
          await refusal(
            'auth_session_update',
            ['text', 'jsonb'],
            [s.token, JSON.stringify({ [column]: v })],
          ),
          column,
        ).toBe('AUTH_COLUMN_NOT_WRITABLE');
      }
      const row = await sessionRow(s.id);
      expect([row?.methods, row?.idle_seconds, row?.absolute_expires_at]).toEqual([
        null,
        null,
        null,
      ]);
    });
  });

  describe('signin_session_touch', () => {
    const touch = (token: string | null) => value('signin_session_touch', ['text'], [token]);

    it('sets the total limit of an old row at its first touch and moves its expiry', async () => {
      const old = await insertSession(a, { createdAgo: 100 * DAY, expiresIn: DAY });
      const moved = time(await touch(old.token));
      const row = await sessionRow(old.id);
      // greatest(created_at + 90 days, now() + 30 days): 30 days from now for this row.
      expect(Math.abs(time(row?.absolute_expires_at) - (Date.now() + 30 * DAY))).toBeLessThan(
        MINUTE,
      );
      expect(moved).toBe(time(row?.expires_at));
      expect(moved).toBe(time(row?.absolute_expires_at));
      // A young old row: its total limit is created_at + 90 days, and more than 90 % of its
      // idle limit is left, so the expiry stays.
      const young = await insertSession(a, { createdAgo: DAY, expiresIn: 30 * DAY - HOUR });
      const was = await sessionRow(young.id);
      expect(await touch(young.token)).toBeNull();
      const now = await sessionRow(young.id);
      expect(time(now?.absolute_expires_at)).toBe(time(was?.created_at) + 90 * DAY);
      expect(time(now?.expires_at)).toBe(time(was?.expires_at));
    });

    it('honours the 90 % rule and never passes the total limit', async () => {
      const fresh = await insertSession(a, {
        idleSeconds: 3600,
        absoluteIn: DAY,
        expiresIn: 59 * MINUTE,
      });
      expect(await touch(fresh.token)).toBeNull();
      const due = await insertSession(a, {
        idleSeconds: 3600,
        absoluteIn: DAY,
        expiresIn: 50 * MINUTE,
      });
      const moved = time(await touch(due.token));
      expect(moved).toBeGreaterThan(Date.now() + 59 * MINUTE);
      expect(moved).toBeLessThanOrEqual(Date.now() + HOUR);
      expect(await touch(due.token), 'just moved: more than 90 % left').toBeNull();
      const ending = await insertSession(a, {
        idleSeconds: 3600,
        absoluteIn: 10 * MINUTE,
        expiresIn: 5 * MINUTE,
      });
      const end = time((await sessionRow(ending.id))?.absolute_expires_at);
      expect(time(await touch(ending.token))).toBe(end);
      expect(await touch(ending.token), 'at its total limit').toBeNull();
    });

    it('skips support sessions, expired sessions and unknown tokens', async () => {
      const support = await insertSession(a, { support: true, expiresIn: MINUTE });
      expect(await touch(support.token)).toBeNull();
      const row = await sessionRow(support.id);
      expect(row?.absolute_expires_at).toBeNull();
      const expired = await insertSession(a, { expiresIn: -MINUTE });
      expect(await touch(expired.token)).toBeNull();
      for (const token of [`sf-${newId()}`, '', '%', null]) expect(await touch(token)).toBeNull();
    });
  });

  it('signin_session_add_passkey adds passkey only for a passkey of the session user made in the last 5 minutes', async () => {
    const user = await insertUser(`ap-${newId().slice(-6)}`);
    const s = await insertSession(user, { methods: ['email-code'] });
    const add = () => value('signin_session_add_passkey', ['text'], [s.token]);
    const passkey = (created: string) =>
      sql(
        `insert into auth.passkey (id, user_id, public_key, credential_id, counter, device_type,
                                   backed_up, created_at)
         values ($1::uuid, $2::uuid, 'pk', $3, 0, 'singleDevice', false, $4::timestamptz)`,
        [newId(), user, `sf-cred-${newId()}`, created],
      );
    await passkey(at(-10 * MINUTE));
    expect(await add()).toBe(false);
    // Another user's fresh passkey does not count.
    await call(
      'auth_passkey_insert',
      ['jsonb'],
      [
        JSON.stringify({
          id: newId(),
          user_id: b,
          public_key: 'pk',
          credential_id: `sf-cred-${newId()}`,
          counter: 0,
          device_type: 'singleDevice',
          backed_up: false,
        }),
      ],
    );
    expect(await add()).toBe(false);
    await passkey(at(-MINUTE));
    expect(await add()).toBe(true);
    expect((await sessionRow(s.id))?.methods).toEqual(['email-code', 'passkey']);
    expect(await add(), 'already there').toBe(false);
    const support = await insertSession(user, { support: true });
    expect(await value('signin_session_add_passkey', ['text'], [support.token])).toBe(false);
    await sql('delete from auth.passkey where user_id = any ($1::uuid[])', [array([user, b])]);
  });

  describe('the sessions of a user', () => {
    it('signin_sessions_of_user lists the unexpired, non-support sessions of that user, never a token', async () => {
      const user = await insertUser(`of-${newId().slice(-6)}`);
      const tenantId = newId();
      const legacy = await insertSession(user, { tenantId, createdAgo: HOUR });
      const strong = await insertSession(user, { methods: ['passkey'], authenticatedAgo: MINUTE });
      await insertSession(user, { support: true });
      await insertSession(user, { expiresIn: -MINUTE });
      await insertSession(b);
      const rows = await call('signin_sessions_of_user', ['uuid'], [user]);
      expect(rows.map((r) => r.id)).toEqual([legacy.id, strong.id]);
      expect(Object.keys(rows[0] ?? {}).sort()).toEqual(
        [
          'authenticated_at',
          'created_at',
          'expires_at',
          'host',
          'id',
          'methods',
          'tenant_id',
          'updated_at',
          'user_agent',
        ].sort(),
      );
      // The null rules: a session from before 0500 reads as an emailed code at creation.
      expect(rows[0]?.methods).toEqual(['email-code']);
      expect(time(rows[0]?.authenticated_at)).toBe(time(rows[0]?.created_at));
      expect(rows[1]?.methods).toEqual(['passkey']);
      expect(JSON.stringify(rows)).not.toContain(legacy.token);
      expect(await call('signin_sessions_of_user', ['uuid'], [null])).toEqual([]);
    });

    it('signin_session_end_one ends that user’s session only, never a support session', async () => {
      const s = await insertSession(a);
      const support = await insertSession(a, { support: true });
      expect(await value('signin_session_end_one', ['uuid', 'uuid'], [b, s.id])).toBe(false);
      expect(await sessionRow(s.id)).toBeDefined();
      expect(await value('signin_session_end_one', ['uuid', 'uuid'], [a, support.id])).toBe(false);
      expect(await sessionRow(support.id)).toBeDefined();
      expect(await value('signin_session_end_one', ['uuid', 'uuid'], [a, s.id])).toBe(true);
      expect(await sessionRow(s.id)).toBeUndefined();
    });

    it('signin_sessions_end_others keeps the kept session and the support sessions', async () => {
      const user = await insertUser(`eo-${newId().slice(-6)}`);
      const keep = await insertSession(user);
      const gone = [await insertSession(user), await insertSession(user, { tenantId: newId() })];
      const support = await insertSession(user, { support: true });
      const other = await insertSession(b);
      expect(await value('signin_sessions_end_others', ['uuid', 'text'], [user, keep.token])).toBe(
        2,
      );
      for (const s of gone) expect(await sessionRow(s.id)).toBeUndefined();
      for (const s of [keep, support, other]) expect(await sessionRow(s.id)).toBeDefined();
    });

    it('signin_sessions_end_weak ends only the sessions without passkey, totp or backup code', async () => {
      const user = await insertUser(`ew-${newId().slice(-6)}`);
      const weak = [
        await insertSession(user),
        await insertSession(user, { methods: ['email-code'] }),
        await insertSession(user, { methods: ['password', 'google'] }),
      ];
      const strong = [
        await insertSession(user, { methods: ['passkey'] }),
        await insertSession(user, { methods: ['email-code', 'totp'] }),
        await insertSession(user, { methods: ['password', 'backup-code'] }),
      ];
      const keep = await insertSession(user, { methods: ['email-code'] });
      expect(await value('signin_sessions_end_weak', ['uuid', 'text'], [user, keep.token])).toBe(3);
      for (const s of weak) expect(await sessionRow(s.id)).toBeUndefined();
      for (const s of [...strong, keep]) expect(await sessionRow(s.id)).toBeDefined();
    });

    it('signin_sessions_end_in_tenant ends the user’s sessions of that tenant only', async () => {
      const user = await insertUser(`et-${newId().slice(-6)}`);
      const tenantId = newId();
      const here = await insertSession(user, { tenantId });
      const elsewhere = await insertSession(user, { tenantId: newId() });
      const platform = await insertSession(user);
      const support = await insertSession(user, { tenantId, support: true });
      const otherUser = await insertSession(b, { tenantId });
      expect(await value('signin_sessions_end_in_tenant', ['uuid', 'uuid'], [user, tenantId])).toBe(
        1,
      );
      expect(await sessionRow(here.id)).toBeUndefined();
      for (const s of [elsewhere, platform, support, otherUser]) {
        expect(await sessionRow(s.id)).toBeDefined();
      }
      expect(await value('signin_sessions_end_in_tenant', ['uuid', 'uuid'], [user, null])).toBe(0);
    });
  });

  describe('signin_sessions_apply_policy', () => {
    const TYPES = ['uuid', 'text[]', 'boolean', 'int', 'int', 'int', 'text', 'boolean'];
    interface Policy {
      methods: string[];
      second: boolean;
      idle: number;
      remember: number | null;
      absolute: number;
      keep: string | null;
      dry: boolean | null;
    }
    const apply = (tenantId: string | null, p: Policy) =>
      value('signin_sessions_apply_policy', TYPES, [
        tenantId,
        array(p.methods),
        p.second,
        p.idle,
        p.remember,
        p.absolute,
        p.keep,
        p.dry,
      ]);
    const snapshot = (tenantId: string) =>
      sql(
        `select id::text, expires_at, idle_seconds, absolute_expires_at, remember
           from auth.session where tenant_id = $1::uuid order by id`,
        [tenantId],
      );

    it('deletes what no longer satisfies or is past the limits, shortens the rest, keeps p_keep_token; p_dry_run changes nothing', async () => {
      const user = await insertUser(`ap-${newId().slice(-6)}`);
      const tenantId = newId();
      const ok = await insertSession(user, {
        tenantId,
        methods: ['email-code'],
        remember: false,
        expiresIn: DAY,
      });
      const legacy = await insertSession(user, { tenantId, expiresIn: 20 * DAY });
      const remembered = await insertSession(user, {
        tenantId,
        methods: ['passkey'],
        remember: true,
        expiresIn: 20 * DAY,
      });
      const refused = await insertSession(user, { tenantId, methods: ['password'] });
      const totpOnly = await insertSession(user, { tenantId, methods: ['totp'] });
      const tooOld = await insertSession(user, {
        tenantId,
        methods: ['email-code'],
        authenticatedAgo: 3 * DAY,
      });
      const expired = await insertSession(user, { tenantId, expiresIn: -MINUTE });
      const keep = await insertSession(user, { tenantId, methods: ['password'] });
      const support = await insertSession(user, { tenantId, support: true });
      const otherTenant = await insertSession(user, { tenantId: newId(), methods: ['password'] });
      const policy: Policy = {
        methods: ['email-code', 'passkey'],
        second: false,
        idle: 3600,
        remember: 7 * 86400,
        absolute: 2 * 86400,
        keep: keep.token,
        dry: true,
      };
      const before = await snapshot(tenantId);
      expect(await apply(tenantId, policy)).toBe(4);
      expect(await snapshot(tenantId)).toEqual(before);
      // A null p_dry_run changes nothing either.
      expect(await apply(tenantId, { ...policy, dry: null })).toBe(4);
      expect(await snapshot(tenantId)).toEqual(before);

      expect(await apply(tenantId, { ...policy, dry: false })).toBe(4);
      for (const s of [refused, totpOnly, tooOld, expired]) {
        expect(await sessionRow(s.id)).toBeUndefined();
      }
      for (const s of [ok, legacy, remembered, keep, support, otherTenant]) {
        expect(await sessionRow(s.id)).toBeDefined();
      }
      const shortened = await sessionRow(ok.id);
      expect(shortened?.idle_seconds).toBe(3600);
      expect(time(shortened?.expires_at)).toBeLessThanOrEqual(Date.now() + HOUR);
      expect(time(shortened?.absolute_expires_at)).toBe(time(shortened?.created_at) + 2 * DAY);
      // A session that chose to stay signed in (a null read as yes) gets the remember limit.
      const kept = await sessionRow(remembered.id);
      expect(kept?.idle_seconds).toBe(7 * 86400);
      expect(time(kept?.expires_at)).toBe(time(kept?.absolute_expires_at));
      expect((await sessionRow(legacy.id))?.idle_seconds).toBe(7 * 86400);
      // The support session and the other tenant's are untouched.
      expect((await sessionRow(support.id))?.idle_seconds).toBeNull();
      expect((await sessionRow(otherTenant.id))?.idle_seconds).toBeNull();

      // A looser policy lengthens nothing.
      const tight = await snapshot(tenantId);
      expect(
        await apply(tenantId, {
          ...policy,
          methods: ['email-code', 'passkey', 'password'],
          idle: 30 * 86400,
          remember: 30 * 86400,
          absolute: 90 * 86400,
          dry: false,
        }),
      ).toBe(0);
      expect(await snapshot(tenantId)).toEqual(tight);

      // Without "Stay signed in": remember becomes false and the short limit applies.
      expect(await apply(tenantId, { ...policy, remember: null, dry: false })).toBe(0);
      const plain = await sessionRow(remembered.id);
      expect([plain?.remember, plain?.idle_seconds]).toEqual([false, 3600]);
      expect(time(plain?.expires_at)).toBeLessThanOrEqual(Date.now() + HOUR);

      // A second factor required: only the passkey session satisfies; the kept one stays.
      expect(await apply(tenantId, { ...policy, second: true, dry: false })).toBe(2);
      expect(await sessionRow(remembered.id)).toBeDefined();
      expect(await sessionRow(keep.id)).toBeDefined();
      expect(await sessionRow(ok.id)).toBeUndefined();
      expect(await sessionRow(legacy.id)).toBeUndefined();
    });

    it('refuses an invalid policy and reaches nothing without a tenant id', async () => {
      const policy: Policy = {
        methods: ['email-code'],
        second: false,
        idle: 3600,
        remember: null,
        absolute: 86400,
        keep: null,
        dry: false,
      };
      expect(await apply(null, policy)).toBe(0);
      for (const bad of [{ idle: 0 }, { absolute: 0 }, { remember: 0 }]) {
        expect(
          await refusal('signin_sessions_apply_policy', TYPES, [
            newId(),
            array(policy.methods),
            false,
            bad.idle ?? policy.idle,
            bad.remember ?? policy.remember,
            bad.absolute ?? policy.absolute,
            null,
            false,
          ]),
          JSON.stringify(bad),
        ).toBe('SIGNIN_POLICY_INVALID');
      }
      expect(
        await refusal('signin_sessions_apply_policy', TYPES, [
          newId(),
          null,
          false,
          3600,
          null,
          86400,
          null,
          false,
        ]),
      ).toBe('SIGNIN_POLICY_INVALID');
    });
  });

  describe('the hand-off pair', () => {
    it('signin_handoff_create, handoff_redeem, signin_handoff_proof round-trip the sign-in', async () => {
      const { tenantId } = await createTestTenant();
      const signedIn = at(-5 * MINUTE);
      const [ticket] = await call(
        'signin_handoff_create',
        ['uuid', 'uuid', 'text[]', 'timestamptz', 'boolean'],
        [a, tenantId, array(['passkey']), signedIn, true],
      );
      expect(String(ticket?.token)).toMatch(/^[0-9a-f]{64}$/);
      const [stored] = await sql(
        'select token_hash, kind from platform.handoffs where id = $1::uuid',
        [ticket?.id],
      );
      expect(stored).toEqual({ token_hash: sha256(String(ticket?.token)), kind: 'self' });
      const [redeemed] = await call('handoff_redeem', ['text'], [sha256(String(ticket?.token))]);
      expect([redeemed?.id, redeemed?.kind, redeemed?.user_id, redeemed?.tenant_id]).toEqual([
        ticket?.id,
        'self',
        a,
        tenantId,
      ]);
      const [proof] = await call('signin_handoff_proof', ['uuid'], [redeemed?.id]);
      expect([proof?.methods, time(proof?.authenticated_at), proof?.remember]).toEqual([
        ['passkey'],
        time(signedIn),
        true,
      ]);
      expect(time(proof?.expires_at)).toBe(time(ticket?.expires_at));
      // A hand-off of handoff_create carries no sign-in; an unknown id answers nothing.
      const [plain] = await call('handoff_create', ['uuid', 'uuid'], [a, tenantId]);
      const [none] = await call('signin_handoff_proof', ['uuid'], [plain?.id]);
      expect([none?.methods, none?.authenticated_at, none?.remember]).toEqual([null, null, null]);
      expect(await call('signin_handoff_proof', ['uuid'], [newId()])).toEqual([]);
      expect(
        await refusal(
          'signin_handoff_create',
          ['uuid', 'uuid', 'text[]', 'timestamptz', 'boolean'],
          [a, newId(), array(['email-code']), at(0), false],
        ),
      ).toBe('TENANT_NOT_FOUND');
    });
  });

  it('signin_invitation_open: a pending, unexpired invitation of that tenant for that address, case ignored', async () => {
    const tenantId = newId();
    const otherId = newId();
    for (const id of [tenantId, otherId]) {
      await sql(
        `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'sf', $2, now())`,
        [id, `sf-${id}`],
      );
    }
    const invite = (org: string, email: string, status: string, expiresIn: number) =>
      sql(
        `insert into auth.invitation (id, organization_id, email, role, status, expires_at,
                                      inviter_id)
         values ($1::uuid, $2::uuid, $3, 'member', $4, $5::timestamptz, $6::uuid)`,
        [newId(), org, email, status, at(expiresIn), a],
      );
    await invite(tenantId, `Open.${RUN}@Example.test`, 'pending', DAY);
    await invite(tenantId, `expired.${RUN}@example.test`, 'pending', -MINUTE);
    await invite(tenantId, `taken.${RUN}@example.test`, 'accepted', DAY);
    await invite(otherId, `elsewhere.${RUN}@example.test`, 'pending', DAY);
    const open = (t: string | null, email: string | null) =>
      value('signin_invitation_open', ['uuid', 'text'], [t, email]);
    expect(await open(tenantId, `open.${RUN}@example.test`)).toBe(true);
    expect(await open(tenantId, `expired.${RUN}@example.test`)).toBe(false);
    expect(await open(tenantId, `taken.${RUN}@example.test`)).toBe(false);
    expect(await open(tenantId, `elsewhere.${RUN}@example.test`)).toBe(false);
    expect(await open(otherId, `open.${RUN}@example.test`)).toBe(false);
    for (const blank of ['', '%', null]) expect(await open(tenantId, blank)).toBe(false);
    expect(await open(null, `open.${RUN}@example.test`)).toBe(false);
  });

  it('signin_user_name_first: names a user over the name the call says stands there, once', async () => {
    const give = (id: string | null, was: string | null, name: string | null) =>
      value('signin_user_name_first', ['uuid', 'text', 'text'], [id, was, name]);
    const nameOf = async (id: string) =>
      (await sql('select name from auth."user" where id = $1::uuid', [id]))[0]?.name;
    let made = 0;
    const empty = async (name = '') => {
      const id = await insertUser(`first-name-${++made}`);
      await sql('update auth."user" set name = $2 where id = $1::uuid', [id, name]);
      return id;
    };
    const [one, other, spaced] = [await empty(), await empty(), await empty('\u200b ')];
    // Nothing for nobody, over another name, with no name, or with one too long.
    for (const [id, was, name] of [
      [null, '', 'A'],
      [newId(), '', 'A'],
      [one, null, 'A'],
      [one, 'B', 'A'],
      [one, '', null],
      [one, '', ''],
      [one, '', '  '],
      [one, '', 'x'.repeat(81)],
    ] as const) {
      expect(await give(id, was, name), JSON.stringify([was, name])).toBe(false);
    }
    expect(await nameOf(one)).toBe('');
    expect(await give(one, '', 'Ana')).toBe(true);
    expect(await give(one, '', 'Bea')).toBe(false);
    expect([await nameOf(one), await nameOf(other)]).toEqual(['Ana', '']);
    // A name nobody sees is named as it stands.
    expect(await give(spaced, '', 'Cai')).toBe(false);
    expect(await give(spaced, '\u200b ', 'Cai')).toBe(true);
    // Of several at once exactly one sets it.
    const tries = ['D1', 'D2', 'D3', 'D4'];
    const set = await Promise.all(tries.map((name) => give(other, '', name)));
    expect(set.filter(Boolean)).toHaveLength(1);
    expect(await nameOf(other)).toBe(tries[set.indexOf(true)]);
  });

  it('signin_invitations_close: cancels the open ones of that address in that tenant, and names them', async () => {
    const [tenantId, otherId] = [newId(), newId()];
    for (const id of [tenantId, otherId]) {
      await sql(
        `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'sf', $2, now())`,
        [id, `sf-${id}`],
      );
    }
    const mine = `Close.${RUN}@Example.test`;
    const invite = async (org: string, email: string, status = 'pending', expiresIn = DAY) => {
      const id = newId();
      await sql(
        `insert into auth.invitation (id, organization_id, email, role, status, expires_at,
                                      inviter_id)
         values ($1::uuid, $2::uuid, $3, 'member', $4, $5::timestamptz, $6::uuid)`,
        [id, org, email, status, at(expiresIn), a],
      );
      return id;
    };
    const closed = [await invite(tenantId, mine), await invite(tenantId, mine.toLowerCase())];
    const kept = [
      [await invite(tenantId, mine, 'accepted'), 'accepted'],
      [await invite(tenantId, mine, 'pending', -MINUTE), 'pending'],
      [await invite(tenantId, `other.${RUN}@example.test`), 'pending'],
      [await invite(otherId, mine), 'pending'],
    ] as const;
    const close = (email: string | null) =>
      withConn('client', 'platform', (c) =>
        c.query<{ id: string }>(
          'select id::text from platform_api.signin_invitations_close($1::uuid, $2::text)',
          [tenantId, email],
        ),
      );
    for (const blank of ['', '%', null]) expect(await close(blank)).toEqual([]);
    expect((await close(mine.toUpperCase())).map((r) => r.id).sort()).toEqual([...closed].sort());
    expect(await close(mine)).toEqual([]);
    const status = async (id: string) =>
      (await sql('select status from auth.invitation where id = $1::uuid', [id]))[0];
    for (const id of closed) expect(await status(id)).toEqual({ status: 'canceled' });
    for (const [id, was] of kept) expect(await status(id)).toEqual({ status: was });
  });
});
