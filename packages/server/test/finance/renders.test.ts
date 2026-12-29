// Stored files of posted documents (docs/design/part-15.md D10 and 4.4, step T15DS05):
// `storeDocumentFile`, `documentRenders` and `renderDownloadAllowed` against the database and the
// local object store. Every case makes its own tenant and documents.
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  commitChange,
  ForbiddenError,
  getTenantDb,
  TransactionTimeoutError,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import {
  type AccessPolicy,
  createRecordStore,
  type RecordStore,
  type RecordTypeDef,
  type TypePolicy,
} from '@erp/records';
import { sampleSchema } from '@erp/records/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { draftInvoice, newEntity, OK, postOutcome } from '../../../db/test/documents/support.ts';
import { type ObjectStore, objectStore } from '../../src/adapters/object-store.ts';
import {
  type DocumentRender,
  DocumentRenderConflict,
  DocumentStoreMissingError,
  documentRenders,
  renderDownloadAllowed,
  type StoreDocumentFileInput,
  storeDocumentFile,
} from '../../src/finance/renders.ts';
import { bytesOf, sha256Hex, useLocalStore } from '../files/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** Run around the write of the object and after the commit, for the cases of a failure there. */
const hook = vi.hoisted(() => ({
  beforeWrite: null as null | (() => Promise<void>),
  afterWrite: null as null | (() => Promise<void>),
  afterCommit: null as null | (() => void),
}));
vi.mock('@erp/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@erp/db')>();
  const commitChange: typeof actual.commitChange = async (db, change) => {
    const result = await actual.commitChange(db, change);
    hook.afterCommit?.();
    return result;
  };
  return { ...actual, commitChange };
});
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/adapters/object-store.ts')>();
  return {
    ...actual,
    objectStore: () => {
      const store = actual.objectStore();
      if (!store) return null;
      const wrapped: ObjectStore = {
        ...store,
        write: async (input) => {
          await hook.beforeWrite?.();
          await store.write(input);
          await hook.afterWrite?.();
        },
      };
      return wrapped;
    },
  };
});

const made: string[] = [];
afterEach(() => {
  hook.beforeWrite = null;
  hook.afterWrite = null;
  hook.afterCommit = null;
  vi.unstubAllEnvs();
});
afterAll(async () => {
  for (const id of made.splice(0)) await purgeTenant(id);
}, 120_000);

const actor = { userId: newId(), staffId: null, requestId: 'test.finance.renders' };

interface Doc {
  id: string;
  typeId: string;
}

async function tenant(): Promise<TestTenant> {
  const t = await createTestTenant();
  made.push(t.tenantId);
  return t;
}

/** An invoice of the tenant in `state`, put in as the migrator. */
async function invoice(
  t: TestTenant,
  state: 'draft' | 'posted' | 'reversed' = 'posted',
  id: string = newId(),
): Promise<Doc> {
  const typeId = newId();
  await inTenant(
    'migrator',
    t.target,
    t.tenantId,
    async (c) => {
      const entity = await newEntity(c, t.tenantId);
      await draftInvoice(c, t.tenantId, entity, { id, type_id: typeId });
      if (state === 'draft') return;
      expect(await postOutcome(c, id)).toBe(OK);
      if (state === 'reversed') {
        await c.query(`select set_config('erp.document_write', 'on', true)`);
        await c.query(`update tenant.rt_invoice set status = 'reversed' where id = $1::uuid`, [id]);
      }
    },
    true,
  );
  return { id, typeId };
}

const inputFor = (
  doc: Doc,
  over: Partial<StoreDocumentFileInput> = {},
): StoreDocumentFileInput => ({
  typeId: doc.typeId,
  documentId: doc.id,
  kind: 'pdf',
  contentType: 'application/pdf',
  fileName: 'F-2026-1 Example Buyer.pdf',
  bytes: bytesOf(`%PDF ${doc.id}`),
  usedFieldIds: [],
  ...over,
});

