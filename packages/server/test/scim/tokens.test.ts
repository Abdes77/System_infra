// T12ES11: the bearer tokens of the directory feed (docs/design/part-12.md 2.21, 3.2
// `tenant.scim_tokens`, 4.3; SPEC Q12.59): `signin.scimTokens`, `scimTokenCreate`, `scimTokenRevoke`
// and the two calls of the SCIM server, `findScimToken` and `touchScimToken`
// (`src/scim/tokens.ts`). One `testApp`, two workspaces: `a` holds `signin.scim`, `n` does not.
import { createHash } from 'node:crypto';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { samlTestCredentials } from '../../../../tools/idp-mock/saml.mjs';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { findScimToken, touchScimToken } from '../../src/scim/tokens.ts';
import { saveSsoConnection } from '../../src/sso/connections.ts';
import { ensureMembership, scimTokensActive } from '../../src/sso/membership.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { seedPlan, unique } from '../request-path/support.ts';

const app = testApp();
const SCIM = ['core', 'signin.scim'];
let a: Workspace;
let n: Workspace;

interface Token {
  id: string;
  name: string;
  createdAt: string;
  createdBy: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
}
interface Made {
  id: string;
  name: string;
  token: string;
}
type ErrorBody = {
  code?: string;
  data?: { reason?: string; issues?: { path: string; code: string }[] };
};

const call = <T>(w: Workspace, path: string, input?: unknown, session = w.members.admin.session) =>
  answer<T>(app.as(session, w.host).call(path, input));
const list = async () => (await call<{ tokens: Token[] }>(a, 'signin.scimTokens')).data.tokens;
const create = (name: string) => call<Made>(a, 'signin.scimTokenCreate', { name });
const revoke = (id: string) =>
  call<{ id: string; revokedAt: string }>(a, 'signin.scimTokenRevoke', { id });
/** Creates and expects success. */
async function created(name = 'Entra ID'): Promise<Made> {
  const r = await create(name);
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  return r.data;
}
const issues = (r: { data: unknown }) =>
  ((r.data as ErrorBody).data?.issues ?? []).map((i) => `${i.path}:${i.code}`);

const sql = <T extends Record<string, unknown> = Record<string, unknown>>(
  w: Workspace,
  text: string,
  params: unknown[] = [],
) =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
    const rows = await c.query(text, [w.tenantId, ...params]);
    await c.query('commit');
    return rows as unknown as T[];
  });
const rowsOf = (w: Workspace) =>
  sql(w, 'select * from tenant.scim_tokens where tenant_id = $1::uuid order by id');
const auditOf = (w: Workspace, id: string) =>
  sql<{ action: string; detail: Record<string, unknown> }>(
    w,
    `select action, detail from tenant.audit_log
      where tenant_id = $1::uuid and object_id = $2 order by at, id`,
    [id],
  );
const eventsOf = (w: Workspace, id: string) =>
  sql<{ topic: string; payload: unknown }>(
    w,
    `select topic, payload from tenant.outbox
      where tenant_id = $1::uuid and payload->>'id' = $2 order by created_at, id`,
    [id],
  );
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
/** A token row written past the procedures, for a tenant that may not call them. */
async function insertToken(w: Workspace, token: string): Promise<string> {
  const id = newId();
  await sql(
    w,
    `insert into tenant.scim_tokens (tenant_id, id, name, token_hash)
     values ($1::uuid, $2::uuid, 'old directory', $3)`,
    [id, sha256(token)],
  );
  return id;
}

beforeAll(async () => {
  const [scim, none] = await Promise.all([seedPlan(SCIM), seedPlan(['core'])]);
  [a, n] = await Promise.all([crmWorkspace(scim), crmWorkspace(none)]);
}, 180_000);

beforeEach(async () => {
  await sql(a, 'delete from tenant.scim_tokens where tenant_id = $1::uuid');
});

