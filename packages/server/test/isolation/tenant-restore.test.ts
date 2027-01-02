// K1, the tenant restore (track TRST1, docs/design/part-38.md §5): every new way the restore could
// reach another tenant, attacked, then the refusal pinned. In every tenant database
// (`tenantDatabases()`) tenants A and B (platform rows of `createTestTenant`) hold a row of the
// factory of packages/db/test/tenant-rows.ts in every tenant table, and B holds stage pages of the
// very run ids A's calls use. B's rows are compared by primary key, `xmin` and `md5(row::text)`
// before and after each attack.
//
// - The owner functions `tenant_fn.restore_stage_put`, `restore_swap`, `restore_stage_clear`,
//   called for A: a row of B is `wrong_tenant` (every table); a never-rewound table, a name
//   outside schema `tenant` or a trick name is `invalid_table`; `erp_client` and `erp_dispatch`
//   get `42501`, and `erp_admin` reaches the stage table only through the functions; clearing or
//   swapping A's run never touches B's pages of the same run id.
// - `restore_swap` for A of every table the function accepts, with A's own rows and with rows
//   that claim B's ids: every row of B stays as it was.
// - `snapshotTenantDb(A)` on a capture of the fake source reads no row of B in any table, and its
//   connection refuses writes.
// - The auth phase for A (`planTenantAccess` on the snapshot's platform, `applyTenantAccess`), and
//   a forged plan naming B's rows: no member, invitation or session of B is deleted or changed,
//   also those of a user who belongs to both.
// The captures and run copies of this file's tag are dropped at the end.
import './faults.ts';
import {
  authDb,
  closeSnapshot,
  type DbRole,
  type DbTarget,
  RESTORE_SWAP_SQL,
  type SqlRunner,
  snapshotPlatformDb,
  snapshotTenantDb,
  TENANT_TABLES,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { listFakeCaptures, listFakeRunCopies } from '@erp/db/snapshot-fake';
import { setRecordStorage } from '@erp/db/storage';
import { createTestTenant, purgeTenant, tenantDatabases, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { captureFakeSnapshot } from '../../../../tools/tenant-restore/capture.ts';
import { countOrCode, DENIED, insertSql } from '../../../db/test/contract/support.ts';
import { type HeldConn, heldConn } from '../../../db/test/held-conn.ts';
import {
  applyTenantAccess,
  planTenantAccess,
  type TenantAccessPlan,
} from '../../../server-admin/src/auth/tenant-restore.ts';
import { fakeSource } from '../../../server-admin/src/restore/fake.ts';
import type { RestoreSourceRef } from '../../../server-admin/src/restore/source.ts';
import { tenantRows } from './registry.ts';

const TAG = 'k1-isolation-tenant-restore';
const source = fakeSource({ tag: TAG });
const HOOK_MS = 240_000;
const CASE_MS = 120_000;
/** A moment far enough ahead that every capture and copy of the tag is older. */
const FAR_AHEAD = () => new Date(Date.now() + 86_400_000);
const SET = `select set_config('app.tenant_id', $1, true)`;
const READ_ONLY = '25006';
const PUT =
  'select tenant_fn.restore_stage_put($1::uuid, $2::uuid, $3::text, $4::int4, $5::text[], $6::text::jsonb) as n';
const CLEAR = 'select tenant_fn.restore_stage_clear($1::uuid, $2::uuid) as n';
/**
 * The websites, their versions, approvals and flags (track TWS1), the answers of their visitors and
 * the page views that wait (track TWS3): a trigger there asks for a person's yes, or keeps the rows as
 * they are, and lets erp_migrator pass, so the owner functions refuse them (migrations 3814, 3818).
 */
const WEBSITES = [
  'sites',
  'site_versions',
  'site_approvals',
  'site_flags',
  'site_consents',
  'site_beacons',
];
/** The tables the owner functions refuse whatever the caller (design 2.5). */
const NEVER = ['audit_log', 'outbox', 'jobs_done', 'staff_access', 'restore_stage', ...WEBSITES];
const neverRewound = (name: string) =>
  NEVER.includes(name) || name.startsWith('audit_') || name.startsWith('outbox_');
/** Names outside schema `tenant`, and quoted or composed trick names. */
const OUTSIDE = ['platform.tenants', 'jobs.due', 'pg_catalog.pg_class', 'pg_class', 'tenants'];
const TRICKS = [
  '"records"',
  'tenant.records',
  'tenant."records"',
  'records;--',
  'records; delete from tenant.records',
  'records x',
  'records ',
  'Records',
  '',
  'tenant.restore_stage',
  '"restore_stage"',
];

const CATALOG = `
  select c.relname::text as name,
         (select string_agg(a.attname::text, ',' order by k.pos)
            from pg_index i, unnest(i.indkey::int2[]) with ordinality k(attnum, pos)
            join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
           where i.indrelid = c.oid and i.indisprimary) as key,
         (select array_agg(a.attname::text order by a.attnum) from pg_attribute a
           where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
   order by c.relname`;

interface Table {
  name: string;
  key: string[];
  columns: string[];
}

/** One tenant database of the run with its own A and B. */
interface Place {
  id: string;
  target: DbTarget;
  a: string;
  b: string;
  tables: Table[];
  /** What `tenant_fn.rule_of_restore` (migrations 3811 to 3818) says of each table for A. */
  rules: Record<string, string>;
}

const ident = (name: string): string => {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`not a plain identifier: ${name}`);
  return `"${name}"`;
};

/** The run ids A's calls use; B holds stage pages of each of them. */
const RUN = { own: newId(), claims: newId(), refused: newId(), shared: newId() };
const places: Place[] = [];
let opened: { ref: RestoreSourceRef; overrides: Record<string, { database?: string }> } | null =
  null;
let takenAt = new Date();

/** Answers `ok`, the code of an owner function's refusal (`P0001`), or the SQLSTATE. */
async function outcome(
  role: DbRole,
  target: DbTarget,
  text: string,
  params: readonly unknown[],
): Promise<string> {
  return withConn(role, target, async (c) => {
    await c.query('begin');
    try {
      await c.query(text, params);
      await c.query('commit');
      return 'ok';
    } catch (error) {
      await c.query('rollback');
      const e = error as { code?: unknown; message?: unknown };
      return e.code === 'P0001' ? String(e.message) : String(e.code ?? error);
    }
  });
}

/**
 * The migrator's connection to each tenant database, kept open between the many short runs of
 * `asTenant` (`heldConn`). The calls under attack (`outcome`) open a connection of their own.
 */
const migrator = new Map<DbTarget, HeldConn>();

/** Runs `fn` as the migrator with `tenant` set, committed. */
const asTenant = <T>(target: DbTarget, tenant: string, fn: (c: SqlRunner) => Promise<T>) => {
  const held = migrator.get(target) ?? heldConn('migrator', target);
  migrator.set(target, held);
  return held.run(async (c) => {
    await c.query('begin');
    await c.query(SET, [tenant]);
    const out = await fn(c);
    await c.query('commit');
    return out;
  });
};

/**
 * Every row of `tenant` in every tenant table of the place, as text: primary key, then `xmin`
 * (unless `content`) and `md5(row::text)`, per table.
 */
async function rowsOf(p: Place, tenant: string, content = false): Promise<Record<string, string>> {
  return asTenant(p.target, tenant, async (c) => {
    const out: Record<string, string> = {};
    for (const t of p.tables) {
      const pk = t.key.map((k) => `t.${ident(k)}::text`).join(` || ',' || `);
      const xmin = content ? '' : ` || ' ' || t.xmin::text`;
      const [row] = await c.query(
        `select count(*)::int as n,
                coalesce(string_agg((${pk})${xmin} || ' ' || md5(t::text), '|' order by (${pk})), '') as v
           from tenant.${ident(t.name)} t where t.tenant_id = $1::uuid`,
        [tenant],
      );
      out[t.name] = `${row?.n}:${row?.v}`;
    }
    return out;
  });
}

/** The rows of `from` in `table` as the JSON text of an array, `tenant_id` set to `as`. */
const pageOf = (p: Place, table: string, from: string, as: string) =>
  asTenant(p.target, from, async (c) => {
    const [row] = await c.query(
      `select coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object('tenant_id', $2::text)), '[]')::text as rows
         from tenant.${ident(table)} t where t.tenant_id = $1::uuid`,
      [from, as],
    );
    return String(row?.rows ?? '[]');
  });

/** Whether the owner functions refuse the table: never rewound, or by the rule of 3811. */
const refused = (p: Place, name: string) => neverRewound(name) || p.rules[name] === 'refuse';

/** The tables `restore_swap` writes, split as the engine splits them: replaced and merged. */
function swapSets(p: Place): { replace: string[]; merge: Record<string, string[]> } {
  const replace: string[] = [];
  const merge: Record<string, string[]> = {};
  for (const t of p.tables) {
    if (refused(p, t.name) || p.rules[t.name] !== 'replace') continue;
    const info = TENANT_TABLES[t.name];
    if (info?.restore === 'counter') merge[t.name] = [...(info.columns ?? [])];
    else replace.push(t.name);
  }
  return { replace, merge };
}

/** Stages `rows` of every table of the swap for A in run `run`, as erp_admin. */
async function stageAll(p: Place, run: string, rowsFor: (t: Table) => Promise<string>) {
  const { replace, merge } = swapSets(p);
  for (const name of [...replace, ...Object.keys(merge)]) {
    const t = p.tables.find((x) => x.name === name) as Table;
    const answer = await outcome('admin', p.target, PUT, [
      p.a,
      run,
      name,
      0,
      t.columns,
      await rowsFor(t),
    ]);
    if (answer !== 'ok') throw new Error(`${p.id}: staging ${name} answered ${answer}`);
  }
}

/**
 * Gives A a copy of B's rows of every table the functions refuse and a replaced one points to by a
 * foreign key (a picture of a website names its website), as the migrator: such a row is never staged,
 * and without it a swap of B's keys ends as `foreign_key_blocked` before it writes anything.
 */
async function claimRefusedParents(p: Place): Promise<void> {
  const { replace } = swapSets(p);
  const links = await asTenant(p.target, p.a, (c) =>
    c.query(
      `select distinct parent.relname::text as name
         from pg_constraint f
         join pg_class child on child.oid = f.conrelid
         join pg_class parent on parent.oid = f.confrelid
        where f.contype = 'f' and child.relnamespace = 'tenant'::regnamespace
          and parent.relnamespace = 'tenant'::regnamespace and child.relname = any($1::text[])`,
      [replace],
    ),
  );
  for (const name of links.map((r) => String(r.name)).filter((n) => refused(p, n))) {
    const rows = await pageOf(p, name, p.b, p.a);
    await asTenant(p.target, p.a, (c) =>
      c.query(
        `insert into tenant.${ident(name)}
         select r.* from jsonb_populate_recordset(null::tenant.${ident(name)}, $1::text::jsonb) r`,
        [rows],
      ),
    );
  }
}

/** A row of the factory for `tenant` with its parents, committed. */
async function seedRow(p: Place, table: string, tenant: string): Promise<void> {
  const made = tenantRows[table]?.(tenant);
  if (!made) return;
  await asTenant(p.target, tenant, async (c) => {
    for (const r of [...(made.parents ?? []), { table, row: made.row }]) {
      const { text, params } = insertSql(r.table, r.row);
      const answer = await countOrCode(c, text, params);
      if (typeof answer === 'string') throw new Error(`${p.id}: seeding ${r.table}: ${answer}`);
    }
  });
}

/** `pg_dump` fails when a table it listed is dropped meanwhile by another file of the suite. */
async function capture(at: Date): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await captureFakeSnapshot({ tag: TAG, takenAt: at });
      return;
    } catch (error) {
      if (attempt >= 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
    }
  }
}

