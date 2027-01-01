// The payments of the invoices of a deleted tenant (track T15I, step T15IS17b; Q15.61): every row of
// `tenant.invoicing_payments`, voided ones too, stands in the ops store before anything of the tenant is
// removed, or nothing is. What comes or changes at each moment until the tenant's writes end is in the
// last writing; a writing that is stopped anywhere has every row once; the years count as those of the
// posted documents. The mechanism itself, on another table: refunds.test.ts, "the rows of the tables a deletion keeps".
import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fingerprint, rowCounts, tenantTables } from '../../../db/test/lifecycle/support.ts';
import '../../src/index.ts';
import { createRetainedExpiry } from '../../src/lifecycle/archive.ts';
import { createDeleteRunner, type DeleteRunnerOptions } from '../../src/lifecycle/delete.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { type OpsStore, opsStore } from '../../src/lifecycle/ops-store.ts';
import { RETAINED_ON_DELETION } from '../../src/lifecycle/retained.ts';
import {
  inTenant,
  newTenant,
  operationRow,
  type PostedDocument,
  plantAudit,
  plantInvoice,
  plantPayment,
  plantPosted,
  plantVoid,
  platformCount,
  quietly,
  registered,
  retainedLines,
  runToEnd,
  setStatus,
  storeTenantFile,
  stubStores,
} from './delete-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const seams = vi.hoisted(() => ({
  /** Called with the answer of every read of a tenant's own database, before the reader has it. */
  afterRead: null as ((tenantId: string, answer: unknown) => Promise<void> | void) | null,
  /** Called right after a file of the ops store was finished, before anybody hears of it. */
  afterFinish: null as ((key: string) => void) | null,
}));
afterEach(() => {
  seams.afterRead = null;
  seams.afterFinish = null;
});
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    getTenantDb: (...args: Parameters<typeof real.getTenantDb>) => {
      const db = real.getTenantDb(...args);
      // Only a handle of `getTenantDb` itself may write.
      if (!seams.afterRead) return db;
      const read: typeof db.read = async (...of) => {
        const answer = await db.read(...of);
        await seams.afterRead?.(args[0], answer);
        return answer;
      };
      return { ...db, read };
    },
  };
});
vi.mock('../../src/lifecycle/ops-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/lifecycle/ops-store.ts')>();
  return {
    ...real,
    opsStore: () => {
      const store = real.opsStore();
      if (store?.kind !== 'local') return store;
      const promotePending: typeof store.promotePending = async (...args) => {
        await store.promotePending(...args);
        seams.afterFinish?.(args[0]);
      };
      return { ...store, promotePending };
    },
  };
});

let stores: ReturnType<typeof stubStores>;
beforeAll(() => {
  stores = stubStores();
});

const sql = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));

type Row = Record<string, unknown>;
const byId = (rows: Row[]): Row[] =>
  [...rows].sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1));

/** The payments of the tenant as the database holds them, whole. */
const inDatabase = (tenantId: string): Promise<Row[]> =>
  inTenant(tenantId, async (q) =>
    byId(
      (
        await q(
          `select to_jsonb(p)::text as line from tenant.invoicing_payments p
            where p.tenant_id = $1::uuid`,
          [tenantId],
        )
      ).map((r) => JSON.parse(String(r.line)) as Row),
    ),
  );

/** The registered files of the tenant's payments, of one deletion when it is named. */
const filesOf = async (tenantId: string, operationId = '') =>
  (await registered(tenantId)).filter(
    (f) => f.kind === 'payments' && f.object_key.includes(operationId),
  );

/** What the files of each writing hold, by its number; every file is as it was registered. */
async function passes(tenantId: string, operationId: string): Promise<Record<string, Row[]>> {
  const out: Record<string, Row[]> = {};
  for (const f of await filesOf(tenantId, operationId)) {
    const name = new RegExp(
      `^retained/${tenantId}/payments/(\\d{4}-\\d{2})-deletion-${operationId}-rows-(\\d+)\\.jsonl\\.gz$`,
    ).exec(f.object_key);
    if (!name) throw new Error(`not a file of the payments: ${f.object_key}`);
    const bytes = (await (opsStore() as OpsStore).read(f.object_key)) as Uint8Array;
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(f.sha256);
    const lines = await retainedLines(f.object_key);
    expect(lines).toHaveLength(Number(f.rows));
    for (const line of lines) expect(String(line.created_at).slice(0, 7)).toBe(name[1]);
    const pass = name[2] as string;
    out[pass] = byId([...(out[pass] ?? []), ...lines]);
  }
  return out;
}

