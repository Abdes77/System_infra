// Every function of `src/kept-files` that writes, cut at every step (track TIMPFB, step TIMPFBS06;
// Q40.556): what is left can always be removed, and no bytes stand without a row.
//
// The faults come from here: the object store, the scanner and `commitChange` are wrapped. A first
// run of each scene writes down every place its call passes (`before`, `inside` a change whose
// effect ran and which then rolls back, `after`, when the write happened and its answer is lost);
// then the scene is set up anew for each place and cut there, so a step added later is cut too.
// Each place is cut in two ways:
//   stopped  the process ends: this call and every later one of the run never return
//   thrown   the call throws and the function goes on with that error
import { readdirSync } from 'node:fs';
import type { ConfigObject } from '@erp/config';
import { type Actor, type Change, commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRecordStore, type RecordRow, type RecordStore, ValidationError } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type * as ObjectStoreModule from '../../src/adapters/object-store.ts';
import { type ObjectRef, type ObjectStore, objectStore } from '../../src/adapters/object-store.ts';
import type * as ScanModule from '../../src/adapters/scan.ts';
import { EICAR_TEST_STRING, type ScanResult } from '../../src/adapters/scan.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { releaseForAttach, takeBack } from '../../src/kept-files/attach.ts';
import { dropKept, keepBytes, scanKept } from '../../src/kept-files/keep.ts';
import { bytesOf, sha256Hex, useLocalStore } from '../files/support.ts';
import { crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';

// ---------- the seam ----------

const seam = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks');

  class Cut extends Error {
    constructor(place: string) {
      super(`cut ${place}`);
      this.name = 'Cut';
    }
  }

  /** What another process does once, while the call waits at `place`. */
  interface Hold {
    place: string;
    meanwhile: (() => Promise<void>) | null;
  }

  /** One call of a function, from its first step to its end or its cut. */
  class Run {
    /** The places passed, in order: `<before, inside or after> <step> #<its number>`. */
    readonly passed: string[] = [];
    readonly over: Promise<void>;
    #end: () => void = () => {};
    #dead = false;
    readonly #numbers = new Map<string, number>();
    readonly #flying = new Set<Promise<unknown>>();
    readonly cut: { place: string; how: 'stopped' | 'thrown' } | null;
    readonly hold: Hold | null;

    constructor(cut: Run['cut'], hold: Hold | null) {
      this.cut = cut;
      this.hold = hold;
      this.over = new Promise((resolve) => {
        this.#end = resolve;
      });
    }

    number(step: string): string {
      const n = (this.#numbers.get(step) ?? 0) + 1;
      this.#numbers.set(step, n);
      return `${step} #${n}`;
    }

    /** Passes `place`; answers what the call has to wait for there, if anything. */
    at(place: string): Promise<unknown> | null {
      if (this.#dead) return new Promise(() => {});
      this.passed.push(place);
      if (this.cut?.place === place) {
        if (this.cut.how === 'thrown') return Promise.reject(new Cut(place));
        this.#dead = true;
        // Requests that are out already arrive; the checks begin after them.
        void Promise.allSettled([...this.#flying]).then(() => this.#end());
        return new Promise(() => {});
      }
      const meanwhile = this.hold?.place === place ? this.hold.meanwhile : null;
      if (!meanwhile || !this.hold) return null;
      this.hold.meanwhile = null;
      return runs.exit(meanwhile);
    }

    /** Passes a place inside a change; a cut there ends its transaction, whichever way it is. */
    inside(place: string): void {
      if (this.at(place)?.catch(() => {})) throw new Cut(place);
    }

    async fly<T>(sent: Promise<T>): Promise<T> {
      this.#flying.add(sent);
      try {
        return await sent;
      } finally {
        this.#flying.delete(sent);
      }
    }
  }

  const runs = new AsyncLocalStorage<Run | undefined>();
  /** One step of the run it is called in; outside a run nothing is counted or cut. */
  const step = async <T>(name: string, real: (inside: () => void) => Promise<T>): Promise<T> => {
    const run = runs.getStore();
    if (!run) return real(() => {});
    const numbered = run.number(name);
    const before = run.at(`before ${numbered}`);
    if (before) await before;
    try {
      const sent = real(() => run.inside(`inside ${numbered}`));
      // The scanner writes nothing and has a step of its own inside, which may be the one cut.
      return await (name === 'scan' ? sent : run.fly(sent));
    } finally {
      const after = run.at(`after ${numbered}`);
      if (after) await after;
    }
  };

  return {
    Cut,
    Run,
    runs,
    step,
    /** Of each file, the hash of the bytes the scanner called clean. */
    judged: new Map<string, string>(),
    /** The store keeps no hash (`ObjectStat.sha256` is optional). */
    noHash: false,
    /** The scanner has no answer yet. */
    pending: false,
  };
});

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>): Promise<T> =>
      seam.step(`commit ${change.action}`, (inside) =>
        real.commitChange(db, {
          ...change,
          apply: async (tx) => {
            const out = await change.apply(tx);
            inside();
            return out;
          },
        }),
      ),
  };
});

vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ObjectStoreModule>();
  return {
    ...real,
    objectStore: (): ObjectStore | null => {
      const store = real.objectStore();
      if (!store) return null;
      // Every method, so one that a function calls later is a step too.
      const wrapped = Object.entries(store).map(([name, method]) => [
        name,
        typeof method === 'function'
          ? (...args: unknown[]) =>
              seam.step(name, async () => {
                const out = await method(...args);
                if (name === 'stat' && seam.noHash && out) out.sha256 = undefined;
                return out;
              })
          : method,
      ]);
      return Object.fromEntries(wrapped) as ObjectStore;
    },
  };
});

vi.mock('../../src/adapters/scan.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ScanModule>();
  return {
    ...real,
    scanFile: (ref: ObjectRef): Promise<ScanResult> =>
      seam.step('scan', async () => {
        if (seam.pending) return { verdict: 'pending' };
        const bytes = await seam.runs.exit(async () => objectStore()?.read(ref));
        const result = await real.scanFile(ref);
        if (bytes && result.verdict === 'clean') seam.judged.set(ref.fileId, sha256Hex(bytes));
        return result;
      }),
  };
});

// ---------- the workspace ----------

const FILES = newId();
const filesField = {
  id: FILES,
  kind: 'field',
  key: 'x_cut_files',
  rev: 1,
  body: { typeId: DEAL, type: 'attachment', name: { en: 'Files' }, order: 200 },
} as ConfigObject;

let ws: Workspace;
let me: Actor & { userId: string };
let records: RecordStore;
let folder: string;

beforeAll(async () => {
  useLocalStore();
  ws = await crmWorkspace('standard', [filesField]);
  me = { userId: ws.members.admin.userId, staffId: null, requestId: 'kept-cuts-test' };
  records = createRecordStore({
    db: ws.db,
    schema: await publishedSchema(ws.tenantId),
    policy: systemPolicy(),
    actor: me,
  });
}, 120_000);
beforeEach(() => {
  folder = useLocalStore();
});
afterEach(() => {
  seam.noHash = false;
  seam.pending = false;
});

/** Reads in the workspace, on the connections the functions use. */
const select = <T>(sql: string, params: unknown[] = []): Promise<T[]> =>
  ws.db.read((tx) => tx.query<T & Record<string, unknown>>(sql, params));
/** Runs `sql` in the workspace as the owner of the tables. */
const asOwner = (sql: string, params: unknown[] = []): Promise<unknown[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows;
  });

const TEXT = bytesOf('the bytes a job keeps');
/** Of the same size, so only the hash tells the two apart. */
const OTHER = bytesOf('THE BYTES A JOB KEEPS');
const EICAR = bytesOf(`head ${EICAR_TEST_STRING} tail`);
const ok = { ok: true };
const taken = { ok: false, reason: 'taken' };

const keep = (fileId: string, bytes = TEXT) =>
  keepBytes(ws.db, me, { fileId, name: 'note.txt', bytes });
