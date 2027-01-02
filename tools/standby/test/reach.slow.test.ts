// One pair, one state (track T12H, T12HS15c): which role holds the staff rights (`erp_admin` in state
// A, `erp_ops` in state B) is recorded in each database and never copied, so a pair whose sides differ
// would change the role with a switch. On private clusters:
//   - the primary flipped with `flipToOps`, or the standby alone, or one side without a record:
//     `standby:init` and a planned `standby:switch` refuse, name the way out and change nothing;
//     `pnpm db:ops-reach --state` shows both sides and `--check` exits 1;
//   - a standby on which PUBLIC may still make temporary objects: a planned switch is refused in its
//     preflight with the statement for the owner, before anything is fenced;
//   - both sides flipped: everything passes, and `erp_ops` works on the new primary;
//   - a disaster switch with the pair unlike goes on and names it in its report.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JSON_TYPES } from '../../../packages/db/src/json-types.ts';
import { connect } from '../../../packages/db/src/migrate.ts';
import { flipToOps, giveBack } from '../../../packages/db/src/ops-reach.ts';
import { main } from '../../db/ops-reach.mjs';
import { runInit } from '../setup.mjs';
import { runSwitch } from '../switch.mjs';
import { usePair } from './support.ts';

const CASE_MS = 240_000;
type Pair = ReturnType<ReturnType<typeof usePair>>;
type Side = 'a' | 'b';

const folders: string[] = [];
afterAll(() => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});
function stateFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'standby-reach-'));
  folders.push(dir);
  return join(dir, 'state.json');
}

const envOf = (p: Pair): Record<string, string> => ({ ...p.primaryEnv, ...p.standbyVars });

