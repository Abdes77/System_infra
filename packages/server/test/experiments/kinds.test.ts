// The registry of kinds: what `defineTestKind` refuses, in a software test and in a hosted app.
import { readFileSync } from 'node:fs';
import { closeConnections } from '@erp/db/testing';
import { settleReports } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExperimentError } from '../../src/experiments/errors.ts';
import {
  defineTestKind,
  removeTestKindForTests,
  type TestKind,
  testKind,
  testKinds,
} from '../../src/experiments/kinds.ts';
import { standIns, useStandInKinds } from './stand-in-kinds.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await closeConnections();
  vi.resetModules();
});

const base = (over: Partial<TestKind> = {}): TestKind => ({
  ...standIns().platform,
  key: 'kinds_test.sample',
  ...over,
});
const goals = () => standIns().platform.goals('x');
const limit = {
  code: 'price.floor',
  kind: 'never' as const,
  act: 'show',
  fact: 'price',
  op: 'below' as const,
  value: { fixed: 1 },
};

/** What is wrong, the kind, and the path the refusal names. */
const FAULTY: [string, () => TestKind, string][] = [
  ['an upper-case key', () => base({ key: 'Price' }), 'key'],
  ['a key starting with a digit', () => base({ key: '1price' }), 'key'],
  ['an empty key', () => base({ key: '' }), 'key'],
  ['a key of 81 characters', () => base({ key: 'a'.repeat(81) }), 'key'],
  ['minDays of 0', () => base({ minDays: 0 }), 'minDays'],
  ['minDays of 91', () => base({ minDays: 91, maxDays: 200 }), 'minDays'],
  ['maxDays below minDays', () => base({ minDays: 10, maxDays: 9 }), 'maxDays'],
  ['maxDays of 366', () => base({ maxDays: 366 }), 'maxDays'],
  ['no goals', () => base({ goals: () => [] }), 'goals'],
  ['no winner', () => base({ goals: () => goals().slice(1) }), 'goals'],
  [
    'a rate with drawn delivery',
    () => base({ goals: () => goals().map((g) => ({ ...g, measure: 'rate' as const })) }),
    'goals[0].measure',
  ],
  [
    'goals that throw',
    () =>
      base({
        goals: () => {
          throw new Error('broken');
        },
      }),
    'goals',
  ],
  [
    'goals that answer later, and fail',
    () => base({ goals: (async () => Promise.reject(new Error('broken'))) as never }),
    'goals',
  ],
  ['an act twice', () => base({ acts: ['show', 'show'] }), 'acts[1]'],
  ['a limit code twice', () => base({ limits: [limit, limit] }), 'limits[1].code'],
  ['no list of acts', () => base({ acts: undefined as unknown as string[] }), ''],
  ['nothing at all', () => undefined as unknown as TestKind, ''],
];

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  for (const kind of testKinds()) {
    if (kind.key.startsWith('kinds_test')) removeTestKindForTests(kind.key);
  }
});

describe('a kind that is in order', () => {
  it('is registered and found, up to 80 characters of key', () => {
    const kind = base({ key: `kinds_test:${'a'.repeat(69)}` });
    expect(defineTestKind(kind)).toBe(kind);
    expect(testKind(kind.key)).toBe(kind);
    expect(testKinds()).toContain(kind);
    expect(removeTestKindForTests(kind.key)).toBe(true);
    expect(testKind(kind.key)).toBeUndefined();
    expect(removeTestKindForTests(kind.key)).toBe(false);
  });

  it('has its goals asked for its example subject', () => {
    const asked: string[] = [];
    const ask = (subject: string) => {
      asked.push(subject);
      return goals();
    };
    defineTestKind(base({ goals: ask }));
    defineTestKind(base({ key: 'kinds_test.other', goals: ask, exampleSubject: 'pro' }));
    expect(asked).toEqual(['example', 'pro']);
  });
});

describe('in a software test a faulty kind throws', () => {
  it.each(FAULTY)('%s', (_what, make, path) => {
    const before = testKinds().length;
    let thrown: unknown;
    try {
      defineTestKind(make());
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ExperimentError);
    expect((thrown as ExperimentError).code).toBe('invalid');
    expect((thrown as ExperimentError).issues?.map((i) => i.path)).toContain(path);
    expect(testKinds()).toHaveLength(before);
  });

  it('a key defined before', () => {
    const first = defineTestKind(base());
    expect(() => defineTestKind(base())).toThrow(/key: duplicate/);
    expect(testKind(first.key)).toBe(first);
  });

  it('also when only NODE_ENV says so', () => {
    vi.stubEnv('VITEST', '');
    vi.stubEnv('NODE_ENV', 'test');
    expect(() => defineTestKind(base({ minDays: 0 }))).toThrow(ExperimentError);
  });
});

