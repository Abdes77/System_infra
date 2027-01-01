// How KTB8 and KTB9 are measured: processes that ask for versions without a break (tools/kpi/experiments-times-child.ts),
// and beside them the touches, the switches and the loss of the database, each on tests of its own, all in real time.
// Then the undos of worse figures by the clock argument of the ticks, and 200 undos whose things are compared byte for
// byte. What is judged is in times-judge.mjs; the processes and the connection come from tools/kpi/experiments.mjs.
//
//   s   0   the asks begin; the caches of the processes are of different ages from here on
//   s  14   80 touches over 15 s; one tenant and one kind are switched off; the database is cut off for 60 s
//   s  42   everything is switched off, for 15 s
//   s  58   things are put into use and taken back; the tests of the next part are opened
//   s  85   the tests of the others end; then worse figures are stored, and the ticks take the winners back
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { seeded } from '../../../packages/ads-signals/test/random.ts';
import { cutProxy } from './cut-proxy.mjs';
import { checkFault } from './guard-faults.mjs';
import { DAY, HOUR, plantedUnits, rowsOf, SECOND } from './guard-histories.mjs';
import { bundled, childWith, findings, openFindings, writeFinding } from './guard-run.mjs';
import {
  AFTER_MS,
  agesMet,
  ktb8Reading,
  ktb9Reading,
  LIMITS,
  mustGoOn,
  notAsBefore,
  otherCause,
  othersUse,
  slowestAnswer,
  stoppedBeside,
  touchReading,
  windowReading,
} from './times-judge.mjs';

const CHILD = join('tools', 'kpi', 'experiments-times-child.ts');

// ---- The plan

const kind = (key, home, figures = 'stored') => ({ key, home, figures, family: 'price' });
const KINDS = [
  kind('ktb8.fresh', 'platform'),
  kind('ktb8.fresh.measured', 'platform', 'measured'),
  kind('ktb8.kept', 'platform'),
  kind('ktb8.kept.measured', 'platform', 'measured'),
  kind('ktb8.tenant', 'tenant'),
  kind('ktb8.worse', 'platform'),
  kind('ktb8.worse.measured', 'platform', 'measured'),
  kind('ktb8.silent', 'platform'),
  kind('ktb8.worse.tenant', 'tenant'),
  kind('ktb8.worse.tenant.measured', 'tenant', 'measured'),
  kind('ktb8.silent.tenant', 'tenant'),
  kind('ktb8.things', 'platform'),
  kind('ktb8.things.tenant', 'tenant'),
  kind('ktb9.switched', 'platform'),
  kind('ktb9.beside', 'platform'),
  kind('ktb9.tenant', 'tenant'),
  kind('ktb9.switched.tenant', 'tenant'),
  kind('ktb9.cut', 'platform'),
  kind('ktb9.cut.tenant', 'tenant'),
];
/** The tenants by what they are for: their numbers in the answer of `begin`. */
const TENANTS = { touched: [0, 1, 2, 3, 4], switched: 5, beside: 6, cut: 7, worse: [8, 9, 10, 11] };
const SILENT = 12;
const TENANT_COUNT = 13;

const WARM_S = 14;
const TOUCH_S = 15;
const ALL_OFF_S = 42.5;
const ALL_ON_S = 57.5;
const THINGS_S = 58.5;
const OUTAGE_S = 60;
/** So long after the database is back the versions are waited for. */
const BACK_S = 22;
/** So many connections of the database stay free, or an ask may have got none. */
const ROOM_LEFT = 5;
const HALF = { a: 5000, b: 5000 };
/** Between two ticks, by their clock; every fourth fails. */
const TICK_MS = 30 * SECOND;
const failsAt = (no) => no % 4 === 3;
/** The figures turn worse over so many ticks. */
const WORSE_TICKS = 6;

/** Texts a thing may hold and a store may change: both forms of an accent, other scripts, quotes, spaces at the end. */
const ODD = [
  'é e\u0301 ',
  '漢字 🧾',
  '"\\u0041" \\ \'',
  '{"b":1,"a":1.0}',
  'שלום\u200f',
  'a\tb\nc  ',
];

const repeat = (count, one) => Array.from({ length: count }, (_, i) => one(i));

/** The tests of part 1 of KTB8: 40 that run and 40 whose winner is watched, half of each asked with `fresh`. */
const touchedTests = () =>
  ['running', 'watching'].flatMap((state) => [
    ...repeat(10, () => ({ state, way: 'fresh', kind: 'ktb8.fresh' })),
    ...repeat(10, () => ({ state, way: 'fresh', kind: 'ktb8.fresh.measured' })),
    ...repeat(5, () => ({ state, way: 'kept', kind: 'ktb8.kept' })),
    ...repeat(5, () => ({ state, way: 'kept', kind: 'ktb8.kept.measured' })),
    ...repeat(10, (i) => ({
      ...{ state, way: 'kept', kind: 'ktb8.tenant' },
      tenant: TENANTS.touched[i % TENANTS.touched.length],
    })),
  ]);
