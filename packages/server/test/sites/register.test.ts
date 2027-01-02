// Every process that needs the seams of the websites has the same ones (track TWS1, step S05). Each
// process of the list below is started as a child process of its own, loads what the real one loads
// and prints `siteSeamKeys()`. A seam only one of them has would be an erasure or a withdrawal that
// goes through half of the tables, without an error.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { closeConnections } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { passEveryLook, riskCheckSet } from '../../src/sites/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const root = resolve(__dirname, '../../../..');

interface SeamProcess {
  name: string;
  /** The folder under apps/ it is, or stands for. */
  app: string;
  /** What it runs before it prints its keys; paths from the repository's root. */
  loads: string;
  /** What it is given besides, without which it does not run as it does hosted. */
  env?: Record<string, string>;
}

/** The processes that need the seams. */
const PROCESSES: readonly SeamProcess[] = [
  {
    name: 'apps/client',
    app: 'client',
    loads: `await import('./apps/client/server/hosted.ts');`,
  },
  // The staff workspace runs the client API at an address of its own (TUI19). Without its two names
  // it makes no app: only that of apps/client, whose file it loads, would be tested here.
  {
    name: 'apps/workspace',
    app: 'workspace',
    loads: `await import('./apps/workspace/server/hosted.ts');`,
    env: {
      WORKSPACE_HOST: 'work.example.test',
      WORKSPACE_TENANT_HOST: 'staff.ws.example.test',
    },
  },
  {
    name: 'the job runner',
    app: 'worker',
    loads: `(await import('./packages/server/src/jobs/index.ts')).registerServerJobs();`,
  },
  { name: 'apps/site', app: 'site', loads: "await import('./apps/site/server/hosted.ts');" },
];

/** The apps that touch no website: a new folder under apps/ is in this list or in the one above. */
const WITHOUT_SEAMS: readonly string[] = ['admin', 'portal'];

/** The folders under apps/ that neither list names. */
const unnamed = (folders: readonly string[], processes: readonly SeamProcess[]): string[] =>
  folders.filter((f) => !WITHOUT_SEAMS.includes(f) && !processes.some((p) => p.app === f));

const SPAWN_TIMEOUT = 60_000;

/** What a process prints, its keys and its log, from a child process of its own. */
function runOf(
  { name, loads, env: own = {} }: SeamProcess,
  env: Record<string, string> = {},
): { keys: string[]; log: string; look: string } {
  // Which look it is: the stand-in passes what the real one cannot look at without a database.
  const code = `${loads}
    const { lookOf } = await import('./packages/server/test/sites/which-look.ts');
    process.stdout.write('\\nlook ' + (await lookOf()) + '\\n');
    const { siteSeamKeys } = await import('./packages/server/src/sites/index.ts');
    process.stdout.write('\\nkeys ' + JSON.stringify(siteSeamKeys()) + '\\n', () => process.exit(0));`;
  const run = spawnSync(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '--eval', code],
    {
      cwd: root,
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT,
      env: { ...process.env, SITES_RISK_CHECK: '', ...own, ...env },
    },
  );
  const line = run.stdout.split('\n').find((l) => l.startsWith('keys '));
  if (run.status !== 0 || line === undefined) {
    throw new Error(`${name} printed no keys (exit ${run.status}): ${run.stderr}`);
  }
  const look = run.stdout.split('\n').find((l) => l.startsWith('look '));
  return {
    keys: JSON.parse(line.slice('keys '.length)) as string[],
    log: run.stderr,
    look: look?.slice('look '.length) ?? '',
  };
}
const keysOf = (process: SeamProcess): string[] => runOf(process).keys;

/** What is wrong with the keys: a process without any, and a key one has and another lacks. */
function differences(keys: Record<string, readonly string[]>): string[] {
  const all = [...new Set(Object.values(keys).flat())].sort();
  return Object.entries(keys).flatMap(([name, has]) =>
    has.length === 0
      ? [`${name} has no key`]
      : all.filter((key) => !has.includes(key)).map((key) => `${name} lacks ${key}`),
  );
}

/** What `registerSites` fills, in the order of `siteSeamKeys`. */
const KEYS = [
  'consent:outcomes',
  'consent:steps',
  'erase:outcomes',
  'loader:plans.current',
  'look',
  'visitor',
];