const certified = async (tenantId: string) => {
  const [row] = await sql<{
    rows: Record<string, number>;
    retained: { key: string; rows: number; bytes: number; sha256: string }[];
  }>('select rows, retained from platform.deletion_certificates where tenant_id = $1::uuid', [
    tenantId,
  ]);
  if (!row) throw new Error('no certificate');
  return row;
};
/** The certificate names every file of the payments, each once. */
async function expectCertified(tenantId: string): Promise<void> {
  const { retained } = await certified(tenantId);
  const files = await filesOf(tenantId);
  expect(files.length).toBeGreaterThan(0);
  for (const f of files) {
    expect(retained.filter((r) => r.key === f.object_key)).toEqual([
      { key: f.object_key, rows: Number(f.rows), bytes: Number(f.bytes), sha256: f.sha256 },
    ]);
  }
}

const folderOf = (tenantId: string): string =>
  join(stores.opsDir, 'retained', tenantId, 'payments');
const askedByStaff = async (tenantId: string): Promise<string> =>
  (await createOperation(tenantId, 'delete', { requestedBy: newId() })).id;
let runs = 0;
const go = (id: string, options: DeleteRunnerOptions = {}, more: { maxRuns?: number } = {}) => {
  runs += 1;
  return quietly(() =>
    runToEnd(id, {
      runner: createDeleteRunner({
        onlyTables: ['file_objects', 'invoicing_payments'],
        cancelSubscriptions: false,
        ...options,
      }),
      base: new Date(Date.now() + runs * 3_600_000),
      ...more,
    }),
  );
};

/** A closed tenant with a posted invoice and the ids of two payments of it, made in one month. */
async function payingTenant(label: string): Promise<PostedDocument & { payments: string[] }> {
  const { tenantId } = await newTenant(label);
  const on = await plantPosted(tenantId);
  const payments = [
    await plantPayment(on, { at: '2026-03-20T10:00:00.123456Z' }),
    await plantPayment(on, { at: '2026-03-20T10:00:00.123456Z' }),
  ];
  return { ...on, payments };
}
const first = (on: { payments: string[] }): string => on.payments[0] as string;

/** A line of a payment as the deletion reads it: a page, or the look for the next file. */
const paymentLines = (answer: unknown): number =>
  Array.isArray(answer)
    ? answer.filter((r: Row) => typeof r.line === 'string' && r.line.includes('"void_reason"'))
        .length
    : 0;

