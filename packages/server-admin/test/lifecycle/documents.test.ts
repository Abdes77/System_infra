// The posted documents of a deleted tenant (track T15D, step S5a; docs/REQUIREMENTS.md section 9): they
// stand whole in the ops store before anything of the tenant is removed, or nothing is. Read back here with
// plain gunzip and tar: exactly the posted and reversed ones, every column, their lines and files byte
// for byte, each once, also when the writing is stopped at any of its saves; what comes or changes until the
// tenant's writes end; a file that is lost or altered; a second deletion after one that failed
// past its line; how long they are kept. What `tenants.delete` asks staff is in line.test.ts.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { JsonObject, SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { TYPED_TABLES, type TypedTableDef } from '@erp/records/model';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  documentWrite,
  fullRow,
  must,
  newEntity,
  put,
} from '../../../db/test/documents/support.ts';
import { fingerprint, rowCounts, tenantTables } from '../../../db/test/lifecycle/support.ts';
import '../../src/index.ts';
import { createRetainedExpiry } from '../../src/lifecycle/archive.ts';
import {
  createDeleteRunner,
  type DeletePhase,
  type DeleteRunnerOptions,
} from '../../src/lifecycle/delete.ts';
import {
  type DocumentsCursor,
  type DocumentsOptions,
  keepDocuments,
  newDocuments,
} from '../../src/lifecycle/documents.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { type OpsStore, opsStore } from '../../src/lifecycle/ops-store.ts';
import {
  inTenant,
  newTenant,
  operationRow,
  plantAudit,
  platformCount,
  quietly,
  registered,
  retainedLines,
  runToEnd,
  setStatus,
  stubStores,
} from './delete-support.ts';
import { untar } from './export-support.ts';

/** What the object store does for this file: 'none' is there, or it does not answer from a read on. */
const files = vi.hoisted(() => ({ none: false, failFrom: Number.POSITIVE_INFINITY, reads: 0 }));
vi.mock('@erp/server/adapters', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/server/adapters')>();
  return {
    ...real,
    objectStore: () => {
      const store = real.objectStore();
      if (files.none || !store) return null;
      return new Proxy(store, {
        get(target, name, self) {
          if (name !== 'read') return Reflect.get(target, name, self);
          return async (ref: Parameters<typeof store.read>[0]) => {
            files.reads += 1;
            if (files.reads >= files.failFrom) throw new Error('the object store does not answer');
            return target.read(ref);
          };
        },
      });
    },
  };
});
/** The published objects of a tenant, for the names in the first line; a tenant not in it: the real ones. */
const labels = vi.hoisted(() => new Map<string, unknown>());
vi.mock('../../src/restore/roles.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/restore/roles.ts')>();
  return {
    ...real,
    publishedObjects: async (db: Parameters<typeof real.publishedObjects>[0]) =>
      labels.has(db.tenantId) ? labels.get(db.tenantId) : real.publishedObjects(db),
  };
});

let stores: ReturnType<typeof stubStores>;
beforeAll(() => {
  stores = stubStores();
});
afterAll(() => {
  vi.unstubAllEnvs();
});

const store = (): OpsStore => opsStore() as OpsStore;
const sql = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));

/** An invoice of the tenant in `state`, posted at `at`, with two lines, one more that was removed, and a tax row. */
async function plantDocument(
  tenantId: string,
  at: string,
  state: 'draft' | 'posted' | 'reversed' = 'posted',
  entity?: string,
): Promise<string> {
  return inTenant(tenantId, async (query) => {
    const c = { query } as SqlRunner;
    const owner = entity ?? (await newEntity(c, tenantId));
    await documentWrite(c, true);
    const invoice = await fullRow(c, 'rt_invoice', tenantId, {
      legal_entity_id: owner,
      status: 'draft',
      number: `F-${newId()}`,
      posted_at: at,
    });
    await put(c, 'rt_invoice', invoice);
    const own = { invoice_id: invoice.id as string };
    // The one with the later place first: the file has them by place.
    for (const over of [{ position: '2' }, { position: '1' }, { position: '3', deleted_at: at }]) {
      await put(
        c,
        'rt_invoice_line',
        await fullRow(c, 'rt_invoice_line', tenantId, { ...own, ...over } as JsonObject),
      );
    }
    await put(c, 'rt_invoice_tax', await fullRow(c, 'rt_invoice_tax', tenantId, own));
    const steps = { draft: [], posted: ['posted'], reversed: ['posted', 'reversed'] }[state];
    for (const status of steps) {
      await must(c, 'update tenant.rt_invoice set status = $2 where id = $1::uuid', [
        invoice.id,
        status,
      ]);
    }
    await documentWrite(c, false);
    return String(invoice.id);
  });
}