describe('making and listing', () => {
  it('shows the token once and stores only its hash', async () => {
    const made = await created('  Entra ID ');
    expect(made).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      name: 'Entra ID',
      // 48 random bytes as base64url.
      token: expect.stringMatching(/^[A-Za-z0-9_-]{64}$/),
    });
    const hash = sha256(made.token);
    const [row] = await rowsOf(a);
    expect(row).toMatchObject({
      name: 'Entra ID',
      token_hash: hash,
      created_by: a.members.admin.userId,
      last_used_at: null,
      revoked_at: null,
    });
    expect(JSON.stringify(row)).not.toContain(made.token);

    const tokens = await list();
    expect(tokens).toEqual([
      {
        id: made.id,
        name: 'Entra ID',
        createdAt: expect.any(String),
        createdBy: a.members.admin.userId,
        lastUsedAt: null,
        revokedAt: null,
      },
    ]);
    const audit = await auditOf(a, made.id);
    expect(audit).toEqual([
      { action: 'scim.token.create', detail: { id: made.id, name: 'Entra ID' } },
    ]);
    const events = await eventsOf(a, made.id);
    expect(events).toEqual([{ topic: 'scim.token.create', payload: { id: made.id } }]);
    for (const shown of [tokens, audit, events]) {
      expect(JSON.stringify(shown)).not.toContain(made.token);
      expect(JSON.stringify(shown)).not.toContain(hash);
    }
    expect((await created('second')).token).not.toBe(made.token);
  });

  it('takes a name of 1 to 100 characters', async () => {
    for (const name of ['', '   ', 'x'.repeat(101), 'a\u0000b', 'a\nb']) {
      const r = await create(name);
      expect(r.status, JSON.stringify(name)).toBe(422);
      expect(issues(r), JSON.stringify(name)).toEqual(['name:name']);
    }
    expect(await rowsOf(a)).toEqual([]);
    expect((await create('😀'.repeat(100))).status).toBe(200);
  });

  it('refuses a third active token, also when two are asked for at once', async () => {
    const first = await created('one');
    const both = await Promise.all([create('two'), create('three')]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 422]);
    const refused = both.find((r) => r.status === 422);
    expect(refused && issues(refused)).toEqual(['name:too_many_tokens']);
    expect(await rowsOf(a)).toHaveLength(2);
    // A revoked one frees its place.
    expect((await revoke(first.id)).status).toBe(200);
    expect((await create('four')).status).toBe(200);
    expect((await create('five')).status).toBe(422);
    expect((await list()).filter((t) => !t.revokedAt)).toHaveLength(2);
  });
});

describe('revoking', () => {
  it('is for good: a second call answers the first time and writes nothing', async () => {
    const made = await created();
    const first = await revoke(made.id);
    expect(first.status).toBe(200);
    expect(first.data).toEqual({ id: made.id, revokedAt: expect.any(String) });
    const again = await revoke(made.id.toUpperCase());
    expect(again.data).toEqual(first.data);
    expect((await list()).map((t) => t.revokedAt)).toEqual([first.data.revokedAt]);
    expect((await auditOf(a, made.id)).map((r) => r.action)).toEqual([
      'scim.token.create',
      'scim.token.revoke',
    ]);
    expect((await auditOf(a, made.id))[1]?.detail).toEqual({ id: made.id, name: made.name });
    expect(await findScimToken(a.tenantId, made.token)).toBeNull();
  });

  it("is NOT_FOUND for an unknown id and for another tenant's token, which stays", async () => {
    const other = await insertToken(n, `other-${unique('token')}`);
    const before = await rowsOf(n);
    for (const id of [other, newId(), 'no id']) {
      expect((await revoke(id)).status, id).toBe(404);
    }
    expect(await rowsOf(n)).toEqual(before);
    expect(await auditOf(a, other)).toEqual([]);
  });
});

describe('the calls of the SCIM server', () => {
  it('finds a token inside its own tenant only', async () => {
    const made = await created();
    const theirs = `theirs-${unique('token')}`;
    const theirId = await insertToken(n, theirs);
    expect(await findScimToken(a.tenantId, made.token)).toEqual({ id: made.id });
    expect(await findScimToken(n.tenantId, theirs)).toEqual({ id: theirId });
    expect(await findScimToken(n.tenantId, made.token)).toBeNull();
    expect(await findScimToken(a.tenantId, theirs)).toBeNull();
    for (const wrong of ['', sha256(made.token), made.token.slice(0, -1), `${made.token} `]) {
      expect(await findScimToken(a.tenantId, wrong), JSON.stringify(wrong)).toBeNull();
    }
    await sql(n, 'delete from tenant.scim_tokens where tenant_id = $1::uuid');
  });

  it('notes the use at most once in 60 seconds', async () => {
    const made = await created();
    const db = getTenantDb(a.tenantId);
    const lastUsed = async () => (await list())[0]?.lastUsedAt;
    const uses = async () =>
      (await auditOf(a, made.id)).filter((r) => r.action === 'scim.token.use');
    const start = Date.parse('2026-12-01T10:00:00.000Z');
    const at = (seconds: number) => new Date(start + seconds * 1000);

    // Two requests at once: one writes.
    await Promise.all([touchScimToken(db, made.id, at(0)), touchScimToken(db, made.id, at(0))]);
    expect(await lastUsed()).toBe(at(0).toISOString());
    expect(await uses()).toEqual([
      { action: 'scim.token.use', detail: { id: made.id, via: `scim:${made.id}` } },
    ]);
    for (const seconds of [1, 59, 60]) await touchScimToken(db, made.id, at(seconds));
    expect(await lastUsed()).toBe(at(0).toISOString());
    expect(await uses()).toHaveLength(1);
    await touchScimToken(db, made.id, at(61));
    expect(await lastUsed()).toBe(at(61).toISOString());
    expect(await uses()).toHaveLength(2);
    // A revoked token is used no more.
    await revoke(made.id);
    await touchScimToken(db, made.id, at(600));
    expect(await lastUsed()).toBe(at(61).toISOString());
    expect(await uses()).toHaveLength(2);
  });
});

