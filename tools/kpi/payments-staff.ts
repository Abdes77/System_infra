// The staff process of the closings of KWS20 (tools/kpi/payments-closings.mjs), bundled and started as
// tools/kpi/payments-worker.ts is: `node <bundle> staff {}` with an IPC channel. It ends when the harness
// is gone. The harness kills it while a deletion runs. Calls:
//
//   call  a procedure of the real staff API, asked by an owner who has just signed in;
//   tick  the lifecycle tick for the named tenants alone, without the parts that have nothing to do
//         with a deletion.
//
// It knows no purpose of a payment, as the hosted staff app: what the provider has of a refund that staff
// want to cancel is then stored by the job of that refund.
import { flushCompileCache } from 'node:module';
import { newId } from '../../packages/db/src/id.ts';
import { runLifecycleTick } from '../../packages/server-admin/src/lifecycle/tick.ts';
import { adminTestApp } from '../../packages/server-admin/src/testing.ts';

const tell = (message: unknown): void => {
  process.send?.(message);
};

const staffId = newId();
const calls: Record<string, (...args: never[]) => Promise<unknown>> = {
  call: (name: string, input: unknown) =>
    adminTestApp({
      session: { staffId, roleKey: 'owner', secondFactor: true, signedInAt: new Date() },
    }).call(name, input),
  tick: async (tenantIds: string[]) =>
    (
      await runLifecycleTick({
        budgetMs: 20_000,
        seams: { tenantIds, hourly: {}, perTick: [], cursorPrefix: 'kpi-closings' },
      })
    ).operation,
};

export async function start(): Promise<void> {
  process.on('disconnect', () => process.exit(0));
  process.on('message', async (call: { id: number; name: string; args: never[] }) => {
    try {
      const work = calls[call.name];
      if (work === undefined) throw new Error(`no call ${call.name}`);
      tell({ id: call.id, result: (await work(...call.args)) ?? null });
    } catch (error) {
      tell({ id: call.id, error: error instanceof Error ? error.message : String(error) });
    }
  });
  tell({ ready: {} });
  flushCompileCache();
}
