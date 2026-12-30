// CSV import keeps the shared record index (step T01BS01, docs/design/part-01.md §4.7): it writes
// every row through `store.create` or `store.update`, so an import in `create` and `upsert` mode
// leaves the same index entries as the same writes through the record procedures. The CRM deal
// flags its `stage` choice and its `owner` `indexed`; an entry is there for a field with a value.

import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { testIndexTable } from '@erp/records/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  PROBABILITY,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

interface Row {
  id: string;
  version: number;
}
interface Report {
  created: number;
  updated: number;
  failed: number;
  errors: unknown[];
}
interface Entry {
  field_id: string;
  v_num: string | null;
  v_date: string | null;
  v_time: string | null;
  v_text: string | null;
  v_id: string | null;
}

const CLOSE = objectOf('field', 'expected_close', DEAL).id;
const OWNER = objectOf('field', 'owner', DEAL).id;

let ws: Workspace;
const app = testApp();
const as = (m: Member) => app.as(m.session, ws.host);

/** Turns the feature on for the tenant before its first call (the tenant state is cached). */
async function grant(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'records.csv',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"records.csv": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"records.csv": true}'::jsonb`,
      [tenantId],
    );
  });
}

beforeAll(async () => {
  ws = await crmWorkspace();
  await grant(ws.tenantId);
});

const create = async (values: Record<string, unknown>): Promise<Row> => {
  const res = await answer<Row>(
    as(ws.members.admin).call('records.create', { typeId: DEAL, values }),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
const update = async (id: string, values: Record<string, unknown>): Promise<Row> => {
  const current = await answer<Row>(as(ws.members.admin).call('records.get', { typeId: DEAL, id }));
  expect(current.status, JSON.stringify(current.data)).toBe(200);
  const res = await answer<Row>(
    as(ws.members.admin).call('records.update', {
      typeId: DEAL,
      id,
      expectedVersion: current.data.version,
      values,
    }),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
const imported = async (csv: string, mode: 'create' | 'upsert'): Promise<Report> => {
  const res = await answer<Report>(
    as(ws.members.admin).call('records.importCsv', { typeId: DEAL, mode, dryRun: false, csv }),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  expect(res.data.failed, JSON.stringify(res.data.errors)).toBe(0);
  return res.data;
};

/** The index entries of a record without its id, read as `erp_admin`. */
async function entries(recordId: string): Promise<Entry[]> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(
      `select field_id::text, v_num::text, v_date::text, v_time::text, v_text, v_id::text
         from ${testIndexTable()}
        where type_id = $1::uuid and record_id = $2::uuid order by field_id`,
      [DEAL, recordId],
    );
    await c.query('rollback');
    return rows as unknown as Entry[];
  });
}

describe('records.importCsv and the record index', () => {
  it('create mode leaves the entries that records.create leaves', async () => {
    const ids = [newId(), newId()];
    const csv = [
      'id,name,stage,probability,expected_close',
      `${ids[0]},Indexed A,lead,10,2031-05-04`,
      `${ids[1]},Indexed B,won,,`,
    ].join('\r\n');
    expect((await imported(csv, 'create')).created).toBe(2);
    const twinA = await create({
      [NAME]: 'Indexed A',
      [STAGE]: 'lead',
      [PROBABILITY]: 10,
      [CLOSE]: '2031-05-04',
    });
    const twinB = await create({ [NAME]: 'Indexed B', [STAGE]: 'won' });

    const a = await entries(ids[0] as string);
    expect(a).toEqual([
      { field_id: STAGE, v_num: null, v_date: null, v_time: null, v_text: 'lead', v_id: null },
    ]);
    expect(a).toEqual(await entries(twinA.id));
    expect(await entries(ids[1] as string)).toEqual(await entries(twinB.id));
    expect((await entries(ids[1] as string))[0]?.v_text).toBe('won');
  });

  it('upsert mode updates and creates with the entries that records.update and create leave', async () => {
    const existing = newId();
    await imported(['id,name,stage', `${existing},Upsert me,lead`].join('\r\n'), 'create');
    const twin = await create({ [NAME]: 'Upsert me', [STAGE]: 'lead' });

    const fresh = newId();
    const report = await imported(
      ['id,name,stage', `${existing},Upsert me,negotiation`, `${fresh},Upsert new,proposal`].join(
        '\r\n',
      ),
      'upsert',
    );
    expect(report).toMatchObject({ created: 1, updated: 1 });
    await update(twin.id, { [STAGE]: 'negotiation' });
    const twinFresh = await create({ [NAME]: 'Upsert new', [STAGE]: 'proposal' });

    const updated = await entries(existing);
    expect(updated.map((e) => e.v_text)).toEqual(['negotiation']);
    expect(updated).toEqual(await entries(twin.id));
    const made = await entries(fresh);
    expect(made.map((e) => e.v_text)).toEqual(['proposal']);
    expect(made).toEqual(await entries(twinFresh.id));
  });

  it('gives the flagged field its state row in the tenant', async () => {
    const rows = await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const found = await c.query(
        `select field_id::text, ready from tenant.record_index_fields
          where type_id = $1::uuid order by field_id`,
        [DEAL],
      );
      await c.query('rollback');
      return found;
    });
    expect(rows).toEqual([
      { field_id: STAGE, ready: false },
      { field_id: OWNER, ready: false },
    ]);
  });
});
