// The pieces of `pnpm rehearse:archive` (KL5) that decide the result, without a database: the month
// archived, the comparison of the files with the rows planted, the parts a drop may not change, the
// saves timed during the drop, the files read from an ops store, the pass rule and the log row.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import {
  archiveMonth,
  changedParts,
  compareArchive,
  KL5,
  KL5_TARGET,
  kl5Row,
  kl5Verdict,
} from '../lib.mjs';
import { latencyBy, savesBetween } from '../load.mjs';
import {
  archivedFiles,
  archiveRows,
  archiveRowsSql,
  archiveTenantsSql,
  readAuditLog,
  readerFileLines,
} from '../upgrade.mjs';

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

const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const T3 = '33333333-3333-4333-8333-333333333333';
const NAME = '2025-09-archive.jsonl.gz';

describe('the month KL5 archives', () => {
  it('is 15 months back, also across a year', () => {
    expect(archiveMonth(new Date('2026-12-22T10:00:00Z'))).toEqual({
      from: '2025-09-01',
      part: 'tenant_time.audit_log_v2_y2025m09',
      file: NAME,
    });
    expect(archiveMonth(new Date('2027-01-31T23:59:59Z')).from).toBe('2025-10-01');
  });
});

describe('KL5 comparison of the files with the rows', () => {
  const good = () => ({
    name: NAME,
    planted: [
      { tenantId: T1, rows: 3, ids: 'a' },
      { tenantId: T2, rows: 1, ids: 'b' },
    ],
    files: [
      { tenantId: T1, name: NAME, rows: 3, ids: 'a' },
      { tenantId: T2, name: NAME, rows: 1, ids: 'b' },
    ],
    expected: { [T1]: 3, [T2]: 1 } as Record<string, number>,
    registered: [
      { tenantId: T1, name: NAME, rows: 3 },
      { tenantId: T2, name: NAME, rows: 1 },
    ],
  });
  const reasons = (input: ReturnType<typeof good>) => {
    const r = compareArchive(input);
    expect(r.mismatched).toBe(r.mismatches.length);
    return r.mismatches;
  };

  it('counts tenants, rows and files, and matches equal ones', () => {
    expect(compareArchive(good())).toEqual({
      tenants: 2,
      rows: 4,
      files: 2,
      mismatched: 0,
      mismatches: [],
    });
  });

  it('names a tenant whose file is missing, doubled, short, with other ids or another name', () => {
    const missing = good();
    missing.files.pop();
    expect(reasons(missing)).toEqual([{ tenantId: T2, reason: '0 files' }]);
    const doubled = good();
    doubled.files.push({ tenantId: T1, name: 'x.jsonl.gz', rows: 3, ids: 'a' });
    expect(reasons(doubled)).toEqual([{ tenantId: T1, reason: '2 files' }]);
    const short = good();
    short.files[0] = { tenantId: T1, name: NAME, rows: 2, ids: 'a' };
    expect(reasons(short)).toEqual([{ tenantId: T1, reason: '2 lines of 3 rows' }]);
    const other = good();
    other.files[0] = { tenantId: T1, name: NAME, rows: 3, ids: 'z' };
    expect(reasons(other)).toEqual([{ tenantId: T1, reason: 'other ids than planted' }]);
    const named = good();
    named.files[0] = { tenantId: T1, name: '2025-10-archive.jsonl.gz', rows: 3, ids: 'a' };
    expect(reasons(named)).toEqual([
      { tenantId: T1, reason: `file 2025-10-archive.jsonl.gz, not ${NAME}` },
    ]);
  });

  it('names a tenant the run expected or registered otherwise, and one without a planted row', () => {
    const expected = good();
    expected.expected[T2] = 2;
    expect(reasons(expected)).toEqual([{ tenantId: T2, reason: 'expected 2 of 1 rows' }]);
    const registered = good();
    registered.registered.pop();
    expect(reasons(registered)).toEqual([{ tenantId: T2, reason: 'registered otherwise' }]);
    for (const add of [
      (g: ReturnType<typeof good>) => {
        g.files.push({ tenantId: T3, name: NAME, rows: 1, ids: 'c' });
      },
      (g: ReturnType<typeof good>) => {
        g.registered.push({ tenantId: T3, name: NAME, rows: 1 });
      },
      (g: ReturnType<typeof good>) => {
        g.expected[T3] = 1;
      },
    ]) {
      const input = good();
      add(input);
      expect(reasons(input)).toEqual([{ tenantId: T3, reason: 'archived without a planted row' }]);
    }
  });
});

