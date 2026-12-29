// T12ES07a: who a single sign-on is (docs/design/part-12.md 2.17; `src/sso/identity.ts`), called
// directly, without a protocol: the five rules, the link code and `findOrCreatePerson`. One tenant
// with a verified domain and SAML connections stored through `saveSsoConnection`.
import { createHash } from 'node:crypto';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, type TestTenant, withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { samlTestCredentials } from '../../../../tools/idp-mock/saml.mjs';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { type SsoConnection, saveSsoConnection } from '../../src/sso/connections.ts';
import {
  confirmLink,
  findOrCreatePerson,
  type IdentityClaims,
  resolveIdentity,
} from '../../src/sso/identity.ts';
import { sql, unique } from '../auth/support.ts';

const actor = { userId: null, staffId: null, requestId: 'sso-identity-test' };
const DOMAIN = `${unique('corp')}.test`;
const OTHER = `${unique('other')}.test`;
let tenant: TestTenant;
let db: TenantDb;
let connection: SsoConnection;

const rows = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('admin', tenant.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    const found = await c.query(text, params);
    await c.query('commit');
    return found as unknown as T[];
  });

/** An active connection of the tenant. */
const connect = (): Promise<SsoConnection> =>
  saveSsoConnection(
    db,
    actor,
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
const change = (
  c: SsoConnection,
  over: { status?: 'disabled'; name?: string; entityId?: string },
) =>
  saveSsoConnection(
    db,
    actor,
    {
      id: c.id,
      version: c.version,
      protocol: 'saml',
      name: over.name ?? c.name,
      status: over.status ?? c.status,
      ...(over.entityId && c.saml ? { saml: { ...c.saml, entityId: over.entityId } } : {}),
    },
    (ids) => [...ids],
  );

const address = (name: string, domain = DOMAIN) => `${unique(name)}@${domain}`;
const claims = (over: Partial<IdentityClaims> = {}): IdentityClaims => ({
  subject: unique('sub'),
  email: address('new'),
  emailProven: true,
  ...over,
});
const resolve = (c: IdentityClaims, from = connection) =>
  resolveIdentity(db, tenant.tenantId, from, c);
const confirm = (linkId: string, code: string) => confirmLink(db, tenant.tenantId, linkId, code);
const refused = (code: string) => expect.objectContaining({ name: 'SsoRefused', code });

const userRow = async (userId: string) => {
  const [user] = await sql('select to_jsonb(u) as u from auth."user" u where id = $1::uuid', [
    userId,
  ]);
  return (user as { u: Record<string, unknown> } | undefined)?.u;
};
const personCount = async (email: string) =>
  Number((await sql('select count(*) as n from auth."user" where email = $1', [email]))[0]?.n);
const identities = (subject: string) =>
  rows<{ connection_id: string; user_id: string; email: string; seen: boolean }>(
    `select connection_id::text, user_id::text, email, last_sign_in_at is not null as seen
       from tenant.sso_identities where tenant_id = $1::uuid and subject = $2`,
    [tenant.tenantId, subject],
  );
const linkRows = (linkId: string) =>
  rows<{ attempts: number; code_hash: string; seconds: number }>(
    `select attempts, code_hash, extract(epoch from expires_at - now())::int as seconds
       from tenant.sso_link_codes where tenant_id = $1::uuid and id = $2::uuid`,
    [tenant.tenantId, linkId],
  );

/** An existing person whose address a new subject claims: the pending link and the mailed code. */
async function pending(from = connection) {
  const email = address('known');
  const userId = await findOrCreateUser(email);
  const subject = unique('sub');
  const { linkId, code } = await codeFor(claims({ subject, email }), from);
  return { email, userId, subject, linkId, code };
}
async function codeFor(c: IdentityClaims, from = connection) {
  const found = await resolve(c, from);
  if (found.kind !== 'confirm') throw new Error(`expected a confirmation, got ${found.kind}`);
  await afterAnswerDone();
  const mail = (await readFakeInbox(c.email.toLowerCase())).at(-1);
  const code = mail?.subject.match(/\d{6}/)?.[0];
  if (!mail || !code) throw new Error('no code was mailed');
  return { linkId: found.linkId, code, mail };
}
const wrongOf = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

beforeAll(async () => {
  tenant = await createTestTenant();
  db = getTenantDb(tenant.tenantId);
  await rows(
    `insert into tenant.sso_domains (tenant_id, domain, token, verified_at)
     values ($1::uuid, $2, 'token', now()), ($1::uuid, $3, 'token', null)`,
    [tenant.tenantId, DOMAIN, OTHER],
  );
  connection = await connect();
});

describe('rule 1: only an address of a verified domain', () => {
  it('refuses another domain and an unverified one; nobody is made', async () => {
    for (const email of [address('x', 'elsewhere.test'), address('x', OTHER), 'nobody']) {
      await expect(resolve(claims({ email }))).rejects.toEqual(refused('sso_domain_not_verified'));
      expect(await personCount(email)).toBe(0);
    }
  });

  it('reads the domain after the last @, in any letter case', async () => {
    const two = `someone@${DOMAIN}@elsewhere.test`;
    await expect(resolve(claims({ email: two }))).rejects.toEqual(
      refused('sso_domain_not_verified'),
    );
    // The last part is verified, but this is not one address: no person and no mail for it.
    const inner = `${unique('x')}@elsewhere.test@${DOMAIN}`;
    await expect(resolve(claims({ email: inner }))).rejects.toEqual(refused('sso_claims_invalid'));
    expect(await personCount(inner)).toBe(0);
    const upper = address('Upper', DOMAIN.toUpperCase());
    expect((await resolve(claims({ email: upper }))).kind).toBe('user');
    expect(await personCount(upper.toLowerCase())).toBe(1);
  });

  it('refuses a sign-in without a usable subject', async () => {
    for (const subject of ['', '  ', 'a\u0000b', 'x'.repeat(1025)]) {
      await expect(resolve(claims({ subject }))).rejects.toEqual(refused('sso_claims_invalid'));
    }
  });

  it('refuses the database of another tenant', async () => {
    await expect(resolveIdentity(db, newId(), connection, claims())).rejects.toThrow(TypeError);
    await expect(confirmLink(db, newId(), newId(), '000000')).rejects.toThrow(TypeError);
  });
});

describe('rules 2, 4 and 5: the identity and the new person', () => {
  it('a new address makes a verified person; then the subject finds them, not the address', async () => {
    const first = claims({ name: 'Ada\r\nLovelace' });
    const made = await resolve(first);
    if (made.kind !== 'user') throw new Error('expected a person');
    const before = await userRow(made.userId);
    expect(before).toMatchObject({
      email: first.email,
      email_verified: true,
      name: 'Ada Lovelace',
    });
    expect(await identities(first.subject)).toEqual([
      { connection_id: connection.id, user_id: made.userId, email: first.email, seen: true },
    ]);

    // The provider now sends another address: one that belongs to somebody else, even.
    const other = address('other-person');
    await findOrCreateUser(other);
    expect(
      await resolve(claims({ subject: first.subject, email: other, name: 'Changed' })),
    ).toEqual(made);
    expect(await identities(first.subject)).toEqual([
      { connection_id: connection.id, user_id: made.userId, email: other, seen: true },
    ]);
    expect(await userRow(made.userId)).toEqual(before);
  });

  it('the same subject at another connection is another identity', async () => {
    const first = claims();
    await resolve(first);
    const second = await connect();
    // Same subject and address at the second connection: the person exists, so a code is asked for.
    expect((await resolve(first, second)).kind).toBe('confirm');
  });
});

describe('an address the identity provider does not prove', () => {
  const unproved = (over: Partial<IdentityClaims> = {}) => claims({ emailProven: false, ...over });

  it('an unproved address makes no person', async () => {
    const who = unproved();
    await expect(resolve(who)).rejects.toEqual(refused('sso_email_unproven'));
    expect(await personCount(who.email)).toBe(0);
    expect(await identities(who.subject)).toEqual([]);
  });

  it('an unproved address of an existing person gets a code, which links them', async () => {
    const email = address('known');
    const userId = await findOrCreateUser(email);
    const who = unproved({ email });
    const { linkId, code } = await codeFor(who);
    expect((await confirm(linkId, code)).userId).toBe(userId);
    // From then on the subject is known, whatever the provider says of the address.
    expect(await resolve(who)).toEqual({ kind: 'user', userId });
  });
});

describe('the connection the sign-in began with', () => {
  it('a sign-in that began before the connection was changed or switched off writes nothing', async () => {
    const c = await connect();
    const known = claims();
    await resolve(known, c);
    const next = await change(c, { entityId: 'urn:another-provider' });
    expect(await identities(known.subject)).toEqual([]);
    const fresh = claims();
    for (const one of [known, fresh]) {
      await expect(resolve(one, c)).rejects.toEqual(refused('sso_connection_changed'));
    }
    const off = await change(next, { status: 'disabled' });
    await expect(resolve(fresh, off)).rejects.toEqual(refused('sso_connection_changed'));
    expect(await identities(fresh.subject)).toEqual([]);
    expect(await personCount(fresh.email)).toBe(0);
  });

  it('a change that commits while the sign-in is writing refuses it', async () => {
    const c = await connect();
    const known = claims();
    await resolve(known, c);
    const person = address('racing');
    await findOrCreateUser(person);
    const attempts = [known, claims({ email: person }), claims()];
    for (const [i, attempt] of attempts.entries()) {
      let answered: Promise<unknown> = Promise.resolve();
      await withConn('admin', tenant.target, async (conn) => {
        await conn.query('begin');
        await conn.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
        await conn.query(
          `update tenant.sso_connections set version = version + 1
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tenant.tenantId, c.id],
        );
        const running = resolve(attempt, { ...c, version: c.version + i });
        answered = expect(running).rejects.toEqual(refused('sso_connection_changed'));
        // It has read the connection as it was, and now waits for the row this transaction holds.
        await expect
          .poll(async () => {
            const [waiting] = await conn.query(
              'select count(*)::int as n from pg_stat_activity where pg_backend_pid() = any(pg_blocking_pids(pid))',
            );
            return (waiting as { n: number }).n;
          })
          .toBeGreaterThan(0);
        await conn.query('commit');
      });
      await answered;
    }
    expect(await identities(attempts[1]?.subject ?? '')).toEqual([]);
    expect(await identities(attempts[2]?.subject ?? '')).toEqual([]);
    const [left] = await rows<{ n: number }>(
      `select count(*)::int as n from tenant.sso_link_codes
        where tenant_id = $1::uuid and connection_id = $2::uuid`,
      [tenant.tenantId, c.id],
    );
    expect(left?.n).toBe(0);
  });
});

describe('rule 3: the link code', () => {
  it('an existing person is linked only by the mailed code, which works once', async () => {
    const p = await pending();
    const before = await userRow(p.userId);
    expect(await identities(p.subject)).toEqual([]);
    const [stored] = await linkRows(p.linkId);
    expect(stored?.attempts).toBe(0);
    expect(stored?.code_hash).toBe(
      createHash('sha256').update(`${p.linkId}:${p.code}`).digest('hex'),
    );
    expect(stored?.seconds).toBeGreaterThan(9 * 60);
    expect(stored?.seconds).toBeLessThanOrEqual(10 * 60);

    const done = await confirm(p.linkId, p.code);
    expect(done.userId).toBe(p.userId);
    expect(done.connection).toEqual(connection);
    expect(await identities(p.subject)).toEqual([
      { connection_id: connection.id, user_id: p.userId, email: p.email, seen: true },
    ]);
    expect(await linkRows(p.linkId)).toEqual([]);
    await expect(confirm(p.linkId, p.code)).rejects.toEqual(refused('sso_code_invalid'));
    // From now on the subject alone is enough, and the person is as they were.
    expect(await resolve(claims({ subject: p.subject, email: p.email, name: 'New name' }))).toEqual(
      {
        kind: 'user',
        userId: p.userId,
      },
    );
    expect(await userRow(p.userId)).toEqual(before);
  });

  it('the mail names the workspace; neither the audit log nor the events hold the code', async () => {
    const p = await pending();
    await afterAnswerDone();
    const mail = (await readFakeInbox(p.email)).at(-1);
    expect(mail?.text).toContain(`Test ${tenant.subdomain}`);
    const [found] = await rows<{ n: number }>(
      `select (select count(*) from tenant.audit_log a
                where a.tenant_id = $1::uuid and a::text like $2)::int
            + (select count(*) from tenant.outbox o
                where o.tenant_id = $1::uuid and o.payload::text like $2)::int as n`,
      [tenant.tenantId, `%"${p.code}"%`],
    );
    expect(found?.n).toBe(0);
  });

  it('five wrong tries use the code up: the right one is refused then', async () => {
    const p = await pending();
    for (let i = 1; i <= 5; i++) {
      expect((await linkRows(p.linkId))[0]?.attempts).toBe(i - 1);
      await expect(confirm(p.linkId, wrongOf(p.code))).rejects.toEqual(refused('sso_code_invalid'));
    }
    expect(await linkRows(p.linkId)).toEqual([]);
    await expect(confirm(p.linkId, p.code)).rejects.toEqual(refused('sso_code_invalid'));
    expect(await identities(p.subject)).toEqual([]);
  });

  it('the fifth try may be the right one', async () => {
    const p = await pending();
    for (let i = 0; i < 4; i++) await confirm(p.linkId, wrongOf(p.code)).catch(() => {});
    expect((await confirm(p.linkId, p.code)).userId).toBe(p.userId);
  });

  it('parallel tries are counted one by one: exactly five are judged', async () => {
    const p = await pending();
    const tries = await Promise.allSettled(
      Array.from({ length: 9 }, () => confirm(p.linkId, wrongOf(p.code))),
    );
    for (const t of tries) {
      expect(t).toMatchObject({ status: 'rejected', reason: refused('sso_code_invalid') });
    }
    const [judged] = await rows<{ n: number }>(
      `select count(*)::int as n from tenant.audit_log
        where tenant_id = $1::uuid and object_id = $2 and detail->>'outcome' = 'wrong'`,
      [tenant.tenantId, p.linkId],
    );
    expect(judged?.n).toBe(5);
    await expect(confirm(p.linkId, p.code)).rejects.toEqual(refused('sso_code_invalid'));
  });

  it('a code whose five tries are counted is not judged again, also while its row is there', async () => {
    const p = await pending();
    await rows(
      `update tenant.sso_link_codes set attempts = 5 where tenant_id = $1::uuid and id = $2::uuid`,
      [tenant.tenantId, p.linkId],
    );
    await expect(confirm(p.linkId, p.code)).rejects.toEqual(refused('sso_code_invalid'));
    expect(await linkRows(p.linkId)).toEqual([]);
    expect(await identities(p.subject)).toEqual([]);
  });

  it('an expired code is refused and deleted', async () => {
    const p = await pending();
    await rows(
      `update tenant.sso_link_codes set expires_at = now() - interval '1 second'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tenant.tenantId, p.linkId],
    );
    await expect(confirm(p.linkId, p.code)).rejects.toEqual(refused('sso_code_invalid'));
    expect(await linkRows(p.linkId)).toEqual([]);
    expect(await identities(p.subject)).toEqual([]);
  });

  it("another subject's or another connection's code is refused, and so is an unknown link", async () => {
    const mine = await pending();
    const theirs = await pending();
    const elsewhere = await pending(await connect());
    for (const code of [theirs.code, elsewhere.code]) {
      if (code === mine.code) continue;
      await expect(confirm(mine.linkId, code)).rejects.toEqual(refused('sso_code_invalid'));
    }
    for (const linkId of [newId(), 'no-link', '']) {
      await expect(confirm(linkId, mine.code)).rejects.toEqual(refused('sso_code_invalid'));
    }
    expect(await identities(mine.subject)).toEqual([]);
  });

  it('a new code replaces the one before it for the same subject', async () => {
    const p = await pending();
    const again = await codeFor(claims({ subject: p.subject, email: p.email }));
    await expect(confirm(p.linkId, p.code)).rejects.toEqual(refused('sso_code_invalid'));
    expect((await confirm(again.linkId, again.code)).userId).toBe(p.userId);
  });

  it('a code never moves a subject that is linked to somebody else by now', async () => {
    const p = await pending();
    const owner = newId();
    await rows(
      `insert into tenant.sso_identities (tenant_id, connection_id, subject, user_id, email)
       values ($1::uuid, $2::uuid, $3, $4::uuid, 'owner@example.test')`,
      [tenant.tenantId, connection.id, p.subject, owner],
    );
    await expect(confirm(p.linkId, p.code)).rejects.toEqual(refused('sso_code_invalid'));
    expect((await identities(p.subject))[0]?.user_id).toBe(owner);
  });

  it('no code is taken once the connection is off or the domain unverified', async () => {
    const c = await connect();
    const p = await pending(c);
    // A new name leaves the subjects who they are: the code still works, as the connection is now.
    const q = await pending(c);
    const renamed = await change(c, { name: 'Renamed' });
    expect((await confirm(q.linkId, q.code)).connection).toEqual(renamed);

    const verified = (at: string) =>
      rows(
        `update tenant.sso_domains set verified_at = ${at} where tenant_id = $1::uuid and domain = $2`,
        [tenant.tenantId, DOMAIN],
      );
    await verified('null');
    try {
      await expect(confirm(p.linkId, p.code)).rejects.toEqual(refused('sso_domain_not_verified'));
    } finally {
      await verified('now()');
    }
    await change(renamed, { status: 'disabled' });
    await expect(confirm(p.linkId, p.code)).rejects.toEqual(refused('sso_connection_changed'));
    expect(await identities(p.subject)).toEqual([]);
  });

  it('an address gets at most five codes an hour', async () => {
    const p = await pending();
    for (let i = 0; i < 4; i++) await codeFor(claims({ email: p.email }));
    await expect(resolve(claims({ email: p.email }))).rejects.toEqual(refused('sso_code_limit'));
    await afterAnswerDone();
    expect(await readFakeInbox(p.email)).toHaveLength(5);
  });

  it('one answer posted again and again, also at the same moment, costs one of the five', async () => {
    const email = address('replayed');
    await findOrCreateUser(email);
    const once = () =>
      claims({
        email,
        assertion: { id: unique('assertion'), notOnOrAfter: new Date(Date.now() + 60_000) },
      });
    const first = once();
    const both = await Promise.allSettled([resolve(first), resolve(first)]);
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    for (let i = 0; i < 4; i++) {
      await expect(resolve(first)).rejects.toEqual(refused('saml_replayed'));
    }
    for (let i = 0; i < 4; i++) expect((await resolve(once())).kind).toBe('confirm');
    // The sixth is refused, and its answer is not used up: the refusal took everything back.
    const sixth = once();
    for (let i = 0; i < 2; i++) {
      await expect(resolve(sixth)).rejects.toEqual(refused('sso_code_limit'));
    }
    await afterAnswerDone();
    expect(await readFakeInbox(email.toLowerCase())).toHaveLength(5);
  });
});

describe('findOrCreatePerson', () => {
  it('makes a person with a verified address, once', async () => {
    const email = address('Person');
    const made = await findOrCreatePerson({ email, name: 'Pat' });
    expect(made.created).toBe(true);
    expect(await userRow(made.userId)).toMatchObject({
      email: email.toLowerCase(),
      email_verified: true,
      name: 'Pat',
    });
    const again = await findOrCreatePerson({ email: ` ${email.toUpperCase()} `, name: 'Other' });
    expect(again).toEqual({ userId: made.userId, created: false });
  });

  it('never changes a person it finds: an unverified one stays unverified', async () => {
    const email = address('unverified');
    const userId = await findOrCreateUser(email);
    const before = await userRow(userId);
    expect(before).toMatchObject({ email_verified: false, name: '' });
    expect(await findOrCreatePerson({ email, name: 'A name' })).toEqual({ userId, created: false });
    expect(await userRow(userId)).toEqual(before);
  });

  it('parallel calls for one address make one person', async () => {
    const email = address('parallel');
    const all = await Promise.all(Array.from({ length: 4 }, () => findOrCreatePerson({ email })));
    expect(new Set(all.map((p) => p.userId)).size).toBe(1);
    expect(all.filter((p) => p.created)).toHaveLength(1);
  });
});
