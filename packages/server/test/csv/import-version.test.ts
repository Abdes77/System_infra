// A stored import line that carries `version`, the version of the record its row was decided on
// (track TIMPDW; autobuild/SPEC.md Q40.600 to Q40.602, docs/design/part-40-changes.md D10). The job
// `records.import` writes such a line at that version: the store merges it or refuses it, and it
// never creates a record. A line without `version` is written as before (the `IVC` cases).
//
// `records.importStart` never writes a version, so the imports and their chunks are inserted here as
// they are stored, and the job's handler is called with a job context of its own, one call a run.
// "The person" is another member of the tenant, whose record store edits what the import is about to
// write. Crashes are injected by a module mock of `recipientAccess` whose record store calls a hook
// after each write it made, as test/limits/import-job.test.ts does.
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { closeJobsHarness } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { NotFoundError, type RecordRow, type RecordStore, type RecordTypeDef } from '@erp/records';
import { testRecordTable } from '@erp/records/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RECORDS_IMPORT_JOB,
  RECORDS_IMPORT_TOPIC,
  runImport,
} from '../../src/jobs/records-import.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import {
  type DryRow,
  type ImportMode,
  lockedFields,
  policyOf,
  rowErrors,
  type Values,
  writeCommandRow,
  writeRow,
} from '../../src/procedures/csv-import.ts';
import { testApp } from '../../src/testing.ts';
import {
  AMOUNT,
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  NAME,
  objectOf,
  PROBABILITY,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** The hook the mocked importer's store calls after each of its writes, and the writes made. */
const hooks = vi.hoisted(() => ({
  writes: 0,
  afterWrite: null as null | ((writes: number) => void),
}));

vi.mock('../../src/notifications/recipient.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/notifications/recipient.ts')>();
  const wrapped: typeof real.recipientAccess = async (...args) => {
    const found = await real.recipientAccess(...args);
    if (!found) return found;
    const store = new Proxy(found.store, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (prop !== 'create' && prop !== 'update') return value;
        return async (...a: unknown[]) => {
          const written = await (value as (...x: unknown[]) => Promise<unknown>).apply(target, a);
          hooks.writes += 1;
          hooks.afterWrite?.(hooks.writes);
          return written;
        };
      },
    });
    return { ...found, store };
  };
  return { ...real, recipientAccess: wrapped };
});

/** A role of the tenant that reads only the deals its holder owns, and may create and update. */
const OWN_ROLE = '0190f300-0000-7000-8000-00000000c701';
const ownRole = {
  id: OWN_ROLE,
  kind: 'role',
  key: 'x_import_own',
  rev: 1,
  body: {
    name: { en: 'Own deals' },
    grants: {},
    rules: {
      [DEAL]: {
        read: {
          allow: true,
          when: {
            v: 1,
            root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
          },
        },
        create: { allow: true },
        update: { allow: true },
      },
    },
  },
} as ConfigObject;

/** An indexed text field of the tenant's own on deals: a match field. */
const CODE = '0190f300-0000-7000-8000-00000000c702';
const codeField = {
  id: CODE,
  kind: 'field',
  key: 'x_code',
  rev: 1,
  body: { typeId: DEAL, name: { en: 'Code' }, order: 90, type: 'text', indexed: true },
} as ConfigObject;

const actor = { userId: null, staffId: null, requestId: 'import-version-test' };
let ws: Workspace;
/** The record store of the person who edits between the decision and the write. */
let person: RecordStore;

beforeAll(async () => {
  ws = await crmWorkspace('standard', [ownRole, codeField]);
  // The test plan `standard` has `records.csv` only after the platform seed ran on this database.
  await grantTenantFeature(ws.tenantId, 'records.csv');
  await importerRole(ROLE_IDS.admin);
  const real = await vi.importActual<typeof import('../../src/notifications/recipient.ts')>(
    '../../src/notifications/recipient.ts',
  );
  const found = await real.recipientAccess(
    ws.db,
    ws.tenantId,
    ws.members.admin.userId,
    'import-version-person',
  );
  if (!found) throw new Error('the person has no access');
  person = found.store;
}, 120_000);

afterAll(async () => {
  await closeJobsHarness();
  // The events of the edits and of `importStart` are never worked off here.
  await withConn('dispatch', 'tenant', (conn) =>
    conn.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]),
  );
}, 30_000);

beforeEach(() => {
  hooks.writes = 0;
  hooks.afterWrite = null;
});

// ---------- the importer (the member `mover`) ----------

/** Gives the importer exactly this role, as seen at once. */
async function importerRole(roleId: string): Promise<void> {
  await setUserRoles(ws.db, actor, ws.mover.userId, [roleId]);
  // Role assignments are cached 30 s (permissions.md §7, R11) for a request and a job alike.
  resetLoaderCaches();
}

/** Runs `fn` while the importer reads only their own deals, so none of the person's. */
async function whileUnreadable<T>(fn: () => Promise<T>): Promise<T> {
  await importerRole(OWN_ROLE);
  try {
    return await fn();
  } finally {
    await importerRole(ROLE_IDS.admin);
  }
}

/** The importer's store, the deal type and what a dry run checks, as the job would build them. */
async function importerNow(): Promise<{ store: RecordStore; type: RecordTypeDef; dry: DryRow }> {
  const found = await recipientAccess(ws.db, ws.tenantId, ws.mover.userId, 'import-version-row');
  const type = found?.access.schema.types.find((t) => t.id === DEAL);
  if (!found || !type) throw new Error('the importer has no access to deals');
  const rule = policyOf(found.access.policy, DEAL);
  return { store: found.store, type, dry: { rule, locked: lockedFields(rule) } };
}

// ---------- rows as the owner of the tables reads and writes them ----------

type Query = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
/** Runs `fn` on the tenant's rows as the migrator, the tenant set. */
const onTenant = <T>(fn: (q: Query) => Promise<T>): Promise<T> =>
  withConn('migrator', 'tenant', async (conn) => {
    await conn.query('select set_config($1, $2, false)', ['app.tenant_id', ws.tenantId]);
    return fn((text, params) => conn.query(text, params as unknown[]));
  });

