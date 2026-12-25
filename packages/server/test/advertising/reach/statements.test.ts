// What a page pays for the event workflows: nothing (docs/design/part-41.md, Q41.2034; step
// TADVS09B). Two workspaces on the CRM template with the same records: `on` has both keys
// (`workflows.core`, `advertising.workflows`) and a published workflow on an event, `off` has
// neither. Every call goes through the app, as a browser's does, and its statements are counted at
// the database sockets (../../workflows/statement-count.ts): `records.list`, `records.create`, and
// every call the home page makes.
//
// The calls of the home page, read from packages/runtime/src and apps/client/src: the shell asks
// `me.get`, `config.resolved` and `branding.get`. The CRM template names no home page of its own, so
// the first page of its navigation, the dashboard, is taken. It asks what its blocks declare
// (`startPage` of nav/prefetch.ts): `records.totals` per figure and chart, `records.list` per list;
// then `records.labels` for the references a shown row holds (`useLabels` of
// data/RuntimeDataProvider.tsx).
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../../src/jobs/index.ts';
import { runtimeReader } from '../../../src/middleware/tenant-state.ts';
import { type TestClient, testApp } from '../../../src/testing.ts';
import { setEventTriggerRuntime, setStepRuntime } from '../../../src/workflows/testing.ts';
import { overrideFeatures } from '../../permissions/support.ts';
import {
  crmWorkspace,
  DEAL,
  NAME,
  objectOf,
  STAGE,
  type Workspace,
} from '../../procedures/support.ts';
import { countStatements } from '../../workflows/statement-count.ts';
import { CORE, caseRole, EVENTS, eventWorkflow, writeEventOf, written } from './starts.ts';

const TOPIC = 'advertising.funds.failed';
const TASK = objectOf('record_type', 'task').id;
const taskField = (key: string) => objectOf('field', key, TASK).id;
const DEAL_OF_TASK = taskField('deal');

interface Side {
  ws: Workspace;
  as: TestClient;
  dealId: string;
}
let on: Side;
let off: Side;

type Values = Record<string, unknown>;
async function ok<T>(as: TestClient, procedure: string, input?: unknown): Promise<T> {
  const res = await as.call(procedure, input);
  expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
}
const create = (as: TestClient, typeId: string, values: Values) =>
  ok<{ id: string }>(as, 'records.create', { typeId, values });

beforeAll(async () => {
  const workflow = eventWorkflow(newId(), { topic: TOPIC });
  const spaces = await Promise.all([
    crmWorkspace('standard', [caseRole, workflow]),
    crmWorkspace('standard'),
  ]);
  await overrideFeatures(spaces[0].tenantId, { [CORE]: true, [EVENTS]: true });
  await overrideFeatures(spaces[1].tenantId, { [CORE]: false, [EVENTS]: false });
  // Made after the overrides: the app reads them. Its clock stands still, so the tenant's state is
  // read once and not again in the middle of a count.
  const app = testApp({ now: () => 0 });
  const side = async (ws: Workspace): Promise<Side> => {
    const { session, userId } = ws.members.admin;
    const as = app.as(session, ws.host);
    const { id: dealId } = await create(as, DEAL, { [NAME]: 'In the list', [STAGE]: 'lead' });
    // An open task of the user, so the dashboard's list has a row with a reference to name.
    await create(as, TASK, {
      [taskField('title')]: 'Call back',
      [taskField('assignee')]: userId,
      [taskField('done')]: false,
      [DEAL_OF_TASK]: dealId,
    });
    return { ws, as, dealId };
  };
  [on, off] = [await side(spaces[0]), await side(spaces[1])];
  resetJobs();
  registerServerJobs();
  setEventTriggerRuntime(runtimeReader());
  setStepRuntime(runtimeReader());
}, 60_000);

afterAll(async () => {
  setEventTriggerRuntime(null);
  setStepRuntime(null);
  await closeJobsHarness();
  resetJobs();
}, 30_000);

/** The calls counted per side, after two that warm the caches. */
const COUNTED = 5;

/** The statements of each counted call, the two sides in turn. */
async function counts(call: (side: Side, n: number) => Promise<unknown>) {
  const out = { on: [] as number[], off: [] as number[] };
  for (let n = 0; n < 2 + COUNTED; n += 1) {
    for (const [name, side] of [
      ['on', on],
      ['off', off],
    ] as const) {
      const sent = await countStatements(async () => {
        await call(side, n);
      });
      if (n >= 2) out[name].push(sent);
    }
  }
  return out;
}

/**
 * Equal in the typical call (the median) and in the leanest (the minimum): a 30 s cache that runs
 * out on a slow machine adds a statement to a call now and then, on either side, while a statement
 * the keys added would be in every count (as KW5 in ../../workflows/triggers.test.ts).
 */