const scan = (fileId: string) => scanKept(ws.db, me, fileId);
const drop = (ids: string[]) => dropKept(ws.db, me, ids);
const back = (ids: string[]) => takeBack(ws.db, me, ids);
/** The change of a job that attaches; `then` runs after the release, in the same transaction. */
const release = (ids: string[], then: (tx: TenantWriteTx) => Promise<void> = async () => {}) =>
  commitChange(ws.db, {
    actor: me,
    action: 'test.release',
    object: { kind: 'test', id: ws.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const count = await releaseForAttach(tx, ids, me.userId);
      await then(tx);
      return count;
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.noise', payload: {} }],
  });
const deal = (): Promise<RecordRow> =>
  records.create(DEAL, { values: { [NAME]: `Cut ${newId().slice(-6)}`, [STAGE]: 'lead' } });
/** The ordinary save; a job that sends it again uses the same command id. */
const save = (row: RecordRow, ids: string[], commandId: string) =>
  records.update(DEAL, row.id, {
    expectedVersion: row.version,
    values: { [FILES]: ids },
    commandId,
  });

/** What the job of design 6.3 does with the clean files of a record: release, save, clean up. */
async function attach(row: RecordRow, ids: string[], value: string[], commandId: string) {
  await release(ids);
  try {
    await save(row, value, commandId);
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    await back(ids);
    await drop(ids);
    return 'refused';
  }
  return 'attached';
}

// ---------- the files a scene starts from ----------

type Hold = { place: string; meanwhile: (() => Promise<void>) | null };
type How = 'stopped' | 'thrown';

/** Runs `call` as one process, cut at `cut`; answers how it ended and the places it passed. */
async function run(
  call: () => Promise<unknown>,
  cut: { place: string; how: How } | null = null,
  hold: Hold | null = null,
): Promise<{ ended: 'answered' | 'threw' | 'stopped'; answer?: unknown; passed: string[] }> {
  const one = new seam.Run(cut, hold);
  const called = seam.runs.run(one, call).then(
    (answer) => ({ ended: 'answered' as const, answer }),
    (error) => ({ ended: 'threw' as const, answer: error }),
  );
  const end = await Promise.race([called, one.over.then(() => ({ ended: 'stopped' as const }))]);
  if (cut) expect(one.passed, 'the cut was never reached').toContain(cut.place);
  return { ...end, passed: one.passed };
}

/** What a process that stops at `place` of `call` leaves. */
async function stopped(call: () => Promise<unknown>, place: string): Promise<void> {
  expect((await run(call, { place, how: 'stopped' })).ended).toBe('stopped');
}

/** A new file in a state the functions themselves lead to; answers its id. */
const make = {
  async uploadingWithoutBytes() {
    const id = newId();
    await stopped(() => keep(id), 'before write #1');
    return id;
  },
  async uploadingWithBytes() {
    const id = newId();
    await stopped(() => keep(id), 'after write #1');
    return id;
  },
  async scanning(bytes = TEXT) {
    const id = newId();
    expect(await keep(id, bytes)).toEqual(ok);
    return id;
  },
  async clean() {
    const id = await make.scanning();
    expect(await scan(id)).toBe('clean');
    return id;
  },
  async infectedWithBytes() {
    const id = await make.scanning(EICAR);
    await stopped(() => scan(id), 'before remove #1');
    return id;
  },
  /** Its stored bytes are not those of the row. */
  async differing() {
    const id = await make.scanning();
    const ref = { tenantId: ws.tenantId, fileId: id };
    await objectStore()?.write({ ...ref, contentType: 'text/plain', bytes: OTHER });
    return id;
  },
  async failedWithBytes() {
    const id = await make.differing();
    await stopped(() => scan(id), 'before remove #1');
    return id;
  },
  async droppedWithBytes() {
    const id = await make.scanning();
    await stopped(() => drop([id]), 'before remove #1');
    return id;
  },
  async released() {
    const id = await make.clean();
    expect(await release([id])).toBe(1);
    return id;
  },
  async held() {
    const id = await make.released();
    await save(await deal(), [id], newId());
    return id;
  },
};
/** Makes a file 25 hours old. */
const age = async (id: string): Promise<string> => {
  await asOwner(
    `update tenant.file_objects set created_at = now() - interval '25 hours' where id = $1::uuid`,
    [id],
  );
  return id;
};

// ---------- what a cut leaves ----------

type Row = Record<string, unknown> & {
  id: string;
  kind: string;
  status: string;
  sha256: string;
  record_id: string | null;
  deleted_at: string | null;
};
/** In the order of the ids: without one PostgreSQL answers in that of the scan it chooses. */
const rowsOf = async (ids: string[]): Promise<Map<string, Row>> => {
  const rows = await select<{ row: Row }>(
    'select to_jsonb(f) as row from tenant.file_objects f where id = any($1::uuid[]) order by id',
    [ids],
  );
  return new Map(rows.map(({ row }) => [row.id, row]));
};
const hashOf = async (fileId: string): Promise<string | null> => {
  const bytes = await objectStore()?.read({ tenantId: ws.tenantId, fileId });
  return bytes ? sha256Hex(bytes) : null;
};
/** The ids of every object in the store, read from its folder. */
const objects = (): string[] => {
  const names = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => f.name.replace(/\.json$/, ''));
  return [...new Set(names)].toSorted();
};
/** The audit rows and events of kept files. */
const writes = async (): Promise<unknown> =>
  asOwner(
    `select (select count(*)::int from tenant.audit_log where action like 'file.%') as audit,
            (select count(*)::int from tenant.outbox where topic like 'files.%') as outbox`,
  );

