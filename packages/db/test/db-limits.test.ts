// `setDbLimits` (Q45.112): a process that asks for it never holds more connections than it was
// given, over all databases together, and no statement runs longer than its limit; one that does not
// ask is as before. The setter works once per process, so every case starts a process of its own
// (db-limits.child.ts); its connections are counted at the server, in `pg_stat_activity`, by this
// one. Three databases of this file's own; the first is the platform's too.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Env } from '../src/env.ts';
import { newId } from '../src/id.ts';
import { credentialAad, loadSecretKeys, sealSecret } from '../src/seal.ts';
import { closeConnections, LOCAL_SUPERUSER, restoreProcessEnv } from '../src/testing.ts';
import type { ChildConfig } from './db-limits.child.ts';
import {
  createScratch,
  dropScratch,
  envFor,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
} from './registry/scratch.ts';

// This file shares its worker: it starts and ends with fresh modules, and leaves the environment as
// it found it (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const root = fileURLToPath(new URL('../../..', import.meta.url));
const childFile = fileURLToPath(new URL('./db-limits.child.ts', import.meta.url));
const CASE_MS = 60_000;

const run = randomBytes(4).toString('hex');
const DEDICATED = `d${run}`;
const RESTORE = `r${run}`;
const REFUSED = `x${run}`;
/** The databases by id, as the environment of the child names them. */
const IDS = ['la', 'lb', 'lc'] as const;
const scratch: string[] = [];
let env: Env = {};
let config: ChildConfig | undefined;
let watcher: ReturnType<typeof postgres> | undefined;

/** A URL of the client whose connections `pg_stat_activity` shows under `app`. */
function urlOf(app: string, db: string, password?: string): string {
  const url = platformUrlFor('client', db);
  url.searchParams.set('application_name', app);
  if (password) url.password = password;
  return url.toString();
}

beforeAll(async () => {
  for (const _ of IDS) scratch.push(await createScratch('erp_ts6a_limits_'));
  const [first] = scratch as [string];
  const ring = `k1:${randomBytes(32).toString('base64')}`;
  const tenants = { la: newId(), lb: newId(), lc: newId() };
  env = { ...envFor(first), DATABASE_SECRET_KEYS: ring };
  // The limits of the test environment would hide those under test.
  delete env.TENANT_STATEMENT_TIMEOUT_MS;
  env.CLIENT_PLATFORM_DATABASE_URL = urlOf('platform', first);
  IDS.forEach((id, i) => {
    env[`CLIENT_TENANT_DATABASE_URL_${id.toUpperCase()}`] = urlOf(id, scratch[i] as string);
    env[`MIGRATOR_TENANT_DATABASE_URL_${id.toUpperCase()}`] = platformUrlFor(
      'migrator',
      scratch[i],
    ).toString();
  });
  config = {
    tenants,
    dedicated: DEDICATED,
    restore: RESTORE,
    refused: REFUSED,
  };
  for (const [i, name] of scratch.entries()) {
    const sql = postgres(platformUrlFor('migrator', name).toString(), { max: 1, onnotice() {} });
    try {
      // A copy says it is the database `main`; without an id it serves the one it is named by.
      await sql.unsafe(`delete from hosting.settings where key = 'database_id'`);
      if (i > 0) continue;
      await sql.unsafe(
        `insert into platform.databases (id, region, kind, host, state)
         select id, 'eu', kind, 'local', 'active'
           from unnest($1::text[], $2::text[]) as t (id, kind)`,
        [
          [...IDS, DEDICATED, RESTORE, REFUSED],
          ['shared', 'shared', 'shared', 'dedicated', 'restore', 'shared'],
        ],
      );
      await sql.unsafe(
        `insert into platform.plans (key, name) values ('testing', 'Testing')
         on conflict (key) do nothing`,
      );
      for (const id of IDS) {
        await sql.unsafe(
          `insert into platform.tenants (id, name, subdomain, status, database_id, plan_key, created_at)
           values ($1::uuid, 'Limits', $2, 'active', $3, 'testing', now())`,
          [tenants[id], `l${tenants[id].replaceAll('-', '').slice(-20)}`, id],
        );
      }
      const keys = loadSecretKeys({ DATABASE_SECRET_KEYS: ring });
      for (const [id, url] of [
        [DEDICATED, urlOf('dedicated', first)],
        [RESTORE, urlOf('restore', first)],
        [REFUSED, urlOf('refused', first, randomBytes(12).toString('hex'))],
      ] as const) {
        await sql.unsafe(
          `insert into platform.database_credentials (database_id, role, sealed, key_id)
           values ($1, 'client', $2, 'k1')`,
          [id, sealSecret(url, credentialAad(id, 'client'), keys)],
        );
      }
    } finally {
      await sql.end({ timeout: 5 });
    }
  }
  const url = platformUrlFor('migrator', 'postgres', LOCAL_SUPERUSER);
  watcher = postgres(url.toString(), { max: 1, max_lifetime: null, onnotice() {} });
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await watcher?.end({ timeout: 5 });
  for (const name of scratch) dropScratch(name);
}, SCRATCH_TIMEOUT_MS);