async function costsNothing(call: (side: Side, n: number) => Promise<unknown>, what: string) {
  const seen = await counts(call);
  const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);
  const typical = (xs: number[]) => sorted(xs)[Math.floor(xs.length / 2)];
  const text = `${what}: on ${seen.on.join(', ')}; off ${seen.off.join(', ')}`;
  process.stdout.write(`statements of ${text}\n`);
  expect(Math.min(...seen.off), text).toBeGreaterThan(0);
  expect(typical(seen.on), text).toBe(typical(seen.off));
  expect(Math.min(...seen.on), text).toBe(Math.min(...seen.off));
}

interface Block {
  type: string;
  settings: Values & { pageSize?: number };
  children?: Block[];
  slots?: Record<string, Block[]>;
}
interface Resolved {
  config: {
    homePageId?: string;
    navigation: { pageId?: string }[];
    pages: { id: string; root: Block }[];
  };
}

/** The reads the blocks of the home page declare, as the runtime sends them. */
async function homeReads(as: TestClient): Promise<{ procedure: string; input: Values }[]> {
  const { config } = await ok<Resolved>(as, 'config.resolved');
  const id = config.homePageId ?? config.navigation[0]?.pageId;
  const page = config.pages.find((p) => p.id === id);
  if (!page) throw new Error('the workspace has no first page');
  const reads: { procedure: string; input: Values }[] = [];
  const walk = (block: Block): void => {
    const { typeId, filter, sort, groupBy, measure, pageSize } = block.settings;
    const of = { typeId, ...(filter ? { filter } : {}) };
    if (block.type === 'figure' || block.type === 'chart') {
      const input = { ...of, ...(groupBy ? { groupBy } : {}), measures: [measure] };
      reads.push({ procedure: 'records.totals', input });
    } else if (block.type === 'list') {
      reads.push({ procedure: 'records.list', input: { ...of, sort, limit: pageSize } });
    } else if (block.type !== 'text' && block.settings.typeId !== undefined) {
      throw new Error(`the test does not know what the block "${block.type}" reads`);
    }
    for (const child of block.children ?? []) walk(child);
    for (const slot of Object.values(block.slots ?? {})) for (const b of slot) walk(b);
  };
  walk(page.root);
  return reads;
}

describe('with the keys on and an event workflow published, and with both off', () => {
  it('the workspace with the keys does start the workflow; the other starts nothing', async () => {
    for (const [side, runs] of [
      [on, 1],
      [off, 0],
    ] as const) {
      const { tenantId } = side.ws;
      await writeEventOf(tenantId, TOPIC, { chargeId: 'c1', code: 'expired' });
      await runJobsUntilIdle({ tenantIds: [tenantId], maxPasses: 500 });
      expect((await written(tenantId)).runs).toHaveLength(runs);
    }
  }, 30_000);

  it('records.list sends as many statements', async () => {
    const input = { typeId: DEAL, limit: 25 };
    await costsNothing(({ as }) => ok(as, 'records.list', input), 'records.list');
  });

  it('records.create sends as many statements', async () => {
    await costsNothing(
      ({ as }, n) => create(as, DEAL, { [NAME]: `Counted ${n}`, [STAGE]: 'lead' }),
      'records.create',
    );
  });

  it('the calls of the shell around the home page send as many statements', async () => {
    for (const procedure of ['me.get', 'config.resolved', 'branding.get']) {
      await costsNothing(({ as }) => ok(as, procedure), procedure);
    }
  });

  it('what the blocks of the home page read sends as many statements', async () => {
    const reads = await homeReads(on.as);
    expect(await homeReads(off.as)).toEqual(reads);
    const called = reads.map((r) => r.procedure).sort();
    expect(called).toEqual(['records.list', ...Array(4).fill('records.totals')]);
    const list = reads.find((r) => r.procedure === 'records.list');
    const shown = await ok<{ rows: { values: Values }[] }>(on.as, 'records.list', list?.input);
    expect(shown.rows.map((r) => r.values[DEAL_OF_TASK])).toEqual([on.dealId]);
    for (const { procedure, input } of reads) {
      // `fresh`: a total is otherwise answered from memory after the first call.
      const asked = procedure === 'records.totals' ? { ...input, fresh: true } : input;
      await costsNothing(({ as }) => ok(as, procedure, asked), `${procedure} of the home page`);
    }
    await costsNothing(
      ({ as, dealId }) => ok(as, 'records.labels', { typeId: DEAL, ids: [dealId] }),
      'records.labels',
    );
  });
});
