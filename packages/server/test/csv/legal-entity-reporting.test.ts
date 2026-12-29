// The CSV export of a `legalEntity` column on the reporting copy (T14F with T12D and TS9A; design
// part 14, 4.5, and part 32, 2.14): the codes are read with the handle the rows came from, the copy
// or the database itself, so `asOf` counts that read too. The stand-in for the copy is the test
// database under this run's `application_name`, which tells which of the two a read asked.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  endReportingPools,
  reportingStandInEnv,
  setReportingProbeForTests,
} from '@erp/db/testing';
import type * as EntitiesModule from '@erp/records/entities';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { parseCsv } from '../../src/procedures/csv.ts';
import { testApp } from '../../src/testing.ts';
import { grantFeatures } from '../print/support.ts';
import { answer, crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** Each read of entities by their ids: the `application_name` of its connection and its `asOf`. */
const seam = vi.hoisted(() => ({ reads: [] as { name: string | undefined; asOf?: Date }[] }));
vi.mock('@erp/records/entities', async (importOriginal) => {
  const real = await importOriginal<typeof EntitiesModule>();
  const entitiesIn: typeof real.entitiesIn = async (tx, ids) => {
    const [row] = await tx.query<{ name: string }>(
      `select current_setting('application_name') as name`,
    );
    seam.reads.push({ name: row?.name, ...(tx.asOf ? { asOf: tx.asOf } : {}) });
    return real.entitiesIn(tx, ids);
  };
  return { ...real, entitiesIn };
});

const APP_NAME = `erp_rep_ent_${newId().replaceAll('-', '').slice(-12)}`;
const BILLING = newId();
const field = {
  id: BILLING,
  kind: 'field',
  key: 'x_billing',
  rev: 1,
  body: { typeId: DEAL, name: { en: 'Billing' }, order: 200, type: 'legalEntity' },
} as ConfigObject;

let ws: Workspace;
const app = testApp();
const ok = async <T>(path: string, input: unknown): Promise<T> => {
  const { admin } = ws.members;
  const res = await answer<T>(app.as(admin.session, ws.host).call(path, input));
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
/** The company cells of an export of the deals, its `asOf`, and the reads of entities it made. */
async function exported() {
  seam.reads = [];
  const { csv, asOf } = await ok<{ csv: string; asOf: string }>('records.exportCsv', {
    typeId: DEAL,
  });
  const [header = [], ...rows] = parseCsv(csv);
  return { cells: rows.map((r) => r[header.indexOf('x_billing')]), asOf, reads: seam.reads };
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', [field]);
  await grantFeatures(ws.tenantId, ['records.csv', 'money.entities']);
  const { id } = await ok<{ id: string }>('money.entities.create', {
    code: 'NORTH',
    name: 'North',
    baseCurrency: 'EUR',
  });
  await ok('records.create', {
    typeId: DEAL,
    values: { [NAME]: 'Copied', [STAGE]: 'lead', [BILLING]: id },
  });
}, 120_000);
afterEach(() => {
  setReportingProbeForTests(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(() => endReportingPools());

const withCopy = () => {
  for (const [name, value] of Object.entries(reportingStandInEnv('main', APP_NAME))) {
    vi.stubEnv(name, value);
  }
};

describe('the codes of an export and the reporting copy', () => {
  it('are read on the copy with the rows, and asOf is not after that read', async () => {
    withCopy();
    // Each transaction on the copy is told an older state than the one before.
    let told = Date.now() - 60_000;
    const probe = () => {
      setReportingProbeForTests(probe);
      told -= 7_000;
      return { usable: true, lagSeconds: 1, asOf: new Date(told) };
    };
    setReportingProbeForTests(probe);
    const { cells, asOf, reads } = await exported();
    expect(cells).toEqual(['NORTH']);
    expect(reads).toEqual([{ name: APP_NAME, asOf: new Date(asOf) }]);
  });

  it('are read on the database itself without a copy, and when the copy cannot be used', async () => {
    const plain = await exported();
    withCopy();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    setReportingProbeForTests(() => ({
      usable: false,
      lagSeconds: 900,
      asOf: new Date(),
      reason: 'lag',
    }));
    for (const { cells, reads } of [plain, await exported()]) {
      expect(cells).toEqual(['NORTH']);
      expect(reads).toHaveLength(1);
      expect(reads[0]?.name).not.toBe(APP_NAME);
    }
  });
});