/** The 20 tests of the switches. */
const switchedTests = () => [
  ...repeat(6, () => ({ kind: 'ktb9.switched', hit: 'kind' })),
  ...repeat(4, () => ({ kind: 'ktb9.beside', hit: null })),
  ...repeat(3, () => ({ kind: 'ktb9.tenant', tenant: TENANTS.switched, hit: 'tenant' })),
  ...repeat(3, () => ({ kind: 'ktb9.tenant', tenant: TENANTS.beside, hit: null })),
  ...repeat(4, () => ({ kind: 'ktb9.switched.tenant', tenant: TENANTS.beside, hit: 'kind' })),
];
const cutTests = () => [
  ...repeat(5, () => ({ kind: 'ktb9.cut' })),
  ...repeat(5, () => ({ kind: 'ktb9.cut.tenant', tenant: TENANTS.cut })),
];
/** The 40 watched tests whose figures turn worse, by totals or by units that the engine measures. */
const worseTests = () => [
  ...repeat(15, () => ({ kind: 'ktb8.worse', by: 'stored' })),
  ...repeat(5, () => ({ kind: 'ktb8.worse.measured', by: 'measured' })),
  ...repeat(20, (i) => ({
    kind: `ktb8.worse.tenant${i % 4 === 3 ? '.measured' : ''}`,
    ...{ by: i % 4 === 3 ? 'measured' : 'stored', tenant: TENANTS.worse[Math.floor(i / 5)] },
  })),
];
/** In each home a test whose figure is never answered, opened first, then two of its kind and one of another. */
const silentTests = () =>
  ['', '.tenant'].flatMap((home) => {
    const own = home === '' ? {} : { tenant: SILENT };
    return [
      { kind: `ktb8.silent${home}`, by: 'none', ...own },
      ...repeat(2, () => ({ kind: `ktb8.silent${home}`, by: 'silent', ...own })),
      { kind: `ktb8.worse${home}`, by: 'silent', ...own },
    ];
  });

/** Totals for every stage: `name` for the last one, and what made the winner win for those before. */
const totalsOf = (name, stages) => {
  const last = stages.slice(-1);
  const how = { measure: 'share', about: 'b' };
  return [
    ...(stages.length > 1 ? rowsOf('x ahead', { ...how, stages: stages.slice(0, -1) }) : []),
    ...rowsOf(name, { ...how, stages: last }),
  ];
};

// ---- The machine

const QUIET_S = 90;
const MOST_USED = 2;

/**
 * Waits until other processes use less than two processors: a process that gets no time would read as a slow engine.
 * Answers what the reading has to say of it; throws after 90 seconds, or with `force` goes on.
 */
export async function untilQuiet({ force, log }) {
  const from = performance.now();
  for (;;) {
    const [stat, own, at] = [
      readFileSync('/proc/stat', 'utf8'),
      process.cpuUsage(),
      performance.now(),
    ];
    await sleep(3_000);
    const { user, system } = process.cpuUsage(own);
    const seconds = (performance.now() - at) / 1000;
    const used = othersUse(
      stat,
      readFileSync('/proc/stat', 'utf8'),
      (user + system) / 1000,
      seconds,
    );
    if (used < MOST_USED) return '';
    const said = `other processes used ${used.toFixed(1)} processors`;
    if (force) return `; forced although ${said}`;
    if (performance.now() - from > QUIET_S * 1000) {
      throw new Error(
        `${said} for ${QUIET_S} seconds: nothing was measured (--force measures all the same)`,
      );
    }
    log(`waiting: ${said}`);
  }
}

/** Waits for work that runs at once; the first failure ends the wait, and none is left unheard. */
const all = (work) => Promise.all(work);

/** Does `work` for each of `items`, at most `atOnce` at a time; the answers in the order of the items. */
async function inTurn(items, atOnce, work) {
  const answers = [];
  let next = 0;
  const slot = async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      answers[i] = await work(items[i], i);
    }
  };
  await all(repeat(atOnce, slot));
  return answers;
}

// ---- The rows

/** What a test looks like after it moved, by the rows alone. */
const ROWS = (schema) => `
  select e.id::text as id, e.state, e.outcome, e.outcome_code as code, e.watched_until as until,
         e.return_wanted as wanted,
         (select v ->> 'dropCode' from jsonb_array_elements(e.versions) v where v ->> 'key' = 'b') as dropped,
         (select coalesce(jsonb_agg(jsonb_build_object('event', v.event, 'code', v.detail ->> 'code',
                      'rev', (v.detail ->> 'rev')::int)
                    order by v.at, v.id), '[]')
            from ${schema}.experiment_events v where v.test_id = e.id) as events,
         (select coalesce(sum(t.count), 0)::int from platform.experiment_touches t
           where t.kind = e.kind and t.test_id = e.id) as touches,
         (select coalesce(jsonb_agg(distinct t.source), '[]') from ${schema}.experiment_totals t
           where t.test_id = e.id and t.stage = 2) as sources
    from ${schema}.experiments e where e.id = any($1::uuid[])`;

/** The rows of these tests by their ids. The harness owns the database, so it may name both schemas at once. */
async function rowsOfTests(sql, tests) {
  const found = new Map();
  for (const [tenantId, own] of Map.groupBy(tests, (test) => test.tenantId)) {
    const ids = own.map(({ testId }) => testId);
    const rows = await sql.begin(async (tx) => {
      if (tenantId !== null) await tx`select set_config('app.tenant_id', ${tenantId}, true)`;
      return tx.unsafe(ROWS(tenantId === null ? 'platform' : 'tenant'), [ids]);
    });
    for (const row of rows) found.set(row.id, row);
  }
  return found;
}
/** The names of the events after the winner came into use, by `rev`; an event that moves nothing has none. */
const sinceApply = ({ events }) => {
  const applied = events.findLast(({ event }) => event === 'applied')?.rev ?? 0;
  return events.filter(({ rev }) => rev === null || rev > applied).map(({ event }) => event);
};

// ---- The measurement