/** Brings the database of `side` into `state`. */
async function bring(p: Pair, side: Side, state: 'A' | 'B') {
  const sql = connect(p[side].url('erp', 'migrator'));
  try {
    await (state === 'B' ? flipToOps(sql, 'main') : giveBack(sql, 'main'));
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** What a refusal leaves as it was on both sides: the role of each, its fence, its replication. */
async function snapshot(p: Pair) {
  const of = async (side: Side) => {
    const [state] = await p[side].query(
      'erp',
      'select role, pair, changed_at::text as at from standby.state',
    );
    const [acl] = await p[side].query(
      'postgres',
      "select datacl::text as acl from pg_database where datname = 'erp'",
    );
    const [replication] = await p[side].query(
      'erp',
      `select (select count(*) from pg_subscription)::int as subscriptions,
              (select count(*) from pg_publication)::int as publications,
              (select count(*) from pg_replication_slots)::int as slots,
              (select count(*) from platform.plans)::int as plans`,
    );
    return { state, acl, replication };
  };
  return { a: await of('a'), b: await of('b') };
}

async function init(p: Pair) {
  const lines: string[] = [];
  const code = await runInit({ env: envOf(p), log: (l: string) => lines.push(l) });
  return { code, text: lines.join('\n') };
}

async function change(p: Pair, mode: 'planned' | 'disaster', ...more: string[]) {
  const lines: string[] = [];
  const file = stateFile();
  const code = await runSwitch({
    argv: [`--${mode}`, ...(more.length > 0 ? more : ['--confirm', 'main']), '--state', file],
    env: envOf(p),
    log: (l: string) => lines.push(l),
  });
  const text = lines.join('\n');
  expect(text).not.toMatch(/postgres(ql)?:\/\//);
  return { code, lines, text, file };
}

async function reach(p: Pair, argv: string[], more: Record<string, string> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const io = { out: (l: string) => out.push(l), err: (l: string) => err.push(l) };
  const code = await main(argv, io, { ...envOf(p), ...more } as NodeJS.ProcessEnv);
  expect([...out, ...err].join('\n')).not.toMatch(/postgres(ql)?:\/\/|127\.0\.0\.1/);
  return { code, out, err };
}

/** `ok`, or the error code of a statement as `role` on `side`. */
async function answer(p: Pair, side: Side, role: string, statement = 'select 1') {
  const sql = postgres(p[side].url('erp', role), {
    max: 1,
    onnotice: () => {},
    connect_timeout: 5,
    types: JSON_TYPES,
  });
  try {
    await sql.unsafe(statement);
    return 'ok';
  } catch (e) {
    return String((e as { code?: string }).code ?? 'unknown');
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
}

const GIVES_BACK =
  'the primary of "main" is in state B and its standby in state A, so a switch would give erp_admin ' +
  'its rights back: run pnpm db:ops-reach --revoke main';
const ONLY_STANDBY =
  'the standby of "main" is in state B and its primary in state A: run pnpm db:ops-reach ' +
  '--revoke main again, or --give-back main';

describe('a pair whose sides differ', () => {
  const pair = usePair();

  it(
    'standby:init refuses it and changes nothing; --state shows both sides and --check exits 1',
    async () => {
      const p = pair();
      await bring(p, 'a', 'B');
      const before = await snapshot(p);
      const refused = await init(p);
      expect(refused.code).toBe(1);
      expect(refused.text).toContain(GIVES_BACK);
      expect(await snapshot(p)).toEqual(before);

      const lines = ['env main: B', 'env main standby: A', `env main: ${GIVES_BACK}`];
      expect(await reach(p, ['--state'])).toEqual({ code: 0, out: lines, err: [] });
      expect(await reach(p, ['--check'])).toEqual({ code: 1, out: lines, err: [] });
      // A standby that does not answer is a line with the code of its error, and a failure.
      const gone = { STANDBY_URLS: 'main=postgres://erp_migrator:x@127.0.0.1:1/erp' };
      for (const argv of [['--state'], ['--check']]) {
        expect(await reach(p, argv, gone)).toEqual({
          code: 1,
          out: ['env main: B', 'env main standby: not read (ECONNREFUSED)'],
          err: [],
        });
      }
      // So is a primary that is gone: what an operator asks then is the state of its standby.
      const lost = 'postgres://erp_migrator:x@127.0.0.1:1/erp';
      const old = { MIGRATOR_PLATFORM_DATABASE_URL: lost, MIGRATOR_TENANT_DATABASE_URL: lost };
      const told = ['env main: not read (ECONNREFUSED)', 'env main standby: A'];
      // The registry is gone with it, and with it the databases that only it knows.
      const registry =
        'env registry: not read (the registry of the platform database cannot be read as the migrator (ECONNREFUSED))';
      expect(await reach(p, ['--state'], old)).toEqual({
        code: 1,
        out: [...told, registry],
        err: [],
      });
      const checked = await reach(p, ['--check'], old);
      expect(checked).toMatchObject({ code: 1, err: [] });
      expect(checked.out.slice(0, 2)).toEqual(told);

      // The standby alone in B, and a side without a record.
      await bring(p, 'a', 'A');
      await bring(p, 'b', 'B');
      expect((await init(p)).text).toContain(ONLY_STANDBY);
      expect((await reach(p, ['--check'])).out).toContain(`env main: ${ONLY_STANDBY}`);
      await p.b.query(
        'erp',
        'create table public.kept as select * from staff_reach.record; delete from staff_reach.record',
      );
      const bare = await init(p);
      await p.b.query(
        'erp',
        'insert into staff_reach.record select * from public.kept; drop table public.kept',
      );
      expect(bare.code).toBe(1);
      expect(bare.text).toContain(
        'the standby of "main" has no record of which role holds the staff rights: run pnpm standby:migrate first',
      );
      expect(await snapshot(p)).toEqual(before);
    },
    CASE_MS,
  );

  it(
    'once both are flipped standby:init passes and --check finds nothing',
    async () => {
      const p = pair();
      await bring(p, 'a', 'B');
      const r = await init(p);
      expect(r.code, r.text).toBe(0);
      expect(await reach(p, ['--check'])).toEqual({
        code: 0,
        out: ['env main: B', 'env main standby: B'],
        err: [],
      });
    },
    CASE_MS,
  );

  it(
    'a planned switch refuses it before stage 1, and the old primary still serves',
    async () => {
      const p = pair();
      await bring(p, 'b', 'A');
      const before = await snapshot(p);
      const dry = await change(p, 'planned', '--dry-run');
      expect(dry.code).toBe(1);
      expect(dry.text).toContain(`--dry-run states: ${GIVES_BACK}`);
      expect(dry.lines.at(-1)).toMatch(
        /the switch would be refused \(states\); nothing was changed$/,
      );
      const r = await change(p, 'planned');
      expect(r.code).toBe(1);
      expect(r.lines.at(-1)).toBe(`standby:switch refused: ${GIVES_BACK}`);
      expect(existsSync(r.file)).toBe(false);
      expect(await snapshot(p)).toEqual(before);
      expect(await answer(p, 'a', 'client')).toBe('ok');
      await bring(p, 'b', 'B');
    },
    CASE_MS,
  );

  it(
    'a planned switch to a standby where PUBLIC may make temporary objects is refused in preflight',
    async () => {
      const p = pair();
      await p.b.query('postgres', 'grant temporary on database erp to public');
      const before = await snapshot(p);
      for (const more of [[], ['--dry-run']]) {
        const r = await change(p, 'planned', ...more);
        expect(r.code).toBe(1);
        expect(r.text).toContain(
          'the standby of "main" could not be opened: erp_ops is not a safe ops role (may-create); ' +
            'its owner runs there: REVOKE TEMPORARY ON DATABASE "erp" FROM PUBLIC;',
        );
        expect(r.text).not.toMatch(/standby:switch (preflight|fence) main:/);
        expect(existsSync(r.file)).toBe(false);
      }
      expect(await snapshot(p)).toEqual(before);
      expect(await answer(p, 'a', 'ops')).toBe('ok');
      // The statement it printed is the repair.
      await p.b.query('postgres', 'REVOKE TEMPORARY ON DATABASE "erp" FROM PUBLIC;');
    },
    CASE_MS,
  );

  it(
    'with both in state B the planned switch passes, and erp_ops alone works on the new primary',
    async () => {
      const p = pair();
      const r = await change(p, 'planned');
      expect(r.code, r.text).toBe(0);
      const read = 'select count(*) from tenant.outbox_v2';
      expect(await answer(p, 'b', 'ops', read)).toBe('ok');
      expect(await answer(p, 'b', 'admin', read)).toBe('42501');
      expect(await answer(p, 'a', 'ops')).toBe('42501');
    },
    CASE_MS,
  );
});

describe('a disaster switch of a pair whose sides differ', () => {
  const pair = usePair();
  beforeAll(async () => {
    expect((await init(pair())).code).toBe(0);
    await bring(pair(), 'a', 'B');
    await pair().b.query('postgres', 'grant temporary on database erp to public');
  }, CASE_MS);

  it(
    'goes on and names it in its preflight and its report; so it does a role the opening will refuse',
    async () => {
      const p = pair();
      const stopped = await change(p, 'disaster', '--dry-run');
      expect(stopped.code, stopped.text).toBe(0);
      expect(stopped.text).toContain(
        'the stage open may stop there: erp_ops is not a safe ops role (may-create)',
      );
      await p.b.query('postgres', 'revoke temporary on database erp from public');
      const r = await change(p, 'disaster');
      expect(r.code, r.text).toBe(0);
      expect(r.text).toMatch(
        /standby:switch preflight main: data up to .*; the primary of "main" is/,
      );
      const report = r.text.slice(r.text.indexOf('standby:switch report:'));
      expect(report).toContain(`  Before this switch ${GIVES_BACK}.`);
      const [preflight] = JSON.parse(readFileSync(r.file, 'utf8')).stages;
      expect(preflight.result.main).toMatchObject({ reach: GIVES_BACK });
      expect(preflight.result.main).not.toHaveProperty('openProblems');
    },
    CASE_MS,
  );
});

describe('--revoke and --give-back over a pair', () => {
  const pair = usePair();
  const url = (side: Side) => pair()[side].url('erp', 'migrator');
  const named = (primary: Side, standby: Side) => ({
    MIGRATOR_PLATFORM_DATABASE_URL: url(primary),
    MIGRATOR_TENANT_DATABASE_URL: url(primary),
    STANDBY_URLS: `main=${url(standby)}`,
  });
  const states = async () => {
    const of = async (side: Side) =>
      (await pair()[side].query('erp', 'select state from staff_reach.record'))[0]?.state;
    return [await of('a'), await of('b')];
  };
  /** What the hosts left on `side`: `erp_ops` worked there so many minutes ago, and so did `erp_admin`. */
  const evidence = (side: Side, ops: number, admin?: number) => {
    const row = (role: string, minutes: number) => `
      insert into platform.staff_reach_use (database_id, role, first_at, last_at)
      values ('main', '${role}', now() - interval '9 days', now() - interval '${minutes} minutes')
      on conflict (database_id, role) do update set last_at = excluded.last_at;`;
    return pair()[side].query(
      'erp',
      `${row('erp_ops', ops)}
       ${admin === undefined ? `delete from platform.staff_reach_use where role = 'erp_admin';` : row('erp_admin', admin)}
       insert into platform.job_cursors (name, cursor, updated_at)
       values ('reach.host.cron', json_build_object('build', 'b1', 'databases', json_build_object(
                 'main', json_build_object('role', 'ops', 'state', 'A',
                                           'at', now() - interval '${ops} minutes')))::text, now())
       on conflict (name) do update set cursor = excluded.cursor, updated_at = now();`,
    );
  };
  /** Waits until `side` holds what its primary wrote: whether `erp_admin` has a row. */
  const copied = async (side: Side, admin: boolean) => {
    await expect
      .poll(
        async () =>
          (
            await pair()[side].query(
              'erp',
              `select exists (select from platform.staff_reach_use where role = 'erp_admin') as there`,
            )
          )[0]?.there,
        { timeout: 30_000 },
      )
      .toBe(admin);
  };

  it(
    'before the pair was ever set up: refused in state A, and a new standby follows a primary in state B',
    async () => {
      const p = pair();
      await evidence('a', 3);
      const early = await reach(p, ['--revoke', 'main']);
      expect([early.code, early.out]).toEqual([
        1,
        [
          'env main: refused: neither side of "main" says it is the primary: run pnpm standby:init first',
        ],
      ]);
      expect(await states()).toEqual(['A', 'A']);
      // What standby:init and its refusal ask for: no evidence, for the primary has lost them already.
      await bring(p, 'a', 'B');
      await p.a.query('erp', 'delete from platform.staff_reach_use');
      const follows = await reach(p, ['--revoke', 'main']);
      expect(follows.code, follows.out.join('\n')).toBe(0);
      expect(follows.out.at(-1)).toMatch(/^env main: the standby: state B now/);
      expect(await states()).toEqual(['B', 'B']);
      const ready = await init(p);
      expect(ready.code, ready.text).toBe(0);
      const back = await reach(p, ['--give-back', 'main']);
      expect([back.code, back.out]).toEqual([
        0,
        [
          'env main: the primary: state A now: erp_admin has its rights again',
          'env main: the standby: state A now: erp_admin has its rights again',
        ],
      ]);
      expect(await states()).toEqual(['A', 'A']);
    },
    CASE_MS,
  );

  it(
    'without STANDBY_URLS, without an answer, with two primaries or from a standby alone: refused, nothing changed',
    async () => {
      const p = pair();
      await evidence('a', 3);
      const before = await snapshot(p);
      const refused = async (more: Record<string, string>, reason: string) => {
        for (const argv of [
          ['--revoke', 'main'],
          ['--revoke', 'main', '--dry-run'],
        ]) {
          const r = await reach(p, argv, more);
          expect([r.code, r.out.join('\n')]).toEqual([1, expect.stringContaining(reason)]);
        }
        expect(await states()).toEqual(['A', 'A']);
      };
      await refused({ STANDBY_URLS: '' }, 'it has a standby (standby.state), and STANDBY_URLS');
      await refused(
        { STANDBY_URLS: 'main=postgres://erp_migrator:x@127.0.0.1:1/erp' },
        'no answer from the address of its standby (ECONNREFUSED)',
      );
      await refused(
        { ...named('b', 'a'), STANDBY_URLS: '' },
        'this address leads to a standby, not to the primary that serves',
      );
      expect(await snapshot(p)).toEqual(before);
      await p.b.query('erp', `update standby.state set role = 'primary'`);
      await refused({}, 'both sides of "main" say they are the primary');
      await p.b.query('erp', `update standby.state set role = 'standby'`);
    },
    CASE_MS,
  );

  it(
    'both in one command, the standby first; stopped between the two it is run again',
    async () => {
      const p = pair();
      await evidence('a', 3);
      const dry = await reach(p, ['--revoke', 'main', '--dry-run']);
      expect(dry.code, dry.out.join('\n')).toBe(0);
      expect(dry.out.some((l) => l.startsWith('env main: the standby: would go: '))).toBe(true);
      expect(await states()).toEqual(['A', 'A']);
      // What a stop between the two leaves.
      await bring(p, 'b', 'B');
      const done = await reach(p, ['--revoke', 'main']);
      expect(done.code, done.out.join('\n')).toBe(0);
      expect(await states()).toEqual(['B', 'B']);
      expect((await reach(p, ['--revoke', 'main'])).out).toEqual([
        'env main: done already: state B',
      ]);
      expect((await reach(p, ['--check'])).code).toBe(0);
      expect((await reach(p, ['--give-back', 'main'])).code).toBe(0);
      const whole = await reach(p, ['--revoke', 'main']);
      expect(whole.out.filter((l) => l.includes('state B now')).map((l) => l.slice(0, 23))).toEqual(
        ['env main: the standby: ', 'env main: the primary: '],
      );
      expect(await states()).toEqual(['B', 'B']);
      expect((await reach(p, ['--give-back', 'main'])).code).toBe(0);
    },
    CASE_MS,
  );

  it(
    'stopped between the two, and erp_admin worked there since: --revoke refuses, --give-back leads back',
    async () => {
      const p = pair();
      await evidence('a', 3, 3);
      await bring(p, 'b', 'B');
      const refused = await reach(p, ['--revoke', 'main']);
      expect(refused.code).toBe(1);
      expect(refused.out.join('\n')).toContain('erp_admin worked here 3 minutes ago');
      expect(await states()).toEqual(['A', 'B']);
      const back = await reach(p, ['--give-back', 'main']);
      expect([back.code, back.out]).toEqual([
        0,
        [
          'env main: the primary: done already: state A',
          'env main: the standby: state A now: erp_admin has its rights again',
        ],
      ]);
      expect(await states()).toEqual(['A', 'A']);
    },
    CASE_MS,
  );

  it(
    'a give-back without the standby gives back the primary, names the standby and exits 1; run again it ends',
    async () => {
      const p = pair();
      const both = async () => {
        await bring(p, 'a', 'B');
        await bring(p, 'b', 'B');
      };
      await both();
      const alone = await reach(p, ['--give-back', 'main'], { STANDBY_URLS: '' });
      expect(alone.code).toBe(1);
      expect(alone.out.at(-1)).toContain('its standby is still in state B');
      expect(await states()).toEqual(['A', 'B']);
      expect((await reach(p, ['--give-back', 'main'])).code).toBe(0);
      expect(await states()).toEqual(['A', 'A']);
      await both();
      const gone = await reach(p, ['--give-back', 'main'], {
        STANDBY_URLS: 'main=postgres://erp_migrator:x@127.0.0.1:1/erp',
      });
      expect(gone.code).toBe(1);
      expect(gone.out.at(-1)).toContain('its standby did not answer (ECONNREFUSED)');
      expect(await states()).toEqual(['A', 'B']);
      expect((await reach(p, ['--give-back', 'main'])).code).toBe(0);
      expect(await states()).toEqual(['A', 'A']);
    },
    CASE_MS,
  );

  it(
    'variables that name the sides from before a switch: the evidence of the side that serves decides',
    async () => {
      const p = pair();
      const swapped = named('b', 'a');
      // The side that serves says erp_admin worked there; the other one, by its own rows, does not.
      await evidence('a', 3, 3);
      await copied('b', true);
      await p.b.query('erp', `delete from platform.staff_reach_use where role = 'erp_admin'`);
      const wrong = await reach(p, ['--revoke', 'main'], swapped);
      expect(wrong.code).toBe(1);
      expect(wrong.out.join('\n')).toContain('erp_admin worked here 3 minutes ago');
      expect(await states()).toEqual(['A', 'A']);
      await evidence('a', 3);
      const right = await reach(p, ['--revoke', 'main'], swapped);
      expect(right.code, right.out.join('\n')).toBe(0);
      expect(right.out.filter((l) => l.includes('state B now')).map((l) => l.slice(0, 23))).toEqual(
        ['env main: the standby: ', 'env main: the primary: '],
      );
      expect(await states()).toEqual(['B', 'B']);
      expect((await reach(p, ['--give-back', 'main'], swapped)).code).toBe(0);
      expect(await states()).toEqual(['A', 'A']);
    },
    CASE_MS,
  );

  it(
    'the platform written in another way than main, and a registry whose named side is gone: the side that serves is read',
    async () => {
      const p = pair();
      await evidence('a', 3);
      // Before a switch the platform and main were one database here; both names lead to the standby now.
      const swapped = {
        ...named('b', 'a'),
        MIGRATOR_PLATFORM_DATABASE_URL: `${url('b')}?application_name=operator`,
      };
      const dry = await reach(p, ['--revoke', 'main', '--dry-run'], swapped);
      expect(dry.code, dry.out.join('\n')).toBe(0);
      const lost = 'postgres://erp_migrator:x@127.0.0.1:1/erp';
      expect(
        await reach(p, ['--give-back', 'nowhere'], {
          ...named('b', 'a'),
          MIGRATOR_PLATFORM_DATABASE_URL: lost,
          MIGRATOR_TENANT_DATABASE_URL: lost,
        }),
      ).toEqual({
        code: 1,
        out: ['env nowhere: refused: neither the environment nor the registry has this database'],
        err: [],
      });
      expect(await states()).toEqual(['A', 'A']);
    },
    CASE_MS,
  );

  it(
    '--state ends when a side takes the question and never answers, and tells the other',
    async () => {
      const p = pair();
      const holder = connect(url('b'));
      try {
        await holder.begin(async (tx) => {
          await tx.unsafe('lock table staff_reach.record in access exclusive mode');
          expect(await reach(p, ['--state'])).toEqual({
            code: 1,
            out: ['env main: A', 'env main standby: not read (NO_ANSWER)'],
            err: [],
          });
        });
      } finally {
        await holder.end({ timeout: 5 });
      }
    },
    CASE_MS,
  );
});
