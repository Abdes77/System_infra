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

const makeSessions = async ({ a, b, c }: JobCaseIds): Promise<void> => {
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
               array['sso'])`,
      [id, `isolation-sso-${id}`, userId, tenantId],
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

export const jobs: JobInputs = {
  'on.sso.connection.disabled': {
    setup: makeSessions,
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