const store = (t: TestTenant, over: StoreDocumentFileInput) =>
  storeDocumentFile(getTenantDb(t.tenantId), actor, over);

/** The files of the local object store, without the facts files beside them. */
const objects = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => e.name);

/** What the database holds of a tenant's document files. */
const rows = (t: TestTenant) =>
  inTenant('admin', t.target, t.tenantId, async (c) => ({
    files: await c.query(
      `select id::text as id, kind, name, content_type as "contentType", size::int as size,
              sha256, status, uploaded_by as "uploadedBy", type_id::text as "typeId",
              record_id::text as "recordId", field_id as "fieldId"
         from tenant.file_objects where tenant_id = $1::uuid`,
      [t.tenantId],
    ),
    renders: await c.query(
      `select id::text as id from tenant.document_renders where tenant_id = $1::uuid`,
      [t.tenantId],
    ),
    audit: await c.query(
      `select action, object_kind as kind, object_id as id, detail
         from tenant.audit_log where action like 'finance.document.%'`,
    ),
    events: await c.query(`select topic, payload from tenant.outbox where topic like 'finance.%'`),
  }));

const NOTHING = { files: [], renders: [], audit: [], events: [] };

const failureOf = (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    () => 'no error',
    (e: unknown) => (e instanceof ValidationError ? e.issues : e),
  );

