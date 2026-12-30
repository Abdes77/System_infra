// A tenant restore ends every public link of the portal (finding T20D-F5; docs/DECISIONS.md, "The
// public links end with a restore"). The links themselves are never rewound (`keep`), while what
// a link is judged by goes back: the roles of its creator among it. So a link that was suspended,
// because its creator was demoted or is no member any more, would open again. One capture (tag
// `admin-restore-links`); four tenants: A is previewed and restored, B holds the same links and is
// never touched, C's restore is cut off and resumed, D has no link that could end.
import { getTenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { unsafeDbEnv, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { seedTenant } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect } from '../../../db/src/migrate.ts';
import { readPortalLink } from '../../../server/src/portal/link.ts';
import { newPortalToken, portalTokenHash } from '../../../server/src/portal/session.ts';
import {
  type AdvanceOptions,
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  reportTotals,
  requestRun,
} from '../../src/restore/engine.ts';
import { openLinks, revokeOpenLinks } from '../../src/restore/links.ts';
import { registerRestoreReplay } from '../../src/restore/replay.ts';
import {
  backdateTenant,
  RESTORE_TEST_PLAN,
  type RestoreStaff,
  restoreKit,
  restoreStaffOwner,
} from './support.ts';
import { appliedEntries, onTenant } from './swap-support.ts';

const kit = restoreKit('admin-restore-links');
const HOOK_MS = 120_000;
const CASE_MS = 120_000;
/** A member role; what it allows plays no part here. */
const ROLE = newId();

interface Link {
  id: string;
  token: string;
}
interface World {
  tenantId: string;
  subdomain: string;
  /** Holds the role now as at the restore point. */
  stays: string;
  /** Held the role at the point and lost it since. */
  demoted: string;
  /** A member with the role at the point; since then neither, and the link was left open. */
  removed: string;
  links: Record<'stays' | 'demoted' | 'removed' | 'revoked' | 'expired', Link>;
}

let staff: RestoreStaff;
let a: World;
let b: World;
let c: World;
let d: World;
let at: Date;

async function link(tenantId: string, createdBy: string, sql: { ends?: string; ended?: string }) {
  const made: Link = { id: newId(), token: newPortalToken() };
  await onTenant(tenantId, (q) =>
    q(
      `insert into tenant.portal_links
         (tenant_id, id, token_hash, record_type_id, record_id, role_id, page_id, param_name,
          expires_at, revoked_at, created_by)
       values ($1::uuid, $2::uuid, $3, $4::uuid, $4::uuid, $4::uuid, $4::uuid, 'id',
               ${sql.ends ?? "now() + interval '1 day'"}, ${sql.ended ?? 'null'}, $5::uuid)`,
      [tenantId, made.id, portalTokenHash(made.token), newId(), createdBy],
    ),
  );
  return made;
}

/** A tenant at the restore point: three members with the role, the portal on, five links. */
async function seedWorld(label: string): Promise<World> {
  const subdomain = `rst${label}${newId().replaceAll('-', '').slice(-10)}`;
  const mails = ['owner', 'stays', 'demoted', 'removed'].map((n) => `${n}.${subdomain}@links.test`);
  const tenant = await seedTenant({ subdomain, plan: RESTORE_TEST_PLAN, users: mails });
  await backdateTenant(tenant.tenantId);
  const [, stays, demoted, removed] = mails.map((mail) => tenant.users[mail] as string) as [
    string,
    string,
    string,
    string,
  ];
  await onTenant(tenant.tenantId, async (q) => {
    await q(
      `insert into tenant.user_roles (tenant_id, user_id, role_id)
       select $1::uuid, u, $3::uuid from unnest($2::uuid[]) u`,
      [tenant.tenantId, [stays, demoted, removed], ROLE],
    );
    await q(
      `insert into tenant.portal_settings (tenant_id, enabled) values ($1::uuid, true)
       on conflict (tenant_id) do update set enabled = true`,
      [tenant.tenantId],
    );
  });
  const ofTenant = (user: string, sql = {}) => link(tenant.tenantId, user, sql);
  return {
    tenantId: tenant.tenantId,
    subdomain,
    stays,
    demoted,
    removed,
    links: {
      stays: await ofTenant(stays),
      demoted: await ofTenant(demoted),
      removed: await ofTenant(removed),
      revoked: await ofTenant(stays, { ended: "now() - interval '1 hour'" }),
      expired: await ofTenant(stays, { ends: "now() - interval '1 minute'" }),
    },
  };
}

/** Since the restore point: one creator lost the role, one is no member any more. */
async function change(w: World): Promise<void> {
  await onTenant(w.tenantId, (q) =>
    q('delete from tenant.user_roles where tenant_id = $1::uuid and user_id = any($2::uuid[])', [
      w.tenantId,
      [w.demoted, w.removed],
    ]),
  );
  await withConn('migrator', 'platform', (conn) =>
    conn.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
      w.tenantId,
      w.removed,
    ]),
  );
}