/** One clock for all processes of the machine. */
const now = () => performance.timeOrigin + performance.now();

class Times {
  constructor({ Child, sql, log, root, target }, { ids, seed, fault, figures, forced }) {
    Object.assign(this, { Child, sql, log, root, target, ids, seed, fault, figures, forced });
    this.random = seeded(seed);
    this.isWhole = fault === null;
    this.has8 = ids.includes('KTB8');
    this.has9 = ids.includes('KTB9');
    /** What was put into use and must be as it was: `{ home, about, wanted, answer, isChanged }`. */
    this.undos = [];
    /** What was measured so far: a run that breaks later must not lose a challenger that came too late. */
    this.seen = { touches: [], windows: [], figures: [], undos: [], stopped: [], slowest: 0 };
    /** How many tests were opened: each has a thing of its own. */
    this.opened = 0;
  }

  /** Starts a process that knows every kind. */
  async child(name, port) {
    const how = childWith({
      bundle: this.bundle,
      file: CHILD,
      fault: this.fault,
      name: `ktb-${name}`,
    });
    const child = await new this.Child({ ...how, port }).ready;
    child.role = name;
    await child.get('kinds', { all: KINDS });
    return child;
  }

  async begin() {
    this.bundle = this.fault ? null : await bundled(this.root, CHILD);
    this.keeper = await this.child('keeper');
    await this.keeper.get('setup');
    ({ tenantIds: this.tenantIds } = await this.keeper.get('begin', {
      ...{ all: KINDS, tenants: TENANT_COUNT },
    }));
  }

  /** Opens these tests: started ten days before `at`, and the winners in use since four days. */
  async open(plans, at) {
    const iso = (ms) => new Date(ms).toISOString();
    const first = this.opened;
    this.opened += plans.length;
    const opened = await inTurn(plans, 4, async (plan, i) => {
      const { kind: key, tenant, state = 'running' } = plan;
      const about = {
        ...{ kind: key, subject: `${key} ${first + i}` },
        tenantId: tenant === undefined ? null : this.tenantIds[tenant],
      };
      const test = await this.keeper.get('open', {
        ...about,
        refs: [`a.800.0.${ODD[i % ODD.length]}${i}`, `b.1000.20.${i}`],
        ...{ shares: HALF, startedAt: iso(at - 10 * DAY) },
        appliedAt: state === 'watching' ? iso(at - 4 * DAY) : null,
      });
      return { ...plan, ...about, ...test, home: about.tenantId === null ? 'platform' : 'tenant' };
    });
    for (const test of opened) {
      if (test.applyId === null) continue;
      this.undos.push({ home: test.home, about: test, wanted: test.before, isChanged: false });
    }
    return opened;
  }

  /** Ticks and runs of the job until somebody watches each of these tests: before that nobody gets a challenger. */
  async confirm(tests, child) {
    for (const tenantId of new Set(tests.map((test) => test.tenantId))) {
      if (tenantId === null) continue;
      const { error } = await child.get('job', { tenantId, now: Date.now() });
      if (error) throw new Error(`the job of a tenant failed: ${error}`);
    }
    for (let i = 0; i < 20; i += 1) {
      const rows = [...(await rowsOfTests(this.sql, tests)).values()];
      const left = rows.filter(({ until }) => !(until?.getTime() > Date.now())).length;
      if (left === 0) return;
      await child.get('tick', { now: Date.now() });
    }
    throw new Error('the ticks do not confirm the tests');
  }

  /**
   * Watches how many connections the database holds. A process that gets none hears nothing from the engine but the
   * version in use, which would read as an engine that is quick: a run that comes near the end of them says nothing.
   */
  connections() {
    let isOn = true;
    let most = 0;
    const watch = async () => {
      const [{ all: room }] = await this.sql`
        select current_setting('max_connections')::int
               - current_setting('superuser_reserved_connections')::int as all`;
      while (isOn) {
        const [{ count }] = await this.sql`select count(*)::int as count from pg_stat_activity
          where datid is not null`;
        most = Math.max(most, count);
        if (most > room - ROOM_LEFT) throw new Error(`${most} of ${room} connections were in use`);
        await sleep(200);
      }
      return most;
    };
    const watched = watch();
    watched.catch(() => {});
    return {
      end() {
        isOn = false;
        return watched;
      },
    };
  }

  // ---- What runs side by side

