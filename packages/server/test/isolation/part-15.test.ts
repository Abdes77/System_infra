// K1, part 15 (docs/design/part-15.md section 5; step T15DS10): documents, period locks and stored
// files of another tenant. Case 4: the five tables have row factories and are in the catalog with
// row security, so isolation/tables.test.ts covers them. Case 5: as the client role in A, a line
// that names an invoice of B is refused like one that names nothing; B's lock closes nothing in A,
// and a posting in A waits for nobody in B; the system writes find nothing under B's ids. Case 6:
// `finance.periods.*` in A with a company of B. Case 7: `storeDocumentFile` in A.
//
// Set up once: for cases 5 and 7 the light tenants A and B, with the same record types under the
// same ids, as two tenants on one template have; for case 6 two tenants with a signed-in admin. A
// key is `(tenant_id, id)`, so where it proves more, A and B hold a company or an invoice under one
// and the same id: only the tenant tells them apart. Each case makes its own companies and
// documents, so the cases pass in any order.
import './faults.ts';
import { readdirSync } from 'node:fs';
import { type TenantWriteTx, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import type { RecordTypeDef } from '@erp/records';
import {
  lockDocument,
  readChildren,
  type SystemCtx,
  writeSystemColumns,
} from '@erp/records/system';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { must, OK, outcome, put, putOutcome } from '../../../db/test/documents/support.ts';
import {
  actor,
  asSystem,
  byId,
  type DocumentWorld,
  documentWorld,
  fieldOf,
  hold,
  ISSUED,
  type Sent,
} from '../../../records/test/documents/support.ts';
import { objectStore } from '../../src/adapters/object-store.ts';
import { assertPeriodOpen, lockPeriod } from '../../src/finance/periods.ts';
import {
  documentRenders,
  type StoreDocumentFileInput,
  storeDocumentFile,
} from '../../src/finance/renders.ts';
import { testApp } from '../../src/testing.ts';
import { bytesOf, useLocalStore } from '../files/support.ts';
import { type InvoiceWorkspace, invoiceWorkspace } from '../finance/invoice-template.ts';
import { addEntity } from '../money/numbering-support.ts';
import { callAs } from './api.ts';
import { tenantRows } from './registry.ts';
import { changed, fingerprint, type Tenant } from './world.ts';

/** Everything a tenant holds, as text per table. */
const holdings = (tenantId: string, ownerId: string = newId()) =>
  fingerprint({ ids: { tenantId, ownerId } } as Tenant);

/** What a change of the system leaves beside the rows it is about. */
const TRAIL = ['tenant.audit_log', 'tenant.audit_log_v2', 'tenant.outbox', 'tenant.outbox_v2'];

/** What a promise comes to: its value, or everything a caller sees of the error. */
const outcomeOf = (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    (value) => ({ value }),
    (e: Error & { issues?: unknown }) => ({ error: e.name, message: e.message, issues: e.issues }),
  );
const issue = (path: string, code: string) => ({
  error: 'ValidationError',
  message: new ValidationError().message,
  issues: [{ path, code }],
});

describe('part 15: the tables of documents and period locks', () => {
  const TABLES = [
    'document_renders',
    'period_locks',
    'rt_invoice',
    'rt_invoice_line',
    'rt_invoice_tax',
  ];

  it('part 15 case 4: the five tables have row factories and are in the catalog, so isolation/tables.test.ts covers them', async () => {
    const tenantId = newId();
    for (const table of TABLES) {
      expect(tenantRows[table]?.(tenantId).row.tenant_id, `the row factory of ${table}`).toBe(
        tenantId,
      );
    }
    // The suite makes its cases of the tables the catalog lists: `tenant table <name>: …`.
    const catalog = await withConn('migrator', 'tenant', (c) =>
      c.query(
        `select c.relname::text as name, c.relrowsecurity as rls, c.relforcerowsecurity as forced
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relkind in ('r', 'p') and c.relname = any($1::text[])
          order by c.relname`,
        [TABLES],
      ),
    );
    expect(catalog).toEqual(TABLES.map((name) => ({ name, rls: true, forced: true })));
  });
});

describe('part 15: documents of another tenant', () => {
  const tenants: TestTenant[] = [];
  let a: DocumentWorld;
  let b: DocumentWorld;
  beforeAll(async () => {
    [a, b] = await Promise.all([documentWorld(tenants), documentWorld(tenants)]);
  }, 60_000);
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  afterAll(async () => {
    for (const t of tenants.splice(0)) await purgeTenant(t.tenantId);
  }, 60_000);

  const holdingsOf = (w: DocumentWorld) => holdings(w.tenant.tenantId);
  /** What of A changed beside the trail of its own changes. */
  const changedBesideTrail = (before: Record<string, string>, after: Record<string, string>) =>
    changed(before, after).filter((table) => !TRAIL.includes(table));

  /** A company with the id `id` in `w`. */
  const companyIn = async (w: DocumentWorld, id: string): Promise<string> => {
    const row = tenantRows.legal_entities?.(w.tenant.tenantId).row;
    await w.owner((c) => put(c, 'legal_entities', { ...row, id } as never));
    return id;
  };
  /** A draft with the id `id` in `w`, made through the record store. */
  const draftIn = async (w: DocumentWorld, id: string, values: Sent = {}): Promise<string> => {
    await w.store.create(w.invoice.id, {
      id,
      values: byId(w.invoice, { legal_entity: w.entity, issue_date: ISSUED, ...values }),
    });
    return id;
  };
  /** What a posting writes on a draft. */
  const posted = (w: DocumentWorld) =>
    byId(w.invoice, {
      status: 'posted',
      number: `F-${newId()}`,
      posted_at: `${ISSUED}T10:00:00.000Z`,
      posted_by: actor.userId,
    });
  /** A posting as the app does it: the document, the period, the system columns. */
  const post = async (c: SystemCtx, w: DocumentWorld, id: string, entityId: string) => {
    const row = await lockDocument(c, w.invoice.id, id);
    await assertPeriodOpen(c.tx, entityId, 'sales', ISSUED, fieldOf(w.invoice, 'issue_date').id);
    await writeSystemColumns(c, w.invoice.id, id, posted(w));
    return row?.id;
  };
  const statusOf = async (w: DocumentWorld, id: string) =>
    (await w.everything(w.invoice, id)).row?.status;

  describe('the writes', () => {
    it.each(['rt_invoice_line', 'rt_invoice_tax'])(
      'part 15 case 5: as the client role in A, a row of %s naming an invoice of B is DOCUMENT_PARENT, as an unknown id is',
      async (table) => {
        const [mine, draftOfB, postedOfB] = [await a.draft(), await b.draft(), await b.draft()];
        await b.post(postedOfB);
        const before = await holdingsOf(b);
        const got = await inTenant('client', a.tenant.target, a.tenant.tenantId, async (c) => {
          // The tax rows are the system's: with its setting on, only the parent is left to refuse.
          await c.query(`select set_config('erp.document_write', 'on', true)`);
          const rowFor = (invoice: string) =>
            ({
              ...tenantRows[table]?.(a.tenant.tenantId).row,
              id: newId(),
              invoice_id: invoice,
            }) as never;
          const own = rowFor(mine) as { id: string };
          const inserts = [await putOutcome(c, table, own as never)];
          const moves: string[] = [];
          for (const invoice of [draftOfB, postedOfB, newId()]) {
            inserts.push(await putOutcome(c, table, rowFor(invoice)));
            moves.push(
              await outcome(c, `update tenant.${table} set invoice_id = $2 where id = $1`, [
                own.id,
                invoice,
              ]),
            );
          }
          // The control: the row that is asked to move is there and may be written.
          await must(c, `update tenant.${table} set invoice_id = $2 where id = $1`, [own.id, mine]);
          return { inserts, moves };
        });
        const refused = ['DOCUMENT_PARENT', 'DOCUMENT_PARENT', 'DOCUMENT_PARENT'];
        expect(got).toEqual({ inserts: [OK, ...refused], moves: refused });
        expect(changed(before, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);
      },
    );

    it('part 15 case 5: through the record store a line on an invoice of B is the document_parent of an unknown id', async () => {
      const mine = await a.draft();
      const line = await a.addLine(mine);
      const [draftOfB, postedOfB] = [await b.draft(), await b.draft()];
      await b.post(postedOfB);
      const [beforeA, beforeB] = [await holdingsOf(a), await holdingsOf(b)];
      const parent = fieldOf(a.line, 'invoice').id;
      for (const invoice of [draftOfB, postedOfB, newId()]) {
        const move = a.store.update(a.line.id, line, {
          expectedVersion: 1,
          values: byId(a.line, { invoice }),
        });
        expect(await outcomeOf(move)).toEqual(issue(parent, 'document_parent'));
        expect(await outcomeOf(a.addLine(invoice))).toEqual(issue(parent, 'document_parent'));
      }
      expect(changed(beforeA, await holdingsOf(a)), 'what of tenant A changed').toEqual([]);
      expect(changed(beforeB, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);
    });

    it("part 15 case 5: B's lock of the same company id, area and day does not close A's period", async () => {
      const entity = newId();
      for (const w of [a, b]) await companyIn(w, entity);
      const [ofA, ofB] = [
        await a.draft({ legal_entity: entity }),
        await b.draft({ legal_entity: entity }),
      ];
      const beforeA = await holdingsOf(a);
      for (const area of ['sales', 'all']) {
        const lock = { legalEntityId: entity, area, through: '2026-03-31' };
        await lockPeriod({ db: b.db, actor }, lock);
      }
      expect(changed(beforeA, await holdingsOf(a)), 'what of tenant A changed').toEqual([]);

      const beforeB = await holdingsOf(b);
      // The application's rule and the guard of the table, each alone.
      const asks = (w: DocumentWorld) =>
        outcomeOf(
          asSystem(w, ({ tx }) => assertPeriodOpen(tx, entity, 'sales', ISSUED, 'issue_date')),
        );
      const writes = (w: DocumentWorld, id: string) =>
        outcomeOf(asSystem(w, (c) => writeSystemColumns(c, w.invoice.id, id, posted(w))));
      expect(await asks(a)).toEqual({ value: undefined });
      expect(await writes(a, ofA)).toMatchObject({ value: { id: ofA } });
      expect(await statusOf(a, ofA)).toBe('posted');
      // The control: the same company id, area and day are closed in B.
      expect(await asks(b)).toEqual(issue('issue_date', 'period_locked'));
      expect(await writes(b, ofB)).toEqual(issue('id', 'period_locked'));
      expect(await statusOf(b, ofB)).toBe('draft');
      expect(changed(beforeB, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);
    });

    it("part 15 case 5: A's posting does not wait for a posting and a locking of B under the same ids", async () => {
      const [entity, invoice] = [newId(), newId()];
      for (const w of [a, b]) {
        await companyIn(w, entity);
        await draftIn(w, invoice, { legal_entity: entity });
      }
      const second = await b.draft({ legal_entity: entity });
      /** A wait for a lock ends the statement with 55P03. */
      const within = (tx: TenantWriteTx, time: string) =>
        tx.query(`select set_config('lock_timeout', $1, true)`, [time]);
      // B holds its invoice and its company as a posting and a locking do.
      const held = await hold(b, async (tx) => {
        await post({ tx, schema: b.schema, actor }, b, invoice, entity);
        await tx.query('select 1 from tenant.legal_entities where id = $1::uuid for update', [
          entity,
        ]);
      });
      try {
        // `hold` ends by `commit` alone, so B still holds them when these are answered.
        const got = await asSystem(a, async (c) => {
          await within(c.tx, '2s');
          const theirs = await lockDocument(c, a.invoice.id, second);
          return { theirs, posted: await post(c, a, invoice, entity) };
        });
        expect(got).toEqual({ theirs: null, posted: invoice });
        expect(await statusOf(a, invoice)).toBe('posted');
        // The control: another posting of B's company does wait.
        const waits = asSystem(b, async (c) => {
          await within(c.tx, '200ms');
          await post(c, b, second, entity);
        });
        await expect(waits).rejects.toMatchObject({ code: '55P03' });
      } finally {
        await held.commit();
      }
      expect(await statusOf(b, invoice)).toBe('posted');
    });
  });

  describe('the system writes', () => {
    const tax = (w: DocumentWorld, invoice: string) =>
      w.owner(async (c) => {
        const row = { ...tenantRows.rt_invoice_tax?.(w.tenant.tenantId).row, invoice_id: invoice };
        await c.query(`select set_config('erp.document_write', 'on', true)`);
        await put(c, 'rt_invoice_tax', { ...row, type_id: w.tax.id } as never);
        return String((row as { id?: unknown }).id);
      });

    it("part 15 case 5: lockDocument, readChildren and writeSystemColumns in A with B's ids find and change nothing", async () => {
      const [draft, closed] = [await b.draft(), await b.draft()];
      const lineOf = { draft: await b.addLine(draft), closed: await b.addLine(closed) };
      const taxOfB = await tax(b, draft);
      await b.post(closed);
      const [beforeA, beforeB] = [await holdingsOf(a), await holdingsOf(b)];

      const childrenOf = (c: SystemCtx, type: RecordTypeDef, id: string) =>
        readChildren(c, type.id, fieldOf(type, 'invoice').id, id);
      const NOTHING = { error: 'NotFoundError', message: 'record not found', issues: undefined };
      for (const id of [draft, closed, newId()]) {
        const read = await asSystem(a, async (c) => ({
          document: await lockDocument(c, a.invoice.id, id),
          lines: await childrenOf(c, a.line, id),
          taxes: await childrenOf(c, a.tax, id),
        }));
        expect(read).toEqual({ document: null, lines: [], taxes: [] });
      }
      const eur = { amount: 7, currency: 'EUR' };
      const attempts: [RecordTypeDef, string[], Sent][] = [
        [a.invoice, [draft, closed], { payment_state: 'paid', total: eur }],
        [a.line, [lineOf.draft, lineOf.closed], { net_amount: eur }],
        [a.tax, [taxOfB], { tax: eur }],
      ];
      for (const [type, ids, values] of attempts) {
        for (const id of [...ids, newId()]) {
          const write = asSystem(a, (c) => writeSystemColumns(c, type.id, id, byId(type, values)));
          expect(await outcomeOf(write), `${type.key} ${id}`).toEqual(NOTHING);
        }
      }
      expect(changedBesideTrail(beforeA, await holdingsOf(a))).toEqual([]);
      expect(changed(beforeB, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);

      // The control: in B the same ids are a document, its line and its tax row.
      const own = await asSystem(b, async (c) => ({
        document: (await lockDocument(c, b.invoice.id, draft))?.status,
        lines: (await childrenOf(c, b.line, draft)).map((r) => r.id),
        taxes: (await childrenOf(c, b.tax, draft)).map((r) => r.id),
      }));
      expect(own).toEqual({ document: 'draft', lines: [lineOf.draft], taxes: [taxOfB] });
    });

    it('part 15 case 5: under an id both tenants have, A reads and writes its own document and lines only', async () => {
      const invoice = newId();
      await draftIn(a, invoice, { note: 'of A' });
      await draftIn(b, invoice, { note: 'of B' });
      const [lineOfA, lineOfB] = [await a.addLine(invoice), await b.addLine(invoice)];
      const before = await holdingsOf(b);
      const net = { amount: 11, currency: 'EUR' };
      const got = await asSystem(a, async (c) => {
        const row = await lockDocument(c, a.invoice.id, invoice);
        const lines = await readChildren(c, a.line.id, fieldOf(a.line, 'invoice').id, invoice);
        await writeSystemColumns(c, a.line.id, lineOfA, byId(a.line, { net_amount: net }));
        await writeSystemColumns(c, a.invoice.id, invoice, byId(a.invoice, { net_total: net }));
        return {
          note: row?.values[fieldOf(a.invoice, 'note').id],
          lines: lines.map((r) => r.id),
        };
      });
      expect(got).toEqual({ note: 'of A', lines: [lineOfA] });
      expect((await a.everything(a.invoice, invoice)).row).toMatchObject({ net_total: 11 });
      expect((await a.everything(a.line, lineOfA)).row).toMatchObject({ net_amount: 11 });
      expect((await b.everything(b.line, lineOfB)).row).toMatchObject({ net_amount: null });
      expect(changed(before, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);
    });
  });

  describe('the stored files', () => {
    const inputFor = (documentId: string, text: string): StoreDocumentFileInput => ({
      typeId: a.invoice.id,
      documentId,
      kind: 'pdf',
      contentType: 'application/pdf',
      fileName: `${text}.pdf`,
      bytes: bytesOf(`%PDF ${text}`),
      usedFieldIds: [],
    });
    const store = (w: DocumentWorld, documentId: string, text: string) =>
      storeDocumentFile(w.db, actor, inputFor(documentId, text));
    /** The path of every object in the local store, `t/<tenant>/<file>`. */
    const objects = (dir: string): string[] =>
      readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile() && !e.name.includes('.'))
        .map((e) => `${e.parentPath}/${e.name}`.slice(dir.length + 1))
        .sort();
    /** A posted invoice under one id in both tenants. */
    const inBoth = async (): Promise<string> => {
      const id = newId();
      for (const w of [a, b]) {
        await draftIn(w, id);
        await w.post(id);
      }
      return id;
    };
    const textOf = async (w: DocumentWorld, fileId: string) => {
      const bytes = await objectStore()?.read({ tenantId: w.tenant.tenantId, fileId });
      return bytes ? Buffer.from(bytes).toString() : null;
    };

    it('part 15 case 7: storeDocumentFile in A writes the object and both rows under A only', async () => {
      const dir = useLocalStore();
      const id = await inBoth();
      const [beforeA, beforeB] = [await holdingsOf(a), await holdingsOf(b)];
      const render = await store(a, id, 'of A');

      expect(objects(dir)).toEqual([`t/${a.tenant.tenantId}/${render.fileId}`]);
      expect(await textOf(a, render.fileId)).toBe('%PDF of A');
      expect(await textOf(b, render.fileId)).toBeNull();
      expect(changedBesideTrail(beforeA, await holdingsOf(a)).sort()).toEqual([
        'tenant.document_renders',
        'tenant.file_objects',
      ]);
      expect(changed(beforeB, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);
      expect(await documentRenders(b.db, id)).toEqual([]);
      // The first file of a kind is the only one, per tenant: A's does not take B's place.
      const theirs = await store(b, id, 'of B');
      expect(await documentRenders(a.db, id)).toEqual([render]);
      expect(await documentRenders(b.db, id)).toEqual([theirs]);
    });

    it("part 15 case 7: with B's document id it is not_posted, as an unknown id is, and nothing is written in either tenant", async () => {
      const dir = useLocalStore();
      const [closed, draft, own] = [await b.draft(), await b.draft(), await a.draft()];
      await b.post(closed);
      const [beforeA, beforeB] = [await holdingsOf(a), await holdingsOf(b)];
      for (const id of [closed, draft, own, newId()]) {
        expect(await outcomeOf(store(a, id, 'taken'))).toEqual(issue('documentId', 'not_posted'));
      }
      expect(objects(dir)).toEqual([]);
      expect(changed(beforeA, await holdingsOf(a)), 'what of tenant A changed').toEqual([]);
      expect(changed(beforeB, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);
      // The control: B stores a file of the same document.
      expect(await store(b, closed, 'of B')).toMatchObject({ documentId: closed });
    });

    it("part 15 case 7: B's stored files are invisible in A", async () => {
      useLocalStore();
      const [shared, alone] = [await inBoth(), await b.draft()];
      await b.post(alone);
      const renders = [await store(b, shared, 'shared'), await store(b, alone, 'alone')];
      /** The rows of these files a statement of the client role finds in `w`. */
      const rowsIn = (w: DocumentWorld) =>
        inTenant('client', w.tenant.target, w.tenant.tenantId, async (c) => {
          const [files, documents] = [renders.map((r) => r.fileId), [shared, alone]];
          const found = await c.query<{ id: string }>(
            `select id::text as id from tenant.document_renders
              where file_id = any($1::uuid[]) or document_id = any($2::uuid[])
             union all
             select id::text from tenant.file_objects
              where id = any($1::uuid[]) or record_id = any($2::uuid[])`,
            [files, documents],
          );
          return found.map((r) => r.id).sort();
        });
      for (const render of renders) {
        expect(await documentRenders(a.db, render.documentId)).toEqual([]);
        expect(await textOf(a, render.fileId)).toBeNull();
        expect(await documentRenders(b.db, render.documentId)).toEqual([render]);
      }
      expect(await rowsIn(a)).toEqual([]);
      expect(await rowsIn(b)).toEqual(renders.flatMap((r) => [r.id, r.fileId]).sort());
    });
  });
});

describe('part 15: finance.periods with a company of another tenant', () => {
  const app = testApp();
  type Side = InvoiceWorkspace<'admin'>;
  let a: Side;
  let b: Side;
  beforeAll(async () => {
    const side = () =>
      invoiceWorkspace({ roles: { admin: { customize: true } }, features: ['finance.periods'] });
    [a, b] = await Promise.all([side(), side()]);
  }, 120_000);
  afterAll(async () => {
    for (const w of [a, b]) if (w) await purgeTenant(w.tenantId);
  }, 60_000);

  const holdingsOf = (w: Side) => holdings(w.tenantId, w.members.admin.userId);
  const call = (w: Side, path: string, input?: unknown) =>
    callAs(
      app,
      { host: w.host, cookie: w.members.admin.session.cookie },
      `finance.periods.${path}`,
      input,
    );
  /** An area only B locks, which no answer to A may name. */
  const AREA_OF_B = 'only_of_b';
  /** A new company of `w` whose days up to the end of 2025 are closed for `areas`. */
  const lockedCompany = async (w: Side, ...areas: string[]): Promise<string> => {
    const id = await addEntity(w, `C${newId().slice(-6).toUpperCase()}`);
    for (const area of areas) {
      const lock = await call(w, 'lock', { legalEntityId: id, area, through: '2025-12-31' });
      expect(lock.status, JSON.stringify(lock.data)).toBe(200);
    }
    return id;
  };

  it.each([
    ['lock', { through: '2026-01-31' }],
    ['reopen', { through: '2025-06-30', reason: 'k1', expectedVersion: 1 }],
  ])(
    "part 15 case 6: finance.periods.%s in A with B's company is the NOT_FOUND of an unknown one",
    async (path, input) => {
      const [mine, theirs] = [await lockedCompany(a, 'sales'), await lockedCompany(b, 'sales')];
      const [beforeA, beforeB] = [await holdingsOf(a), await holdingsOf(b)];
      const sent = (legalEntityId: string) =>
        call(a, path, { legalEntityId, area: 'sales', ...input });
      const refused = await sent(theirs);
      expect(refused).toEqual(await sent(newId()));
      expect(refused).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
      expect(JSON.stringify(refused)).not.toContain(theirs);
      expect(changed(beforeA, await holdingsOf(a)), 'what of tenant A changed').toEqual([]);
      expect(changed(beforeB, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);
      // The control: A's own company in its place is taken.
      expect(await sent(mine)).toMatchObject({
        status: 200,
        data: { legalEntityId: mine, lockedThrough: input.through, version: 2 },
      });
    },
  );

  it("part 15 case 6: finance.periods.list in A with B's company is empty and no answer names B's locks", async () => {
    const [mine, theirs] = [
      await lockedCompany(a, 'sales'),
      await lockedCompany(b, 'sales', AREA_OF_B),
    ];
    const before = await holdingsOf(b);
    const asked = await call(a, 'list', { legalEntityId: theirs });
    expect(asked).toMatchObject({ status: 200, data: { locks: [] } });
    expect(asked).toEqual(await call(a, 'list', { legalEntityId: newId() }));
    const all = await call(a, 'list');
    const locks = (all.data as { locks: { legalEntityId: string }[] }).locks;
    expect(locks.map((l) => l.legalEntityId)).toContain(mine);
    for (const answer of [asked, all]) {
      expect(JSON.stringify(answer.data)).not.toContain(theirs);
      expect(JSON.stringify(answer.data)).not.toContain(AREA_OF_B);
    }
    expect(changed(before, await holdingsOf(b)), 'what of tenant B changed').toEqual([]);
    // The control: B sees both locks and its own area.
    expect(await call(b, 'list', { legalEntityId: theirs })).toMatchObject({
      data: {
        locks: [{ area: AREA_OF_B }, { area: 'sales' }],
        areas: expect.arrayContaining([AREA_OF_B]),
      },
    });
  });
});
