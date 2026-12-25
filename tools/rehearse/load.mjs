// The load of `pnpm rehearse:upgrade`: mixed reads and writes as seeded users through the API, at
// a fixed rate (open loop: a slow answer does not slow the next request down), counting every
// answer that is not 2xx and every connection error or time-out as failed.
//
// Run as a child of the rehearsal (`node tools/rehearse/load.mjs '<json options>'`): it signs the
// users in, sends `{ type: 'ready' }`, then `{ type: 'progress', total, failed }` every second,
// and on `{ type: 'stop' }` waits for its open requests and sends `{ type: 'done', stats }`.
// `{ type: 'mark', name }` answers `{ type: 'marked', name, total }`: the requests answered so far
// (the switch rehearsal marks the last flip of `pnpm db:online` with it).
//
// Where the time goes (TPERFS04a): `{ type: 'phase', name, at }` marks the start of a phase of the
// rehearsal (`switch`: the migration starts; `online`: the online steps start; `after`: they
// ended). The totals then hold `latencyBy` (`latencyBy` below): p50, p95, max and count per phase
// (`before`, `switch`, `online`, `after`), per operation and per build, and of the steady phases
// (`before` and `after` together). A request belongs to the phase in which it was issued; the
// `switch` phase ends 10 seconds after the first answer of build B.
//
// The load keeps, per record, the last answer the API gave for it from create, update and get
// (`stats.records`: host, type, id, version, values; `laterWrite` when an update of it got no good
// answer, so a higher version than the kept one may be stored): `pnpm rehearse:split` compares
// them with the rows of `tenant.records_v2` (`compareRecords` of tools/rehearse/lib.mjs).
//
// It also counts its writes per host (`stats.writes`: `ok`, the creates and updates answered 2xx,
// each one audit row; `unknown`, those without a good answer, which may have been stored all the
// same): `pnpm rehearse:logs` compares them with the audit rows of its users (KL1).
//
// The marks `drop` and `dropped` (`{ type: 'phase' }` too; no phase of `latencyBy`) give the totals
// `savesDuringDrop` (`savesBetween`): `pnpm rehearse:archive` takes its longest save from it (KL5).
import { fileURLToPath } from 'node:url';
import { apiSession, keepAliveAgent } from './lib.mjs';

/** The operations in the order they are issued: 30% list, 20% get, 10% me, 10% configuration
 * (reads), 10% create and 20% update (writes). */
export const MIX = [
  'list',
  'get',
  'create',
  'list',
  'me',
  'update',
  'get',
  'list',
  'update',
  'config',
];

export const isOk = (status) => status >= 200 && status < 300;

/** p50, p95 and the maximum of a list of durations, in whole milliseconds. */
export function percentiles(values) {
  if (values.length === 0) return { p50: null, p95: null, max: null };
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q) =>
    Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)]);
  return { p50: at(0.5), p95: at(0.95), max: Math.round(sorted[sorted.length - 1]) };
}

/** p50, p95, max and the number of a list of durations. */
export function summary(values) {
  return { ...percentiles(values), count: values.length };
}

/** The phases of the rehearsal, in order, and the two that make up the steady state. */
export const PHASES = ['before', 'switch', 'online', 'after'];
export const STEADY = ['before', 'after'];
/** The build the rehearsal switches to, and how long after its first answer the switch lasts. */
export const SWITCH_BUILD = 'B';
export const SWITCH_TAIL_MS = 10_000;

/**
 * The phase of a request issued at `at` (milliseconds of one clock): `before` until the
 * migration starts (`switchAt`); `switch` until `switchEnd` (the first answer of build B plus
 * `SWITCH_TAIL_MS`; while build B has not answered, the switch goes on); `online` from
 * `onlineAt` until `afterAt`; `after` the rest. A missing mark is `null`.
 */
export function phaseOf(
  at,
  { switchAt = null, switchEnd = null, onlineAt = null, afterAt = null },
) {
  if (switchAt === null || at < switchAt) return 'before';
  if (switchEnd === null || at < switchEnd) return 'switch';
  if (onlineAt !== null && at >= onlineAt && (afterAt === null || at < afterAt)) return 'online';
  return 'after';
}

/**
 * Where the time goes: `samples` are `{ at, op, build, ms }` (`at`: when the request was issued;
 * `build`: the build that answered, `null` for none), `marks` the times `phase` noted
 * (`switch`, `online`, `after`). The switch ends `SWITCH_TAIL_MS` after the first answer
 * (`at + ms`) of `SWITCH_BUILD`. Returns `{ marks, phases, steady }`: `marks` in seconds since
 * `startedAt`, `phases[name]` a `summary` with `byOp` and `byBuild` (a request without a build
 * under `none`), `steady` the `summary` of `STEADY` together.
 */