/** Every link of the tenant as it is stored, with what says that nothing wrote it. */
const rowsOf = (w: World) =>
  onTenant(w.tenantId, (q) =>
    q(
      `select l.id::text as id, l.revoked_at, l.xmin::text as x from tenant.portal_links l
        where l.tenant_id = $1::uuid order by l.id`,
      [w.tenantId],
    ),
  );
const rowOf = async (w: World, { id }: Link) => (await rowsOf(w)).find((r) => r.id === id);
/** What a request with the link's token finds: the roles its creator holds, null when it is over. */
const opens = async (w: World, { token }: Link) =>
  (await readPortalLink(getTenantDb(w.tenantId), token))?.creatorRoleIds ?? null;
/** The audit rows of links that ended, and who did it. */
const endings = (w: World) =>
  onTenant(w.tenantId, (q) =>
    q(
      `select object_kind as kind, object_id as id, actor_staff_id::text as staff, detail
         from tenant.audit_log where tenant_id = $1::uuid and action = 'portal.link.revoke'`,
      [w.tenantId],
    ),
  );

let ahead = 0;
const engine = (budgetMs: number): AdvanceOptions => {
  ahead += 61_000;
  const offset = ahead;
  return {
    leaseOwner: newId(),
    now: () => new Date(Date.now() + offset),
    source: kit.source,
    objectStore: null,
    budgetMs,
  };
};
const read = async (runId: string) => (await loadRestoreRun(runId)) as RestoreRun;
async function runToEnd(runId: string): Promise<RestoreRun> {
  for (let i = 0; i < 20; i++) {
    const res = await advanceRun(runId, engine(20_000));
    if (res.done || res.state === 'needs_command') break;
  }
  return read(runId);
}
async function preview(w: World): Promise<RestoreRun> {
  const { runId } = await requestRun(
    { tenantId: w.tenantId, at: at.toISOString(), reason: 'links restore test' },
    staff.actor(),
    { source: kit.source },
  );
  const run = await runToEnd(runId);
  expect([run.state, run.errorCode]).toEqual(['done', null]);
  return run;
}
const start = async (w: World, dry: RestoreRun) =>
  (
    await requestRun(
      { previewRunId: dry.id, confirmSubdomain: w.subdomain, confirmAccessChanges: true },
      staff.actor(),
      { source: kit.source },
    )
  ).runId;

beforeAll(async () => {
  await kit.cleanUp();
  staff = await restoreStaffOwner();
  [a, b, c, d] = await Promise.all([
    seedWorld('la'),
    seedWorld('lb'),
    seedWorld('lc'),
    seedWorld('ld'),
  ]);
  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  await kit.capture(takenAt);
  await Promise.all([change(a), change(b), change(c), change(d)]);
  // D: nothing is left that could end.
  await onTenant(d.tenantId, (q) =>
    q(
      `update tenant.portal_links set revoked_at = now()
        where tenant_id = $1::uuid and revoked_at is null and expires_at > now()`,
      [d.tenantId],
    ),
  );
}, HOOK_MS);

afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('the statements that count and end links', () => {
  it('name the tenant themselves: a role no policy binds touches no other tenant', async () => {
    // The first tenant database listed is `main`, where these tenants live.
    const [, url] = Object.entries(unsafeDbEnv('superuser')).find(([name]) =>
      name.startsWith('CLIENT_TENANT_'),
    ) as [string, string];
    const sql = connect(url);
    class Undo extends Error {}
    const query = (tx: { unsafe: typeof sql.unsafe }) =>
      (async (text, params) => [
        ...(await tx.unsafe(text, (params ?? []) as string[])),
      ]) as TenantWriteTx['query'];
    try {
      await sql
        .begin(async (tx) => {
          const q = query(tx);
          const openOf = async (w: World) => {
            const [row] = await q(
              `select count(*)::int as n from tenant.portal_links
                where tenant_id = $1::uuid and revoked_at is null`,
              [w.tenantId],
            );
            return row?.n;
          };
          // Unbound: it sees both tenants without a word of `app.tenant_id`.
          expect([await openOf(a), await openOf(b)]).toEqual([4, 4]);
          expect(await openLinks(q, a.tenantId)).toBe(3);
          expect(await revokeOpenLinks({ query: q, tenantId: a.tenantId })).toBe(3);
          expect([await openOf(a), await openOf(b)]).toEqual([1, 4]);
          throw new Undo();
        })
        .catch((error: unknown) => {
          if (!(error instanceof Undo)) throw error;
        });
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

  it('a link made after the transaction began does not end before it was made', async () => {
    await onTenant(b.tenantId, async (q) => {
      const id = newId();
      await q('savepoint mine');
      await q(
        `insert into tenant.portal_links
           (tenant_id, id, token_hash, record_type_id, record_id, role_id, page_id, param_name,
            expires_at, created_by, created_at)
         values ($1::uuid, $2::uuid, $3, $2::uuid, $2::uuid, $2::uuid, $2::uuid, 'id',
                 now() + interval '1 day', $2::uuid, now() + interval '1 second')`,
        [b.tenantId, id, portalTokenHash(newPortalToken())],
      );
      await revokeOpenLinks({ query: q as TenantWriteTx['query'], tenantId: b.tenantId });
      const [row] = await q(
        `select revoked_at = created_at as same, revoked_at > now() as later
           from tenant.portal_links where tenant_id = $1::uuid and id = $2::uuid`,
        [b.tenantId, id],
      );
      expect(row).toEqual({ same: true, later: true });
      await q('rollback to savepoint mine');
    });
  });
});

describe('public links and a tenant restore', () => {
  it(
    'a dry run says how many would end and changes none; the restore ends them, whoever made them',
    async () => {
      // Suspended before the restore: neither creator holds a role.
      expect(await opens(a, a.links.demoted)).toEqual([]);
      expect(await opens(a, a.links.removed)).toEqual([]);
      expect(await opens(a, a.links.stays)).toEqual([ROLE]);
      const before = await rowsOf(a);
      const other = await rowsOf(b);

      const dry = await preview(a);
      expect(dry.report.links).toEqual({ revoked: 3 });
      expect(reportTotals(dry.report).linksRevoked).toBe(3);
      expect(await rowsOf(a)).toEqual(before);
      expect(await endings(a)).toEqual([]);

      // Made after the preview: it ends too.
      const late = await link(a.tenantId, a.stays, {});
      const run = await runToEnd(await start(a, dry));
      expect([run.state, run.errorCode]).toEqual(['done', null]);
      // The roles are back, also those of somebody who is no member.
      const roles = await onTenant(a.tenantId, (q) =>
        q('select user_id::text as id from tenant.user_roles where role_id = $1::uuid', [ROLE]),
      );
      expect(roles.map((r) => r.id).sort()).toEqual([a.stays, a.demoted, a.removed].sort());
      for (const l of [a.links.demoted, a.links.removed, a.links.stays, late]) {
        expect(await opens(a, l)).toBeNull();
        expect((await rowOf(a, l))?.revoked_at).toEqual(run.swappedAt);
      }
      // One that was over already keeps its row.
      for (const l of [a.links.revoked, a.links.expired]) {
        expect(await rowOf(a, l)).toEqual(before.find((r) => r.id === l.id));
      }

      expect(run.report.links).toEqual({ revoked: 4 });
      const [detail] = (await appliedEntries(a.tenantId, run.id)) as Record<string, unknown>[];
      expect(detail).toMatchObject({ links: { revoked: 4 } });
      expect(await endings(a)).toEqual([
        {
          kind: 'tenant_restore_run',
          id: run.id,
          staff: staff.staffId,
          detail: { runId: run.id, links: 4 },
        },
      ]);

      expect(await rowsOf(b)).toEqual(other);
      expect(await opens(b, b.links.stays)).toEqual([ROLE]);
      expect(await endings(b)).toEqual([]);
    },
    CASE_MS,
  );

  it(
    'a swap that is rolled back ends none; one resumed after its commit ends none made since',
    async () => {
      const before = await rowsOf(c);
      const dry = await preview(c);
      const off = registerRestoreReplay({
        name: 'test.links.stop',
        run: async () => {
          throw new Error('stop');
        },
      });
      try {
        const failed = await runToEnd(await start(c, dry));
        expect([failed.state, failed.swappedAt]).toEqual(['failed', null]);
      } finally {
        off();
      }
      expect(await rowsOf(c)).toEqual(before);
      expect(await endings(c)).toEqual([]);

      const runId = await start(c, dry);
      for (let i = 0; i < 500 && (await read(runId)).swappedAt === null; i++) {
        await advanceRun(runId, engine(0));
      }
      const swapped = await read(runId);
      expect([swapped.state, swapped.report.links]).toEqual(['finishing', { revoked: 3 }]);
      const ended = await rowsOf(c);
      const since = await link(c.tenantId, c.stays, {});
      // The worker died before it could save that its swap had committed.
      await withConn('admin', 'platform', (conn) =>
        conn.query(
          `update platform.tenant_restore_runs
              set state = 'swapping', swapped_at = null, phase_cursor = '{}',
                  report = report - 'links', lease_owner = null, lease_until = null
            where id = $1::uuid`,
          [runId],
        ),
      );
      const run = await runToEnd(runId);
      expect([run.state, run.errorCode]).toEqual(['done', null]);
      expect(run.report.links).toEqual({ revoked: 3 });
      expect((await rowsOf(c)).filter((r) => r.id !== since.id)).toEqual(ended);
      expect(await opens(c, since)).toEqual([ROLE]);
      expect(await opens(c, c.links.demoted)).toBeNull();
      expect(await endings(c)).toHaveLength(1);
    },
    CASE_MS,
  );

  it(
    'without a link that could end nothing is written and no audit row tells of one',
    async () => {
      const before = await rowsOf(d);
      const dry = await preview(d);
      expect(dry.report.links).toEqual({ revoked: 0 });
      expect(reportTotals(dry.report)).not.toHaveProperty('linksRevoked');
      const run = await runToEnd(await start(d, dry));
      expect([run.state, run.report.links]).toEqual(['done', { revoked: 0 }]);
      expect(await rowsOf(d)).toEqual(before);
      expect(await endings(d)).toEqual([]);
    },
    CASE_MS,
  );
});
