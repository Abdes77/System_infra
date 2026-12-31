// The two times of the spec (track TAS5, step TAS5S13r): how long opening a shared link takes,
// through the app as a signed-in member, and how long a copy of a screen of 12 blocks takes with the
// stand-in renderer. `pnpm test` (and so `pnpm verify`) runs a short form on 200 deals that proves
// the measurement works, prints its reading and judges nothing; with `SHARE_KPI=1` it runs on 2,000
// deals and fails over the targets. The hosted renderer's own time is a live check (TAS5S17r).
import { performance } from 'node:perf_hooks';
import type { ScreenDoc } from '@erp/api-contract/screen';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { createRoleCache } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkScreen } from '../../src/assistant/screens.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { makeScreenCopy } from '../../src/share/copy.ts';
import { testApp } from '../../src/testing.ts';
import { memberContext, p95 } from '../assistant/screens-support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  NAME,
  objectOf,
  PROBABILITY,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { reportEnv } from '../reports/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const FULL = process.env.SHARE_KPI === '1';
const DEALS = FULL ? 2_000 : 200;
const WARMUP = 10;
const CALLS = FULL ? 200 : 20;
const COPIES = FULL ? 5 : 1;
const SHARED_GET_TARGET_MS = 100;
const COPY_TARGET_MS = 15_000;

const COUNT = { fn: 'count' };
const SUM = { fn: 'sum', field: PROBABILITY };
const CLOSE = objectOf('field', 'expected_close', DEAL).id;
const stages = (objectOf('field', 'stage', DEAL).body as { options: { id: string }[] }).options;

/** A block without its id, which the check makes. */
const block = (type: string, settings: object, children?: object[]) => ({
  type,
  v: 1,
  settings,
  ...(children ? { children } : {}),
});

/** 12 blocks: 4 figures, 3 charts, 3 lists, a board and a text. The first figure holds the rest. */
function twelveBlocks() {
  const filter = {
    v: 1,
    root: {
      op: 'and',
      args: [
        { op: 'gte', left: { field: CLOSE }, right: { value: '2026-03-01' } },
        { op: 'lte', left: { field: 'createdAt' }, right: { var: 'now' } },
      ],
    },
  };
  const figure = (more: object, children?: object[]) =>
    block('figure', { typeId: DEAL, measure: COUNT, ...more }, children);
  const chart = (groupBy: object, measure: object) =>
    block('chart', { typeId: DEAL, groupBy, measure });
  const columns = [
    { field: NAME, total: 'count' },
    { field: PROBABILITY, total: 'sum' },
  ];
  // Not the amount, which the viewer does not see.
  return {
    title: 'Deals',
    root: figure({}, [
      figure({ measure: SUM }),
      figure({ filter }),
      figure({ filter, measure: { fn: 'avg', field: PROBABILITY } }),
      chart({ field: STAGE }, COUNT),
      chart({ field: STAGE }, SUM),
      chart({ field: CLOSE, period: 'month' }, COUNT),
      block('list', { typeId: DEAL, columns, sort: [{ field: PROBABILITY, dir: 'desc' }] }),
      block('list', { typeId: DEAL, columns: [{ field: NAME }, { field: STAGE }], filter }),
      block('list', { typeId: DEAL, columns: [{ field: NAME }, { field: CLOSE }] }),
      block('board', { typeId: DEAL, columnFieldId: STAGE, titleFieldId: NAME }),
      block('text', { text: { en: 'Notes on the deals' } }),
    ]),
  };
}

const stubEnv = reportEnv();
let ws: Workspace;
let screen: ScreenDoc;
let shareId: string;