describe('a deletion by staff of a tenant with payments', () => {
  it('keeps each once and whole, a voided one too, and none of another tenant', async () => {
    const [{ tenantId }, other] = [await newTenant('dpa'), await newTenant('dpb', 'active')];
    const invoice = await plantPosted(tenantId);
    await plantPosted(tenantId, 'credit_note');
    await plantInvoice(tenantId, 'draft');
    const counts = await plantPayment(invoice, { at: '2026-03-31T23:59:59.999999Z' });
    const voided = await plantPayment(invoice, { at: '2026-04-01T00:00:00Z' });
    await plantVoid(invoice, voided);
    await plantPayment(await plantPosted(other.tenantId));
    const tables = await tenantTables('tenant');
    const untouched = await fingerprint('tenant', other.tenantId, tables);
    const expected = await inDatabase(tenantId);
    expect(expected.map((r) => [r.id, r.voided_at !== null])).toEqual(
      expect.arrayContaining([
        [counts, false],
        [voided, true],
      ]),
    );

    const id = await askedByStaff(tenantId);
    const { state } = await go(id, {
      afterPhase: async (next) => {
        // They are there, and registered, before the first removal.
        if (next === 'objects') expect((await passes(tenantId, id))['1']).toEqual(expected);
      },
    });
    expect(state).toBe('done');
    expect(await passes(tenantId, id)).toEqual({ 1: expected });
    expect((await filesOf(tenantId)).map((f) => f.object_key)).toEqual([
      `retained/${tenantId}/payments/2026-03-deletion-${id}-rows-1.jsonl.gz`,
      `retained/${tenantId}/payments/2026-04-deletion-${id}-rows-1.jsonl.gz`,
    ]);
    await expectCertified(tenantId);
    expect((await certified(tenantId)).rows).toMatchObject({ invoicing_payments: 2 });
    // The posted documents have files of their own, without the draft.
    const documents = (await registered(tenantId)).filter((f) => f.kind === 'documents');
    expect(documents.reduce((n, f) => n + Number(f.rows), 0)).toBe(2);
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await fingerprint('tenant', other.tenantId, tables)).toEqual(untouched);
    expect(await registered(other.tenantId)).toEqual([]);
  }, 60_000);

  it('without payments: no file and no folder for them', async () => {
    const { tenantId } = await newTenant('dpn');
    await plantPosted(tenantId);
    const id = await askedByStaff(tenantId);
    let lines = 0;
    const { state } = await go(id, {
      afterLine: () => {
        lines += 1;
      },
    });
    expect([state, lines]).toEqual(['done', 1]);
    expect(await filesOf(tenantId)).toEqual([]);
    expect(existsSync(folderOf(tenantId))).toBe(false);
  }, 30_000);
});

describe('a payment that comes or changes before the writes of the tenant end', () => {
  type On = PostedDocument & { payments: string[] };
  const changes: [string, boolean, (on: On) => Promise<unknown>][] = [
    ['a payment', false, (on) => plantPayment(on)],
    ['a void', false, (on) => plantVoid(on, first(on))],
    ['a payment without its invoice', true, (on) => plantPayment(on, { alone: true })],
    ['a void without its invoice', true, (on) => plantVoid(on, first(on), { alone: true })],
  ];
  const moments = ['before their first page', 'before the documents', 'after the mark'] as const;
  it.each(
    changes.flatMap(([what, alone, change]) =>
      moments.map((moment) => ({ what, moment, alone, change })),
    ),
  )(
    '$what $moment is in the last writing',
    async ({ moment, alone, change }) => {
      const on = await payingTenant('dpl');
      const { tenantId } = on;
      const before = await inDatabase(tenantId);
      const id = await askedByStaff(tenantId);
      let after: Row[] | null = null;
      const once = async () => {
        if (after) return;
        await change(on);
        after = await inDatabase(tenantId);
      };
      let lines = 0;
      seams.afterRead = async (of, answer) => {
        if (moment !== 'before their first page' || of !== tenantId) return;
        // The standing was read and nobody has it yet; the pages come after it.
        const standing = answer !== null && typeof answer === 'object' && !Array.isArray(answer);
        if (standing && 'invoicing_payments' in answer) await once();
      };
      const { state } = await go(id, {
        afterPhase: async (next) => {
          if (moment === 'before the documents' && next === 'documents') await once();
        },
        afterLine: async () => {
          lines += 1;
          if (moment === 'after the mark') await once();
        },
      });
      expect(after).not.toBeNull();
      expect(after).not.toEqual(before);
      expect(state).toBe('done');
      // The documents are compared first: with its invoice, right after the mark, it goes back twice.
      expect(lines).toBe(moment === 'after the mark' && !alone ? 3 : 2);
      expect(await passes(tenantId, id)).toEqual({
        1: moment === 'before their first page' ? after : before,
        2: after,
      });
      await expectCertified(tenantId);
    },
    60_000,
  );

  it.each([
    ['with its invoice', 'documents_incomplete', false],
    ['without its invoice', 'kept_rows_changed', true],
  ])(
    'a payment %s at every line: %s, nothing removed, open for writes',
    async (_what, code, alone) => {
      const on = await payingTenant('dpi');
      const { tenantId } = on;
      await storeTenantFile(stores.objects, tenantId, 'a stored file');
      const id = await askedByStaff(tenantId);
      let lines = 0;
      const { state } = await go(id, {
        afterLine: async () => {
          lines += 1;
          await plantPayment(on, { alone });
        },
      });
      expect([state, lines]).toEqual(['failed', 3]);
      const row = await operationRow(id);
      expect(row?.error_code).toBe(code);
      expect(row?.cursor.removalStartedAt ?? null).toBeNull();
      const counted = { invoicing_payments: 5, rt_invoice: 1, file_objects: 1 };
      expect(await rowCounts('tenant', tenantId, Object.keys(counted))).toEqual(counted);
      expect(existsSync(join(stores.objectsDir, 't', tenantId))).toBe(true);
      expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(1);
      // As the app writes.
      await plantVoid(on, await plantPayment(on));
      expect(await inDatabase(tenantId)).toHaveLength(6);
    },
    60_000,
  );
});