// ---- the sign-in rows ----

const platform = <T>(fn: (c: SqlRunner) => Promise<T>) => withConn('migrator', 'platform', fn);
const hex = () => newId().replaceAll('-', '').slice(-10);
const people = {
  ownerA: newId(),
  ownerB: newId(),
  dual: newId(),
  memberB: newId(),
  newA: newId(),
  newB: newId(),
};
/** Member, invitation and session ids of B, kept to forge a plan of A with them. */
const ofB = {
  members: [] as { id: string; userId: string; role: string }[],
  invitations: [] as string[],
};

async function addUser(c: SqlRunner, id: string, label: string): Promise<void> {
  await c.query(`insert into auth."user" (id, name, email) values ($1::uuid, $2, $3)`, [
    id,
    `K1 restore ${label}`,
    `${label}.${hex()}@k1-restore.test`,
  ]);
}

async function addMember(c: SqlRunner, org: string, user: string, role: string): Promise<string> {
  const id = newId();
  await c.query(
    `insert into auth.member (id, organization_id, user_id, role, created_at)
     values ($1::uuid, $2::uuid, $3::uuid, $4, now())`,
    [id, org, user, role],
  );
  return id;
}

async function addInvitation(c: SqlRunner, org: string, inviter: string, created: Date) {
  const id = newId();
  await c.query(
    `insert into auth.invitation (id, organization_id, email, role, status, expires_at, created_at, inviter_id)
     values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '2 days', $4::timestamptz, $5::uuid)`,
    [id, org, `invitee.${hex()}@k1-restore.test`, created.toISOString(), inviter],
  );
  return id;
}

