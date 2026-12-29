// The watcher, the status and resume on two private clusters (tools/standby/status.mjs, watch.mjs,
// docs/design/part-31.md 2.6, 2.9), with a local HTTP listener as the heartbeat and a lag limit of
// 3 s: a streaming pair gets its heartbeat; a disabled subscription reads `disabled` and gets none,
// and `standby:resume` brings it back, with a table published while it stood still; a lock held on the standby blocks the apply worker, the lag
// grows past the limit, the heartbeat stops and `standby.lag_high` is logged, and once released it
// streams again; with the slot dropped on the primary the pair reads `broken`.
import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadStandbyConfig } from '../config.mjs';
import { waitFor } from '../pg-local.mjs';
import { standbyInit } from '../setup.mjs';
import { runStatus, standbyStatus } from '../status.mjs';
import { standbySync, subscriptionName } from '../sync.mjs';
import { runResume, runWatch, standbyWatch } from '../watch.mjs';
import { usePair } from './support.ts';

const CASE_MS = 120_000;
const INIT_MS = 180_000;
const WAIT_MS = 60_000;
const LAG_LIMIT = 3;
const pair = usePair();
const token = randomBytes(8).toString('hex');
const sub = subscriptionName('main');

let server: Server | undefined;
let hits = 0;
let heartbeatUrl = '';

function env(): Record<string, string> {
  const p = pair();
  return {
    ...p.primaryEnv,
    ...p.standbyVars,
    STANDBY_HEARTBEAT_URL: heartbeatUrl,
    STANDBY_LAG_LIMIT_SECONDS: String(LAG_LIMIT),
  };
}

function mainPair() {
  const c = loadStandbyConfig(env());
  const p = c.pairs.find((x) => x.name === 'main');
  if (!p) throw new Error('no pair main');
  return { c, p };
}

const state = async () => {
  const { c, p } = mainPair();
  return standbyStatus(p, { clean: c.clean, beatIntervalSeconds: 1 });
};

/** `standby:watch --once --interval 1`: the exit code, the JSON lines and the heartbeats it sent. */
async function once() {
  const lines: string[] = [];
  const before = hits;
  const code = await runWatch({
    argv: ['--once', '--interval', '1'],
    env: env(),
    log: (l: string) => lines.push(l),
    heartbeatTimeoutMs: 2000,
  });
  for (const line of lines) expect(line).not.toContain(token);
  return { code, events: lines.map((l) => JSON.parse(l)), sent: hits - before };
}

