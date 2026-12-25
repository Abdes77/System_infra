// `storageLeft` (track TIMPFB, step TIMPFBS04; docs/design/part-40-settings.md 4.2, P23): the
// storage limit against the real sum of the workspace's files, in both modes of the limits.
import { type Actor, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { UNCHECKABLE_DETAIL } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { heldConn } from '../../../db/test/held-conn.ts';
import { keepBytes, scanKept } from '../../src/kept-files/keep.ts';
import { storageLeft } from '../../src/kept-files/storage.ts';
import { quotaUsageCache } from '../../src/limits/quota.ts';
import { UsageCounters } from '../../src/usage.ts';
import { bytesOf, useLocalStore } from '../files/support.ts';

const KEY = 'storage.bytes';
const LIMIT = 1000;

let tenant: TestTenant;
let other: TestTenant;
let db: TenantDb;

beforeAll(async () => {
  other = await createTestTenant();
  await files([{ size: 5000 }], other);
}, 60_000);
beforeEach(() => {
  useLocalStore();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => {
  admin.close();
  await purgeTenant(other.tenantId);
});

async function openWorkspace(): Promise<void> {
  tenant = await createTestTenant();
  db = getTenantDb(tenant.tenantId);
}
const dropWorkspace = () => purgeTenant(tenant.tenantId);
/** Gives every case of the describe that calls it an empty workspace of its own. */
function workspacePerCase(): void {
  beforeEach(openWorkspace);
  afterEach(dropWorkspace);
}

interface Spec {
  size: number;
  kind?: string;
  status?: string;
  /** `scan_detail`. */
  detail?: string;
  deleted?: boolean;
}

/** The one connection that writes the file rows of all cases. */
const admin = heldConn('admin', 'tenant');

/** Writes a file row of `size` bytes for each of `specs`; default a clean attachment. */
async function files(specs: Spec[], t: TestTenant = tenant): Promise<void> {
  await admin.run(async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    for (const spec of specs) {
      await c.query(
        `insert into tenant.file_objects
           (tenant_id, id, kind, name, content_type, size, status, uploaded_by, deleted_at,
            scan_detail)
         values ($1::uuid, $2::uuid, $3, 'file.txt', 'text/plain', $4, $5, $6::uuid,
                 case when $7 then now() end, $8)`,
        [
          t.tenantId,
          newId(),
          spec.kind ?? 'attachment',
          spec.size,
          spec.status ?? 'clean',
          newId(),
          spec.deleted === true,
          spec.detail ?? null,
        ],
      );
    }
    await c.query('commit');
  });
}
const file = (spec: Spec) => files([spec]);

/** Asks for `add` bytes under `limits`; answers the refusal and what the request counted. */
async function ask(add: number, limits: Record<string, number>) {
  const usage = new UsageCounters();
  const answer = await storageLeft({ tenantId: tenant.tenantId, limits, usage }, db, add);
  const counted = usage.items(tenant.tenantId, new Date()).map((i) => [i.metric, i.value]);
  return { answer, counted };
}
const enforce = { [KEY]: LIMIT, 'limits.enforce': 1 };
const observe = { [KEY]: LIMIT, 'limits.enforce': 0 };

const room = { answer: null, counted: [] };
const refused = (used: number) => ({ answer: { key: KEY, used, limit: LIMIT }, counted: [] });
const observed = { answer: null, counted: [[`over.${KEY}`, 1]] };
/** What `enforce` says the sum is. */
const usedNow = async () => (await ask(LIMIT + 1, enforce)).answer?.used;

describe('storageLeft against the limit', () => {
  workspacePerCase();

  it('without a limit there is room for anything, in both modes', async () => {
    await file({ size: 600 });
    for (const mode of [0, 1]) {
      expect(await ask(Number.MAX_SAFE_INTEGER, { 'limits.enforce': mode })).toEqual(room);
    }
  });

  // 600 bytes are stored, so 400 are left.
  it.each([
    ['below it', 399, room, room],
    ['exactly at it', 400, room, room],
    ['one byte over it', 401, refused(600), observed],
    ['far over it', 5000, refused(600), observed],
  ])('%s', async (_name, add, enforced, seen) => {
    await file({ size: 600 });
    expect(await ask(add, enforce)).toEqual(enforced);
    expect(await ask(add, observe)).toEqual(seen);
  });

  it('an add of 0 or less, by the rule of quotaRefusal: refused only while the sum with it is over the limit', async () => {
    await file({ size: LIMIT });
    expect(await ask(1, enforce)).toEqual(refused(LIMIT));
    expect(await ask(0, enforce)).toEqual(room);
    expect(await ask(-1, enforce)).toEqual(room);
    await file({ size: 10 });
    expect(await ask(0, enforce)).toEqual(refused(LIMIT + 10));
    expect(await ask(0, observe)).toEqual(observed);
    expect(await ask(-9, enforce)).toEqual(refused(LIMIT + 10));
    expect(await ask(-10, enforce)).toEqual(room);
  });
});

describe('the sum', () => {
  workspacePerCase();

  it('is 0 without a file', async () => {
    expect(await usedNow()).toBe(0);
    expect(await ask(LIMIT, enforce)).toEqual(room);
  });

  it('is read each time: two calls in one minute see the file kept between them', async () => {
    const me: Actor = { userId: newId(), staffId: null, requestId: newId() };
    const bytes = bytesOf('x'.repeat(300));
    const add = LIMIT - 100;
    expect(await ask(add, enforce)).toEqual(room);
    const fileId = newId();
    expect(await keepBytes(db, me, { fileId, name: 'note.txt', bytes })).toEqual({ ok: true });
    expect(await ask(add, enforce)).toEqual(refused(300));
    expect(await scanKept(db, me, fileId)).toBe('clean');
    expect(await ask(add, enforce)).toEqual(refused(300));
  });

  it('does not come from a cache of the caller, which gets no answer of ours either', async () => {
    await file({ size: 600 });
    const read = vi.fn(async () => []);
    const cache = quotaUsageCache({ read });
    const ctx = { tenantId: tenant.tenantId, limits: enforce, cache };
    expect(await storageLeft(ctx, db, 401)).toEqual({ key: KEY, used: 600, limit: LIMIT });
    expect(read).not.toHaveBeenCalled();
    expect(ctx.cache).toBe(cache);
  });
});

// One workspace holds a file of each kind. The sizes are the powers of two, so the sum says of each
// file whether it is in it, whatever the others do.
describe('the files in the sum', () => {
  const KINDS: [string, Omit<Spec, 'size'>, boolean][] = [
    ['a kept file still uploading', { kind: 'intake_file', status: 'uploading' }, true],
    ['a kept file being scanned', { kind: 'intake_file', status: 'scanning' }, true],
    ['a clean kept file', { kind: 'intake_file' }, true],
    [
      'an infected kept file whose bytes are there',
      { kind: 'intake_file', status: 'infected' },
      true,
    ],
    ['a failed kept file', { kind: 'intake_file', status: 'failed' }, false],
    ['a deleted kept file', { kind: 'intake_file', deleted: true }, false],
    [
      'a deleted uploading kept file',
      { kind: 'intake_file', status: 'uploading', deleted: true },
      false,
    ],
    ['a hand upload still uploading', { status: 'uploading' }, false],
    ['a hand upload being scanned', { status: 'scanning' }, true],
    ['an attachment', {}, true],
    ['a failed attachment', { status: 'failed' }, false],
    [
      'an attachment nobody can check, kept with its record',
      { status: 'failed', detail: UNCHECKABLE_DETAIL },
      true,
    ],
    [
      'an attachment nobody could check, removed',
      { status: 'failed', detail: UNCHECKABLE_DETAIL, deleted: true },
      false,
    ],
    [
      'an attachment that failed for another reason',
      { status: 'failed', detail: 'no verdict within 24 hours' },
      false,
    ],
    ['a deleted attachment', { deleted: true }, false],
    ['a logo', { kind: 'logo' }, true],
    ['a print output', { kind: 'print_output' }, true],
  ];
  const cases = KINDS.map(([name, spec, counts], i) => ({ name, spec, counts, size: 2 ** i }));

  beforeAll(async () => {
    await openWorkspace();
    await files(cases.map(({ spec, size }) => ({ ...spec, size })));
  });
  afterAll(dropWorkspace);

  it.each(cases)('$name', async ({ size, counts }) => {
    const used = await usedNow();
    expect(used).toBeTypeOf('number');
    expect(Number(used) & size).toBe(counts ? size : 0);
  });

  it('are those and nothing else', async () => {
    const counted = cases.filter(({ counts }) => counts);
    expect(await usedNow()).toBe(counted.reduce((sum, { size }) => sum + size, 0));
  });
});

it('throws when the limits are of another workspace than the database', async () => {
  // Refused before anything is read, so the second workspace needs no rows.
  const elsewhere = getTenantDb(newId());
  for (const limits of [enforce, {}]) {
    await expect(storageLeft({ tenantId: other.tenantId, limits }, elsewhere, 1)).rejects.toThrow(
      'two workspaces',
    );
  }
});
