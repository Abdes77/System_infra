// TS9A merge of main (design part 32, 2.14): the store the CSV export builds on the reporting copy
// gets exactly the dependencies main builds the request's own store with (schema, effective policy,
// actor, unit, the totals memory), only `db` differs, in a plain request, on a tenant with
// `changes.feed` and in a preview; the export is still recorded once, with the request's own handle;
// and a copy that says "still being prepared" is not the last word: the database itself decides. The
// record store is watched through a seam of `@erp/records`; the stand-in for the copy is the test
// database itself under this run's `application_name`.
import { newId } from '@erp/db/id';
import {
  closeConnections,
  endReportingPools,
  reportingStandInEnv,
  setReportingProbeForTests,
} from '@erp/db/testing';
import type * as RecordsModule from '@erp/records';
import { createTotalsMemory, type RecordStoreDeps } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PREVIEW_HEADER, setTotalsMemoryForTests } from '../../src/context.ts';
import { testApp } from '../../src/testing.ts';
import { grantFeatures, inTenant } from '../print/support.ts';
import {
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** What the seam saw and does: every store's deps, the action of every list, and which stores refuse their lists. */
const seam = vi.hoisted(() => ({
  deps: [] as RecordStoreDeps[],
  lists: [] as { copy: string | undefined; action: string | undefined }[],
  refuse: null as null | 'copy' | 'both',
  how: 'field' as 'field' | 'index' | 'slow',
}));
vi.mock('@erp/records', async (importOriginal) => {
  const real = await importOriginal<typeof RecordsModule>();
  return {
    ...real,
    createRecordStore: (deps: RecordStoreDeps) => {
      seam.deps.push(deps);
      const store = real.createRecordStore(deps);
      const list: typeof store.list = (q) => {
        seam.lists.push({ copy: deps.db.copy, action: q.action });
        const refused = seam.refuse === 'both' || (seam.refuse === 'copy' && deps.db.copy);
        if (!refused) return store.list(q);
        if (seam.how === 'field') return Promise.reject(new real.FieldNotReadyError(NAME));
        const code = seam.how === 'index' ? 'FILTER_INDEX_FILLING' : 'QUERY_TOO_SLOW';
        return Promise.reject(new real.QueryLimitError(code, q.typeId));
      };
      return { ...store, list };
    },
  };
});

const APP_NAME = `erp_rep_store_${newId().replaceAll('-', '').slice(-12)}`;
interface Exported {
  csv: string;
  rows: number;
  truncated: boolean;
  asOf?: string;
}

let ws: Workspace;
const app = testApp();
const memory = createTotalsMemory();
/** The export of all deals as `m`, with extra request headers (a preview's). */
async function exportAs(
  m: Member,
  headers: Record<string, string> = {},
): Promise<{ status: number; data: Exported }> {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/records/exportCsv`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        cookie: m.session.cookie,
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ json: { typeId: DEAL } }),
    }),
  );
  return { status: res.status, data: ((await res.json()) as { json: Exported }).json };
}
const recorded = async () => {
  const [row] = await inTenant<{ audit: number; events: number }>(
    ws.tenantId,
    `select (select count(*) from tenant.audit_log
              where tenant_id = $1::uuid and action = 'records.exported')::int as audit,
            (select count(*) from tenant.outbox
              where tenant_id = $1::uuid and topic = 'records.exported')::int as events`,
    [ws.tenantId],
  );
  return row as { audit: number; events: number };
};

beforeAll(async () => {
  setTotalsMemoryForTests(memory);
  ws = await crmWorkspace();
  await grantFeatures(ws.tenantId, ['records.csv', 'changes.feed', 'builder']);
  for (const name of ['one', 'two']) {
    const res = await app.as(ws.members.admin.session, ws.host).call('records.create', {
      typeId: DEAL,
      values: { [NAME]: `Store ${name}`, [STAGE]: 'lead' },
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  }
}, 120_000);
beforeEach(() => {
  for (const [name, value] of Object.entries(reportingStandInEnv('main', APP_NAME))) {
    vi.stubEnv(name, value);
  }
  seam.deps = [];
  seam.lists = [];
  seam.refuse = null;
  seam.how = 'field';
});
afterEach(() => {
  setReportingProbeForTests(null);
  vi.unstubAllEnvs();
});
afterAll(async () => {
  setTotalsMemoryForTests(null);
  await endReportingPools();
});

/** The request's own store and the export's second one, in the order they were built. */
const twoStores = () => {
  expect(seam.deps).toHaveLength(2);
  return seam.deps as [RecordStoreDeps, RecordStoreDeps];
};

describe('the store of an export on the reporting copy', () => {
  it.each([
    ['a request on a tenant with changes.feed', {}, true],
    ['a read-only preview', { [PREVIEW_HEADER]: '1' }, false],
    ['a live preview', { [PREVIEW_HEADER]: 'live' }, false],
  ] as const)(
    '%s: every dependency is the very one of the request store, only db differs',
    async (_what, headers, shared) => {
      const kept = memory.size;
      const res = await exportAs(ws.members.admin, headers);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data.rows).toBe(2);
      const [own, second] = twoStores();
      expect(Object.keys(second).sort()).toEqual(Object.keys(own).sort());
      expect('totals' in own).toBe(shared);
      for (const key of Object.keys(own) as (keyof RecordStoreDeps)[]) {
        if (key !== 'db') expect(second[key], key).toBe(own[key]);
      }
      expect(own.db.copy).toBeUndefined();
      expect(second.db.copy).toBe('reporting');
      expect(second.db.tenantId).toBe(own.db.tenantId);
      expect(memory.size).toBe(kept);
    },
  );

  it('lists with the action export, on the copy and on the database itself after it', async () => {
    expect((await exportAs(ws.members.admin)).status).toBe(200);
    expect(seam.lists).toEqual([{ copy: 'reporting', action: 'export' }]);
    seam.lists = [];
    seam.refuse = 'copy';
    expect((await exportAs(ws.members.admin)).status).toBe(200);
    expect(seam.lists).toEqual([
      { copy: 'reporting', action: 'export' },
      { copy: undefined, action: 'export' },
    ]);
  });

  it('is recorded once per export with the request handle, on the copy and in a preview', async () => {
    const before = await recorded();
    expect((await exportAs(ws.members.admin)).status).toBe(200);
    expect(await recorded()).toEqual({ audit: before.audit + 1, events: before.events + 1 });
    expect((await exportAs(ws.members.admin, { [PREVIEW_HEADER]: '1' })).status).toBe(200);
    expect(await recorded()).toEqual({ audit: before.audit + 2, events: before.events + 2 });
  });

  it.each(['field', 'index'] as const)(
    'a copy that is still being prepared (%s): the database itself gives the file, recorded once',
    async (how) => {
      const plain = await exportAs(ws.members.admin);
      const before = await recorded();
      seam.refuse = 'copy';
      seam.how = how;
      const at = Date.now();
      const res = await exportAs(ws.members.admin);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data.csv).toBe(plain.data.csv);
      expect(Date.parse(res.data.asOf as string)).toBeGreaterThanOrEqual(at);
      expect(await recorded()).toEqual({ audit: before.audit + 1, events: before.events + 1 });
    },
  );

  it('the database itself refusing too is the refusal, and nothing is recorded', async () => {
    const before = await recorded();
    seam.refuse = 'both';
    const res = await exportAs(ws.members.admin);
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.data)).toContain('field_not_ready');
    expect(await recorded()).toEqual(before);
  });

  it('any other refusal on the copy is passed on, not tried again on the database itself', async () => {
    const before = await recorded();
    seam.refuse = 'copy';
    seam.how = 'slow';
    const res = await exportAs(ws.members.admin);
    expect(res.status).not.toBe(200);
    expect(JSON.stringify(res.data)).toContain('QUERY_TOO_SLOW');
    expect(await recorded()).toEqual(before);
  });
});