let tick = 0;
async function insertTick() {
  tick += 1;
  await pair().a.query('erp', `insert into synth.ticks (id, at) values (${tick}, now())`);
}

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.method === 'GET' && req.url === `/beat/${token}`) hits += 1;
    res.end('ok');
  });
  await new Promise<void>((done) => server?.listen(0, '127.0.0.1', done));
  heartbeatUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/beat/${token}`;

  const { c, p } = mainPair();
  await standbyInit({ pairs: [p], clean: c.clean }, { log: () => {}, timeoutMs: INIT_MS });
  // A table the primary keeps writing to, made on both sides as a migration would, then published.
  const migration =
    'set role erp_migrator; create schema synth; create table synth.ticks (id bigint primary key, at timestamptz not null); reset role';
  await Promise.all([pair().a.query('erp', migration), pair().b.query('erp', migration)]);
  expect((await standbySync(p, { clean: c.clean })).tablesAdded).toEqual(['synth.ticks']);
  await waitFor(async () => (await state()).state === 'streaming', {
    timeoutMs: WAIT_MS,
    label: 'the pair to stream after the sync',
  });
}, INIT_MS + WAIT_MS);

afterAll(async () => {
  await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
});

describe('standby:status, standby:watch and standby:resume', () => {
  it(
    'a streaming pair reads streaming and gets its heartbeat',
    async () => {
      const r = await once();
      expect(r.code).toBe(0);
      expect(r.sent).toBe(1);
      const status = r.events.find((e) => e.event === 'standby.status');
      expect(status).toMatchObject({
        healthy: true,
        heartbeat: 'sent',
        lagLimitSeconds: LAG_LIMIT,
      });
      expect(status.pairs[0]).toMatchObject({
        name: 'main',
        state: 'streaming',
        behind: [],
        unpublished: [],
        slot: { active: true },
      });
      expect(status.pairs[0].lagSeconds).toBeLessThanOrEqual(LAG_LIMIT);
      const lines: string[] = [];
      expect(
        await runStatus({ argv: ['--names', 'main'], env: env(), log: (l) => lines.push(l) }),
      ).toBe(0);
      expect(lines[0]).toMatch(/^main: streaming, lag [0-9.]+ s, data up to /);
      const json: string[] = [];
      expect(await runStatus({ argv: ['--json'], env: env(), log: (l) => json.push(l) })).toBe(0);
      expect(JSON.parse(json[0] ?? '{}')).toMatchObject({ healthy: true });
    },
    CASE_MS,
  );

  it(
    'a disabled subscription reads disabled and gets no heartbeat; standby:resume brings it back',
    async () => {
      await pair().b.query('erp', `alter subscription ${sub} disable`);
      await waitFor(async () => (await state()).state === 'disabled', {
        timeoutMs: WAIT_MS,
        label: 'the pair to read disabled',
      });
      await insertTick();
      const r = await once();
      expect(r.code).toBe(1);
      expect(r.sent).toBe(0);
      expect(r.events).toContainEqual({ event: 'standby.broken', pair: 'main', state: 'disabled' });
      const lines: string[] = [];
      expect(await runStatus({ env: env(), log: (l) => lines.push(l) })).toBe(1);
      expect(lines[0]).toMatch(/^main: disabled/);

      // A table a migration adds while the copy stands still: the sync publishes it without the
      // refresh a disabled subscription refuses, and the resume copies its rows.
      const later =
        'set role erp_migrator; create table synth.later (id bigint primary key); reset role';
      await Promise.all([pair().a.query('erp', later), pair().b.query('erp', later)]);
      await pair().a.query('erp', 'insert into synth.later values (1), (2)');
      const { c, p } = mainPair();
      const synced: string[] = [];
      expect(
        (await standbySync(p, { clean: c.clean, log: (l: string) => synced.push(l) })).tablesAdded,
      ).toEqual(['synth.later']);
      expect(synced[0]).toBe(
        'standby sync main: the subscription is disabled; pnpm standby:resume copies the added tables',
      );

      const resumed: string[] = [];
      expect(
        await runResume({ argv: ['--names', 'main'], env: env(), log: (l) => resumed.push(l) }),
      ).toBe(0);
      expect(resumed.at(-1)).toBe(
        'standby:resume main: the subscription is enabled; the copy goes on',
      );
      await waitFor(
        async () => {
          const r2 = await once();
          return r2.code === 0 && r2.sent === 1;
        },
        { timeoutMs: WAIT_MS, intervalMs: 500, label: 'a heartbeat after the resume' },
      );
      const rows = await pair().b.query('erp', `select 1 from synth.ticks where id = ${tick}`);
      expect(rows).toHaveLength(1);
      await waitFor(
        async () => (await pair().b.query('erp', 'select id from synth.later')).length === 2,
        { timeoutMs: WAIT_MS, label: 'the rows of the table added while disabled' },
      );
    },
    CASE_MS,
  );

  it(
    'a lock on the standby stops the copy: the lag passes the limit, the heartbeat stops, lag_high is logged; released, it streams again',
    async () => {
      const { c } = mainPair();
      const events: Record<string, unknown>[] = [];
      const stop = new AbortController();
      const watching = standbyWatch(c, {
        intervalSeconds: 1,
        heartbeatTimeoutMs: 2000,
        signal: stop.signal,
        log: (l: string) => {
          expect(l).not.toContain(token);
          events.push(JSON.parse(l));
        },
      });
      const statuses = () => events.filter((e) => e.event === 'standby.status');
      let release: () => void = () => {};
      let locker: postgres.Sql | undefined;
      let writing: NodeJS.Timeout | undefined;
      try {
        await waitFor(() => statuses().some((e) => e.heartbeat === 'sent'), {
          timeoutMs: WAIT_MS,
          label: 'a first heartbeat of the watcher',
        });
        // The lock is held in an open transaction on the standby; the apply worker waits for it.
        locker = postgres(pair().b.url('erp', 'migrator'), { max: 1, onnotice: () => {} });
        const locked = new Promise<void>((resolveLocked) => {
          const held = locker?.begin(async (tx) => {
            await tx`lock table synth.ticks in access exclusive mode`;
            resolveLocked();
            await new Promise<void>((r) => {
              release = r;
            });
          });
          held?.catch(() => {});
        });
        await locked;
        writing = setInterval(() => insertTick().catch(() => {}), 500);
        await waitFor(() => events.some((e) => e.event === 'standby.lag_high'), {
          timeoutMs: WAIT_MS,
          label: 'standby.lag_high',
        });
        const highAt = events.findIndex((e) => e.event === 'standby.lag_high');
        const hitsAtHigh = hits;
        const lastStatus = events
          .slice(0, highAt)
          .reverse()
          .find((e) => e.event === 'standby.status');
        expect(lastStatus).toMatchObject({ healthy: false, heartbeat: 'withheld' });
        expect(events[highAt]).toMatchObject({ pair: 'main', limitSeconds: LAG_LIMIT });
        expect(events[highAt]?.lagSeconds as number).toBeGreaterThan(LAG_LIMIT);
        // Two more checks while the lock is held: still no heartbeat.
        const seen = statuses().length;
        await waitFor(() => statuses().length >= seen + 2, {
          timeoutMs: WAIT_MS,
          label: 'two more checks',
        });
        expect(hits).toBe(hitsAtHigh);
        expect(
          statuses()
            .slice(-2)
            .map((e) => e.heartbeat),
        ).toEqual(['withheld', 'withheld']);

        clearInterval(writing);
        writing = undefined;
        release();
        const afterRelease = statuses().length;
        await waitFor(
          () =>
            statuses()
              .slice(afterRelease)
              .some((e) => e.heartbeat === 'sent'),
          { timeoutMs: WAIT_MS, label: 'a heartbeat after the lock was released' },
        );
        expect(hits).toBeGreaterThan(hitsAtHigh);
        const rows = await pair().b.query('erp', `select 1 from synth.ticks where id = ${tick}`);
        expect(rows).toHaveLength(1);
      } finally {
        if (writing) clearInterval(writing);
        release();
        stop.abort();
        expect(await watching).toBe(0);
        await locker?.end({ timeout: 5 });
      }
      expect(events.filter((e) => e.event === 'standby.sync')).toHaveLength(1);
      expect((await state()).state).toBe('streaming');
    },
    CASE_MS,
  );

  it(
    'with the slot dropped on the primary the pair reads broken',
    async () => {
      await pair().b.query('erp', `alter subscription ${sub} disable`);
      await waitFor(
        async () =>
          (
            await pair().a.query(
              'erp',
              `select 1 from pg_replication_slots where slot_name = '${sub}' and not active`,
            )
          ).length === 1,
        { timeoutMs: WAIT_MS, label: 'the slot to be let go' },
      );
      await pair().a.query('erp', `select pg_drop_replication_slot('${sub}')`);
      const s = await state();
      expect(s).toMatchObject({
        state: 'broken',
        slot: { active: false, walStatus: null, retainedBytes: null },
      });
      const r = await once();
      expect(r.code).toBe(1);
      expect(r.sent).toBe(0);
      expect(r.events).toContainEqual({ event: 'standby.broken', pair: 'main', state: 'broken' });
      const lines: string[] = [];
      expect(await runStatus({ env: env(), log: (l) => lines.push(l) })).toBe(1);
      expect(lines[0]).toMatch(/^main: broken, .*no slot on the primary/);
    },
    CASE_MS,
  );
});