/** Each file in words: `<kind> <status>[ deleted][ held], <no bytes, bytes or other bytes>`. */
async function look(ids: string[]): Promise<string[]> {
  const rows = await rowsOf(ids);
  return Promise.all(
    ids.map(async (id) => {
      const row = rows.get(id);
      const hash = await hashOf(id);
      const bytes = hash === null ? 'no bytes' : hash === row?.sha256 ? 'bytes' : 'other bytes';
      if (!row) return `no row, ${bytes}`;
      const marks = `${row.deleted_at ? ' deleted' : ''}${row.record_id ? ' held' : ''}`;
      return `${row.kind} ${row.status}${marks}, ${bytes}`;
    }),
  );
}

/** (a) every object has a row; (b) a clean file has the bytes of its row, and they were scanned. */
async function wrongNow(ids: string[]): Promise<string[]> {
  const wrong: string[] = [];
  const stored = objects();
  const known = await rowsOf([...stored, ...ids]);
  for (const id of stored) if (!known.has(id)) wrong.push('(a) an object without a row');
  for (const id of ids) {
    const row = known.get(id);
    if (row?.status !== 'clean') continue;
    const hash = await hashOf(id);
    if (hash === null) {
      if (!row.deleted_at) wrong.push('(b) a clean file without bytes');
    } else if (hash !== row.sha256) wrong.push('(b) a clean file with other bytes');
    else if (hash !== seam.judged.get(id)) wrong.push('(b) a clean file that was not scanned');
  }
  return wrong;
}

/** (d) `takeBack` and `dropKept` leave nothing but what a record holds; (e) again: no change. */
async function wrongAfterDrop(ids: string[]): Promise<string[]> {
  const wrong: string[] = [];
  const before = await rowsOf(ids);
  const isHeld = (id: string) => (before.get(id)?.record_id ?? null) !== null;
  if ([...before.values()].some((r) => r.kind === 'attachment' && !r.record_id)) await back(ids);
  await drop(ids);
  const rows = await rowsOf(ids);
  const stored = objects();
  for (const id of ids) {
    const row = rows.get(id);
    if (isHeld(id)) {
      const same = JSON.stringify(row) === JSON.stringify(before.get(id));
      if (!same || (await hashOf(id)) !== row?.sha256) wrong.push('(d) a held file was touched');
      continue;
    }
    if (stored.includes(id)) wrong.push('(d) bytes are left');
    if (row && !row.deleted_at) wrong.push('(d) deleted_at is not set');
    if (row?.status === 'uploading') wrong.push('(d) an uploading row is left');
  }
  const settled = JSON.stringify([[...rows], stored, await writes()]);
  await drop(ids);
  if (JSON.stringify([[...(await rowsOf(ids))], objects(), await writes()]) !== settled) {
    wrong.push('(e) dropKept again changed something');
  }
  return wrong;
}

// ---------- the scenes ----------