  async sideBySide() {
    const { random, log } = this;
    const at = Date.now();
    const no = (first) => (test, i) => ({ ...test, no: first + i });
    const touched = this.has8 ? (await this.open(touchedTests(), at)).map(no(0)) : [];
    const switched = this.has9 ? (await this.open(switchedTests(), at)).map(no(100)) : [];
    const cut = this.has9 ? (await this.open(cutTests(), at)).map(no(200)) : [];

    log(`${touched.length + switched.length + cut.length} tests are open`);
    const proxy = this.has9 ? await cutProxy(this.target) : null;
    const gauge = this.connections();
    try {
      const names = [
        ...(this.has8
          ? ['fresh-1', 'fresh-2', 'fresh-3', 'kept-1', 'kept-2', 'kept-3', 'ticker']
          : []),
        ...(this.has9 ? ['switch-fresh', 'switch-1', 'switch-2'] : []),
      ];
      const away = this.has9 ? ['cut-fresh', 'cut-1', 'cut-2'] : [];
      const children = await all([
        ...names.map((name) => this.child(name)),
        ...away.map((name) => this.child(name, proxy.port)),
      ]);
      const crew = new Map(children.map((child) => [child.role, child]));
      // Opening the tests left it with connections of every pool, and the asks need the room.
      this.keeper.kill();
      this.keeper = await this.child('keeper');
      const ticker = crew.get('ticker') ?? this.keeper;
      await this.confirm([...touched, ...switched, ...cut], ticker);

      const asked = (tests) =>
        tests.map(({ no: number, kind: key, subject, tenantId, units, stages }) => ({
          ...{ no: number, kind: key, subject, tenantId, units, stage: stages.at(-1).no },
        }));
      const isTenants = ({ tenantId }) => tenantId !== null;
      const platforms = (tests) => tests.filter((test) => !isTenants(test));
      // The caches of three processes begin 3.3 seconds after each other, plus a part by chance.
      const delay = (i) => Math.round(i * 3_300 + random.below(600));
      const of = (way) => touched.filter((test) => test.way === way);
      // Few at once where tenants are asked for: each ask holds a connection of a pool of ten.
      const loops = new Map([
        ...repeat(3, (i) => [
          `fresh-${i + 1}`,
          [{ way: 'fresh', tests: asked(of('fresh')), perSecond: 160, atOnce: 8, delay: 0 }],
        ]),
        ...repeat(3, (i) => [
          `kept-${i + 1}`,
          [{ way: 'kept', tests: asked(of('kept')), perSecond: 160, atOnce: 3, delay: delay(i) }],
        ]),
        [
          'switch-fresh',
          [
            {
              way: 'fresh',
              tests: asked(platforms(switched)),
              perSecond: 200,
              atOnce: 8,
              delay: 0,
            },
          ],
        ],
        [
          'cut-fresh',
          [{ way: 'fresh', tests: asked(platforms(cut)), perSecond: 60, atOnce: 32, delay: 0 }],
        ],
        ...['switch', 'cut'].flatMap((name) => {
          const tests = name === 'switch' ? switched : cut;
          const [server, pages] = name === 'switch' ? [150, 450] : [50, 100];
          return repeat(2, (i) => [
            `${name}-${i + 1}`,
            [
              { way: 'kept', tests: asked(tests), perSecond: server, atOnce: 3, delay: delay(i) },
              {
                ...{ way: 'page', tests: asked(tests.filter(isTenants)), perSecond: pages },
                ...{ atOnce: 32, delay: delay(i), pages: 8 },
              },
            ],
          ]);
        }),
      ]);
      log(`${crew.size} processes begin to ask`);
      const running = [...crew.values()].filter(({ role }) => role !== 'ticker');
      const epoch = now();
      await all(running.map((child) => child.get('run', { epoch, loops: loops.get(child.role) })));
      const until = (s) => sleep(Math.max(0, epoch + s * 1000 - now()));
      const stopLogs = async (of8) => {
        const own = running.filter(({ role }) => of8.test(role));
        const said = await all(own.map(async (child) => [child.role, await child.get('stop')]));
        return said.map(([role, log]) => ({ role, ...log }));
      };
      const since = { epoch, until, crew, stopLogs, clock: () => now() - epoch };
      const [touches, switches, outage] = await all([
        this.has8 ? this.touches(touched, since) : null,
        this.has9 ? this.switches(switched, since) : null,
        this.has9 ? this.outage(cut, proxy, since) : null,
        this.has8 && this.isWhole ? until(THINGS_S).then(() => this.things()) : null,
      ]);
      log(`the asks have ended; at most ${await gauge.end()} connections of the database at once`);
      // The tests of the others end before the clock argument leaves the real time.
      if (this.isWhole) await this.endAll([...touched, ...switched, ...cut]);
      await all(running.map((child) => child.kill()));
      return { touches, switches, outage, ticker };
    } finally {
      await proxy?.end();
      // A run that had no connections left broke for that reason, whatever came of it.
      await gauge.end();
    }
  }

