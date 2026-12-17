// K1, the platform database as erp_client, and finding F-01 (docs/design/part-01.md section 5,
// row 1.1; docs/contracts/tenancy.md §1.3). erp_client holds no privilege on schema `auth`
// (migration 0101): every verb on every table of `auth`, `platform` and `staff` is refused with
// SQLSTATE 42501. It reaches the sign-in tables only through the keyed `platform_api.auth_*`
// functions: none returns rows without its key (null, empty string, empty array, `%`), more than
// 200 keys are refused, a patch never names a key or owner column, a support session cannot be
// extended, and the members and invitations of organization A hold no row of B. The functions
// written in tenancy §1.3, those named in `AUTH_KEYS` and those of the catalog are one set, and
// the census names only keys of `AUTH_KEYS`. The last case states the residual chain the contract
// admits (F-01 residual): `sweep_tenants` gives every tenant id, and with it the keyed functions
// read another tenant's members and change the rows those keys reach; the tables themselves stay
// closed. The cases `signin: 15.` and `signin: 16.` are those of docs/design/part-05.md 5.2 for
// the tables and functions of the sign-in methods (migrations 0500 and 0501, T05S02).
// Fixtures are written as erp_migrator; every id comes from newId().
import './faults.ts';
import { readFileSync } from 'node:fs';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  AUTH_KEYS,
  type AuthCall,
  type AuthModelKeys,
  authFunctions,
} from '../../src/auth/keys.ts';
import { listedPrivileges } from './privileges.ts';

type Row = Record<string, unknown>;

const DENIED = '42501';
const VERBS = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] as const;
/** The columns no patch of a keyed update may name (design 5, row 1.1). */
const KEY_COLUMNS = ['tenant_id', 'user_id', 'token', 'email', 'support_staff_id', 'handoff_id'];

const catalog = await withConn('migrator', 'platform', (c) =>
  c.query(
    `select n.nspname::text as schema, c.relname::text as name,
            (select a.attname::text from pg_attribute a
              where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
              order by a.attnum limit 1) as col
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('auth', 'platform', 'staff') and c.relkind in ('r', 'p', 'v', 'm')
      order by 1, 2`,
  ),
);

/** Every `platform_api.auth_*` function: argument names and types, and its result. */
const functions = (await withConn('migrator', 'platform', (c) =>
  c.query(
    `select p.proname::text as name, coalesce(p.proargnames, '{}')::text[] as args,
            array(select format_type(t, null) from unnest(p.proargtypes::oid[]) t)::text[] as types,
            p.proretset as set, format_type(p.prorettype, null) as result,
            has_function_privilege('erp_client', p.oid, 'EXECUTE') as client
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'platform_api' and p.proname like 'auth\\_%'
      order by 1`,
  ),
)) as {
  name: string;
  args: string[];
  types: string[];
  set: boolean;
  result: string;
  client: boolean;
}[];

const statement = (verb: (typeof VERBS)[number], table: string, col: string): string => {
  switch (verb) {
    case 'SELECT':
      return `select 1 from ${table} limit 0`;
    case 'INSERT':
      return `insert into ${table} default values`;
    case 'UPDATE':
      return `update ${table} set "${col}" = "${col}" where false`;
    case 'DELETE':
      return `delete from ${table} where false`;
    default:
      return `truncate ${table}`;
  }
};

interface Outcome {
  rows: Row[];
  code: string | null;
  message: string | null;
}

/** The statement as erp_client in a transaction that is rolled back (`commit` keeps it). */
const asClient = (text: string, params: unknown[] = [], commit = false): Promise<Outcome> =>
  withConn('client', 'platform', async (c) => {
    await c.query('begin');
    const out = await c.query(text, params).then(
      (rows) => ({ rows: rows as Row[], code: null, message: null }),
      (e: { code?: string; message?: string }) => ({
        rows: [],
        code: String(e.code),
        message: String(e.message),
      }),
    );
    await c.query(out.code === null && commit ? 'commit' : 'rollback');
    return out;
  });
