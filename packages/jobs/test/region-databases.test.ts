// The databases the loops over the job queues open (docs/design/part-31.md 2.19, TS7BS13): the
// worker and the drain take the queues of the databases their deployment's region serves, as the
// admin role those of every region. `openQueue` is the one door of the dispatcher, so what is
// recorded there is every database it connects to. Each deployment's environment names the dispatch
// URL of every database (`stubWithHelpers`): only the registry tells whose they are. The file has
// databases of its own (`twoRegions`), with no other worker in them.
import { DbEnvError } from '@erp/db/queue';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRegistryCaches } from '../../db/src/registry.ts';
import { credentialAad, loadSecretKeys, sealSecret } from '../../db/src/seal.ts';
import { pollUntil } from '../../db/src/testing.ts';
import { recorded } from '../../db/test/regions/recording.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../db/test/regions/two-regions.ts';
import {
  type DrainOptions,
  drainOnce,
  parseServesNote,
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
  lines.filter(
    (l) =>
      !/^(worker\.(started|stopping|stopped|database_opened|database_closed)|drain\.run) /.test(l),
  );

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

  it('started while the list cannot be read opens what is its own once it can be, and never the rest', async () => {
    const list = 'function platform_api.databases_list()';
    const start = () =>
      startWorker({
        role: 'client',
        kind: 'worker',
        queues: ['bulk'],
        dispatch: false,
        stopGraceMs: 1000,
        reopenMs: 20,
      });
    const failures = () =>
      lines.filter((l) => l.startsWith('worker.error {"step":"databases"')).length;
    for (const [region, first, all] of [
      ['eu', ['main'], ['main']],
      ['na', [], ['ca1', 'na1']],
    ] as const) {
      deploy(region);
      resetRegistryCaches();
      opened.length = 0;
      lines.length = 0;
      await db.sql('platform', `revoke execute on ${list} from erp_client`);
      let worker: Awaited<ReturnType<typeof start>> | undefined;
      try {
        worker = await start();
        // It asked again, and still opened nothing it does not know to be its own.
        await pollUntil(async () => failures() >= 3);
        expect(opened, region).toEqual(first);
      } finally {
        await db.sql('platform', `grant execute on ${list} to erp_client`);
      }
      try {
        await pollUntil(async () => opened.length >= all.length);
        const before = failures();
        await pollUntil(async () => failures() === before && opened.length === all.length);
      } finally {
        await worker?.stop();
      }
      expect([...opened].sort(), region).toEqual(all);
    }
  });

  it('without a database yet starts and waits', async () => {
    deployWithoutQueue('na');
    resetRegistryCaches();
    expect(await lanes()).toEqual([]);
    // The databases of its region are registered, and neither has a credential of the dispatcher.
    expect(problems()).toEqual(
      ['ca1', 'na1'].map(
        (id) =>
          `db.credential_unusable ${JSON.stringify({ id, role: 'dispatch', code: 'NO_CREDENTIAL' })}`,
      ),
    );
  });

  it('opens a database only the registry holds a dispatch credential of in its own region alone', async () => {
    const vars = db.stubWithHelpers('na');
    const url = Object.entries(vars).find(([k]) => /^DISPATCH_.*_NA1$/.test(k))?.[1] as string;
    const ring = loadSecretKeys(db.env('na'));
    await db.sql(
      'platform',
      `insert into platform.database_credentials (database_id, role, sealed, key_id)
       values ('na1', 'dispatch', $1, $2)`,
      [sealSecret(url, credentialAad('na1', 'dispatch'), ring), ring[0]?.kid],
    );
    try {
      for (const [region, role, all] of [
        ['na', 'client', ['na1']],
        ['eu', 'client', ['main']],
        ['eu', 'admin', ['main', 'na1']],
      ] as const) {
        deployWithoutQueue(region);
        // The control plane's own; nothing of the environment names `na1`.
        if (region === 'eu') {
          const own = Object.entries(db.stubWithHelpers('eu')).filter(([k]) =>
            /^DISPATCH_.*_URL$/.test(k),
          );
          for (const [name, value] of own) vi.stubEnv(name, value);
        }
        resetRegistryCaches();
        const staff = { role, kind: 'staff', queues: ['staff'] } as const;
        expect(await lanes(role === 'admin' ? staff : {}), `${region} ${role}`).toEqual(all);
      }
    } finally {
      await db.sql(
        'platform',
        `delete from platform.database_credentials where database_id = 'na1' and role = 'dispatch'`,
      );
      resetRegistryCaches();
    }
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

  it('leaves alone what a worker of its own region serves; the note of the other region changes nothing', async () => {
    const [eu, na] = ['jobs.serves:worker', 'jobs.serves:worker.na'];
    const setNote = (name: string, value: string) =>
      db.sql('platform', 'select platform_api.job_cursor_set($1, $2)', [name, value]);
    const noteOf = async (name: string) => {
      const [row] = await db.sql<{ c: string | null }>(
        'platform',
        'select platform_api.job_cursor_get($1) as c',
        [name],
      );
      return parseServesNote(row?.c ?? null);
    };
    for (const name of [eu, na]) await setNote(name, '');

    deploy('eu');
    await lanes();
    const ofEu = await noteOf(eu);
    expect(ofEu?.serves).toEqual(['main']);
    expect(await noteOf(na)).toBeNull();

    // A worker of the other region writes its own note and leaves the first one as it was.
    deploy('na');
    await lanes();
    const ofNa = await noteOf(na);
    expect([...(ofNa?.serves ?? [])].sort()).toEqual(['ca1', 'na1']);
    expect(await noteOf(eu)).toEqual(ofEu);

    // At the time of its region's note a pass opens nothing: each region's worker is believed.
    const at = (note: typeof ofEu) => ({ now: new Date(note?.at ?? Number.NaN) });
    expect(await drained(at(ofNa))).toEqual({ ran: false, opened: [] });
    deploy('eu');
    expect(await drained(at(ofEu))).toEqual({ ran: false, opened: [] });

    // Without a note of its own it looks at its database, whatever the other region's worker says,
    // even that it serves `main`.
    await setNote(eu, '');
    await setNote(na, JSON.stringify({ ...ofNa, serves: ['ca1', 'main', 'na1'] }));
    expect((await drained(at(ofNa))).opened).toEqual(['main']);
    for (const name of [eu, na]) await setNote(name, '');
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
