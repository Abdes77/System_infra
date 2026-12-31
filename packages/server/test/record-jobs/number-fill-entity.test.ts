// The job `records.number.fill` on a pattern that needs a legal entity (step T14NS01;
// docs/design/part-14.md 4.6; records.md §3.1): records without a company stay without a number,
// the job still ends, and one log line names the field and their count, never a record. The case has
// a tenant and an entity of its own.
import { commitChange, getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { createRecordStore, type FieldDef, type RecordTypeDef } from '@erp/records';
import { ensureDefaultEntity } from '@erp/records/entities';
import { systemPolicy } from '@erp/records/system';
import { sampleSchema } from '@erp/records/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { fillNumberField, NUMBER_FILL_JOB } from '../../src/jobs/record-jobs.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const COMPANY = newId();
const NUMBER = newId();
const base = sampleSchema().types.find((t) => t.storage === 'json') as RecordTypeDef;
const schemaOf = (company: Partial<FieldDef>, number: Partial<FieldDef>) => ({
  types: [
    {
      ...base,
      fields: [
        ...base.fields.filter((f) => f.type === 'text'),
        { id: COMPANY, key: 'company', type: 'legalEntity' as const, ...company },
        { id: NUMBER, key: 'no', type: 'text' as const, ...number },
      ],
    },
  ],
});
const PLAIN = schemaOf({}, {});
const NUMBERED = schemaOf(
  { required: true },
  { autoNumber: { pattern: '{ENTITY}-{seq:2}', perFieldId: COMPANY } },
);

describe('records.number.fill with a pattern per legal entity', () => {
  let tenant: TestTenant | undefined;
  afterEach(async () => {
    vi.restoreAllMocks();
    if (tenant) await purgeTenant(tenant.tenantId);
    tenant = undefined;
  });

  it('ends, and logs one line with the field and the count of records it left without a number', async () => {
    tenant = await createTestTenant();
    const { tenantId } = tenant;
    const db = getTenantDb(tenantId);
    const actor = { userId: newId(), staffId: null, requestId: 'test.number-fill-entity' };
    const main = await ensureDefaultEntity(db, actor, { name: 'Main' });
    const store = createRecordStore({ db, schema: PLAIN, policy: systemPolicy(), actor });
    const ids: string[] = [];
    for (const values of [{}, {}, {}, { [COMPANY]: main.id }]) {
      ids.push((await store.create(base.id, { values })).id);
    }
    const run = () => {
      const eventId = newId();
      const ctx: JobContext = {
        job: NUMBER_FILL_JOB,
        tenantId,
        attempt: 1,
        lastAttempt: false,
        signal: new AbortController().signal,
        db,
        actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
        event: {
          id: eventId,
          topic: `job.${NUMBER_FILL_JOB}`,
          payload: { fieldId: NUMBER },
          createdAt: new Date(),
        },
        idempotencyKey: `${NUMBER_FILL_JOB}:${eventId}`,
        commit: (change) => commitChange(db, change),
      };
      return fillNumberField(ctx, { schemaOf: async () => NUMBERED, page: 2 });
    };
    const lines = vi.spyOn(console, 'info').mockImplementation(() => {});
    const logged = () => lines.mock.calls.filter(([topic]) => topic === NUMBER_FILL_JOB);
    const numbers = () =>
      Promise.all(ids.map(async (id) => (await store.get(base.id, id))?.values[NUMBER] ?? null));

    expect(await run()).toBeUndefined();
    expect(await numbers()).toEqual([null, null, null, 'MAIN-01']);
    expect(logged()).toEqual([[NUMBER_FILL_JOB, { fieldId: NUMBER, unnumbered: 3 }]]);

    // Once they have a company the next run numbers them, oldest first, and logs nothing.
    lines.mockClear();
    for (const id of ids.slice(0, 3)) {
      await store.update(base.id, id, { expectedVersion: 1, values: { [COMPANY]: main.id } });
    }
    expect(await run()).toBeUndefined();
    expect(await numbers()).toEqual(['MAIN-02', 'MAIN-03', 'MAIN-04', 'MAIN-01']);
    expect(logged()).toEqual([]);
  });
});
