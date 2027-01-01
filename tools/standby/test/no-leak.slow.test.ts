// KSB5 on a real pair (docs/design/part-31.md 5.1; the fast part is no-leak.test.ts): the marker is the
// password of erp_replicator and erp_migrator, so PostgreSQL itself stores it (the subscription) and the
// servers answer with it in play. Everything the commands print, on either stream, and write is
// searched: `standby:check`, `standby:migrate` before the first `standby:init`, `init`, `status`, `watch
// --once`, a run of `migrate` that fails and leaves its mark, a planned switch with the driver `local`
// and `--log`, `cleanup`; then the errors of a refused password and of a name that does not resolve.
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { migrate } from '../../../packages/db/src/migrate.ts';
import { runCleanup } from '../cleanup.mjs';
import { readTargets } from '../hosting.mjs';
import { standbyMigrate } from '../migrate.mjs';
import { runCheck } from '../roles.mjs';
import { runInit } from '../setup.mjs';
import { runStatus } from '../status.mjs';
import { runSwitch } from '../switch.mjs';
import { runResume, runWatch } from '../watch.mjs';
import { captureOutput, leaksOf, usePair } from './support.ts';

const CASE_MS = 240_000;
const hex = randomBytes(8).toString('hex');
const MARKER = `Mk${hex}/+=,`;
const SHORT = `Mk${hex}`;
const pair = usePair({ passwords: { replicator: MARKER, migrator: MARKER } });

const root = mkdtempSync(join(tmpdir(), 'standby-leak-slow-'));
mkdirSync(join(root, 'docs'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function env(overrides: Record<string, string> = {}): Record<string, string> {
  const p = pair();
  const values: Record<string, string> = {};
  for (const target of ['client', 'admin']) {
    for (const name of ['PLATFORM_DATABASE_URL', 'TENANT_DATABASE_URL']) {
      values[`SWITCH_${target.toUpperCase()}_${name}`] = p.b.url('erp', target);
      values[`SWITCH_ADMIN_OPS_${name}`] = p.b.url('erp', 'ops');
    }
  }
  return {
    ...p.primaryEnv,
    ...p.standbyVars,
    ...values,
    VERCEL_TOKEN: `vt-${MARKER}`,
    APP_DOMAIN: 'example.test',
    ...overrides,
  };
}

/** Runs a command as the command line does (nothing passed to log), and searches what it printed. */
async function clean(run: () => Promise<number>, code: number) {
  const r = await captureOutput(run);
  expect(r.value, r.text).toBe(code);
  expect(r.text.trim()).not.toBe('');
  expect(leaksOf(r.text, SHORT)).toEqual([]);
  return r.text.trimEnd();
}

describe('no secret in what the commands print and write on a real pair (KSB5)', () => {
  it(
    'from the first migrate to the cleanup after a planned switch',
    async () => {
      const e = env();
      const lastOf = (text: string) => text.split('\n').at(-1);
      expect(await clean(() => runCheck({ env: e }), 0)).toBe('standby:check ok main');
      expect(lastOf(await clean(() => standbyMigrate({ env: e }), 0))).toMatch(
        /; not set up yet: main, run pnpm standby:init$/,
      );
      expect(await clean(() => runInit({ env: e }), 0)).toMatch(/the standby streams/);
      expect(await clean(() => runWatch({ argv: ['--once'], env: e }), 0)).toMatch(
        /"state":"streaming"/,
      );
      for (const argv of [[], ['--json']]) await clean(() => runStatus({ argv, env: e }), 0);
      await clean(() => runResume({ env: e }), 0);

      // The stored connection string holds the marker; the application roles may not read it.
      const [stored] = await pair().b.query('erp', 'select subconninfo from pg_subscription');
      expect(stored?.subconninfo).toContain(encodeURIComponent(MARKER));
      const readers = await pair().b.query(
        'erp',
        `select rolname from pg_roles where rolname ~ '^erp_(client|admin|dispatch|ops)$'
            and has_column_privilege(oid, 'pg_catalog.pg_subscription', 'subconninfo', 'select')`,
      );
      expect(readers).toEqual([]);

      // A run that fails at the primaries leaves its mark: a comment every role can read.
      const migrateFn = async (o: Parameters<typeof migrate>[0]) => {
        if (o?.env === e) throw new Error(`could not migrate ${e.MIGRATOR_TENANT_DATABASE_URL}`);
        return migrate(o);
      };
      await clean(() => standbyMigrate({ env: e, migrateFn }), 1);
      await pair().b.query(
        'erp',
        `do $$ begin execute format('comment on subscription erp_standby_main is %L',
           '{"phase":"purged","files":["tenant/3101_standby.sql"]}'); end $$`,
      );
      await clean(() => runResume({ env: e }), 0);
      await clean(() => runSwitch({ argv: ['--planned', '--dry-run'], env: e, cwd: root }), 1);
      await clean(() => standbyMigrate({ env: e }), 0);
      const [{ marks }] = await pair().b.query(
        'erp',
        "select count(*)::int as marks from pg_description where classoid = 'pg_subscription'::regclass",
      );
      expect(marks).toBe(0);

      const applied: string[] = [];
      const state = join(root, 'switch.json');
      const report = await clean(
        () =>
          runSwitch({
            argv: [
              '--planned',
              ...['--confirm', 'main', '--state', state, '--driver', 'local', '--log'],
            ],
            env: e,
            cwd: root,
            root,
            targets: readTargets(),
            hosting: {
              local: async (target: { name: string }) => applied.push(target.name),
              healthFetch: async () => new Response('{}', { status: 200 }),
            },
          }),
        0,
      );
      expect(report).toMatch(/KSB3 row appended/);
      expect(applied).toEqual(['client', 'admin']);
      expect(leaksOf(readFileSync(state, 'utf8'), SHORT)).toEqual([]);
      const rows = readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8');
      expect(rows).toMatch(/KSB3/);
      expect(leaksOf(rows, SHORT)).toEqual([]);
      expect(await clean(() => runCleanup({ argv: ['--old-primary', 'main'], env: e }), 0)).toMatch(
        /was cleaned up already/,
      );
      const comments = await pair().b.query('erp', 'select description from pg_description');
      expect(leaksOf(JSON.stringify(comments), SHORT)).toEqual([]);
    },
    CASE_MS,
  );

  it(
    'a refused password and a name that does not resolve',
    async () => {
      const wrong = (url: string) => url.replace(encodeURIComponent(MARKER), `x${SHORT}`);
      const away = (url: string) =>
        `${url.replace(/@127\.0\.0\.1:\d+/, '@nowhere.invalid:5432')}?connect_timeout=2`;
      for (const change of [wrong, away]) {
        const e = Object.fromEntries(
          Object.entries(env()).map(([name, value]) => [
            name,
            /URLS?$/.test(name) ? change(value) : value,
          ]),
        );
        await clean(() => runCheck({ env: e }), 1);
        await clean(() => runInit({ env: e }), 1);
        await clean(() => standbyMigrate({ env: e }), 1);
        await clean(() => runStatus({ env: e }), 1);
        await clean(() => runWatch({ argv: ['--once'], env: e }), 1);
        await clean(() => runResume({ env: e }), 1);
        await clean(() => runCleanup({ argv: ['--old-primary', 'main'], env: e }), 1);
        for (const mode of ['--disaster', '--planned']) {
          await clean(() => runSwitch({ argv: [mode, '--confirm', 'main'], env: e, cwd: root }), 1);
        }
      }
    },
    CASE_MS,
  );
});
