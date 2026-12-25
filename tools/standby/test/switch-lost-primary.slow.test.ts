// The switch-over when the old primary is lost or cannot be fenced (TS7AS11a; tools/standby/
// switch.mjs, docs/design/part-31.md 2.7), on private clusters:
//   (a) planned, stopped after `detach`: an old primary that lets an application role in again
//       refuses the opening; then it is killed and the switch resumed: exit 0, `b` is the primary, no
//       acknowledged write is lost, `recheck` is `unreachable` and the report names the cleanup; `a`
//       started again still refuses the application roles (42501), and the cleanup takes it;
//   (b) disaster, with an old primary whose erp_admin keeps a way in through a membership: the fence
//       is `failed`, never `fenced` or `unreachable`, and the switch goes on. Before it, the mark of
//       a `standby:migrate` run that has not finished refuses a planned switch, and the disaster
//       switch's report names its files.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import { runCleanup } from '../cleanup.mjs';
import { loadStandbyConfig } from '../config.mjs';
import { waitFor } from '../pg-local.mjs';
import { standbyInit } from '../setup.mjs';
import { runSwitch } from '../switch.mjs';
import { subscriptionName } from '../sync.mjs';
import { usePair } from './support.ts';

const CASE_MS = 240_000;
const INIT_MS = 180_000;
const WAIT_MS = 60_000;
const SYNTH = [
  'set role erp_migrator',
  'create schema synth',
  'create table synth.items (id bigserial primary key, note text not null)',
  'grant usage on schema synth to erp_client',
  'grant select, insert on synth.items to erp_client',
  'grant usage on sequence synth.items_id_seq to erp_client',
  'reset role',
].join('; ');

type Pair = ReturnType<ReturnType<typeof usePair>>;
type State = { stages: { id: string; result: Record<string, Record<string, unknown>> }[] };

const folders: string[] = [];
afterAll(() => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});
function stateFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'standby-lost-primary-'));
  folders.push(dir);
  return join(dir, 'state.json');
}
const resultOf = (file: string, id: string) =>
  (JSON.parse(readFileSync(file, 'utf8')) as State).stages.find((s) => s.id === id)?.result.main;

const envOf = (p: Pair): Record<string, string> => ({ ...p.primaryEnv, ...p.standbyVars });

async function prepare(p: Pair): Promise<void> {
  await Promise.all([p.a.query('erp', SYNTH), p.b.query('erp', SYNTH)]);
  await standbyInit(loadStandbyConfig(envOf(p)), { log: () => {}, timeoutMs: INIT_MS });
}

async function switchPair(p: Pair, argv: string[], stopAfter?: string) {
  const lines: string[] = [];
  const code = await runSwitch({
    argv,
    env: envOf(p),
    log: (l: string) => lines.push(l),
    stopAfter,
  });
  return { code, text: lines.join('\n') };
}

