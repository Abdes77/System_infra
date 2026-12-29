// Tests of the K3 data set model and the K3 log row. No database: the seed itself is checked by
// `pnpm kpi:k3`, which refuses to record a reading when the data is not there.
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { schemaIssues } from '../../../packages/records/src/model/index.ts';
import { logRow } from '../../kpi/k3.mjs';
import {
  BATCH_ROWS,
  BIG_TENANT_RECORDS,
  INDEXED_KEYS,
  MARKER_ID,
  type PerfState,
  schemaOf,
} from '../model.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const state = (): PerfState => ({
  bigTenantId: newId(),
  smallTenantIds: [],
  typeId: newId(),
  fields: {
    status: newId(),
    category: newId(),
    amount: newId(),
    price: newId(),
    day: newId(),
    moment: newId(),
    title: newId(),
    assignee: newId(),
  },
  statusOptions: ['status_1', 'status_2'],
  categoryOptions: ['category_1'],
  unusedCategory: 'category_archived',
  userIds: [newId()],
  bigRecords: BIG_TENANT_RECORDS,
  smallTenants: 0,
  perSmallTenant: 0,
  seededAt: new Date().toISOString(),
});

describe('K3 data set', () => {
  it('has one json type with eight sound fields of the required kinds', () => {
    const schema = schemaOf(state());
    expect(schemaIssues(schema)).toEqual([]);
    const [type] = schema.types;
    expect(type?.storage).toBe('json');
    expect(type?.fields.map((f) => f.type).sort()).toEqual(
      ['choice', 'choice', 'date', 'dateTime', 'money', 'number', 'text', 'user'].sort(),
    );
  });

  it('flags exactly status, amount and day as indexed, and uses the v2 marker', () => {
    const [type] = schemaOf(state()).types;
    expect(
      type?.fields
        .filter((f) => f.indexed === true)
        .map((f) => f.key)
        .sort(),
    ).toEqual(['amount', 'day', 'status']);
    expect([...INDEXED_KEYS].sort()).toEqual(['amount', 'day', 'status']);
    expect(MARKER_ID).toBe('k3-volume-v2');
  });

  it('writes the big tenant in batches of at least 10,000 rows', () => {
    expect(BATCH_ROWS).toBeGreaterThanOrEqual(10_000);
    expect(BIG_TENANT_RECORDS).toBe(2_000_000);
  });

  it('appends a row of the KPI log, with the header when the file is new', () => {
    const root = mkdtempSync(join(tmpdir(), 'k3-test-'));
    try {
      mkdirSync(join(root, 'docs'));
      logRow(root, '| 2026-01-01 | S025 | K3 | a | b |');
      logRow(root, '| 2026-01-02 | S025 | K3 | c | d |');
      const lines = readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8')
        .trimEnd()
        .split('\n');
      expect(lines).toHaveLength(4);
      expect(lines[0]).toContain('Date');
      expect(lines[3]).toContain('2026-01-02');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