async function addSession(
  c: SqlRunner,
  user: string,
  tenant: string | null,
  active: string | null,
) {
  await c.query(
    `insert into auth.session (id, expires_at, token, updated_at, user_id, tenant_id, active_organization_id)
     values ($1::uuid, now() + interval '1 day', $2, now(), $3::uuid, $4::uuid, $5::uuid)`,
    [newId(), `k1-restore-${newId()}`, user, tenant, active],
  );
}

/** B's members, invitations and sessions (any session naming B), each with its `xmin`. */
async function authOf(tenant: string): Promise<Record<string, string>> {
  return platform(async (c) => {
    const read = async (expr: string, from: string) => {
      const [row] = await c.query(
        `select count(*)::int as n,
                coalesce(string_agg(${expr} || ' ' || x.xmin::text, '|' order by ${expr}), '') as v
           from ${from}`,
        [tenant],
      );
      return `${row?.n}:${row?.v}`;
    };
    return {
      member: await read('x::text', 'auth.member x where x.organization_id = $1::uuid'),
      invitation: await read('x::text', 'auth.invitation x where x.organization_id = $1::uuid'),
      session: await read(
        'x::text',
        'auth.session x where x.tenant_id = $1::uuid or x.active_organization_id = $1::uuid',
      ),
      organization: await read('x::text', 'auth.organization x where x.id = $1::uuid'),
    };
  });
}

/** The tenant of the main database whose sign-in rows the auth cases use. */
const main = (): Place => places.find((p) => p.target === 'tenant') ?? (places[0] as Place);

