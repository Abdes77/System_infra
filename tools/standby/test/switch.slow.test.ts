// The switch-over on private clusters (tools/standby/switch.mjs, docs/design/part-31.md 2.7, 5.1), one
// migrated pair per case, each set up with `standbyInit` and a table `synth.items` with an owned
// sequence (one row far above the sequence's value) and an unowned sequence `synth.loose`:
//   (a) disaster: after `a.kill()` the fence reads `unreachable`, the standby opens, erp_client and
//       erp_admin connect to it and pass the role check, and every owned sequence is past its
//       column's maximum plus the margin (the unowned one 100,000 past its value);
//   (b) planned: a writer as erp_client records the ids the old primary acknowledged; afterwards the
//       old primary refuses erp_client and erp_admin at connect (42501), the final beat arrived, and
//       every acknowledged id is on the new primary;
//   (c) planned with `stopAfter: 'detach'`, then `--resume`: the same end state as (b), each stage
//       recorded once.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import { unsafeRoleReason } from '../../../packages/db/src/role-safety.ts';
import { DEFAULT_SEQUENCE_MARGIN, loadStandbyConfig } from '../config.mjs';
import { waitFor } from '../pg-local.mjs';
import { standbyInit } from '../setup.mjs';
import { runSwitch } from '../switch.mjs';
import { usePair } from './support.ts';

const CASE_MS = 240_000;
const INIT_MS = 180_000;
const WAIT_MS = 60_000;
const SYNTH = [
  'set role erp_migrator',
  'create schema synth',
  'create table synth.items (id bigserial primary key, note text not null)',
  'create sequence synth.loose',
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
  const dir = mkdtempSync(join(tmpdir(), 'standby-switch-slow-'));
  folders.push(dir);
  return join(dir, 'state.json');
}

const envOf = (p: Pair): Record<string, string> => ({ ...p.primaryEnv, ...p.standbyVars });