/** The error code of connecting with `url` and running one statement, or `ok`. */
async function refusal(url: string): Promise<string> {
  const sql = postgres(url, { max: 1, onnotice: () => {}, connect_timeout: 5 });
  try {
    await sql`select 1`;
    return 'ok';
  } catch (e) {
    return String((e as { code?: string }).code ?? 'unknown');
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
}

/** Writes rows as erp_client, one after another, until an error; the ids the server acknowledged. */
function startWriter(url: string) {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  const acked: string[] = [];
  const done = (async () => {
    try {
      for (;;) {
        const [row] =
          await sql`insert into synth.items (note) values ('load') returning id::text as id`;
        acked.push(row?.id);
      }
    } catch {
      // The fence ended the connection.
    } finally {
      await sql.end({ timeout: 1 }).catch(() => {});
    }
  })();
  return { acked, done };
}

describe('(a) the old primary lost after the detach of a planned switch', () => {
  const pair = usePair();

  it(
    'opens the standby on --resume, loses no acknowledged write, and the old primary stays fenced',
    async () => {
      const p = pair();
      await prepare(p);
      const file = stateFile();
      const resume = ['--planned', '--resume', '--confirm', 'main', '--state', file];
      const writer = startWriter(p.a.url('erp', 'client'));
      await waitFor(() => writer.acked.length >= 30, {
        timeoutMs: WAIT_MS,
        label: 'the writer to start',
      });
      const first = await switchPair(
        p,
        ['--planned', '--confirm', 'main', '--state', file],
        'detach',
      );
      expect(first.code, first.text).toBe(0);
      await writer.done;
      expect(resultOf(file, 'fence')).toMatchObject({ result: 'fenced' });

      // It answers and lets the application roles in: judged as before, the standby stays closed.
      await p.a.query('postgres', 'grant connect on database erp to public');
      const refused = await switchPair(p, resume);
      expect(refused.code).toBe(1);
      expect(refused.text).toMatch(
        /stopped at open of "main": the old primary of "main" lets erp_/,
      );
      expect(await refusal(p.b.url('erp', 'client'))).toBe('42501');
      await p.a.query('postgres', 'revoke connect on database erp from public');

      await p.a.kill();
      const second = await switchPair(p, resume);
      expect(second.code, second.text).toBe(0);
      expect(resultOf(file, 'open')).toMatchObject({ result: 'opened', recheck: 'unreachable' });
      expect(second.text).toMatch(/open main: opened; old primary unreachable/);
      expect(second.text).toMatch(
        /it had been fenced\. Before it serves again, run: pnpm standby:cleanup --old-primary main/,
      );
      expect(await p.b.query('erp', 'select role, pair from standby.state')).toEqual([
        { role: 'primary', pair: 'main' },
      ]);
      expect(await refusal(p.b.url('erp', 'client'))).toBe('ok');
      const [{ missing }] = await p.b.query(
        'erp',
        `select count(*)::int as missing from unnest('{${writer.acked.join(',')}}'::bigint[]) as x(id)
          where not exists (select 1 from synth.items i where i.id = x.id)`,
      );
      expect(writer.acked.length).toBeGreaterThanOrEqual(30);
      expect(missing).toBe(0);

      // The old primary comes back as it was: nobody writes to two databases.
      await p.a.restart();
      expect(await refusal(p.a.url('erp', 'client'))).toBe('42501');
      expect(await refusal(p.a.url('erp', 'admin'))).toBe('42501');
      const lines: string[] = [];
      const cleaned = await runCleanup({
        argv: ['--old-primary', 'main'],
        env: envOf(p),
        log: (l: string) => lines.push(l),
      });
      expect(cleaned, lines.join('\n')).toBe(0);
      expect(await p.a.query('erp', 'select role, pair from standby.state')).toEqual([
        { role: 'standby', pair: 'main' },
      ]);
    },
    CASE_MS,
  );
});

describe('(b) a disaster switch with an old primary that cannot be fenced', () => {
  const pair = usePair();

  it(
    'records failed, warns that it may still take writes, and names the files of an unfinished migration run',
    async () => {
      const p = pair();
      await prepare(p);
      const mark = JSON.stringify({ phase: 'purged', files: ['tenant/3199_seeds.sql'] });
      await p.b.query('erp', `comment on subscription ${subscriptionName('main')} is '${mark}'`);
      const plannedFile = stateFile();
      for (const extra of [['--dry-run'], ['--confirm', 'main', '--state', plannedFile]]) {
        const planned = await switchPair(p, ['--planned', ...extra]);
        expect(planned.code).toBe(1);
        expect(planned.text).toMatch(/lacks rows its applied migrations seed \(tenant\/3199_seeds/);
        expect(planned.text).toMatch(/run pnpm standby:migrate, then switch/);
      }
      expect(existsSync(plannedFile)).toBe(false);
      expect(await refusal(p.a.url('erp', 'client'))).toBe('ok');

      // erp_backup may connect to a fenced database, so its member erp_admin may too.
      await p.a.query('postgres', 'grant erp_backup to erp_admin');
      const file = stateFile();
      const r = await switchPair(p, ['--disaster', '--confirm', 'main', '--state', file]);
      expect(r.code, r.text).toBe(0);
      expect(resultOf(file, 'fence')).toMatchObject({
        result: 'failed',
        reason: expect.stringMatching(/leaves erp_admin able to connect/),
      });
      expect(r.text).toMatch(/fence main: failed .*it is up and may still take writes/);
      expect(r.text).toMatch(
        /The old primary of "main" was not fenced .*: it is up and may still take writes, so stop its writers now/,
      );
      expect(r.text).toMatch(
        /standby of "main" lacks rows its applied migrations seed.*tenant\/3199_seeds\.sql/,
      );
      expect(await refusal(p.b.url('erp', 'client'))).toBe('ok');
    },
    CASE_MS,
  );
});