describe('storeDocumentFile', () => {
  it('renders store: the object, its file row, the render row, audit and event', async () => {
    const dir = useLocalStore();
    const t = await tenant();
    const doc = await invoice(t);
    const bytes = bytesOf('the bytes of the invoice');
    const used = [newId(), newId()];
    const issues = [{ code: 'BR-1' }];
    const render = await store(t, inputFor(doc, { bytes, usedFieldIds: used, issues, pdfa: true }));

    expect(render).toEqual({
      id: render.id,
      typeId: doc.typeId,
      documentId: doc.id,
      kind: 'pdf',
      fileId: render.fileId,
      contentType: 'application/pdf',
      bytes: bytes.byteLength,
      sha256: sha256Hex(bytes),
      pdfa: true,
      usedFieldIds: used,
      issues,
      renderedBy: actor.userId,
      createdAt: new Date(render.createdAt).toISOString(),
    });
    expect(await documentRenders(getTenantDb(t.tenantId), doc.id)).toEqual([render]);
    const stored = await objectStore()?.read({ tenantId: t.tenantId, fileId: render.fileId });
    expect(Buffer.from(stored as Uint8Array)).toEqual(Buffer.from(bytes));
    expect(objects(dir).length).toBeGreaterThan(0);
    const got = await rows(t);
    expect(got.files).toEqual([
      {
        id: render.fileId,
        kind: 'document',
        name: 'F-2026-1 Example Buyer.pdf',
        contentType: 'application/pdf',
        size: bytes.byteLength,
        sha256: sha256Hex(bytes),
        status: 'clean',
        uploadedBy: null,
        typeId: doc.typeId,
        recordId: doc.id,
        fieldId: null,
      },
    ]);
    expect(got.audit).toEqual([
      {
        action: 'finance.document.render',
        kind: 'document_render',
        id: render.id,
        detail: {
          typeId: doc.typeId,
          documentId: doc.id,
          kind: 'pdf',
          fileId: render.fileId,
          bytes: bytes.byteLength,
          sha256: sha256Hex(bytes),
        },
      },
    ]);
    expect(got.events).toEqual([
      {
        topic: 'finance.document.rendered',
        payload: { typeId: doc.typeId, documentId: doc.id, kind: 'pdf' },
      },
    ]);
  });

  it('renders once: a second file of a kind is refused, another kind is stored', async () => {
    const dir = useLocalStore();
    const t = await tenant();
    const doc = await invoice(t);
    const first = await store(t, inputFor(doc));
    const count = objects(dir).length;
    await expect(store(t, inputFor(doc, { bytes: bytesOf('other') }))).rejects.toMatchObject({
      code: 'CONFLICT',
      reason: 'already_rendered',
    });
    expect(objects(dir)).toHaveLength(count);
    expect((await rows(t)).renders).toHaveLength(1);

    const xml = await store(t, inputFor(doc, { kind: 'einvoice', contentType: 'application/xml' }));
    // By kind.
    expect(await documentRenders(getTenantDb(t.tenantId), doc.id)).toEqual([xml, first]);
  });

  it('renders once: two calls at once leave one row and one object', async () => {
    const dir = useLocalStore();
    const t = await tenant();
    const doc = await invoice(t);
    // The first write of a tenant adds its row in `hosting.tenants`, and until it commits every
    // other write of the tenant waits for it: made here, so both calls below are open at once.
    await commitChange(getTenantDb(t.tenantId), {
      actor,
      action: 'test.finance.renders',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => {},
      audit: () => ({}),
      events: () => [{ topic: 'test.renders', payload: {} }],
    });
    // Both calls have passed `validate` and written their object before either inserts a row.
    let arrived = 0;
    let open: () => void = () => {};
    const both = new Promise<void>((resolve) => {
      open = resolve;
    });
    hook.afterWrite = async () => {
      arrived += 1;
      if (arrived === 2) open();
      await both;
    };
    const settled = await Promise.allSettled([store(t, inputFor(doc)), store(t, inputFor(doc))]);
    expect(arrived).toBe(2);
    const won = settled.filter((s) => s.status === 'fulfilled');
    const lost = settled.filter((s) => s.status === 'rejected');
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    expect((lost[0] as PromiseRejectedResult).reason).toBeInstanceOf(DocumentRenderConflict);
    const render = (won[0] as PromiseFulfilledResult<DocumentRender>).value;
    const got = await rows(t);
    expect(got.renders).toEqual([{ id: render.id }]);
    expect(got.files).toHaveLength(1);
    expect(got.events).toHaveLength(1);
    const names = objects(dir).filter((n) => !n.includes('.'));
    expect(names).toEqual([render.fileId]);
  });

  it('renders failure: the object store fails and nothing is left', async () => {
    const dir = useLocalStore();
    const t = await tenant();
    const doc = await invoice(t);
    // The store fails after the bytes are there: they are removed again.
    hook.afterWrite = async () => {
      throw new Error('the store failed');
    };
    await expect(store(t, inputFor(doc))).rejects.toThrow('the store failed');
    expect(objects(dir)).toEqual([]);
    expect(await rows(t)).toEqual(NOTHING);
    // And when it cannot write at all.
    hook.afterWrite = null;
    const file = join(dir, 'a-file');
    writeFileSync(file, 'x');
    vi.stubEnv('FILES_DIR', file);
    await expect(store(t, inputFor(doc))).rejects.toThrow();
    expect(await rows(t)).toEqual(NOTHING);
  });

  it('renders failure: a refused insert leaves no row and no object', async () => {
    const dir = useLocalStore();
    const t = await tenant();
    const doc = await invoice(t);
    let written = 0;
    hook.afterWrite = async () => {
      written += 1;
    };
    // The render row's `rendered_by` takes no such value: the database refuses the insert.
    const broken = { ...actor, userId: 'no-uuid' };
    await expect(
      storeDocumentFile(getTenantDb(t.tenantId), broken, inputFor(doc)),
    ).rejects.toMatchObject({ code: '22P02' });
    expect(written).toBe(1);
    expect(objects(dir)).toEqual([]);
    expect(await rows(t)).toEqual(NOTHING);
  });

  it('renders failure: a failure after both rows leaves no row and no object', async () => {
    const dir = useLocalStore();
    const t = await tenant();
    const doc = await invoice(t);
    let written = 0;
    hook.afterWrite = async () => {
      written += 1;
    };
    // Only the audit row, written after `apply`, takes the staff id: the database refuses it.
    const broken = { ...actor, staffId: 'no-uuid' };
    await expect(
      storeDocumentFile(getTenantDb(t.tenantId), broken, inputFor(doc)),
    ).rejects.toMatchObject({ code: '22P02' });
    expect(written).toBe(1);
    expect(objects(dir)).toEqual([]);
    expect(await rows(t)).toEqual(NOTHING);
  });

  it('renders failure: a write that outlasts the time limit of the change leaves no object', async () => {
    const dir = useLocalStore();
    const t = await tenant();
    const doc = await invoice(t);
    let written = 0;
    hook.beforeWrite = () => new Promise((resolve) => setTimeout(resolve, 2_500));
    hook.afterWrite = async () => {
      written += 1;
    };
    vi.stubEnv('TENANT_TX_LIMIT_MS', '1000');
    await expect(store(t, inputFor(doc))).rejects.toBeInstanceOf(TransactionTimeoutError);
    await vi.waitFor(() => expect(written).toBe(1), 10_000);
    expect(objects(dir)).toEqual([]);
    vi.stubEnv('TENANT_TX_LIMIT_MS', '');
    expect(await rows(t)).toEqual(NOTHING);
  });

  it('renders failure: a lost answer to the commit keeps the file that was stored', async () => {
    useLocalStore();
    const t = await tenant();
    const doc = await invoice(t);
    hook.afterCommit = () => {
      throw new Error('the connection was lost');
    };
    await expect(store(t, inputFor(doc))).rejects.toThrow('the connection was lost');
    hook.afterCommit = null;
    const [render] = await documentRenders(getTenantDb(t.tenantId), doc.id);
    const stored = await objectStore()?.read({
      tenantId: t.tenantId,
      fileId: (render as DocumentRender).fileId,
    });
    expect(sha256Hex(stored as Uint8Array)).toBe((render as DocumentRender).sha256);
  });

  it('renders failure: without an object store nothing is written', async () => {
    useLocalStore();
    const t = await tenant();
    const doc = await invoice(t);
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('NODE_ENV', 'production');
    await expect(store(t, inputFor(doc))).rejects.toBeInstanceOf(DocumentStoreMissingError);
    expect(await rows(t)).toEqual(NOTHING);
  });

  it('renders input: malformed ids, kind, type and name are refused, nothing written', async () => {
    const dir = useLocalStore();
    const t = await tenant();
    const doc = await invoice(t);
    const wrong: [Partial<StoreDocumentFileInput>, string, string][] = [
      [{ typeId: 'x' }, 'typeId', 'invalid_id'],
      [{ documentId: '' }, 'documentId', 'invalid_id'],
      [{ kind: 'PDF' }, 'kind', 'invalid_value'],
      [{ kind: `a${'b'.repeat(20)}` }, 'kind', 'invalid_value'],
      [{ contentType: 'pdf' }, 'contentType', 'invalid_value'],
      [{ fileName: '  ' }, 'fileName', 'required'],
      [{ fileName: 'a\u0000b' }, 'fileName', 'invalid_value'],
      [{ usedFieldIds: [newId(), 'total'] }, 'usedFieldIds', 'invalid_id'],
    ];
    for (const [over, path, code] of wrong) {
      expect(await failureOf(store(t, inputFor(doc, over))), path).toEqual([{ path, code }]);
    }
    expect(objects(dir)).toEqual([]);
    expect(await rows(t)).toEqual(NOTHING);
    expect(await documentRenders(getTenantDb(t.tenantId), 'x')).toEqual([]);
  });

  it('renders input: no bytes are refused', async () => {
    const dir = useLocalStore();
    const t = await tenant();
    const doc = await invoice(t);
    expect(await failureOf(store(t, inputFor(doc, { bytes: new Uint8Array() })))).toEqual([
      { path: 'bytes', code: 'file_empty' },
    ]);
    expect(objects(dir)).toEqual([]);
    expect(await rows(t)).toEqual(NOTHING);
  });
});

