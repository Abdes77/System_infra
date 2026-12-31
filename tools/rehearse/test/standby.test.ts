// `pnpm rehearse:standby` (tools/rehearse/standby.mjs, docs/design/part-31.md 2.12 and section 9):
// the options, the verdicts KSB1 to KSB3, the split of lost writes at `dataUpTo`, the pause of a
// planned switch, what counts as acknowledged, the log rows and the exit code. No database.

import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { prepareHosting, readTargets } from '../../standby/hosting.mjs';
import {
  ackedAround,
  exitCodeOf,
  KSB_IDS,
  KSB_TARGETS,
  kpiRow,
  ksb1Verdict,
  ksb2Verdict,
  ksb3Verdict,
  LIMITS,
  lagSamples,
  loadSession,
  notMeasured,
  parseRehearseArgs,
  pauseOf,
  rehearsalBase,
  repointer,
  splitLost,
  standbyVarsOf,
  switchVars,
  withoutDbUrls,
} from '../standby.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const fakeCluster = (port: number) => ({
  url: (db: string, role: string) => `postgres://erp_${role}:pw-${role}@127.0.0.1:${port}/${db}`,
});

const status = (pairs: unknown[]) => JSON.stringify({ event: 'standby.status', pairs });
const streaming = (lagSeconds: number | null) => ({ name: 'main', state: 'streaming', lagSeconds });

describe('the options', () => {
  it('takes --log and --gate and refuses anything else with the usage', () => {
    expect(parseRehearseArgs([])).toEqual({ log: false, gate: false });
    expect(parseRehearseArgs(['--gate', '--log'])).toEqual({ log: true, gate: true });
    const lines: string[] = [];
    expect(parseRehearseArgs(['--registry'], (l: string) => lines.push(l))).toBeUndefined();
    expect(lines).toEqual([
      'unknown option "--registry"',
      'usage: pnpm rehearse:standby [--log] [--gate]',
    ]);
  });
});

describe('KSB1: the lag under write load', () => {
  it('reads the samples of the watcher lines and ignores the other events', () => {
    const lines = [
      JSON.stringify({ event: 'standby.sync', pair: 'main' }),
      status([streaming(0.4)]),
      'not json',
      status([{ name: 'main', state: 'copying' }]),
    ];
    expect(lagSamples(lines)).toEqual([
      { name: 'main', state: 'streaming', lagSeconds: 0.4 },
      { name: 'main', state: 'copying', lagSeconds: null },
    ]);
  });

  it('passes with p95 at most 5 s and no sample above 60 s', () => {
    const samples = [0, 0.2, 0.5, 1, 1.5, 2, 0.1, 0.3, 0.4, 5].map(streaming);
    const v = ksb1Verdict(samples);
    expect(v).toMatchObject({ pass: true, value: 5, reasons: [] });
    expect(v.text).toBe('lag p95 5 s, max 5 s over 10 sample(s) every 2 s under write load');
  });

  it('misses a p95 over 5 s, a sample over 60 s, a pair not streaming and too few samples', () => {
    const slow = [...Array(19).fill(1), 6].map(streaming);
    expect(ksb1Verdict([...slow, streaming(6)]).reasons).toEqual(['lag p95 6 s, over 5 s']);
    const spike = [...Array(30).fill(0.5), 61].map(streaming);
    expect(ksb1Verdict(spike).reasons).toEqual(['lag max 61 s, over 60 s']);
    const broken = [...Array(9).fill(0.5).map(streaming), { name: 'main', state: 'broken' }];
    expect(ksb1Verdict(broken).reasons).toEqual(['1 sample(s) not streaming or without a lag']);
    expect(ksb1Verdict([streaming(0)]).reasons).toEqual([
      `1 lag sample(s), fewer than ${LIMITS.minLagSamples}`,
    ]);
    expect(ksb1Verdict([])).toMatchObject({ pass: false, value: null });
  });
});