describe('the parts a drop may not change', () => {
  const part = (name: string, rows: number, closed = false, bounds = 'b') => ({
    part: name,
    rows,
    closed,
    bounds,
  });
  const before = [part('old', 9, true), part('closed', 2, true), part('live', 5)];

  it('leaves out the archived part, rows the load adds and new parts', () => {
    const after = [part('closed', 2, true), part('live', 80), part('tomorrow', 0)];
    expect(changedParts(before, after, 'old')).toEqual([]);
  });

  it('names a part that is gone, lost rows, has other bounds, or changed although closed', () => {
    expect(changedParts(before, [part('live', 5)], 'old')).toEqual(['closed']);
    expect(changedParts(before, [part('closed', 2), part('live', 4)], 'old')).toEqual(['live']);
    expect(changedParts(before, [part('closed', 2), part('live', 5, false, 'c')], 'old')).toEqual([
      'live',
    ]);
    expect(changedParts(before, [part('closed', 3), part('live', 5)], 'old')).toEqual(['closed']);
  });
});

describe('the saves during the drop', () => {
  const save = (at: number, ms: number, op = 'update') => ({ at, ms, op, build: 'A' });

  it('counts the saves open in the window, also at its edges, and no read', () => {
    const samples = [
      save(0, 99), // ended before
      save(50, 60, 'create'), // open when it began
      save(150, 20),
      save(190, 400), // ends after it
      save(201, 900), // began after
      save(150, 5000, 'list'),
    ];
    expect(savesBetween(samples, 100, 200)).toEqual({ p50: 60, p95: 400, max: 400, count: 3 });
    expect(savesBetween([], 100, 200)).toMatchObject({ max: null, count: 0 });
  });

  it('leaves the phases of the latency as they are', () => {
    const samples = [save(10, 5), save(120, 5)];
    expect(latencyBy(samples, { drop: 100, dropped: 200 })).toEqual(latencyBy(samples, {}));
  });
});

describe('the files of the ops store', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const md5 = (text: string) => createHash('md5').update(text).digest('hex');

  it('reads each tenant file with its count and ids in order, and tells foreign rows and files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kl5-'));
    dirs.push(dir);
    const put = (tenant: string, name: string, rows: { tenant_id: string; id: string }[]) => {
      mkdirSync(join(dir, 'retained', tenant, 'audit'), { recursive: true });
      const text = rows.map((r) => `${JSON.stringify(r)}\n`);
      // Written in several gzip members, as the resumable writer does.
      const bytes = Buffer.concat(text.map((t) => gzipSync(t)));
      writeFileSync(join(dir, 'retained', tenant, 'audit', name), bytes);
    };
    put(T1, NAME, [
      { tenant_id: T1, id: 'b' },
      { tenant_id: T1, id: 'a' },
    ]);
    put(T2, NAME, [{ tenant_id: T1, id: 'c' }]);
    writeFileSync(join(dir, 'retained', T1, 'audit', `${NAME}.pending`), 'x');
    const files = archivedFiles(dir).sort((x, y) => (x.tenantId < y.tenantId ? -1 : 1));
    expect(files).toEqual([
      { tenantId: T1, name: NAME, rows: 2, ids: md5('a,b') },
      { tenantId: T2, name: `${NAME} with rows of another tenant`, rows: 1, ids: md5('c') },
      {
        tenantId: `retained/${T1}/audit/${NAME}.pending`,
        name: `${NAME}.pending`,
        rows: 0,
        ids: '',
      },
    ]);
    expect(archivedFiles(join(dir, 'none'))).toEqual([]);
  });
});

describe('the audit reads during the drop', () => {
  it('go on after one without an answer, which counts as failed, as one refused does', async () => {
    let asked = 0;
    const reader = readAuditLog(async () => {
      asked += 1;
      if (asked === 1) throw new Error('no answer within 30000 ms');
      return { status: asked === 2 ? 503 : 200 };
    });
    while (asked < 4) await new Promise((resolve) => setTimeout(resolve, 5));
    const out = await reader.stop();
    expect(out).toEqual({ maxMs: expect.any(Number), reads: asked, failed: 2 });
  });
});

describe('the file of the tenant whose log is read', () => {
  const file = { tenantId: T1, name: NAME, rows: 38, ids: 'x' };
  const own = (files: (typeof file)[]) =>
    compareArchive({
      planted: [{ tenantId: T1, rows: 38, ids: 'x' }],
      files,
      expected: { [T1]: 38 },
      registered: [{ tenantId: T1, name: NAME, rows: 38 }],
      name: NAME,
    });

  // The check of T12HS11 in the plan looks for exactly these words.
  it('is told in words that a check finds, when it is missing, there twice or has other rows', () => {
    expect(readerFileLines(own([file]))).toEqual([]);
    for (const [files, reason] of [
      [[], '0 files'],
      [[file, file], '2 files'],
      [[{ ...file, rows: 37 }], '37 lines of 38 rows'],
    ] as const) {
      const wrong = own([...files]);
      expect(wrong.mismatched).toBe(1);
      expect(readerFileLines(wrong)).toEqual([`the file of the tenant that was read: ${reason}`]);
    }
  });
});