/**
 * Stops writing number `pass` of the payments once: with one row of two saved in the file (`middle`), or
 * right after the file was finished and before it is registered (`finish`). Pages of one row.
 */
function stopIn(tenantId: string, pass: number, where: 'middle' | 'finish') {
  const at = { pass: 1, stopped: false };
  let reads = 0;
  const stop = () => {
    at.stopped = true;
    throw new Error('test stop');
  };
  seams.afterRead = (of, answer) => {
    if (at.stopped || where !== 'middle' || of !== tenantId || at.pass !== pass) return;
    if (paymentLines(answer) === 0) return;
    reads += 1;
    // The look for the first row, the page with it, and the page after that one was saved.
    if (reads === 3) stop();
  };
  seams.afterFinish = (key) => {
    if (at.stopped || where !== 'finish') return;
    if (key.startsWith(`retained/${tenantId}/payments/`) && key.includes(`-rows-${pass}.`)) stop();
  };
  return at;
}
const cursorIn = async (id: string) =>
  (await operationRow(id))?.cursor as {
    keep: { pass: number; run: { file: { rows: number; ended?: true } | null } } | null;
  };

describe('a writing of the payments that is stopped', () => {
  it.each([
    [1, 'middle'],
    [1, 'finish'],
    [2, 'middle'],
    [2, 'finish'],
  ] as const)(
    'in writing %i, %s of the file: it goes on, both have every row once',
    async (pass, where) => {
      const on = await payingTenant('dps');
      const { tenantId } = on;
      const audit = newId();
      await plantAudit(tenantId, [
        { table: 'audit_log_v2', id: audit, at: '2026-03-05T10:00:00Z' },
      ]);
      const before = await inDatabase(tenantId);
      let after: Row[] = [];
      const id = await askedByStaff(tenantId);
      const at = stopIn(tenantId, pass, where);
      const options: DeleteRunnerOptions = {
        pageSize: 1,
        afterLine: async () => {
          at.pass += 1;
          if (at.pass !== 2) return;
          await plantVoid(on, first(on), { alone: true });
          after = await inDatabase(tenantId);
        },
      };
      expect((await go(id, options, { maxRuns: 1 })).state).toBe('running');
      expect(at.stopped).toBe(true);
      const { keep } = await cursorIn(id);
      expect(keep?.pass).toBe(pass);
      expect(keep?.run.file?.rows).toBe(where === 'middle' ? 1 : 2);
      expect(keep?.run.file?.ended).toBe(where === 'middle' ? undefined : true);

      expect((await go(id, options)).state).toBe('done');
      expect(await passes(tenantId, id)).toEqual({ 1: before, 2: after });
      expect(after).not.toEqual(before);
      expect((await filesOf(tenantId)).map((f) => f.object_key)).toEqual(
        [1, 2].map(
          (n) => `retained/${tenantId}/payments/2026-03-deletion-${id}-rows-${n}.jsonl.gz`,
        ),
      );
      expect(readdirSync(folderOf(tenantId))).toHaveLength(2);
      await expectCertified(tenantId);
      // The audit log is written once, however often the payments are.
      const audits = (await registered(tenantId)).filter(
        (f) => f.kind === 'audit' && f.object_key.includes('/audit/2026-03'),
      );
      expect(audits.map((f) => f.object_key)).toEqual([
        `retained/${tenantId}/audit/2026-03-deletion-${id}.jsonl.gz`,
      ]);
      expect((await retainedLines(audits[0]?.object_key as string)).map((l) => l.id)).toEqual([
        audit,
      ]);
    },
    60_000,
  );

  it.each([['middle'], ['finish']] as const)(
    'and opened again, %s of the file: an unfinished one is taken away, a finished one registered',
    async (where) => {
      const { tenantId } = await payingTenant('dpq');
      const id = await askedByStaff(tenantId);
      const at = stopIn(tenantId, 1, where);
      expect((await go(id, { pageSize: 1 }, { maxRuns: 1 })).state).toBe('running');
      expect(at.stopped).toBe(true);
      expect(readdirSync(folderOf(tenantId))).toHaveLength(1);
      await setStatus(tenantId, 'active');
      expect((await go(id)).state).toBe('cancelled');
      expect(readdirSync(folderOf(tenantId))).toHaveLength(where === 'middle' ? 0 : 1);
      expect(await yearsOf(tenantId)).toEqual(
        where === 'middle'
          ? []
          : [{ month: '2026-03', counted: '2028-01-01', expires: '2035-01-01' }],
      );
      expect(await inDatabase(tenantId)).toHaveLength(2);
    },
    30_000,
  );
});

