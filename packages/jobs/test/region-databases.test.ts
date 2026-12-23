// The databases the loops over the job queues open (docs/design/part-31.md 2.19, TS7BS13): the
// worker and the drain take the queues of the databases their deployment's region serves, as the
// admin role those of every region. `openQueue` is the one door of the dispatcher, so what is
// recorded there is every database it connects to. Each deployment's environment names the dispatch
// URL of every database (`stubWithHelpers`): only the registry tells whose they are. The file has
// databases of its own (`twoRegions`), with no other worker in them.
import { DbEnvError } from '@erp/db/queue';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { recorded } from '../../db/test/regions/recording.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../db/test/regions/two-regions.ts';
import {
  type DrainOptions,
  drainOnce,
  type StartWorkerOptions,
  startWorker,
} from '../src/index.ts';

vi.mock('@erp/db/queue', async (importOriginal) =>
  (await import('../../db/test/regions/recording.ts')).recordQueues(
    await importOriginal<typeof import('@erp/db/queue')>(),
  ),
);
const opened = recorded.queues;

let db: TwoRegions;
let lines: string[];

beforeAll(async () => {
  db = await twoRegions();
  // The first tenant of `ca` adds its database `ca1`, which `na` serves.
  await db.createTenant('ca');
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await db?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  opened.length = 0;
  lines = [];
  for (const level of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void lines.push(args.join(' ')));
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function deploy(region: 'eu' | 'na', more: Record<string, string | undefined> = {}): void {
  for (const [name, value] of Object.entries({ ...db.stubWithHelpers(region), ...more })) {
    vi.stubEnv(name, value);
  }
}
/** The same without any dispatch URL: a deployment that has no database yet. */
function deployWithoutQueue(region: 'eu' | 'na'): void {
  deploy(region);
  for (const name of Object.keys(db.stubWithHelpers(region))) {
    if (name.startsWith('DISPATCH_')) vi.stubEnv(name, undefined);
  }
}

/** Starts a worker, stops it, and tells which databases it opened. */
async function lanes(options: Partial<StartWorkerOptions> = {}): Promise<string[]> {
  opened.length = 0;
  const worker = await startWorker({
    role: 'client',
    kind: 'worker',
    queues: ['bulk'],
    dispatch: false,
    stopGraceMs: 1000,
    ...options,
  });
  await worker.stop();
  const started = lines.findLast((l) => l.startsWith('worker.started '));
  const { databases } = JSON.parse(String(started).slice('worker.started '.length));
  expect([...databases].sort(), 'every one of them is open').toEqual([...opened].sort());
  return [...opened].sort();
}

/** One drain pass; whether it ran, and the databases it opened. */
async function drained(options: Partial<DrainOptions> = {}) {
  opened.length = 0;
  const { ran } = await drainOnce({
    budgetMs: 10_000,
    role: 'client',
    kind: 'worker',
    queues: ['bulk'],
    dispatch: false,
    // The heartbeats of the workers above are long past.
    now: new Date(Date.now() + 60 * 60 * 1000),
    ...options,
  });
  return { ran, opened: [...opened].sort() };
}
const problems = () =>
  lines.filter((l) => !/^(worker\.(started|stopping|stopped)|drain\.run) /.test(l));

describe('the worker', () => {
  it('as the client role opens only the databases of its region', async () => {
    deploy('eu');
    expect(await lanes()).toEqual(['main']);
    deploy('na');
    expect(await lanes()).toEqual(['ca1', 'na1']);
    expect(problems()).toEqual([]);
  });

  it('as the admin role opens all of them, in any region', async () => {
    for (const region of ['eu', 'na'] as const) {
      deploy(region);
      expect(await lanes({ role: 'admin', kind: 'staff', queues: ['staff'] })).toEqual([
        'ca1',
        'main',
        'na1',
      ]);
    }
  });

  it('opens the databases it is given as they are', async () => {
    deploy('eu');
    expect(await lanes({ databaseIds: ['na1'] })).toEqual(['na1']);
    await expect(lanes({ databaseIds: ['nope'] })).rejects.toThrow(TypeError);
  });

  it('without a database yet starts and waits', async () => {
    deployWithoutQueue('na');
    expect(await lanes()).toEqual([]);
    expect(problems()).toEqual([]);
  });
});

describe('the drain', () => {
  it('opens the same databases as the worker', async () => {
    deploy('eu');
    expect(await drained()).toEqual({ ran: true, opened: ['main'] });
    deploy('na');
    expect(await drained()).toEqual({ ran: true, opened: ['ca1', 'na1'] });
    expect(await drained({ role: 'admin', kind: 'staff', queues: ['staff'] })).toEqual({
      ran: true,
      opened: ['ca1', 'main', 'na1'],
    });
    expect(problems()).toEqual([]);
  });

  it('without a database yet does not run; the EU without its dispatch URL is refused as before', async () => {
    deployWithoutQueue('na');
    expect(await drained()).toEqual({ ran: false, opened: [] });
    deployWithoutQueue('eu');
    await expect(drained()).rejects.toBeInstanceOf(DbEnvError);
  });
});

describe('a deployment whose APP_REGION is unfit', () => {
  it('opens nothing and says so in one line without the value', async () => {
    for (const value of ['ca', 'postgres://u:secret@h/db']) {
      deploy('na', { APP_REGION: value });
      for (const run of [lanes, async () => (await drained()).opened]) {
        lines.length = 0;
        expect(await run()).toEqual([]);
        expect(problems()).toEqual([
          expect.stringMatching(/^regions\.unfit APP_REGION is no region with a deployment/),
        ]);
        expect(lines.join('\n')).not.toContain('secret');
      }
    }
  });
});