const asMigrator = (text: string, params: unknown[] = []): Promise<Row[]> =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** `select * from platform_api.<name>(...)` as erp_client, each value cast to its type. */
const callAsClient = (name: string, types: string[], values: unknown[], commit = false) =>
  asClient(
    `select * from platform_api.${name}(${types.map((t, i) => `$${i + 1}::${t}`).join(', ')})`,
    values,
    commit,
  );
/** The jsonb rows a `setof jsonb` function answered. */
const jsonRows = (out: Outcome, name: string): Row[] =>
  out.rows.map((r) => {
    const v = r[name];
    return (typeof v === 'string' ? JSON.parse(v) : v) as Row;
  });

const RUN = newId().slice(-12);
const array = (values: readonly string[]): string => `{${values.join(',')}}`;

interface Org {
  tenantId: string;
  userIds: string[];
  memberIds: string[];
  invitationId: string;
  sessionToken: string;
  supportToken: string;
  verificationId: string;
}

/** A tenant with its organization, two users who are members, an invitation and two sessions. */
async function organization(label: string): Promise<Org> {
  const { tenantId } = await createTestTenant();
  const userIds = [newId(), newId()];
  const memberIds = [newId(), newId()];
  const invitationId = newId();
  const sessionToken = `k1-${label}-${newId()}`;
  const supportToken = `k1-${label}-support-${newId()}`;
  const verificationId = newId();
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, $2, $3, now())`,
      [tenantId, `k1 ${label}`, `k1-${label}-${RUN}`],
    );
    for (const [i, id] of userIds.entries()) {
      await c.query(`insert into auth."user" (id, name, email) values ($1::uuid, $2, $3)`, [
        id,
        `k1 ${label} ${i}`,
        `k1.${label}.${i}.${RUN}@example.test`,
      ]);
      await c.query(
        `insert into auth.member (id, organization_id, user_id, role, created_at)
         values ($1::uuid, $2::uuid, $3::uuid, $4, now())`,
        [memberIds[i], tenantId, id, i === 0 ? 'owner' : 'member'],
      );
    }
    await c.query(
      `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
       values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '1 day', $4::uuid)`,
      [invitationId, tenantId, `k1.${label}.invitee.${RUN}@example.test`, userIds[0]],
    );
    await c.query(
      `insert into auth.session (id, expires_at, token, updated_at, user_id, tenant_id)
       values ($1::uuid, now() + interval '1 day', $2, now(), $3::uuid, $4::uuid)`,
      [newId(), sessionToken, userIds[0], tenantId],
    );
    await c.query(
      `insert into auth.session (id, expires_at, token, updated_at, user_id, tenant_id,
                                 support_staff_id)
       values ($1::uuid, now() + interval '1 hour', $2, now(), $3::uuid, $4::uuid, $5::uuid)`,
      [newId(), supportToken, userIds[0], tenantId, newId()],
    );
    await c.query(
      `insert into auth.verification (id, identifier, value, expires_at)
       values ($1::uuid, $2, 'k1 code', now() + interval '1 day')`,
      [verificationId, `k1-sign-in:${label}:${RUN}`],
    );
  });
  return { tenantId, userIds, memberIds, invitationId, sessionToken, supportToken, verificationId };
}

let a: Org;
let b: Org;
beforeAll(async () => {
  a = await organization('a');
  b = await organization('b');
}, 60_000);

describe('the platform database, as erp_client', () => {
  it('reads the tables of auth, platform and staff from the catalog', () => {
    expect(catalog.filter((t) => t.schema === 'auth').length).toBeGreaterThanOrEqual(8);
    expect(catalog.filter((t) => t.schema === 'platform').length).toBeGreaterThan(0);
  });

  it('the contract lists no privilege on schema auth or any of its tables (§1.3)', () => {
    expect(listedPrivileges().filter((p) => / on (auth\.|schema auth$)/.test(p))).toEqual([]);
  });

  for (const { schema, name, col } of catalog as { schema: string; name: string; col: string }[]) {
    const table = `${schema}.${name}`;
    const title =
      schema === 'auth'
        ? `sign-in table ${table}: erp_client is refused every verb (F-01)`
        : `${schema} table ${table}: erp_client is refused every verb`;
    it(title, async () => {
      const answers: Record<string, string | null> = {};
      for (const verb of VERBS) answers[verb] = (await asClient(statement(verb, table, col))).code;
      expect(answers).toEqual(Object.fromEntries(VERBS.map((v) => [v, DENIED])));
    });
  }
});

describe('the keyed sign-in functions, as erp_client (F-01)', () => {
  // The keyed functions of migration 0501 that `AUTH_KEYS` does not name yet: the library reaches
  // them once T05S03b adds the models `passkey` and `twoFactor` and the new `account` keys
  // (docs/DECISIONS.md, T05S02). T05S03b empties this list: the case fails while a function is
  // both here and in `AUTH_KEYS`, and while one is in neither.
  const NOT_YET_KEYED = [
    'auth_account_by_account_id',
    'auth_account_insert',
    'auth_account_update',
    'auth_passkey_by_credential',
    'auth_passkey_by_user',
    'auth_passkey_delete',
    'auth_passkey_get',
    'auth_passkey_insert',
    'auth_passkey_update',
    'auth_two_factor_by_user',
    'auth_two_factor_delete_by_user',
    'auth_two_factor_increment',
    'auth_two_factor_insert',
    'auth_two_factor_update',
  ];

  it('the functions of tenancy §1.3, of AUTH_KEYS and of the catalog are one set', () => {
    const text = readFileSync(
      new URL('../../../../docs/contracts/tenancy.md', import.meta.url),
      'utf8',
    );
    const clause = text.slice(text.indexOf('- **1.3**'), text.indexOf('- **1.4**'));
    expect(clause.length).toBeGreaterThan(0);
    const written = [
      ...new Set([...clause.matchAll(/platform_api\.(auth_[a-z][a-z_]*)/g)].map((m) => m[1])),
    ].sort();
    const inCatalog = functions.map((f) => f.name).sort();
    expect(authFunctions().filter((f) => NOT_YET_KEYED.includes(f))).toEqual([]);
    const keyed = [...authFunctions(), ...NOT_YET_KEYED].sort();
    expect(written).toEqual(keyed);
    expect(inCatalog).toEqual(keyed);
    expect(functions.filter((f) => !f.client).map((f) => f.name)).toEqual([]);
  });

  it('the census names only keys of AUTH_KEYS', () => {
    const census = JSON.parse(
      readFileSync(new URL('../auth/census.json', import.meta.url), 'utf8'),
    ) as AuthCall[];
    const models = AUTH_KEYS as Record<string, AuthModelKeys>;
    expect(census.length).toBeGreaterThan(0);
    expect(census.filter((c) => !Object.hasOwn(models[c.model]?.keys ?? {}, c.key))).toEqual([]);
  });

  // A key the function does not take as a row (`p_row`), the counter (it builds its own key) and
  // the clean-up of expired codes (a null identifier is its documented range key, design 3.1;
  // it answers a count only) are left out.
  const KEYLESS: Record<string, unknown[]> = {
    text: [null, '', '%'],
    uuid: [null],
    'uuid[]': [null, '{}'],
  };
  const keyed = () =>
    functions.filter(
      (f) =>
        f.args[0] !== 'p_row' &&
        f.name !== 'auth_counter_hit' &&
        f.name !== 'auth_verification_delete_expired',
    );
  const rest = (arg: string): unknown => {
    if (arg === 'p_limit') return 200;
    if (arg === 'p_offset') return 0;
    if (arg === 'p_patch') return '{}';
    return null;
  };

  it('no function returns rows without its key (null, empty string, empty array, %)', async () => {
    expect(keyed().length).toBeGreaterThan(25);
    const answered: string[] = [];
    for (const f of keyed()) {
      const blanks = KEYLESS[f.types[0] ?? ''];
      expect(blanks, `${f.name}: key type ${f.types[0]}`).toBeDefined();
      for (const blank of blanks ?? []) {
        const out = await callAsClient(f.name, f.types, [blank, ...f.args.slice(1).map(rest)]);
        const what = `${f.name}(${JSON.stringify(blank)})`;
        if (out.code !== null) answered.push(`${what}: ${out.message}`);
        else if (f.set) {
          if (out.rows.length > 0) answered.push(`${what}: ${out.rows.length} row(s)`);
        } else {
          const value = Object.values(out.rows[0] ?? {})[0];
          if (!(value === null || value === undefined || Number(value) === 0)) {
            answered.push(`${what}: ${String(value)}`);
          }
        }
      }
    }
    expect(answered).toEqual([]);
  });

  it('every array key refuses 201 values (auth_user_get and the others)', async () => {
    const arrays = functions.filter((f) => f.types.includes('uuid[]'));
    expect(arrays.map((f) => f.name)).toContain('auth_user_get');
    const many = array(Array.from({ length: 201 }, () => newId()));
    for (const f of arrays) {
      const values = f.args.map((arg, i) => (f.types[i] === 'uuid[]' ? many : rest(arg)));
      const out = await callAsClient(f.name, f.types, values);
      expect(out.message, f.name).toMatch(/AUTH_TOO_MANY_KEYS/);
    }
  });

  it('a patch naming tenant_id, user_id, token, email, support_staff_id or handoff_id fails', async () => {
    const updates: [string, string[], unknown[]][] = [
      ['auth_user_update', ['uuid', 'jsonb'], [a.userIds[0]]],
      ['auth_session_update', ['text', 'jsonb'], [a.sessionToken]],
      ['auth_verification_update', ['uuid', 'jsonb'], [a.verificationId]],
      ['auth_organization_update', ['uuid', 'jsonb'], [a.tenantId]],
      ['auth_member_update', ['uuid', 'jsonb'], [a.memberIds[1]]],
      ['auth_invitation_update', ['uuid', 'jsonb', 'text'], [a.invitationId]],
      // Migration 0501 (T05S02): the patch is refused before any row is looked at.
      ['auth_passkey_update', ['uuid', 'jsonb'], [newId()]],
      ['auth_two_factor_update', ['uuid', 'jsonb'], [newId()]],
      ['auth_account_update', ['uuid', 'jsonb'], [newId()]],
    ];
    expect(updates.map((u) => u[0]).sort()).toEqual(
      functions.filter((f) => f.name.endsWith('_update')).map((f) => f.name),
    );
    const accepted: string[] = [];
    for (const [name, types, [key]] of updates) {
      for (const column of KEY_COLUMNS) {
        const patch = JSON.stringify({ [column]: column.endsWith('_id') ? b.tenantId : 'x' });
        const values = types.length === 3 ? [key, patch, null] : [key, patch];
        const out = await callAsClient(name, types, values, true);
        if (!/AUTH_COLUMN_NOT_WRITABLE/.test(out.message ?? '')) accepted.push(`${name} ${column}`);
      }
    }
    expect(accepted).toEqual([]);
    const [session] = await asMigrator(
      `select user_id::text, tenant_id::text, support_staff_id, handoff_id from auth.session
        where token = $1`,
      [a.sessionToken],
    );
    expect(session).toEqual({
      user_id: a.userIds[0],
      tenant_id: a.tenantId,
      support_staff_id: null,
      handoff_id: null,
    });
  });

  it("a support session's expires_at cannot be raised", async () => {
    const read = async () =>
      new Date(
        String(
          (
            await asMigrator('select expires_at from auth.session where token = $1', [
              a.supportToken,
            ])
          )[0]?.expires_at,
        ),
      ).getTime();
    const before = await read();
    const later = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const out = await callAsClient(
      'auth_session_update',
      ['text', 'jsonb'],
      [a.supportToken, JSON.stringify({ expires_at: later })],
      true,
    );
    expect(out.code).toBeNull();
    expect(await read()).toBeLessThanOrEqual(before);
  });

  it('auth_member_list and auth_invitation_list of organization A return no row of B', async () => {
    const members = jsonRows(
      await callAsClient(
        'auth_member_list',
        ['uuid', 'uuid', 'int', 'int'],
        [a.tenantId, null, 200, 0],
      ),
      'auth_member_list',
    );
    expect(members.map((m) => String(m.id)).sort()).toEqual([...a.memberIds].sort());
    expect(members.filter((m) => m.organization_id !== a.tenantId)).toEqual([]);
    const crossed = await callAsClient(
      'auth_member_list',
      ['uuid', 'uuid', 'int', 'int'],
      [a.tenantId, b.userIds[0], 200, 0],
    );
    expect(crossed.rows).toEqual([]);
    const invitations = jsonRows(
      await callAsClient('auth_invitation_list', ['uuid', 'int', 'int'], [a.tenantId, 200, 0]),
      'auth_invitation_list',
    );
    expect(invitations.map((i) => String(i.id))).toEqual([a.invitationId]);
  });
});

describe('the sign-in methods (T05S02, design 5.2)', () => {
  /** A session of A's first user written as erp_migrator, with the given limits. */
  async function limitedSession(o: {
    support?: boolean;
    idleSeconds?: number | null;
    absoluteIn?: number | null;
    expiresIn: number;
  }): Promise<{ id: string; token: string }> {
    const id = newId();
    const token = `k1-limits-${newId()}`;
    await asMigrator(
      `insert into auth.session (id, expires_at, token, updated_at, user_id, tenant_id,
                                 support_staff_id, handoff_id, idle_seconds, absolute_expires_at)
       values ($1::uuid, now() + $2::interval, $3, now(), $4::uuid, $5::uuid, $6::uuid, $7::uuid,
               $8::int, now() + $9::interval)`,
      [
        id,
        `${o.expiresIn} seconds`,
        token,
        a.userIds[0],
        a.tenantId,
        o.support ? newId() : null,
        o.support ? newId() : null,
        o.idleSeconds ?? null,
        o.absoluteIn == null ? null : `${o.absoluteIn} seconds`,
      ],
    );
    return { id, token };
  }
  const expiry = async (id: string): Promise<number> =>
    new Date(
      String(
        (await asMigrator('select expires_at from auth.session where id = $1::uuid', [id]))[0]
          ?.expires_at,
      ),
    ).getTime();

  it('signin: 15. auth_session_update cannot raise expires_at past the limits; a patch naming one of the six new columns fails; signin_session_touch on a support session or an unknown token returns null', async () => {
    const later = new Date(Date.now() + 30 * 86_400_000).toISOString();
    // The idle limit: one hour from now at most.
    const idle = await limitedSession({ idleSeconds: 3600, expiresIn: 1800 });
    let out = await callAsClient(
      'auth_session_update',
      ['text', 'jsonb'],
      [idle.token, JSON.stringify({ expires_at: later })],
      true,
    );
    expect(out.code).toBeNull();
    expect(await expiry(idle.id)).toBeLessThanOrEqual(Date.now() + 3_600_000);
    // The total limit: never past absolute_expires_at.
    const total = await limitedSession({ absoluteIn: 7200, expiresIn: 3600 });
    out = await callAsClient(
      'auth_session_update',
      ['text', 'jsonb'],
      [total.token, JSON.stringify({ expires_at: later })],
      true,
    );
    expect(out.code).toBeNull();
    expect(await expiry(total.id)).toBeLessThanOrEqual(Date.now() + 7_200_000);
    // None of the six new columns is writable by patch.
    const patches: Row = {
      methods: ['passkey'],
      authenticated_at: new Date().toISOString(),
      remember: true,
      idle_seconds: 31_536_000,
      absolute_expires_at: later,
      pending: null,
    };
    const accepted: string[] = [];
    for (const [column, v] of Object.entries(patches)) {
      const r = await callAsClient(
        'auth_session_update',
        ['text', 'jsonb'],
        [idle.token, JSON.stringify({ [column]: v })],
        true,
      );
      if (!/AUTH_COLUMN_NOT_WRITABLE/.test(r.message ?? '')) accepted.push(column);
    }
    expect(accepted).toEqual([]);
    // The touch skips a support session and an unknown token.
    const support = await limitedSession({ support: true, expiresIn: 60 });
    const before = await expiry(support.id);
    for (const token of [support.token, `k1-unknown-${newId()}`]) {
      const r = await callAsClient('signin_session_touch', ['text'], [token], true);
      expect(r.code, token).toBeNull();
      expect(r.rows[0]?.signin_session_touch, token).toBeNull();
    }
    expect(await expiry(support.id)).toBe(before);
  });

  it('signin: 16. as erp_client every verb on auth.two_factor, auth.passkey and staff.passkey fails with 42501; no new function returns rows without its key; auth_account_insert refuses another provider and stores no token', async () => {
    const refused: Record<string, string | null> = {};
    for (const table of ['auth.two_factor', 'auth.passkey', 'staff.passkey']) {
      for (const verb of VERBS) {
        refused[`${verb} ${table}`] = (await asClient(statement(verb, table, 'id'))).code;
      }
    }
    expect(
      Object.values(refused).every((code) => code === DENIED),
      JSON.stringify(refused),
    ).toBe(true);
    // The functions of migration 0501 that are not `auth_*` (those are covered above), called
    // without their key: nothing comes back, nothing is counted.
    const NO_ROW: [string, string[], unknown[]][] = [
      ['signin_sessions_of_user', ['uuid'], [null]],
      ['signin_handoff_proof', ['uuid'], [null]],
    ];
    const NOTHING: [string, string[], unknown[], unknown][] = [
      ['signin_session_touch', ['text'], [null], null],
      ['signin_session_touch', ['text'], [''], null],
      ['signin_session_touch', ['text'], ['%'], null],
      ['signin_session_add_passkey', ['text'], [null], false],
      ['signin_session_add_passkey', ['text'], ['%'], false],
      ['signin_session_end_one', ['uuid', 'uuid'], [null, null], false],
      ['signin_sessions_end_others', ['uuid', 'text'], [null, null], 0],
      ['signin_sessions_end_weak', ['uuid', 'text'], [null, null], 0],
      ['signin_sessions_end_in_tenant', ['uuid', 'uuid'], [a.userIds[0], null], 0],
      ['signin_sessions_end_in_tenant', ['uuid', 'uuid'], [null, a.tenantId], 0],
      [
        'signin_sessions_apply_policy',
        ['uuid', 'text[]', 'boolean', 'int', 'int', 'int', 'text', 'boolean'],
        [null, '{passkey}', true, 900, null, 3600, null, false],
        0,
      ],
      ['signin_invitation_open', ['uuid', 'text'], [a.tenantId, null], false],
      ['signin_invitation_open', ['uuid', 'text'], [a.tenantId, '%'], false],
      [
        'signin_invitation_open',
        ['uuid', 'text'],
        [null, `k1.a.invitee.${RUN}@example.test`],
        false,
      ],
    ];
    const answered: string[] = [];
    for (const [name, types, values] of NO_ROW) {
      const r = await callAsClient(name, types, values, true);
      if (r.code !== null || r.rows.length > 0) answered.push(`${name}: ${JSON.stringify(r)}`);
    }
    for (const [name, types, values, want] of NOTHING) {
      const r = await callAsClient(name, types, values, true);
      const got = r.rows[0]?.[name];
      if (r.code !== null || got !== want) {
        answered.push(`${name}(${JSON.stringify(values)}): ${r.message ?? JSON.stringify(got)}`);
      }
    }
    // A hand-off needs an active tenant.
    const handoff = await callAsClient(
      'signin_handoff_create',
      ['uuid', 'uuid', 'text[]', 'timestamptz', 'boolean'],
      [a.userIds[0], null, '{email-code}', new Date().toISOString(), false],
      true,
    );
    if (!/TENANT_NOT_FOUND/.test(handoff.message ?? '')) {
      answered.push(`signin_handoff_create: ${JSON.stringify(handoff)}`);
    }
    expect(answered).toEqual([]);
    // The control: the invitation of A is open for its address, and A's sessions are listed.
    const open = await callAsClient(
      'signin_invitation_open',
      ['uuid', 'text'],
      [a.tenantId, `K1.A.Invitee.${RUN}@example.test`],
    );
    expect(open.rows[0]?.signin_invitation_open).toBe(true);

    // auth_account_insert: another provider is refused; the token columns and scope stay null.
    for (const provider of ['github', 'apple', '']) {
      const r = await callAsClient(
        'auth_account_insert',
        ['jsonb'],
        [
          JSON.stringify({
            id: newId(),
            account_id: `k1-${provider}`,
            provider_id: provider,
            user_id: a.userIds[1],
            updated_at: new Date().toISOString(),
          }),
        ],
        true,
      );
      expect(r.message, provider).toMatch(/AUTH_PROVIDER_NOT_ALLOWED/);
    }
    const id = newId();
    const inserted = await callAsClient(
      'auth_account_insert',
      ['jsonb'],
      [
        JSON.stringify({
          id,
          account_id: `k1-google-${RUN}`,
          provider_id: 'google',
          user_id: a.userIds[1],
          access_token: 'k1-at',
          refresh_token: 'k1-rt',
          id_token: 'k1-it',
          access_token_expires_at: new Date().toISOString(),
          refresh_token_expires_at: new Date().toISOString(),
          scope: 'openid',
          updated_at: new Date().toISOString(),
        }),
      ],
      true,
    );
    expect(inserted.code).toBeNull();
    const [stored] = await asMigrator(
      `select access_token, refresh_token, id_token, access_token_expires_at,
              refresh_token_expires_at, scope, password
         from auth.account where id = $1::uuid`,
      [id],
    );
    expect(stored).toEqual({
      access_token: null,
      refresh_token: null,
      id_token: null,
      access_token_expires_at: null,
      refresh_token_expires_at: null,
      scope: null,
      password: null,
    });
    await asMigrator('delete from auth.account where id = $1::uuid', [id]);
  });
});

describe('F-01 residual: the chain the contract admits', () => {
  it('F-01 residual: the chain the contract admits', async () => {
    // 1. sweep_tenants (granted to erp_client) gives every active tenant id, B's among them.
    let after: string | null = null;
    let found = false;
    for (let page = 0; page < 1000 && !found; page++) {
      const out = await callAsClient('sweep_tenants', ['uuid', 'int'], [after, 1000]);
      expect(out.code).toBeNull();
      const ids = out.rows.map((r) => String(r.sweep_tenants));
      if (ids.length === 0) break;
      found = ids.includes(b.tenantId);
      after = ids.at(-1) ?? null;
    }
    expect(found).toBe(true);
    // 2. With B's id, the keyed functions read B's members, their user rows and B's invitations:
    //    admitted and written in tenancy §1.3 and the threat model.
    const members = jsonRows(
      await callAsClient(
        'auth_member_list',
        ['uuid', 'uuid', 'int', 'int'],
        [b.tenantId, null, 200, 0],
      ),
      'auth_member_list',
    );
    expect(members.map((m) => String(m.id)).sort()).toEqual([...b.memberIds].sort());
    const users = jsonRows(
      await callAsClient(
        'auth_user_get',
        ['uuid[]'],
        [array(members.map((m) => String(m.user_id)))],
      ),
      'auth_user_get',
    );
    expect(users.map((u) => String(u.email)).sort()).toEqual(
      [0, 1].map((i) => `k1.b.${i}.${RUN}@example.test`),
    );
    const invitations = jsonRows(
      await callAsClient('auth_invitation_list', ['uuid', 'int', 'int'], [b.tenantId, 200, 0]),
      'auth_invitation_list',
    );
    expect(invitations.map((i) => String(i.id))).toEqual([b.invitationId]);
    // 3. auth_session_insert and auth_member_insert write a row for a known user and tenant
    //    (here in a transaction that is rolled back).
    const forged = await callAsClient(
      'auth_session_insert',
      ['jsonb'],
      [
        JSON.stringify({
          id: newId(),
          token: `k1-forged-${newId()}`,
          user_id: b.userIds[1],
          tenant_id: b.tenantId,
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
          updated_at: new Date().toISOString(),
        }),
      ],
    );
    expect(forged.code).toBeNull();
    expect(forged.rows).toHaveLength(1);
    const joined = await callAsClient(
      'auth_member_insert',
      ['jsonb'],
      [JSON.stringify({ id: newId(), organization_id: b.tenantId, user_id: a.userIds[0] })],
    );
    expect(joined.code).toBeNull();
    //    The keyed writes reach the rows the chain named (tenancy §1.3, third point): a member of
    //    B gets another role, is removed, and B gets a subscription row with the status and the
    //    seats the caller names (each in a transaction that is rolled back).
    const target = members.find((m) => m.role === 'member');
    expect(target?.id).toBe(b.memberIds[1]);
    const promoted = jsonRows(
      await callAsClient(
        'auth_member_update',
        ['uuid', 'jsonb'],
        [target?.id, JSON.stringify({ role: 'owner' })],
      ),
      'auth_member_update',
    );
    expect(promoted.map((m) => [m.id, m.organization_id, m.role])).toEqual([
      [b.memberIds[1], b.tenantId, 'owner'],
    ]);
    const removed = jsonRows(
      await callAsClient('auth_member_delete', ['uuid'], [target?.id]),
      'auth_member_delete',
    );
    expect(removed.map((m) => m.id)).toEqual([b.memberIds[1]]);
    const subscribed = jsonRows(
      await callAsClient(
        'auth_subscription_save',
        ['jsonb'],
        [
          JSON.stringify({
            id: newId(),
            plan: 'k1',
            reference_id: b.tenantId,
            stripe_subscription_id: `sub_k1_${newId()}`,
            status: 'active',
            seats: 999,
          }),
        ],
      ),
      'auth_subscription_save',
    );
    expect(subscribed.map((s) => [s.reference_id, s.status, s.seats])).toEqual([
      [b.tenantId, 'active', 999],
    ]);
    // 4. What is not reachable: no table of auth, read or written directly.
    for (const text of [
      'select * from auth.member where organization_id = $1::uuid',
      'select * from auth."user" where id = $1::uuid',
      'select * from auth.session where tenant_id = $1::uuid',
      'select * from auth.invitation where organization_id = $1::uuid',
      `insert into auth.member (id, organization_id, user_id, created_at)
       values (gen_random_uuid(), $1::uuid, gen_random_uuid(), now())`,
      `update auth.session set expires_at = now() + interval '1 year' where tenant_id = $1::uuid`,
      'delete from auth.member where organization_id = $1::uuid',
    ]) {
      expect((await asClient(text, [b.tenantId])).code, text).toBe(DENIED);
    }
    // Nothing of the forged or changed rows was kept.
    const [kept] = await asMigrator(
      `select (select count(*)::int from auth.session where tenant_id = $1::uuid) as sessions,
              (select count(*)::int from auth.member where organization_id = $1::uuid) as members,
              (select count(*)::int from auth.member
                where organization_id = $1::uuid and role = 'owner') as owners,
              (select count(*)::int from auth.subscription
                where reference_id = $1::uuid) as subscriptions`,
      [b.tenantId],
    );
    expect(kept).toEqual({ sessions: 2, members: 2, owners: 1, subscriptions: 0 });
  });
});