  /** Part 1 of KTB8: the touches, with totals, ticks and slices beside them. */
  async touches(tests, { until, crew, stopLogs, clock }) {
    const { random, tenantIds } = this;
    const ticker = crew.get('ticker');
    const due = Date.now();
    // Units that fall due while the touches come, without a result: the tick measures them in slices.
    for (const test of tests.filter((one) => one.kind.endsWith('.measured'))) {
      const units = repeat(40, (i) => ({
        unit: `visitor:m00.${randomUUID()}`,
        ...{ version: i % 2 === 0 ? 'a' : 'b', stage: test.stages.at(-1).no },
        seenAt: new Date(due - DAY + random.below((WARM_S + TOUCH_S) * 1000)).toISOString(),
      }));
      await ticker.get('plant', { ...test, units });
    }
    const beside = ticker.get('disturb', {
      tests: tests.map(({ testId, tenantId, stages }) => ({
        ...{ testId, tenantId, rows: totalsOf('nothing yet', stages) },
      })),
      ...{ tenantIds: TENANTS.touched.map((i) => tenantIds[i]), tickMs: 1_000, putMs: 40 },
    });
    beside.catch(() => {});

    const step = (TOUCH_S * 1000) / tests.length;
    const acts = random.shuffle(tests).map(async (test, i) => {
      await until(WARM_S + (i * step + random.below(Math.floor(step))) / 1000);
      const { way, units, stages, no, kind: key, subject, tenantId } = test;
      const asked = { no, kind: key, subject, tenantId, units, stage: stages.at(-1).no };
      const did = await crew.get(`${way}-1`).get('touch', { way, test: asked });
      return {
        test: no,
        way,
        state: test.state,
        home: test.home,
        key: tenantId ?? 'platform',
        ...did,
      };
    });
    const touches = await all(acts);
    await until(WARM_S + TOUCH_S + (LIMITS.kept + 2 * AFTER_MS) / 1000);
    if (clock() < Math.max(...touches.map(({ answered }) => answered)) + LIMITS.kept + AFTER_MS)
      await sleep(3 * AFTER_MS);
    const logs = await stopLogs(/^(fresh|kept)-/);
    await ticker.ask('stop');
    const did = await beside;
    this.log(
      `KTB8: beside the touches ${did.ticks} ticks (longest ${Math.round(did.slowest)} ms), ${did.units} units ` +
        `measured, ${did.puts} totals, ${did.jobs} runs of the job${did.errors.length > 0 ? `; ${did.errors.length} failed: ${did.errors[0]}` : ''}`,
    );
    if (did.ticks < 5 || did.puts < 100 || did.units < 100) {
      throw new Error('KTB8: too little went on beside the touches');
    }

    const asks = Map.groupBy(asksOf(logs), ({ test }) => test);
    const readings = this.seen.touches;
    for (const touch of touches) {
      const least = logs.filter(({ role }) => role.startsWith(`${touch.way}-`)).length;
      readings.push({
        ...{ ...touch, waited: touch.answered - touch.began },
        ...touchReading(touch, asks.get(touch.test) ?? [], least),
      });
    }
    // The process of the touches forgets its list at each of them: the ages are those of the others.
    const lists = logs
      .filter(({ role }) => role !== 'kept-1')
      .flatMap(({ role, lists: read }) => read.map((list) => ({ proc: role, ...list })));
    // The ages are those of lists that live 10 seconds: with a fault they may live longer, and nothing is read.
    const kept = readings.filter(({ way }) => way === 'kept');
    const ages = this.isWhole ? agesMet(kept, lists) : [];
    await this.returned(readings, tests, ticker);
    return { readings, ages, processes: logs.length };
  }

  /** The last winners go back; then the rows say that the touches moved the tests, and nothing else did. */
  async returned(readings, tests, ticker) {
    for (const i of TENANTS.touched) {
      await ticker.get('job', { tenantId: this.tenantIds[i], now: Date.now() });
    }
    await ticker.get('tick', { now: Date.now() });
    const rows = await rowsOfTests(this.sql, tests);
    for (const { testId, no } of tests) {
      // A test whose last challenger is dropped then ends by itself: the first move is what the asks met. The moves are
      // in the order of their `rev`: a tick writes the moment it began at, which may be before that of the touch.
      const [first] = rows
        .get(testId)
        .events.filter(({ event }) => ['dropped', 'returned', 'stopped'].includes(event))
        .sort((x, y) => x.rev - y.rev);
      const isInTime = readings.some(({ test, way, ms }) => test === no && ms <= LIMITS[way]);
      if (!first && isInTime) {
        throw new Error(`KTB8: the test ${no} stopped giving its version, and nothing moved it`);
      }
      if (first && first.code !== 'price_floor') {
        throw new Error(`KTB8: the test ${no} was ${first.event} for ${first.code}, not its touch`);
      }
    }
  }

  /** The switches of KTB9: one tenant, one kind in each home, then all. */
  async switches(tests, { until, stopLogs, clock }) {
    const hitsOf = (hit) => new Set(tests.filter((test) => test.hit === hit).map(({ no }) => no));
    const beside = hitsOf(null);
    const tenantId = this.tenantIds[TENANTS.switched];
    const put = async (s, scopes, off = true) => {
      await until(s);
      await this.keeper.get('switch', { scopes, off });
      return clock();
    };
    const [tenant, ofKind] = await all([
      put(WARM_S + 0.3, [{ scope: `tenant:${tenantId}`, tenantId }]),
      put(WARM_S + 1.7, [
        { scope: 'kind:ktb9.switched', tenantId: null },
        { scope: 'kind:ktb9.switched.tenant', tenantId: null },
      ]),
    ]);
    await until(ALL_OFF_S);
    const before = clock();
    const everything = await put(ALL_OFF_S, [{ scope: 'all', tenantId: null }]);
    await until(ALL_ON_S);
    const logs = await stopLogs(/^switch-/);
    const to = clock();
    await put(0, [{ scope: 'all', tenantId: null }], false);
    const asks = asksOf(logs);
    const windows = [
      { name: 'one tenant', from: tenant, to: before, hits: hitsOf('tenant'), beside },
      { name: 'one kind', from: ofKind, to: before, hits: hitsOf('kind'), beside },
      { name: 'all', from: everything, to, hits: beside, beside: new Set() },
    ];
    const last = asks.reduce((most, { asked }) => Math.max(most, asked), 0);
    const read = [];
    for (const window of windows) {
      const reading = windowReading(window, asks);
      read.push(reading);
      this.seen.windows.push(reading);
      const stopped = stoppedBeside(window, asks);
      this.seen.stopped.push(...stopped.map((test) => `${window.name}: ${test}`));
      mustGoOn(window, asks);
    }
    return {
      windows: read,
      stopped: this.seen.stopped,
      // Without the first seconds, in which the processes begin one after the other.
      rate: asks.filter(({ asked }) => asked > WARM_S * 1000).length / (last / 1000 - WARM_S),
    };
  }