interface Stored {
  id: string;
  version: number;
  deleted: boolean;
  data: Record<string, unknown>;
}
/** The stored deals with these ids, deleted ones too, by id. */
async function storedDeals(ids: readonly string[]): Promise<Map<string, Stored>> {
  const rows = await onTenant((q) =>
    q(
      `select id::text as id, version, deleted_at is not null as deleted, data
         from ${testRecordTable()}
        where tenant_id = $1::uuid and type_id = $2::uuid and id = any($3::uuid[])`,
      [ws.tenantId, DEAL, ids],
    ),
  );
  return new Map((rows as unknown as Stored[]).map((r) => [r.id, r]));
}
const storedDeal = async (id: string) => (await storedDeals([id])).get(id) ?? null;

/** How many live deals the tenant has, or how many whose name starts with `tag`. */
const liveDeals = async (tag = '') => {
  const [row] = await onTenant((q) =>
    q(
      `select count(*)::int as n from ${testRecordTable()}
        where tenant_id = $1::uuid and type_id = $2::uuid and deleted_at is null
          and data->>$3 like $4`,
      [ws.tenantId, DEAL, NAME, `${tag}%`],
    ),
  );
  return Number(row?.n);
};

/** The history rows of a deal in order: version and the version the save was based on. */
const historyOf = (id: string) =>
  onTenant((q) =>
    q(
      `select version, action, base_version from tenant.record_versions
        where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
        order by version`,
      [ws.tenantId, DEAL, id],
    ),
  );

/** Whether the command id is in the tenant's command log, as the job asks it. */
const claimed = async (commandId: string) =>
  (
    await onTenant((q) =>
      q('select 1 from tenant.command_log where tenant_id = $1::uuid and command_id = $2::uuid', [
        ws.tenantId,
        commandId,
      ]),
    )
  ).length > 0;

// ---------- imports ----------

const HEADER = ['id', 'name', 'stage'];

/**
 * One stored line as JSON text. `version` is JSON text too (a number is its own), so a case can
 * store what no JavaScript number holds; without it the line is exactly what `importStart` stores.
 */
function line(cells: string[], version?: number | string): string {
  const stored = JSON.stringify({ commandId: newId(), cells });
  return version === undefined ? stored : `${stored.slice(0, -1)},"version":${version}}`;
}

interface ImportOptions {
  mode?: ImportMode;
  header?: string[];
  /** The id of the match field (T09F), for an import that finds its records by it. */
  match?: string | null;
}

/** Stores an import of the importer with these lines in one chunk; answers its id. */
async function store(
  lines: string[],
  { mode = 'upsert', header = HEADER, match = null }: ImportOptions = {},
): Promise<string> {
  const id = newId();
  await onTenant(async (q) => {
    await q(
      `insert into tenant.imports
         (tenant_id, id, type_id, mode, header, rows, created_by, match_field_id)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5::jsonb, $6, $7::uuid, $8::uuid)`,
      [ws.tenantId, id, DEAL, mode, JSON.stringify(header), lines.length, ws.mover.userId, match],
    );
    await q(
      `insert into tenant.import_chunks (tenant_id, import_id, seq, first_row, lines)
       values ($1::uuid, $2::uuid, 0, 0, $3::jsonb)`,
      [ws.tenantId, id, `[${lines.join(',')}]`],
    );
  });
  return id;
}

