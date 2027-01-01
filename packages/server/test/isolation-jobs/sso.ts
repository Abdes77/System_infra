// The isolation entry of `sso.domains.recheck` (packages/server/test/isolation-jobs/README.md):
// a schedule runs the job on its queued topic `job.sso.domains.recheck` with an empty payload.
// It reads and changes the verified domains of the run's tenant only, so nothing of B or C is
// read or changed. `prepare` gives A a verified domain whose record was last found 8 days ago and
// is not found now (the injected lookup finds nothing, no live DNS), so the run has its full
// effect: the domain is unverified and A's admins get one email; what the job produced is the fake
// inbox of A's owner, which holds nothing of B or C.
//
// `on.sso.connection.disabled` (T12ES06a): ends the sessions of the event's tenant made through
// single sign-on. `setup` gives the owners of A, B and C one such session each on their own host;
// A's events, those naming B's and C's tenant, connection and owner among them, end A's only: what
// the job produced is every such session of B or C that is gone (their ids, which the case refuses).
//
// `on.sso.domain.verify` and `on.sso.connection.activated` (T12ES09): where the stored policy of
// the event's tenant requires company sign-on, they end the emailed-code sessions of the people of
// its verified domains. `setup` puts A, B and C into that state (a policy that requires it, an
// active connection, the domain of the owners' addresses verified) and gives each owner one
// emailed-code session; A's events, those naming B and C among them, end A's only: what the job
// produced is every such session of B or C that is gone. The state is taken back afterwards.