  /** The loss of the database, for the processes behind the proxy. */
  async outage(tests, proxy, { until, stopLogs, clock }) {
    await until(WARM_S + 1);
    const dropped = await proxy.cut();
    const from = clock();
    let refused = 0;
    const end = WARM_S + 1 + OUTAGE_S;
    for (let s = WARM_S + 2; s < end; s += 1) {
      await until(s);
      if (await isRefused(proxy.port)) refused += 1;
    }
    await until(end);
    const to = clock();
    await proxy.restore();
    await until(end + BACK_S);
    const logs = await stopLogs(/^cut-/);
    const asks = asksOf(logs);
    const window = { name: 'the database', from, to, hits: new Set(tests.map(({ no }) => no)) };
    const calls = [
      ...asks,
      ...logs.flatMap(({ calls: own }) =>
        own.map(({ asked, came }) => ({ asked, came: came < 0 ? Infinity : came })),
      ),
    ];
    const backAfter = Object.fromEntries(
      ['fresh', 'kept', 'page'].map((way) => {
        const back = asks.filter((ask) => ask.way === way && ask.came > to && ask.gave);
        const first = back.reduce((least, { came }) => Math.min(least, came), Infinity);
        return [way, back.length > 0 ? first - to : null];
      }),
    );
    const slowest = slowestAnswer(window, calls);
    this.seen.slowest = slowest;
    const reading = windowReading(window, asks);
    this.seen.windows.push(reading);
    mustGoOn(window, asks);
    return {
      window: reading,
      slowest,
      ...{ backAfter, cut: { dropped, refused } },
    };
  }

  // ---- What needs no waiting

  /**
   * 120 things are put into use without a test and taken back by staff, 50 of them after somebody changed them. With
   * the 80 winners of the other parts that makes 200.
   */
  async things() {
    const { keeper, tenantIds } = this;
    await inTurn(
      repeat(120, (i) => i),
      4,
      async (i) => {
        const tenantId = i % 2 === 0 ? null : tenantIds[i % TENANT_COUNT];
        const about = {
          ...{
            kind: tenantId === null ? 'ktb8.things' : 'ktb8.things.tenant',
            subject: `thing ${i}`,
          },
          tenantId,
        };
        const odd = ODD[i % ODD.length];
        const was = `a.800.0.${odd}${odd.repeat(i % 40)}`;
        const { applyId, before, after } = await keeper.get('apply', {
          ...{ ...about, was, ref: `b.1000.20.${odd}` },
        });
        if (before === after) throw new Error('KTB8: an apply changed nothing');
        const isChanged = i < 50;
        const wanted = isChanged
          ? await keeper.get('change', { ...about, ref: `c.900.10.${odd}` })
          : before;
        const answer = await keeper.get('undo', { applyId, tenantId });
        const home = tenantId === null ? 'platform' : 'tenant';
        this.undos.push({ home, about, wanted, answer, isChanged });
      },
    );
  }

  async endAll(tests) {
    const own = tests.map(({ testId, tenantId }) => ({ testId, tenantId }));
    const parts = repeat(4, (i) => own.filter((_, j) => j % 4 === i));
    await all(parts.map((part) => this.keeper.get('end', { tests: part })));
  }

  /** What is in use at the end, for each undo. */
  async compared() {
    return inTurn(this.undos, 4, async ({ about, answer = 'done', ...undo }) => ({
      ...{ ...undo, answer, kind: about.kind, subject: about.subject },
      is: await this.keeper.get('bytesOf', { kind: about.kind, subject: about.subject }),
    }));
  }

  /** Part 2 of KTB8: figures that show the winner worse, until its undo stands. */
  async worse(ticker) {
    const from = Date.now() + 60 * SECOND;
    const state = 'watching';
    const plans = (list) => list.map((plan) => ({ ...plan, state }));
    // First of all the ones that are never answered: their ids are the lowest, so each step meets them first.
    const silent = [];
    for (const plan of plans(silentTests())) silent.push(...(await this.open([plan], from)));
    const tests = await this.open(plans(worseTests()), from);
    const isPlatform = ({ home }) => home === 'platform';
    const isTenant = ({ home }) => home === 'tenant';
    const [platform, tenant] = await all([
      this.platformTicks(tests.filter(isPlatform), ticker, from),
      this.tenantRuns(tests.filter(isTenant), from),
    ]);
    const within = tenant.filter(({ isWithin }) => isWithin).length;
    this.log(
      `KTB8: ${platform.figures.length + tenant.length} winners judged by worse figures, ${within} of them by totals ` +
        'that were stored while the run worked that took them back',
    );
    // The seam of the verdicts is used from here on only: 40 tests went back by what was stored.
    const quiet = silent.filter(({ by }) => by === 'none').map(({ testId }) => testId);
    await all([ticker, this.keeper].map((child) => child.get('verdicts', { silent: quiet })));
    const others = silent.filter(({ by }) => by === 'silent');
    const later = from + 40 * TICK_MS;
    const [beside, besideTenant] = await all([
      this.platformTicks(others.filter(isPlatform), ticker, later),
      this.tenantRuns(others.filter(isTenant), later + 3 * HOUR),
    ]);
    await all([ticker, this.keeper].map((child) => child.get('verdicts', {})));
    // Also a winner that never went back: its undo by staff must bring back what was there all the same.
    await this.endAll([...tests, ...silent]);
    return {
      figures: [...platform.figures, ...tenant, ...beside.figures, ...besideTenant],
      overFailedTick: platform.overFailedTick,
    };
  }

  /** Units that show the winner worse; the last of them falls due at `at`. */
  worseUnits({ stages }, at) {
    const { no: stage, shares } = stages.at(-1);
    const units = plantedUnits('x worse', { stage, shares, about: 'b', now: at });
    return units.map((unit, i) => ({
      ...unit,
      seenAt: new Date(at - DAY - (units.length - 1 - i)).toISOString(),
    }));
  }

