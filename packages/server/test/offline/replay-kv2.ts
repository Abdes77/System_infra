// The KOF2 harness (T21CS14a; docs/design/part-21.md section 9, KV2; SPEC Q21.53): a worker makes 300
// changes without a connection (100 creates, 150 updates, 50 removes, one per record) through the
// runtime's real binding and queue, while a colleague changes 30 of the updated records on the
// server: 10 the very field the worker changed, 20 another one. Then the connection returns and the
// clock runs until the queue holds nothing that is still to be sent. What came of each command is
// counted on the server, read as staff: the audit rows of the versions written under its command id,
// and the record itself; a command that wrote nothing is accounted for only by its conflict in the
// queue, with the worker's values. Nothing is judged here: the counts are printed as they are,
// `KV2 {"creates":100,…,"lost":0,"twice":0,"conflicts":10,…,"sentMs":…}`, and tools/kpi/offline.mjs
// (`pnpm kpi:offline`) judges them. `pnpm test` does not collect it.
import { performance } from 'node:perf_hooks';
import { newId } from '@erp/db/id';
import type { RecordRow } from '@erp/records/model';
import { expect, it, vi } from 'vitest';
import '../../../runtime/test/device/fake-idb.ts';
import type { QueueChange } from '../../../runtime/src/offline/types.ts';
import { DEAL, NAME, STAGE } from '../procedures/support.ts';
import { deal, each, offlineWorkspace, openDevice } from './kpi-device.ts';
import { tenantRows } from './support.ts';

const CREATES = 100;
const UPDATES = 150;
const REMOVES = 50;
const SAME_FIELD = 10;
const OTHER_FIELD = 20;
/** Twice the target: a replay that is only slow still gets a reading. */
const WAIT_MS = 120_000;

const names = (what: string, n: number) => Array.from({ length: n }, (_, i) => `${what} ${i}`);

