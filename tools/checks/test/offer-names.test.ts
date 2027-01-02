// The check `offer-names`, case by case: every plain way to write an offer of the start values into the
// code is found, and the same words with another meaning are let through. One folder holds all cases as
// files of their own, and one run of the check names the files it refuses.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const CHECK = join(import.meta.dirname, '../offer-names.mjs');

const FOUND: Record<string, string> = {
  code: `export const isFree = (code: string) => code === 'start-free';`,
  codeName: 'export const startFree = true;',
  codeConstant: `export const START_FREE_CODE = 'x';`,
  codeInName: 'export const isStartFree = true;',
  planEquals: `export const a = (planKey: string) => planKey === 'limited';`,
  planKeyOf: `export const a = (plan: P) => plan.key !== 'limited';`,
  planMaybe: `export const a = (plan?: P) => plan?.key === 'limited';`,
  planAfter: `export const a = (t: T) => 'limited' === t.planKey;`,
  planDefault: `export const a = (t: T) => t.planKey ?? 'limited';`,
  planProperty: `export const a = { planKey: 'limited' };`,
  planObject: `export const plan = { name: 'Small', key: 'limited' };`,
  planObjects: `export const PLANS: P[] = [{ key: 'limited' }];`,
  planList: `export const PLANS: readonly string[] = [\n  'standard',\n  "limited",\n];`,
  planListed: `export const a = (planKey: string) => ['limited', 'standard'].includes(planKey);`,
  planListedConst: `export const a = (k: P) => (['x', 'limited'] as const).includes(k.planKey);`,
  planSet: `export const plans = new Set(['standard', 'limited']);`,
  planUnion: `export type PlanKey = 'standard' | 'limited';`,
  planSwitch: `export function a(planKey: string) {\n  switch (planKey) {\n    case 'standard':\n      return 1;\n    case 'limited':\n      return 2;\n  }\n}`,
  planQuery: "export const q = `select 1 from platform.plans where key = 'limited'`;",
  days: 'export const trial = { cardRequired: false, days: 14 };',
  daysName: 'export const TRIAL_DAYS = 14;',
  daysEquals: 'export const a = (offer: O) => offer.days === 14;',
  daysAfter: 'export const a = (offer: O) => 14 === offer.days;',
  daysDefault: 'export const a = (offer: O) => offer.days ?? 14;',
  daysOr: 'export const a = (offer: O) => offer.days || 14;',
  daysSaid: `export const text = 'The trial is free for 14 days.';`,
};

const LET_THROUGH: Record<string, string> = {
  comment: `// start-free, planKey === 'limited', the trial has 14 days\nexport const a = 1;`,
  commentOnly: '// The page offers a choice of a trial.\nexport const a = { days: 14 };',
  freeze: 'export const startFreeze = 1;\nexport const start_freeze_at = 2;',
  restart: 'export const restartFree = 1;\nexport const START_FREEZE = 2;',
  mail: `export const MAIL_STATES = ['sent', 'limited'] as const;`,
  state: `export const a = (plan: P) => ({ plan, state: 'limited' });`,
  stateBesideKey: `export const a = (key: string) => ({ plan_key: key, state: 'limited' });`,
  chat: `export const a = (code: string) => code === 'limited';`,
  mailQuery: "export const q = `select 1 from tenant.mails where status = 'limited'`;",
  industrial: 'export const industrial = true;\nexport const days = 14;',
  offered: 'export const offered = true;\nexport const a = { days: 14 };',
  log: 'export const COMMAND_LOG_DAYS = 14;\nexport const offer = 1;',
  grace: 'export const offer = { graceDays: 14 };',
  auction: 'export const offer = { longest: 14 * DAY };',
  quote: 'export const QUOTE_VALID_DAYS = 14;',
};

const SQL_FOUND: Record<string, string> = {
  '4291_a': `update platform.trial_offers set offered = true where code = 'start_free';`,
  '4292_a': `select 1 from platform.tenants where plan_key in ('standard', 'limited');`,
  '4293_a': `select 1 from platform.plans where key = 'limited';`,
  '4294_a': `insert into platform.plan_features (plan_key, feature_key)\nvalues ('limited', 'core');`,
  '4295_a': `insert into platform.trial_offers (scope, plan_key, days) values ('plan', 'x', 14);`,
  '5998_a': `insert into platform.plans (key, name) values ('limited', 'Limited');`,
};
const SQL_LET_THROUGH: Record<string, string> = {
  '4296_a': `-- start-free has 14 days\nselect 1 from platform.mails where status = 'limited';`,
  '4297_a': `select 1 from platform.trial_offers;\nselect make_interval(days => 15);`,
  // No migration of the offers.
  '4300_a': `update platform.trial_offers set offered = true where code = 'start_free';`,
};

/** The names of the cases the check refuses. */
function refused(): string[] {
  const root = mkdtempSync(join(tmpdir(), 'erp-offer-names-'));
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), `${text}\n`);
  };
  try {
    for (const [name, text] of Object.entries({ ...FOUND, ...LET_THROUGH })) {
      put(`packages/server/src/${name}.ts`, text);
    }
    for (const [name, text] of Object.entries({ ...SQL_FOUND, ...SQL_LET_THROUGH })) {
      put(`packages/db/migrations/platform/${name}.sql`, text);
    }
    put('packages/server/test/known.ts', `export const planKey = 'limited';`);
    const run = spawnSync('node', [CHECK, root], { encoding: 'utf8' });
    expect(run.status).toBe(1);
    return [...run.stderr.matchAll(/([\w]+)\.(?:ts|sql):\d+: /g)].map((m) => m[1] as string);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('offer-names', () => {
  it('finds each plain way to write a start offer, and nothing that only shares its words', () => {
    const expected = [...Object.keys(FOUND), ...Object.keys(SQL_FOUND)].sort();
    expect([...new Set(refused())].sort()).toEqual(expected);
  });
});