describe('the rows planted', () => {
  it('are 1 to 50 per tenant', () => {
    const counts = Array.from({ length: KL5.tenants }, (_, i) => archiveRows(i + 1));
    expect(Math.min(...counts)).toBe(1);
    expect(Math.max(...counts)).toBe(50);
  });

  it('are written with the tenant set, with ids of their time', () => {
    const text = archiveRowsSql([T1, T2], '2025-09-01');
    expect(text).toContain(`array['${T1}', '${T2}']::uuid[]`);
    expect(text).toContain("set_config('app.tenant_id', ids[n]::text, true)");
    expect(text).toContain('tenant_fn.uuid7_floor');
    expect(text).toContain("'2025-09-01T00:00:00Z'");
    expect(text).not.toContain('platform.');
    expect(archiveTenantsSql([T1], '2025-09-01')).not.toContain('tenant.');
  });
});

const good = () => ({
  requests: 5100,
  failed: 0,
  archiveMs: 21000,
  dropMs: 1500,
  saveMaxMsDuringDrop: 48,
  auditReadMaxMsDuringDrop: 60,
  tenants: 1000,
  rows: 25500,
  files: 1000,
  mismatched: 0,
  state: 'done',
  dropped: true,
  changedParts: [] as string[],
  savesDuringDrop: 30,
  auditReads: 90,
  auditReadsFailed: 0,
});

describe('KL5 verdict', () => {
  it('states the targets of the design', () => {
    expect(KL5).toEqual({ minRequests: 5000, maxSaveMs: 500, tenants: 1000 });
    expect(KL5_TARGET).toContain('<= 500 ms');
  });

  it('passes a clean archive, up to exactly the limits', () => {
    expect(kl5Verdict(good())).toEqual({ pass: true, reasons: [] });
    expect(kl5Verdict({ ...good(), requests: 5000, saveMaxMsDuringDrop: 500 }).pass).toBe(true);
  });

  it('has no target for the wait of an audit read', () => {
    expect(kl5Verdict({ ...good(), auditReadMaxMsDuringDrop: 9000 }).pass).toBe(true);
  });

  it('names every target missed', () => {
    const r = { ...good(), requests: 4999, failed: 2, saveMaxMsDuringDrop: 501, mismatched: 3 };
    expect(kl5Verdict(r)).toEqual({
      pass: false,
      reasons: [
        '2 request(s) failed',
        '4999 requests, fewer than 5000',
        'a save took 501 ms during the drop, over 500',
        'mismatched 3',
      ],
    });
  });

  it('refuses a reading that shows no whole archive and drop under load', () => {
    const only = (change: object) => kl5Verdict({ ...good(), ...change }).reasons;
    expect(only({ savesDuringDrop: 0, saveMaxMsDuringDrop: null })).toEqual([
      'no save was timed during the drop',
    ]);
    expect(only({ tenants: 999 })).toEqual(['999 tenants archived, fewer than 1000']);
    expect(only({ state: 'copied', dropped: false })).toEqual([
      'the archive run is copied, not done',
      'the month is still in the database',
    ]);
    expect(only({ changedParts: ['tenant_time.x'] })).toEqual([
      'other parts changed: tenant_time.x',
    ]);
    expect(only({ auditReads: 0 })).toEqual(['no audit read was timed during the drop']);
    expect(only({ auditReadsFailed: 1 })).toEqual(['1 audit read(s) failed']);
    expect(kl5Verdict({}).pass).toBe(false);
  });

  it('writes the log row with the reading and the verdict', () => {
    const r = good();
    expect(kl5Row('2026-12-22', 'T11FS14', r, kl5Verdict(r))).toBe(
      '| 2026-12-22 | T11FS14 | T11F-KL5 | 0 failed of 5100; longest save during the drop 48 ms (30 saves), ' +
        'longest audit read 60 ms; 1000 tenants, 25500 rows, 1000 files, mismatched 0; ' +
        'archive 21000 ms, drop 1500 ms | target met; pnpm rehearse:archive |',
    );
    const missed = { ...r, failed: 1 };
    expect(kl5Row('2026-12-22', 'T11FS14', missed, kl5Verdict(missed))).toContain(
      '| target missed: 1 request(s) failed; pnpm rehearse:archive |',
    );
  });
});