describe('in a hosted app a faulty kind is left out, reported once, and nothing throws', () => {
  const sent: string[] = [];

  beforeEach(() => {
    sent.length = 0;
    resetReportThrottle();
    vi.stubEnv('VITEST', '');
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SENTRY_DSN', 'https://key@sentry.invalid/1');
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      sent.push(init.body);
      return new Response();
    });
  });

  it.each(FAULTY)('%s', async (_what, make) => {
    const before = testKinds().length;
    const kind = make();
    expect(defineTestKind(kind)).toBe(kind);
    defineTestKind(kind);
    await settleReports();
    expect(testKinds()).toHaveLength(before);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('is left out, invalid');
  });

  it('a key defined before: the first stays, the report names key and code', async () => {
    const first = defineTestKind(base());
    defineTestKind(base());
    await settleReports();
    expect(testKind(first.key)).toBe(first);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('kinds_test.sample');
    expect(sent[0]).toContain('key: duplicate');
  });

  it('a reporter that fails stops nothing', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new Error('no network');
    });
    expect(() => defineTestKind(base({ minDays: 0 }))).not.toThrow();
    await settleReports();
  });
});

describe('the stand-ins', () => {
  it('may be used twice at once and go when the last user is done', () => {
    const first = useStandInKinds();
    const second = useStandInKinds();
    const keys = Object.values(standIns()).map((k) => k.key);
    expect(new Set(keys).size).toBe(6);
    first();
    first();
    for (const key of keys) expect(testKind(key)).toBeDefined();
    second();
    for (const key of keys) expect(testKind(key)).toBeUndefined();
  });
});

describe('@erp/server/experiments', () => {
  it('exports the public names by name, and importing it opens and registers nothing', async () => {
    const open = () =>
      process.getActiveResourcesInfo().filter((name) => /TCP|Pipe|TLS/.test(name)).length;
    vi.resetModules();
    const before = open();
    const index = await import('@erp/server/experiments');
    expect(open()).toBe(before);
    expect(index.testKinds()).toEqual([]);
    expect(Object.keys(index).sort()).toEqual([
      'ASK_AGAIN_MS',
      'BASELINE_DAYS',
      'EXPERIMENTS_TENANT_TICK_JOB',
      'ExperimentError',
      'GIVE_UP_MS',
      'OWN_SOURCE',
      'SLICE',
      'SLICE_UNIT_COLUMNS',
      'STAFF_READ_ACTION',
      'TENANT_TICK_STEPS',
      'TESTS_SLICE',
      'TEST_COLUMNS',
      'addsOfSlice',
      'askKind',
      'askedGoal',
      'badGoalKeys',
      'baselineSince',
      'byOfActor',
      'checkTotals',
      'closingDetail',
      'columnsOf',
      'commitStaffRead',
      'countsToKeep',
      'createMove',
      'createTenantTest',
      'defineTestKind',
      'draftForecast',
      'dueTenantTests',
      'figuresOfEnded',
      'figuresOfSample',
      'figuresOfTotals',
      'figuresPlan',
      'figuresWithoutPayers',
      'forecastInputOf',
      'forecastOf',
      'goalOrder',
      'isOpen',
      'isRevenueGoal',
      'isTestId',
      'keepTenantVerdict',
      'measurePaid',
      'measureRevenue',
      'measureSignedUp',
      'measureTenantSlice',
      'measuredKinds',
      'measuringKind',
      'missingResults',
      'noteTenantUnits',
      'oldUnitsBefore',
      'openTenantForVerdict',
      'openTenantTests',
      'openTest',
      'openTestOf',
      'openTests',
      'paidGoal',
      'purgeTenantUnits',
      'putTenantTotals',
      'readTenantTest',
      'readingOf',
      'refusedReading',
      'registerExperimentsTenantTickJob',
      'removeUnits',
      'replaceMove',
      'replaceTenantDraft',
      'reportFrom',
      'resendIndexRows',
      'revenueGoal',
      'sameGoal',
      'setTenantShares',
      'settle',
      'settleUnits',
      'sharesMove',
      'sharesQuestion',
      'signedUpGoal',
      'sizesToKeep',
      'sliceUnitOf',
      'splitCountsOf',
      'stageGate',
      'startForecast',
      'startGate',
      'startMove',
      'startQuestion',
      'startTenantTest',
      'stopMove',
      'stopTenantTest',
      'storedFiguresOf',
      'storedReport',
      'storedTotals',
      'tenantBaselineOf',
      'tenantFiguresOf',
      'tenantFiguresStep',
      'tenantReportAndFigures',
      'tenantReportOf',
      'tenantWork',
      'testKind',
      'testKinds',
      'testRowOf',
      'tickTenantTest',
      'toldFigures',
      'unitDays',
      'verdictChanged',
      'verdictInputOf',
      'verdictMarks',
    ]);
    const source = readFileSync('packages/server/src/experiments/index.ts', 'utf8');
    expect(source).not.toMatch(/export\s*\*|ForTests/);
  });
});
