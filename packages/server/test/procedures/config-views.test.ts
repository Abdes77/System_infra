// `config.resolved` with views (T09BS02, configuration.md §5.11, design part 9, 2.35, 2.36): the
// tenant publishes two views of the deals. With `views.core` on, each member is given the views
// whose every part they may see, without `roles`; with the feature off (the default test plan) the
// answer has no member `views`. T09BS04: the views are the same in every billing stage that answers
// (`readOnlyView` of `restricted` keeps them; `shut` answers nothing).
import type { ConfigObject } from '@erp/config';
import { BILLING_STAGES, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { configForStage } from '../../src/procedures/config.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  type Member,
  NAME,
  ROLE_IDS,
  type Workspace,
} from './support.ts';

interface Resolved {
  config: {
    recordTypes: { id: string; fields: { id: string }[] }[];
    views?: Record<string, unknown>[];
  };
}

/** For everyone: names only the deal's name and a system field. */
const NAMES = newId();
/** For sales and the limited role: the sum of the amount, which the limited role never sees. */
const AMOUNTS = newId();
const names = {
  id: NAMES,
  kind: 'view',
  key: 'x_names',
  rev: 1,
  body: {
    name: { en: 'Deals by name' },
    typeId: DEAL,
    sort: [{ field: NAME, dir: 'asc' }],
    columns: [NAME, 'createdAt'],
  },
} as ConfigObject;
const amounts = {
  id: AMOUNTS,
  kind: 'view',
  key: 'x_amounts',
  rev: 1,
  body: {
    name: { en: 'Amount of all deals' },
    typeId: DEAL,
    measures: [{ fn: 'count' }, { fn: 'sum', field: AMOUNT }],
    roles: [ROLE_IDS.sales, LIMITED_ROLE],
  },
} as ConfigObject;

let ws: Workspace;
beforeAll(async () => {
  ws = await crmWorkspace('standard', [names, amounts]);
}, 120_000);

const resolvedFor = async (app: ReturnType<typeof testApp>, m: Member) => {
  const res = await answer<Resolved>(app.as(m.session, ws.host).call('config.resolved'));
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data.config;
};

describe('config.resolved and views', () => {
  it('has no views member while views.core is off', async () => {
    const app = testApp();
    for (const role of ['admin', 'sales', 'viewer', 'limited'] as const) {
      const config = await resolvedFor(app, ws.members[role]);
      expect(
        config.recordTypes.some((t) => t.id === DEAL),
        role,
      ).toBe(true);
      expect('views' in config, role).toBe(false);
    }
  });

  it('with views.core on gives each member the views they may see whole, without roles', async () => {
    await overrideFeatures(ws.tenantId, { 'views.core': true });
    // A new app reads the tenant's features again.
    const app = testApp();
    const sales = await resolvedFor(app, ws.members.sales);
    expect(sales.views).toEqual([
      {
        id: AMOUNTS,
        key: 'x_amounts',
        name: { en: 'Amount of all deals' },
        typeId: DEAL,
        measures: [{ fn: 'count' }, { fn: 'sum', field: AMOUNT }],
      },
      { id: NAMES, key: 'x_names', ...names.body },
    ]);
    for (const view of sales.views ?? []) expect('roles' in view).toBe(false);

    // The limited role holds a role the view names but never sees the amount: not given.
    const limited = await resolvedFor(app, ws.members.limited);
    const deal = limited.recordTypes.find((t) => t.id === DEAL);
    expect(deal?.fields.map((f) => f.id)).not.toContain(AMOUNT);
    expect(limited.views?.map((v) => v.id)).toEqual([NAMES]);
    expect(JSON.stringify(limited.views)).not.toContain(AMOUNT);

    // The viewer holds no role the view names.
    const viewer = await resolvedFor(app, ws.members.viewer);
    expect(viewer.views?.map((v) => v.id)).toEqual([NAMES]);
  });

  it('keeps the views in every billing stage that answers (T09BS04)', async () => {
    const DAY = 86_400_000;
    const overdueFor = (days: number | null) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
           values ($1::uuid, $2, now())
           on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
          [ws.tenantId, days === null ? null : new Date(Date.now() - days * DAY)],
        ),
      );
    try {
      const baseline = await resolvedFor(testApp(), ws.members.sales);
      expect(baseline.views?.map((v) => v.id)).toEqual([AMOUNTS, NAMES]);
      // `configForStage` in each stage: the views as they are (restricted changes access only).
      for (const stage of BILLING_STAGES) {
        expect(configForStage(baseline as never, stage).views, stage).toEqual(baseline.views);
      }
      // Through the API: past due and read-only answer the same views; shut answers nothing.
      for (const [days, stage] of [
        [3, 'past_due'],
        [15, 'restricted'],
      ] as const) {
        await overdueFor(days);
        expect((await platformApi().billing_stage(ws.tenantId)).stage).toBe(stage);
        expect((await resolvedFor(testApp(), ws.members.sales)).views, stage).toEqual(
          baseline.views,
        );
      }
      await overdueFor(31);
      const shut = await answer(
        testApp().as(ws.members.sales.session, ws.host).call('config.resolved'),
      );
      expect(shut.status).toBe(402);
      expect(JSON.stringify(shut.data)).not.toContain(AMOUNTS);
    } finally {
      await overdueFor(null);
    }
  });
});
