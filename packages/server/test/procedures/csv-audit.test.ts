// The audit of `records.exportCsv` (step T10BS05; docs/design/part-10.md 2.27): each export writes
// one audit row and one event `records.exported` with `{ typeId, rows, truncated }` (identifiers
// and counts only, never a value of a record), as the person who exported; a refused export (an
// unknown type, a type the caller may not read, a query over the guard's limits) writes nothing; a
// truncated export says so. The truncation needs more than `EXPORT_MAX_ROWS` rows: a seam of the
// record store answers pages of made-up rows for one export instead of seeding 50,001 records.
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import type * as RecordsModule from '@erp/records';
import type { ListQuery, RecordRow } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { EXPORT_MAX_ROWS } from '../../src/procedures/csv.ts';
import { testApp } from '../../src/testing.ts';
import { inTenant } from '../print/support.ts';
import { answer, crmWorkspace, DEAL, type Member, NAME, STAGE, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** A seam of the record store: with `rows` > 0, `list` of deals answers that many made-up rows. */
const fake = vi.hoisted(() => ({ rows: 0 }));
vi.mock('@erp/records', async (importOriginal) => {
  const real = await importOriginal<typeof RecordsModule>();
  return {
    ...real,
    createRecordStore: (deps: Parameters<typeof real.createRecordStore>[0]) => {
      const store = real.createRecordStore(deps);
      return {
        ...store,
        list: (query: ListQuery) => {
          if (fake.rows === 0 || query.typeId !== DEAL) return store.list(query);
          const start = query.cursor ? Number(query.cursor) : 0;
          const end = Math.min(fake.rows, start + (query.limit ?? 50));
          const rows = Array.from({ length: end - start }, (_, i) => ({
            id: newId(),
            typeId: DEAL,
            ownerId: null,
            createdAt: '2026-01-01T00:00:00.000Z',
            createdBy: null,
            updatedAt: '2026-01-01T00:00:00.000Z',
            updatedBy: null,
            version: 1,
            values: { [NAME]: `Made-up ${start + i}` },
          })) as RecordRow[];
          return Promise.resolve({ rows, nextCursor: end < fake.rows ? String(end) : null });
        },
      };
    },
  };
});

interface Exported {
  csv: string;
  rows: number;
  truncated: boolean;
}
interface AuditRow {
  actor_user_id: string | null;
  object_kind: string;
  object_id: string;
  detail: unknown;
}

let ws: Workspace;
const app = testApp();
const as = (m: Member) => app.as(m.session, ws.host);
/** The made-up name every deal of this file starts with. */
const MARK = `Csv audit ${newId().slice(-6)}`;
const ours = { v: 1, root: { op: 'startsWith', left: { field: NAME }, right: { value: MARK } } };

/** The audit rows of `records.exported`, oldest first. */
const audits = () =>
  inTenant<AuditRow>(
    ws.tenantId,
    `select actor_user_id::text as actor_user_id, object_kind, object_id, detail
       from tenant.audit_log where tenant_id = $1::uuid and action = 'records.exported'
      order by id`,
    [ws.tenantId],
  );
/** The events of topic `records.exported`, oldest first. */
const events = () =>
  inTenant<{ payload: unknown }>(
    ws.tenantId,
    `select payload from tenant.outbox where tenant_id = $1::uuid and topic = 'records.exported'
      order by id`,
    [ws.tenantId],
  );

/** Sets the live count of deals as the job `records.counts` writes it; `null` removes it. */
const setDealCount = (count: number | null) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    await c.query('delete from tenant.record_counts where type_id = $1::uuid', [DEAL]);
    if (count !== null) {
      await c.query(
        `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
         values ($1::uuid, $2::uuid, $3::bigint, now())`,
        [ws.tenantId, DEAL, String(count)],
      );
    }
    await c.query('commit');
  });

beforeAll(async () => {
  ws = await crmWorkspace();
  // The test plan `standard` has `records.csv` only after the platform seed ran on this database.
  await grantTenantFeature(ws.tenantId, 'records.csv');
  for (const name of ['one', 'two', 'three']) {
    const res = await as(ws.members.admin).call('records.create', {
      typeId: DEAL,
      values: { [NAME]: `${MARK} ${name}`, [STAGE]: 'lead' },
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  }
}, 120_000);

afterAll(async () => {
  fake.rows = 0;
  await setDealCount(null);
});

describe('records.exportCsv is recorded', () => {
  it('writes one audit row and one event per export with the type and the counts, as the person', async () => {
    const before = (await audits()).length;
    const beforeEvents = (await events()).length;
    const res = await answer<Exported>(
      as(ws.members.admin).call('records.exportCsv', { typeId: DEAL, filter: ours }),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ rows: 3, truncated: false });
    const detail = { typeId: DEAL, rows: 3, truncated: false };
    const rows = (await audits()).slice(before);
    expect(rows).toEqual([
      {
        actor_user_id: ws.members.admin.userId,
        object_kind: 'type',
        object_id: DEAL,
        detail,
      },
    ]);
    expect((await events()).slice(beforeEvents)).toEqual([{ payload: detail }]);
    // Identifiers and counts only: no name of a record reaches the audit or the event.
    expect(JSON.stringify(rows)).not.toContain(MARK);

    // A second export by another person is a second row with its own counts.
    const all = await answer<Exported>(
      as(ws.members.viewer).call('records.exportCsv', { typeId: DEAL }),
    );
    expect(all.status, JSON.stringify(all.data)).toBe(200);
    const next = (await audits()).slice(before);
    expect(next).toHaveLength(2);
    expect(next[1]).toEqual({
      actor_user_id: ws.members.viewer.userId,
      object_kind: 'type',
      object_id: DEAL,
      detail: { typeId: DEAL, rows: all.data.rows, truncated: false },
    });
    expect((await events()).slice(beforeEvents)).toHaveLength(2);
  });

  it('records nothing for a refused export: an unknown type, and a query over the limits', async () => {
    const before = (await audits()).length;
    const beforeEvents = (await events()).length;
    const unknown = await as(ws.members.admin).call('records.exportCsv', { typeId: newId() });
    expect(unknown.status).toBe(404);
    await setDealCount(60_000);
    const limited = await answer<{ code: string }>(
      as(ws.members.admin).call('records.exportCsv', {
        typeId: DEAL,
        filter: { v: 1, root: { op: 'eq', left: { field: NAME }, right: { value: 'x' } } },
      }),
    );
    expect(limited.status, JSON.stringify(limited.data)).toBe(422);
    expect(limited.data.code).toBe('QUERY_LIMIT');
    await setDealCount(null);
    expect(await audits()).toHaveLength(before);
    expect(await events()).toHaveLength(beforeEvents);
  });

  it('records a truncated export with the rows it holds', async () => {
    const before = (await audits()).length;
    fake.rows = EXPORT_MAX_ROWS + 1;
    try {
      const res = await answer<Exported>(
        as(ws.members.admin).call('records.exportCsv', { typeId: DEAL }),
      );
      expect(res.status, JSON.stringify(res.data).slice(0, 300)).toBe(200);
      expect(res.data.rows).toBe(EXPORT_MAX_ROWS);
      expect(res.data.truncated).toBe(true);
    } finally {
      fake.rows = 0;
    }
    expect((await audits()).slice(before).map((a) => a.detail)).toEqual([
      { typeId: DEAL, rows: EXPORT_MAX_ROWS, truncated: true },
    ]);
  }, 60_000);
});
