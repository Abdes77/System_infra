// tools/deploy/region-env.mjs (security review of track TS7B, F1; TS7BS17): a client project whose
// pulled production variables are another region's is not deployed. The EU's own deploy, and that of
// the staff project, is refused only by an APP_REGION that names something else and by the key ring of
// the queue (security review of track TS6B, F1); what is missing or cannot be read never stops it.
// Messages name variables and never hold a value.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { PULLED_FILE, runRegionEnv } from '../region-env.mjs';

const script = join(import.meta.dirname, '../region-env.mjs');
const MARKER = 'marker-of-a-value';
const folders: string[] = [];
afterAll(() => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});

/** A root as `vercel pull` leaves it; null: nothing was pulled. */
function pulled(vars: Record<string, string> | null): string {
  const root = mkdtempSync(join(tmpdir(), 'deploy-region-env-'));
  folders.push(root);
  if (vars) {
    mkdirSync(join(root, '.vercel'));
    const lines = Object.entries(vars).map(([name, value]) => `${name}="${value}"`);
    writeFileSync(join(root, PULLED_FILE), `# Created by Vercel CLI\n${lines.join('\n')}\n`);
  }
  return root;
}

const PROJECT = 'prj_na';
function run(
  region: string,
  vars: Record<string, string> | null,
  project: string | null = PROJECT,
) {
  const lines: string[] = [];
  const env = project === null ? {} : { VERCEL_PROJECT_ID: project };
  const argv = ['--region', region, '--root', pulled(vars)];
  const code = runRegionEnv(argv, env, (line: string) => void lines.push(line));
  expect(lines.join('\n')).not.toContain(MARKER);
  return { code, text: lines.join('\n') };
}

const URL_OF_EU = `postgres://erp_client:${MARKER}@db.example.test/erp`;
/** The settings of a North American project as docs/RUNBOOK.md lists them. */
const NA = {
  APP_REGION: 'na',
  HOSTING_PROJECT_ID: PROJECT,
  CLIENT_PLATFORM_DATABASE_URL: URL_OF_EU,
  DATABASE_SECRET_KEYS: MARKER,
};

describe('the North American project', () => {
  it('with its own settings is deployed', () => {
    expect(run('na', NA)).toEqual({
      code: 0,
      text: 'region-env: the production variables fit region na',
    });
    expect(run('na', { ...NA, APP_REGION: ' NA ' }).code).toBe(0);
  });

  it('with a copy of the EU’s is refused, and every variable that is wrong is named', () => {
    const { code, text } = run('na', {
      TENANT_DATABASE_URL: URL_OF_EU,
      CLIENT_TENANT_DATABASE_URL: URL_OF_EU,
      DISPATCH_TENANT_DATABASE_URL: URL_OF_EU,
      HOSTING_PROJECT_ID: MARKER,
    });
    expect(code).toBe(1);
    for (const problem of [
      'APP_REGION is not na',
      ' TENANT_DATABASE_URL is set',
      ' CLIENT_TENANT_DATABASE_URL is set',
      ' DISPATCH_TENANT_DATABASE_URL is set',
      'HOSTING_PROJECT_ID is not the project that is deployed',
    ]) {
      expect(text).toContain(problem);
    }
  });

  it.each([
    ['another region', { ...NA, APP_REGION: MARKER }, 'APP_REGION is not na'],
    ['the EU’s region', { ...NA, APP_REGION: 'eu' }, 'APP_REGION is not na'],
    // Listed without a value: one the command line may not read is set all the same.
    ['a hidden database', { ...NA, TENANT_DATABASE_URL: '' }, 'TENANT_DATABASE_URL is set'],
    [
      'the key ring of the queue',
      { ...NA, DATABASE_DISPATCH_SECRET_KEYS: MARKER },
      "DATABASE_DISPATCH_SECRET_KEYS is set: only the job workers may open the queue's credentials",
    ],
    [
      'that ring hidden',
      { ...NA, DATABASE_DISPATCH_SECRET_KEYS: '' },
      'DATABASE_DISPATCH_SECRET_KEYS is set',
    ],
    ['no project id', { ...NA, HOSTING_PROJECT_ID: '' }, 'HOSTING_PROJECT_ID is not'],
    ['nothing pulled', null, `${PULLED_FILE} could not be read`],
  ])('with %s is refused', (_name, vars, problem) => {
    const { code, text } = run('na', vars);
    expect(code).toBe(1);
    expect(text).toContain(`region-env refused: ${problem}`);
  });

  it('is refused by a step that does not say which project it deploys', () => {
    expect(run('na', NA, null).text).toContain('VERCEL_PROJECT_ID is not set for this step');
  });
});

describe('the EU project', () => {
  it.each([
    ['no APP_REGION', { TENANT_DATABASE_URL: URL_OF_EU }],
    ['the login of the queue', { DISPATCH_TENANT_DATABASE_URL: URL_OF_EU }],
    ['an empty one', { APP_REGION: '' }],
    ['its own', { APP_REGION: ' EU ' }],
    ['one the command line masks', { APP_REGION: '[SENSITIVE]' }],
    ['nothing pulled', null],
  ])('with %s is deployed', (_name, vars) => {
    expect(run('eu', vars, null).code).toBe(0);
  });

  it.each(['na', 'ca', MARKER])('with APP_REGION %s is refused', (region) => {
    const { code, text } = run('eu', { APP_REGION: region });
    expect(code).toBe(1);
    expect(text).toContain('APP_REGION is set to another region than eu');
  });

  // Whoever holds it opens the login that sees every tenant's job pointers.
  it.each([
    ['the key ring of the queue', MARKER],
    ['that ring hidden', ''],
  ])('with %s is refused', (_name, ring) => {
    const refused =
      "region-env refused: DATABASE_DISPATCH_SECRET_KEYS is set: only the job workers may open the queue's credentials";
    const alone = run('eu', { APP_REGION: 'eu', DATABASE_DISPATCH_SECRET_KEYS: ring }, null);
    expect(alone.code).toBe(1);
    expect(alone.text).toContain(refused);
    const both = run('eu', { APP_REGION: 'na', DATABASE_DISPATCH_SECRET_KEYS: ring }, null);
    expect(both.text).toContain(refused);
    expect(both.text).toContain('APP_REGION is set to another region than eu');
  });
});

describe('the command', () => {
  it('ends the step with its exit code, with node alone', () => {
    const at = (vars: Record<string, string>) =>
      spawnSync(process.execPath, [script, '--region', 'na'], {
        cwd: pulled(vars),
        env: { PATH: process.env.PATH, VERCEL_PROJECT_ID: PROJECT },
        encoding: 'utf8',
      });
    expect(at(NA).status).toBe(0);
    const refused = at({ ...NA, APP_REGION: 'eu' });
    expect(refused.status).toBe(1);
    expect(`${refused.stdout}${refused.stderr}`).not.toContain(MARKER);
  });

  it.each([[[]], [['--region']], [['--region', 'N A']], [['--region', 'na', '--x', 'y']]])(
    'refuses the options %j with exit 2',
    (argv) => {
      const lines: string[] = [];
      expect(runRegionEnv(argv, {}, (line: string) => void lines.push(line))).toBe(2);
      expect(lines[0]).toMatch(/^usage: /);
    },
  );
});