interface Scene {
  /** Sets the scene up anew: the files, the call to cut, and what goes on while it is held. */
  given: () => Promise<{ ids: string[]; call: () => Promise<unknown>; hold?: Hold }>;
  /** The answer without a cut, and each file after it (`look`). */
  answers: unknown;
  leaves: string[];
  /** Steps the call must have, so a wrapper that sees nothing cannot pass. */
  steps: string[];
  /** Another answer of the repeated call for the same end: what it did not have to do again. */
  repeats?: unknown;
  /** The refusal the design names for the repeated call; it changes nothing. */
  refusal?: unknown;
}

/** The places of each function, for the list at the end. */
const counted = new Map<string, number[]>();

/** Runs a scene whole, then cut at every place it passed, in both ways. */
async function cutEverywhere(title: string, scene: Scene): Promise<void> {
  const whole = await scene.given();
  const uncut = await run(whole.call, null, whole.hold);
  expect(uncut).toMatchObject({ ended: 'answered', answer: scene.answers });
  expect(await look(whole.ids)).toEqual(scene.leaves);
  expect([...(await wrongNow(whole.ids)), ...(await wrongAfterDrop(whole.ids))]).toEqual([]);

  const places = uncut.passed;
  console.log(`cut ${title}, ${places.length} points: ${places.join(', ')}`);
  expect(places.length).toBeGreaterThan(0);
  for (const step of scene.steps) expect(places).toContain(`before ${step} #1`);
  const name = title.split(':')[0] as string;
  counted.set(name, [...(counted.get(name) ?? []), places.length]);

  const broken: string[] = [];
  for (const how of ['stopped', 'thrown'] as const) {
    for (const place of places) {
      const note = (wrong: string[]) => broken.push(...wrong.map((w) => `${how} ${place}: ${w}`));

      // From the cut state the files are dropped.
      const one = await scene.given();
      const cut = await run(one.call, { place, how }, one.hold);
      if (how === 'stopped') expect(cut.ended).toBe('stopped');
      // A fault the function deals with itself ends as an uncut call, never in another error.
      if (cut.ended === 'threw') expect(cut.answer).toBeInstanceOf(seam.Cut);
      if (cut.ended === 'answered') {
        expect(cut.answer, `${how} ${place}`).toEqual(scene.answers);
        expect(await look(one.ids), `${how} ${place}`).toEqual(scene.leaves);
      }
      note(await wrongNow(one.ids));
      note(await wrongAfterDrop(one.ids));

      // (c) From the same cut state the call is repeated.
      const two = await scene.given();
      await run(two.call, { place, how }, two.hold);
      const left = await look(two.ids);
      const again = await run(two.call, null, two.hold);
      const end = await look(two.ids);
      const is = (answer: unknown) => isEqual(again.answer, answer);
      const asUncut =
        (is(scene.answers) || ('repeats' in scene && is(scene.repeats))) &&
        isEqual(end, scene.leaves);
      const refused = 'refusal' in scene && is(scene.refusal) && isEqual(end, left);
      if (again.ended !== 'answered' || !(asUncut || refused)) {
        const got = again.ended === 'threw' ? String(again.answer) : JSON.stringify(again.answer);
        note([`(c) repeated: ${got}; ${end.join('; ')}`]);
      }
      note((await wrongNow(two.ids)).map((w) => `repeated: ${w}`));
      note((await wrongAfterDrop(two.ids)).map((w) => `repeated: ${w}`));
    }
  }
  expect(broken).toEqual([]);
}
const isEqual = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

afterAll(() => {
  const list = [...counted].map(
    ([name, points]) => `${name} ${points.reduce((a, b) => a + b, 0)} (${points.join(' + ')})`,
  );
  console.log(`Cuts: ${list.join(', ')}`);
  vi.unstubAllEnvs();
});

const cut = (title: string, scene: Scene, setUp: () => void = () => {}) =>
  it(`cut ${title}`, async () => {
    setUp();
    await cutEverywhere(title, scene);
  }, 180_000);

// ---------- keepBytes ----------

const KEEP = ['commit file.keep.start', 'write', 'commit file.keep'];
/** `keepBytes` for one file that `file` makes. */
const keeping = (file: () => Promise<string>) => async () => {
  const id = await file();
  return { ids: [id], call: () => keep(id) };
};
const KEPT = { answers: ok, leaves: ['intake_file scanning, bytes'] };

