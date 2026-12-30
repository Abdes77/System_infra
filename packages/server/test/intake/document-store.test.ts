// The two tables of a document (TIMPUS01a; docs/design/part-40-documents.md section 3 as changed by
// autobuild/CORRECTIONS.md 7 and 12): what a reading stores comes back as it was, nothing is written
// for a document that is gone or of another project, and all of it goes with its source. The sweep and
// `markStagingStale` are in `sweep.test.ts`, the restore in server-admin's `restore/intake.test.ts`.
import { getTenantDb, type TenantDb, type TenantWriteTx, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { DocLine, DocNotice, FoundTable } from '@erp/intake-docs';
import { NotFoundError } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as ObjectStoreModule from '../../src/adapters/object-store.ts';
import { scanSource } from '../../src/intake/collect.ts';
import {
  addPart,
  beginDocument,
  type Confirmed,
  confirmDocument,
  type DocumentAt,
  type DocumentPart,
  deleteDocuments,
  documentOf,
  documentWithParts,
  emptyLines,
  OBJECTS_MAX,
  PART_LINES,
  partsOf,
  RESUME_MAX_BYTES,
  type ReadResultOutcome,
  saveDocument,
  saveDocumentState,
} from '../../src/intake/document-store.ts';
import { type Estimate, type ExtractState, LIMITS } from '../../src/intake/documents/types.ts';
import { createProject } from '../../src/intake/store.ts';
import { addSource, removeSource } from '../../src/intake/uploads.ts';
import { contextOf } from '../files/jobs-support.ts';
import { bytesOf, useLocalStore } from '../files/support.ts';
import type { Workspace } from '../procedures/support.ts';
import { inChange, intakeWorkspace, sql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** What the store does instead of taking the bytes. */
const store = vi.hoisted(() => ({ write: null as null | (() => Promise<void>) }));
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ObjectStoreModule>();
  return {
    ...real,
    objectStore: () => {
      const local = real.objectStore();
      if (!local) return local;
      const write: typeof local.write = (file) => (store.write ? store.write() : local.write(file));
      return { ...local, write };
    },
  };
});