describe('the acknowledged writes', () => {
  it('counts only a records.create answered 2xx with an id, at the time the answer came', async () => {
    const acked: { id: string; at: number }[] = [];
    const answers = [
      { status: 200, data: { id: 'r1', version: 1 } },
      { status: 503, data: { code: 'SERVICE_UNAVAILABLE' } },
      { status: 200, data: { id: 'r2', version: 2 } },
      { status: 200, data: {} },
    ];
    const client = { call: async () => answers.shift() };
    let clock = 1000;
    const session = loadSession(client, { host: 'h', email: 'e', acked, now: () => clock++ });
    expect(await session.call('records.create', {})).toEqual({
      status: 200,
      data: { id: 'r1', version: 1 },
      text: '',
    });
    const refused = await session.call('records.create', {});
    expect(refused.text).toBe('{"code":"SERVICE_UNAVAILABLE"}');
    await session.call('records.update', {});
    await session.call('records.create', {});
    expect(acked).toEqual([{ id: 'r1', at: 1000 }]);
    await expect(
      loadSession(
        { call: async () => Promise.reject(new Error('reset')) },
        {
          host: 'h',
          email: 'e',
          acked,
        },
      ).call('records.create', {}),
    ).rejects.toThrow('reset');
    expect(acked).toHaveLength(1);
  });

  it('splits the missing ones at dataUpTo; without dataUpTo every missing one is older', () => {
    const upTo = '2026-12-18T10:00:00.000Z';
    const at = (iso: string) => Date.parse(iso);
    const acked = [
      { id: 'kept', at: at('2026-12-18T09:59:00.000Z') },
      { id: 'old', at: at('2026-12-18T09:59:59.999Z') },
      { id: 'edge', at: at(upTo) },
      { id: 'new', at: at('2026-12-18T10:00:01.000Z') },
    ];
    expect(splitLost(acked, new Set(['kept']), upTo)).toEqual({
      older: ['old'],
      newer: ['edge', 'new'],
    });
    expect(splitLost(acked, new Set(['kept']), null)).toEqual({
      older: ['old', 'edge', 'new'],
      newer: [],
    });
  });
});

describe('the writes a reading rests on', () => {
  const acked = [9, 10, 11, 12].map((s) => ({ id: `r${s}`, at: Date.UTC(2026, 11, 18, 10, 0, s) }));
  const at = (s: number) => new Date(Date.UTC(2026, 11, 18, 10, 0, s)).toISOString();

  it('counts the ones answered before a time, and at or after it or a second one', () => {
    expect(ackedAround(acked, at(10))).toEqual({ before: 1, after: 3 });
    expect(ackedAround(acked, at(10), at(12))).toEqual({ before: 1, after: 1 });
  });

  it('counts none for a time that is missing, so a stale or absent dataUpTo is a miss', () => {
    expect(ackedAround(acked, null)).toEqual({ before: 0, after: 0 });
    expect(ackedAround(acked, at(1)).before).toBe(0);
  });
});

describe('KSB2: the disaster switch', () => {
  const good = {
    switchCode: 0,
    stagesSeconds: 12.5,
    signedIn: true,
    knownRecord: true,
    ackedOlder: 120,
    lostOlder: 0,
    lostNewer: 3,
    dataUpTo: '2026-12-18T10:00:00.000Z',
  };

  it('passes with every scripted stage within 300 s, sign-in, the known record and no older loss', () => {
    const v = ksb2Verdict(good);
    expect(v).toMatchObject({ pass: true, value: 12.5, reasons: [] });
    expect(v.text).toContain('0 of 120 acknowledged writes older than dataUpTo lost (3 newer lost');
  });

  it('names every miss', () => {
    expect(
      ksb2Verdict({
        ...good,
        switchCode: 1,
        stagesSeconds: 301,
        signedIn: false,
        knownRecord: false,
        ackedOlder: 0,
        lostOlder: 2,
      }).reasons,
    ).toEqual([
      'the disaster switch exited with 1',
      'scripted stages 301 s, over 300 s',
      'the sign-in on the standby failed',
      'the known record was not read back on the standby',
      'no acknowledged write older than dataUpTo to check',
      '2 acknowledged write(s) older than dataUpTo lost',
    ]);
    expect(ksb2Verdict({ ...good, stagesSeconds: null }).pass).toBe(false);
  });
});