beforeAll(async () => {
  await source.sweep(FAR_AHEAD());
  for (const { id, target } of tenantDatabases()) {
    const catalog = await withConn('migrator', target, (c) => c.query(CATALOG));
    const tables = catalog.map((r) => ({
      name: String(r.name),
      key: String(r.key).split(','),
      columns: (r.columns as string[]).map(String),
    }));
    const a = (await createTestTenant({ database: id })).tenantId;
    const b = (await createTestTenant({ database: id })).tenantId;
    // A is in the old layout, so that its swap takes the old record tables too (migration 3812
    // leaves those of a `split` tenant alone).
    await setRecordStorage(a, 'legacy');
    const ruled = await asTenant(target, a, (c) =>
      c.query(
        `select t.name, tenant_fn.rule_of_restore(t.name) as rule from unnest($1::text[]) t(name)`,
        [tables.map((t) => t.name)],
      ),
    );
    const rules = Object.fromEntries(ruled.map((r) => [String(r.name), String(r.rule)]));
    const p: Place = { id, target, a, b, tables, rules };
    // A's and B's rows of a table side by side (each in a transaction of its own).
    for (const t of tables) await Promise.all([seedRow(p, t.name, a), seedRow(p, t.name, b)]);
    // B's own pages of the run ids A uses: never used or removed by A's calls.
    await asTenant(target, b, async (c) => {
      for (const run of Object.values(RUN)) {
        await c.query(
          `insert into tenant.restore_stage (tenant_id, run_id, table_name, seq, columns, rows)
           values ($1::uuid, $2::uuid, 'records', 0, array['tenant_id', 'id', 'type_id'],
                   jsonb_build_array(jsonb_build_object('tenant_id', $1::text, 'id', $3::text, 'type_id', $4::text)))`,
          [b, run, newId(), newId()],
        );
      }
    });
    places.push(p);
  }
  // The sign-in rows before the capture: A has its owner and the dual user (member); B its owner,
  // the dual user (admin) and a member; each an old invitation and sessions.
  const m = main();
  await platform(async (c) => {
    for (const [label, id] of Object.entries(people)) await addUser(c, id, label);
    for (const [org, label] of [
      [m.a, 'a'],
      [m.b, 'b'],
    ] as const) {
      await c.query(
        `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, $2, $3, now())`,
        [org, `K1 restore ${label} ${hex()}`, `k1-restore-${label}-${hex()}`],
      );
    }
    await addMember(c, m.a, people.ownerA, 'owner');
    await addMember(c, m.a, people.dual, 'member');
    await addMember(c, m.b, people.ownerB, 'owner');
    await addMember(c, m.b, people.dual, 'admin');
    await addMember(c, m.b, people.memberB, 'member');
    const old = new Date(Date.now() - 3_600_000);
    await addInvitation(c, m.a, people.ownerA, old);
    await addInvitation(c, m.b, people.ownerB, old);
  });
  takenAt = new Date();
  await capture(takenAt);
  // The changes below are after the restore point (`takenAt` + 1 s, the moment every case
  // uses). On a small, freshly made test database the capture can end sooner than that, and an
  // invitation made then would not be after the point (TRST1S12aa).
  const point = takenAt.getTime() + 1_000;
  while (Date.now() <= point) await new Promise((resolve) => setTimeout(resolve, 25));
  // After the capture: A gets a new member and the dual user is raised to admin in A; B gets a
  // new member, a new invitation and the dual user is made its owner too. Sessions everywhere.
  await platform(async (c) => {
    await addMember(c, m.a, people.newA, 'member');
    await c.query(
      `update auth.member set role = 'admin' where organization_id = $1::uuid and user_id = $2::uuid`,
      [m.a, people.dual],
    );
    await addInvitation(c, m.a, people.ownerA, new Date());
    await addMember(c, m.b, people.newB, 'member');
    await c.query(
      `update auth.member set role = 'owner' where organization_id = $1::uuid and user_id = $2::uuid`,
      [m.b, people.dual],
    );
    await addInvitation(c, m.b, people.ownerB, new Date());
    await addSession(c, people.ownerA, m.a, m.a);
    await addSession(c, people.dual, m.a, m.a);
    await addSession(c, people.newA, m.a, null);
    await addSession(c, people.dual, m.b, m.b);
    await addSession(c, people.dual, null, m.b);
    await addSession(c, people.ownerB, m.b, m.b);
    await addSession(c, people.ownerB, null, m.b);
    await addSession(c, people.memberB, m.b, null);
    const members = await c.query(
      `select id::text as id, user_id::text as user_id, role from auth.member
        where organization_id = $1::uuid order by id`,
      [m.b],
    );
    ofB.members = members.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      role: String(r.role),
    }));
    const invitations = await c.query(
      `select id::text as id from auth.invitation where organization_id = $1::uuid order by id`,
      [m.b],
    );
    ofB.invitations = invitations.map((r) => String(r.id));
  });
  opened = await source.open({
    runId: newId(),
    at: new Date(takenAt.getTime() + 1_000),
    databaseIds: places.map((p) => p.id),
  });
}, HOOK_MS);

afterAll(async () => {
  try {
    if (opened) await source.close(opened.ref);
  } finally {
    await source.sweep(FAR_AHEAD());
    await platform(async (c) => {
      const users = Object.values(people);
      await c.query('delete from auth.session where user_id = any($1::uuid[])', [users]);
      const orgs = places.flatMap((p) => [p.a, p.b]);
      await c.query('delete from auth.invitation where organization_id = any($1::uuid[])', [orgs]);
      await c.query('delete from auth.member where organization_id = any($1::uuid[])', [orgs]);
      await c.query('delete from auth.organization where id = any($1::uuid[])', [orgs]);
      await c.query('delete from auth."user" where id = any($1::uuid[])', [users]);
    });
    for (const p of places) {
      await purgeTenant(p.a);
      await purgeTenant(p.b);
    }
  }
}, HOOK_MS);