describe('who decides the members', () => {
  it('the directory does while a token is active: JIT adds nobody until both are revoked', async () => {
    const connection = await saveSsoConnection(
      a.db,
      { userId: null, staffId: null, requestId: 'scim-tokens-test' },
      {
        protocol: 'saml',
        name: 'Acme SAML',
        status: 'active',
        saml: {
          entityId: `urn:${unique('idp')}`,
          ssoUrl: 'https://idp.test/saml',
          certificates: [samlTestCredentials().certificate],
        },
      },
      (ids) => [...ids],
    );
    const person = await findOrCreateUser(`${unique('jit')}@example.test`);
    const join = () => ensureMembership(a.tenantId, person, connection);
    const first = await created('one');
    const second = await created('two');
    expect(await scimTokensActive(a.db, SCIM)).toBe(true);
    await expect(join()).rejects.toMatchObject({ code: 'sso_not_member' });
    await revoke(first.id);
    expect(await scimTokensActive(a.db, SCIM)).toBe(true);
    await expect(join()).rejects.toMatchObject({ code: 'sso_not_member' });
    await revoke(second.id);
    expect(await scimTokensActive(a.db, SCIM)).toBe(false);
    expect(await join()).toEqual({ added: true });
  });

  it('tokens of a tenant without signin.scim count for nothing', async () => {
    await insertToken(n, `left-${unique('token')}`);
    expect(await scimTokensActive(n.db, ['core'])).toBe(false);
    expect(await scimTokensActive(n.db, SCIM)).toBe(true);
  });
});

describe('who may use the procedures', () => {
  const calls = (id: string): [string, unknown][] => [
    ['signin.scimTokens', undefined],
    ['signin.scimTokenCreate', { name: 'x' }],
    ['signin.scimTokenRevoke', { id }],
  ];

  it('needs the feature signin.scim and the grant manageMembers', async () => {
    const made = await created();
    const theirs = await insertToken(n, `n-${unique('token')}`);
    const before = [await rowsOf(a), await rowsOf(n)];
    for (const [path, input] of calls(theirs)) {
      expect((await call(n, path, input)).status, path).toBe(404);
    }
    for (const [path, input] of calls(made.id)) {
      expect((await call(a, path, input, a.members.viewer.session)).status, path).toBe(403);
    }
    expect([await rowsOf(a), await rowsOf(n)]).toEqual(before);
  });

  it('the writes need a sign-in no older than 15 minutes, the list does not', async () => {
    const made = await created();
    const old = await signInAs(a.members.admin.email, a.host);
    const token = decodeURIComponent(/session_token=([^;]+)/.exec(old.cookie)?.[1] ?? '');
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update auth.session set authenticated_at = now() - interval '2 hours',
                                 created_at = now() - interval '2 hours' where token = $1`,
        [token.split('.')[0]],
      ),
    );
    const before = await rowsOf(a);
    for (const [path, input] of calls(made.id)) {
      const r = await call<ErrorBody>(a, path, input, old);
      if (path === 'signin.scimTokens') expect(r.status).toBe(200);
      else {
        expect(r.status, path).toBe(403);
        expect(r.data).toMatchObject({ code: 'SIGNIN_REQUIRED', data: { reason: 'fresh' } });
      }
    }
    expect(await rowsOf(a)).toEqual(before);
  });

  it('a support session makes no token, and may list and revoke', async () => {
    const made = await created();
    const staffId = newId();
    const support = await signInAs(a.members.admin.email, a.host);
    const token = decodeURIComponent(/session_token=([^;]+)/.exec(support.cookie)?.[1] ?? '');
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update auth.session set support_staff_id = $2::uuid, methods = '{support}'
          where token = $1`,
        [token.split('.')[0], staffId],
      ),
    );
    const refused = await call<ErrorBody>(a, 'signin.scimTokenCreate', { name: 'x' }, support);
    expect(refused.status).toBe(403);
    expect(refused.data).toMatchObject({ code: 'FORBIDDEN' });
    expect(await rowsOf(a)).toHaveLength(1);
    expect((await call(a, 'signin.scimTokens', undefined, support)).status).toBe(200);
    expect((await call(a, 'signin.scimTokenRevoke', { id: made.id }, support)).status).toBe(200);
    const [audit] = await sql(
      a,
      `select actor_staff_id::text as staff from tenant.audit_log
        where tenant_id = $1::uuid and object_id = $2 and action = 'scim.token.revoke'`,
      [made.id],
    );
    expect(audit).toEqual({ staff: staffId });
  });
});