describe('KSB3: the planned switch back', () => {
  it('passes with no acknowledged write lost and a pause of at most 120 s', () => {
    expect(
      ksb3Verdict({ switchCode: 0, pauseSeconds: 120, acked: 60, ackedBefore: 40, lost: 0 }),
    ).toMatchObject({
      pass: true,
      value: 120,
    });
    expect(
      ksb3Verdict({ switchCode: 1, pauseSeconds: 120.1, acked: 60, ackedBefore: 40, lost: 1 })
        .reasons,
    ).toEqual([
      'the planned switch exited with 1',
      'pause 120.1 s, over 120 s',
      '1 acknowledged write(s) lost',
    ]);
    // Writes acknowledged only after the switch, by A itself, prove nothing about B's.
    expect(
      ksb3Verdict({ switchCode: 0, pauseSeconds: 1, acked: 20, ackedBefore: 0, lost: 0 }).reasons,
    ).toEqual(['no write acknowledged before the pause to check']);
  });

  it('measures the pause from the start of fence to the end of hosting', () => {
    const stage = (id: string, startedAt: string, finishedAt: string) => ({
      id,
      startedAt,
      finishedAt,
      ms: Date.parse(finishedAt) - Date.parse(startedAt),
    });
    const state = {
      stages: [
        stage('preflight', '2026-12-18T10:00:00.000Z', '2026-12-18T10:00:05.000Z'),
        stage('fence', '2026-12-18T10:00:05.000Z', '2026-12-18T10:00:06.000Z'),
        stage('final-beat', '2026-12-18T10:00:06.000Z', '2026-12-18T10:00:07.000Z'),
        stage('hosting', '2026-12-18T10:00:07.000Z', '2026-12-18T10:00:09.340Z'),
        stage('after', '2026-12-18T10:00:09.340Z', '2026-12-18T10:00:30.000Z'),
      ],
    };
    expect(pauseOf(state)).toBe(4.3);
    expect(pauseOf({ stages: state.stages.slice(0, 3) })).toBeNull();
    expect(pauseOf(null)).toBeNull();
  });
});

describe('the rows, the readings and the exit code', () => {
  it('writes one row per reading with its step tag and verdict', () => {
    const met = ksb3Verdict({
      switchCode: 0,
      pauseSeconds: 2.5,
      acked: 63,
      ackedBefore: 40,
      lost: 0,
    });
    expect(kpiRow('KSB3', '2026-12-18', 'TS7AS10', met)).toBe(
      '| 2026-12-18 | TS7AS10 | KSB3 | planned switch back: pause 2.5 s (fence to hosting); 0 of 63 acknowledged writes lost | target met; pnpm rehearse:standby on two private clusters |',
    );
    const missed = notMeasured('check failed: a | b');
    expect(kpiRow('KSB1', '2026-12-18', 'manual', missed)).toBe(
      '| 2026-12-18 | manual | KSB1 | no reading | target missed: not measured: check failed: a / b; pnpm rehearse:standby on two private clusters |',
    );
    expect(KSB_IDS).toEqual(['KSB1', 'KSB2', 'KSB3']);
    expect(Object.keys(KSB_TARGETS)).toEqual(KSB_IDS);
  });

  it('exits 1 after a failed check, and with --gate on any reading that is not a pass', () => {
    const pass = { value: 1, target: 't', pass: true };
    const miss = { value: 200, target: 't', pass: false };
    const none = { value: null, target: 't', pass: false };
    expect(exitCodeOf({ failed: false, entries: [pass, miss], argv: [] })).toBe(0);
    expect(exitCodeOf({ failed: false, entries: [pass, miss], argv: ['--gate'] })).toBe(1);
    expect(exitCodeOf({ failed: false, entries: [pass, none], argv: ['--gate'] })).toBe(1);
    expect(exitCodeOf({ failed: false, entries: [pass, pass, pass], argv: ['--gate'] })).toBe(0);
    expect(exitCodeOf({ failed: true, entries: [pass], argv: [] })).toBe(1);
  });
});