import type { Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { onTestFinished } from 'vitest';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { setSsoTxtResolverForTests } from '../../src/sso/domains.ts';
import type { JobCaseIds, JobInputs } from './types.ts';

const TOPIC = 'job.sso.domains.recheck';

const platformSql = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** The single sign-on sessions `setup` made: id -> whose. */
let made = new Map<string, { tenantId: string; userId: string }>();

const makeSessions = async (
  { a, b, c }: JobCaseIds,
  methods: string[] = ['sso'],
): Promise<void> => {
  made = new Map(
    [a, b, c].map((t) => [newId(), { tenantId: t.tenantId, userId: t.ownerId }] as const),
  );
  onTestFinished(async () => {
    await platformSql('delete from auth.session where id = any($1::uuid[])', [[...made.keys()]]);
  });
  for (const [id, { tenantId, userId }] of made) {
    await platformSql(
      `insert into auth.session (id, expires_at, token, created_at, updated_at, user_id, tenant_id,
                                 methods)
       values ($1::uuid, now() + interval '1 hour', $2, now(), now(), $3::uuid, $4::uuid,
               $5::text[])`,
      [id, `isolation-sso-${id}`, userId, tenantId, methods],
    );
  }
};

/** The sessions of `made` that are gone. */
const gone = async () => {
  const left = await platformSql('select id::text as id from auth.session where id = any($1)', [
    [...made.keys()],
  ]);
  const ids = new Set(left.map((r) => String(r.id)));
  return [...made].filter(([id]) => !ids.has(id)).map(([, whose]) => whose);
};

/** Runs `statements` (each with `$1` the tenant) as tenant `tenantId`, in one transaction. */
const tenantSql = (tenantId: string, statements: string[]) =>
  withConn('migrator', 'tenant', async (conn) => {
    await conn.query('begin');
    await conn.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    for (const text of statements) await conn.query(text, [tenantId]);
    await conn.query('commit');
  });

/** The name of the connections `requireSso` makes. */
const REQUIRED_NAME = 'isolation-sso-required';

/** `setup` of the two jobs that enforce `sso_required`. */
const requireSso = async (ids: JobCaseIds): Promise<void> => {
  const undo = [
    `delete from tenant.signin_policy where tenant_id = $1::uuid`,
    `delete from tenant.sso_domains where tenant_id = $1::uuid and domain = 'example.test'`,
    `delete from tenant.sso_connections where tenant_id = $1::uuid and name = '${REQUIRED_NAME}'`,
  ];
  for (const { tenantId } of [ids.a, ids.b, ids.c]) {
    onTestFinished(() => tenantSql(tenantId, undo));
    await tenantSql(tenantId, [
      `insert into tenant.signin_policy
         (tenant_id, methods, second_factor, idle_minutes, absolute_hours, sso_required)
       values ($1::uuid, '{email-code,password,passkey,google,microsoft}', 'optional', 43200, 2160,
               true)`,
      `insert into tenant.sso_domains (tenant_id, domain, token, verified_at)
       values ($1::uuid, 'example.test', 'token', now())`,
      `insert into tenant.sso_connections (tenant_id, id, protocol, name, status)
       values ($1::uuid, '${newId()}', 'saml', '${REQUIRED_NAME}', 'active')`,
    ]);
  }
  await makeSessions(ids, ['email-code']);
};

/** The case of a job that enforces `sso_required` on its topic; `payloads` as A's events carry. */
const enforcing = (topic: string, payloads: (ids: JobCaseIds) => { [key: string]: Json }[]) => ({
  setup: requireSso,
  events: (ids: JobCaseIds) => payloads(ids).map((payload) => ({ topic, payload })),
  produced: async ({ a }: JobCaseIds) => {
    const ended = await gone();
    // Control: the job did its work for A.
    if (!ended.some((s) => s.tenantId === a.tenantId)) {
      throw new Error(`on.${topic} left A's own session`);
    }
    return ended;
  },
});

export const jobs: JobInputs = {
  'on.sso.connection.activated': enforcing('sso.connection.activated', ({ a, b, c }) => [
    { connectionId: a.ssoConnectionId },
    { connectionId: b.ssoConnectionId, tenantId: b.tenantId, userId: b.ownerId },
    { connectionId: newId(), tenantId: c.tenantId, userId: c.ownerId },
  ]),
  'on.sso.domain.verify': enforcing('sso.domain.verify', ({ b, c }) => [
    { domains: ['example.test'] },
    { domains: [`corp.${b.subdomain}.example.com`], tenantId: b.tenantId, userId: b.ownerId },
    { domains: ['example.test'], tenantId: c.tenantId, userId: c.ownerId },
  ]),
  'on.sso.connection.disabled': {
    setup: (ids) => makeSessions(ids),
    events: ({ a, b, c }) => [
      { topic: 'sso.connection.disabled', payload: { connectionId: a.ssoConnectionId } },
      {
        topic: 'sso.connection.disabled',
        payload: { connectionId: b.ssoConnectionId, tenantId: b.tenantId, userId: b.ownerId },
      },
      {
        topic: 'sso.connection.disabled',
        payload: { connectionId: newId(), tenantId: c.tenantId, userId: c.ownerId },
      },
    ],
    produced: async ({ a }) => {
      const ended = await gone();
      // Control: the job did its work for A.
      if (!ended.some((s) => s.tenantId === a.tenantId)) {
        throw new Error("on.sso.connection.disabled left A's own session");
      }
      return ended;
    },
  },
  'sso.domains.recheck': {
    prepare: async ({ a }) => {
      setSsoTxtResolverForTests(async () => []);
      await withConn('admin', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
        await c.query(
          `insert into tenant.sso_domains
             (tenant_id, domain, token, verified_at, last_checked_at)
           values ($1::uuid, $2, 'token', now() - interval '30 days', now() - interval '8 days')
           on conflict (tenant_id, domain) do update
             set verified_at = excluded.verified_at, last_checked_at = excluded.last_checked_at`,
          [a.tenantId, `corp.${a.subdomain}.example.com`],
        );
        await c.query('commit');
      });
    },
    events: () => [{ topic: TOPIC, payload: {} }],
    produced: ({ a }) => readFakeInbox(`owner.${a.subdomain}@example.test`),
  },
};
