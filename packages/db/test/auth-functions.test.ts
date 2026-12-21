// F-01, part 1a (docs/design/part-01.md sections 2.1 and 3.1, migration 0100): the 16 keyed
// functions of the sign-in tables `user`, `session`, `account` and `verification`, each called
// as erp_client. A key returns its rows and nothing else; a null, empty, wildcard or empty-array
// key returns nothing; more than 200 keys are refused; a list pages in a stable order; each
// writable list is enforced; a support session cannot be extended; `auth_counter_hit` stores its
// count under the id `keyUuid` of packages/server/src/auth/adapter.ts gives. The search_path of
// every function ends with pg_temp (migration 0120), so a temporary object of the caller shadows
// no name inside it.
// Fixtures are written as erp_migrator; every id comes from newId().
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DbRole } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { withConn, withTempObjects } from '../src/testing.ts';

type Row = Record<string, unknown>;

const FUNCTIONS = [
  // Migration 0501 (T05S02): a password and a linked Google or Microsoft account.
  'auth_account_by_account_id(p_account_id text)',
  'auth_account_by_user(p_user_id uuid, p_limit integer, p_offset integer)',
  'auth_account_insert(p_row jsonb)',
  'auth_account_update(p_id uuid, p_patch jsonb)',
  'auth_counter_hit(p_key text, p_window_seconds integer)',
  'auth_session_by_token(p_token text)',
  // Migration 0108 (T01AS03): the sessions of a user, without their token.
  'auth_session_by_user(p_user_id uuid, p_limit integer, p_offset integer)',
  'auth_session_delete(p_token text)',
  'auth_session_delete_by_user(p_user_id uuid, p_ids uuid[])',
  'auth_session_insert(p_row jsonb)',
  'auth_session_update(p_token text, p_patch jsonb)',
  'auth_user_by_email(p_email text)',
  'auth_user_get(p_ids uuid[])',
  'auth_user_insert(p_row jsonb)',
  'auth_user_update(p_id uuid, p_patch jsonb)',
  'auth_verification_by_identifier(p_identifier text, p_limit integer, p_offset integer)',
  'auth_verification_delete(p_ids uuid[])',
  'auth_verification_delete_expired(p_identifier text)',
  'auth_verification_get(p_id uuid)',
  'auth_verification_insert(p_row jsonb)',
  'auth_verification_update(p_id uuid, p_patch jsonb)',
];
const CATALOG = `
  select p.proname::text || '(' || pg_get_function_identity_arguments(p.oid) || ')' as signature,
         p.proname::text as name, p.prosecdef as definer, l.lanname::text as language,
         pg_get_userbyid(p.proowner)::text as owner,
         replace(array_to_string(p.proconfig, ';'), ' ', '') as config, p.prosrc as body,
         (select string_agg(a.grantee::regrole::text, ',' order by a.grantee::regrole::text)
            from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
           where a.privilege_type = 'EXECUTE' and a.grantee <> p.proowner) as grantees,
         has_function_privilege('erp_client', p.oid, 'EXECUTE') as client
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    join pg_language l on l.oid = p.prolang
   where n.nspname = 'platform_api' and p.proname ~ '^auth_(user|session|account|verification|counter)_'
   order by 1`;
/** Every `platform_api.auth_*` function: its settings, and a null of each argument's type. */
const FAMILY = `
  select p.oid::regprocedure::text as name_args, p.proname::text as name, p.prosecdef as definer,
         replace(array_to_string(p.proconfig, ';'), ' ', '') as config,
         coalesce((select string_agg('null::pg_catalog.' || quote_ident(t.typname), ', ' order by a.n)
                     from unnest(p.proargtypes::oid[]) with ordinality a(type, n)
                     join pg_type t on t.oid = a.type), '') as nulls
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'platform_api' and p.proname ~ '^auth_'
   order by 1`;

const RUN = newId().slice(-12);
const HOUR = 3_600_000;
const at = (ms: number): string => new Date(Date.now() + ms).toISOString();
const ids = (n: number): string[] => Array.from({ length: n }, () => newId());
const array = (values: readonly string[]): string => `{${values.join(',')}}`;
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));

/** `platform_api.<name>(...)` as erp_client: the rows, jsonb rows unwrapped. */
async function call(name: string, casts: string[], args: unknown[]): Promise<Row[]> {
  const params = casts.map((t, i) => `$${i + 1}::${t}`).join(', ');
  const rows = await sql(`select * from platform_api.${name}(${params})`, args, 'client');
  return rows.map((r) => {
    const value = r[name];
    return value !== null && typeof value === 'object' ? (value as Row) : r;
  });
}
/** The error message (the code) a call as erp_client is refused with, or 'resolved'. */
const refusal = (name: string, casts: string[], args: unknown[]): Promise<string> =>
  call(name, casts, args).then(
    () => 'resolved',
    (e: { message?: string }) => String(e.message ?? e),
  );