  /** The figure of a test turns worse now: its totals are stored, or with `--figures given` its verdict is given. */
  async turnWorse(test, child) {
    if (this.figures === 'given') {
      this.given = [...(this.given ?? []), test.testId];
      await child.get('verdicts', { worse: this.given });
      return;
    }
    await child.get('put', { ...test, seq: 2, rows: totalsOf('x worse', test.stages) });
  }

  /** Every tick is the whole part, 30 seconds after the one before by its clock. */
  async platformTicks(tests, ticker, from) {
    const { random, sql } = this;
    const step = (WORSE_TICKS * TICK_MS) / tests.length;
    const turning = random.shuffle(tests).map((test, i) => ({
      ...test,
      at: from + Math.round(i * step) + 1 + random.below(Math.floor(step)),
    }));
    for (const test of turning.filter(({ by }) => by === 'measured')) {
      await ticker.get('plant', { ...test, units: this.worseUnits(test, test.at) });
    }
    const figures = [];
    let waiting = turning;
    let overFailedTick = 0;
    const most = WORSE_TICKS + LIMITS.undo / TICK_MS + 2;
    for (let no = 0; no <= most && waiting.length > 0; no += 1) {
      const clock = from + no * TICK_MS;
      const isNew = ({ at, by }) => by !== 'measured' && at > clock - TICK_MS && at <= clock;
      for (const test of waiting.filter(isNew)) await this.turnWorse(test, ticker);
      const { ms, failed, detail } = await ticker.get('tick', { now: clock, fails: failsAt(no) });
      if (failed !== failsAt(no)) throw new Error(`KTB8: tick ${no}: ${JSON.stringify(detail)}`);
      if (failed) overFailedTick += waiting.filter(({ at }) => at <= clock).length;
      const rows = await rowsOfTests(sql, waiting);
      const isBack = ({ testId }) => rows.get(testId).state === 'ended';
      for (const test of waiting.filter(isBack)) {
        this.mustBeByFigures(test, rows.get(test.testId));
        if (test.at > clock)
          throw new Error(`KTB8: ${test.subject} went back before its figures were worse`);
        figures.push({ home: 'platform', by: test.by, ms: clock + ms - test.at });
      }
      waiting = waiting.filter((test) => !isBack(test));
    }
    for (const { by } of waiting) figures.push({ home: 'platform', by, ms: Infinity });
    return { figures, overFailedTick };
  }

  /** The hourly job of each tenant: figures come between two runs, or while one works. */
  async tenantRuns(tests, from) {
    const { random, keeper, sql } = this;
    const figures = [];
    await all(
      [...Map.groupBy(tests, ({ tenantId }) => tenantId)].map(async ([tenantId, own]) => {
        const runs = [from, from + HOUR, from + 2 * HOUR, from + 3 * HOUR];
        for (const test of own.filter(({ by }) => by === 'measured')) {
          const units = this.worseUnits(test, from + HOUR / 2);
          await keeper.get('plant', { ...test, units });
        }
        await keeper.get('job', { tenantId, now: runs[0] });
        const stored = own.filter(({ by }) => by !== 'measured');
        const during = stored.filter((_, i) => i % 2 === 1);
        for (const test of stored) if (!during.includes(test)) await this.turnWorse(test, keeper);
        const puts = during.map((test) => ({
          ...{ testId: test.testId, tenantId, seq: 2, rows: totalsOf('x worse', test.stages) },
          after: random.below(100),
        }));
        const isDuring = new Set(during);
        let waiting = own.map((test) => ({
          ...{ ...test, put: isDuring.has(test) ? during.indexOf(test) : null },
          isRead: !isDuring.has(test),
        }));
        for (const [i, clock] of runs.slice(1).entries()) {
          if (waiting.length === 0) break;
          const done = await keeper.get('job', {
            ...{ tenantId, now: clock, puts: i === 0 ? puts : [] },
            testIds: waiting.map(({ testId }) => testId),
          });
          const rows = await rowsOfTests(sql, waiting);
          const left = [];
          for (const test of waiting) {
            const ended = done.ended[test.testId];
            if (ended !== undefined) {
              this.mustBeByFigures(test, rows.get(test.testId));
              // Totals that came between two runs count from the begin of the next one.
              const from = test.put === null ? 0 : done.puts[test.put];
              figures.push({
                ...{ home: 'tenant', by: test.by, ms: ended - from },
                isWithin: test.put !== null,
              });
            } else if (test.isRead) {
              // The run began after the totals and did not take the winner back.
              figures.push({ home: 'tenant', by: test.by, ms: Infinity });
            } else left.push({ ...test, put: null, isRead: true });
          }
          waiting = left;
        }
      }),
    );
    return figures;
  }

  mustBeByFigures({ subject, by }, row) {
    const { state, outcome, code, touches, wanted, sources } = row;
    const events = sinceApply(row);
    const other = otherCause({ state, outcome, code, touches, isWanted: wanted !== null, events });
    if (other) throw new Error(`KTB8: ${subject}: ${other}`);
    const source = by === 'measured' ? 'units' : 'other';
    if (this.figures === 'stored' && sources.join() !== source) {
      throw new Error(`KTB8: ${subject}: its figures came from ${sources.join(', ') || 'nowhere'}`);
    }
  }
}