const NOT_POSTED = [{ path: 'documentId', code: 'not_posted' }];

describe('the state of the document', () => {
  it('renders state: a draft gets no file', async () => {
    const dir = useLocalStore();
    const t = await tenant();
    const doc = await invoice(t, 'draft');
    expect(await failureOf(store(t, inputFor(doc)))).toEqual(NOT_POSTED);
    expect(objects(dir)).toEqual([]);
    expect(await rows(t)).toEqual(NOTHING);
  });

  it('renders state: an unknown id and another type answer as a draft does', async () => {
    const dir = useLocalStore();
    const t = await tenant();
    const doc = await invoice(t);
    for (const unknown of [
      { ...doc, id: newId() },
      { ...doc, typeId: newId() },
    ]) {
      expect(await failureOf(store(t, inputFor(unknown)))).toEqual(NOT_POSTED);
    }
    expect(objects(dir)).toEqual([]);
    expect(await rows(t)).toEqual(NOTHING);
  });

  it("renders state: another tenant's id answers as a draft does", async () => {
    const dir = useLocalStore();
    const [a, b] = [await tenant(), await tenant()];
    const theirs = await invoice(b);
    expect(await failureOf(store(a, inputFor(theirs)))).toEqual(NOT_POSTED);
    expect(objects(dir)).toEqual([]);
    expect(await rows(a)).toEqual(NOTHING);
    expect(await rows(b)).toEqual(NOTHING);
  });

  it('renders state: a reversed document is accepted', async () => {
    useLocalStore();
    const t = await tenant();
    const doc = await invoice(t, 'reversed');
    const render = await store(t, inputFor(doc));
    expect(render.documentId).toBe(doc.id);
  });
});

