// The dry run of `records.importCsv` and defaults (step TINB4S01, review): the store gives a new
// record the default of a field that was not sent (records.md §6.8), so a required field with a
// default, as the CRM lead's `status`, is not asked of a new row. The dry run says what the import
// then does; a sent empty value and an unknown option are refused by both.
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';

const LEAD = '0190f200-0000-7000-8000-000000036003';
const STATUS = '0190f200-0000-7000-8000-000000036315';

interface Report {
  created: number;
  updated: number;
  failed: number;
  errors: { row: number; field: string | null; message: string }[];
}

let ws: Workspace;
const app = testApp();
const call = <T>(name: string, input: Record<string, unknown>) =>
  answer<T>(app.as(ws.members.admin.session, ws.host).call(name, input));

/** What the dry run answers, then what the import of the same file answers. */
async function both(csv: string, mode: 'create' | 'upsert' = 'create'): Promise<Report[]> {
  const out: Report[] = [];
  for (const dryRun of [true, false]) {
    const res = await call<Report>('records.importCsv', { typeId: LEAD, mode, dryRun, csv });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const { created, updated, failed, errors } = res.data;
    out.push({ created, updated, failed, errors });
  }
  return out;
}

beforeAll(async () => {
  ws = await crmWorkspace();
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.features (key) values ('records.csv') on conflict do nothing`,
    );
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"records.csv": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"records.csv": true}'::jsonb`,
      [ws.tenantId],
    );
  });
});

describe('the dry run of a CSV import and defaults', () => {
  it('a lead without a status is created by both, with the status new', async () => {
    const done = { created: 2, updated: 0, failed: 0, errors: [] };
    expect(await both('name,email\r\nAnn,ann@example.test\r\nBob,\r\n')).toEqual([done, done]);
    const res = await call<{ rows: { values: Record<string, unknown> }[] }>('records.list', {
      typeId: LEAD,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.rows.map((r) => r.values[STATUS])).toEqual(['new', 'new']);
  });

  it('an empty status, an unknown one and a missing name are refused by both', async () => {
    const refused = (field: string, message: string) => {
      const report = { created: 0, updated: 0, failed: 1, errors: [{ row: 2, field, message }] };
      return [report, report];
    };
    expect(await both('name,status\r\nAnn,\r\n')).toEqual(refused('status', 'required'));
    expect(await both('name,status\r\nAnn,open\r\n')).toEqual(refused('status', 'unknown_option'));
    // `name` is required and has no default.
    expect(await both('email\r\nann@example.test\r\n')).toEqual(refused('name', 'required'));
  });
});