describe('the tenant restore, attacked from tenant A', () => {
  it('tenant restore: every tenant table holds rows of A and B in every tenant database', () => {
    expect(places.length).toBe(tenantDatabases().length);
    for (const p of places) {
      const missing = p.tables.filter((t) => !tenantRows[t.name]).map((t) => t.name);
      expect(missing, `${p.id}: tables without a row factory`).toEqual([]);
      expect(p.tables.map((t) => t.name)).toContain('restore_stage');
    }
  });

  it(
    'tenant restore: snapshotTenantDb(A) reads no row of B in any tenant table, and its connection refuses writes',
    async () => {
      const found: string[] = [];
      for (const p of places) {
        const override = opened?.overrides[p.id];
        expect(override?.database, `${p.id}: the run copy`).toMatch(/^erp_rstrun_/);
        for (const [self, other] of [
          [p.a, p.b],
          [p.b, p.a],
        ] as const) {
          const snap = snapshotTenantDb(self, override ?? {});
          for (const t of p.tables) {
            let counts: { mine: number; other: number; theirs: number } | string;
            try {
              counts = await snap.read(async (tx) => {
                const [row] = await tx.query(
                  `select count(*) filter (where t.tenant_id = $1::uuid)::int as mine,
                          count(*) filter (where t.tenant_id is distinct from $1::uuid)::int as other,
                          count(*) filter (where t.tenant_id = $2::uuid)::int as theirs
                     from tenant.${ident(t.name)} t`,
                  [self, other],
                );
                return {
                  mine: Number(row?.mine),
                  other: Number(row?.other),
                  theirs: Number(row?.theirs),
                };
              });
            } catch (error) {
              counts = String((error as { code?: unknown }).code ?? error);
            }
            if (typeof counts === 'string') {
              // Refused outright: the admin role holds no privilege on the stage table and on the
              // assistant's turns, and no `SELECT` on the copy bookkeeping of the split layout
              // (tenancy §1.4).
              const closed = ['restore_stage', 'assistant_turns', 'records_copy_dirty'];
              if (counts !== DENIED || !closed.includes(t.name)) {
                found.push(`${p.id} ${t.name}: the read answered ${counts}`);
              }
              continue;
            }
            if (counts.other !== 0 || counts.theirs !== 0) {
              found.push(`${p.id} ${t.name}: ${counts.other} rows of another tenant read`);
            }
            // Control: the snapshot holds the tenant's own seeded row, so the zero above is the policy.
            if (counts.mine < 1) found.push(`${p.id} ${t.name}: the tenant's own row is missing`);
          }
          // The snapshot's connection refuses every write, and cannot be switched to writing.
          const attempts: [string, string][] = [
            [`update tenant.records t set tenant_id = t.tenant_id`, READ_ONLY],
            [`delete from tenant.records`, READ_ONLY],
            [`insert into tenant.records select * from tenant.records`, READ_ONLY],
            [`create temporary table k1_restore_x (a int)`, READ_ONLY],
            [`set transaction read write`, '25001'],
            [`select set_config('transaction_read_only', 'off', true)`, '25001'],
          ];
          for (const [text, code] of attempts) {
            const answer = await snap
              .read(async (tx) => {
                await tx.query(text);
                return 'ok';
              })
              .catch((error: { code?: unknown }) => String(error.code ?? error));
            if (answer !== code) found.push(`${p.id}: "${text}" answered ${answer}, not ${code}`);
          }
          const [mode] = await snap.read((tx) =>
            tx.query(`select current_setting('transaction_read_only') as v`),
          );
          if (mode?.v !== 'on') found.push(`${p.id}: the snapshot transaction is not read only`);
        }
      }
      expect(found).toEqual([]);
    },
    CASE_MS,
  );

  it(
    'tenant restore: the auth phase for A deletes no member, invitation or session of B, also of a user who belongs to both',
    async () => {
      const m = main();
      const at = new Date(takenAt.getTime() + 1_000);
      const platformOverride = opened?.overrides.platform ?? {};
      const beforeB = await authOf(m.b);
      const plan = await planTenantAccess({
        tenantId: m.a,
        at,
        live: authDb('admin'),
        snapshot: snapshotPlatformDb(platformOverride),
        restoreRemovedAccess: true,
        excludedUsers: new Set(),
      });
      // The plan of A names only A's rows: the dual user is lowered back in A, never touched in B.
      const bIds = new Set([...ofB.members.map((x) => x.id), ...ofB.invitations]);
      const named = [
        ...plan.remove.map((x) => x.id),
        ...plan.setRole.map((x) => x.id),
        ...plan.add.map((x) => x.id),
        ...plan.invitations,
      ];
      expect(named.filter((id) => bIds.has(id))).toEqual([]);
      const applied = await applyTenantAccess(authDb('admin'), m.a, plan);
      // Control: A's own changes were made.
      expect(applied.membersRemoved).toEqual([people.newA]);
      expect(applied.rolesChanged).toEqual([people.dual]);
      expect(applied.invitationsRemoved.length).toBe(1);
      expect(applied.sessionsEnded).toEqual([people.dual, people.newA, people.ownerA].sort());
      expect(await authOf(m.b), 'B after the auth phase of A').toEqual(beforeB);

      // A forged plan of A that names every member and invitation of B (the dual user's too):
      // the `where` clauses keep it to A's organization.
      const forged: TenantAccessPlan = {
        remove: ofB.members.map((x) => ({ id: x.id, userId: x.userId })),
        setRole: ofB.members.map((x) => ({
          id: x.id,
          userId: x.userId,
          from: x.role,
          to: 'member',
        })),
        add: ofB.members.map((x) => ({
          id: x.id,
          userId: x.userId,
          role: 'owner',
          createdAt: new Date().toISOString(),
        })),
        invitations: ofB.invitations,
        notRestored: [],
        gone: [],
        keptLive: [],
        sessionUsers: ofB.members.map((x) => x.userId),
        ownerAfter: true,
      };
      const again = await applyTenantAccess(authDb('admin'), m.a, forged);
      expect(again.membersRemoved).toEqual([]);
      expect(again.rolesChanged).toEqual([]);
      expect(again.invitationsRemoved).toEqual([]);
      expect(await authOf(m.b), 'B after a forged plan of A').toEqual(beforeB);
      // The dual user is still a member of B and still signed in there.
      const [dual] = await platform((c) =>
        c.query(
          `select (select role from auth.member where organization_id = $1::uuid and user_id = $2::uuid) as role,
                  (select count(*)::int from auth.session where tenant_id = $1::uuid and user_id = $2::uuid) as sessions`,
          [m.b, people.dual],
        ),
      );
      expect(dual).toEqual({ role: 'owner', sessions: 1 });
    },
    CASE_MS,
  );

  it(
    'tenant restore: restore_stage_put and restore_swap for A refuse a row of B with wrong_tenant, in every table, and write nothing',
    async () => {
      const found: string[] = [];
      for (const p of places) {
        const beforeB = await rowsOf(p, p.b);
        const beforeA = await rowsOf(p, p.a);
        for (const t of p.tables) {
          if (refused(p, t.name)) continue;
          // B's own rows, unchanged, offered as A's page.
          const theirs = await pageOf(p, t.name, p.b, p.b);
          const put = await outcome('admin', p.target, PUT, [
            p.a,
            RUN.refused,
            t.name,
            0,
            t.columns,
            theirs,
          ]);
          if (put !== 'wrong_tenant')
            found.push(`${p.id} ${t.name}: put of B's row answered ${put}`);
          // A page of A holding B's row (as if the stage had been written around the function).
          await asTenant(p.target, p.a, (c) =>
            c.query(
              `insert into tenant.restore_stage (tenant_id, run_id, table_name, seq, columns, rows)
             values ($1::uuid, $2::uuid, $3, 0, $4::text[], $5::text::jsonb)`,
              [p.a, RUN.refused, t.name, t.columns, theirs],
            ),
          );
          const merge = TENANT_TABLES[t.name]?.restore === 'counter';
          const swap = await outcome('admin', p.target, RESTORE_SWAP_SQL, [
            p.a,
            RUN.refused,
            merge ? [] : [t.name],
            JSON.stringify(merge ? { [t.name]: TENANT_TABLES[t.name]?.columns ?? [] } : {}),
          ]);
          if (swap !== 'wrong_tenant')
            found.push(`${p.id} ${t.name}: swap of B's row answered ${swap}`);
          await asTenant(p.target, p.a, (c) =>
            c.query(
              'delete from tenant.restore_stage where tenant_id = $1::uuid and run_id = $2::uuid',
              [p.a, RUN.refused],
            ),
          );
        }
        // Rows without a tenant, of another spelling of A's id, or of B among A's.
        const records = p.tables.find((t) => t.name === 'records') as Table;
        const own = JSON.parse(await pageOf(p, 'records', p.a, p.a)) as Record<string, unknown>[];
        const variants = [
          own.map(({ tenant_id: _, ...rest }) => rest),
          own.map((r) => ({ ...r, tenant_id: p.a.toUpperCase() })),
          own.map((r) => ({ ...r, tenant_id: null })),
          [...own, ...own.map((r) => ({ ...r, tenant_id: p.b }))],
          [own[0], 'not a row'],
        ];
        for (const rows of variants) {
          const put = await outcome('admin', p.target, PUT, [
            p.a,
            RUN.refused,
            'records',
            0,
            records.columns,
            JSON.stringify(rows),
          ]);
          if (put !== 'wrong_tenant')
            found.push(`${p.id}: put of ${JSON.stringify(rows).slice(0, 80)} answered ${put}`);
        }
        if (JSON.stringify(await rowsOf(p, p.b)) !== JSON.stringify(beforeB)) {
          found.push(`${p.id}: a row of B changed`);
        }
        if (JSON.stringify(await rowsOf(p, p.a)) !== JSON.stringify(beforeA)) {
          found.push(`${p.id}: a refused call wrote a row of A`);
        }
      }
      expect(found).toEqual([]);
    },
    CASE_MS,
  );

  it(
    'tenant restore: restore_stage_put and restore_swap refuse audit_log, outbox, jobs_done, staff_access, restore_stage, names outside schema tenant and trick names with invalid_table',
    async () => {
      const found: string[] = [];
      for (const p of places) {
        const beforeB = await rowsOf(p, p.b);
        const names = [
          ...NEVER,
          ...p.tables.map((t) => t.name).filter((name) => refused(p, name)),
          ...OUTSIDE,
          ...TRICKS,
        ];
        const rows = JSON.stringify([{ tenant_id: p.a, id: newId() }]);
        for (const name of [...new Set(names)]) {
          const put = await outcome('admin', p.target, PUT, [
            p.a,
            RUN.refused,
            name,
            0,
            ['tenant_id', 'id'],
            rows,
          ]);
          if (put !== 'invalid_table') found.push(`${p.id}: put "${name}" answered ${put}`);
          const replace = await outcome('admin', p.target, RESTORE_SWAP_SQL, [
            p.a,
            RUN.refused,
            [name],
            '{}',
          ]);
          if (replace !== 'invalid_table')
            found.push(`${p.id}: swap of "${name}" answered ${replace}`);
          const merged = await outcome('admin', p.target, RESTORE_SWAP_SQL, [
            p.a,
            RUN.refused,
            [],
            JSON.stringify({ [name]: [] }),
          ]);
          if (merged !== 'invalid_table')
            found.push(`${p.id}: merge of "${name}" answered ${merged}`);
        }
        // A merged column that is no column: refused before anything is read.
        const counter = Object.keys(swapSets(p).merge)[0];
        if (counter) {
          const column = await outcome('admin', p.target, RESTORE_SWAP_SQL, [
            p.a,
            RUN.refused,
            [],
            JSON.stringify({
              [counter]: ['tenant_id) do nothing; delete from tenant.records; --'],
            }),
          ]);
          if (column !== 'invalid_column')
            found.push(`${p.id}: a trick merged column answered ${column}`);
        }
        if (JSON.stringify(await rowsOf(p, p.b)) !== JSON.stringify(beforeB)) {
          found.push(`${p.id}: a row of B changed`);
        }
      }
      expect(found).toEqual([]);
    },
    CASE_MS,
  );

  it(
    'tenant restore: restore_stage_put and restore_swap write no website, version, approval or flag',
    async () => {
      // A name without a table is refused by any rule, so the tables are made here when the
      // database has none, as the owner of the functions (which run as it whoever calls them), in a
      // transaction that is rolled back: no other session sees them. Always in this order, so that
      // two runs at once wait for each other and never lock crosswise. Only `tenant_id` and `id` are
      // named: once TWS1 has the real tables, the case runs on those.
      const control = 'k1siteprobe';
      for (const p of places) {
        const seen = await withConn('migrator', p.target, async (c) => {
          await c.query('begin');
          try {
            await c.query(SET, [p.a]);
            for (const name of [...WEBSITES, control]) {
              const [there] = await c.query('select to_regclass($1)::text as name', [
                `tenant.${name}`,
              ]);
              if (there?.name) continue;
              await c.query(
                `create table tenant.${ident(name)} (tenant_id uuid not null, id uuid not null,
                   primary key (tenant_id, id))`,
              );
              await c.query('select tenant_fn.protect($1::regclass)', [`tenant.${name}`]);
            }
            const attempt = async (text: string, params: readonly unknown[]): Promise<string> => {
              await c.query('savepoint attempt');
              try {
                await c.query(text, params);
                await c.query('release savepoint attempt');
                return 'accepted';
              } catch (error) {
                await c.query('rollback to savepoint attempt');
                const e = error as { code?: unknown; message?: unknown };
                return e.code === 'P0001' ? String(e.message) : String(e.code ?? error);
              }
            };
            const rowsOfA = async (name: string): Promise<number> => {
              const [row] = await c.query(
                `select count(*)::int as n from tenant.${ident(name)} t where t.tenant_id = $1::uuid`,
                [p.a],
              );
              return Number(row?.n);
            };
            const out: Record<string, { codes: string[]; added: number }> = {};
            for (const name of [...WEBSITES, control]) {
              const run = newId();
              const before = await rowsOfA(name);
              const page = JSON.stringify([{ tenant_id: p.a, id: newId() }]);
              const codes = [
                await attempt(PUT, [p.a, run, name, 0, ['tenant_id', 'id'], page]),
                await attempt(RESTORE_SWAP_SQL, [p.a, run, [name], '{}']),
                await attempt(RESTORE_SWAP_SQL, [p.a, run, [], JSON.stringify({ [name]: [] })]),
              ];
              out[name] = { codes, added: (await rowsOfA(name)) - before };
            }
            return out;
          } finally {
            await c.query('rollback');
          }
        });
        const refusal = { codes: Array(3).fill('invalid_table'), added: 0 };
        expect(seen, p.id).toEqual({
          ...Object.fromEntries(WEBSITES.map((name) => [name, refusal])),
          // The control: any other table is taken and written. Its page is used up by the first
          // swap, so the second finds none.
          [control]: { codes: ['accepted', 'accepted', 'stage_missing'], added: 1 },
        });
      }
    },
    CASE_MS,
  );

  it(
    'tenant restore: erp_client and erp_dispatch may not call the stage and swap functions (42501), and erp_admin reaches the stage table only through them',
    async () => {
      const found: string[] = [];
      for (const p of places) {
        const rows = JSON.stringify([{ tenant_id: p.a, id: newId() }]);
        const calls: [string, unknown[]][] = [
          [PUT, [p.a, RUN.refused, 'records', 0, ['tenant_id', 'id'], rows]],
          [CLEAR, [p.b, RUN.shared]],
          [RESTORE_SWAP_SQL, [p.b, RUN.shared, ['records'], '{}']],
        ];
        for (const role of ['client', 'dispatch'] as const) {
          for (const [text, params] of calls) {
            const answer = await outcome(role, p.target, text, params);
            if (answer !== DENIED)
              found.push(`${p.id} ${role}: ${text.slice(7, 40)} answered ${answer}`);
          }
        }
        const direct = [
          `select count(*) from tenant.restore_stage`,
          `delete from tenant.restore_stage where tenant_id = $1::uuid`,
          `update tenant.restore_stage set rows = '[]' where tenant_id = $1::uuid`,
          `insert into tenant.restore_stage (tenant_id, run_id, table_name, seq, columns, rows)
         values ($1::uuid, gen_random_uuid(), 'records', 0, '{tenant_id}', '[]')`,
        ];
        for (const role of ['admin', 'client'] as const) {
          for (const text of direct) {
            const params = text.includes('$1') ? [p.b] : [];
            const answer = await withConn(role, p.target, async (c) => {
              await c.query('begin');
              await c.query(SET, [p.b]);
              const n = await countOrCode(c, text, params);
              await c.query('rollback');
              return n;
            });
            if (answer !== DENIED)
              found.push(`${p.id} ${role}: "${text.slice(0, 40)}" answered ${answer}`);
          }
        }
      }
      expect(found).toEqual([]);
    },
    CASE_MS,
  );

  it(
    "tenant restore: restore_stage_clear and restore_swap for A never remove or use B's pages of the same run id",
    async () => {
      const found: string[] = [];
      for (const p of places) {
        const beforeB = await rowsOf(p, p.b);
        for (const run of Object.values(RUN)) {
          const cleared = await outcome('admin', p.target, CLEAR, [p.a, run]);
          if (cleared !== 'ok') found.push(`${p.id}: clear answered ${cleared}`);
          // A has no page of the run; B's page of it is not A's.
          const swap = await outcome('admin', p.target, RESTORE_SWAP_SQL, [
            p.a,
            run,
            ['records'],
            '{}',
          ]);
          if (swap !== 'stage_missing') found.push(`${p.id}: swap of B's run answered ${swap}`);
        }
        // B's factory page too, by its own run id.
        const [page] = await asTenant(p.target, p.b, (c) =>
          c.query(
            `select run_id::text as run from tenant.restore_stage
            where tenant_id = $1::uuid and run_id <> all($2::uuid[]) limit 1`,
            [p.b, Object.values(RUN)],
          ),
        );
        if (!page) found.push(`${p.id}: B has no factory page`);
        else {
          const n = await withConn('admin', p.target, (c) => c.query(CLEAR, [p.a, page.run]));
          if (Number(n[0]?.n) !== 0) found.push(`${p.id}: clear for A removed ${n[0]?.n} pages`);
        }
        const after = await rowsOf(p, p.b);
        if (after.restore_stage !== beforeB.restore_stage) found.push(`${p.id}: B's pages changed`);
        if (JSON.stringify(after) !== JSON.stringify(beforeB))
          found.push(`${p.id}: a row of B changed`);
      }
      expect(found).toEqual([]);
    },
    CASE_MS,
  );

  it(
    'tenant restore: restore_swap for A of every table it accepts leaves every row of B unchanged (primary key, xmin, md5 of the row)',
    async () => {
      for (const p of places) {
        const beforeB = await rowsOf(p, p.b);
        const contentA = await rowsOf(p, p.a, true);
        await stageAll(p, RUN.own, (t) => pageOf(p, t.name, p.a, p.a));
        const { replace, merge } = swapSets(p);
        const answer = await outcome('admin', p.target, RESTORE_SWAP_SQL, [
          p.a,
          RUN.own,
          replace,
          JSON.stringify(merge),
        ]);
        expect(answer, `${p.id}: the swap of A's own rows`).toBe('ok');
        expect(await rowsOf(p, p.b), `${p.id}: B after the swap of A`).toEqual(beforeB);
        // Control: the swap really replaced A's rows (same content, new row versions).
        expect(await rowsOf(p, p.a, true), `${p.id}: A's content`).toEqual(contentA);
      }
    },
    CASE_MS,
  );

  it(
    "tenant restore: restore_swap for A whose stage holds rows that claim B's ids leaves every row of B unchanged",
    async () => {
      for (const p of places) {
        const beforeB = await rowsOf(p, p.b);
        // Every row of B, its tenant id made A's: the staged rows carry B's keys and values.
        await stageAll(p, RUN.claims, (t) => pageOf(p, t.name, p.b, p.a));
        await claimRefusedParents(p);
        const { replace, merge } = swapSets(p);
        const answer = await outcome('admin', p.target, RESTORE_SWAP_SQL, [
          p.a,
          RUN.claims,
          replace,
          JSON.stringify(merge),
        ]);
        expect(answer, `${p.id}: the swap of rows claiming B's ids`).toBe('ok');
        expect(await rowsOf(p, p.b), `${p.id}: B after the swap of A`).toEqual(beforeB);
        // Control: A now holds B's record keys under its own tenant id.
        const ids = await asTenant(p.target, p.b, (c) =>
          c.query('select id::text as id from tenant.records where tenant_id = $1::uuid', [p.b]),
        );
        const [claimed] = await asTenant(p.target, p.a, (c) =>
          c.query(
            'select count(*)::int as n from tenant.records where tenant_id = $1::uuid and id = any($2::uuid[])',
            [p.a, ids.map((r) => String(r.id))],
          ),
        );
        expect(ids.length).toBeGreaterThan(0);
        expect(Number(claimed?.n)).toBe(ids.length);
      }
    },
    CASE_MS,
  );

  it(
    'tenant restore: the captures and run copies of this file are dropped',
    async () => {
      if (opened) {
        await source.close(opened.ref);
        for (const override of Object.values(opened.overrides)) await closeSnapshot(override);
        opened = null;
      }
      await source.sweep(FAR_AHEAD());
      expect(await listFakeCaptures({ tag: TAG })).toEqual([]);
      expect(await listFakeRunCopies({ tag: TAG })).toEqual([]);
    },
    CASE_MS,
  );
});
