// `pnpm portal:end-links` (finding T20D-F10): it ends every open public link of the tenant database it
// is told, and touches nothing else. The command looks at every workspace of a database, so it runs
// in scratch databases of this file, whose every table is compared. The run that is cut off is the
// real command, killed while it waits for the second workspace.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { connect } from '../../../packages/db/src/migrate.ts';
import { toolLockKey } from '../../../packages/db/src/move-guard.ts';
import { endTenantPools } from '../../../packages/db/src/tenant-db.ts';
import { pollUntil } from '../../../packages/db/src/testing.ts';
import {
  createScratchLayout,
  psqlRows,
  SCRATCH_LAYOUT_TIMEOUT_MS,
  type ScratchLayout,
} from '../../../packages/server-admin/test/restore/scratch.ts';
import { main, placeOf, readArgs } from '../end-links.mjs';

const EMAIL = 'owner@end-links.test';
const staffId = newId();
/** Three workspaces of `main`, in the order the command takes them, and one of another database id. */
const [first, second, closed, elsewhere] = [newId(), newId(), newId(), newId()].sort() as [
  string,
  string,
  string,
  string,
];
let layout: ScratchLayout;
let env: Record<string, string>;
let platformDb: string;
let tenantDb: string;
let place: string;

const databaseIn = (url: string) => new URL(url).pathname.slice(1);
const sql = (text: string) => psqlRows(tenantDb, text);

async function run(
  argv: string[],
  vars: Record<string, string | undefined> = env,
  lockMs?: number,
) {
  const out: string[] = [];
  const err: string[] = [];
  const io = { out: (l: string) => out.push(l), err: (l: string) => err.push(l), lockMs };
  const code = await main(argv, io, vars as NodeJS.ProcessEnv);
  return { code, out, err };
}
const dry = ['--database', 'main'];
const real = () => [...dry, '--confirm', place, '--staff', EMAIL];

const links = (tenantId: string) =>
  sql(
    `select count(*) filter (where revoked_at is null and expires_at > now()), count(*)
       from tenant.portal_links where tenant_id = '${tenantId}'`,
  )[0]?.map(Number);
const audit = (tenantId: string) =>
  sql(
    `select object_kind, object_id, actor_staff_id, detail::text
       from (select * from tenant.audit_log union all select * from tenant.audit_log_v2) a
      where tenant_id = '${tenantId}' and action = 'portal.link.revoke'`,
  );

/** Every table of the schemas an application role writes, with one hash of its rows. */
function prints(db: string): Record<string, string> {
  const tables = psqlRows(
    db,
    `select format('%I.%I', n.nspname, c.relname)
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'p') and not c.relispartition
        and n.nspname not like 'pg\\_%' and n.nspname <> 'information_schema' order by 1`,
  ).map(([name]) => String(name));
  const all = tables.map(
    (t) =>
      `select '${t}', coalesce(md5(string_agg(x::text, chr(10) order by x::text)), '') from ${t} x`,
  );
  return Object.fromEntries(psqlRows(db, all.join(' union all ')) as [string, string][]);
}
const changed = (before: Record<string, string>, after: Record<string, string>) =>
  Object.keys(after).filter((t) => after[t] !== before[t]);

beforeAll(() => {
  layout = createScratchLayout('endlinks');
  env = layout.env;
  platformDb = databaseIn(env.MIGRATOR_PLATFORM_DATABASE_URL as string);
  tenantDb = databaseIn(env.MIGRATOR_TENANT_DATABASE_URL as string);
  place = placeOf(env.MIGRATOR_TENANT_DATABASE_URL as string);
  psqlRows(
    platformDb,
    `insert into platform.databases (id, region) values ('other', 'eu') on conflict do nothing;
     insert into platform.plans (key, name) values ('end-links', 'Testing');
     insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key, closed_at)
     select t.id::uuid, t.sub, t.sub, t.status, 'eu', t.db, 'end-links',
            case when t.status = 'closed' then now() end
       from (values ('${first}', 'first', 'active', 'main'), ('${second}', 'second', 'active', 'main'),
                    ('${closed}', 'closed', 'closed', 'main'),
                    ('${elsewhere}', 'elsewhere', 'active', 'other')) t(id, sub, status, db);
     insert into staff."user" (id, name, email, email_verified)
     values ('${staffId}', 'Owner', '${EMAIL}', true);
     insert into staff."user" (id, name, email, email_verified, banned)
     values ('${newId()}', 'Gone', 'gone@end-links.test', true, true)`,
  );
}, SCRATCH_LAYOUT_TIMEOUT_MS);