cut('keepBytes: a new file', {
  given: keeping(async () => newId()),
  ...KEPT,
  steps: KEEP,
});
cut('keepBytes: again, the first call stopped before its bytes', {
  given: keeping(make.uploadingWithoutBytes),
  ...KEPT,
  steps: KEEP,
});
cut('keepBytes: again, the first call stopped after its bytes', {
  given: keeping(make.uploadingWithBytes),
  ...KEPT,
  steps: KEEP,
});
cut('keepBytes: again, the first call finished', {
  given: keeping(() => make.scanning()),
  ...KEPT,
  steps: ['commit file.keep.start'],
});

/** A second call between its steps 3 and 4 while the first ends and a record takes the file. */
const heldWhileClaimed = async () => {
  const id = await make.uploadingWithoutBytes();
  const row = await deal();
  const meanwhile = async () => {
    expect(await keep(id)).toEqual(ok);
    expect(await scan(id)).toBe('clean');
    expect(await release([id])).toBe(1);
    expect((await save(row, [id], newId())).values[FILES]).toEqual([id]);
  };
  return { id, row, ids: [id], call: () => keep(id), hold: { place: 'after write #1', meanwhile } };
};

it('keepBytes held between steps 3 and 4 while the file is scanned, released and claimed: ok, the record has its bytes', async () => {
  const { id, row, call, hold } = await heldWhileClaimed();
  const second = await run(call, null, hold);
  expect(hold.meanwhile, 'the file went on meanwhile').toBeNull();
  expect(second).toMatchObject({ ended: 'answered', answer: ok });
  expect((await records.get(DEAL, row.id))?.values[FILES]).toEqual([id]);
  expect((await rowsOf([id])).get(id)).toMatchObject({ record_id: row.id, field_id: FILES });
  expect(await look([id])).toEqual(['attachment clean held, bytes']);
  expect(await hashOf(id)).toBe(sha256Hex(TEXT));
});

cut('keepBytes: held between steps 3 and 4 while the file is scanned, released and claimed', {
  given: heldWhileClaimed,
  answers: ok,
  leaves: ['attachment clean held, bytes'],
  steps: KEEP,
  // The file is no kept one any more.
  refusal: taken,
});
cut('keepBytes: held before its bytes while the file is dropped', {
  given: async () => {
    const id = newId();
    const hold = { place: 'before write #1', meanwhile: () => drop([id]) };
    return { ids: [id], call: () => keep(id), hold };
  },
  answers: taken,
  leaves: ['intake_file failed deleted, no bytes'],
  steps: [...KEEP, 'remove'],
  refusal: taken,
});

// ---------- scanKept ----------

const REMOVAL = ['commit file.keep.scan', 'remove', 'commit file.keep.remove'];
/** `scanKept` for one file that `file` makes. */
const scanning = (file: () => Promise<string>) => async () => {
  const id = await file();
  return { ids: [id], call: () => scan(id) };
};
const CLEAN = { answers: 'clean', leaves: ['intake_file clean, bytes'] };
const INFECTED = { answers: 'infected', leaves: ['intake_file infected deleted, no bytes'] };
const FAILED = { answers: 'failed', leaves: ['intake_file failed deleted, no bytes'] };

cut('scanKept: a clean file', {
  given: scanning(() => make.scanning()),
  ...CLEAN,
  steps: ['stat', 'scan', 'read', 'commit file.keep.scan'],
});
cut(
  'scanKept: a clean file in a store that knows no hash',
  {
    given: scanning(() => make.scanning()),
    ...CLEAN,
    steps: ['stat', 'read', 'scan', 'commit file.keep.scan'],
  },
  () => {
    seam.noHash = true;
  },
);
cut('scanKept: an infected file', {
  given: scanning(() => make.scanning(EICAR)),
  ...INFECTED,
  steps: ['stat', 'scan', ...REMOVAL],
});
cut('scanKept: an infected file again, the first call stopped after its verdict', {
  given: scanning(make.infectedWithBytes),
  ...INFECTED,
  steps: ['remove', 'commit file.keep.remove'],
});
cut('scanKept: a file whose stored bytes differ', {
  given: scanning(make.differing),
  ...FAILED,
  steps: ['stat', ...REMOVAL],
});
cut(
  'scanKept: a file given up, 24 hours without a verdict',
  {
    given: scanning(async () => age(await make.scanning())),
    ...FAILED,
    steps: ['stat', 'scan', ...REMOVAL],
  },
  () => {
    seam.pending = true;
  },
);
cut('scanKept: a file given up, 24 hours without its last step', {
  given: scanning(async () => age(await make.uploadingWithBytes())),
  ...FAILED,
  steps: REMOVAL,
});

