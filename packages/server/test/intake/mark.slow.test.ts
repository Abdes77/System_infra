// KIMP17, the full measure (autobuild/SPEC.md, "KPIs"; docs/design/part-40-core.md C5 to C7): with
// a published workflow on the type, 1,000 records an import writes start 0 runs, 1,000 of an import
// whose project chose `workflows` start 1,000, and 1,000 a person makes in between start 1,000.
// A slow test: collected only with `ERP_SLOW_TESTS=1` (vitest.config.ts). `mark.test.ts` holds the
// same three cases small, inside `pnpm verify`.
//
// Queue `automation` runs one job of a workspace at a time, so the records are spread over
// workspaces: in each the three kinds are written in turns.
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  closeTriggerJob,
  createDeal,
  handled,
  importDeal,
  type MarkWorkspace,
  markWorkspace,
  startedBy,
  useTriggerJob,
} from './mark-support.ts';

const RECORDS = 1_000;
const WORKSPACES = 10;
const EACH = RECORDS / WORKSPACES;

type Kind = 'quiet' | 'loud' | 'byHand';
const workspaces: MarkWorkspace[] = [];
const written: Record<Kind, number> = { quiet: 0, loud: 0, byHand: 0 };
const runs: Record<Kind, number> = { quiet: 0, loud: 0, byHand: 0 };
let done: Awaited<ReturnType<typeof handled>>;

beforeAll(async () => {
  for (let i = 0; i < WORKSPACES; i += 1) workspaces.push(await markWorkspace());
  useTriggerJob();
  const records = await Promise.all(
    workspaces.map(async (ws) => {
      const ids: Record<Kind, string[]> = { quiet: [], loud: [], byHand: [] };
      for (let i = 0; i < EACH; i += 1) {
        ids.quiet.push(await importDeal(ws, ws.quiet));
        ids.byHand.push(await createDeal(ws));
        ids.loud.push(await importDeal(ws, ws.loud));
      }
      return ids;
    }),
  );
  // One job of a workspace a pass, and passes in between that only dispatch.
  done = await handled(
    workspaces.map((ws) => ws.tenantId),
    20 * EACH,
  );
  for (const [i, ws] of workspaces.entries()) {
    for (const kind of ['quiet', 'loud', 'byHand'] as const) {
      const ids = records[i]?.[kind] ?? [];
      written[kind] += new Set(ids).size;
      runs[kind] += (await startedBy(ws, ids)).length;
    }
  }
  process.stdout.write(
    `KIMP17 runs=${runs.quiet} setsOff=${runs.loud} byHand=${runs.byHand} (of ${RECORDS} records each)\n`,
  );
}, 600_000);

afterAll(() => closeTriggerJob(workspaces.map((ws) => ws.tenantId)), 60_000);

it('every write was handled by the trigger job, none failed', () => {
  expect(written).toEqual({ quiet: RECORDS, loud: RECORDS, byHand: RECORDS });
  expect(done).toEqual({ events: 3 * RECORDS, outcomes: ['done'] });
});

it('1,000 records an import wrote start no run', () => {
  expect(runs.quiet).toBe(0);
});

it('1,000 records of an import that sets off workflows start 1,000', () => {
  expect(runs.loud).toBe(RECORDS);
});

it('1,000 records made without the ledger, in between, start 1,000', () => {
  expect(runs.byHand).toBe(RECORDS);
});