describe('the seams of the websites in every process', () => {
  it(
    'are the same, and a process that lacks one is found',
    () => {
      const keys = Object.fromEntries(
        PROCESSES.map((p) => {
          const run = runOf(p);
          // A process that says so made no app, and its keys are those of what else it loads.
          expect(run.log, p.name).not.toContain('refuses to serve');
          return [p.name, run.keys];
        }),
      );
      expect(differences(keys)).toEqual([]);
      for (const process of PROCESSES) {
        expect(keys[process.name], process.name).toEqual(expect.arrayContaining(KEYS));
        // The lists `onConsent`, `onTakenBack` and `onVisitsFolded` may be empty, and still are
        // (TWS3S04, TWS3S06).
        expect(
          keys[process.name]?.filter((key) => /^(answer|back|folded):/.test(key)),
          process.name,
        ).toEqual([]);
      }

      // A made-up third process that adds its lines by itself and forgets one.
      const third = keysOf({
        name: 'made up',
        app: 'made-up',
        loads: `(await import('./packages/server/src/sites/index.ts')).onSitePersonErased('outcomes', async () => {});`,
      });
      expect(differences({ ...keys, 'made up': third })).toEqual([
        'made up lacks consent:outcomes',
        'made up lacks consent:steps',
        'made up lacks loader:plans.current',
        'made up lacks look',
        'made up lacks visitor',
      ]);
      expect(differences({ ...keys, 'made up': [] })).toEqual(['made up has no key']);
    },
    4 * SPAWN_TIMEOUT,
  );

  it(
    'the look: the real one in every process, but the stand-in where it is asked for outside production',
    () => {
      for (const process of PROCESSES) {
        const real = runOf(process);
        expect(real.keys, process.name).toContain('look');
        expect(real.look, process.name).toBe('real');
        const told = runOf(process, { SITES_RISK_CHECK: 'stand-in' });
        expect(told.keys, process.name).toContain('look');
        expect(told.look, process.name).toBe('stand-in');
        expect(told.log).not.toContain('SITES_RISK_CHECK');
      }
      // The registration itself: a whole process in production asks for more than this test has.
      const registers: SeamProcess = {
        name: 'the registration',
        app: 'client',
        loads: `(await import('./packages/server/src/sites/index.ts')).registerSites();`,
      };
      for (const env of [{ APP_ENV: 'production' }, { APP_ENV: '', VERCEL_ENV: 'production' }]) {
        const { keys, log, look } = runOf(registers, { ...env, SITES_RISK_CHECK: 'stand-in' });
        expect(keys).toEqual(KEYS);
        expect(look).toBe('real');
        expect(log.match(/SITES_RISK_CHECK/g)).toHaveLength(1);
      }
      const other = runOf(registers, { SITES_RISK_CHECK: 'yes' });
      expect(other.keys).toEqual(KEYS);
      expect(other.look).toBe('real');
    },
    8 * SPAWN_TIMEOUT,
  );

  it('a line of the lists that may be empty is named, and a key given twice is a TypeError', async () => {
    vi.resetModules();
    const sites = await import('../../src/sites/index.ts');
    sites.onConsent('draw', async () => {});
    sites.onTakenBack('origins', async () => {});
    sites.onVisitsFolded('units', async () => {});
    expect(sites.siteSeamKeys()).toEqual(['answer:draw', 'back:origins', 'folded:units']);
    expect(() => sites.onTakenBack('origins', async () => {})).toThrow(TypeError);
    expect(() => sites.onConsent('draw', async () => {})).toThrow(TypeError);
    expect(() => sites.onVisitsFolded('units', async () => {})).toThrow(TypeError);
  });

  it('the stand-in refuses to be set in production', () => {
    for (const [name, value] of [
      ['APP_ENV', 'production'],
      ['VERCEL_ENV', 'production'],
    ] as const) {
      vi.stubEnv(name, value);
      expect(() => passEveryLook()).toThrow('not in production');
      expect(riskCheckSet()).toBe(false);
      vi.unstubAllEnvs();
    }
  });

  it('no app is left out: apps/site is red here until the list names it', () => {
    const folders = readdirSync(resolve(root, 'apps'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    expect(folders).toContain('client');
    expect(unnamed(folders, PROCESSES)).toEqual([]);
    expect(unnamed([...folders.filter((f) => f !== 'site'), 'site'], PROCESSES)).toEqual(
      PROCESSES.some((p) => p.app === 'site') ? [] : ['site'],
    );
  });
});
