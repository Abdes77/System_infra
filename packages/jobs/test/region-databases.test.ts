// The databases the loops over the job queues open (docs/design/part-31.md 2.19, TS7BS13): the
// worker and the drain take the queues of the databases their deployment's region serves, as the
// admin role those of every region. `openQueue` is the one door of the dispatcher, so what is
// recorded there is every database it connects to. Each deployment's environment names the dispatch
// URL of every database (`stubWithHelpers`): only the registry tells whose they are. Since track
// TS6C the list is `queueDatabases`, the environment and the registry together, asked for again
// while the worker runs. The file has databases of its own (`twoRegions`), with no other worker in
// them.
import { randomBytes } from 'node:crypto';
import { DbEnvError, queueDatabases } from '@erp/db/queue';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRegistryCaches } from '../../db/src/registry.ts';
import { credentialAad, loadRoleKeys, sealSecret } from '../../db/src/seal.ts';
import { closeConnections, pollUntil } from '../../db/src/testing.ts';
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

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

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

/** The ring of the sealed `dispatch` credentials, which the workers hold (TS6BS14d). */
const QUEUE_RING = {
  DATABASE_DISPATCH_SECRET_KEYS: `k1:${randomBytes(32).toString('base64')}`,
};
/** A deployment without any key: it has no database of the registry yet. */
const NO_RINGS = { DATABASE_SECRET_KEYS: undefined, DATABASE_DISPATCH_SECRET_KEYS: undefined };

function deploy(region: 'eu' | 'na', more: Record<string, string | undefined> = {}): void {
  for (const [name, value] of Object.entries({
    ...db.stubWithHelpers(region),
    ...QUEUE_RING,
    ...more,
  })) {
    vi.stubEnv(name, value);
  }
}
/**
 * The same without any dispatch URL, or with the one of database `main` alone (`'main'`); without
 * the key ring a deployment that has no database yet.
 */
