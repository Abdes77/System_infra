// The KOF2 harness (T21CS14a; docs/design/part-21.md section 9, KV2; SPEC Q21.53): a day of work
// without a connection against the real server. A device with a working set of 200 deals goes
// offline; its user makes 100 creates, 150 updates and 50 removes, each of another record, while a
// colleague changes 30 of the records the user updates: 10 in the same field (the name), 20 in
// another one (the amount). Then the connection returns, and the clock runs from that moment until
// the server has answered every change and the device has stored the answer.
//
// What happened is counted on the server, never taken from the device alone: a command's audit rows
// are those of the record version it wrote (`record_versions.command_id`; the audit row names the
// record and the version). Prints one line `KV2 {json}`, a miss included; tools/kpi/offline.mjs
// runs it (`pnpm kpi:offline`) and judges it. `pnpm test` does not collect it: its name holds no
// `.test.`.
//   lost      commands without an audit row that do not wait on the device as a conflict either, or
//             whose change the server's record does not show
//   twice     commands with more than one audit row
//   extra     audit rows of the user on these records that belong to none of the commands
//   conflicts commands that wait as a conflict; `clashes`: those of the 10 same-field records, in
//             that field, of which the server wrote nothing
//   overwritten  changes of the colleague that the server's records no longer show
import { performance } from 'node:perf_hooks';
import { newId } from '@erp/db/id';
import type { RecordRow, Values } from '@erp/records/model';
import { expect, it } from 'vitest';
import type { QueueChange } from '../../../runtime/src/offline/types.ts';
import { AMOUNT, DEAL, NAME } from '../procedures/support.ts';
import { deal, enrolledDevice, inBatches, offlineTenant } from './kv-device.ts';
import { tenantRows } from './support.ts';

const CREATES = 100;
const UPDATES = 150;
const REMOVES = 50;
const SAME_FIELD = 10;
const OTHER_FIELD = 20;
/** Longer than the target, so that a miss is a reading. */
const GIVE_UP_MS = 150_000;

const mine = (n: number) => `mine ${n}`;
const theirs = (n: number) => `theirs ${n}`;
const theirAmount = (n: number) => ({ amount: 50_000 + n, currency: 'EUR' });

