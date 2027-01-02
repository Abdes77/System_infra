// The links to stored files of a tenant (T11F, T12HS08b): `lifecycle.exportLink` and `archiveLink` sign a
// link only after the staff task of their name left its row in the tenant's log. No row, no link; one row
// for each link; and for a deleted tenant, whose log is gone, a link to a retained file without a task.
import { rmSync } from 'node:fs';
import { withTickReach } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { deleteTenant } from '../../src/lifecycle/delete.ts';
import { procedures } from '../../src/procedures/index.ts';
import {
  type StaffTenantAccessEntry,
  type StaffTenantAccessSeam,
  setStaffTenantAccessForTests,
} from '../../src/tenant-access.ts';
import { stubStores } from '../lifecycle/delete-support.ts';
import { finishedExport, retainedFile } from './kind-inputs.ts';
import { type Answer, lines, makeTasks, type Tasks, WORLD_MS } from './tasks.ts';

const EXPORT = 'lifecycle.exportLink';
const ARCHIVE = 'lifecycle.archiveLink';
const LINK = '/api/ops/local/';

let t: Tasks;
let owner = '';
let a = '';
let stores: ReturnType<typeof stubStores>;
let opened: StaffTenantAccessEntry[] = [];
let ask: (procedure: string, input: object, headers?: Record<string, string>) => Promise<Answer>;

const seam = (write?: StaffTenantAccessSeam['write']) =>
  setStaffTenantAccessForTests({
    ...(write ? { write } : {}),
    opened: (entry) => void opened.push(entry),
  });

beforeAll(async () => {
  stores = stubStores();
  t = await makeTasks('B');
  owner = await t.staff();
  a = await t.tenant();
  const call = t.app({ router: procedures });
  ask = (procedure, input, headers) => call(owner, procedure, input as never, headers);
}, WORLD_MS);

beforeEach(async () => {
  lines();
  await t.clear();
  opened = [];
  seam();
  t.be(true);
});

afterAll(async () => {
  setStaffTenantAccessForTests(null);
  await t?.drop();
  for (const dir of [stores.opsDir, stores.objectsDir]) {
    rmSync(dir, { recursive: true, force: true });
  }
}, WORLD_MS);

/** What a staff member got: the status, and whether a link is in it. */
async function got(procedure: string, input: object, headers?: Record<string, string>) {
  const { status, data } = await ask(procedure, input, headers);
  return { status, linked: JSON.stringify(data).includes(LINK), data };
}
const LINKED = { status: 200, linked: true };
/** The rows of staff in the tenant's log. */
const rows = async (tenantId: string) =>
  (await t.log(tenantId)).map((r) => String(r.action)).filter((r) => r.startsWith('staff_access.'));
/** The rows of the requests in the staff audit log. */
const audited = async (tenantId: string) =>
  (await t.audits(`tenant:${tenantId}`)).map((r) => r.action);

/** Both links of `tenantId`, each with what it asks. */
async function both(tenantId: string): Promise<[string, object][]> {
  return [
    [EXPORT, await finishedExport(tenantId)],
    [ARCHIVE, await retainedFile(tenantId)],
  ];
}
/** A deletion of the tenant, until `fn` ends. */
async function during<T>(state: string, cursor: object, fn: () => Promise<T>): Promise<T> {
  const id = newId();
  await t.sql(
    `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor, not_before, lease_until)
     values ($1::uuid, $2::uuid, 'delete', $3, $4::text::jsonb, now() + interval '1 day',
             case when $3 = 'running' then now() + interval '1 day' end)`,
    [id, a, state, JSON.stringify(cursor)],
  );
  try {
    return await fn();
  } finally {
    await t.sql('delete from platform.tenant_operations where id = $1::uuid', [id]);
  }
}