function deployWithoutQueue(
  region: 'eu' | 'na',
  more: Record<string, undefined> = {},
  kept?: 'main',
): void {
  deploy(region, more);
  for (const name of Object.keys(db.stubWithHelpers(region))) {
    if (!name.startsWith('DISPATCH_')) continue;
    // Every other database has its id behind `_URL`.
    if (kept === 'main' && name.startsWith('DISPATCH_TENANT_') && name.endsWith('_URL')) continue;
    vi.stubEnv(name, undefined);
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
    deployWithoutQueue('na', NO_RINGS);
    resetRegistryCaches();
    expect(await lanes()).toEqual([]);
    expect(problems()).toEqual([]);
    // With the key ring it asks the registry.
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

  it('says once which sealed databases it leaves out without the ring of the queue, and serves its own', async () => {
    const url = String(db.stubWithHelpers('na').DISPATCH_TENANT_DATABASE_URL_NA1);
    const ring = loadRoleKeys('dispatch', QUEUE_RING);
    await db.sql(
      'platform',
      `insert into platform.database_credentials (database_id, role, sealed, key_id)
       values ('na1', 'dispatch', $1, 'k1')`,
      [sealSecret(url, credentialAad('na1', 'dispatch'), ring)],
    );
    try {
      const staff = { role: 'admin', kind: 'staff', queues: ['staff'] } as const;
      for (const [region, options, own] of [
        ['na', {}, []],
        ['eu', staff, ['main']],
      ] as const) {
        for (const [value, code] of [
          [undefined, 'NO_KEY_RING'],
          ['k1:broken', 'BAD_KEY_RING'],
        ] as const) {
          deployWithoutQueue(region, {}, region === 'eu' ? 'main' : undefined);
          vi.stubEnv('DATABASE_DISPATCH_SECRET_KEYS', value);
          resetRegistryCaches();
          lines.length = 0;
          expect(await lanes(options), `${region} ${code}`).toEqual(own);
          expect(await lanes(options)).toEqual(own);
          const told = problems().filter((l) => l.includes(code));
          expect(told, `${region} ${code}`).toHaveLength(1);
          expect(told[0]).toMatch(
            /^db\.credential_unusable \{"ids":\["na1"\],"role":"dispatch",.*DATABASE_DISPATCH_SECRET_KEYS/,
          );
          expect(
            problems().filter((l) => !l.includes(code) && !l.includes('NO_CREDENTIAL')),
          ).toEqual([]);
        }
      }
    } finally {
      await db.sql(
        'platform',
        `delete from platform.database_credentials where database_id = 'na1' and role = 'dispatch'`,
      );
      resetRegistryCaches();
    }
  });

  it('opens a database only the registry holds a dispatch credential of in its own region alone', async () => {
    const vars = db.stubWithHelpers('na');
    const url = Object.entries(vars).find(([k]) => /^DISPATCH_.*_NA1$/.test(k))?.[1] as string;
    const ring = loadRoleKeys('dispatch', QUEUE_RING);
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

  it('says which databases it serves under a cursor of its region (finding TS6C-L2-4)', async () => {
    const served = async (name: string) => {
      const [row] = await db.sql<{ cursor: string }>(
        'platform',
        'select cursor from platform.job_cursors where name = $1',
        [name],
      );
      return row ? [...(JSON.parse(row.cursor) as { serves: string[] }).serves].sort() : null;
    };
    await db.sql('platform', `delete from platform.job_cursors where name like 'jobs.serves:%'`);
    deploy('eu');
    await lanes();
    deploy('na');
    await lanes();
    expect(await served('jobs.serves:worker')).toEqual(['main']);
    expect(await served('jobs.serves:worker.na')).toEqual(['ca1', 'na1']);
    // The note of either is read by the passes of its own region only.
    deploy('eu');
    const now = new Date();
    expect((await drained({ now })).opened).toEqual([]);
    await db.sql('platform', `delete from platform.job_cursors where name = 'jobs.serves:worker'`);
    expect((await drained({ now })).opened).toEqual(['main']);
  });
});

describe('the databases only the registry knows, by their sealed dispatch credentials', () => {
  beforeAll(async () => {
    const keys = loadRoleKeys('dispatch', QUEUE_RING);
    const vars = db.stubWithHelpers('na');
    for (const id of ['na1', 'ca1']) {
      const url = String(vars[`DISPATCH_TENANT_DATABASE_URL_${id.toUpperCase()}`]);
      await db.sql(
        'platform',
        `insert into platform.database_credentials (database_id, role, sealed, key_id)
         values ($1, 'dispatch', $2, 'k1')`,
        [id, sealSecret(url, credentialAad(id, 'dispatch'), keys)],
      );
    }
  });
  afterAll(async () => {
    await db.sql('platform', `delete from platform.database_credentials where role = 'dispatch'`);
  });

  it('the worker and the drain of each region open their own only; the staff worker all', async () => {
    deployWithoutQueue('na');
    expect(await lanes()).toEqual(['ca1', 'na1']);
    expect(await drained()).toEqual({ ran: true, opened: ['ca1', 'na1'] });
    // The EU's environment names its own database, as every deployment does today.
    deployWithoutQueue('eu', {}, 'main');
    expect(await lanes()).toEqual(['main']);
    expect(await drained()).toEqual({ ran: true, opened: ['main'] });
    expect(await lanes({ role: 'admin', kind: 'staff', queues: ['staff'] })).toEqual([
      'ca1',
      'main',
      'na1',
    ]);
    expect(problems()).toEqual([]);
  });

  it('a list that fails while a worker runs opens and closes nothing, in either region', async () => {
    const list = 'function platform_api.databases_list()';
    const failures = () =>
      lines.filter((l) => l.startsWith('worker.error {"step":"databases"')).length;
    for (const [region, own] of [
      ['eu', ['main']],
      ['na', ['ca1', 'na1']],
    ] as const) {
      deploy(region);
      resetRegistryCaches();
      opened.length = 0;
      lines.length = 0;
      const worker = await startWorker({
        role: 'client',
        kind: 'worker',
        queues: ['bulk'],
        dispatch: false,
        stopGraceMs: 1000,
        refreshMs: 20,
      });
      try {
        await db.sql('platform', `revoke execute on ${list} from erp_client`);
        await pollUntil(async () => failures() >= 3);
      } finally {
        await db.sql('platform', `grant execute on ${list} to erp_client`);
      }
      expect([...opened].sort(), region).toEqual([...own]);
      expect(lines.filter((l) => l.startsWith('worker.database_closed '))).toEqual([]);
      await worker.stop();
    }
  });
});

describe('a regional deployment whose environment names a `main` the list leaves out', () => {
  it('has no lane for it, and says so; the admin role keeps it (fifth security review, F1)', async () => {
    deploy('na');
    // Only a retired database has a row and is not listed.
    const setMain = async (state: string, acceptsNew: boolean) => {
      await db.sql(
        'platform',
        `update platform.databases set state = $1, accepts_new = $2 where id = 'main'`,
        [state, acceptsNew],
      );
      resetRegistryCaches();
    };
    await setMain('retired', false);
    try {
      const ids = async (role: 'client' | 'admin') =>
        (await queueDatabases({ role })).map(({ id }) => id).sort();
      // The environment does name it: a database the list leaves out comes from nowhere else.
      expect(await ids('admin')).toEqual(['ca1', 'main', 'na1']);
      expect(problems()).toEqual([]);
      expect(await ids('client')).toEqual(['ca1', 'na1']);
      expect(problems()).toEqual(['queue.database_unlisted {"id":"main"}']);
    } finally {
      await setMain('active', true);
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
    deployWithoutQueue('na', NO_RINGS);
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