it('KOF2: 300 offline changes against 30 of a colleague', async () => {
  const tenant = await offlineTenant(500);
  const { w, worker, byColleague } = tenant;
  await inBatches(Array.from({ length: UPDATES + REMOVES }), (_, n) =>
    byColleague('records.create', { typeId: DEAL, values: deal(`deal ${n}`) }),
  );
  const { wire, openTab } = await enrolledDevice(tenant);
  const { binding, connection, stop } = await openTab();
  try {
    await binding.syncNow();
    // ---- the connection goes: the user works on what the device kept ----
    connection.set('offline');
    wire.calls.length = 0;
    const kept = (await binding.source.workingSet(DEAL)) ?? [];
    expect(kept).toHaveLength(UPDATES + REMOVES);
    const updated = kept.slice(0, UPDATES);
    const removed = kept.slice(UPDATES);
    const created = Array.from({ length: CREATES }, () => newId());
    const changes: QueueChange[] = [
      ...created.map((recordId, n) => ({
        kind: 'create' as const,
        typeId: DEAL,
        recordId,
        values: deal(mine(n)),
      })),
      ...updated.map(({ id, version }, n) => ({
        kind: 'update' as const,
        typeId: DEAL,
        recordId: id,
        base: version,
        values: { [NAME]: mine(n) },
      })),
      ...removed.map(({ id, version }) => ({
        kind: 'remove' as const,
        typeId: DEAL,
        recordId: id,
        base: version,
      })),
    ];
    const queueAll = async () => {
      for (const change of changes) {
        expect(await binding.writes?.submit(change)).toMatchObject({ kind: 'queued' });
      }
    };
    // ---- meanwhile a colleague changes 30 of the same records ----
    const byOther = async () => {
      await inBatches(updated.slice(0, SAME_FIELD + OTHER_FIELD), ({ id, version }, n) => {
        const values: Values =
          n < SAME_FIELD ? { [NAME]: theirs(n) } : { [AMOUNT]: theirAmount(n) };
        const input = { typeId: DEAL, id, expectedVersion: version, values };
        return byColleague('records.update', input);
      });
    };
    await Promise.all([queueAll(), byOther()]);
    const commands = binding.queue.items().map((item) => item.commandId);
    expect(new Set(commands).size).toBe(changes.length);
    expect(wire.calls).toEqual([]);

    // ---- the connection returns ----
    const waiting = () => binding.queue.items().filter((item) => item.state !== 'conflict').length;
    const started = performance.now();
    connection.set('online');
    while (waiting() > 0 && performance.now() - started < GIVE_UP_MS) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const sentMs = performance.now() - started;
    const unsent = waiting();

    // ---- what the server holds ----
    const ids = changes.map((change) => change.recordId);
    const audit = await tenantRows<{ command: string | null }>(
      w.tenantId,
      `select v.command_id::text as command
         from tenant.audit_log a
         left join tenant.record_versions v
           on v.tenant_id = a.tenant_id and v.record_id::text = a.object_id
          and v.version = (a.detail->>'version')::int
        where a.action like 'record.%' and a.object_id = any($1::text[])
          and a.actor_user_id = $2::uuid`,
      [ids, worker.userId],
    );
    const rowsOf = new Map(commands.map((command) => [command, 0]));
    let extra = 0;
    for (const { command } of audit) {
      const count = command === null ? undefined : rowsOf.get(command);
      if (command === null || count === undefined) extra += 1;
      else rowsOf.set(command, count + 1);
    }
    const onServer = await inBatches(ids, (id) =>
      byColleague<RecordRow | null>('records.get', { typeId: DEAL, id }),
    );
    const conflicts = new Map(
      binding.queue
        .items()
        .filter((item) => item.state === 'conflict')
        .map((item) => [item.commandId, item]),
    );
    const sameField = new Set(updated.slice(0, SAME_FIELD).map((row) => row.id));
    const nameOf = (row: RecordRow | null | undefined) => row?.values[NAME];
    /** Whether the server's record shows the change at `at` of the list. */
    const shows = (at: number): boolean => {
      const change = changes[at] as QueueChange;
      const row = onServer[at];
      if (change.kind === 'remove') return row === null;
      return nameOf(row) === change.values[NAME];
    };
    const result = {
      creates: created.length,
      updates: updated.length,
      removes: removed.length,
      colleague: SAME_FIELD + OTHER_FIELD,
      sameField: SAME_FIELD,
      sentMs: Math.round(sentMs),
      unsent,
      applied: [...rowsOf.values()].filter((n) => n === 1).length,
      lost: commands.filter((c, at) => !conflicts.has(c) && (rowsOf.get(c) === 0 || !shows(at)))
        .length,
      twice: [...rowsOf.values()].filter((n) => n > 1).length,
      extra,
      conflicts: conflicts.size,
      clashes: [...conflicts.values()].filter(
        ({ commandId, recordId, problem }) =>
          sameField.has(recordId) &&
          JSON.stringify(problem?.fields) === JSON.stringify([NAME]) &&
          rowsOf.get(commandId) === 0,
      ).length,
      overwritten: updated.slice(0, SAME_FIELD + OTHER_FIELD).filter((_, n) => {
        const row = onServer[CREATES + n];
        if (n < SAME_FIELD) return nameOf(row) !== theirs(n);
        return (row?.values[AMOUNT] as { amount?: number } | null)?.amount !== 50_000 + n;
      }).length,
    };
    console.log(`KV2 ${JSON.stringify(result)}`);
  } finally {
    await stop();
  }
}, 300_000);