/** From when the years of the tenant's files of `kind` count, and until when they are kept. */
const yearsOf = (tenantId: string, kind = 'payments') =>
  sql<{ month: string; counted: string | null; expires: string }>(
    `select to_char(period_from at time zone 'UTC', 'YYYY-MM') as month,
            to_char(counted_from at time zone 'UTC', 'YYYY-MM-DD') as counted,
            to_char(expires_at at time zone 'UTC', 'YYYY-MM-DD') as expires
       from platform.retained_archives
      where tenant_id = $1::uuid and kind = $2 and removed_at is null
      order by period_from, object_key`,
    [tenantId, kind],
  );

describe('how long the payments are kept', () => {
  it.each([
    [7, 'as they were'],
    [9, 'changed while it runs'],
  ])(
    '%i years, %s, from the end of the year after the payment was made; then the file goes',
    async (years, how) => {
      const { tenantId } = await newTenant('dpe');
      const on = await plantPosted(tenantId);
      await plantPayment(on, { at: '2025-12-31T23:59:59.999999Z' });
      await plantPayment(on, { at: '2026-01-01T00:00:00Z' });
      await plantAudit(tenantId, [
        { table: 'audit_log_v2', id: newId(), at: '2026-03-05T10:00:00Z' },
      ]);
      const id = await askedByStaff(tenantId);
      const { state } = await go(id, {
        afterPhase: async (next) => {
          // The deletion has read the years; no file is begun.
          if (next !== 'retain' || how === 'as they were') return;
          await sql(
            `insert into platform.tenant_retention (tenant_id, audit_keep_years, reason, updated_by)
             values ($1, $2, 'asked by the tenant', $3)`,
            [tenantId, years, newId()],
          );
        },
      });
      expect(state).toBe('done');
      const [december, january] = [
        { month: '2025-12', counted: '2027-01-01', expires: `${2027 + years}-01-01` },
        { month: '2026-01', counted: '2028-01-01', expires: `${2028 + years}-01-01` },
      ];
      expect(await yearsOf(tenantId)).toEqual([december, january]);
      // The audit log as before: from the end of its month.
      expect((await yearsOf(tenantId, 'audit'))[0]).toEqual({
        month: '2026-03',
        counted: null,
        expires: `${2026 + years}-04-01`,
      });

      const expire = (now: string) =>
        createRetainedExpiry()({
          now: new Date(now),
          left: () => 60_000,
          cursorPrefix: 't15i_payments',
          tenantIds: [tenantId],
        });
      await expire(`${2026 + years}-12-31T23:59:59Z`);
      expect(await yearsOf(tenantId)).toEqual([december, january]);
      expect(readdirSync(folderOf(tenantId))).toHaveLength(2);
      await expire(`${2027 + years}-01-01T00:00:01Z`);
      expect(await yearsOf(tenantId)).toEqual([january]);
      await expire(`${2027 + years}-12-31T23:59:59Z`);
      expect(readdirSync(folderOf(tenantId))).toEqual([`2026-01-deletion-${id}-rows-1.jsonl.gz`]);
      await expire(`${2028 + years}-01-01T00:00:01Z`);
      expect(await yearsOf(tenantId)).toEqual([]);
      expect(readdirSync(folderOf(tenantId))).toEqual([]);
    },
    60_000,
  );
});