const idsOf = (rows: Row[]): string[] => rows.map((r) => String(r.id));

/** `keyUuid` of packages/server/src/auth/adapter.ts (packages/db may not import the server). */
function keyUuid(key: string): string {
  const bytes = createHash('sha256').update(key).digest().subarray(0, 16);
  bytes[6] = ((bytes[6] as number) & 0x0f) | 0x80;
  bytes[8] = ((bytes[8] as number) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function insertUser(label: string): Promise<{ id: string; email: string }> {
  const id = newId();
  const email = `af.${label}.${RUN}@example.test`;
  await sql(`insert into auth."user" (id, name, email) values ($1::uuid, $2, $3)`, [
    id,
    `af ${label}`,
    email,
  ]);
  return { id, email };
}
async function insertSession(
  userId: string,
  support = false,
): Promise<{ id: string; token: string }> {
  const id = newId();
  const token = `af-${newId()}`;
  await sql(
    `insert into auth.session (id, expires_at, token, updated_at, user_id, tenant_id, support_staff_id, handoff_id)
     values ($1::uuid, now() + interval '1 hour', $2, now(), $3::uuid, $4::uuid, $5::uuid, $6::uuid)`,
    [id, token, userId, newId(), support ? newId() : null, support ? newId() : null],
  );
  return { id, token };
}

describe('the keyed functions of the sign-in tables (F-01, part 1a)', () => {
  let a: { id: string; email: string };
  let b: { id: string; email: string };
  beforeAll(async () => {
    a = await insertUser('a');
    b = await insertUser('b');
  });

  describe('the catalog', () => {
    // And the 3 account functions of 0501 (T05S02); the title stays as the test-count baseline
    // names it.
    it('holds the 16 functions (and the 2 of 0108), each once, security definer, owned by erp_migrator, search_path pg_catalog, auth, pg_temp', async () => {
      const rows = await sql(CATALOG);
      expect(rows.map((r) => r.signature)).toEqual(FUNCTIONS);
      expect(new Set(rows.map((r) => r.name)).size, 'never overloaded').toBe(21);
      for (const r of rows) {
        expect(
          {
            definer: r.definer,
            owner: r.owner,
            config: r.config,
            grantees: r.grantees,
            client: r.client,
          },
          String(r.signature),
        ).toEqual({
          definer: true,
          owner: 'erp_migrator',
          config: 'search_path=pg_catalog,auth,pg_temp',
          grantees: 'erp_admin,erp_client',
          client: true,
        });
        expect(['sql', 'plpgsql'], String(r.signature)).toContain(r.language);
      }
    });

    it('builds no SQL from input: no execute, no format', async () => {
      const rows = await sql(CATALOG);
      const dynamic = rows
        .filter((r) =>
          /\bexecute\b|\bformat\s*\(|quote_(ident|literal|nullable)/i.test(String(r.body)),
        )
        .map((r) => r.signature);
      expect(dynamic).toEqual([]);
    });

    // Every function of the family, the ones of later migrations too (T01AS19): a search_path
    // that does not name pg_temp has it searched first for table and type names.
    it('every platform_api.auth_* function is security definer with pg_temp last in its search_path', async () => {
      const rows = await sql(FAMILY);
      expect(rows.length).toBeGreaterThanOrEqual(16);
      const unsafe = rows
        .filter((r) => r.definer !== true || r.config !== 'search_path=pg_catalog,auth,pg_temp')
        .map((r) => `${String(r.name)}: ${String(r.config)}`);
      expect(unsafe, 'set search_path = pg_catalog, auth, pg_temp').toEqual([]);
    });
  });

  describe('temporary objects of the caller (migration 0120)', () => {
    // What SQL run as erp_client can prepare before it calls a function: domains named like the
    // built-in types, their CHECK a function of the caller, and tables named like the sign-in
    // tables. Inside a function none of them may be found: the CHECK would run as the owner.
    const SHADOW = [
      `create function pg_temp.probe(v anyelement) returns boolean language plpgsql as $probe$
       begin raise exception 'SHADOWED: ran as %', current_user; end $probe$`,
      ...['text', 'uuid', 'jsonb', 'timestamptz', 'bytea', 'bool', 'int4'].map(
        (t) => `create domain pg_temp.${t} as pg_catalog.${t} check (pg_temp.probe(value))`,
      ),
      ...['"user"', 'session', 'account', 'verification'].map(
        (t) => `create temp table ${t} (id pg_catalog.uuid, email pg_catalog.text,
                  token pg_catalog.text, identifier pg_catalog.text, user_id pg_catalog.uuid,
                  value pg_catalog.text, expires_at pg_catalog.timestamptz,
                  created_at pg_catalog.timestamptz, updated_at pg_catalog.timestamptz)`,
      ),
    ];
    type Outcome = { rows: Row[]; code: string | null; message: string | null };
    /**
     * Runs the statements on one connection as erp_client, after the shadowing objects or not.
     * The database grants no TEMP to the app roles (migration 0095), so the shadowed session is a
     * `withTempObjects` one: TEMP in its own transaction only, each statement in a savepoint, and
     * everything rolled back at the end.
     */
    async function asClient(shadowed: boolean, statements: string[]): Promise<Outcome[]> {
      if (shadowed) {
        return withTempObjects('client', 'platform', async (c) => {
          for (const text of SHADOW) await c.query(text);
          const out: Outcome[] = [];
          for (const text of statements) {
            const r = await c.attempt(text);
            out.push(
              r.ok
                ? { rows: r.rows as Row[], code: null, message: null }
                : { rows: [], code: r.code, message: r.message },
            );
          }
          return out;
        });
      }
      return withConn('client', 'platform', async (c) => {
        const out: Outcome[] = [];
        for (const text of statements) {
          out.push(
            await c.query(text).then(
              (rows) => ({ rows: rows as Row[], code: null, message: null }),
              (e: { code?: string; message?: string }) => ({
                rows: [],
                code: String(e.code),
                message: String(e.message),
              }),
            ),
          );
        }
        return out;
      });
    }

    it('the caller may not create them in the database (0095); where it may, its own cast finds them (the premise)', async () => {
      const [refused] = await asClient(false, [SHADOW[0] as string]);
      expect(refused?.code).toBe('42501');
      const [own] = await asClient(true, [`select 'x'::text`]);
      expect(own?.message).toBe('SHADOWED: ran as erp_client');
    });

    it('every platform_api.auth_* function answers a call of nulls as it does without them', async () => {
      const calls = (await sql(FAMILY)).map(
        (r) => `select * from platform_api.${String(r.name)}(${String(r.nulls)})`,
      );
      expect(calls.length).toBeGreaterThanOrEqual(16);
      const plain = await asClient(false, calls);
      const shadowed = await asClient(true, calls);
      const differs = calls
        .map((text, i) => ({ text, plain: plain[i]?.code, shadowed: shadowed[i] }))
        .filter((x) => x.shadowed?.code !== x.plain)
        .map((x) => `${x.text}: ${x.plain} without, ${x.shadowed?.code} ${x.shadowed?.message}`);
      expect(differs).toEqual([]);
      expect(shadowed.filter((o) => /SHADOWED/.test(String(o.message)))).toEqual([]);
    });

    it('the functions read and write the tables of auth, with the types of pg_catalog', async () => {
      const key = `af-shadow:${RUN}`;
      const code = { id: newId(), identifier: key, value: 'v', expires_at: at(HOUR) };
      const lit = (v: unknown): string => `'${String(v).replace(/'/g, "''")}'`;
      const json = (v: unknown): string => `${lit(JSON.stringify(v))}::pg_catalog.jsonb`;
      const [byEmail, inserted, updated, refused, listed, hit, deleted, counter] = await asClient(
        true,
        [
          `select * from platform_api.auth_user_by_email(${lit(a.email)})`,
          `select * from platform_api.auth_verification_insert(${json(code)})`,
          `select * from platform_api.auth_verification_update(${lit(code.id)}, ${json({ value: 'w' })})`,
          `select * from platform_api.auth_user_update(${lit(a.id)}, ${json({ email: 'x@example.test' })})`,
          `select * from platform_api.auth_verification_by_identifier(${lit(key)}, 200, 0)`,
          `select * from platform_api.auth_counter_hit(${lit(key)}, 60)`,
          `select * from platform_api.auth_verification_delete(array[${lit(code.id)}]::pg_catalog._uuid)`,
          // The counter row, read in the same session (its transaction is rolled back at the end).
          `select * from platform_api.auth_verification_by_identifier(${lit(`rate-limit:${key}`)}, 200, 0)`,
        ],
      );
      const row = (o: Outcome | undefined, name: string): Row => (o?.rows[0]?.[name] ?? {}) as Row;
      expect(row(byEmail, 'auth_user_by_email').id, byEmail?.message ?? '').toBe(a.id);
      expect(row(inserted, 'auth_verification_insert').id, inserted?.message ?? '').toBe(code.id);
      expect(row(updated, 'auth_verification_update').value, updated?.message ?? '').toBe('w');
      expect(refused?.message).toBe('AUTH_COLUMN_NOT_WRITABLE');
      expect(row(listed, 'auth_verification_by_identifier').id, listed?.message ?? '').toBe(
        code.id,
      );
      expect(hit?.rows[0]?.count, hit?.message ?? '').toBe(1);
      expect(row(deleted, 'auth_verification_delete').id, deleted?.message ?? '').toBe(code.id);
      expect(
        counter?.rows.map(
          (r) => (r.auth_verification_by_identifier as Row | undefined)?.id ?? r.id,
        ),
        counter?.message ?? '',
      ).toEqual([keyUuid(`rate-limit:${key}`)]);
    });
  });

  describe('user', () => {
    it('auth_user_get returns the rows of its ids and nothing else', async () => {
      const rows = await call('auth_user_get', ['uuid[]'], [array([a.id])]);
      expect(idsOf(rows)).toEqual([a.id]);
      expect(rows[0]?.email).toBe(a.email);
      const both = await call('auth_user_get', ['uuid[]'], [array([b.id, a.id, newId()])]);
      expect(idsOf(both).sort()).toEqual([a.id, b.id].sort());
    });

    it('auth_user_get returns nothing for a null or empty array', async () => {
      expect(await call('auth_user_get', ['uuid[]'], [null])).toEqual([]);
      expect(await call('auth_user_get', ['uuid[]'], ['{}'])).toEqual([]);
    });

    it('auth_user_get takes 200 ids and refuses 201 with AUTH_TOO_MANY_KEYS', async () => {
      expect(idsOf(await call('auth_user_get', ['uuid[]'], [array([a.id, ...ids(199)])]))).toEqual([
        a.id,
      ]);
      expect(await refusal('auth_user_get', ['uuid[]'], [array([a.id, ...ids(200)])])).toBe(
        'AUTH_TOO_MANY_KEYS',
      );
    });

    it('auth_user_by_email returns the user of that address only; null, empty and % nothing', async () => {
      expect(idsOf(await call('auth_user_by_email', ['text'], [a.email]))).toEqual([a.id]);
      for (const key of [null, '', '%', '%@example.test', a.email.toUpperCase()]) {
        expect(await call('auth_user_by_email', ['text'], [key]), String(key)).toEqual([]);
      }
    });

    it('auth_user_insert stores the row with the table defaults and returns it', async () => {
      const id = newId();
      const email = `af.insert.${RUN}@example.test`;
      const [row] = await call(
        'auth_user_insert',
        ['jsonb'],
        [JSON.stringify({ id, name: 'Ins', email })],
      );
      expect(row).toMatchObject({ id, name: 'Ins', email, email_verified: false, image: null });
      expect(row?.created_at).toEqual(expect.any(String));
    });

    it('auth_user_insert accepts only the columns of the table', async () => {
      const row = { id: newId(), name: 'X', email: `af.bad.${RUN}@example.test`, role: 'admin' };
      expect(await refusal('auth_user_insert', ['jsonb'], [JSON.stringify(row)])).toBe(
        'AUTH_COLUMN_NOT_WRITABLE',
      );
      expect(await sql('select 1 from auth."user" where id = $1::uuid', [row.id])).toEqual([]);
    });

    it('auth_user_update changes the named writable columns of its id only', async () => {
      const target = await insertUser('upd');
      const patch = { name: 'Renamed', email_verified: true, updated_at: at(0) };
      const [row] = await call(
        'auth_user_update',
        ['uuid', 'jsonb'],
        [target.id, JSON.stringify(patch)],
      );
      expect(row).toMatchObject({
        id: target.id,
        name: 'Renamed',
        email_verified: true,
        email: target.email,
      });
      const [other] = await call('auth_user_get', ['uuid[]'], [array([a.id])]);
      expect(other).toMatchObject({ name: 'af a', email_verified: false });
      expect(
        await call('auth_user_update', ['uuid', 'jsonb'], [null, JSON.stringify(patch)]),
      ).toEqual([]);
      expect(
        await call('auth_user_update', ['uuid', 'jsonb'], [newId(), JSON.stringify(patch)]),
      ).toEqual([]);
    });

    it.each(['email', 'id', 'created_at', 'stripe_customer_id', 'tenant_id', 'user_id'])(
      'auth_user_update refuses a patch naming %s with AUTH_COLUMN_NOT_WRITABLE',
      async (column) => {
        const patch = { name: 'Should not', [column]: column === 'created_at' ? at(0) : newId() };
        expect(
          await refusal('auth_user_update', ['uuid', 'jsonb'], [a.id, JSON.stringify(patch)]),
        ).toBe('AUTH_COLUMN_NOT_WRITABLE');
        const [row] = await call('auth_user_get', ['uuid[]'], [array([a.id])]);
        expect(row).toMatchObject({ name: 'af a', email: a.email });
      },
    );
  });

  describe('session', () => {
    it('auth_session_by_token returns the session of that token only; null, empty and % nothing', async () => {
      const mine = await insertSession(a.id);
      await insertSession(b.id);
      expect(idsOf(await call('auth_session_by_token', ['text'], [mine.token]))).toEqual([mine.id]);
      for (const key of [null, '', '%', 'af-%']) {
        expect(await call('auth_session_by_token', ['text'], [key]), String(key)).toEqual([]);
      }
    });

    it('auth_session_insert stores every column of the table, host included', async () => {
      const row = {
        id: newId(),
        token: `af-${newId()}`,
        user_id: a.id,
        tenant_id: newId(),
        expires_at: at(HOUR),
        updated_at: at(0),
        ip_address: '203.0.113.9',
        user_agent: 'af',
        host: `af${RUN}.erp.test`,
      };
      const [stored] = await call('auth_session_insert', ['jsonb'], [JSON.stringify(row)]);
      expect(stored).toMatchObject({ id: row.id, token: row.token, host: row.host, user_id: a.id });
      expect(
        await refusal(
          'auth_session_insert',
          ['jsonb'],
          [JSON.stringify({ ...row, id: newId(), token: `af-${newId()}`, admin: true })],
        ),
      ).toBe('AUTH_COLUMN_NOT_WRITABLE');
    });

    it('auth_session_update changes the writable columns of its token only', async () => {
      const mine = await insertSession(a.id);
      const other = await insertSession(a.id);
      const org = newId();
      const expires = at(48 * HOUR);
      const [row] = await call(
        'auth_session_update',
        ['text', 'jsonb'],
        [
          mine.token,
          JSON.stringify({ expires_at: expires, active_organization_id: org, updated_at: at(0) }),
        ],
      );
      expect(row).toMatchObject({ id: mine.id, active_organization_id: org });
      expect(new Date(String(row?.expires_at)).toISOString()).toBe(expires);
      const [untouched] = await call('auth_session_by_token', ['text'], [other.token]);
      expect(untouched?.active_organization_id).toBeNull();
      for (const key of [null, '', '%']) {
        expect(
          await call(
            'auth_session_update',
            ['text', 'jsonb'],
            [key, JSON.stringify({ updated_at: at(0) })],
          ),
          String(key),
        ).toEqual([]);
      }
    });

    it.each([
      'tenant_id',
      'user_id',
      'token',
      'support_staff_id',
      'handoff_id',
      'host',
      'id',
      'ip_address',
    ])(
      'auth_session_update refuses a patch naming %s with AUTH_COLUMN_NOT_WRITABLE',
      async (column) => {
        const mine = await insertSession(a.id);
        const value =
          column === 'token' || column === 'host' || column === 'ip_address' ? `x${RUN}` : newId();
        const patch = { updated_at: at(0), [column]: value };
        expect(
          await refusal(
            'auth_session_update',
            ['text', 'jsonb'],
            [mine.token, JSON.stringify(patch)],
          ),
        ).toBe('AUTH_COLUMN_NOT_WRITABLE');
        const [row] = await sql('select * from auth.session where id = $1::uuid', [mine.id]);
        expect(row?.token).toBe(mine.token);
        expect(row?.host ?? null).toBeNull();
      },
    );

    it("a support session's expires_at cannot be raised, only lowered", async () => {
      const support = await insertSession(a.id, true);
      const [before] = await sql('select expires_at from auth.session where id = $1::uuid', [
        support.id,
      ]);
      const was = new Date(before?.expires_at as Date).getTime();
      const [raised] = await call(
        'auth_session_update',
        ['text', 'jsonb'],
        [support.token, JSON.stringify({ expires_at: at(30 * 24 * HOUR) })],
      );
      expect(new Date(String(raised?.expires_at)).getTime()).toBe(was);
      const earlier = at(10 * 60_000);
      const [lowered] = await call(
        'auth_session_update',
        ['text', 'jsonb'],
        [support.token, JSON.stringify({ expires_at: earlier })],
      );
      expect(new Date(String(lowered?.expires_at)).toISOString()).toBe(earlier);
      // A session of a member (no support_staff_id) is extended as asked.
      const plain = await insertSession(a.id);
      const later = at(30 * 24 * HOUR);
      const [extended] = await call(
        'auth_session_update',
        ['text', 'jsonb'],
        [plain.token, JSON.stringify({ expires_at: later })],
      );
      expect(new Date(String(extended?.expires_at)).toISOString()).toBe(later);
    });

    it('auth_session_delete deletes the session of its token only and returns it', async () => {
      const mine = await insertSession(a.id);
      const other = await insertSession(a.id);
      for (const key of [null, '', '%']) {
        expect(await call('auth_session_delete', ['text'], [key]), String(key)).toEqual([]);
      }
      expect(idsOf(await call('auth_session_delete', ['text'], [mine.token]))).toEqual([mine.id]);
      expect(await call('auth_session_by_token', ['text'], [mine.token])).toEqual([]);
      expect(idsOf(await call('auth_session_by_token', ['text'], [other.token]))).toEqual([
        other.id,
      ]);
    });
  });

  describe('account', () => {
    let accounts: string[];
    beforeAll(async () => {
      // 201 accounts of one user with one creation time: the order falls back on the id.
      accounts = ids(201);
      await sql(
        `insert into auth.account (id, account_id, provider_id, user_id, created_at, updated_at)
         select x, x::text, 'af', $2::uuid, now(), now() from unnest($1::uuid[]) x`,
        [array(accounts), a.id],
      );
      await sql(
        `insert into auth.account (id, account_id, provider_id, user_id, updated_at)
         values ($1::uuid, 'b', 'af', $2::uuid, now())`,
        [newId(), b.id],
      );
    });

    it('auth_account_by_user returns 201 rows of one user in two pages, in a stable order, none twice', async () => {
      const first = await call('auth_account_by_user', ['uuid', 'int', 'int'], [a.id, 200, 0]);
      const second = await call('auth_account_by_user', ['uuid', 'int', 'int'], [a.id, 200, 200]);
      expect(first).toHaveLength(200);
      expect(second).toHaveLength(1);
      const all = [...idsOf(first), ...idsOf(second)];
      expect(new Set(all).size).toBe(201);
      expect(all).toEqual([...accounts].sort());
      expect([...first, ...second].every((r) => r.user_id === a.id)).toBe(true);
      expect(
        idsOf(await call('auth_account_by_user', ['uuid', 'int', 'int'], [a.id, 200, 0])),
      ).toEqual(idsOf(first));
    });

    it('auth_account_by_user orders by created_at first, then by id', async () => {
      const user = await insertUser('order');
      const [newerId, olderId] = [...ids(2)].sort() as [string, string];
      // The smaller id is the newer row: an order by id alone would put it first.
      await sql(
        `insert into auth.account (id, account_id, provider_id, user_id, created_at, updated_at)
         values ($1::uuid, 'newer', 'af', $3::uuid, now(), now()),
                ($2::uuid, 'older', 'af', $3::uuid, now() - interval '1 hour', now())`,
        [newerId, olderId, user.id],
      );
      expect(
        idsOf(await call('auth_account_by_user', ['uuid', 'int', 'int'], [user.id, 200, 0])),
      ).toEqual([olderId, newerId]);
      expect(
        idsOf(await call('auth_account_by_user', ['uuid', 'int', 'int'], [user.id, 1, 1])),
      ).toEqual([newerId]);
    });

    it('auth_account_by_user returns at most 200 rows, whatever the limit', async () => {
      for (const limit of [500, null]) {
        expect(
          await call('auth_account_by_user', ['uuid', 'int', 'int'], [a.id, limit, 0]),
        ).toHaveLength(200);
      }
      expect(
        await call('auth_account_by_user', ['uuid', 'int', 'int'], [a.id, 5, 10]),
      ).toHaveLength(5);
    });

    it('auth_account_by_user returns nothing for a null or unknown user', async () => {
      expect(await call('auth_account_by_user', ['uuid', 'int', 'int'], [null, 200, 0])).toEqual(
        [],
      );
      expect(await call('auth_account_by_user', ['uuid', 'int', 'int'], [newId(), 200, 0])).toEqual(
        [],
      );
    });
  });

  describe('verification', () => {
    const identifier = `af-code:${RUN}`;
    const insertCode = async (id: string, key: string, expiresIn: string): Promise<void> => {
      await sql(
        `insert into auth.verification (id, identifier, value, expires_at)
         values ($1::uuid, $2, 'v', now() + $3::interval)`,
        [id, key, expiresIn],
      );
    };

    it('auth_verification_by_identifier returns 201 rows of one identifier in two pages, in a stable order', async () => {
      const rows = ids(201);
      await sql(
        `insert into auth.verification (id, identifier, value, expires_at, created_at)
         select x, $2, 'v', now() + interval '1 hour', now() from unnest($1::uuid[]) x`,
        [array(rows), `af-page:${RUN}`],
      );
      await insertCode(newId(), `af-other:${RUN}`, '1 hour');
      const first = await call(
        'auth_verification_by_identifier',
        ['text', 'int', 'int'],
        [`af-page:${RUN}`, 200, 0],
      );
      const second = await call(
        'auth_verification_by_identifier',
        ['text', 'int', 'int'],
        [`af-page:${RUN}`, 200, 200],
      );
      expect(first).toHaveLength(200);
      expect(second).toHaveLength(1);
      const all = [...idsOf(first), ...idsOf(second)];
      expect(new Set(all).size).toBe(201);
      expect(all).toEqual([...rows].sort());
      expect(
        await call(
          'auth_verification_by_identifier',
          ['text', 'int', 'int'],
          [`af-page:${RUN}`, 1000, 0],
        ),
      ).toHaveLength(200);
      for (const key of [null, '', '%', 'af-page:%']) {
        expect(
          await call('auth_verification_by_identifier', ['text', 'int', 'int'], [key, 200, 0]),
          String(key),
        ).toEqual([]);
      }
    });

    it('auth_verification_by_identifier orders by created_at first, then by id', async () => {
      const key = `af-order:${RUN}`;
      const [newerId, olderId] = [...ids(2)].sort() as [string, string];
      await sql(
        `insert into auth.verification (id, identifier, value, expires_at, created_at)
         values ($1::uuid, $3, 'v', now() + interval '1 hour', now()),
                ($2::uuid, $3, 'v', now() + interval '1 hour', now() - interval '1 hour')`,
        [newerId, olderId, key],
      );
      expect(
        idsOf(await call('auth_verification_by_identifier', ['text', 'int', 'int'], [key, 200, 0])),
      ).toEqual([olderId, newerId]);
    });

    it('auth_verification_get returns the row of its id only', async () => {
      const id = newId();
      await insertCode(id, identifier, '1 hour');
      await insertCode(newId(), identifier, '1 hour');
      expect(idsOf(await call('auth_verification_get', ['uuid'], [id]))).toEqual([id]);
      expect(await call('auth_verification_get', ['uuid'], [null])).toEqual([]);
    });

    it('auth_verification_insert stores the row (a keyUuid id too) and accepts only the columns of the table', async () => {
      const id = keyUuid(`af-reserve:${RUN}`);
      const row = { id, identifier: `af-reserve:${RUN}`, value: 'hash', expires_at: at(HOUR) };
      const [stored] = await call('auth_verification_insert', ['jsonb'], [JSON.stringify(row)]);
      expect(stored).toMatchObject({ id, identifier: row.identifier, value: 'hash' });
      expect(
        await refusal(
          'auth_verification_insert',
          ['jsonb'],
          [JSON.stringify({ ...row, id: newId(), user_id: a.id })],
        ),
      ).toBe('AUTH_COLUMN_NOT_WRITABLE');
    });

    it('auth_verification_update changes the writable columns of its id only', async () => {
      const id = newId();
      const other = newId();
      await insertCode(id, identifier, '1 hour');
      await insertCode(other, identifier, '1 hour');
      const [row] = await call(
        'auth_verification_update',
        ['uuid', 'jsonb'],
        [id, JSON.stringify({ value: 'new' })],
      );
      expect(row).toMatchObject({ id, value: 'new', identifier });
      const [untouched] = await call('auth_verification_get', ['uuid'], [other]);
      expect(untouched?.value).toBe('v');
      for (const column of ['identifier', 'id', 'created_at', 'user_id', 'email']) {
        const patch = { value: 'x', [column]: column === 'created_at' ? at(0) : `af-${RUN}` };
        expect(
          await refusal('auth_verification_update', ['uuid', 'jsonb'], [id, JSON.stringify(patch)]),
          column,
        ).toBe('AUTH_COLUMN_NOT_WRITABLE');
      }
      const [still] = await call('auth_verification_get', ['uuid'], [id]);
      expect(still).toMatchObject({ value: 'new', identifier });
    });

    it('auth_verification_delete deletes its ids only and returns the deleted rows', async () => {
      const gone = newId();
      const kept = newId();
      await insertCode(gone, identifier, '1 hour');
      await insertCode(kept, identifier, '1 hour');
      expect(await call('auth_verification_delete', ['uuid[]'], [null])).toEqual([]);
      expect(await call('auth_verification_delete', ['uuid[]'], ['{}'])).toEqual([]);
      expect(
        await refusal('auth_verification_delete', ['uuid[]'], [array([gone, ...ids(200)])]),
      ).toBe('AUTH_TOO_MANY_KEYS');
      const deleted = await call('auth_verification_delete', ['uuid[]'], [array([gone, newId()])]);
      expect(idsOf(deleted)).toEqual([gone]);
      expect(deleted[0]?.value).toBe('v');
      expect(await call('auth_verification_get', ['uuid'], [gone])).toEqual([]);
      expect(idsOf(await call('auth_verification_get', ['uuid'], [kept]))).toEqual([kept]);
      // A code is used once: the second delete of the same id returns nothing.
      expect(await call('auth_verification_delete', ['uuid[]'], [array([gone])])).toEqual([]);
    });

    it('auth_verification_delete_expired deletes the expired rows of its identifier only', async () => {
      // Other test files sweep every expired verification row at any time (the sign-in code
      // routes call auth_verification_delete_expired(null)). The rows of this test are written
      // and checked inside one transaction of erp_client, rolled back at the end: uncommitted
      // rows are invisible to those sweeps, so only the calls of this test can delete them.
      await withConn('client', 'platform', async (c) => {
        const run = async (name: string, casts: string[], args: unknown[]): Promise<Row[]> => {
          const params = casts.map((t, i) => `$${i + 1}::${t}`).join(', ');
          return c.query(`select * from platform_api.${name}(${params})`, args);
        };
        const mine = `af-exp:${RUN}`;
        const other = `af-exp-other:${RUN}`;
        const [expired, live, otherExpired] = ids(3) as [string, string, string];
        await c.query('begin');
        try {
          for (const [id, key, expiresIn] of [
            [expired, mine, '-1 minute'],
            [live, mine, '1 hour'],
            [otherExpired, other, '-1 minute'],
          ] as const) {
            await c.query(
              `select platform_api.auth_verification_insert(jsonb_build_object(
                 'id', $1::uuid, 'identifier', $2::text, 'value', 'v',
                 'expires_at', now() + $3::interval))`,
              [id, key, expiresIn],
            );
          }
          const present = async (): Promise<string[]> =>
            (
              await c.query(
                `select x::text as id from unnest($1::uuid[]) x
                  where exists (select 1 from platform_api.auth_verification_get(x)) order by x`,
                [array([expired, live, otherExpired])],
              )
            ).map((r) => String(r.id));
          expect(await present()).toHaveLength(3);
          for (const key of ['', '%', 'af-exp%']) {
            expect(await run('auth_verification_delete_expired', ['text'], [key]), key).toEqual([
              { auth_verification_delete_expired: 0 },
            ]);
          }
          expect(await present()).toHaveLength(3);
          const [count] = await run('auth_verification_delete_expired', ['text'], [mine]);
          expect(count).toEqual({ auth_verification_delete_expired: 1 });
          expect(await present()).toEqual([live, otherExpired].sort());
          // A null identifier deletes every expired row; rows still valid stay.
          await run('auth_verification_delete_expired', ['text'], [null]);
          expect(await present()).toEqual([live]);
        } finally {
          await c.query('rollback');
        }
      });
    });
  });

  describe('auth_counter_hit', () => {
    it('counts in the row keyUuid(`rate-limit:<key>`) names, and starts again after the window', async () => {
      const key = `af-hit:${RUN}|/x`;
      const id = keyUuid(`rate-limit:${key}`);
      const [first] = await call('auth_counter_hit', ['text', 'int'], [key, 120]);
      const [second] = await call('auth_counter_hit', ['text', 'int'], [key, 120]);
      expect(first?.count).toBe(1);
      expect(second?.count).toBe(2);
      expect(new Date(second?.expires_at as string).getTime()).toBe(
        new Date(first?.expires_at as string).getTime(),
      );
      const ends = new Date(first?.expires_at as string).getTime() - Date.now();
      expect(ends).toBeGreaterThan(100_000);
      expect(ends).toBeLessThanOrEqual(120_000);
      const [row] = await sql(
        'select identifier, value from auth.verification where id = $1::uuid',
        [id],
      );
      expect(row).toEqual({ identifier: `rate-limit:${key}`, value: '2' });
      await sql(
        `update auth.verification set expires_at = now() - interval '1 second' where id = $1::uuid`,
        [id],
      );
      const [again] = await call('auth_counter_hit', ['text', 'int'], [key, 120]);
      expect(again?.count).toBe(1);
    });

    it('gives the id keyUuid gives, for non-ASCII keys too (pinned against the adapter)', async () => {
      // Values of keyUuid in packages/server/src/auth/adapter.ts, computed once from it.
      expect(keyUuid('rate-limit:abc')).toBe('dbcc1f80-307b-81fc-b612-d1ddbb10da08');
      expect(keyUuid('rate-limit:otp-email:é@x.test')).toBe('e6c9f198-ae0e-888e-b10f-9d584d57d864');
      const key = `otp-email:é.${RUN}@example.test`;
      await call('auth_counter_hit', ['text', 'int'], [key, 60]);
      const rows = await sql('select id::text from auth.verification where identifier = $1', [
        `rate-limit:${key}`,
      ]);
      expect(rows).toEqual([{ id: keyUuid(`rate-limit:${key}`) }]);
    });

    it('counts nothing for a null, empty or wildcard key or a window under one second', async () => {
      for (const [key, window] of [
        [null, 60],
        ['', 60],
        ['%', 60],
        [`af-hit-zero:${RUN}`, 0],
        [`af-hit-null:${RUN}`, null],
      ] as const) {
        expect(await call('auth_counter_hit', ['text', 'int'], [key, window]), String(key)).toEqual(
          [],
        );
      }
      const rows = await sql(
        `select id from auth.verification where identifier in ('rate-limit:', 'rate-limit:%') or identifier like $1`,
        [`rate-limit:af-hit-%:${RUN}`],
      );
      expect(rows).toEqual([]);
    });
  });
});
