// How KTB7 plays its histories: two child processes (tools/kpi/experiments-guard-child.ts) do the steps of a plan, one
// of them may be killed in a call, and after each step the judge gets the answers and the rows. The processes and the
// connection come from tools/kpi/experiments.mjs, which owns the run, its database and its end.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { checkFault, FAULTS } from './guard-faults.mjs';
import { CURRENCIES, historyPlan, newMemory, resolve, SUBJECT } from './guard-histories.mjs';
import { GuardJudge, viewOf } from './guard-judge.mjs';

/** What a run must hold at least, or it says nothing. */
export const GUARD_SIZE = {
  histories: 1000,
  kills: 200,
  stored: 600,
  measured: 100,
  byFigures: 500,
};
/** And at most: histories in which a verdict was given and not stored. */
export const GUARD_MOST_GIVEN = 100;
/** Each of these has to happen in both homes: a list that stops the old version, and what comes of it. */
const SEEN = ['noneBeforeCheck', 'noneAfterReturn', 'stoodIn'];
const AT_ONCE = 4;
const SPARE_CHILDREN = 4;
/** One history at a time has a family, because the mode of a family holds for all its kinds. */
const FAMILIES = ['price', 'plan', 'offer', 'text'];
/** Longer than any call: a hang is a finding. */
const CALL_MS = 20_000;
/** How often a finding is played again on other code before it counts as closed. */
export const REPLAYS = 20;

const n = (value) => value.toLocaleString('en-US');

// ---- The rows

/**
 * All that the judge sees, in one statement, so that no half of a move is in it. Only the harness may ask both schemas
 * at once, as the owner of the tables: its one database holds them both.
 */
const snapshotOf = (schema) => {
  const isTenant = schema === 'tenant';
  const mine = (alias) => (isTenant ? `${alias}.tenant_id = $4::uuid and ` : '');
  const list = (columns, from) => `(select coalesce(jsonb_agg(${columns}), '[]') ${from})`;
  return `select jsonb_build_object(
    'test', (select to_jsonb(e) - 'forecast' from ${schema}.experiments e where ${mine('e')}e.id = $3::uuid),
    'events', ${list(
      `jsonb_build_object('id', v.id, 'event', v.event, 'detail', v.detail, 'origin', v.origin,
         'staffId', v.staff_id, 'at', v.at) order by v.at, v.id`,
      `from ${schema}.experiment_events v where ${mine('v')}v.test_id = $3::uuid
         and v.event not in ('split_counts', 'verdict', 'figures_closed')`,
    )},
    'applies', ${list(
      `jsonb_build_object('id', a.id, 'testId', a.test_id, 'version', a.version, 'before', a.before,
         'after', a.after, 'by', a.by, 'staffId', a.staff_id, 'isUndone', a.undone_at is not null,
         'undoneBy', a.undone_by, 'undoneStaffId', a.undone_staff_id, 'refusedAt', a.undo_refused_at)
         order by a.at, a.id`,
      `from ${schema}.experiment_applies a where ${mine('a')}a.kind = $1 and a.subject = '${SUBJECT}'`,
    )},
    'units', ${list(
      `jsonb_build_object('unit', u.unit, 'version', u.version, 'stage', u.stage, 'counted', u.counted)
         order by u.seen_at, u.unit`,
      `from ${schema}.experiment_units u where ${mine('u')}u.test_id = $3::uuid
         and u.unit not like 'visitor:m%'`,
    )},
    'waiting', (select count(*) from ${schema}.experiment_units u
       where ${mine('u')}u.test_id = $3::uuid and u.counted and u.due_at is not null and $5::boolean),
    'handed', (select max(t.seq) from ${schema}.experiment_totals t
       where ${mine('t')}t.test_id = $3::uuid and t.source = 'other'),
    'measured', (select coalesce(jsonb_object_agg(s.stage, s.goals), '{}') from (
       select g.stage, jsonb_object_agg(g.goal, g.n) as goals from (
         select t.stage, t.goal, sum(t.n) as n from ${schema}.experiment_totals t
          where ${mine('t')}t.test_id = $3::uuid and t.source = 'units' group by t.stage, t.goal) g
        group by g.stage) s),
    'kind', (select to_jsonb(k) from platform.experiment_kinds k where k.kind = $1),
    'family', (select to_jsonb(k) from platform.experiment_kinds k where k.kind = $2),
    'switches', ${list(
      's.scope',
      `from platform.experiment_switches s where s.off
       and s.scope in ('kind:' || $1, 'tenant:' || coalesce($4::uuid::text, ''))`,
    )},
    'touches', ${list(
      `jsonb_build_object('version', c.version, 'code', c.code, 'count', c.count)`,
      `from (select version, code, sum(count)::int as count from platform.experiment_touches
              where kind = $1 and test_id = $3::uuid group by version, code) c`,
    )},
    'things', (select jsonb_object_agg(i.subject, i.ref) from things_of_tests.in_use i where i.kind = $1),
    'feature', (select coalesce((o.features ->> 'experiments.core')::boolean, false)
       from platform.tenant_overrides o where o.tenant_id = $4::uuid)
  ) as raw`;
};
const SNAPSHOTS = { platform: snapshotOf('platform'), tenant: snapshotOf('tenant') };
const NO_TEST = '00000000-0000-0000-0000-000000000000';