export function latencyBy(samples, marks = {}, startedAt = 0) {
  // A loop, not `Math.min(...list)`: a long rehearsal has more answers than a call takes arguments.
  let firstB = null;
  for (const s of samples) {
    if (s.build === SWITCH_BUILD && (firstB === null || s.at + s.ms < firstB)) firstB = s.at + s.ms;
  }
  const switchAt = marks.switch ?? null;
  const bounds = {
    switchAt,
    switchEnd:
      switchAt === null || firstB === null ? null : Math.max(switchAt, firstB + SWITCH_TAIL_MS),
    onlineAt: marks.online ?? null,
    afterAt: marks.after ?? null,
  };
  const groups = Object.fromEntries(PHASES.map((p) => [p, []]));
  for (const s of samples) groups[phaseOf(s.at, bounds)].push(s);
  const describe = (list) => {
    const by = (key) => {
      const out = {};
      for (const s of list) {
        const k = s[key] ?? 'none';
        out[k] = out[k] ?? [];
        out[k].push(s.ms);
      }
      return Object.fromEntries(
        Object.keys(out)
          .sort()
          .map((k) => [k, summary(out[k])]),
      );
    };
    return { ...summary(list.map((s) => s.ms)), byOp: by('op'), byBuild: by('build') };
  };
  const seconds = (t) => (t === null ? null : Math.round((t - startedAt) / 100) / 10);
  return {
    marks: {
      switch: seconds(bounds.switchAt),
      firstB: seconds(firstB),
      switchEnd: seconds(bounds.switchEnd),
      online: seconds(bounds.onlineAt),
      after: seconds(bounds.afterAt),
    },
    phases: Object.fromEntries(PHASES.map((p) => [p, describe(groups[p])])),
    steady: summary(STEADY.flatMap((p) => groups[p].map((s) => s.ms))),
  };
}

/**
 * The saves (`create`, `update`) of `samples` that were open at any moment from `from` to `to`,
 * also those that began before or ended after: their `summary`.
 */
export function savesBetween(samples, from, to) {
  return summary(
    samples
      .filter((s) => s.op === 'create' || s.op === 'update')
      .filter((s) => s.at <= to && s.at + s.ms >= from)
      .map((s) => s.ms),
  );
}

/** What one session needs: the record type it writes, the one it lists and ids to read. */
export async function prepare(session) {
  const resolved = await session.call('config.resolved');
  if (resolved.status !== 200) {
    throw new Error(`${session.email}: config.resolved answered ${resolved.status}`);
  }
  const types = resolved.data.config.recordTypes;
  const byKey = (key) => {
    const type = types.find((t) => t.key === key);
    if (!type) throw new Error(`${session.email}: no record type "${key}"`);
    return type;
  };
  const written = byKey('company');
  const nameField = written.fields.find((f) => f.key === 'name')?.id;
  const listed = byKey('deal');
  const seeded = await session.call('records.list', { typeId: written.id, limit: 20 });
  if (seeded.status !== 200 || seeded.data.rows.length === 0) {
    throw new Error(`${session.email}: no record to read (${seeded.status})`);
  }
  return {
    session,
    writtenType: written.id,
    nameField,
    listedType: listed.id,
    readIds: seeded.data.rows.map((r) => r.id),
    /** Records this load created that no request is changing now: `{ id, version }`. */
    idle: [],
  };
}

/**
 * The load over prepared sessions (`prepare`). `start()` issues `rate` requests per second until
 * `stop()`, which resolves to the totals once every open request has ended.
 */