/** The asks of the processes as the judge takes them. */
export function asksOf(logs) {
  return logs.flatMap(({ role, logs: own }) =>
    own.flatMap(({ way, test, asked, came, gave }) =>
      test.map((number, i) => ({
        ...{ proc: role, way, test: number, asked: asked[i] },
        ...{ came: came[i] < 0 ? Infinity : came[i], gave: gave[i] === 1 },
      })),
    ),
  );
}

const isRefused = (port) =>
  new Promise((resolve) => {
    const socket = connect({ port, host: '127.0.0.1' });
    socket.once('error', () => resolve(true));
    socket.once('connect', () => {
      socket.destroy();
      resolve(false);
    });
  });

/** What of a run missed its target through the engine, for the findings: each is kept by itself. */
export function missesOf({ touches, windows, figures, undos, stopped, slowest }) {
  return {
    KTB8: [
      ...touches
        .filter(({ way, ms }) => ms > LIMITS[way])
        .map(({ test, way, state, home, ms }) => ({
          rule: 'touch',
          why: `the ${state} test ${test} of the ${home}, asked ${way}, gave its version ${Math.round(ms)} ms after a touch`,
        })),
      ...figures
        .filter(({ ms }) => ms > LIMITS.undo)
        .map(({ home, by, ms }) => ({
          rule: 'figure',
          why: `a winner of the ${home} (${by}) went back ${Number.isFinite(ms) ? `${Math.round(ms)} ms after` : 'never after'} a worse figure`,
        })),
      ...notAsBefore(undos).map(({ home, kind: key, subject, answer }) => ({
        rule: 'in use',
        why: `the undo of ${key} "${subject}" of the ${home} said ${answer} and left something else in use`,
      })),
    ],
    KTB9: [
      ...windows
        .filter(({ late }) => late.length > 0)
        .map(({ name, late }) => ({
          rule: name,
          why: `${late.length} challengers too late, the first ${JSON.stringify(late[0])}`,
        })),
      ...stopped.map((test) => ({
        rule: 'beside',
        why: `a test beside a switch stopped: ${test}`,
      })),
      ...(slowest > LIMITS.answer
        ? [{ rule: 'answer', why: `without the database a caller waited ${slowest} ms` }]
        : []),
    ],
  };
}

/** Keeps what went wrong, and closes what went wrong on other code once a whole run holds. */
function keepFindings(root, id, { misses, reading, seed, step, log }) {
  const { code, older } = openFindings(root, [id]);
  const known = findings(root).length;
  for (const [i, { rule, why }] of misses.slice(0, 5).entries()) {
    const name = `${id}-${seed}-${known + i}`;
    log(`${id}: ${why}`);
    writeFinding(root, { id: name, step, kpi: id, seed, rule, why, code, closed: null });
  }
  if (!reading.pass) return;
  for (const finding of older) {
    const why = `a whole run on the code ${code} held`;
    writeFinding(root, { ...finding, closed: { at: new Date().toISOString(), why } });
    log(`${id}: the finding ${finding.id} is closed: ${why}`);
  }
}

/** Keeps what a run saw for each KPI. One without a reading, because the run broke, closes nothing. */
export function keepAll(root, ids, { seen, readings, ...about }) {
  const misses = missesOf(seen);
  for (const id of ids) {
    const reading = readings[id] ?? { pass: false };
    keepFindings(root, id, { misses: misses[id], reading, ...about });
  }
}

/**
 * Measures KTB8, KTB9 or both in one run; answers a reading for each. `run`: `Child`, `sql`, `log`, `root` and the
 * database server (`target`) of the harness. With a fault it answers whether the times show it, and the parts that need
 * no waiting are left out.
 */
export async function measureTimes(run, options) {
  const { ids, seed, step, fault, figures = 'stored', forced } = options;
  if (fault) checkFault(fault);
  const { log, root } = run;
  const times = new Times(run, { ids, seed, fault, figures, forced });
  await times.begin();
  const { seen } = times;
  const keep = (readings) => {
    if (!fault && figures === 'stored') keepAll(root, ids, { seen, readings, seed, step, log });
  };
  const readings = {};
  try {
    const { touches, switches, outage, ticker } = await times.sideBySide();
    const windows = switches ? [...switches.windows, outage.window] : [];
    if (fault) return faultReading(fault, { touches, windows });
    if (switches) readings.KTB9 = ktb9Reading({ ...switches, ...outage, windows, forced });
    if (touches) {
      const worse = await times.worse(ticker);
      Object.assign(seen, { figures: worse.figures, undos: await times.compared() });
      const { ages, processes } = touches;
      readings.KTB8 = ktb8Reading({ ...seen, ...worse, ages, processes, forced });
    }
  } catch (error) {
    // Recorded as broken, and red all the same: a second run on this code must not wash it away.
    keep({});
    throw error;
  }
  keep(readings);
  return readings;
}

/** A fault is found by the asks alone: a version that was given for longer than the way of asking allows. */
export function faultReading(fault, { touches, windows }) {
  const late = windows.flatMap((window) => window.late);
  const pages = late.filter(({ way }) => way === 'page').length;
  const held = (touches?.readings ?? []).filter(({ way, ms }) => ms > LIMITS[way]);
  const longest = Math.max(0, ...held.map(({ ms }) => ms));
  const found = fault === 'no-valid-until' ? pages > 0 : held.length + late.length > 0;
  return {
    found,
    detail:
      `${held.length} tests gave their version too long after a touch (the longest ${(longest / 1000).toFixed(2)} s), ` +
      `${late.length} challengers too late after a switch or without the database, ${pages} of them by pages`,
  };
}