async function look(sql, plan, { kind, family, tenantId, testId }) {
  const params = [
    kind,
    `family:${plan.isAutomation ? 'automation' : family}`,
    testId ?? NO_TEST,
    tenantId,
    plan.figures === 'measured',
  ];
  const read = (on) => on.unsafe(SNAPSHOTS[plan.home], params);
  const [{ raw }] =
    tenantId === null
      ? await read(sql)
      : await sql.begin(async (tx) => {
          await tx`select set_config('app.tenant_id', ${tenantId}, true)`;
          return read(tx);
        });
  // Only a history of a platform has a list per currency.
  const currencies = (raw.things?.[CURRENCIES] ?? 'EUR').split(',');
  const { [SUBJECT]: thing } = raw.things ?? {};
  return viewOf({ ...raw, things: { thing } }, { home: plan.home, currencies });
}

/** Until the server has ended what a killed process had begun: a commit that was sent may still be on its way. */
async function untilGone(sql, name) {
  for (let i = 0; i < 500; i += 1) {
    const [{ left }] = await sql`
      select count(*)::int as left from pg_stat_activity where application_name = ${name}`;
    if (left === 0) return;
    await sleep(2);
  }
  throw new Error(`the connections of the killed process ${name} did not end`);
}

/**
 * What the connections of the children wait for: the first thing to know of a call that hangs. When the server takes
 * no more of them the run itself is broken, not the product.
 */
async function waitsIn(sql) {
  const [{ left }] = await sql`
    select current_setting('max_connections')::int - count(*)::int as left from pg_stat_activity
     where backend_type = 'client backend'`;
  if (left <= 5)
    throw new Error(`the database server takes ${left} more connections: a call waited in vain`);
  const rows = await sql`
      select application_name as name, state, wait_event as wait, pg_blocking_pids(pid) as by, pid,
             left(query, 200) as query
        from pg_stat_activity where application_name like 'ktb7-%' and state is distinct from 'idle'`;
  return rows.map((row) => ({ ...row }));
}

// ---- One history

/** How long a call takes, by what it does: the moment of a kill is a part of it. */
class Usual {
  #ms = new Map();
  key = (home, call) => `${home} ${call.do} ${call.way ?? ''}`;
  see(key, ms) {
    this.#ms.set(key, (this.#ms.get(key) ?? ms) * 0.9 + ms * 0.1);
  }
  of(key) {
    return this.#ms.get(key) ?? 10;
  }
}
/** What makes the kind write what is in use. */
const PUTS = ['apply', 'loose', 'undo', 'stop', 'tick'];