/** The synthetic tables on both sides, the standby set up, rows copied; the unowned sequence's value. */
async function prepare(p: Pair): Promise<{ loose: bigint }> {
  await Promise.all([p.a.query('erp', SYNTH), p.b.query('erp', SYNTH)]);
  const config = loadStandbyConfig(envOf(p));
  await standbyInit(config, { log: () => {}, timeoutMs: INIT_MS });
  await p.a.query(
    'erp',
    "insert into synth.items (note) select 'seed' from generate_series(1, 20); insert into synth.items (id, note) values (5000, 'far'); select nextval('synth.loose') from generate_series(1, 7)",
  );
  await waitFor(
    async () => {
      const [row] = await p.b.query('erp', 'select count(*)::int as n from synth.items');
      return row.n === 21;
    },
    { timeoutMs: WAIT_MS, label: 'the rows to reach the standby' },
  );
  // The standby's own copy of the unowned sequence (sequences are copied by standbySync, not live).
  await p.b.query('erp', "select setval('synth.loose', 7)");
  // Before the switch the standby refuses the application roles.
  expect(await refusal(p.b.url('erp', 'client'))).toBe('42501');
  return { loose: 7n };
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

/** Connects as the role of `kind` and checks it over its own connection: null when it is safe. */
async function checkOverOwnConnection(p: Pair, kind: 'client' | 'admin' | 'ops') {
  const sql = postgres(p.b.url('erp', kind), { max: 1, onnotice: () => {} });
  try {
    const [{ role }] = await sql`select current_user as role`;
    return { role, reason: await unsafeRoleReason(sql, role, kind) };
  } finally {
    await sql.end({ timeout: 1 });
  }
}

/** Every owned sequence of the standby with its value and its column's maximum (as superuser). */
async function ownedSequences(p: Pair) {
  const rows = await p.b.query(
    'erp',
    `select quote_ident(n.nspname) || '.' || quote_ident(s.relname) as seq,
            quote_ident(tn.nspname) || '.' || quote_ident(t.relname) as tbl,
            quote_ident(a.attname) as col
       from pg_class s
       join pg_namespace n on n.oid = s.relnamespace
       join pg_depend d on d.classid = 'pg_class'::regclass and d.objid = s.oid
        and d.refclassid = 'pg_class'::regclass and d.refobjsubid > 0 and d.deptype in ('a', 'i')
       join pg_class t on t.oid = d.refobjid
       join pg_namespace tn on tn.oid = t.relnamespace
       join pg_attribute a on a.attrelid = t.oid and a.attnum = d.refobjsubid
      where s.relkind = 'S'`,
  );
  const out: { seq: string; value: bigint; max: bigint }[] = [];
  for (const r of rows) {
    const [v] = await p.b.query(
      'erp',
      `select (select last_value from ${r.seq})::text as value, coalesce((select max(${r.col}) from ${r.tbl}), 0)::text as max`,
    );
    out.push({ seq: r.seq, value: BigInt(v.value), max: BigInt(v.max) });
  }
  return out;
}

/** The end state of a planned switch of `p` recorded in `file`, as one comparable object. */
async function plannedOutcome(p: Pair, file: string) {
  const state = JSON.parse(readFileSync(file, 'utf8')) as State;
  const [own] = await p.b.query('erp', 'select role, pair from standby.state');
  const [subs] = await p.b.query('erp', 'select count(*)::int as n from pg_subscription');
  const sequences = await ownedSequences(p);
  return {
    stages: state.stages.map((s) => s.id),
    fence: state.stages.find((s) => s.id === 'fence')?.result.main?.result,
    newPrimary: { role: own.role, pair: own.pair, subscriptions: subs.n },
    newPrimaryConnects: {
      client: await refusal(p.b.url('erp', 'client')),
      admin: await refusal(p.b.url('erp', 'admin')),
      ops: await refusal(p.b.url('erp', 'ops')),
    },
    oldPrimaryRefuses: {
      client: await refusal(p.a.url('erp', 'client')),
      admin: await refusal(p.a.url('erp', 'admin')),
      ops: await refusal(p.a.url('erp', 'ops')),
    },
    roleChecks: [
      await checkOverOwnConnection(p, 'client'),
      await checkOverOwnConnection(p, 'admin'),
      await checkOverOwnConnection(p, 'ops'),
    ],
    sequencesPast:
      sequences.length > 0 &&
      sequences.every((s) => s.value >= s.max + BigInt(DEFAULT_SEQUENCE_MARGIN)),
  };
}

async function switchPair(p: Pair, argv: string[], stopAfter?: string) {
  const lines: string[] = [];
  const code = await runSwitch({
    argv,
    env: envOf(p),
    log: (l: string) => lines.push(l),
    stopAfter,
  });
  return { code, lines, text: lines.join('\n') };
}

let plannedEnd: Awaited<ReturnType<typeof plannedOutcome>> | undefined;

describe('(a) a disaster switch after the primary is lost', () => {
  const pair = usePair();

  it(
    'fences nothing it cannot reach, opens the standby safely and moves every sequence past the copy',
    async () => {
      const p = pair();
      const { loose } = await prepare(p);
      const [{ max: copiedMax }] = await p.b.query(
        'erp',
        'select max(id)::text as max from synth.items',
      );
      expect(copiedMax).toBe('5000');
      await p.a.kill();

      const file = stateFile();
      const r = await switchPair(p, ['--disaster', '--confirm', 'main', '--state', file]);
      expect(r.code, r.text).toBe(0);
      const state = JSON.parse(readFileSync(file, 'utf8')) as State;
      expect(state.stages.find((s) => s.id === 'fence')?.result.main?.result).toBe('unreachable');
      expect(state.stages.map((s) => s.id)).not.toContain('final-beat');
      expect(r.text).toMatch(/Lost data/);
      expect(r.text).toMatch(/The old primary of "main" was not fenced/);

      const [own] = await p.b.query('erp', 'select role, pair from standby.state');
      expect(own).toMatchObject({ role: 'primary', pair: 'main' });
      expect(await refusal(p.b.url('erp', 'client'))).toBe('ok');
      expect(await refusal(p.b.url('erp', 'admin'))).toBe('ok');
      expect(await checkOverOwnConnection(p, 'client')).toEqual({
        role: 'erp_client',
        reason: null,
      });
      expect(await checkOverOwnConnection(p, 'admin')).toEqual({ role: 'erp_admin', reason: null });

      const sequences = await ownedSequences(p);
      const items = sequences.find((s) => s.seq === 'synth.items_id_seq');
      expect(items?.value).toBe(5000n + BigInt(DEFAULT_SEQUENCE_MARGIN));
      for (const s of sequences) {
        expect(s.value, s.seq).toBeGreaterThanOrEqual(s.max + BigInt(DEFAULT_SEQUENCE_MARGIN));
      }
      const [{ value }] = await p.b.query(
        'erp',
        'select last_value::text as value from synth.loose',
      );
      expect(BigInt(value)).toBe(loose + 100_000n);
      // The next id the new primary issues is past every copied one.
      const [{ id }] = await p.b.query(
        'erp',
        "insert into synth.items (note) values ('after') returning id::text as id",
      );
      expect(BigInt(id)).toBeGreaterThan(5000n + BigInt(DEFAULT_SEQUENCE_MARGIN));
    },
    CASE_MS,
  );
});

describe('(b) a planned switch under a write load', () => {
  const pair = usePair();

  it(
    'fences the old primary, waits for the final beat and loses no acknowledged write',
    async () => {
      const p = pair();
      await prepare(p);

      const acked: string[] = [];
      let writerError: string | undefined;
      let stop = false;
      const writer = postgres(p.a.url('erp', 'client'), { max: 1, onnotice: () => {} });
      const writing = (async () => {
        while (!stop) {
          try {
            const [row] = await writer`
              insert into synth.items (note) values ('load') returning id::text as id`;
            acked.push(row.id);
          } catch (e) {
            writerError = String((e as { code?: string }).code ?? 'unknown');
            return;
          }
          await new Promise((done) => setTimeout(done, 2));
        }
      })();
      await waitFor(() => acked.length >= 30, { timeoutMs: WAIT_MS, label: 'the writer to start' });

      const file = stateFile();
      const r = await switchPair(p, ['--planned', '--confirm', 'main', '--state', file]);
      stop = true;
      await writing;
      await writer.end({ timeout: 1 }).catch(() => {});
      expect(r.code, r.text).toBe(0);
      // The fence ended the writer: its last statement failed.
      expect(writerError).toBeDefined();

      const state = JSON.parse(readFileSync(file, 'utf8')) as State;
      const beat = state.stages.find((s) => s.id === 'final-beat')?.result.main;
      expect(beat?.seq).toMatch(/^\d+$/);
      const [{ seq }] = await p.b.query('erp', 'select seq::text as seq from standby.heartbeat');
      expect(BigInt(seq)).toBeGreaterThanOrEqual(BigInt(String(beat?.seq)));

      const [{ missing }] = await p.b.query(
        'erp',
        `select count(*)::int as missing from unnest('{${acked.join(',')}}'::bigint[]) as x(id)
          where not exists (select 1 from synth.items i where i.id = x.id)`,
      );
      expect(acked.length).toBeGreaterThanOrEqual(30);
      expect(missing).toBe(0);

      plannedEnd = await plannedOutcome(p, file);
      expect(plannedEnd).toMatchObject({
        fence: 'fenced',
        newPrimary: { role: 'primary', pair: 'main', subscriptions: 0 },
        newPrimaryConnects: { client: 'ok', admin: 'ok', ops: 'ok' },
        oldPrimaryRefuses: { client: '42501', admin: '42501', ops: '42501' },
        roleChecks: [
          { role: 'erp_client', reason: null },
          { role: 'erp_admin', reason: null },
          { role: 'erp_ops', reason: null },
        ],
        sequencesPast: true,
      });
      expect(plannedEnd.stages).toContain('final-beat');
      expect(new Set(plannedEnd.stages).size).toBe(plannedEnd.stages.length);
    },
    CASE_MS,
  );
});

describe('(c) a planned switch stopped after the detach and resumed', () => {
  const pair = usePair();

  it(
    'ends in the state of an uninterrupted switch, each stage recorded once',
    async () => {
      const p = pair();
      await prepare(p);
      const file = stateFile();
      const first = await switchPair(
        p,
        ['--planned', '--confirm', 'main', '--state', file],
        'detach',
      );
      expect(first.code, first.text).toBe(0);
      const half = JSON.parse(readFileSync(file, 'utf8')) as State;
      expect(half.stages.at(-1)?.id).toBe('detach');
      const [own] = await p.b.query('erp', 'select role from standby.state');
      expect(own.role).toBe('standby');
      expect(await refusal(p.b.url('erp', 'client'))).toBe('42501');

      const second = await switchPair(p, [
        '--planned',
        '--resume',
        '--confirm',
        'main',
        '--state',
        file,
      ]);
      expect(second.code, second.text).toBe(0);
      const end = await plannedOutcome(p, file);
      expect(new Set(end.stages).size).toBe(end.stages.length);
      expect(plannedEnd, 'case (b) ran first').toBeDefined();
      expect(end).toEqual(plannedEnd);
    },
    CASE_MS,
  );
});