let ws: Workspace;
let db: TenantDb;
beforeAll(async () => {
  useLocalStore();
  ws = await intakeWorkspace();
  db = getTenantDb(ws.tenantId);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set limits = '{"intake.projects": 1000}'
        where tenant_id = $1::uuid`,
      [ws.tenantId],
    ),
  );
}, 120_000);

const actor = () => ({
  userId: ws.members.admin.userId,
  staffId: null,
  requestId: 'document-test',
});
const project = () =>
  createProject(db, actor(), {
    userId: ws.members.admin.userId,
    name: 'Old system',
    limits: { 'intake.projects': 1000 },
  });
const SHA = 'c'.repeat(64);
const write = <T>(fn: (tx: TenantWriteTx) => Promise<T>): Promise<T> => inChange(ws, fn);

async function source(projectId: string): Promise<DocumentAt> {
  const bytes = bytesOf('Id,Name\n1,Ada\n');
  const { sourceId } = await addSource(db, actor(), {
    projectId,
    name: 'a.csv',
    bytes,
    limits: {},
  });
  return { projectId, sourceId };
}
/** A document of a source of its own, begun. */
async function begun(projectId?: string): Promise<DocumentAt> {
  const at = await source(projectId ?? (await project()));
  await write((tx) => beginDocument(tx, { ...at, sha256: SHA, format: 'pdf' }));
  return at;
}
const read = (at: DocumentAt) => db.read((tx) => documentWithParts(tx, at));
const line = (no: number, text = `line ${no}`): DocLine => ({
  line: no,
  page: 1,
  text,
  role: 'text',
});
const part = (...lines: DocLine[]): DocumentPart => ({ pages: [], lines, tables: [], notices: [] });
/** How many rows each table holds for the source. */
async function rowsOf({ sourceId }: DocumentAt): Promise<number[]> {
  const [n] = await sql<{ documents: number; parts: number }>(
    ws,
    `select (select count(*)::int from tenant.intake_documents
              where tenant_id = $1::uuid and source_id = $2::uuid) as documents,
            (select count(*)::int from tenant.intake_document_parts
              where tenant_id = $1::uuid and source_id = $2::uuid) as parts`,
    [sourceId],
  );
  return [Number(n?.documents), Number(n?.parts)];
}
const issuesOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'saved',
    (error) => (error instanceof ValidationError ? error.issues : error),
  );

const STATE: ExtractState = {
  v: 1,
  tables: [{ id: 't1', name: 'People', columns: ['Name'] }],
  layout: 'list',
  turns: { 1: 0 },
  openingTries: 1,
  done: ['l1-9'],
  open: [],
  unread: [],
  budget: 100,
  tokens: 10,
  turnsUsed: 1,
  rows: 1,
  pagesCounted: [1],
  notices: { row_shape: 1 },
};

describe('the parts of what a reader gave', () => {
  const table: FoundTable = {
    number: 1,
    continues: true,
    table: { name: 'Offer', columns: ['Item', 'Price'], rows: [['Roof', '12.50']] },
    places: [[{ page: 2 }, null]],
    page: 2,
  };
  const pages = [{ page: 1, kind: 'text' as const, width: 595, height: 842 }];

  it('hold the heads of the tables without rows, and the notices without the words of the reader', () => {
    const notices: DocNotice[] = [
      { code: 'hidden_text', page: 1, count: 3, detail: 'secret words' },
      { code: 'bodies_differ', detail: 'secret words' },
    ];
    expect(partsOf({ pages, lines: [line(1)], tables: [table], notices })).toEqual([
      {
        pages,
        lines: [line(1)],
        tables: [{ number: 1, name: 'Offer', columns: ['Item', 'Price'], page: 2 }],
        notices: [{ code: 'hidden_text', page: 1, count: 3 }, { code: 'bodies_differ' }],
      },
    ]);
  });

  it('are as many as the lines need, at least one, and no line is lost or moved', () => {
    const lines = Array.from({ length: 2 * PART_LINES + 1 }, (_, i) => line(i + 1, ''));
    const sizes = (n: number) => {
      const parts = partsOf({ pages, lines: lines.slice(0, n), tables: [table], notices: [] });
      expect(parts.flatMap((p) => p.lines)).toEqual(lines.slice(0, n));
      expect(parts.map((p) => [p.pages.length, p.tables.length])).toEqual(
        parts.map((_, i) => (i === 0 ? [1, 1] : [0, 0])),
      );
      return parts.map((p) => p.lines.length);
    };
    expect(sizes(0)).toEqual([0]);
    expect(sizes(PART_LINES)).toEqual([PART_LINES]);
    expect(sizes(PART_LINES + 1)).toEqual([PART_LINES, 1]);
    expect(sizes(2 * PART_LINES + 1)).toEqual([PART_LINES, PART_LINES, 1]);
  });
});

describe('a document', () => {
  it('begins at its first part, and comes back with its parts in order', async () => {
    const at = await begun();
    const start = await read(at);
    expect(start).toEqual({
      document: {
        ...at,
        sha256: SHA,
        format: 'pdf',
        resume: null,
        position: { part: 1, table: 0, row: 0 },
        objects: {},
        estimate: null,
        confirmation: null,
        state: null,
        stateNo: 0,
        outcome: null,
        createdAt: expect.any(Date),
      },
      parts: [],
    });
    expect(Date.now() - Number(start?.document.createdAt)).toBeLessThan(60_000);
    const numbers = Array.from({ length: 11 }, (_, i) => i + 1);
    // Written in any order, 10 and 11 after 2 all the same.
    for (const no of [...numbers].reverse())
      await write((tx) => addPart(tx, at, no, part(line(no))));
    const all = await read(at);
    expect(all?.parts.map((p) => p.lines[0]?.line)).toEqual(numbers);
    expect(await db.read((tx) => documentOf(tx, at))).toEqual(all?.document);
  });

  it('takes a part once, whole', async () => {
    const at = await begun();
    const whole: DocumentPart = {
      pages: [{ page: 1, kind: 'picture', width: 1, height: 2 }],
      lines: [{ ...line(1), box: { x0: 0.1, y0: 0, x1: 1, y1: 0.25 }, maybeHidden: true }],
      tables: [{ number: 1, name: 'Offer', columns: ['Item'], page: 1 }],
      notices: [{ code: 'hidden_text', page: 1, count: 3 }],
    };
    await write((tx) => addPart(tx, at, 1, whole));
    await expect(write((tx) => addPart(tx, at, 1, part()))).rejects.toMatchObject({
      code: '23505',
    });
    expect((await read(at))?.parts).toEqual([whole]);
  });

  it('keeps every character in its place, also what a `jsonb` does not take', async () => {
    const at = await begun();
    const texts = ['a\0b', '\ud800x', 'x\udc00', '😀', '\\u0000 \\ud800 \\', '"\u0001\n"', '\\\0'];
    await write((tx) => addPart(tx, at, 1, part(...texts.map((text, i) => line(i + 1, text)))));
    const stored = (await read(at))?.parts[0]?.lines.map(({ text }) => text);
    expect(stored).toEqual([
      ...['a\ufffdb', '\ufffdx', 'x\ufffd', '😀', '\\u0000 \\ud800 \\', '"\u0001\n"', '\\\ufffd'],
    ]);
    expect(stored?.map((text) => text.length)).toEqual(texts.map((text) => text.length));
  });

  it('changes in what is given only; at its end neither `resume` nor `position` is left', async () => {
    const at = await begun();
    const resume = { v: 1 as const, page: 26 };
    const objects = { f1: { objectNo: 3, columns: ['Name'] } };
    const estimate = { pages: [1], turns: 2 } as Estimate;
    await write((tx) => saveDocument(tx, at, { resume, objects, estimate }));
    const position = { part: 2, table: 1, row: 500 };
    await write((tx) => saveDocument(tx, at, { position }));
    await write((tx) => saveDocument(tx, at, {}));
    const now = { resume, position, objects, estimate };
    expect((await read(at))?.document).toMatchObject(now);
    await write((tx) => saveDocument(tx, at, { resume: null, position: null }));
    expect((await read(at))?.document).toMatchObject({ ...now, resume: null, position: null });
  });

  it('keeps of the outcome numbers and codes, never the words of the reader', async () => {
    const at = await begun();
    const outcome: ReadResultOutcome = {
      unread: [{ kind: 'lines', page: 2, from: 3, to: 9 }],
      unused: [4],
      hidden: {
        pages: [{ page: 1, lines: 2, characters: 30, unsure: 1, detail: 'secret words' }],
        bodiesDiffer: true,
      },
      notices: { lines_unused: 1 },
    };
    await write((tx) => saveDocument(tx, at, { outcome }));
    expect((await read(at))?.document.outcome).toEqual({
      ...outcome,
      hidden: {
        pages: [{ page: 1, lines: 2, characters: 30, unsure: 1 }],
        bodiesDiffer: true,
      },
    });
  });

  it('refuses a `resume`, a state and a list of tables past their limit, and takes the largest', async () => {
    const at = await begun();
    const resume = (bytes: number) => ({ v: 1 as const, x: 'x'.repeat(bytes - 14) });
    expect(JSON.stringify(resume(99))).toHaveLength(99);
    const objects = (n: number) =>
      Object.fromEntries(
        Array.from({ length: n }, (_, i) => [`t${i}`, { objectNo: i + 1, columns: ['a'] }]),
      );
    const save = (change: Parameters<typeof saveDocument>[2]) =>
      issuesOf(write((tx) => saveDocument(tx, at, change)));
    expect(await save({ resume: resume(RESUME_MAX_BYTES) })).toBe('saved');
    expect(await save({ resume: resume(RESUME_MAX_BYTES + 1) })).toEqual([
      { path: 'resume', code: 'too_large' },
    ]);
    expect(await save({ objects: objects(OBJECTS_MAX) })).toBe('saved');
    expect(await save({ objects: objects(OBJECTS_MAX + 1) })).toEqual([
      { path: 'objects', code: 'too_many' },
    ]);
    // Mostly digits, which the text of a `jsonb` makes longest.
    const state = (bytes: number): ExtractState => {
      const empty = JSON.stringify({ ...STATE, pagesCounted: [], done: [''] }).length;
      const digits = Math.floor((bytes - empty) / 2);
      const rest = bytes - empty - (2 * digits - 1);
      const pagesCounted = Array.from({ length: digits }, () => 1);
      return { ...STATE, pagesCounted, done: ['x'.repeat(rest)] };
    };
    expect(JSON.stringify(state(LIMITS.stateBytes))).toHaveLength(LIMITS.stateBytes);
    const saveState = (bytes: number) =>
      issuesOf(write((tx) => saveDocumentState(tx, at, state(bytes), 0)));
    expect(await saveState(LIMITS.stateBytes + 1)).toEqual([{ path: 'state', code: 'too_large' }]);
    expect(await saveState(LIMITS.stateBytes)).toBe('saved');
    expect((await read(at))?.document.stateNo).toBe(1);
  });

  it('counts its states: the one that comes second to the same number is not stored', async () => {
    const at = await begun();
    const save = (rows: number, no: number) =>
      write((tx) => saveDocumentState(tx, at, { ...STATE, rows }, no));
    expect(await save(1, 0)).toBe(1);
    expect(await save(2, 1)).toBe(2);
    expect(await save(3, 1)).toBeNull();
    expect((await read(at))?.document).toMatchObject({ state: { ...STATE, rows: 2 }, stateNo: 2 });
    const both = await Promise.all([save(4, 2), save(5, 2)]);
    expect(both.filter((no) => no !== null)).toEqual([3]);
  });

  it('notes who agreed to what and when; a later confirmation takes its place', async () => {
    const at = await begun();
    const by = ws.members.admin.userId;
    const confirmed: Confirmed = {
      token: 'a',
      pages: [1, 2],
      setting: 'text',
      route: 'us',
      tokens: 900,
    };
    await write((tx) => confirmDocument(tx, at, newId(), { ...confirmed, token: 'before' }));
    await write((tx) => confirmDocument(tx, at, by, confirmed));
    const { confirmation } = (await read(at))?.document ?? {};
    expect(confirmation).toEqual({ ...confirmed, by, at: expect.any(Date) });
    expect(Math.abs(Date.now() - Number(confirmation?.at))).toBeLessThan(60_000);
  });

  it('can lose its lines alone', async () => {
    const [at, other] = [await begun(), await begun()];
    const rest: Omit<DocumentPart, 'lines'> = {
      pages: [{ page: 1, kind: 'text', width: 1, height: 1 }],
      tables: [{ number: 1, name: 'Offer', columns: ['Item'], page: 1 }],
      notices: [{ code: 'text_cut' }],
    };
    for (const one of [at, other]) {
      for (const no of [1, 2])
        await write((tx) => addPart(tx, one, no, { ...rest, lines: [line(no)] }));
    }
    await write((tx) => emptyLines(tx, at));
    expect((await read(at))?.parts).toEqual([1, 2].map(() => ({ ...rest, lines: [] })));
    expect((await read(other))?.parts.map((p) => p.lines)).toEqual([[line(1)], [line(2)]]);
  });

  it('begun again has nothing of the reading before', async () => {
    const at = await begun();
    await write((tx) => addPart(tx, at, 1, part(line(1))));
    await write((tx) => saveDocumentState(tx, at, STATE, 0));
    await write((tx) => beginDocument(tx, { ...at, sha256: 'd'.repeat(64), format: 'text' }));
    const now = await read(at);
    expect(now?.document).toMatchObject({ sha256: 'd'.repeat(64), format: 'text', stateNo: 0 });
    expect(now?.document.state).toBeNull();
    expect(now?.parts).toEqual([]);
  });
});

describe('a document that is gone, or of another project', () => {
  /** Every writer that needs a document, by its name. */
  const writers = (at: DocumentAt): Record<string, (tx: TenantWriteTx) => Promise<unknown>> => ({
    addPart: (tx) => addPart(tx, at, 9, part(line(1))),
    saveDocument: (tx) => saveDocument(tx, at, { resume: null }),
    saveDocumentState: (tx) => saveDocumentState(tx, at, STATE, 0),
    confirmDocument: (tx) =>
      confirmDocument(tx, at, newId(), {
        ...{ token: 'a', pages: [], setting: 'all', route: 'us', tokens: 1 },
      } as Confirmed),
  });

  it('is written by nobody and never made again: an erasure between two slices holds', async () => {
    const at = await begun();
    await write((tx) => addPart(tx, at, 1, part(line(1))));
    await write((tx) => deleteDocuments(tx, at));
    for (const [name, writer] of Object.entries(writers(at)))
      await expect(write(writer), name).rejects.toBeInstanceOf(NotFoundError);
    expect(await rowsOf(at)).toEqual([0, 0]);
    expect(await read(at)).toBeNull();
    expect(await db.read((tx) => documentOf(tx, at))).toBeNull();
  });

  it('is as unknown as none under the id of another project', async () => {
    const at = await begun();
    await write((tx) => addPart(tx, at, 1, part(line(1))));
    const before = await read(at);
    const wrong = { ...at, projectId: await project() };
    expect(await read(wrong)).toBeNull();
    expect(await db.read((tx) => documentOf(tx, wrong))).toBeNull();
    for (const [name, writer] of Object.entries(writers(wrong)))
      await expect(write(writer), name).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      write((tx) => beginDocument(tx, { ...wrong, sha256: SHA, format: 'pdf' })),
    ).rejects.toBeInstanceOf(NotFoundError);
    await write((tx) => emptyLines(tx, wrong));
    await write((tx) => deleteDocuments(tx, wrong));
    expect(await read(at)).toEqual(before);
  });

  it('of another workspace is neither read nor written nor deleted', async () => {
    const at = await begun();
    await write((tx) => addPart(tx, at, 1, part(line(1))));
    const before = await read(at);
    const other = await intakeWorkspace();
    expect(await getTenantDb(other.tenantId).read((tx) => documentWithParts(tx, at))).toBeNull();
    for (const [name, writer] of Object.entries(writers(at)))
      await expect(inChange(other, writer), name).rejects.toBeInstanceOf(NotFoundError);
    await inChange(other, (tx) => deleteDocuments(tx));
    expect(await read(at)).toEqual(before);
  });
});

describe('what was read of a document goes with its source', () => {
  /** Two documents of one project, each with a part. */
  async function two(): Promise<[DocumentAt, DocumentAt]> {
    const projectId = await project();
    const both: [DocumentAt, DocumentAt] = [await begun(projectId), await begun(projectId)];
    for (const at of both) await write((tx) => addPart(tx, at, 1, part(line(1))));
    return both;
  }

  it('when its person removes the file; the document beside it stays', async () => {
    const [at, other] = await two();
    await removeSource(db, actor(), ws.members.admin.userId, at.projectId, at.sourceId);
    expect([await rowsOf(at), await rowsOf(other)]).toEqual([
      [0, 0],
      [1, 1],
    ]);
  });

  it('when the source fails', async () => {
    const [at, other] = await two();
    const [file] = await sql<{ id: string }>(
      ws,
      `update tenant.file_objects f set status = 'failed' from tenant.intake_sources s
        where f.tenant_id = $1::uuid and s.tenant_id = $1::uuid and s.id = $2::uuid
          and f.id = s.file_id returning f.id::text as id`,
      [at.sourceId],
    );
    const failing = { id: at.sourceId, projectId: at.projectId, fileId: String(file?.id) };
    expect(await scanSource(contextOf('intake.collect', db, undefined), failing)).toEqual({
      state: 'failed',
      code: 'file_gone',
    });
    expect([await rowsOf(at), await rowsOf(other)]).toEqual([
      [0, 0],
      [1, 1],
    ]);
  });

  it('when a source that could not be finished is taken back', async () => {
    const projectId = await project();
    let at: DocumentAt | undefined;
    store.write = async () => {
      const [row] = await sql<{ id: string }>(
        ws,
        `select id::text as id from tenant.intake_sources
          where tenant_id = $1::uuid and project_id = $2::uuid`,
        [projectId],
      );
      const made = { projectId, sourceId: String(row?.id) };
      at = made;
      await write((tx) => beginDocument(tx, { ...made, sha256: SHA, format: 'text' }));
      await write((tx) => addPart(tx, made, 1, part(line(1))));
      expect(await rowsOf(made)).toEqual([1, 1]);
      throw new Error('the store is away');
    };
    try {
      await expect(source(projectId)).rejects.toThrow('the store is away');
    } finally {
      store.write = null;
    }
    expect(await rowsOf(at as DocumentAt)).toEqual([0, 0]);
  });
});