/** Plays one history; answers what the judge found, or null, with what happened. */
async function play(
  { pool, keeper, sql, usual, killAfter, trace = () => {} },
  plan,
  family,
  figures,
) {
  const kind = `${plan.isAutomation ? 'automation:' : ''}ktb7.${randomUUID().replaceAll('-', '')}`;
  const { tenantId } = await keeper.get('begin', { head: plan, kind, family });
  const about = { kind, family, tenantId, testId: null };
  const join = async () => {
    const child = await pool.take();
    await child.ask('know', { head: plan, ...about });
    return child;
  };
  const children = await Promise.all([join(), join()]);
  const memory = newMemory();
  let view = await look(sql, plan, about);
  const judge = new GuardJudge(plan, view, memory);
  const did = { kills: 0, landed: 0, puts: 0, planted: 0, given: 0, steps: 0 };
  const kills = [];
  let found = null;
  let now = Date.now() + 60_000;

  /** One side of a step, to its answers or to the kill. */
  const runSide = async (side, calls, mayKill) => {
    const child = children[side];
    const acts = calls.map((call) => ({ call, answer: null, ms: 0 }));
    let killing = null;
    const { afterUse, at } = plan.kill ?? {};
    const key = usual.key(plan.home, calls[0]);
    let begun = 0;
    child.onCall = () => {
      begun = performance.now();
      if (mayKill === 'call') killing = killAfter(child, at * usual.of(key));
    };
    child.onPut = () => {
      if (mayKill === 'use' && killing === null) killing = killAfter(child, afterUse);
    };
    child.onTold = (i, { answer, ms }) => Object.assign(acts[i], { answer, ms });
    let timer;
    const late = new Promise((done) => {
      timer = setTimeout(done, CALL_MS, 'hangs');
    });
    const sent = calls.map((call) => ({ ...call, testId: about.testId }));
    const end = await Promise.race([child.ask('act', { now, calls: sent }), late]);
    clearTimeout(timer);
    const waits = end === 'hangs' ? await waitsIn(sql) : null;
    if (waits) await child.kill();
    else if (end !== null) usual.see(key, performance.now() - begun);
    if (killing) {
      did.kills += 1;
      if (await killing) did.landed += 1;
    }
    return { side, acts, killed: child.killed, waits, name: child.name };
  };

  for (const [i, step] of plan.steps.entries()) {
    now += step.ms;
    const isLast = i >= plan.steps.length - 4;
    const calls = step.acts.map((acts) =>
      acts.map((act) => {
        const call = resolve(act, plan, view, memory, now);
        const isDecided = call.do === 'tick' || (call.do === 'apply' && call.by !== 'staff');
        if (figures === 'given' && isDecided && view.test) {
          // The verdict of the newest set, given instead of read from the rows.
          call.given ??= judge.says({ ...view, handedSeq: memory.seq }, view.test, now);
        }
        return call;
      }),
    );
    const done = await Promise.all(
      calls.map((own, side) => {
        if (own.length === 0) return { side, acts: [], killed: false };
        const { kill } = plan;
        const isDue = kill && did.landed === 0 && kill.side === side && i >= kill.step;
        const isUse = isDue && kill.afterUse !== undefined && !isLast && i < kill.step + 12;
        if (isUse)
          return runSide(side, own, own.some((call) => PUTS.includes(call.do)) ? 'use' : null);
        return runSide(side, own, isDue ? 'call' : null);
      }),
    );
    for (const { side, killed } of done) {
      if (!killed) continue;
      kills.push({ step: i, side });
      const { name } = children[side];
      pool.give(children[side]);
      await untilGone(sql, name);
      children[side] = await join();
    }
    remember(done, about, memory, did, view);
    view = await look(sql, plan, about);
    did.steps = i + 1;
    const hung = done.find(({ waits }) => waits);
    found = hung
      ? {
          rule: 7,
          why:
            `a call did not end in ${CALL_MS / 1000} s: ${hung.acts.map(({ call }) => call.do)} of ` +
            `${hung.name}; the database says ${JSON.stringify(hung.waits)}`,
        }
      : judge.after({ now, calls: done, view });
    trace({ i, now, done, view, found });
    if (found) break;
  }
  await Promise.all(children.map((child) => child.ask('rest')));
  for (const child of children) pool.give(child);
  return { found, did, kills, stats: judge.stats, view };
}

/** What the next steps have to know of the answers. */
function remember(done, about, memory, did, view) {
  for (const { call, answer } of done.flatMap(({ acts }) => acts)) {
    if (call.do === 'create' && answer?.value) about.testId = answer.value.testId;
    if (call.do === 'start') {
      const detail = answer?.error?.detail;
      memory.shown = detail?.codes
        ? { codes: detail.codes, rev: detail.rev, amounts: detail.amounts }
        : null;
    }
    if (call.do === 'totals' && answer) {
      if (answer.error?.code === 'invalid') {
        throw new Error(`totals of the harness: ${JSON.stringify(answer.error)}`);
      }
      if (!answer.error && view.test?.state !== 'ended') did.puts += 1;
    }
    if (call.do === 'plant' && answer) {
      if (answer.error) throw new Error(`units of the harness: ${answer.error.message}`);
      did.planted += 1;
    }
    if (call.given && answer) did.given += 1;
  }
}