afterAll(async () => {
  await endTenantPools();
  layout?.drop();
}, SCRATCH_LAYOUT_TIMEOUT_MS);

/** Each workspace: two open links, one revoked, one expired. */
beforeEach(() => {
  sql(
    `delete from tenant.portal_links; delete from tenant.audit_log; delete from tenant.audit_log_v2;
     insert into tenant.portal_links
       (tenant_id, id, token_hash, record_type_id, record_id, role_id, page_id, param_name,
        expires_at, revoked_at, created_by)
     select t.id::uuid, gen_random_uuid(), gen_random_uuid()::text, gen_random_uuid(),
            gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'id',
            now() + case when n = 4 then interval '-1 hour' else interval '1 day' end,
            case when n = 3 then now() - interval '1 hour' end, gen_random_uuid()
       from unnest(array['${first}', '${second}', '${closed}', '${elsewhere}']) t(id),
            generate_series(1, 4) n`,
  );
});

describe('portal:end-links', () => {
  it('without --confirm counts, says what to confirm and changes nothing', async () => {
    const before = prints(tenantDb);
    const platform = prints(platformDb);
    const r = await run(dry);
    expect([r.code, r.err]).toEqual([0, []]);
    expect(r.out[0]).toContain(`database main: ${place}`);
    expect(r.out[1]).toBe('tenant databases that hold workspaces: main, other');
    expect(r.out.slice(2, 5)).toEqual(
      [first, second, closed].map((id) => `workspace ${id}: 2 open`),
    );
    expect(r.out[5]).toBe(
      'portal:end-links: 6 links of 3 workspaces (3 looked at) would end; nothing was changed',
    );
    expect(r.out[6]).toContain(`--confirm ${place} `);
    expect(r.out.join('\n')).not.toMatch(/postgres:|_pw|erp_migrator/);
    expect(changed(before, prints(tenantDb))).toEqual([]);
    expect(changed(platform, prints(platformDb))).toEqual([]);
  });

  it('ends the open links of every workspace of that database, with one audit row each', async () => {
    const before = prints(tenantDb);
    const r = await run(real());
    expect([r.code, r.err]).toEqual([0, []]);
    expect(r.out.at(-1)).toBe('portal:end-links: 6 links of 3 workspaces (3 looked at) ended');
    for (const id of [first, second, closed]) {
      expect(links(id)).toEqual([0, 4]);
      const [row, ...more] = audit(id);
      expect(more).toEqual([]);
      expect(row?.slice(0, 3)).toEqual(['tenant', id, staffId]);
      expect(JSON.parse(String(row?.[3]))).toEqual({ links: 2, reason: 'database_restored' });
    }
    // A workspace of another tenant database keeps its links.
    expect(links(elsewhere)).toEqual([2, 4]);
    expect(audit(elsewhere)).toEqual([]);
    // Beside the links only what every change writes: its audit row, its event and the feed.
    const others = changed(before, prints(tenantDb)).filter(
      (t) => !/^tenant\.(portal_links|audit_log|outbox)(_v2)?$/.test(t),
    );
    expect(
      others.filter((t) => !['jobs.due', 'feed.ticks', 'hosting.tenants'].includes(t)),
    ).toEqual([]);

    // Again: no open link is left, so nothing at all is written.
    const ended = prints(tenantDb);
    const again = await run(real());
    expect(again.code).toBe(0);
    expect(again.out.at(-1)).toBe('portal:end-links: 0 links of 0 workspaces (3 looked at) ended');
    expect(changed(ended, prints(tenantDb))).toEqual([]);
  });

  it('killed between two workspaces and run again: each ends once', async () => {
    const holder = connect(env.MIGRATOR_TENANT_DATABASE_URL as string);
    const child = { exited: Promise.resolve() };
    try {
      await holder
        .begin(async (tx) => {
          await tx.unsafe(`select set_config('app.tenant_id', '${second}', true)`);
          await tx.unsafe(
            `select 1 from tenant.portal_links where tenant_id = '${second}' for update`,
          );
          const tool = fileURLToPath(new URL('../end-links.mjs', import.meta.url));
          const p = spawn(process.execPath, ['--import', 'tsx', tool, ...real()], {
            env,
            stdio: 'ignore',
          });
          child.exited = new Promise((resolve) => p.once('exit', () => resolve()));
          const [me] = await tx.unsafe('select pg_backend_pid() as pid');
          await pollUntil(async () => {
            const [row] = sql(
              `select pid from pg_stat_activity where ${Number(me?.pid)} = any(pg_blocking_pids(pid))`,
            );
            return row;
          });
          p.kill('SIGKILL');
          await child.exited;
          expect(links(first)).toEqual([0, 4]);
        })
        .finally(() => holder.end({ timeout: 5 }));
      // The backend of the killed run finds its client gone and commits nothing.
      await pollUntil(async () => {
        const left = sql(
          `select 1 from pg_stat_activity where datname = '${tenantDb}' and pid <> pg_backend_pid()
              and query like '%tenant.portal_links set%' and state <> 'idle'`,
        );
        return left.length === 0 ? true : undefined;
      });
    } finally {
      await child.exited;
    }
    expect(links(second)).toEqual([2, 4]);
    expect(audit(second)).toEqual([]);

    const r = await run(real());
    expect(r.code).toBe(0);
    expect(r.out.at(-1)).toBe('portal:end-links: 4 links of 2 workspaces (3 looked at) ended');
    for (const id of [first, second, closed]) {
      expect(links(id)).toEqual([0, 4]);
      expect(audit(id)).toHaveLength(1);
    }
  }, 60_000);

  it('names a workspace that fails, ends those of the others and exits 1', async () => {
    sql(
      `create function public.end_links_stop() returns trigger language plpgsql as
         $$ begin raise exception 'stopped'; end $$;
       create trigger stop before update on tenant.portal_links for each row
         when (old.tenant_id = '${second}') execute function public.end_links_stop()`,
    );
    try {
      const r = await run(real());
      expect(r.code).toBe(1);
      expect(r.err).toEqual([
        `workspace ${second}: failed: stopped`,
        'portal:end-links: 1 workspace(s) failed; their links may still open',
      ]);
      expect([first, second, closed].map(links)).toEqual([
        [0, 4],
        [2, 4],
        [0, 4],
      ]);
      expect(audit(second)).toEqual([]);
    } finally {
      sql(`drop trigger stop on tenant.portal_links; drop function public.end_links_stop()`);
    }
    expect((await run(real())).code).toBe(0);
    expect(links(second)).toEqual([0, 4]);
  });

  it('ends the links of a workspace that takes no writes now too', async () => {
    const state = (to: string) => sql(`select hosting.set_state('${second}', '${to}', null)`);
    state('read_only');
    try {
      expect((await run(real())).code).toBe(0);
      expect(links(second)).toEqual([0, 4]);
    } finally {
      state('active');
    }
  });

  /** A move of `second` out of this database, in this state. */
  function plantMove(state: string): string {
    const id = newId();
    psqlRows(
      platformDb,
      `insert into platform.tenant_moves
         (id, tenant_id, from_database_id, to_database_id, state, window_at, reason)
       values ('${id}', '${second}', 'main', 'other', '${state}', now(), 'a test')`,
    );
    return id;
  }
  const removeMoves = () => psqlRows(platformDb, 'delete from platform.tenant_moves');

  it.each(['read_only', 'verifying', 'switching'])(
    'a workspace in the window of a move (%s) is refused, and its links stay',
    async (state) => {
      const move = plantMove(state);
      try {
        const r = await run(real());
        expect([r.code, r.err]).toEqual([
          1,
          [
            `workspace ${second}: refused: its move ${move} is in state ${state}; run this again when the move has ended`,
            'portal:end-links: 1 workspace(s) failed; their links may still open',
          ],
        ]);
        expect(r.out.at(-1)).toBe('portal:end-links: 4 links of 2 workspaces (3 looked at) ended');
        expect([first, second, closed].map(links)).toEqual([
          [0, 4],
          [2, 4],
          [0, 4],
        ]);
        expect(audit(second)).toEqual([]);
        // The count writes nothing, so a move does not keep it away.
        const counted = await run(dry);
        expect([counted.code, counted.err]).toEqual([0, []]);
        expect(counted.out).toContain(`workspace ${second}: 2 open`);
      } finally {
        removeMoves();
      }
      expect((await run(real())).code).toBe(0);
      expect(links(second)).toEqual([0, 4]);
      expect(audit(second)).toHaveLength(1);
    },
  );

  it.each(['scheduled', 'copying', 'ready', 'switched'])(
    'ends the links of a workspace whose move is not in its window (%s)',
    async (state) => {
      plantMove(state);
      try {
        const r = await run(real());
        expect([r.code, r.err]).toEqual([0, []]);
        expect(links(second)).toEqual([0, 4]);
        expect(audit(second)).toHaveLength(1);
      } finally {
        removeMoves();
      }
    },
  );

  /** Runs `act` while a move holds the lock of `second`, as when it stores its next state. */
  async function whileMoveHoldsLock(act: (release: () => Promise<unknown>) => Promise<void>) {
    const move = connect(env.MIGRATOR_PLATFORM_DATABASE_URL as string);
    try {
      await move.unsafe(`select pg_advisory_lock(${toolLockKey('$1::text')})`, [second]);
      await act(() =>
        move.unsafe(`select pg_advisory_unlock(${toolLockKey('$1::text')})`, [second]),
      );
    } finally {
      await move.end({ timeout: 5 });
    }
  }

  it('leaves a workspace alone whose move is just beginning', async () => {
    await whileMoveHoldsLock(async () => {
      const r = await run(real(), env, 200);
      expect(r.code).toBe(1);
      expect(r.err[0]).toBe(
        `workspace ${second}: refused: a move of it is beginning; run this again when the move has ended`,
      );
    });
    expect([first, second, closed].map(links)).toEqual([
      [0, 4],
      [2, 4],
      [0, 4],
    ]);
    expect(audit(second)).toEqual([]);
  });

  it('a workspace that was moved away since the list was read counts as failed', async () => {
    const livesIn = (id: string) =>
      psqlRows(
        platformDb,
        `update platform.tenants set database_id = '${id}' where id = '${second}'`,
      );
    try {
      await whileMoveHoldsLock(async (release) => {
        const running = run(real(), env, 30_000);
        try {
          // The list was read before the first workspace was written.
          await pollUntil(async () => links(first)?.[0] === 0);
          livesIn('other');
        } finally {
          await release();
          await running;
        }
        const r = await running;
        expect([r.code, r.err[0]]).toEqual([
          1,
          `workspace ${second}: failed: it was moved to the database other meanwhile; run this for that one`,
        ]);
      });
      expect(links(second)).toEqual([2, 4]);
      expect(audit(second)).toEqual([]);
    } finally {
      livesIn('main');
    }
  });

  it('refuses a database that says it is another one', async () => {
    sql(`insert into hosting.settings (key, value) values ('database_id', 'other')
           on conflict (key) do update set value = 'other'`);
    try {
      const r = await run(real());
      expect([r.code, r.err.join()]).toEqual([
        1,
        expect.stringContaining('is "other", not "main"'),
      ]);
      expect(links(first)).toEqual([2, 4]);
    } finally {
      sql(`delete from hosting.settings where key = 'database_id'`);
    }
  });

  it('refuses a database that is not named, not set or not the one confirmed', async () => {
    const before = prints(tenantDb);
    const { MIGRATOR_TENANT_DATABASE_URL: _url, ...without } = env;
    const cases: [string[], Record<string, string | undefined>, RegExp][] = [
      [[], env, /usage/],
      [['--database', 'main', '--confirm', place], env, /go together/],
      [['--database', 'main', '--staff', EMAIL], env, /go together/],
      [['--database', 'main', '--all'], env, /--all/],
      [real(), without, /MIGRATOR_TENANT_DATABASE_URL is not set/],
      [['--database', 'nowhere'], env, /MIGRATOR_TENANT_DATABASE_URL_NOWHERE is not set/],
      [
        dry,
        { ...env, MIGRATOR_PLATFORM_DATABASE_URL: '' },
        /MIGRATOR_PLATFORM_DATABASE_URL is not/,
      ],
      [
        [...dry, '--confirm', 'main', '--staff', EMAIL],
        env,
        /--confirm is not .*nothing was changed/,
      ],
      [[...dry, '--confirm', place, '--staff', 'nobody@end-links.test'], env, /no active staff/],
      [[...dry, '--confirm', place, '--staff', 'gone@end-links.test'], env, /no active staff/],
    ];
    for (const [argv, vars, said] of cases) {
      const r = await run(argv, vars);
      expect([argv, r.code]).toEqual([argv, 1]);
      expect(r.err.join('\n')).toMatch(said);
    }
    expect(changed(before, prints(tenantDb))).toEqual([]);
    expect(readArgs(['--', '--database', 'Main'])).toEqual({ database: 'main' });
  });

  it('says so of a database that is older than public links', async () => {
    sql('alter table tenant.portal_links rename to portal_links_away');
    try {
      const r = await run(real());
      expect([r.code, r.err]).toEqual([0, []]);
      expect(r.out.at(-1)).toContain('it holds none');
    } finally {
      sql('alter table tenant.portal_links_away rename to portal_links');
    }
  });
});