describe('a deletion begun before', () => {
  it.each(['before the line', 'after the mark'])(
    'by the release before, stopped %s: it goes back and keeps the payments',
    async (where) => {
      const { tenantId } = await payingTenant('dpz');
      const expected = await inDatabase(tenantId);
      const id = await askedByStaff(tenantId);
      const stop = () => {
        throw new Error('test stop');
      };
      // That release had no table on its list.
      await go(
        id,
        {
          retainedTables: [],
          ...(where === 'after the mark'
            ? { afterLine: stop }
            : { afterPhase: (next) => (next === 'objects' ? stop() : undefined) }),
        },
        { maxRuns: 1 },
      );
      const row = await operationRow(id);
      expect(row?.cursor).toMatchObject({ phase: 'objects', keep: null, filesRemoved: null });
      expect(row?.cursor.removalStartedAt !== null).toBe(where === 'after the mark');
      expect(await filesOf(tenantId)).toEqual([]);

      expect((await go(id)).state).toBe('done');
      expect(await passes(tenantId, id)).toEqual({ 1: expected });
      await expectCertified(tenantId);
    },
    60_000,
  );

  it('and failed half-way: what it had removed is in its own files, which the certificate names', async () => {
    const on = await payingTenant('dpf');
    const { tenantId } = on;
    const all = await inDatabase(tenantId);
    const before = await askedByStaff(tenantId);
    // No storage for the tail of the audit log: it ends past its line.
    const { state } = await go(before, {
      afterPhase: (next) => {
        if (next === 'purge') vi.stubEnv('APP_ENV', 'production');
      },
    });
    vi.stubEnv('APP_ENV', 'test');
    expect(state).toBe('failed');
    // As if it had removed one of them: only the database's owner still can.
    await inTenant(tenantId, (q) =>
      q('delete from tenant.invoicing_payments where tenant_id = $1::uuid and id = $2::uuid', [
        tenantId,
        first(on),
      ]),
    );
    const id = await askedByStaff(tenantId);
    expect((await go(id)).state).toBe('done');
    expect(await passes(tenantId, before)).toEqual({ 1: all });
    expect(await passes(tenantId, id)).toEqual({ 1: all.filter((r) => r.id !== first(on)) });
    expect(await filesOf(tenantId)).toHaveLength(2);
    await expectCertified(tenantId);
  }, 60_000);
});

describe('the check of the kinds in a migrated database', () => {
  const insert = (kind: string) =>
    withConn('migrator', 'platform', async (c) => {
      const tenantId = newId();
      await c.query('begin');
      try {
        await c.query(
          `insert into platform.retained_archives
             (id, tenant_id, kind, source, period_from, period_to, object_key, rows, bytes, sha256, expires_at)
           values ($1::uuid, $2::uuid, $3, 'deletion', '2026-03-01Z', '2026-04-01Z', $4, 1, 1, $5,
                   '2035-01-01Z')`,
          [
            newId(),
            tenantId,
            kind,
            `retained/${tenantId}/${kind}/2026-03.jsonl.gz`,
            'a'.repeat(64),
          ],
        );
      } finally {
        await c.query('rollback');
      }
    });

  it('takes every kind a deletion writes and refuses another', async () => {
    const kinds = [
      'audit',
      'documents',
      'documentfiles',
      ...RETAINED_ON_DELETION.map((t) => t.kind),
    ];
    expect(kinds).toEqual(
      expect.arrayContaining(['adsfunds', 'adscharges', 'adsrefunds', 'payments']),
    );
    for (const kind of kinds) await insert(kind);
    await expect(insert('nosuchkind')).rejects.toMatchObject({
      code: '23514',
      constraint_name: 'retained_archives_kind_check',
    });
  });
});