/** One run of the job's handler on the import; the slice is long enough for every row of a case. */
function run(importId: string) {
  const db = getTenantDb(ws.tenantId);
  const id = newId();
  const ctx: JobContext = {
    job: RECORDS_IMPORT_JOB,
    tenantId: ws.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${id}` },
    event: { id, topic: RECORDS_IMPORT_TOPIC, payload: { importId }, createdAt: new Date() },
    idempotencyKey: `${RECORDS_IMPORT_JOB}:${id}`,
    commit: (change) => commitChange(db, change),
  };
  return runImport(ctx, { sliceMs: 600_000 });
}

interface State {
  status: string;
  created: number;
  updated: number;
  failed: number;
  errors: { row: number; field: string | null; message: string }[];
}
async function stateOf(importId: string): Promise<State> {
  const [row] = await onTenant((q) =>
    q(
      `select status, created, updated, failed, errors from tenant.imports
        where tenant_id = $1::uuid and id = $2::uuid`,
      [ws.tenantId, importId],
    ),
  );
  return row as unknown as State;
}

/** Stores the lines as an import, runs the job once and answers the import as it ended. */
async function imported(lines: string[], options?: ImportOptions) {
  const id = await store(lines, options);
  await run(id);
  return stateOf(id);
}

/** An import that ended with these row errors (one a row) and these counts. */
const ended = (errors: State['errors'], { created = 0, updated = 0 } = {}): State => ({
  status: 'done',
  created,
  updated,
  failed: errors.length,
  errors,
});
const refused = (row: number, message: string, field: string | null = null) => ({
  row,
  field,
  message,
});

/** A deal the person owns, at version 1. */
const deal = (name: string): Promise<RecordRow> =>
  person.create(DEAL, { values: { [NAME]: name, [STAGE]: 'lead', [PROBABILITY]: 10 } });
/** The person saves these values on the deal as it is stored now. */
const edit = (row: RecordRow, values: Values): Promise<RecordRow> =>
  person.update(DEAL, row.id, { expectedVersion: row.version, values });

describe('a line with the version its row was decided on', () => {
  it('IV-01 the same field was changed since: conflict, and the value of the person stays', async () => {
    const decided = await deal('Same 1');
    const now = await edit(decided, { [NAME]: 'Same 1 by the person' });
    const state = await imported([line([decided.id, 'Same 1 by the file', 'lead'], 1)]);
    const after = await storedDeal(decided.id);
    expect(after?.data[NAME]).toBe('Same 1 by the person');
    expect(after?.version).toBe(now.version);
    expect(state).toEqual(ended([refused(2, 'conflict')]));
  });

  it('IV-02 the record was deleted since: not_found, nothing created, still deleted', async () => {
    const decided = await deal('Deleted 1');
    await person.remove(DEAL, decided.id, { expectedVersion: 1 });
    const before = await storedDeal(decided.id);
    const live = await liveDeals();
    const state = await imported([line([decided.id, 'Deleted 1 by the file', 'won'], 1)]);
    expect(state).toEqual(ended([refused(2, 'not_found')]));
    expect(before?.deleted).toBe(true);
    expect(await storedDeal(decided.id)).toEqual(before);
    expect(await liveDeals()).toBe(live);
  });

  it('IV-02 the record is gone from the database: not_found, nothing created', async () => {
    const gone = newId();
    const state = await imported([line([gone, 'Gone 1', 'won'], 4)]);
    expect(await storedDeal(gone)).toBeNull();
    expect(state).toEqual(ended([refused(2, 'not_found')]));
  });

  it('IV-03 the importer cannot read the record: not_found, nothing created or changed', async () => {
    const decided = await deal('Unreadable 1');
    const before = await storedDeal(decided.id);
    const live = await liveDeals();
    const state = await whileUnreadable(() =>
      imported([line([decided.id, 'Unreadable 1 by the file', 'won'], 1)]),
    );
    expect(state).toEqual(ended([refused(2, 'not_found')]));
    expect(await storedDeal(decided.id)).toEqual(before);
    expect(await liveDeals()).toBe(live);
  });

  it('IV-04 a version that is no whole number of 1 or more: invalid_row, nothing written', async () => {
    // JSON text: 9007199254740993 is a whole number that JavaScript cannot hold.
    const wrong = ['0', '-1', '1.5', '"1"', 'null', 'true', '[]', '{}', '9007199254740993'];
    const rows: RecordRow[] = [];
    for (const version of wrong) rows.push(await deal(`Wrong ${version}`));
    const state = await imported(
      rows.map((r, i) => line([r.id, `Wrong ${i} by the file`, 'won'], wrong[i])),
    );
    expect(state).toEqual(ended(wrong.map((_, i) => refused(i + 2, 'invalid_row'))));
    const after = await storedDeals(rows.map((r) => r.id));
    expect(rows.map((r) => after.get(r.id)?.version)).toEqual(wrong.map(() => 1));
    expect(rows.map((r) => after.get(r.id)?.data[NAME])).toEqual(wrong.map((v) => `Wrong ${v}`));
  });

  it('IV-05 a version on a line with an empty id cell: invalid_row, nothing created', async () => {
    const state = await imported([line(['', 'Noid 1', 'lead'], 1)]);
    expect(state).toEqual(ended([refused(2, 'invalid_row')]));
    expect(await liveDeals('Noid ')).toBe(0);
  });

  it('IV-05 a version in a file without an id column: invalid_row, nothing created', async () => {
    const state = await imported([line(['Nocolumn 1', 'lead'], 1)], { header: ['name', 'stage'] });
    expect(state).toEqual(ended([refused(2, 'invalid_row')]));
    expect(await liveDeals('Nocolumn ')).toBe(0);
  });

  it('IV-06 a version in an import of mode create, with and without an id: invalid_row', async () => {
    const lines = [line([newId(), 'Create 1', 'lead'], 1), line(['', 'Create 2', 'lead'], 1)];
    const state = await imported(lines, { mode: 'create' });
    expect(state).toEqual(ended([refused(2, 'invalid_row'), refused(3, 'invalid_row')]));
    expect(await liveDeals('Create ')).toBe(0);
  });

  it('IV-07 a version newer than the version of the record: conflict, nothing written', async () => {
    const [next, last] = [await deal('Newer 1'), await deal('Newer 2')];
    const state = await imported([
      line([next.id, 'Newer 1 by the file', 'won'], 2),
      // The largest version a record can have (`VERSION_MAX` of the store).
      line([last.id, 'Newer 2 by the file', 'won'], 2_147_483_647),
    ]);
    expect(state).toEqual(ended([refused(2, 'conflict'), refused(3, 'conflict')]));
    expect(await storedDeal(next.id)).toMatchObject({ version: 1, data: { [NAME]: 'Newer 1' } });
    expect(await storedDeal(last.id)).toMatchObject({ version: 1, data: { [NAME]: 'Newer 2' } });
  });

  it('IV-08 a record 51 versions ahead: conflict; 50 versions ahead is still merged', async () => {
    const decided = await deal('Far 1');
    let now = decided;
    for (let i = 1; i <= 51; i += 1) now = await edit(now, { [PROBABILITY]: 10 + i });
    expect(now.version).toBe(52);
    const state = await imported(
      [line([decided.id, 'Far 1 at 51'], 1), line([decided.id, 'Far 1 at 50'], 2)],
      { header: ['id', 'name'] },
    );
    expect(state).toEqual(ended([refused(2, 'conflict')], { updated: 1 }));
    expect(await storedDeal(decided.id)).toMatchObject({
      version: 53,
      data: { [NAME]: 'Far 1 at 50', [PROBABILITY]: 61 },
    });
    expect((await historyOf(decided.id)).at(-1)).toMatchObject({ version: 53, base_version: 2 });
  });

  it('IV-09 another field was changed since: merged, both values stand, based on the version', async () => {
    const decided = await deal('Merged 1');
    const now = await edit(decided, { [PROBABILITY]: 75 });
    const state = await imported([line([decided.id, 'Merged 1 by the file', 'won'], 1)]);
    expect(state).toEqual(ended([], { updated: 1 }));
    expect(await storedDeal(decided.id)).toMatchObject({
      version: now.version + 1,
      data: { [NAME]: 'Merged 1 by the file', [STAGE]: 'won', [PROBABILITY]: 75 },
    });
    expect((await historyOf(decided.id)).at(-1)).toEqual({
      version: now.version + 1,
      action: 'update',
      base_version: 1,
    });
  });

  it('IV-11 2147483648 is more than a version can be: out_of_range, nothing written', async () => {
    const decided = await deal('Range 1');
    const state = await imported([line([decided.id, 'Range 1 by the file', 'won'], 2_147_483_648)]);
    expect(state).toEqual(ended([refused(2, 'out_of_range', 'expectedVersion')]));
    expect(await storedDeal(decided.id)).toMatchObject({ version: 1, data: { [NAME]: 'Range 1' } });
  });

  it('IV-12 writeRow with a version and an unreadable id rejects with NotFoundError', async () => {
    const hidden = await deal('Direct 1');
    await whileUnreadable(async () => {
      const { store: records, type } = await importerNow();
      // An id that names nothing, and the id of a record the importer cannot read.
      for (const id of [newId(), hidden.id]) {
        const row = { id, values: { [NAME]: 'Direct 1 by the file', [STAGE]: 'lead' }, version: 1 };
        await expect(writeRow(records, type, 'upsert', row)).rejects.toBeInstanceOf(NotFoundError);
      }
    });
    expect(await liveDeals('Direct 1 by the file')).toBe(0);
    expect(await storedDeal(hidden.id)).toMatchObject({ version: 1, data: { [NAME]: 'Direct 1' } });
  });

  it('IV-12 writeRow with dry, a version and an unreadable id rejects with NotFoundError', async () => {
    const hidden = await deal('Direct 2');
    await whileUnreadable(async () => {
      const { store: records, type, dry } = await importerNow();
      for (const id of [newId(), hidden.id]) {
        const row = { id, values: { [NAME]: 'Direct 2 by the file', [STAGE]: 'lead' }, version: 1 };
        await expect(writeRow(records, type, 'upsert', row, { dry })).rejects.toBeInstanceOf(
          NotFoundError,
        );
      }
    });
  });

  it('IV-15 a line with a member nobody knows: invalid_row, nothing written or created', async () => {
    const decided = await deal('Member 1');
    await edit(decided, { [NAME]: 'Member 1 by the person' });
    const live = await liveDeals();
    const bare = line([decided.id, 'Member 1 by the file', 'won']);
    const members = [
      '"Version":1',
      '"version ":1',
      '"expectedVersion":1',
      '"version":1,"note":null',
    ];
    const lines = members.map((member) => `${bare.slice(0, -1)},${member}}`);
    // The same misspelt member on a line that would create.
    lines.push(`${line([newId(), 'Member 2 by the file', 'won']).slice(0, -1)},"Version":1}`);
    const state = await imported(lines);
    expect(state).toEqual(ended(lines.map((_, i) => refused(i + 2, 'invalid_row'))));
    expect(await storedDeal(decided.id)).toMatchObject({
      version: 2,
      data: { [NAME]: 'Member 1 by the person' },
    });
    expect(await liveDeals()).toBe(live);
  });

  it('IV-16 runs of one import at the same time write every row once, no false conflict', async () => {
    const rows = await Promise.all(Array.from({ length: 12 }, (_, i) => deal(`Twin ${i}`)));
    // The last one was changed since: refused, once.
    const last = rows.at(-1) as RecordRow;
    await edit(last, { [NAME]: 'Twin 11 by the person' });
    const id = await store(rows.map((r, i) => line([r.id, `Twin ${i} by the file`, 'won'], 1)));
    await Promise.all([run(id), run(id), run(id)]);
    // The runs did meet: more than one of them sent the same row to the store.
    expect(hooks.writes).toBeGreaterThan(11);
    expect(await stateOf(id)).toEqual(ended([refused(13, 'conflict')], { updated: 11 }));
    const now = await storedDeals(rows.map((r) => r.id));
    for (const [i, r] of rows.slice(0, -1).entries()) {
      expect(now.get(r.id)).toMatchObject({
        version: 2,
        data: { [NAME]: `Twin ${i} by the file` },
      });
      expect(await historyOf(r.id)).toHaveLength(2);
    }
    expect(now.get(last.id)).toMatchObject({
      version: 2,
      data: { [NAME]: 'Twin 11 by the person' },
    });
  });

  it('IV-13 a version on a line whose cells are all blank: invalid_row, never skipped', async () => {
    // Without a version the blank line is skipped (row 4), as before.
    const blank = ['', ' ', ''];
    const state = await imported([line(blank, 1), line(blank, 'null'), line(blank)]);
    expect(state).toEqual(ended([refused(2, 'invalid_row'), refused(3, 'invalid_row')]));
  });
});

describe('a version in an import with a match field', () => {
  // The field finds another record than the one the row was decided on, or none: its version says
  // nothing about that one. `CODE` is an indexed field, as a match field must be.
  const matching = { header: ['id', 'name', 'x_code'], match: CODE };
  const coded = (name: string, code: string) =>
    person.create(DEAL, { values: { [NAME]: name, [STAGE]: 'lead', [CODE]: code } });

  it('IV-14 invalid_row, nothing written, and a line without a version is still matched', async () => {
    const found = await coded('Match 1', 'IV14-1');
    const held = await coded('Match 2', 'IV14-2');
    const plain = await coded('Match 3', 'IV14-3');
    const state = await imported(
      [
        // The record of the match, at its present version; the same without an id.
        line([found.id, 'Match 1 by the file', 'IV14-1'], 1),
        line(['', 'Match 1 by the file', 'IV14-1'], 1),
        // One that already holds the row's values, one that names another record, one unknown.
        line([held.id, 'Match 2', 'IV14-2'], 1),
        line([held.id, 'Match 1 by the file', 'IV14-1'], 1),
        line(['', 'Match 4 by the file', 'IV14-4'], 1),
        line(['', 'Match 3 by the file', 'IV14-3']),
      ],
      matching,
    );
    expect(state).toEqual(
      ended(
        [2, 3, 4, 5, 6].map((row) => refused(row, 'invalid_row')),
        { updated: 1 },
      ),
    );
    const now = await storedDeals([found.id, held.id, plain.id]);
    expect(now.get(found.id)).toMatchObject({ version: 1, data: { [NAME]: 'Match 1' } });
    expect(now.get(held.id)).toMatchObject({ version: 1, data: { [NAME]: 'Match 2' } });
    expect(now.get(plain.id)).toMatchObject({
      version: 2,
      data: { [NAME]: 'Match 3 by the file' },
    });
    expect(await liveDeals('Match 4')).toBe(0);
  });

  it('IV-14 writeRow with a match and a version is refused before the lookup, dry too', async () => {
    const held = await coded('Match 5', 'IV14-5');
    const { store: records, type, dry } = await importerNow();
    const field = type.fields.find((f) => f.id === CODE);
    if (!field) throw new Error('the match field is missing');
    // The record holds the values already: judged after the lookup it would be `unchanged`.
    const values = { [NAME]: 'Match 5', [CODE]: 'IV14-5' };
    const lookups = vi.spyOn(records, 'list');
    for (const id of [held.id, undefined]) {
      for (const options of [{ match: field }, { match: field, dry }]) {
        const error = await writeRow(
          records,
          type,
          'upsert',
          { id, values, version: 1 },
          options,
        ).then(
          () => null,
          (e: unknown) => e,
        );
        expect(rowErrors(error, new Map())).toEqual([{ field: null, message: 'invalid_row' }]);
      }
    }
    expect(lookups).not.toHaveBeenCalled();
    expect(await writeRow(records, type, 'upsert', { id: held.id, values }, { match: field })).toBe(
      'unchanged',
    );
    expect(await storedDeal(held.id)).toMatchObject({ version: 1 });
  });
});

// ---------- the KPI "No lost edit" ----------

const KPI_CASES = 500;
const KPI_SEED = 20_261_222;
/** The errors an import keeps are the first 100, so with 100 lines every outcome is readable. */
const KPI_LINES = 100;
const KINDS = ['same', 'other', 'both', 'deleted', 'nothing'] as const;
type Kind = (typeof KINDS)[number];
/** The fields of a KPI deal: the lines carry the first two, never the stage. */
interface Fields {
  name: string;
  probability: number;
  stage: string;
}
/** One save of the person: only the fields it changes. */
type Save = Partial<Fields>;

interface Scenario {
  kind: Kind;
  first: Fields;
  /** The person's saves before the row is decided on. */
  before: Save[];
  /** What the line carries: a changed value, or the value of the version it was decided on. */
  line: Pick<Fields, 'name' | 'probability'>;
  /** The person's saves between the decision and the write; then the delete, for `deleted`. */
  between: Save[];
}

/** A seeded generator of numbers in [0, 1) (a linear congruential one, modulo 2^32). */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
}

/** Case `n`: every new value is one no other save of the case wrote, unless it is said here. */
function scenarioOf(rand: () => number, n: number): Scenario {
  const chance = (p: number) => rand() < p;
  const pick = <T>(from: readonly T[]): T => from[Math.floor(rand() * from.length)] as T;
  let step = 0;
  const fresh = (field: keyof Fields, now: Fields): Save => {
    step += 1;
    if (field === 'name') return { name: `Kpi ${n} save ${step}` };
    if (field === 'probability') return { probability: 1000 + step };
    return { stage: pick(['lead', 'qualified', 'proposal', 'won'].filter((s) => s !== now.stage)) };
  };

  const kind = pick(KINDS);
  const first: Fields = { name: `Kpi ${n}`, probability: 10, stage: 'lead' };
  let now = first;
  const save = (into: Save[], values: Save) => {
    into.push(values);
    now = { ...now, ...values };
  };
  const before: Save[] = [];
  if (chance(0.25)) save(before, fresh(pick(['name', 'probability', 'stage'] as const), now));

  // The line changes one carried field or both; the other keeps the value it was decided on.
  const decided = now;
  const changes = pick([['name'], ['probability'], ['name', 'probability']] as const);
  const line = { name: decided.name, probability: decided.probability };
  for (const field of changes) Object.assign(line, fresh(field, decided));

  const between: Save[] = [];
  const carried = pick(['name', 'probability'] as const);
  if (kind === 'same' || kind === 'both') {
    // Now and then the person typed exactly what the line says, or took their own edit back.
    if (chance(0.1) && line[carried] !== now[carried]) save(between, { [carried]: line[carried] });
    else save(between, fresh(carried, now));
    if (chance(0.2) && now[carried] !== decided[carried]) {
      save(between, { [carried]: decided[carried] });
    }
  }
  if (kind === 'both') {
    // In a save of its own, or in the one that changed the carried field.
    const other = fresh('stage', now);
    if (chance(0.5)) save(between, other);
    else save(between, { ...between.pop(), ...other });
  }
  if (kind === 'other') save(between, fresh('stage', now));
  if (kind === 'deleted' && chance(0.3)) save(between, fresh(carried, now));
  return { kind, first, before, line, between };
}

interface Expected {
  outcome: 'updated' | 'conflict' | 'not_found';
  /** The fields the person changed after the decision, with the value they left. */
  edits: Save;
  /** The stored values once the job ran. */
  values: Fields;
}
/** What must come of a case, told from its script alone. */
function oracle(s: Scenario): Expected {
  const now: Fields = Object.assign({}, s.first, ...s.before, ...s.between);
  const touched = new Set(s.between.flatMap((save) => Object.keys(save)));
  const edits = Object.fromEntries(Object.entries(now).filter(([field]) => touched.has(field)));
  if (s.kind === 'deleted') return { outcome: 'not_found', edits, values: now };
  // A field the person changed since is taken over only where the line says what is stored anyway.
  const clash = (['name', 'probability'] as const).some(
    (field) => touched.has(field) && s.line[field] !== now[field],
  );
  if (clash) return { outcome: 'conflict', edits, values: now };
  return { outcome: 'updated', edits, values: { ...now, ...s.line } };
}

const FIELD_IDS = { name: NAME, probability: PROBABILITY, stage: STAGE } as const;
const asValues = (save: Save): Values =>
  Object.fromEntries(
    Object.entries(save).map(([field, value]) => [FIELD_IDS[field as keyof Fields], value]),
  );

/** Runs `fn` on every item, four at a time (the places a tenant has at the database). */
async function fourAtATime<T, R>(items: readonly T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  const work = async () => {
    while (next < items.length) {
      const at = next;
      next += 1;
      out[at] = await fn(items[at] as T);
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  return out;
}

describe('the KPI "No lost edit"', () => {
  it('IV-10 of 500 seeded cases between decision and write no edit is lost and no record created', async () => {
    const rand = seeded(KPI_SEED);
    const cases = Array.from({ length: KPI_CASES }, (_, n) => scenarioOf(rand, n));
    const expected = cases.map(oracle);

    // The records, as they are when their rows are decided on; then what the person does.
    const decided = await fourAtATime(cases, async (s) => {
      let row = await person.create(DEAL, { values: asValues(s.first) });
      for (const save of s.before) row = await edit(row, asValues(save));
      return row;
    });
    const importIds: string[] = [];
    for (let from = 0; from < KPI_CASES; from += KPI_LINES) {
      const lines = decided.slice(from, from + KPI_LINES).map((row, i) => {
        const { name, probability } = (cases[from + i] as Scenario).line;
        return line([row.id, name, String(probability)], row.version);
      });
      importIds.push(await store(lines, { header: ['id', 'name', 'probability'] }));
    }
    await fourAtATime([...cases.entries()], async ([n, s]) => {
      let row = decided[n] as RecordRow;
      for (const save of s.between) row = await edit(row, asValues(save));
      if (s.kind === 'deleted') await person.remove(DEAL, row.id, { expectedVersion: row.version });
    });
    const ids = decided.map((row) => row.id);
    const before = await storedDeals(ids);
    const liveBefore = await liveDeals();

    const states: State[] = [];
    for (const importId of importIds) {
      await run(importId);
      states.push(await stateOf(importId));
    }

    const after = await storedDeals(ids);
    const created = (await liveDeals()) - liveBefore;
    // An edit is lost when a field the person changed after the decision holds another value.
    let lost = 0;
    const wrong: unknown[] = [];
    for (const [n, want] of expected.entries()) {
      const id = ids[n] as string;
      const [was, is] = [before.get(id), after.get(id)];
      const data = is?.data ?? {};
      for (const [field, value] of Object.entries(want.edits)) {
        if (data[FIELD_IDS[field as keyof Fields]] !== value) lost += 1;
      }
      const state = states[Math.floor(n / KPI_LINES)] as State;
      const errors = state.errors.filter((e) => e.row === (n % KPI_LINES) + 2);
      const got = {
        outcome: errors.length === 0 ? 'updated' : errors.map((e) => e.message).join(),
        name: data[NAME],
        probability: data[PROBABILITY],
        stage: data[STAGE],
        written: Number(is?.version) - Number(was?.version),
        deleted: is?.deleted,
      };
      const wanted = {
        outcome: want.outcome,
        ...want.values,
        written: want.outcome === 'updated' ? 1 : 0,
        deleted: want.outcome === 'not_found',
      };
      if (
        JSON.stringify(Object.entries(got).sort()) !== JSON.stringify(Object.entries(wanted).sort())
      )
        wrong.push({ n, kind: cases[n]?.kind, got, wanted });
    }
    console.log(
      `KLOST: ${expected.length} cases, seed ${KPI_SEED}, ${lost} edits lost, ${created} records created`,
    );

    // The generator reached every kind and every outcome often enough to mean something.
    for (const kind of KINDS) {
      expect(cases.filter((s) => s.kind === kind).length, kind).toBeGreaterThan(60);
    }
    const outcomes = (o: Expected['outcome']) => expected.filter((e) => e.outcome === o).length;
    expect(
      Math.min(...(['updated', 'conflict', 'not_found'] as const).map(outcomes)),
    ).toBeGreaterThan(60);
    expect({ cases: ids.length, lost, created }).toEqual({ cases: 500, lost: 0, created: 0 });
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(states.map((s) => s.status)).toEqual(importIds.map(() => 'done'));
    expect(states.reduce((sum, s) => sum + s.updated, 0)).toBe(outcomes('updated'));
    expect(states.reduce((sum, s) => sum + s.created, 0)).toBe(0);
  }, 120_000);
});

describe('what must not change', () => {
  it('IVC-01 without a version: updates over a change made since, creates for an unknown id', async () => {
    const known = await deal('Plain 1');
    const now = await edit(known, { [NAME]: 'Plain 1 by the person' });
    const unknown = newId();
    const state = await imported([
      line([known.id, 'Plain 1 by the file', 'won']),
      line([unknown, 'Plain 2 by the file', 'lead']),
    ]);
    expect(state).toEqual(ended([], { created: 1, updated: 1 }));
    expect(await storedDeal(known.id)).toMatchObject({
      version: now.version + 1,
      data: { [NAME]: 'Plain 1 by the file', [STAGE]: 'won' },
    });
    expect((await historyOf(known.id)).at(-1)).toMatchObject({ base_version: null });
    expect(await storedDeal(unknown)).toMatchObject({ version: 1, deleted: false });
  });

  it('IVC-02 the present version of the record: updated once', async () => {
    const now = await edit(await deal('Present 1'), { [PROBABILITY]: 40 });
    const state = await imported([line([now.id, 'Present 1 by the file', 'won'], now.version)]);
    expect(state).toEqual(ended([], { updated: 1 }));
    expect(hooks.writes).toBe(1);
    expect(await storedDeal(now.id)).toMatchObject({
      version: now.version + 1,
      data: { [NAME]: 'Present 1 by the file', [STAGE]: 'won', [PROBABILITY]: 40 },
    });
    expect((await historyOf(now.id)).at(-1)).toMatchObject({ base_version: null });
  });

  /** Makes the run crash after its `n`th write, before the progress commit. */
  const crashAfter = (n: number) => {
    hooks.afterWrite = (writes) => {
      if (writes === n) throw new Error('injected crash');
    };
  };

  it('IVC-03 a crash before the progress commit: the next run writes nothing again, counts once', async () => {
    const rows = [await deal('Crash 1'), await deal('Crash 2'), await deal('Crash 3')];
    const id = await store(rows.map((r, i) => line([r.id, `Crash ${i} by the file`, 'won'], 1)));
    // Two of three rows written, then all three: the last run finds every row written.
    crashAfter(2);
    await expect(run(id)).rejects.toThrow('injected crash');
    crashAfter(3);
    await expect(run(id)).rejects.toThrow('injected crash');
    expect(await stateOf(id)).toMatchObject({ status: 'running', updated: 0 });
    hooks.afterWrite = null;
    await run(id);
    expect(hooks.writes).toBe(3);
    expect(await stateOf(id)).toEqual(ended([], { updated: 3 }));
    const after = await storedDeals(rows.map((r) => r.id));
    expect([...after.values()].map((r) => r.version)).toEqual([2, 2, 2]);
  });

  it('IVC-04 the same crash, the record deleted before the next run: counted as written', async () => {
    const row = await deal('Crashdel 1');
    const id = await store([line([row.id, 'Crashdel 1 by the file', 'won'], 1)]);
    crashAfter(1);
    await expect(run(id)).rejects.toThrow('injected crash');
    await person.remove(DEAL, row.id, { expectedVersion: 2 });
    const before = await storedDeal(row.id);
    await run(id);
    expect(hooks.writes).toBe(1);
    expect(await stateOf(id)).toEqual(ended([], { updated: 1 }));
    expect(before?.deleted).toBe(true);
    expect(await storedDeal(row.id)).toEqual(before);
  });

  it('IVC-04 the same crash, the record unreadable before the next run: counted as written', async () => {
    const row = await deal('Crashhid 1');
    const id = await store([line([row.id, 'Crashhid 1 by the file', 'won'], 1)]);
    crashAfter(1);
    await expect(run(id)).rejects.toThrow('injected crash');
    await whileUnreadable(() => run(id));
    expect(hooks.writes).toBe(1);
    expect(await stateOf(id)).toEqual(ended([], { updated: 1 }));
    expect(await storedDeal(row.id)).toMatchObject({ version: 2, deleted: false });
  });

  it('IVC-05 one command id twice with the same old version: no second write, no conflict', async () => {
    const decided = await deal('Twice 1');
    await edit(decided, { [PROBABILITY]: 30 });
    const command = newId();
    const row = { id: decided.id, values: { [NAME]: 'Twice 1 by the file' }, version: 1 };
    const write = async () => {
      const { store: records, type } = await importerNow();
      return writeCommandRow(records, type, 'upsert', row, command, claimed);
    };
    expect(await write()).toBe('updated');
    const once = await storedDeal(decided.id);
    expect(once).toMatchObject({ version: 3, data: { [NAME]: 'Twice 1 by the file' } });
    expect(await write()).toBe('updated');
    expect(await storedDeal(decided.id)).toEqual(once);
    // Changed since in the same field: still the replay of a write that was carried out.
    const { version } = await person.update(DEAL, decided.id, {
      expectedVersion: 3,
      values: { [NAME]: 'Twice 1 by the person' },
    });
    expect(await write()).toBe('updated');
    expect(await whileUnreadable(write)).toBe('written');
    expect(await storedDeal(decided.id)).toMatchObject({
      version,
      data: { [NAME]: 'Twice 1 by the person' },
    });
    await person.remove(DEAL, decided.id, { expectedVersion: version });
    const removed = await storedDeal(decided.id);
    expect(await write()).toBe('written');
    expect(await storedDeal(decided.id)).toEqual(removed);
  });

  it('IVC-06 records.importStart stores lines with exactly commandId and cells', async () => {
    const app = testApp({ usage: async () => {} });
    const id = newId();
    const res = await answer<{ importId: string }>(
      app.as(ws.mover.session, ws.host).call('records.importStart', {
        typeId: DEAL,
        mode: 'upsert',
        csv: `id,name,stage\r\n${id},Started 1,lead\r\n,Started 2,lead\r\n`,
        version: 1,
      }),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const [chunk] = await onTenant((q) =>
      q('select lines from tenant.import_chunks where tenant_id = $1::uuid and import_id = $2', [
        ws.tenantId,
        res.data.importId,
      ]),
    );
    const lines = chunk?.lines as Record<string, unknown>[];
    expect(lines.map((l) => Object.keys(l).sort())).toEqual([
      ['cells', 'commandId'],
      ['cells', 'commandId'],
    ]);
    expect(lines.map((l) => l.cells)).toEqual([
      [id, 'Started 1', 'lead'],
      ['', 'Started 2', 'lead'],
    ]);
  });

  it('IVC-08 records.importCsv takes no version, from a column or beside the file', async () => {
    const decided = await deal('Direct csv 1');
    await edit(decided, { [NAME]: 'Direct csv 1 by the person' });
    const app = testApp();
    const send = async (csv: string, more: Record<string, unknown> = {}) =>
      answer<{ created: number; updated: number; errors: State['errors'] }>(
        app.as(ws.mover.session, ws.host).call('records.importCsv', {
          typeId: DEAL,
          mode: 'upsert',
          dryRun: false,
          csv,
          ...more,
        }),
      );
    const column = await send(`id,name,stage,version\n${decided.id},Direct csv file,won,1\n`);
    expect(column.data.errors).toEqual([{ row: 1, field: 'version', message: 'unknown_column' }]);
    expect(await storedDeal(decided.id)).toMatchObject({ version: 2 });
    // The old version beside the file is not used: the row is written at the present one.
    const beside = await send(`id,name,stage\n${decided.id},Direct csv file,won\n`, { version: 1 });
    expect(beside.data).toMatchObject({ created: 0, updated: 1, errors: [] });
    expect(await storedDeal(decided.id)).toMatchObject({
      version: 3,
      data: { [NAME]: 'Direct csv file' },
    });
    expect((await historyOf(decided.id)).at(-1)).toMatchObject({ version: 3, base_version: null });
  });

  it('IVC-07 an id cell that is no UUID: invalid_id with and without a version', async () => {
    const cells = ['no-uuid', 'Badid 1', 'lead'];
    const state = await imported([line(cells, 1), line(cells)]);
    expect(state).toEqual(ended([refused(2, 'invalid_id', 'id'), refused(3, 'invalid_id', 'id')]));
    expect(await liveDeals('Badid ')).toBe(0);
  });
});

// The attacks of the independent review (step TIMPDWS04), as cases of the ids above.
describe('attacks on a line with a version', () => {
  it('IV-04 1.0 and 1e2 are whole numbers: judged as versions 1 and 100', async () => {
    const [one, hundred] = [await deal('Form 1'), await deal('Form 2')];
    const state = await imported([
      line([one.id, 'Form 1 by the file', 'won'], '1.0'),
      line([hundred.id, 'Form 2 by the file', 'won'], '1e2'),
    ]);
    expect(state).toEqual(ended([refused(3, 'conflict')], { updated: 1 }));
    expect(await storedDeal(one.id)).toMatchObject({ data: { [NAME]: 'Form 1 by the file' } });
    expect(await storedDeal(hundred.id)).toMatchObject({ version: 1, data: { [NAME]: 'Form 2' } });
  });

  it('IV-04 a good version beside bad cells or a bad command id: invalid_row', async () => {
    const row = await deal('Beside 1');
    const cells = [row.id, 'Beside 1 by the file', 'won'];
    const state = await imported([
      JSON.stringify({ commandId: newId(), cells: [row.id, 7, 'won'], version: 1 }),
      JSON.stringify({ commandId: newId(), cells: null, version: 1 }),
      JSON.stringify({ commandId: 'no-uuid', cells, version: 1 }),
      JSON.stringify({ cells, version: 1 }),
    ]);
    expect(state).toEqual(ended([2, 3, 4, 5].map((n) => refused(n, 'invalid_row'))));
    expect(await storedDeal(row.id)).toMatchObject({ version: 1, data: { [NAME]: 'Beside 1' } });
  });

  it('IV-12 deleted or hidden between the read and the write: NotFoundError, nothing created', async () => {
    const deleted = await deal('Race 1');
    const live = await liveDeals();
    /** Writes the row on the importer's store; `between` happens right after its record was read. */
    const raced = async (id: string, between: () => Promise<unknown>) => {
      const { store: records, type } = await importerNow();
      const on = new Proxy(records, {
        get(target, prop, receiver) {
          if (prop !== 'get') return Reflect.get(target, prop, receiver);
          return async (typeId: string, recordId: string) => {
            const found = await target.get(typeId, recordId);
            expect(found).not.toBeNull();
            await between();
            return found;
          };
        },
      });
      const row = { id, values: { [NAME]: 'Race by the file' }, version: 1 };
      return writeCommandRow(on, type, 'upsert', row, newId(), claimed);
    };
    await expect(
      raced(deleted.id, () => person.remove(DEAL, deleted.id, { expectedVersion: 1 })),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await storedDeal(deleted.id)).toMatchObject({ version: 2, deleted: true });
    expect(await liveDeals()).toBe(live - 1);
    // The importer reads only their own deals, and this one gets another owner.
    await whileUnreadable(async () => {
      const { store: records } = await importerNow();
      const own = await records.create(DEAL, { values: { [NAME]: 'Race 2', [STAGE]: 'lead' } });
      const reassign = () =>
        onTenant((q) =>
          q(
            `update ${testRecordTable()} set owner_id = $3::uuid
              where tenant_id = $1::uuid and id = $2::uuid`,
            [ws.tenantId, own.id, ws.members.admin.userId],
          ),
        );
      await expect(raced(own.id, reassign)).rejects.toBeInstanceOf(NotFoundError);
      expect(await storedDeal(own.id)).toMatchObject({ version: 1, data: { [NAME]: 'Race 2' } });
    });
    expect(await liveDeals('Race by the file')).toBe(0);
  });

  it('IV-11 an unreadable record answers every version alike: not_found, never out_of_range', async () => {
    const hidden = await deal('Alike 1');
    const versions = [1, 2, 2_147_483_648];
    const ids = versions.flatMap((version) => [hidden.id, newId()].map((id) => ({ id, version })));
    const state = await whileUnreadable(() =>
      imported(ids.map(({ id, version }) => line([id, 'Alike by the file', 'won'], version))),
    );
    expect(state).toEqual(ended(ids.map((_, i) => refused(i + 2, 'not_found'))));
    expect(await storedDeal(hidden.id)).toMatchObject({ version: 1, data: { [NAME]: 'Alike 1' } });
  });

  it('IV-03 the id of a record of another type: not_found, nothing created', async () => {
    const field = objectOf('field', 'name', COMPANY).id;
    const company = await person.create(COMPANY, { values: { [field]: 'Typed 1' } });
    const state = await imported([line([company.id, 'Typed 1 by the file', 'won'], 1)]);
    expect(state).toEqual(ended([refused(2, 'not_found')]));
    expect(await liveDeals('Typed ')).toBe(0);
    expect(await person.get(COMPANY, company.id)).toMatchObject({ version: 1 });
  });

  it('IVC-03 edited or deleted between two runs: the written row counts once, the refused is judged again', async () => {
    const [clash, written, last] = [
      await deal('Between 1'),
      await deal('Between 2'),
      await deal('Between 3'),
    ];
    const newer = await edit(clash, { [NAME]: 'Between 1 by the person' });
    const id = await store(
      [clash, written, last].map((r, i) => line([r.id, `Between ${i} by the file`, 'won'], 1)),
    );
    // Row 2 is refused, row 3 written, then the run crashes: no error of it is kept.
    hooks.afterWrite = () => {
      throw new Error('injected crash');
    };
    await expect(run(id)).rejects.toThrow('injected crash');
    hooks.afterWrite = null;
    await person.remove(DEAL, clash.id, { expectedVersion: newer.version });
    const now = await person.get(DEAL, written.id);
    await edit(now as RecordRow, { [NAME]: 'Between 2 by the person' });
    await run(id);
    expect(await stateOf(id)).toEqual(ended([refused(2, 'not_found')], { updated: 2 }));
    expect(hooks.writes).toBe(2);
    expect(await storedDeal(written.id)).toMatchObject({
      version: 3,
      data: { [NAME]: 'Between 2 by the person' },
    });
    expect(await storedDeal(last.id)).toMatchObject({ version: 2 });
  });

  it('IVC-02 a hidden field: refused in the header alike, and its edits show in no answer', async () => {
    const decided = await deal('Masked 1');
    const priced = await edit(decided, { [AMOUNT]: { amount: 4200, currency: 'EUR' } });
    await importerRole(LIMITED_ROLE);
    try {
      const header = ['id', 'name', 'amount', 'amount_currency'];
      const cells = [decided.id, 'Masked 1 by the file', '1', 'EUR'];
      const without = await imported([line(cells)], { header });
      expect(without).toMatchObject({ status: 'failed', updated: 0 });
      expect(await imported([line(cells, 1)], { header })).toEqual(without);
      expect(await storedDeal(decided.id)).toMatchObject({ version: priced.version });
      const merged = await imported([line([decided.id, 'Masked 1 by the file', 'won'], 1)]);
      expect(merged).toEqual(ended([], { updated: 1 }));
    } finally {
      await importerRole(ROLE_IDS.admin);
    }
    expect(await storedDeal(decided.id)).toMatchObject({
      version: priced.version + 1,
      data: { [NAME]: 'Masked 1 by the file', [AMOUNT]: { amount: 4200, currency: 'EUR' } },
    });
  });
});