it('KOF2: 300 offline changes against 30 of a colleague', async () => {
  const space = await offlineWorkspace(500);
  const { w, worker, byColleague, seedDeals } = space;
  const rows = await seedDeals([...names('update', UPDATES), ...names('remove', REMOVES)]);
  const toUpdate = rows.slice(0, UPDATES);
  const toRemove = rows.slice(UPDATES);
  const clashing = toUpdate.slice(0, SAME_FIELD);
  const merging = toUpdate.slice(SAME_FIELD, SAME_FIELD + OTHER_FIELD);

  const device = await openDevice(space);
  const { binding, connection, wire } = device;
  // The working set as the worker has it when the connection goes.
  connection.set('online');
  await binding.syncNow();
  const held = new Map((await binding.source.workingSet(DEAL))?.map((row) => [row.id, row]));
  expect(held.size).toBe(rows.length);
  connection.set('offline');
  wire.calls.length = 0;

  // ---- no connection: the worker works on what the device holds, the colleague on the server ----
  const base = (row: RecordRow) => held.get(row.id)?.version as number;
  const mine = (id: string) => `mine ${id}`;
  const created = names('create', CREATES).map(() => newId());
  const changes: QueueChange[] = [];
  for (let n = 0; n < UPDATES; n++) {
    const row = toUpdate[n] as RecordRow;
    const values = { [NAME]: mine(row.id) };
    changes.push({ kind: 'update', typeId: DEAL, recordId: row.id, base: base(row), values });
    const id = created[n];
    if (id) changes.push({ kind: 'create', typeId: DEAL, recordId: id, values: deal(mine(id)) });
    const gone = toRemove[n];
    if (gone) changes.push({ kind: 'remove', typeId: DEAL, recordId: gone.id, base: base(gone) });
  }
  const theirs = (row: RecordRow, values: object) =>
    byColleague('records.update', { typeId: DEAL, id: row.id, expectedVersion: 1, values });
  await Promise.all([
    (async () => {
      for (const change of changes) {
        expect(await binding.writes?.submit(change)).toMatchObject({ kind: 'queued' });
      }
    })(),
    (async () => {
      for (const row of clashing) await theirs(row, { [NAME]: `theirs ${row.id}` });
      for (const row of merging) await theirs(row, { [STAGE]: 'qualified' });
    })(),
  ]);
  const queued = binding.queue.items();
  expect(queued).toHaveLength(changes.length);
  expect(new Set(queued.map((item) => item.commandId)).size).toBe(changes.length);
  // Without a connection nothing was sent.
  expect(wire.calls).toEqual([]);

  // ---- the connection returns ----
  const toSend = () =>
    binding.queue.items().filter((item) => item.state !== 'conflict' && item.state !== 'refused');
  const reconnected = performance.now();
  connection.set('online');
  await vi
    .waitUntil(() => toSend().length === 0, { timeout: WAIT_MS, interval: 10 })
    .catch(() => {});
  const sentMs = Math.round(performance.now() - reconnected);
  const unsent = toSend().length;
  const left = binding.queue.items();
  await device.close();
  expect(device.refusals).toEqual([]);

  // ---- what the server wrote under each command, and what the records are now ----
  const commands = queued.map((item) => item.commandId);
  const audits = await tenantRows<{ command_id: string; n: number }>(
    w.tenantId,
    `select v.command_id::text as command_id, count(a.id)::int as n
       from tenant.record_versions v
       left join tenant.audit_log a
         on a.tenant_id = v.tenant_id and a.object_kind = 'record'
        and a.object_id = v.record_id::text and a.action = 'record.' || v.action
        and a.detail->>'version' = v.version::text
      where v.command_id = any($1::uuid[])
      group by v.command_id`,
    [commands],
  );
  const auditsOf = new Map(audits.map((row) => [row.command_id, row.n]));
  // Every audit row of the worker about records, whatever command it came with.
  const [own] = await tenantRows<{ n: number }>(
    w.tenantId,
    `select count(*)::int as n from tenant.audit_log
      where object_kind = 'record' and action like 'record.%' and actor_user_id = $1::uuid`,
    [worker.userId],
  );
  const auditRows = own?.n ?? 0;
  const now = new Map(
    await each(queued, async ({ recordId }) => {
      const input = { typeId: DEAL, id: recordId };
      return [recordId, await byColleague<RecordRow | null>('records.get', input)] as const;
    }),
  );

  const merged = new Set(merging.map((row) => row.id));
  /** The change is in the record, and a colleague's change of another field with it. */
  function applied({ commandId, kind, recordId }: (typeof queued)[number]): boolean {
    if (!auditsOf.get(commandId)) return false;
    const row = now.get(recordId);
    if (kind === 'remove') return row === null;
    if (row?.values[NAME] !== mine(recordId)) return false;
    return row.values[STAGE] === (merged.has(recordId) ? 'qualified' : 'lead');
  }
  const conflicts = left.filter((item) => item.state === 'conflict');
  const clash = new Set(clashing.map((row) => row.id));
  /** The conflict of a same-field change: the worker's value kept, the colleague's in the record. */
  const shown = conflicts.filter(
    ({ recordId, commandId, values, problem }) =>
      clash.has(recordId) &&
      !auditsOf.has(commandId) &&
      values?.[NAME] === mine(recordId) &&
      problem?.code === 'CONFLICT' &&
      now.get(recordId)?.values[NAME] === `theirs ${recordId}`,
  );
  const accounted = new Set(shown.map((item) => item.commandId));
  const count = (kind: string) => queued.filter((item) => item.kind === kind).length;
  const result = {
    creates: count('create'),
    updates: count('update'),
    removes: count('remove'),
    colleague: clashing.length + merging.length,
    sameField: clashing.length,
    lost: queued.filter((item) => !applied(item) && !accounted.has(item.commandId)).length,
    // More than one audit row under a command, and rows of the worker that no command explains.
    twice:
      [...auditsOf.values()].filter((n) => n > 1).length +
      Math.max(0, auditRows - [...auditsOf.values()].reduce((sum, n) => sum + n, 0)),
    auditRows,
    conflicts: conflicts.length,
    clashesShown: shown.length,
    unsent,
    sentMs,
  };
  console.log(`KV2 ${JSON.stringify(result)}`);
});