interface Seen {
  answer: Record<string, never>;
  /** The most connections open at one moment, by application name. */
  most: Record<string, number>;
  /** The most open to tenant databases at one moment, all together, and to the platform's. */
  tenant: number;
  samples: number;
}

/** Runs one scenario and counts the connections of its process at the server all the while. */
async function scenario(name: string): Promise<Seen> {
  const childEnv = { ...env, TSX_TSCONFIG_PATH: join(root, 'tools/dev/tsconfig.json') };
  const child = spawn(
    process.execPath,
    ['--import', 'tsx', childFile, name, JSON.stringify(config)],
    {
      cwd: root,
      env: childEnv as NodeJS.ProcessEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let out = '';
  let err = '';
  child.stdout.on('data', (chunk) => {
    out += chunk;
  });
  child.stderr.on('data', (chunk) => {
    err += chunk;
  });
  let ended = false;
  const exit = new Promise<number | null>((resolve) => {
    child.once('close', (code) => {
      ended = true;
      resolve(code);
    });
  });
  const seen: Seen = { answer: {}, most: {}, tenant: 0, samples: 0 };
  try {
    while (!ended) {
      // Not one the server is still opening: for a moment it stands there with no state and not yet
      // with its name, and would count for no pool. One that is open and has no name does count.
      const rows =
        (await watcher?.unsafe(
          `select application_name as app, count(*)::int as n from pg_stat_activity
            where datname = any($1::text[]) and usename = 'erp_client'
              and not (application_name = '' and state is null) group by 1`,
          [scratch],
        )) ?? [];
      seen.samples += 1;
      let tenant = 0;
      for (const { app, n } of rows as unknown as { app: string; n: number }[]) {
        seen.most[app] = Math.max(seen.most[app] ?? 0, n);
        if (app !== 'platform') tenant += n;
      }
      seen.tenant = Math.max(seen.tenant, tenant);
    }
  } finally {
    if (!ended) child.kill('SIGKILL');
  }
  expect([await exit, err.replaceAll(/^db\.credential_refetch .*\n/gm, '')]).toEqual([0, '']);
  seen.answer = JSON.parse(out).answer;
  return seen;
}

describe('setDbLimits', () => {
  it(
    'without a call the pools are of 10, 3, 2 and 4 connections and a statement has 10 s',
    async () => {
      const { answer, most } = await scenario('none');
      expect(most).toEqual({ la: 10, dedicated: 3, restore: 2, platform: 4 });
      expect(answer).toEqual({ limits: null, timeout: '10s' });
    },
    CASE_MS,
  );

  it(
    '60 transactions at once over three databases never hold more than 3 connections, the idle ones too, and all end',
    async () => {
      const { answer, most, tenant, samples } = await scenario('sixty');
      expect(answer).toEqual({ done: 100, failed: [] });
      expect(samples).toBeGreaterThan(20);
      expect(tenant).toBe(3);
      expect(most.platform).toBeLessThanOrEqual(2);
      // The databases beyond the three had their turn.
      expect(Object.keys(most)).toEqual(expect.arrayContaining(['la', 'lb', 'lc']));
    },
    CASE_MS,
  );

  it(
    'three outer transactions that each open inner ones end; one inside an inner one is refused at once',
    async () => {
      const { answer, tenant } = await scenario('nested');
      const ok = expect.objectContaining({ ok: true });
      expect(answer).toMatchObject({
        three: [ok, ok, ok],
        inInner: { ok: false, name: 'Error', message: expect.stringMatching(/inside another one/) },
        around: ok,
        free: ok,
        later: ok,
      });
      expect((answer.inInner as { ms: number }).ms).toBeLessThan(500);
      expect(tenant).toBeLessThanOrEqual(3);
    },
    CASE_MS,
  );

  it(
    'with one connection an inner transaction is refused at once and the outer ones end',
    async () => {
      const { answer, tenant } = await scenario('one');
      const ok = expect.objectContaining({ ok: true });
      expect(answer).toMatchObject({ inner: { ok: false, name: 'Error' }, outer: [ok, ok, ok] });
      expect((answer.inner as { ms: number }).ms).toBeLessThan(500);
      expect(tenant).toBe(1);
    },
    CASE_MS,
  );

  it(
    'a statement of 5 s ends after 2 s on both databases, and its connection serves on',
    async () => {
      const { answer, most, tenant } = await scenario('statement');
      expect(answer).toMatchObject({
        tenant: { ok: false, code: '57014' },
        sameTenantConnection: true,
        single: { ok: false, unavailable: true },
        platform: {
          ok: false,
          unavailable: true,
          message: expect.stringMatching(/within 2000 ms/),
        },
        samePlatformConnection: true,
        // Inside a transaction that had begun: never "try again" (connection-failure.ts).
        transaction: { ok: false, unavailable: false },
        open: false,
        rolledBack: { ok: false, code: '22012' },
        openLater: false,
        waited: { ok: false, unavailable: true },
        timeouts: ['2s', '700ms', '0'],
      });
      for (const key of ['tenant', 'single', 'platform', 'transaction', 'waited']) {
        const { ms } = answer[key] as unknown as { ms: number };
        expect([key, ms > 1900 && ms < 4000]).toEqual([key, true]);
      }
      expect(tenant).toBeLessThanOrEqual(2);
      expect(most.platform).toBe(1);
    },
    CASE_MS,
  );

  it(
    'a call with a limit of its own ends at the shorter of the two, and nothing of it is done',
    async () => {
      const { answer, most } = await scenario('ownLimit');
      const timeout = (ms: number) => ({
        ok: false,
        code: 'PLATFORM_TIMEOUT',
        message: expect.stringContaining(`within ${ms} ms`),
      });
      expect(answer).toMatchObject({
        longer: timeout(500),
        shorter: timeout(200),
        without: { ok: false, unavailable: true, code: 'ETIMEDOUT' },
        ping: timeout(500),
        count: 1,
      });
      expect((answer.longer as { ms: number }).ms).toBeLessThan(2000);
      expect(most.platform).toBe(1);
    },
    CASE_MS,
  );

  it(
    'a tenant database that does not answer gives its connections back within the limit',
    async () => {
      const { answer } = await scenario('hung');
      const gone = expect.objectContaining({
        ok: false,
        code: 'CONNECT_TIMEOUT',
        unavailable: true,
      });
      expect(answer).toMatchObject({ stuck: [gone, gone], other: { ok: true } });
      for (const { ms } of answer.stuck as unknown as { ms: number }[]) {
        expect(ms).toBeGreaterThan(900);
        expect(ms).toBeLessThan(5000);
      }
      expect((answer.other as { ms: number }).ms).toBeLessThan(5000);
    },
    CASE_MS,
  );

  it(
    'a tenant database that goes silent takes nothing from the others, and is served again once it answers',
    async () => {
      const { answer } = await scenario('silent');
      const told = JSON.stringify(answer);
      expect(Object.keys(answer.others as object), told).toEqual(['ok']);
      expect(answer.slowest, told).toBeLessThan(1000);
      // Each of these is a 503 for a visitor, and most are told at once.
      const codes = Object.keys(answer.silent as object);
      const told503 = ['NO_ANSWER', 'CONNECT_TIMEOUT', 'TENANT_BUSY'];
      expect(
        codes.filter((code) => !told503.includes(code)),
        told,
      ).toEqual([]);
      expect(answer.middle, told).toBeLessThan(200);
      expect(answer.again, told).toBeGreaterThan(0);
      expect(answer.again, told).toBeLessThan(5000);
    },
    CASE_MS,
  );

  it(
    'two silent tenant databases are asked one at a time, and the third keeps its connection',
    async () => {
      const { answer } = await scenario('twoSilent');
      const told = JSON.stringify(answer);
      expect(Object.keys(answer.others as object), told).toEqual(['ok']);
      expect(answer.slowest, told).toBeLessThan(1000);
      expect(answer.silent, told).not.toHaveProperty('ok');
      // Of the transactions and of the statements outside one.
      expect(answer.asked, told).toBeGreaterThan(1);
      expect(answer.atOnce, told).toBe(1);
    },
    CASE_MS,
  );

  it(
    'a tenant database that goes silent in the middle of its transactions gives the connections back',
    async () => {
      const { answer } = await scenario('midway');
      const told = JSON.stringify(answer);
      expect(Object.keys(answer.others as object), told).toEqual(['ok']);
      // Each transaction ran once and is never "try again": what became of it is not known. The
      // statement alone is.
      expect(answer.silent, told).toEqual({ NO_ANSWER: 3, ETIMEDOUT: 1 });
      expect(answer.retry, told).toBe(1);
      expect(answer.longest, told).toBeLessThan(4000);
      expect(answer.runs, told).toBe(3);
    },
    CASE_MS,
  );

  it(
    'a tenant database that is slow but answers is never taken for a silent one',
    async () => {
      const { answer } = await scenario('slow');
      const told = JSON.stringify(answer);
      expect(answer.slow, told).toEqual({ ok: 6 });
      expect(answer.runs, told).toBe(3);
      expect(Object.keys(answer.others as object), told).toEqual(['ok']);
    },
    CASE_MS,
  );

  it(
    'a dead connection to a database that answers is replaced, and nobody is refused',
    async () => {
      const { answer } = await scenario('oneDead');
      expect(answer).toEqual({ ok: 100 });
    },
    CASE_MS,
  );

  it(
    'whoever is refused because a statement of another got no answer may try again',
    async () => {
      const { answer } = await scenario('deadStatement');
      const told = JSON.stringify(answer);
      expect(answer.first, told).toEqual({ code: 'ETIMEDOUT', unavailable: true });
      // Nothing of theirs was sent, so for each of them it is a 503 and never a 500.
      expect(answer.lost, told).toEqual([]);
      expect(answer.next, told).toHaveProperty('NO_ANSWER');
    },
    CASE_MS,
  );

  it(
    'a platform database that went silent is asked anew within seconds once it answers',
    async () => {
      const { answer } = await scenario('platformBack');
      const told = JSON.stringify(answer);
      // Each of these is a 503 for a visitor.
      const codes = Object.keys(answer.silent as object);
      expect(
        codes.filter((code) => !['ETIMEDOUT', 'CONNECT_TIMEOUT'].includes(code)),
        told,
      ).toEqual([]);
      expect(answer.again, told).toBeGreaterThan(0);
      expect(answer.again, told).toBeLessThan(8000);
    },
    CASE_MS,
  );

  it(
    'a server that goes silent before it told the types of the parameters costs no connection',
    async () => {
      const { answer } = await scenario('untold');
      const told = JSON.stringify(answer);
      expect(answer.before, told).toEqual({ ok: 2 });
      for (const { silent, ...back } of answer.rounds as Record<string, unknown>[]) {
        expect(silent, told).not.toHaveProperty('ok');
        expect(silent, told).not.toHaveProperty('HANGS');
        // Two connections to the platform and three to the tenant's database, all of them at once.
        for (const ms of [back.platformBack, back.tenantBack]) {
          expect(ms, told).toBeGreaterThan(0);
          expect(ms, told).toBeLessThan(12_000);
        }
      }
    },
    CASE_MS,
  );

  it(
    'a workspace is made in one transaction that locks the offer first, and a wait past the limit leaves nothing',
    async () => {
      const { answer, most } = await scenario('provision');
      expect(answer).toEqual({
        refused: ['PlatformApiError SIGNUP_NOT_FOUND', 'PlatformApiError SIGNUP_NOT_PAID'],
        // `held`: who waits for the version's row has the lock of the offer's family already.
        short: {
          ok: true,
          held: 1,
          stored: { status: 'provisioned', made: true, uses: [1, 1] },
        },
        long: {
          ok: false,
          unavailable: true,
          inTime: true,
          held: 0,
          stored: { status: 'paid', made: false, uses: [1, 1], locked: 0 },
        },
        again: { ok: true, stored: { status: 'provisioned', made: true, uses: [2, 2] } },
        changes: 5,
      });
      expect(most.platform).toBeLessThanOrEqual(2);
    },
    CASE_MS,
  );

  it(
    'the counts of the door leave a platform connection to the others, and still end in their time',
    async () => {
      const { answer, most } = await scenario('door');
      const told = JSON.stringify(answer);
      expect(Object.keys(answer.asked as object), told).toEqual(['ok']);
      expect(answer.slowest, told).toBeLessThan(500);
      expect(Object.keys(answer.counts as object), told).toEqual(['PLATFORM_TIMEOUT']);
      expect(answer.longest, told).toBeLessThan(1900);
      expect(answer.later, told).toEqual({ ok: 4 });
      expect(answer.used, told).toBe(true);
      expect(most.platform).toBe(2);
    },
    CASE_MS,
  );

  it(
    'the checks of three reporting copies at once stay within the connections too',
    async () => {
      const { answer, most, tenant } = await scenario('copies');
      expect(answer).toEqual({ checks: 123, usable: 123 });
      // Two, and the one that asks for the role of a copy, which does not count.
      expect(tenant).toBeLessThanOrEqual(3);
      expect(Object.keys(most)).toEqual(expect.arrayContaining(['copy-la', 'copy-lb', 'copy-lc']));
    },
    CASE_MS,
  );

  it(
    'the check of the role looks at every database, and at no more of them at once than the limit',
    async () => {
      const { answer, tenant } = await scenario('roleCheck');
      expect(answer).toEqual({ ok: true, asked: 8, atOnce: 2 });
      expect(tenant).toBeLessThanOrEqual(2);
    },
    CASE_MS,
  );

  it(
    'the check of the role tells an unsafe role that waited for its turn behind silent databases',
    async () => {
      const { answer } = await scenario('roleCheckBehind');
      expect(answer).toEqual({ ok: false, name: 'UnsafeDbRoleError', inTime: true });
    },
    CASE_MS,
  );

  it(
    'a check of a silent reporting copy that gave up while it waited keeps no connection',
    async () => {
      const { answer } = await scenario('givenUp');
      expect(answer).toMatchObject({
        usable: true,
        reason: 'error',
        later: 0,
        after: { ok: true },
      });
    },
    CASE_MS,
  );

  it(
    'a cancel that comes late never reaches the next statement of the connection',
    async () => {
      const { answer } = await scenario('cancels');
      expect(answer).toMatchObject({ hit: [] });
      expect(answer.limited).toBeGreaterThan(0);
      expect(answer.passed).toBeGreaterThan(0);
    },
    CASE_MS,
  );

  it(
    'throws for a second call, for wrong values and after the first connection',
    async () => {
      const { answer } = await scenario('setter');
      expect(answer).toEqual({
        wrong: [true, true, true, true, true, true],
        unknown: true,
        none: true,
        twice: true,
        isCopy: true,
        shared: { tenantConnections: 3 },
        copyTwice: true,
      });
      const late = await scenario('late');
      expect(late.answer).toEqual({ platform: true, limits: null });
    },
    CASE_MS,
  );

  it(
    'a slot opens its next connection only once the last has closed, whatever ends, fails or nests',
    async () => {
      const { answer } = await scenario('slots');
      expect(answer).toMatchObject({
        most: 3,
        other: [],
        late: { ok: false, code: 'TENANT_BUSY' },
        openThen: 3,
        back: { ok: true },
        // Those that ended are not kept by what they started.
        chain: 1,
        open: 0,
      });
      // Refused are only those inside an inner one, never an outer or an inner one.
      expect(Math.min(...(answer.refusedAt as number[]))).toBeGreaterThan(2);
    },
    CASE_MS,
  );

  it(
    'no slot is lost or given twice while databases fall silent and speak again',
    async () => {
      const { answer } = await scenario('silentSlots');
      expect(answer).toEqual({
        beside: 'nothing came',
        wrong: [],
        served: true,
        told: true,
        back: ['ok', 'ok', 'ok', 'ok'],
        testing: null,
        waiting: 0,
        used: 0,
        slots: 3,
      });
    },
    CASE_MS,
  );

  it(
    'waits in order of arrival, as long as for a place of the tenant, and every connection comes back',
    async () => {
      const { answer, tenant } = await scenario('waits');
      expect(answer).toMatchObject({
        busy: { ok: false, code: 'TENANT_BUSY' },
        isBusy: true,
        order: [1, 2, 3, 4, 5],
        evicted: 9,
        after: 1,
        left: '',
      });
      const { ms } = answer.busy as unknown as { ms: number };
      expect(ms).toBeGreaterThan(350);
      expect(ms).toBeLessThan(2000);
      expect(answer.bad).toEqual(
        Array.from({ length: 4 }, () => ['28P01', 'CALLER', '22012']).flat(),
      );
      expect(tenant).toBeLessThanOrEqual(2);
    },
    CASE_MS,
  );
});