describe('two tenants', () => {
  it("renders isolation: the object lies under the caller's tenant, unseen by another", async () => {
    useLocalStore();
    const [a, b] = [await tenant(), await tenant()];
    const theirs = await invoice(b);
    const render = await store(b, inputFor(theirs));
    const objectsOf = objectStore() as ObjectStore;
    expect(await objectsOf.stat({ tenantId: b.tenantId, fileId: render.fileId })).not.toBeNull();
    expect(await objectsOf.stat({ tenantId: a.tenantId, fileId: render.fileId })).toBeNull();
    expect(await documentRenders(getTenantDb(a.tenantId), theirs.id)).toEqual([]);
    expect(await rows(a)).toEqual(NOTHING);
  });

  it("renders isolation: B's file never blocks a file of A for the same id", async () => {
    useLocalStore();
    const [a, b] = [await tenant(), await tenant()];
    const id = newId();
    const ofB = await invoice(b, 'posted', id);
    const ofA = await invoice(a, 'posted', id);
    const renderB = await store(b, inputFor(ofB));
    const renderA = await store(a, inputFor(ofA));
    expect(await documentRenders(getTenantDb(a.tenantId), id)).toEqual([renderA]);
    expect(await documentRenders(getTenantDb(b.tenantId), id)).toEqual([renderB]);
  });
});

