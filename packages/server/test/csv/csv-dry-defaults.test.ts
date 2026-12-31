// The dry run of `records.importCsv` and defaults (step TINB4S01, review): the store gives a new
// record the default of a field that was not sent (records.md §6.8), so a required field with a
// default, as the CRM lead's `status`, is not asked of a new row. The dry run says what the import
// then does; a sent empty value and an unknown option are refused by both.
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import type { TypePolicy } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  actor,
  byId,
  documentWorld,
  fieldOf,
  typeByKey,
} from '../../../records/test/documents/support.ts';
import { dryRowOf, importEntities, writeRow } from '../../src/procedures/csv-import.ts';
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

// The merge of main into TINB4: the dry run fills defaults and leaves out system fields, as the
// store does. A published configuration takes no default on a system field, so the schema is made
// here and the rows go through `writeRow`, which the import calls for each row of a file.
describe('the dry run of a document table and defaults', () => {
  const tenants: Parameters<typeof documentWorld>[0] = [];
  afterAll(async () => {
    for (const { tenantId } of tenants) await purgeTenant(tenantId);
  }, 60_000);

  it('the default of an ordinary field counts, that of a system field does not', async () => {
    const w = await documentWorld(tenants, (schema) => {
      const invoice = typeByKey(schema, 'invoice');
      Object.assign(fieldOf(invoice, 'note'), {
        required: true,
        defaultValue: { formula: '"Thanks"' },
      });
      // No option of `kind`: a dry run that counted it would refuse the row.
      fieldOf(invoice, 'kind').defaultValue = { formula: '"nonsense"' };
    });
    const allowed = { allow: true };
    const rule: TypePolicy = {
      read: allowed,
      create: allowed,
      update: allowed,
      delete: allowed,
      hidden: [],
      readonly: [],
    };
    const locked = new Set<string>();
    const entities = await importEntities(w.db, w.invoice, [], locked, true);
    const dry = dryRowOf({ schema: w.schema, actor }, w.invoice, rule, locked, entities);
    /** What the dry run answers, then what the real create answers, for a row with this id. */
    const run = async (id: string, sent: Record<string, unknown>) => {
      const row = { id, values: byId(w.invoice, { legal_entity: w.entity, ...sent }) };
      const out: unknown[] = [];
      for (const options of [{ dry }, {}]) {
        out.push(
          await writeRow(w.store, w.invoice, 'create', row, options).catch((error: unknown) => {
            if (error instanceof ValidationError) return error.issues;
            throw error;
          }),
        );
      }
      return out;
    };

    const id = newId();
    expect(await run(id, {})).toEqual(['created', 'created']);
    const values = (await w.store.get(w.invoice.id, id))?.values;
    expect(values?.[fieldOf(w.invoice, 'note').id]).toBe('Thanks');
    expect(values?.[fieldOf(w.invoice, 'kind').id]).toBe('invoice');
    // The control: `note` is asked for, and a sent empty value takes no default.
    const refused = [{ path: fieldOf(w.invoice, 'note').id, code: 'required' }];
    expect(await run(newId(), { note: null })).toEqual([refused, refused]);
  }, 60_000);
});