// ---------- dropKept ----------

// More files than are removed at the same time, and a released one, which is not its to drop.
cut('dropKept: ten files, of every status', {
  given: async () => {
    const ids = await Promise.all([
      make.uploadingWithoutBytes(),
      make.uploadingWithBytes(),
      make.scanning(),
      make.scanning(),
      make.scanning(),
      make.clean(),
      make.infectedWithBytes(),
      make.failedWithBytes(),
      make.droppedWithBytes(),
      make.released(),
    ]);
    return { ids, call: () => drop(ids) };
  },
  answers: undefined,
  leaves: [
    ...['failed', 'failed', 'scanning', 'scanning', 'scanning', 'clean', 'infected', 'failed'],
    'scanning',
  ]
    .map((status) => `intake_file ${status} deleted, no bytes`)
    .concat('attachment clean, bytes'),
  steps: ['commit file.keep.drop', 'remove'],
});
cut('dropKept: again, the first call stopped before it removed anything', {
  given: async () => {
    const ids = await Promise.all([make.droppedWithBytes(), make.droppedWithBytes()]);
    return { ids, call: () => drop(ids) };
  },
  answers: undefined,
  leaves: Array(2).fill('intake_file scanning deleted, no bytes'),
  steps: ['commit file.keep.drop', 'remove'],
});

// ---------- releaseForAttach ----------

cut('releaseForAttach: a change that releases two files', {
  given: async () => {
    const ids = await Promise.all([make.clean(), make.clean()]);
    return { ids, call: () => release(ids) };
  },
  answers: 2,
  repeats: 0,
  leaves: Array(2).fill('attachment clean, bytes'),
  steps: ['commit test.release'],
});
cut('releaseForAttach: a change that fails after it', {
  given: async () => {
    const ids = [await make.clean()];
    const fails = new Error('the change fails');
    const failing = () =>
      release(ids, async () => {
        throw fails;
      }).catch((error) => {
        if (error !== fails) throw error;
        return 'failed';
      });
    return { ids, call: failing };
  },
  answers: 'failed',
  leaves: ['intake_file clean, bytes'],
  steps: ['commit test.release'],
});
cut('releaseForAttach: a save that fails after it, then takeBack and dropKept', {
  given: async () => {
    const [row, ids, command] = [await deal(), [await make.clean()], newId()];
    // The other file of the value is unknown, so the claim of ours is rolled back.
    const value = [...ids, newId()];
    return { ids, call: () => attach(row, ids, value, command) };
  },
  answers: 'refused',
  leaves: ['intake_file clean deleted, no bytes'],
  steps: [
    'commit test.release',
    'commit record.update',
    'commit file.keep.take_back',
    'commit file.keep.drop',
    'remove',
  ],
});
cut('releaseForAttach: a save that takes the file', {
  given: async () => {
    const [row, ids, command] = [await deal(), [await make.clean()], newId()];
    return { ids, call: () => attach(row, ids, ids, command) };
  },
  answers: 'attached',
  leaves: ['attachment clean held, bytes'],
  steps: ['commit test.release', 'commit record.update'],
});

// ---------- takeBack ----------

cut('takeBack: two released files beside one a record holds', {
  given: async () => {
    const ids = await Promise.all([make.released(), make.released(), make.held()]);
    return { ids, call: () => back(ids) };
  },
  answers: undefined,
  leaves: [...Array(2).fill('intake_file clean, bytes'), 'attachment clean held, bytes'],
  steps: ['commit file.keep.take_back'],
});