export function createLoad(states, { rate = 60, label = 'load' } = {}) {
  const stats = { total: 0, failed: 0, byOp: {}, byBuild: {}, failures: [], writes: {} };
  /** Per `host id`: the last answer for the record (the highest version answered). */
  const seen = new Map();
  const latencies = [];
  /** Every answer: `{ at, op, build, ms }` (`at`: when the request was issued). */
  const samples = [];
  /** The phases marked so far (`phase`): name to time. */
  const marks = {};
  const open = new Set();
  let issued = 0;
  let timer = null;
  let started = 0;

  function record(op, outcome, ms, at) {
    stats.total++;
    latencies.push(ms);
    samples.push({ at, op, build: outcome.build ?? null, ms });
    stats.byOp[op] ??= { total: 0, failed: 0 };
    const o = stats.byOp[op];
    o.total++;
    if (outcome.build) stats.byBuild[outcome.build] = (stats.byBuild[outcome.build] ?? 0) + 1;
    if (outcome.ok) return;
    stats.failed++;
    o.failed++;
    if (stats.failures.length < 50) {
      stats.failures.push({
        op,
        at: new Date().toISOString(),
        status: outcome.status ?? null,
        build: outcome.build ?? null,
        error: outcome.error ?? null,
      });
    }
  }

  /** Keeps a record answer unless a higher version of the record was answered already. */
  function remember(state, row) {
    if (!row || typeof row.id !== 'string' || !Number.isInteger(row.version)) return;
    const key = `${state.session.host} ${row.id}`;
    const known = seen.get(key);
    if (known && known.version > row.version) return;
    seen.set(key, {
      host: state.session.host,
      typeId: row.typeId ?? state.writtenType,
      id: row.id,
      version: row.version,
      values: row.values ?? {},
      laterWrite: known?.laterWrite ?? false,
    });
  }

  /** A create or update of `state`'s host ended: `ok` when it was answered 2xx. */
  function wrote(state, ok) {
    const host = state.session.host;
    if (!stats.writes[host]) stats.writes[host] = { ok: 0, unknown: 0 };
    const w = stats.writes[host];
    if (ok) w.ok++;
    else w.unknown++;
  }

  /** An update of `id` got no good answer: it may have been stored all the same. */
  function writeUnknown(state, id) {
    const known = seen.get(`${state.session.host} ${id}`);
    if (known) known.laterWrite = true;
  }

  async function run(op, state) {
    const { session } = state;
    const n = issued;
    const at = Date.now();
    const t0 = performance.now();
    const took = () => performance.now() - t0;
    let taken = null;
    let writing = false;
    try {
      let r;
      if (op === 'list') {
        r = await session.call('records.list', { typeId: state.listedType, limit: 20 });
      } else if (op === 'get') {
        const id = state.readIds[n % state.readIds.length];
        r = await session.call('records.get', { typeId: state.writtenType, id });
        if (isOk(r.status)) remember(state, r.data);
      } else if (op === 'me') {
        r = await session.call('me.get');
      } else if (op === 'config') {
        r = await session.call('config.resolved');
      } else if (op === 'update' && state.idle.length > 0) {
        taken = state.idle.shift();
        writing = true;
        r = await session.call('records.update', {
          typeId: state.writtenType,
          id: taken.id,
          expectedVersion: taken.version,
          values: { [state.nameField]: `${label} ${n} changed` },
        });
        writing = false;
        wrote(state, isOk(r.status));
        if (isOk(r.status)) {
          state.idle.push({ id: taken.id, version: r.data.version });
          remember(state, r.data);
        } else {
          writeUnknown(state, taken.id);
        }
        taken = null;
      } else {
        // `create`, and `update` while no record of this load is idle.
        writing = true;
        r = await session.call('records.create', {
          typeId: state.writtenType,
          values: { [state.nameField]: `${label} ${n}` },
        });
        writing = false;
        wrote(state, isOk(r.status));
        if (isOk(r.status)) {
          state.idle.push({ id: r.data.id, version: r.data.version });
          remember(state, r.data);
        }
      }
      const detail = isOk(r.status) ? undefined : r.text.slice(0, 300);
      record(
        op,
        { ok: isOk(r.status), status: r.status, build: r.build, error: detail },
        took(),
        at,
      );
    } catch (error) {
      if (writing) wrote(state, false);
      if (taken) {
        writeUnknown(state, taken.id);
        state.idle.push(taken);
      }
      record(
        op,
        { ok: false, error: error instanceof Error ? error.message : String(error) },
        took(),
        at,
      );
    }
  }

  function issue() {
    const state = states[issued % states.length];
    const op = MIX[Math.floor(issued / states.length) % MIX.length];
    issued++;
    const p = run(op, state).finally(() => open.delete(p));
    open.add(p);
  }

  return {
    stats,
    /** How many records the load has an answer for. */
    seen: () => seen.size,
    open: () => open.size,
    /** Marks the start of a phase of the rehearsal (`switch`, `online`, `after`) at `at`. */
    phase(name, at = Date.now()) {
      marks[name] = at;
    },
    start() {
      started = Date.now();
      timer = setInterval(() => {
        const due = Math.floor(((Date.now() - started) * rate) / 1000);
        while (issued < due) issue();
      }, 5);
    },
    async stop() {
      if (timer) clearInterval(timer);
      timer = null;
      while (open.size > 0) await Promise.allSettled([...open]);
      return {
        ...stats,
        seconds: (Date.now() - started) / 1000,
        rate,
        latencyMs: percentiles(latencies),
        latencyBy: latencyBy(samples, marks, started),
        ...(marks.drop !== undefined && marks.dropped !== undefined
          ? { savesDuringDrop: savesBetween(samples, marks.drop, marks.dropped) }
          : {}),
        records: [...seen.values()],
      };
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const options = JSON.parse(process.argv[2] ?? '{}');
  // The switch proxy keeps an idle connection for 65 s.
  const agent = keepAliveAgent(128, 60_000);
  try {
    const sessions = [];
    for (const { email, host } of options.users) {
      sessions.push(await apiSession(options.port, host, email, options.inboxDir, { agent }));
    }
    const states = [];
    for (const s of sessions) states.push(await prepare(s));
    const load = createLoad(states, { rate: options.rate, label: options.label });
    process.send?.({ type: 'ready', users: sessions.map((s) => s.email) });
    load.start();
    const progress = setInterval(() => {
      process.send?.({
        type: 'progress',
        total: load.stats.total,
        failed: load.stats.failed,
        seen: load.seen(),
      });
    }, 1000);
    process.on('message', async (message) => {
      if (message?.type === 'mark') {
        process.send?.({ type: 'marked', name: message.name, total: load.stats.total });
        return;
      }
      if (message?.type === 'phase') {
        load.phase(message.name, message.at ?? Date.now());
        return;
      }
      if (message?.type !== 'stop') return;
      clearInterval(progress);
      const stats = await load.stop();
      process.send?.({ type: 'done', stats }, () => process.exit(0));
    });
  } catch (error) {
    process.send?.({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
    process.exit(1);
  }
}