describe('a link to a stored file of a tenant', () => {
  it('each link made has one row, and a file that is not ready or gone leaves none', async () => {
    const [exported, archived] = await both(a);
    if (!exported || !archived) throw new Error('no files');
    const before = { log: (await rows(a)).length, audit: (await audited(a)).length };
    for (const [procedure, input] of [exported, archived, exported, archived]) {
      expect(await got(procedure, input)).toMatchObject(LINKED);
    }
    const four = ['export', 'audit_read', 'export', 'audit_read'].map((r) => `staff_access.${r}`);
    expect((await rows(a)).slice(before.log)).toEqual(four);
    expect((await audited(a)).slice(before.audit)).toEqual([EXPORT, ARCHIVE, EXPORT, ARCHIVE]);

    const made = (await t.taskIds()).length;
    const { operationId } = exported[1] as { operationId: string };
    const { archiveId } = archived[1] as { archiveId: string };
    await t.sql(`update platform.tenant_operations set state = 'running' where id = $1::uuid`, [
      operationId,
    ]);
    await t.sql('update platform.retained_archives set removed_at = now() where id = $1::uuid', [
      archiveId,
    ]);
    expect(await got(EXPORT, { operationId })).toMatchObject({ status: 409, linked: false });
    expect(await got(ARCHIVE, { archiveId })).toMatchObject({ status: 404, linked: false });
    expect(await rows(a)).toHaveLength(before.log + 4);
    expect(await t.taskIds()).toHaveLength(made);
  });

  it('is not made when the row cannot be written', async () => {
    const files = await both(a);
    const before = { log: await rows(a), audit: await audited(a) };
    seam(() => {
      throw new Error('the log row cannot be written (test)');
    });
    for (const [procedure, input] of files) {
      expect(await got(procedure, input), procedure).toMatchObject({ status: 500, linked: false });
    }
    expect({ log: await rows(a), audit: await audited(a) }).toEqual(before);
    expect(opened).toEqual([]);
  });

  it('is not made when a deletion began while the row was written, nor once one closed the database', async () => {
    const files = await both(a);
    const refused = (reason: string) => ({
      status: 409,
      linked: false,
      data: { code: 'CONFLICT', data: { reason } },
    });
    for (const [procedure, input] of files) {
      const id = newId();
      seam(async () => {
        await t.sql(
          `insert into platform.tenant_operations (id, tenant_id, kind, state, lease_until)
           values ($1::uuid, $2::uuid, 'delete', 'running', now() + interval '1 day')`,
          [id, a],
        );
      });
      expect(await got(procedure, input), procedure).toMatchObject(refused('deletion_running'));
      await t.sql('delete from platform.tenant_operations where id = $1::uuid', [id]);
    }
    seam();
    const before = await rows(a);
    const setHosting = (to: string) =>
      t.world.owner('b', 'select hosting.set_state($1::uuid, $2, null)', [a, to]);
    await setHosting('read_only');
    try {
      await during('failed', { phase: 'purge' }, async () => {
        for (const [procedure, input] of files) {
          expect(await got(procedure, input), procedure).toMatchObject(refused('deletion_begun'));
        }
      });
    } finally {
      await setHosting('active');
    }
    expect(await rows(a)).toEqual(before);
    expect(opened).toEqual([]);
  });

  it('is not made while no host reaches the database: no task, no row', async () => {
    const files = await both(a);
    const before = await rows(a);
    t.be(false);
    for (const [procedure, input] of files) {
      expect(await got(procedure, input), procedure).toMatchObject({
        status: 409,
        linked: false,
        data: { data: { reason: 'background_off' } },
      });
    }
    expect(await t.taskIds()).toEqual([]);
    expect(await rows(a)).toEqual(before);
  });

  it('of a deleted tenant: its retained file without a task or a row, also while no host reaches the database', async () => {
    const gone = await t.tenant();
    t.be(true);
    const archived = await retainedFile(gone);
    const { operationId } = await finishedExport(gone);
    expect(await got(ARCHIVE, archived)).toMatchObject(LINKED);
    const [task = ''] = await t.taskIds();
    expect(await rows(gone)).toEqual(['staff_access.audit_read']);
    await withTickReach(() => deleteTenant(gone));
    opened = [];
    for (const reaches of [true, false]) {
      t.be(reaches);
      expect(await got(ARCHIVE, archived)).toMatchObject(LINKED);
      // The repeat of a call that waited when the tenant went.
      expect(await got(ARCHIVE, archived, { 'x-staff-task': task })).toMatchObject(LINKED);
      expect(await got(EXPORT, { operationId })).toMatchObject({ status: 404, linked: false });
    }
    expect(await t.taskIds()).toEqual([task]);
    expect(await rows(gone)).toEqual([]);
    expect(opened).toEqual([]);
    // The staff audit keeps the record of each.
    expect((await audited(gone)).filter((r) => r === ARCHIVE)).toHaveLength(5);
  });

  it('for a header that names no task of this file there is none', async () => {
    const [mine, other] = [await retainedFile(a), await retainedFile(a)];
    expect(await got(ARCHIVE, mine)).toMatchObject(LINKED);
    const [task = ''] = await t.taskIds();
    const before = await rows(a);
    for (const header of [task, newId(), 'x', '']) {
      expect(await got(ARCHIVE, other, { 'x-staff-task': header }), header).toMatchObject({
        status: 404,
        linked: false,
      });
    }
    expect(await rows(a)).toEqual(before);
    expect(await t.taskIds()).toEqual([task]);
  });
});
