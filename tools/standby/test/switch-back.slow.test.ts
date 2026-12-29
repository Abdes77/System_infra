// The round trip of design 2.9 on private clusters (tools/standby/cleanup.mjs, switch.mjs, setup.mjs):
// one migrated pair, `a` the primary and `b` its standby, with a table `synth.items` that writers as
// erp_client fill, each recording the ids the database acknowledged.
//   1. a writer on `a`; its rows reach `b`; `a.kill()`; a disaster switch opens `b`;
//   2. `a.restart()`: before the cleanup erp_client can still connect to `a` (the danger); after
//      `pnpm standby:cleanup --old-primary main` it gets 42501, `a` has no publication and no
//      `erp_standby_` slot and its role is `standby`; a second cleanup changes nothing; with the
//      variables swapped the cleanup is refused (it would fence the live primary);
//   3. the variables swapped (`a` is now the standby of `b`): `standby:init` without `--rebuild` is
//      refused, with it `a` is rebuilt and streams;
//   4. a writer on `b`; a planned switch back to `a`; every id acknowledged on `b` before the fence,
//      and every id of step 1, is on `a`; afterwards `b` is fenced, has no publication and no slot,
//      and its role is `standby`.
// Every switch runs with `targets: []`, `--driver local` and STANDBY_AFTER_SWITCH set: no hosting.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import { runCleanup } from '../cleanup.mjs';
import { loadStandbyConfig } from '../config.mjs';
import { waitFor } from '../pg-local.mjs';
import { standbyInit } from '../setup.mjs';
import { standbyStatus } from '../status.mjs';
import { runSwitch } from '../switch.mjs';
import { usePair } from './support.ts';

const CASE_MS = 480_000;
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
/** Set explicitly: with no hosting target the after-commands never run. */
const AFTER = { STANDBY_AFTER_SWITCH: 'standby:status' };

type Pair = ReturnType<ReturnType<typeof usePair>>;
type Cluster = Pair['a'];
type State = { stages: { id: string; result: Record<string, Record<string, unknown>> }[] };

const folders: string[] = [];
afterAll(() => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});
function stateFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'standby-switch-back-'));
  folders.push(dir);
  return join(dir, 'state.json');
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

/** A writer as erp_client at `url` that records every id the database acknowledged. */
function startWriter(url: string, note: string) {
  const acked: string[] = [];
  let error: string | undefined;
  let stop = false;
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  const running = (async () => {
    while (!stop) {
      try {
        const [row] =
          await sql`insert into synth.items (note) values (${note}) returning id::text as id`;
        acked.push(row.id);
      } catch (e) {
        error = String((e as { code?: string }).code ?? 'unknown');
        return;
      }
      await new Promise((done) => setTimeout(done, 2));
    }
  })();
  return {
    acked,
    error: () => error,
    async stop() {
      stop = true;
      await running;
      await sql.end({ timeout: 1 }).catch(() => {});
    },
  };
}

/** How many of `ids` the cluster's `synth.items` lacks (as superuser). */
async function missing(c: Cluster, ids: string[]): Promise<number> {
  const [{ n }] = await c.query(
    'erp',
    `select count(*)::int as n from unnest('{${ids.join(',')}}'::bigint[]) as x(id)
      where not exists (select 1 from synth.items i where i.id = x.id)`,
  );
  return n;
}

/** What the cleanup is about on one cluster: its role, publication, slots and grants. */
async function oldPrimaryFacts(c: Cluster) {
  const [state] = await c.query(
    'erp',
    'select role, pair, changed_at::text as "changedAt" from standby.state',
  );
  const [pub] = await c.query(
    'erp',
    "select count(*)::int as n from pg_publication where pubname = 'erp_standby'",
  );
  const [slots] = await c.query(
    'erp',
    "select count(*)::int as n from pg_replication_slots where slot_name like 'erp\\_standby\\_%'",
  );
  const [acl] = await c.query(
    'erp',
    'select datacl::text as acl from pg_database where datname = current_database()',
  );
  return {
    role: state.role,
    pair: state.pair,
    changedAt: state.changedAt,
    publications: pub.n,
    slots: slots.n,
    acl: acl.acl,
  };
}

async function cleanup(env: Record<string, string>) {
  const lines: string[] = [];
  const code = await runCleanup({
    argv: ['--old-primary', 'main'],
    env,
    log: (l: string) => lines.push(l),
  });
  return { code, text: lines.join('\n') };
}

async function switchPair(env: Record<string, string>, mode: string, file: string) {
  const lines: string[] = [];
  const code = await runSwitch({
    argv: [mode, '--confirm', 'main', '--state', file, '--driver', 'local'],
    env,
    targets: [],
    log: (l: string) => lines.push(l),
  });
  return { code, text: lines.join('\n') };
}