const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
const open = async () => {
  const { session } = ws.members.viewer;
  const res = await answer<{ screen: ScreenDoc | null; removed: number }>(
    app.as(session, ws.host).call('screens.sharedGet', { id: shareId }),
  );
  expect(res.status).toBe(200);
  return res.data;
};
/** A copy of the screen for the admin, who may export every deal. */
async function copy() {
  const userId = ws.members.admin.userId;
  const found = await recipientAccess(ws.db, ws.tenantId, userId, newId(), null, {
    roles: createRoleCache(),
  });
  if (!found) throw new Error('no access');
  return makeScreenCopy({
    db: ws.db,
    tenantId: ws.tenantId,
    userId,
    access: found.access,
    features: (await platformApi().tenant_runtime(ws.tenantId))?.features ?? [],
    screen,
    title: 'Deals',
    lang: 'en',
    timeZone: 'UTC',
    deadline: Date.now() + 60_000,
  });
}

beforeAll(async () => {
  stubEnv();
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, { 'assistant.share': true, 'assistant.screens': true });
  const admin = await memberContext(ws, ws.members.admin.userId);
  // A few at a time: the rows are made as a member makes them.
  for (let from = 0; from < DEALS; from += 4) {
    await Promise.all(
      Array.from({ length: Math.min(4, DEALS - from) }, (_, n) => {
        const i = from + n;
        return admin.store.create(DEAL, {
          values: {
            [NAME]: `Deal ${i}`,
            [STAGE]: stages[i % stages.length]?.id as string,
            [PROBABILITY]: i % 100,
            [CLOSE]: `2026-${String((i % 12) + 1).padStart(2, '0')}-15`,
          },
        });
      }),
    );
  }
  const checked = checkScreen(admin, twelveBlocks());
  if ('issues' in checked) throw new Error(`refused: ${checked.issues.map((x) => x.code)}`);
  screen = checked.screen;
  const res = await answer<{ id: string }>(
    app
      .as(ws.members.admin.session, ws.host)
      .call('screens.share', { screen, to: 'link', kind: 'link', commandId: newId() }),
  );
  expect(res.status).toBe(200);
  shareId = res.data.id;
}, 240_000);
beforeEach(() => {
  stubEnv();
});

describe('time of opening and copying', () => {
  let sharedGet = Number.NaN;
  let slowestCopy = Number.NaN;

  it('the measured screen has 12 blocks, and the viewer gets all but the text', async () => {
    expect(screen.root.children).toHaveLength(11);
    const got = await open();
    // The sender's text is left out of a link, and with it the block that was only a text.
    expect(got.removed).toBe(1);
    expect(got.screen?.root.children).toHaveLength(10);
  });

  it('measures opening as the viewer', async () => {
    const samples: number[] = [];
    for (let i = 0; i < WARMUP + CALLS; i++) {
      const start = performance.now();
      await open();
      if (i >= WARMUP) samples.push(performance.now() - start);
    }
    expect(samples).toHaveLength(CALLS);
    sharedGet = p95(samples);
  }, 240_000);

  it('measures a copy, the slowest of them', async () => {
    const samples: number[] = [];
    for (let i = 0; i < COPIES; i++) {
      const start = performance.now();
      const made = await copy();
      samples.push(performance.now() - start);
      expect(made.missing).toBe(0);
      expect(made.pdf.byteLength).toBeGreaterThan(0);
    }
    slowestCopy = Math.max(...samples);
  }, 240_000);

  it('prints its reading, judged only when it runs alone', () => {
    process.stdout.write(
      `TAS5 KPI time: shared_get_p95=${sharedGet.toFixed(1)}ms copy_12=${slowestCopy.toFixed(1)}ms blocks=12\n`,
    );
    expect(sharedGet).toBeGreaterThan(0);
    expect(slowestCopy).toBeGreaterThan(0);
    if (FULL) {
      expect(sharedGet, 'screens.sharedGet over its target').toBeLessThanOrEqual(
        SHARED_GET_TARGET_MS,
      );
      expect(slowestCopy, 'a copy over its target').toBeLessThanOrEqual(COPY_TARGET_MS);
    }
  });
});