describe('the environments of the run', () => {
  it('drops every database URL of the shell', () => {
    expect(
      withoutDbUrls({
        PATH: '/bin',
        CLIENT_PLATFORM_DATABASE_URL: 'x',
        TENANT_DATABASE_URL_B: 'y',
        DISPATCH_TENANT_DATABASE_URL: 'z',
      }),
    ).toEqual({ PATH: '/bin' });
  });

  it("drops the shell's standby, switch and Vercel settings too (no heartbeat call, no hosted target)", () => {
    expect(
      rehearsalBase({
        PATH: '/bin',
        APP_ENV: 'development',
        CLIENT_PLATFORM_DATABASE_URL: 'x',
        STANDBY_URLS: 'main=postgres://hosted',
        STANDBY_HEARTBEAT_URL: 'https://uptime.example/beat',
        STANDBY_LAG_LIMIT_SECONDS: '600',
        SWITCH_CLIENT_TENANT_DATABASE_URL_EU: 'postgres://hosted',
        SWITCH_ADMIN_PLATFORM_DATABASE_URL: 'postgres://hosted',
        VERCEL_TOKEN: 'token',
      }),
    ).toEqual({ PATH: '/bin', APP_ENV: 'development' });
  });

  it('gives the targets client and admin every value prepareHosting needs for the driver local', () => {
    const a = fakeCluster(5001);
    const b = fakeCluster(5002);
    const env = {
      MIGRATOR_PLATFORM_DATABASE_URL: a.url('erp', 'migrator'),
      MIGRATOR_TENANT_DATABASE_URL: a.url('erp', 'migrator'),
      APP_DOMAIN: 'localhost:3000',
      ...switchVars(b),
    };
    const targets = readTargets().filter((t: { name: string }) =>
      ['client', 'admin'].includes(t.name),
    );
    const prepared = prepareHosting(targets, env, { driver: 'local', local: async () => {} });
    expect(prepared.targets.map((t: { name: string }) => t.name)).toEqual(['client', 'admin']);
    expect(prepared.targets[0]).toMatchObject({
      driver: 'local',
      healthUrl: 'https://app.localhost:3000/api/health',
      variables: {
        PLATFORM_DATABASE_URL: b.url('erp', 'client'),
        TENANT_DATABASE_URL: b.url('erp', 'client'),
      },
    });
    expect(prepared.targets[1]).toMatchObject({
      healthUrl: 'https://admin.localhost:3000/api/health',
      variables: {
        PLATFORM_DATABASE_URL: b.url('erp', 'admin'),
        TENANT_DATABASE_URL: b.url('erp', 'admin'),
      },
    });
    expect(standbyVarsOf(b, a)).toEqual({
      STANDBY_URLS: `main=${a.url('erp', 'migrator')}`,
      STANDBY_REPLICATOR_URLS: `main=${a.url('erp', 'replicator')}`,
      STANDBY_SOURCE_URLS: `main=${b.url('erp', 'replicator')}`,
    });
  });

  it("re-points the process's role URLs of each target at the new values", async () => {
    const env: Record<string, string> = { CLIENT_TENANT_DATABASE_URL: 'old', OTHER: 'kept' };
    const apply = repointer(env);
    await apply({ name: 'client' }, { PLATFORM_DATABASE_URL: 'p', TENANT_DATABASE_URL: 't' });
    await apply({ name: 'admin' }, { PLATFORM_DATABASE_URL: 'ap' });
    expect(env).toEqual({
      CLIENT_TENANT_DATABASE_URL: 't',
      CLIENT_PLATFORM_DATABASE_URL: 'p',
      ADMIN_PLATFORM_DATABASE_URL: 'ap',
      OTHER: 'kept',
    });
  });
});