// ---- Findings

const FOUND = ['.tmp', 'experiments-found'];
const PRODUCT = ['packages/server/src/experiments', 'packages/server-admin/src/experiments'].concat(
  // The second one is what a page draws with.
  ['packages/experiment-rules/src', 'packages/experiments/src'],
);

/** A hash over the files of the product that a finding is about. */
export function fingerprint(root) {
  const filesOf = (path) =>
    statSync(path).isDirectory()
      ? readdirSync(path)
          .sort()
          .flatMap((name) => filesOf(join(path, name)))
      : [path];
  const migrations = ['platform', 'tenant'].flatMap((schema) => {
    const dir = join(root, 'packages/db/migrations', schema);
    return readdirSync(dir)
      .filter((name) => name.startsWith('43'))
      .sort()
      .map((name) => join(dir, name));
  });
  const hash = createHash('sha256');
  for (const file of [...PRODUCT.flatMap((path) => filesOf(join(root, path))), ...migrations]) {
    hash
      .update(`${relative(root, file)}\n`)
      .update(readFileSync(file))
      .update('\n');
  }
  return hash.digest('hex').slice(0, 16);
}

/** Every finding that was written down, closed or not. */
export function findings(root) {
  const dir = join(root, ...FOUND);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => JSON.parse(readFileSync(join(dir, name), 'utf8')));
}
export function writeFinding(root, finding) {
  const dir = join(root, ...FOUND);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${finding.id}.json`), `${JSON.stringify(finding, null, 1)}\n`);
}

/** Closes a finding that was a mistake of the harness; throws for one that is not there or closed already. */
export function closeFinding(root, id, why) {
  const finding = findings(root).find((one) => one.id === id);
  if (!finding) throw new Error(`there is no finding ${id}`);
  if (finding.closed) throw new Error(`the finding ${id} is closed: ${finding.closed.why}`);
  if (!why?.trim()) throw new Error('a finding is closed with the reason');
  writeFinding(root, { ...finding, closed: { at: new Date().toISOString(), why: why.trim() } });
}

/** The open findings of these KPIs, those of the code as it is now apart: they are not played again. */
export function openFindings(root, kpis = ['KTB7']) {
  const code = fingerprint(root);
  const open = findings(root).filter(({ kpi, closed }) => kpis.includes(kpi) && !closed);
  return {
    code,
    same: open.filter((one) => one.code === code),
    older: open.filter((one) => one.code !== code),
  };
}

// ---- The reading

function mustReach(found, least) {
  for (const [what, count] of Object.entries(least)) {
    if (!(found[what] >= count)) {
      throw new Error(`KTB7: ${what} ${n(found[what] ?? 0)}, fewer than ${n(count)}`);
    }
  }
}

/** KTB7 of the sums over its histories. The value is the number of histories in which a rule was broken. */
export function guardReading(sum) {
  mustReach(sum, GUARD_SIZE);
  if (sum.given > GUARD_MOST_GIVEN) {
    throw new Error(
      `KTB7: ${sum.given} histories with given verdicts, more than ${GUARD_MOST_GIVEN}`,
    );
  }
  for (const home of ['platform', 'tenant']) {
    mustReach(sum[home], Object.fromEntries(SEEN.map((what) => [what, 1])));
  }
  return { value: sum.broken, pass: sum.broken === 0, detail: guardDetail(sum) };
}

export function guardDetail(sum) {
  const both = (what) =>
    `${n(sum.platform[what])} of the platform and ${n(sum.tenant[what])} of tenants`;
  return (
    `${n(sum.broken)} broken in ${n(sum.histories)} histories of ${n(sum.steps)} steps, decided by stored ` +
    `figures: totals handed in in ${n(sum.stored)}, units the engine measured in ${n(sum.measured)}, a given ` +
    `verdict in ${n(sum.given)}; ${n(sum.kills)} kills inside a call; ${n(sum.asks)} answers to who asked for a ` +
    `version and ${n(sum.moves)} moves judged, ${n(sum.byFigures)} of them made for the figures; a list that stops the old version: nothing given before the ` +
    `check ${both('noneBeforeCheck')}, after a return ${both('noneAfterReturn')}, the watched winner stood in ` +
    `${both('stoodIn')}; ${n(sum.late)} answers waited in vain and gave what is in use`
  );
}

const newSum = () => {
  const home = () => Object.fromEntries(SEEN.map((what) => [what, 0]));
  return {
    ...{ histories: 0, broken: 0, steps: 0, kills: 0, stored: 0, measured: 0, given: 0 },
    ...{ asks: 0, moves: 0, byFigures: 0, late: 0, platform: home(), tenant: home() },
  };
};
function add(sum, plan, { found, did, stats }) {
  sum.histories += 1;
  sum.broken += found ? 1 : 0;
  sum.steps += did.steps;
  sum.kills += did.landed;
  const by =
    did.given > 0 ? 'given' : did.planted > 0 ? 'measured' : did.puts > 0 ? 'stored' : null;
  if (by) sum[by] += 1;
  for (const what of ['asks', 'moves', 'byFigures', 'late']) sum[what] += stats[what];
  for (const what of SEEN) sum[plan.home][what] += stats[what];
}

// ---- The runs

/**
 * Measures KTB7. `run`: `Child`, `Pool`, `killAfter`, `sql`, `log`, `isClosed` and `root` of the harness; `options`:
 * the seed and what the command line asked for. A run with a fault, one history or given figures is no reading.
 */
export async function measureGuard(run, { seed, step, fault, history, figures = 'stored' }) {
  const { Child, Pool, killAfter, sql, log, isClosed, root } = run;
  const bundle = await bundled(root);
  const keeper = await new Child(childOf(bundle, null, 'keeper')).ready;
  await keeper.get('setup');
  const usual = new Usual();
  const poolFor = (name, size) => {
    let no = 0;
    const make = () => {
      no += 1;
      return new Child(childOf(bundle, name, `${name ?? 'child'}-${no}`));
    };
    return new Pool(size, { make, isStack: true });
  };
  const tools = (pool, trace) => ({ pool, keeper, sql, usual, killAfter, trace });
  if (fault) return findFaults({ ...run, poolFor, tools, seed, history }, fault);

  const pool = poolFor(null, history === null ? 2 * AT_ONCE + SPARE_CHILDREN : 3);
  const isReading = history === null && figures === 'stored';
  const { code, older } = openFindings(root);
  const play1 = (plan, slot, trace) => play(tools(pool, trace), plan, FAMILIES[slot], figures);
  if (isReading) await playFindings(older, { play1, log, root, code });

  const sum = newSum();
  let next = history ?? 0;
  const end = history === null ? GUARD_SIZE.histories : history + 1;
  const slot = async (no) => {
    while (next < end && !isClosed()) {
      const index = next;
      next += 1;
      const plan = historyPlan(seed, index);
      const trace = [];
      const done = await play1(plan, no, (one) => trace.push(one));
      add(sum, plan, done);
      if (done.found) {
        const { rule, why } = done.found;
        log(`KTB7: history ${index}, step ${done.did.steps - 1}: rule ${rule}: ${why}`);
        const about = { id: `KTB7-${seed}-${index}`, step, kpi: 'KTB7', seed, history: index };
        const said = { kills: done.kills, rule, why, code, closed: null, plan };
        if (isReading) writeFinding(root, { ...about, ...said, trace: trace.slice(-3) });
      }
      if (history !== null) {
        const file = join(root, '.tmp', 'kpi-experiments', `history-${index}.json`);
        writeFileSync(file, `${JSON.stringify({ seed, plan, trace }, null, 1)}\n`);
        log(`KTB7: all steps of history ${index}: ${file}`);
      }
      if (sum.histories % 100 === 0) {
        log(`KTB7: ${sum.histories} histories, ${sum.broken} broken, ${sum.kills} kills inside`);
      }
    }
  };
  await Promise.all(Array.from({ length: history === null ? AT_ONCE : 1 }, (_, no) => slot(no)));
  if (isReading) return guardReading(sum);
  return { value: sum.broken, pass: sum.broken === 0, detail: guardDetail(sum) };
}

const CHILD = join('tools', 'kpi', 'experiments-guard-child.ts');
/**
 * How a child is started: its connections have its name. One with a planted fault loads the sources through `tsx`,
 * behind the hook that changes them; any other one runs `bundle`.
 */
const childOf = (bundle, fault, name) =>
  childWith({ bundle, file: CHILD, fault, name: `ktb7-${name}` });
/** The same for any child: `file` is its source, `name` that of its connections. */
export const childWith = ({ bundle, file, fault, name }) =>
  fault
    ? {
        ...{ file, name, loader: 'tsx' },
        first: [`${new URL('./guard-faults.mjs', import.meta.url).href}?fault=${fault}`],
      }
    : { file: bundle, name, loader: null };

/**
 * The child and all it imports in one file, by the esbuild that `tsx` uses too. 300 processes are killed and
 * replaced, and to load four thousand files takes one of them three seconds, this one less than a second.
 */
export async function bundled(root, file = CHILD) {
  const outfile = join(root, '.tmp', 'kpi-experiments', `${basename(file, '.ts')}.mjs`);
  const ownUrl = {
    name: 'own-url',
    setup: ({ onLoad }) =>
      onLoad({ filter: /\.(ts|tsx|mjs|js)$/ }, ({ path }) => {
        if (path.includes('node_modules')) return null;
        const text = readFileSync(path, 'utf8');
        // Each source finds the files beside it as if it were loaded by itself.
        const contents = text.replaceAll(
          'import.meta.url',
          JSON.stringify(pathToFileURL(path).href),
        );
        return { contents, loader: /[^.]+$/.exec(path)[0].replace('mjs', 'js') };
      }),
  };
  await build({
    ...{ entryPoints: [join(root, file)], outfile, plugins: [ownUrl], logLevel: 'error' },
    ...{ bundle: true, platform: 'node', format: 'esm', target: 'node22' },
    // Packages that are no modules ask for others while they run.
    banner: {
      js: `import { createRequire as bundleRequire } from 'node:module';
const require = bundleRequire(import.meta.url);`,
    },
  });
  return outfile;
}

/** Findings of other code are played first; one that holds `REPLAYS` times is closed, another one ends the run. */
async function playFindings(older, { play1, log, root, code }) {
  for (const finding of older) {
    // The plan as it was, whatever the random choices have become since.
    const { plan } = finding;
    let broken = null;
    for (let i = 0; i < REPLAYS && !broken; i += AT_ONCE) {
      const done = await Promise.all(
        Array.from({ length: AT_ONCE }, (_, slot) => play1(plan, slot)),
      );
      broken = done.find(({ found }) => found)?.found ?? null;
    }
    if (broken) {
      writeFinding(root, { ...finding, code, rule: broken.rule, why: broken.why });
      throw new Error(
        `the finding ${finding.id} is still broken: rule ${broken.rule}: ${broken.why}`,
      );
    }
    const why = `held ${REPLAYS} times on the code ${code}`;
    writeFinding(root, { ...finding, closed: { at: new Date().toISOString(), why } });
    log(`KTB7: the finding ${finding.id} is closed: ${why}`);
  }
}

/** Plays histories with each planted fault, four faults at a time, until the judge finds it. */
async function findFaults({ poolFor, tools, log, isClosed, progress, seed, history }, fault) {
  const names = fault === 'all' ? Object.keys(FAULTS) : [fault];
  for (const name of names) checkFault(name);
  const results = new Map();
  progress.left = names;
  const queue = [...names];
  const slot = async (no) => {
    for (let name = queue.shift(); name && !isClosed(); name = queue.shift()) {
      const { says, wish } = FAULTS[name];
      const pool = poolFor(name, 3);
      const last = history === null ? GUARD_SIZE.histories : history + 1;
      for (
        let index = history ?? 0;
        index < last && !results.has(name) && !isClosed();
        index += 1
      ) {
        const plan = historyPlan(seed, index, { kill: false, ...wish });
        const { found } = await play(tools(pool), plan, FAMILIES[no], 'stored');
        if (found) results.set(name, { index, ...found });
        progress.left = names.filter((one) => !results.has(one));
      }
      const seen = results.get(name);
      log(
        seen
          ? `fault ${name} (${says}): rule ${seen.rule}, seed ${seed}, history ${seen.index}: ${seen.why}`
          : `fault ${name} (${says}): NOT found`,
      );
      await pool.end();
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, (_, no) => slot(no)));
  const left = names.filter((name) => !results.has(name));
  const told = [...results].map(
    ([name, { rule, index }]) => `${name} rule ${rule} history ${index}`,
  );
  return {
    found: left.length === 0,
    detail:
      `${results.size} of ${names.length} found (${told.join(', ')})` +
      `${left.length > 0 ? `; not found: ${left.join(', ')}` : ''}`,
  };
}