describe('renderDownloadAllowed', () => {
  const type = sampleSchema().types.find((x) => x.storage === 'json') as RecordTypeDef;
  const field = (key: string) => type.fields.find((f) => f.key === key)?.id as string;
  const ALLOW = { allow: true };
  const rule = (over: Partial<TypePolicy> = {}): TypePolicy => ({
    read: ALLOW,
    create: ALLOW,
    update: ALLOW,
    delete: ALLOW,
    hidden: [],
    readonly: [],
    ...over,
  });

  /** A record of the tenant, and the store of a caller under `policy`. */
  async function world(entry?: TypePolicy) {
    const t = await tenant();
    const db = getTenantDb(t.tenantId);
    const storeOf = (policy: AccessPolicy): RecordStore =>
      createRecordStore({ db, schema: { types: [type] }, policy, actor });
    const record = await storeOf({ types: { [type.id]: rule() } }).create(type.id, {
      values: { [field('text')]: 'visible' },
    });
    const caller = storeOf({ types: entry ? { [type.id]: entry } : {} });
    const render = (usedFieldIds: string[]): DocumentRender => ({
      id: newId(),
      typeId: type.id,
      documentId: record.id,
      kind: 'pdf',
      fileId: newId(),
      contentType: 'application/pdf',
      bytes: 1,
      sha256: sha256Hex(bytesOf('x')),
      pdfa: null,
      usedFieldIds,
      issues: [],
      renderedBy: null,
      createdAt: new Date().toISOString(),
    });
    return { record, caller, render };
  }

  it('renders access: a caller who reads all used fields may have the file', async () => {
    const entry = rule();
    const { record, caller, render } = await world(entry);
    const file = render([field('text'), field('number')]);
    expect(await renderDownloadAllowed(caller, type, entry, record.id, file)).toBe(true);
    // A render of another document or type is not this document's.
    const other = { ...file, documentId: newId() };
    expect(await renderDownloadAllowed(caller, type, entry, record.id, other)).toBe(false);
    const foreignType = { ...file, typeId: newId() };
    expect(await renderDownloadAllowed(caller, type, entry, record.id, foreignType)).toBe(false);
  });

  it('renders access: one hidden used field refuses the file, whether it has a value or not', async () => {
    const entry = rule({ hidden: [field('text'), field('number')] });
    const { record, caller, render } = await world(entry);
    for (const used of [field('text'), field('number')]) {
      const file = render([field('email'), used]);
      expect(await renderDownloadAllowed(caller, type, entry, record.id, file)).toBe(false);
    }
    const without = render([field('email')]);
    expect(await renderDownloadAllowed(caller, type, entry, record.id, without)).toBe(true);
  });

  it('renders access: a record rule that hides the document refuses the file', async () => {
    const entry = rule({
      read: {
        allow: true,
        when: {
          v: 1,
          root: { op: 'eq', left: { field: field('text') }, right: { value: 'another' } },
        },
      },
    });
    const { record, caller, render } = await world(entry);
    expect(await renderDownloadAllowed(caller, type, entry, record.id, render([]))).toBe(false);
    const closed = rule({ read: { allow: false } });
    const none = await world(closed);
    await expect(none.caller.get(type.id, none.record.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect(
      await renderDownloadAllowed(none.caller, type, closed, none.record.id, none.render([])),
    ).toBe(false);
  });

  it('renders access: a used field that left the type counts as hidden', async () => {
    const entry = rule();
    const { record, caller, render } = await world(entry);
    const file = render([field('text'), newId()]);
    expect(await renderDownloadAllowed(caller, type, entry, record.id, file)).toBe(false);
  });

  it('renders access: an empty but visible field is allowed', async () => {
    const entry = rule();
    const { record, caller, render } = await world(entry);
    expect((await caller.get(type.id, record.id))?.values[field('number')] ?? null).toBeNull();
    const file = render([field('number')]);
    expect(await renderDownloadAllowed(caller, type, entry, record.id, file)).toBe(true);
  });

  it('renders access: without a rule for the type nothing is allowed', async () => {
    const { record, caller, render } = await world();
    expect(await renderDownloadAllowed(caller, type, undefined, record.id, render([]))).toBe(false);
  });
});

describe('the stored row', () => {
  it('renders fixed: the client role can neither update nor delete it', async () => {
    useLocalStore();
    const t = await tenant();
    const doc = await invoice(t);
    const render = await store(t, inputFor(doc));
    for (const text of [
      `update tenant.document_renders set sha256 = 'x' where id = $1::uuid`,
      `delete from tenant.document_renders where id = $1::uuid`,
    ]) {
      await expect(
        inTenant('client', t.target, t.tenantId, (c) => c.query(text, [render.id])),
      ).rejects.toMatchObject({ code: '42501' });
    }
    expect(await documentRenders(getTenantDb(t.tenantId), doc.id)).toEqual([render]);
  });
});