/** A stored file of a document: its object and both rows, as `storeDocumentFile` writes them. */
async function plantFile(
  tenantId: string,
  documentId: string,
  kind: string,
  text: string,
): Promise<{ fileId: string; path: string }> {
  const fileId = newId();
  const bytes = Buffer.from(text);
  const contentType = kind === 'pdf' ? 'application/pdf' : 'application/xml';
  await stores.objects.write({ tenantId, fileId, contentType, bytes: new Uint8Array(bytes) });
  await inTenant(tenantId, async (q) => {
    await q(
      `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
       values ($1, $2, 'document', $3, $4, $5, 'clean')`,
      [tenantId, fileId, `Invoice ${kind}`, contentType, bytes.length],
    );
    await q(
      `insert into tenant.document_renders
         (tenant_id, id, type_id, document_id, kind, file_id, content_type, bytes, sha256)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        tenantId,
        newId(),
        newId(),
        documentId,
        kind,
        fileId,
        contentType,
        bytes.length,
        createHash('sha256').update(bytes).digest('hex'),
      ],
    );
  });
  const path = readdirSync(join(stores.objectsDir, 't', tenantId), { recursive: true })
    .map(String)
    .find((name) => name.endsWith(fileId));
  if (!path) throw new Error('the object is not in its folder');
  return { fileId, path: join(stores.objectsDir, 't', tenantId, path) };
}

type Line = {
  document: Record<string, unknown>;
  children: Record<string, Record<string, unknown>[]>;
  files: Record<string, unknown>[];
};

/** The documents of the tenant as the database holds them, by id: what a file has to say of them. */
async function inDatabase(tenantId: string): Promise<Map<string, Omit<Line, 'files'>>> {
  return inTenant(tenantId, async (q) => {
    const all = async (text: string, params: unknown[]) =>
      (await q(text, params)).map((r) => JSON.parse(String(r.row)) as Record<string, unknown>);
    const out = new Map<string, Omit<Line, 'files'>>();
    const posted = await all(
      `select to_jsonb(d)::text as row from tenant.rt_invoice d
        where d.tenant_id = $1 and d.status in ('posted', 'reversed')`,
      [tenantId],
    );
    for (const document of posted) {
      const of = (table: string, order: string) =>
        all(
          `select to_jsonb(c)::text as row from tenant.${table} c
            where c.tenant_id = $1 and c.invoice_id = $2 and c.deleted_at is null order by ${order}`,
          [tenantId, document.id],
        );
      out.set(String(document.id), {
        document,
        children: {
          rt_invoice_line: await of('rt_invoice_line', 'c.position, c.id'),
          rt_invoice_tax: await of('rt_invoice_tax', 'c.id'),
        },
      });
    }
    return out;
  });
}

const entriesOf = async (key: string): Promise<[string, Buffer][]> => {
  const bytes = await store().read(key);
  if (!bytes) throw new Error(`no file ${key}`);
  return untar(gunzipSync(bytes));
};

/** What the registered files of `operationId` (of its last pass) hold: each document and file once. */
async function kept(tenantId: string, operationId: string, pass = '') {
  const documents = new Map<string, Line>();
  const heads: Record<string, unknown>[] = [];
  const stored = new Map<string, string>();
  const rows = (await registered(tenantId)).filter((f) =>
    new RegExp(`-deletion-${operationId}${pass}(-p\\d+)?\\.`).test(f.object_key),
  );
  for (const f of rows) {
    if (f.kind === 'documents') {
      const [head, ...lines] = await retainedLines(f.object_key);
      heads.push(head as Record<string, unknown>);
      expect(Number(f.rows)).toBe(lines.length);
      for (const line of lines as unknown as Line[]) {
        const id = String(line.document.id);
        expect(documents.has(id), `document ${id} kept twice`).toBe(false);
        documents.set(id, line);
        expect(String(line.document.posted_at).slice(0, 7)).toBe(f.period_from.slice(0, 7));
      }
    } else if (f.kind === 'documentfiles') {
      const entries = await entriesOf(f.object_key);
      expect(Number(f.rows)).toBe(entries.length);
      for (const [name, bytes] of entries) {
        expect(stored.has(name), `file ${name} kept twice`).toBe(false);
        stored.set(name, bytes.toString('utf8'));
      }
    }
  }
  return { documents, stored, heads, rows };
}

const runnerOf = (options: DeleteRunnerOptions = {}) =>
  createDeleteRunner({ onlyTables: ['file_objects'], cancelSubscriptions: false, ...options });
let runs = 0;
const go = (id: string, options: DeleteRunnerOptions = {}, more: { maxRuns?: number } = {}) => {
  runs += 1;
  return quietly(() =>
    runToEnd(id, {
      runner: runnerOf(options),
      base: new Date(Date.now() + runs * 3_600_000),
      ...more,
    }),
  );
};
const askedByStaff = async (tenantId: string): Promise<string> =>
  (await createOperation(tenantId, 'delete', { requestedBy: newId() })).id;

/** Nothing of the tenant was removed, and its deletion is not past the line. */
async function expectWhole(tenantId: string, operationId: string, before: Record<string, number>) {
  const row = await operationRow(operationId);
  expect(row?.cursor.removalStartedAt ?? null).toBeNull();
  expect(await rowCounts('tenant', tenantId, Object.keys(before))).toEqual(before);
  expect(existsSync(join(stores.objectsDir, 't', tenantId))).toBe(true);
  expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(1);
}
const COUNTED = ['rt_invoice', 'rt_invoice_line', 'document_renders', 'file_objects'];

describe('a deletion by staff of a tenant with posted documents', () => {
  it('writes them whole before it removes anything: two months, posted and reversed, no draft, no other tenant', async () => {
    const [{ tenantId }, other] = [await newTenant('dca'), await newTenant('dcb', 'active')];
    const entity = await inTenant(tenantId, (query) => newEntity({ query } as SqlRunner, tenantId));
    await inTenant(tenantId, (q) =>
      q('update tenant.legal_entities set archived_at = now() where id = $1', [entity]),
    );
    const march = await plantDocument(tenantId, '2026-03-31T23:59:59.999999Z');
    const reversed = await plantDocument(tenantId, '2026-03-05T08:00:00Z', 'reversed');
    const april = await plantDocument(tenantId, '2026-04-01T00:00:00Z');
    const draft = await plantDocument(tenantId, '2026-03-09T00:00:00Z', 'draft');
    await plantFile(tenantId, march, 'pdf', '%PDF of march');
    await plantFile(tenantId, march, 'einvoice', '<Invoice>march</Invoice>');
    await plantFile(tenantId, april, 'pdf', '%PDF of april \u00e5');
    const theirs = await plantDocument(other.tenantId, '2026-03-07T00:00:00Z');
    await plantFile(other.tenantId, theirs, 'pdf', '%PDF of another');
    const tables = await tenantTables('tenant');
    const untouched = await fingerprint('tenant', other.tenantId, tables);
    const typeId = newId();
    const nameId = newId();
    labels.set(tenantId, {
      objects: [
        {
          id: typeId,
          key: 'invoice',
          kind: 'record_type',
          body: { name: { en: 'Invoice' }, storage: 'table', table: 'rt_invoice' },
        },
        {
          id: nameId,
          key: 'agreed',
          kind: 'field',
          body: { typeId, type: 'text', name: { en: 'Agreed by', sv: 'Godk\u00e4nd av' } },
        },
        { id: newId(), key: 'lead', kind: 'record_type', body: { name: {}, storage: 'json' } },
      ],
    });
    const expected = await inDatabase(tenantId);
    expect([...expected.keys()].sort()).toEqual([march, reversed, april].sort());
    const entities = await inTenant(tenantId, (q) =>
      q('select id::text as id from tenant.legal_entities where tenant_id = $1 order by id', [
        tenantId,
      ]),
    );

    const id = await askedByStaff(tenantId);
    const phases: DeletePhase[] = [];
    const { state } = await go(id, {
      afterPhase: async (next) => {
        phases.push(next);
        // All of it is there, and registered, before the first removal.
        if (next === 'objects') expect((await kept(tenantId, id)).documents.size).toBe(3);
      },
    });
    expect(state).toBe('done');
    expect(phases).toEqual(['retain', 'documents', 'objects', 'purge', 'platform']);

    const { documents, stored, heads, rows } = await kept(tenantId, id);
    expect(rows.map((f) => f.object_key).sort()).toEqual(
      ['03', '04']
        .flatMap((m) => [
          `retained/${tenantId}/documentfiles/2026-${m}-rt_invoice-deletion-${id}.tar.gz`,
          `retained/${tenantId}/documents/2026-${m}-rt_invoice-deletion-${id}.jsonl.gz`,
        ])
        .sort(),
    );
    expect(documents.has(draft)).toBe(false);
    for (const [one, { document, children }] of expected) {
      expect(documents.get(one)).toMatchObject({ document, children });
      expect(children.rt_invoice_line?.map((l) => l.position)).toEqual([1, 2]);
    }
    expect(documents.size).toBe(expected.size);
    expect([...stored]).toEqual(
      expect.arrayContaining([
        [`${march}/pdf.pdf`, '%PDF of march'],
        [`${march}/einvoice.xml`, '<Invoice>march</Invoice>'],
        [`${april}/pdf.pdf`, '%PDF of april \u00e5'],
      ]),
    );
    expect(stored.size).toBe(3);
    // Each document says which files it has, and by which name and hash to find them.
    expect(documents.get(reversed)?.files).toEqual([]);
    expect(documents.get(march)?.files).toEqual(
      ['einvoice', 'pdf'].map((kind) => {
        const entry = `${march}/${kind}.${kind === 'pdf' ? 'pdf' : 'xml'}`;
        const text = stored.get(entry) as string;
        return {
          kind,
          fileName: `Invoice ${kind}`,
          contentType: kind === 'pdf' ? 'application/pdf' : 'application/xml',
          bytes: Buffer.byteLength(text),
          sha256: createHash('sha256').update(text).digest('hex'),
          entry,
        };
      }),
    );
    // The first line: the companies, the archived one too, and what the fields are called.
    for (const head of heads) {
      expect(head).toMatchObject({ format: 'posted-documents', version: 1, table: 'rt_invoice' });
      const companies = head.legalEntities as { id: string }[];
      expect(companies.map((e) => e.id)).toEqual(entities.map((e) => e.id));
      expect(companies).toContainEqual(
        expect.objectContaining({ id: entity, archived_at: expect.any(String) }),
      );
      expect(head.types).toEqual([
        {
          id: typeId,
          key: 'invoice',
          table: 'rt_invoice',
          name: { en: 'Invoice' },
          fields: [
            {
              id: nameId,
              key: 'agreed',
              type: 'text',
              name: { en: 'Agreed by', sv: 'Godk\u00e4nd av' },
            },
          ],
        },
      ]);
    }
    // The certificate names every file with its hash; the operation has counts and no value.
    const [cert] = await sql<{ retained: { key: string; rows: number; sha256: string }[] }>(
      'select retained from platform.deletion_certificates where tenant_id = $1::uuid',
      [tenantId],
    );
    for (const f of rows) {
      const bytes = (await store().read(f.object_key)) as Uint8Array;
      expect(f.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
      expect(cert?.retained).toContainEqual({
        key: f.object_key,
        rows: Number(f.rows),
        bytes: bytes.byteLength,
        sha256: f.sha256,
      });
    }
    expect((await operationRow(id))?.progress).toMatchObject({
      documentsKept: 3,
      documentFilesKept: 3,
    });
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(existsSync(join(stores.objectsDir, 't', tenantId))).toBe(false);
    expect(await fingerprint('tenant', other.tenantId, tables)).toEqual(untouched);
    expect(await registered(other.tenantId)).toEqual([]);
  }, 60_000);

  it('leaves out nothing and writes nothing twice when it is stopped at any of its saves, in one part or many', async () => {
    const { tenantId } = await newTenant('dcs');
    for (let i = 1; i <= 5; i += 1) {
      // Two of them posted at the same time.
      const one = await plantDocument(
        tenantId,
        `2026-0${i < 4 ? 3 : 4}-0${Math.max(i, 2)}T00:00:00Z`,
      );
      if (i !== 2) await plantFile(tenantId, one, 'pdf', `%PDF ${i}`.padEnd(300 * i, '.'));
      if (i === 3) await plantFile(tenantId, one, 'einvoice', '<Invoice/>');
    }
    /** A whole writing whose every save is first lost once: then it goes on from the save before. */
    const written = async (options: DocumentsOptions, stops: boolean) => {
      const operationId = await askedByStaff(tenantId);
      let saved: DocumentsCursor = newDocuments();
      let done = 0;
      let tries = 0;
      for (;;) {
        tries += 1;
        expect(tries).toBeLessThan(200);
        const cursor = structuredClone(saved);
        let saves = 0;
        try {
          const answer = await keepDocuments({
            store: store(),
            tenantId,
            operationId,
            years: 7,
            cursor,
            room: () => true,
            save: async () => {
              saves += 1;
              // The second save of each try is lost, with whatever was done since the first.
              if (stops && saves === 2) throw new Error('stopped');
              saved = structuredClone(cursor);
              done += 1;
            },
            registered: () => {},
            options,
          });
          expect(answer).toBe('done');
          break;
        } catch (error) {
          if (!(error instanceof Error) || error.message !== 'stopped') throw error;
        }
      }
      await sql(`update platform.tenant_operations set state = 'cancelled' where id = $1::uuid`, [
        operationId,
      ]);
      const found = await kept(tenantId, operationId);
      const names = found.rows.map((f) => f.object_key.replace(operationId, 'x'));
      return { ...found, names, tries, done, counts: [saved.files, saved.tables] };
    };
    const plain = await written({}, false);
    expect(plain.documents.size).toBe(5);
    expect(plain.stored.size).toBe(5);
    expect(plain.names).toHaveLength(4);
    for (const options of [{ page: 2 }, { page: 1, fileBytes: 1 }, { pageBytes: 1 }]) {
      const cut = await written(options, true);
      expect(cut.tries).toBeGreaterThan(cut.done / 2);
      expect(cut.documents).toEqual(plain.documents);
      expect(cut.stored).toEqual(plain.stored);
      expect(cut.counts).toEqual(plain.counts);
      // Of a part limit each document is a part of its own; both months begin at the first.
      const parts = cut.names.filter((n) => n.includes('documents/2026-03'));
      expect(parts.map((n) => n.slice(n.indexOf('-x') + 2)).sort()).toEqual(
        'fileBytes' in options ? ['-p2.jsonl.gz', '-p3.jsonl.gz', '.jsonl.gz'] : ['.jsonl.gz'],
      );
    }
  }, 120_000);

  it('ends inside the budget of a slice and goes on, phase by phase', async () => {
    const { tenantId } = await newTenant('dcp');
    for (let i = 1; i <= 4; i += 1) {
      const one = await plantDocument(tenantId, `2026-0${i}-02T00:00:00Z`);
      await plantFile(tenantId, one, 'pdf', `%PDF ${i}`);
    }
    const expected = await inDatabase(tenantId);
    const id = await askedByStaff(tenantId);
    const stopped = new Set<DeletePhase>();
    const { state, runs: slices } = await quietly(() =>
      runToEnd(id, {
        runner: runnerOf({
          documents: { page: 1 },
          afterPhase: (next) => {
            if (stopped.has(next)) return;
            stopped.add(next);
            throw new Error(`test stop before ${next}`);
          },
        }),
        budgetMs: 10_000,
        step: 700,
      }),
    );
    expect(state).toBe('done');
    // Five throws and the last one, and at least one stop by the budget.
    expect(slices).toBeGreaterThan(6);
    const { documents, stored } = await kept(tenantId, id);
    expect([...documents.keys()].sort()).toEqual([...expected.keys()].sort());
    expect(stored.size).toBe(4);
  }, 60_000);
});

describe('what comes or changes before the writes of the tenant end', () => {
  const changes: [string, (tenantId: string, first: string) => Promise<unknown>][] = [
    ['an invoice posted', (t) => plantDocument(t, '2026-05-02T00:00:00Z')],
    ['a file stored', (t, first) => plantFile(t, first, 'einvoice', '<Late/>')],
    [
      'a payment written on one',
      (t, first) =>
        inTenant(t, async (query) => {
          const c = { query } as SqlRunner;
          await documentWrite(c, true);
          await must(
            c,
            `update tenant.rt_invoice set paid_amount = 4711, paid_amount_currency = 'SEK',
                    version = version + 1 where id = $1::uuid`,
            [first],
          );
        }),
    ],
  ];
  it.each(changes)(
    '%s right after the mark: all is written anew, and that is in it',
    async (what, change) => {
      const { tenantId } = await newTenant('dcl');
      const first = await plantDocument(tenantId, '2026-03-02T00:00:00Z');
      await plantFile(tenantId, first, 'pdf', '%PDF');
      const id = await askedByStaff(tenantId);
      let lines = 0;
      let expected = new Map<string, Omit<Line, 'files'>>();
      const { state } = await go(id, {
        afterLine: async () => {
          lines += 1;
          if (lines > 1) return;
          await change(tenantId, first);
          expected = await inDatabase(tenantId);
        },
        afterPhase: async (next) => {
          // Taken back with the closing: free to be reopened while it writes anew.
          if (next === 'documents') {
            expect((await operationRow(id))?.cursor.removalStartedAt ?? null).toBeNull();
          }
        },
      });
      expect([state, lines]).toEqual(['done', 2]);
      const { documents, stored } = await kept(tenantId, id, '-pass2');
      expect(documents.size).toBe(expected.size);
      for (const [one, row] of expected) expect(documents.get(one)).toMatchObject(row);
      expect([...stored.keys()].sort()).toEqual(
        [...documents.values()].flatMap((d) => d.files.map((f) => String(f.entry))).sort(),
      );
      expect(stored.has(`${first}/pdf.pdf`)).toBe(true);
      if (what === 'a file stored') expect(stored.get(`${first}/einvoice.xml`)).toBe('<Late/>');
      expect((await operationRow(id))?.progress).toMatchObject({ documentsPass: 2 });
    },
    60_000,
  );

  it('something new at every line: documents_incomplete after three writings, nothing removed', async () => {
    const { tenantId } = await newTenant('dci');
    await plantFile(tenantId, await plantDocument(tenantId, '2026-03-02T00:00:00Z'), 'pdf', '%PDF');
    const id = await askedByStaff(tenantId);
    let lines = 0;
    const { state } = await go(id, {
      afterLine: async () => {
        lines += 1;
        await plantDocument(tenantId, '2026-05-02T00:00:00Z');
      },
    });
    expect([state, lines]).toEqual(['failed', 3]);
    const row = await operationRow(id);
    expect(row?.error_code).toBe('documents_incomplete');
    expect(row?.progress).toMatchObject({ documentsProblem: 'documents_incomplete' });
    await expectWhole(tenantId, id, {
      rt_invoice: 4,
      rt_invoice_line: 12,
      document_renders: 1,
      file_objects: 1,
    });
    // Open for writes again, as before.
    const [hosted] = await inTenant(tenantId, (q) =>
      q('select state from hosting.tenants where tenant_id = $1', [tenantId]),
    );
    expect(hosted?.state).not.toBe('read_only');
  }, 60_000);
});

describe('a document that cannot be kept whole', () => {
  const broken: [string, string, (file: { path: string }) => void][] = [
    ['its file is gone', 'document_file_missing', ({ path }) => rmSync(path)],
    [
      'one byte of its file is another',
      'document_file_altered',
      ({ path }) => writeFileSync(path, '%PDF X'),
    ],
    ['its file is shorter', 'document_file_altered', ({ path }) => writeFileSync(path, '%PDF')],
    [
      'there is no file storage',
      'no_file_store',
      () => {
        files.none = true;
      },
    ],
  ];
  it.each(broken)(
    '%s: %s, with its id, and nothing is removed',
    async (_what, code, spoil) => {
      const { tenantId } = await newTenant('dcm');
      const whole = await plantDocument(tenantId, '2026-03-02T00:00:00Z');
      await plantFile(tenantId, whole, 'pdf', '%PDF Z');
      const lost = await plantDocument(tenantId, '2026-04-02T00:00:00Z');
      const file = await plantFile(tenantId, lost, 'pdf', '%PDF A');
      const before = (await rowCounts('tenant', tenantId, COUNTED)) as Record<string, number>;
      const id = await askedByStaff(tenantId);
      try {
        spoil(file);
        expect((await go(id)).state).toBe('failed');
      } finally {
        files.none = false;
      }
      const row = await operationRow(id);
      expect(row?.error_code).toBe(code);
      expect(row?.progress).toMatchObject({
        documentsProblem: code,
        documentIds: [code === 'no_file_store' ? whole : lost],
      });
      await expectWhole(tenantId, id, before);
      // Put back, staff ask again and it goes.
      writeFileSync(file.path, '%PDF A');
      const again = await askedByStaff(tenantId);
      expect((await go(again)).state).toBe('done');
      expect((await kept(tenantId, again)).stored.get(`${lost}/pdf.pdf`)).toBe('%PDF A');
    },
    60_000,
  );

  it('a document without files needs no file storage', async () => {
    const { tenantId } = await newTenant('dcn');
    const one = await plantDocument(tenantId, '2026-03-02T00:00:00Z');
    const id = await askedByStaff(tenantId);
    files.none = true;
    try {
      expect((await go(id, {}, { maxRuns: 1 })).state).toBe('done');
    } finally {
      files.none = false;
    }
    expect([...(await kept(tenantId, id)).documents.keys()]).toEqual([one]);
  }, 30_000);

  it('a storage that does not answer is asked again; never, it ends failed with nothing removed', async () => {
    const { tenantId } = await newTenant('dcr');
    for (const day of ['02', '03', '04']) {
      const one = await plantDocument(tenantId, `2026-03-${day}T00:00:00Z`);
      await plantFile(tenantId, one, 'pdf', `%PDF ${day}`);
    }
    const before = (await rowCounts('tenant', tenantId, COUNTED)) as Record<string, number>;
    const documents = { page: 1 };
    const first = await askedByStaff(tenantId);
    files.reads = 0;
    files.failFrom = 2;
    try {
      expect((await go(first, { documents }, { maxRuns: 2 })).state).toBe('running');
      // One page is written: the second store answers and it goes on in the same file.
      expect((await operationRow(first))?.cursor).toMatchObject({
        phase: 'documents',
        documents: { files: 1, file: { rows: 1 } },
      });
      expect((await go(first, { documents })).state).toBe('failed');
    } finally {
      files.failFrom = Number.POSITIVE_INFINITY;
    }
    await expectWhole(tenantId, first, before);
    // What it had begun is taken away, not registered.
    expect((await kept(tenantId, first)).rows).toEqual([]);
    const folder = join(stores.opsDir, 'retained', tenantId, 'documentfiles');
    expect(existsSync(folder) ? readdirSync(folder) : []).toEqual([]);

    const second = await askedByStaff(tenantId);
    files.reads = 0;
    files.failFrom = 2;
    expect((await go(second, { documents }, { maxRuns: 1 })).state).toBe('running');
    files.failFrom = Number.POSITIVE_INFINITY;
    expect((await go(second, { documents })).state).toBe('done');
    expect((await kept(tenantId, second)).stored.size).toBe(3);
  }, 60_000);

  it('the storage for retained files fails in the middle: tried again, then failed, nothing removed', async () => {
    const { tenantId } = await newTenant('dco');
    await plantFile(tenantId, await plantDocument(tenantId, '2026-03-02T00:00:00Z'), 'pdf', '%PDF');
    const before = (await rowCounts('tenant', tenantId, COUNTED)) as Record<string, number>;
    const id = await askedByStaff(tenantId);
    const away: DeleteRunnerOptions = {
      afterPhase: (next) => {
        if (next === 'documents') vi.stubEnv('OPS_DIR', '/dev/null/none');
      },
    };
    try {
      expect((await go(id, away)).state).toBe('failed');
    } finally {
      vi.stubEnv('OPS_DIR', stores.opsDir);
    }
    await expectWhole(tenantId, id, before);
  }, 30_000);

  it('reopened in the middle: cancelled, and the file it had begun is taken away', async () => {
    const { tenantId } = await newTenant('dcq');
    for (const day of ['02', '03']) {
      const one = await plantDocument(tenantId, `2026-03-${day}T00:00:00Z`);
      await plantFile(tenantId, one, 'pdf', `%PDF ${day}`);
    }
    const id = await askedByStaff(tenantId);
    files.reads = 0;
    files.failFrom = 2;
    await go(id, { documents: { page: 1 } }, { maxRuns: 1 });
    files.failFrom = Number.POSITIVE_INFINITY;
    const folder = join(stores.opsDir, 'retained', tenantId, 'documentfiles');
    expect(readdirSync(folder)).toHaveLength(1);
    await setStatus(tenantId, 'active');
    expect((await go(id)).state).toBe('cancelled');
    expect(readdirSync(folder)).toEqual([]);
  }, 30_000);
});

describe('a deletion after one that failed past its line', () => {
  /** A first deletion that removed the objects and no row, with one posted document and its file. */
  const failedPastLine = async () => {
    const { tenantId } = await newTenant('dcf');
    const one = await plantDocument(tenantId, '2026-03-02T00:00:00Z');
    await plantFile(tenantId, one, 'pdf', '%PDF first');
    const first = await askedByStaff(tenantId);
    // No storage for the tail of the audit log: it ends right after the objects went.
    const stop = await go(first, {
      afterPhase: (next) => {
        if (next === 'purge') vi.stubEnv('APP_ENV', 'production');
      },
    });
    vi.stubEnv('APP_ENV', 'test');
    expect(stop.state).toBe('failed');
    expect(existsSync(join(stores.objectsDir, 't', tenantId))).toBe(false);
    return { tenantId, one, first };
  };

  it('finishes: the file is in the bundle of the first, which the certificate names too', async () => {
    const { tenantId, one, first } = await failedPastLine();
    const second = await askedByStaff(tenantId);
    expect((await go(second)).state).toBe('done');
    const entries = (await kept(tenantId, second)).stored;
    expect([...entries.keys()]).toEqual([`${one}/pdf.earlier.json`]);
    expect(JSON.parse(entries.get(`${one}/pdf.earlier.json`) as string)).toEqual({
      operation: first,
      entry: `${one}/pdf.pdf`,
      contentType: 'application/pdf',
      bytes: 10,
      sha256: createHash('sha256').update('%PDF first').digest('hex'),
    });
    expect((await kept(tenantId, first)).stored.get(`${one}/pdf.pdf`)).toBe('%PDF first');
    const [cert] = await sql<{ retained: { key: string }[] }>(
      'select retained from platform.deletion_certificates where tenant_id = $1::uuid',
      [tenantId],
    );
    const keys = cert?.retained.map((f) => f.key) ?? [];
    for (const id of [first, second]) {
      expect(keys.filter((k) => k.includes('/documentfiles/') && k.includes(id))).toHaveLength(1);
      expect(keys.filter((k) => k.includes('/documents/') && k.includes(id))).toHaveLength(1);
    }
  }, 60_000);

  it('a file stored after that line is missed, not taken for kept; nor is one after a failure without proof', async () => {
    const { tenantId, one, first } = await failedPastLine();
    // By the database's owner, as after a restore: the app cannot write here any more.
    const late = await plantFile(tenantId, one, 'einvoice', '<Late/>');
    rmSync(late.path);
    const second = await askedByStaff(tenantId);
    await go(second);
    expect((await operationRow(second))?.error_code).toBe('document_file_missing');
    await sql(
      `update platform.tenant_operations set cursor = cursor - 'documents' where id = $1::uuid`,
      [first],
    );
    await inTenant(tenantId, (q) =>
      q(`delete from tenant.document_renders where tenant_id = $1 and kind = 'einvoice'`, [
        tenantId,
      ]),
    );
    const third = await askedByStaff(tenantId);
    await go(third);
    expect((await operationRow(third))?.error_code).toBe('document_file_missing');
  }, 60_000);
});

describe('a deletion of an earlier release', () => {
  /** Brought to `phase`, then without the member that release does not write, `more` set in its cursor. */
  const old = async (phase: DeletePhase, more: Record<string, unknown> = {}) => {
    const { tenantId } = await newTenant('dcz');
    const one = await plantDocument(tenantId, '2026-03-02T00:00:00Z');
    const id = await askedByStaff(tenantId);
    let stopped = false;
    await go(
      id,
      {
        afterPhase: (next) => {
          if (next !== phase || stopped) return;
          stopped = true;
          throw new Error('test stop');
        },
      },
      { maxRuns: 1 },
    );
    await sql(
      `update platform.tenant_operations
          set cursor = (cursor - 'documents') || $2::text::jsonb where id = $1::uuid`,
      [id, JSON.stringify(more)],
    );
    return { tenantId, id, one };
  };

  it('before the line: it goes back and keeps the documents', async () => {
    const { tenantId, id, one } = await old('objects');
    // What the first writing left is found again under the same names.
    expect((await go(id)).state).toBe('done');
    expect([...(await kept(tenantId, id)).documents.keys()]).toEqual([one]);
  }, 30_000);

  it.each([
    ['objects', { filesRemoved: 0 }],
    ['purge', {}],
  ] as const)(
    'past the line, in %s: documents_incomplete while there are posted ones',
    async (phase, more) => {
      const { tenantId, id } = await old(phase, more);
      expect((await go(id)).state).toBe('failed');
      expect((await operationRow(id))?.error_code).toBe('documents_incomplete');
      expect((await rowCounts('tenant', tenantId, ['rt_invoice'])).rt_invoice).toBe(1);
    },
    30_000,
  );
});

describe('how long they are kept', () => {
  it('counts the years from the end of the year after the posting, by the years of now; then both kinds go', async () => {
    const { tenantId } = await newTenant('dce');
    await plantAudit(tenantId, [
      { table: 'audit_log_v2', id: newId(), at: '2026-03-05T10:00:00Z' },
    ]);
    const one = await plantDocument(tenantId, '2026-12-31T23:59:59.999999Z');
    await plantFile(tenantId, one, 'pdf', '%PDF');
    const id = await askedByStaff(tenantId);
    // Longer years while it runs, after the audit log and before the documents.
    await go(id, {
      afterPhase: async (next) => {
        if (next !== 'documents') return;
        await sql(
          `insert into platform.tenant_retention (tenant_id, audit_keep_years, reason, updated_by)
           values ($1, 9, 'asked by the tenant', $2)`,
          [tenantId, newId()],
        );
      },
    });
    const rows = await registered(tenantId);
    const ends = (kind: string) =>
      new Set(rows.filter((f) => f.kind === kind).map((f) => f.expires_at));
    expect(ends('documents')).toEqual(new Set(['2037-01-01T00:00:00Z']));
    expect(ends('documentfiles')).toEqual(new Set(['2037-01-01T00:00:00Z']));
    expect(rows.find((f) => f.object_key.includes('/audit/2026-03'))?.expires_at).toBe(
      '2033-04-01T00:00:00Z',
    );

    const own = rows.filter((f) => f.kind !== 'audit').map((f) => f.object_key);
    expect(own).toHaveLength(2);
    const expire = (now: string) =>
      createRetainedExpiry()({
        now: new Date(now),
        left: () => 60_000,
        cursorPrefix: 't15d_documents',
        tenantIds: [tenantId],
      });
    await expire('2036-12-31T23:59:59Z');
    for (const key of own) expect(await store().stat(key)).not.toBeNull();
    await expire('2037-01-01T00:00:01Z');
    for (const key of own) expect(await store().stat(key)).toBeNull();
    const [left] = await sql<{ n: number }>(
      `select count(*)::int as n from platform.retained_archives
        where object_key = any($1::text[]) and removed_at is null`,
      [own],
    );
    expect(left?.n).toBe(0);
  }, 60_000);
});

describe('the registry of the typed tables', () => {
  /** What the deletion needs of a document table or of a line table and the database has not. */
  const missing = (tables: readonly TypedTableDef[]) =>
    withConn('migrator', 'tenant', async (c) => {
      const out: string[] = [];
      const documents = new Set(tables.filter((t) => t.document).map((t) => t.table));
      const has = async (table: string, column: string, type: string) => {
        const [row] = await c.query(
          `select 1 from pg_attribute where attrelid = to_regclass('tenant.' || $1::text)
              and attname = $2 and format_type(atttypid, null) = $3 and not attisdropped`,
          [table, column, type],
        );
        if (!row) out.push(`${table}.${column}`);
      };
      for (const t of tables) {
        if (t.document) {
          await has(t.table, 'id', 'uuid');
          await has(t.table, 'status', 'text');
          await has(t.table, 'version', 'integer');
          await has(t.table, 'posted_at', 'timestamp with time zone');
          const indexes = await c.query<{ def: string }>(
            `select indexdef as def from pg_indexes where schemaname = 'tenant' and tablename = $1`,
            [t.table],
          );
          const fits = /\(tenant_id, posted_at, id\) WHERE \(status <> 'draft'::text\)$/;
          if (!indexes.some((i) => fits.test(i.def))) out.push(`${t.table}: index`);
        }
        if (t.parent) {
          if (!documents.has(t.parent.table)) out.push(`${t.table}: parent ${t.parent.table}`);
          await has(t.table, t.parent.column, 'uuid');
          await has(t.table, 'deleted_at', 'timestamp with time zone');
        }
      }
      return out;
    });

  it('has for every document table what the deletion reads it by', async () => {
    expect(TYPED_TABLES.filter((t) => t.document).length).toBeGreaterThan(0);
    expect(await missing(TYPED_TABLES)).toEqual([]);
  });

  it('is red for a document table without them, and for a line table of no document', async () => {
    const document = { area: 'sales', dateColumn: 'c_date', entityColumn: 'c_uuid' };
    const parent = { table: 'rt_nothing', column: 'invoice_id' };
    expect(
      await missing(
        TYPED_TABLES.map((t) => {
          if (t.table === 'rt_sample') return { ...t, document };
          return t.table === 'rt_invoice_tax' ? { ...t, parent } : t;
        }),
      ),
    ).toEqual([
      'rt_sample.status',
      'rt_sample.posted_at',
      'rt_sample: index',
      'rt_invoice_tax: parent rt_nothing',
    ]);
  });
});