describe('the switch back after a disaster', () => {
  const pair = usePair();

  it(
    'cleans the returned old primary, rebuilds it as the standby and switches back losing no acknowledged row',
    async () => {
      const p = pair();
      const { a, b } = p;
      await Promise.all([a.query('erp', SYNTH), b.query('erp', SYNTH)]);
      const forward = { ...p.primaryEnv, ...p.standbyVars, ...AFTER };
      await standbyInit(loadStandbyConfig(forward), { log: () => {}, timeoutMs: INIT_MS });

      // 1. Writes on a, copied to b; a is lost; the disaster switch opens b.
      const onA = startWriter(a.url('erp', 'client'), 'on a');
      await waitFor(() => onA.acked.length >= 30, {
        timeoutMs: WAIT_MS,
        label: 'the writer on a to start',
      });
      await onA.stop();
      expect(onA.error()).toBeUndefined();
      await waitFor(async () => (await missing(b, onA.acked)) === 0, {
        timeoutMs: WAIT_MS,
        label: 'the rows of a to reach b',
      });
      await a.kill();
      const disaster = await switchPair(forward, '--disaster', stateFile());
      expect(disaster.code, disaster.text).toBe(0);
      expect(disaster.text).toContain('pnpm standby:cleanup --old-primary main once it is back');
      const [opened] = await b.query('erp', 'select role, pair from standby.state');
      expect(opened).toMatchObject({ role: 'primary', pair: 'main' });

      // 2. a comes back still open to the application, with its publication and slot.
      await a.restart();
      expect(await refusal(a.url('erp', 'client'))).toBe('ok');
      const returned = await oldPrimaryFacts(a);
      expect(returned).toMatchObject({ role: 'primary', pair: 'main', publications: 1, slots: 1 });

      const first = await cleanup(forward);
      expect(first.code, first.text).toBe(0);
      expect(first.text).toMatch(
        /the old primary of "main" was cleaned up: fence set, \d+ connection\(s\) ended, publication dropped, slot erp_standby_main dropped, role standby \(was primary\)/,
      );
      expect(await refusal(a.url('erp', 'client'))).toBe('42501');
      expect(await refusal(a.url('erp', 'admin'))).toBe('42501');
      const cleaned = await oldPrimaryFacts(a);
      expect(cleaned).toMatchObject({ role: 'standby', pair: 'main', publications: 0, slots: 0 });

      const second = await cleanup(forward);
      expect(second.code, second.text).toBe(0);
      expect(second.text).toMatch(/was cleaned up already .*; nothing changed/);
      expect(await oldPrimaryFacts(a)).toEqual(cleaned);

      // 3. The variables swapped: a is the standby of b. The cleanup now refuses (b is live).
      const back = {
        ...p.standbyEnv,
        STANDBY_URLS: `main=${a.url('erp', 'migrator')}`,
        STANDBY_REPLICATOR_URLS: `main=${a.url('erp', 'replicator')}`,
        STANDBY_SOURCE_URLS: `main=${b.url('erp', 'replicator')}`,
        ...AFTER,
      };
      const wrong = await cleanup(back);
      expect(wrong.code, wrong.text).toBe(1);
      expect(wrong.text).toMatch(/has not been opened as the primary of this pair/);
      expect(await refusal(b.url('erp', 'client'))).toBe('ok');

      const backConfig = loadStandbyConfig(back);
      await expect(standbyInit(backConfig, { log: () => {}, timeoutMs: INIT_MS })).rejects.toThrow(
        /a standby without its subscription; run pnpm standby:init --rebuild/,
      );
      const rebuilt = await standbyInit(backConfig, {
        rebuild: true,
        log: () => {},
        timeoutMs: INIT_MS,
      });
      expect(rebuilt).toEqual([{ name: 'main', outcome: 'rebuilt' }]);
      await waitFor(async () => (await standbyStatus(backConfig.pairs[0])).state === 'streaming', {
        timeoutMs: WAIT_MS,
        label: 'a to stream b',
      });
      expect(await refusal(a.url('erp', 'client'))).toBe('42501');

      // 4. Writes on b during a planned switch back to a.
      const onB = startWriter(b.url('erp', 'client'), 'on b');
      await waitFor(() => onB.acked.length >= 30, {
        timeoutMs: WAIT_MS,
        label: 'the writer on b to start',
      });
      const file = stateFile();
      const planned = await switchPair(back, '--planned', file);
      await onB.stop();
      expect(planned.code, planned.text).toBe(0);
      // The fence ended the writer: its last statement failed.
      expect(onB.error()).toBeDefined();
      expect(onB.acked.length).toBeGreaterThanOrEqual(30);
      expect(await missing(a, onB.acked)).toBe(0);
      expect(await missing(a, onA.acked)).toBe(0);

      const state = JSON.parse(readFileSync(file, 'utf8')) as State;
      expect(state.stages.map((s) => s.id)).not.toContain('cleanup');
      expect(state.stages.find((s) => s.id === 'open')?.result.main?.oldPrimary).toMatchObject({
        result: 'cleaned',
        fence: 'already',
        publication: 'dropped',
        slot: 'dropped',
        role: 'standby',
        was: 'primary',
      });
      expect(planned.text).toContain('the old primary of "main" was cleaned up');
      expect(planned.text).not.toContain('The replication slot erp_standby_main stays');

      expect(await refusal(b.url('erp', 'client'))).toBe('42501');
      expect(await refusal(b.url('erp', 'admin'))).toBe('42501');
      expect(await oldPrimaryFacts(b)).toMatchObject({
        role: 'standby',
        pair: 'main',
        publications: 0,
        slots: 0,
      });
      const [primaryAgain] = await a.query('erp', 'select role, pair from standby.state');
      expect(primaryAgain).toMatchObject({ role: 'primary', pair: 'main' });
      expect(await refusal(a.url('erp', 'client'))).toBe('ok');
    },
    CASE_MS,
  );
});
