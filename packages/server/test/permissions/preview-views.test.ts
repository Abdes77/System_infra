// Views in a preview (T09BS04; design part 9, 2.35, 2.36; configuration.md §5.11, §8.3). A `pages`
// preview (a member who may edit pages but not publish) gives the published views, judged with the
// published policy, whatever the draft says about views or roles. A `full` preview (a publisher)
// gives the draft's views, judged with the draft's policy within the publisher's live roles
// (T12DS06a), and its record reads follow that policy. A preview as roles
// (`x-config-preview-roles`) of a publisher gives the views the previewed roles see and whose fields
// the previewer sees too; a records call through a view that names a field hidden from the
// previewer is refused, because the record access of that preview is the intersection of the
// previewer's policy and the roles'.
//
// The records calls are the query `expandView` (`@erp/runtime`) sends for a view without a block
// filter and outside a page: the view's type, filter and sort for `records.list`; its type, filter,
// grouping and measures for `records.totals` (packages/runtime/test/views.test.ts proves that
// expansion). The server sees nothing but that ordinary query.
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, ROLE_PREVIEW_FEATURE } from '../../src/context.ts';
import {
  AMOUNT,
  DEAL,
  LIMITED_ROLE,
  type Member,
  NAME,
  ROLE_IDS,
  STAGE,
} from '../procedures/support.ts';
import { type GrantWorkspace, grantWorkspace, type View } from './support.ts';

const actor = { userId: null, staffId: null, requestId: 'preview-views-test' };
const READ_ONLY = { [PREVIEW_HEADER]: '1' };
const asRoles = (...ids: string[]) => ({ [PREVIEW_ROLES_HEADER]: ids.join(',') });
type Headers = Record<string, string>;

interface ResolvedView {
  id: string;
  key: string;
  name: { en: string };
  typeId: string;
  filter?: unknown;
  sort?: unknown;
  groupBy?: unknown;
  measures?: unknown;
}
interface Resolved {
  heldRoleIds: string[];
  pages: { id: string }[];
  views?: ResolvedView[];
}
interface Row {
  id: string;
  values: Record<string, unknown>;
}

const V_NAME = newId();
const V_AMOUNT = newId();
const V_SUM = newId();
const V_STAGE = newId();
const V_DRAFT = newId();
const DRAFT_PAGE = newId();

const view = (id: string, key: string, body: Record<string, unknown>) => ({
  op: 'add',
  object: { id, kind: 'view', key, body: { name: { en: key }, typeId: DEAL, ...body } },
});
const notEmpty = (field: string) => ({
  v: 1,
  root: { op: 'not', arg: { op: 'empty', arg: { field } } },
});

let g: GrantWorkspace;
let amountDeal: Row;
const admin = () => g.ws.members.admin;
const mover = () => g.ws.mover;
const hold = (...roleIds: string[]) => setUserRoles(g.ws.db, actor, mover().userId, roleIds);

async function ok<T>(res: Promise<{ status: number; data: unknown }>, label = ''): Promise<T> {
  const r = await res;
  expect(r.status, `${label} ${JSON.stringify(r.data)}`).toBe(200);
  return r.data as T;
}
const resolvedAs = async (m: Member, headers: Headers = {}): Promise<Resolved> =>
  (await ok<{ config: Resolved }>(g.call(m, 'config.resolved', undefined, headers))).config;
const viewOf = (config: Resolved, id: string): ResolvedView => {
  const found = config.views?.find((v) => v.id === id);
  if (!found) throw new Error(`view ${id} is not given`);
  return found;
};
/** The `records.list` query of a view, as `expandView` builds it. */
const listOf = (v: ResolvedView) => ({
  typeId: v.typeId,
  ...(v.filter === undefined ? {} : { filter: v.filter }),
  ...(v.sort === undefined ? {} : { sort: v.sort }),
});
/** The `records.totals` query of a view, as `expandView` builds it. */
const totalsOf = (v: ResolvedView) => ({
  typeId: v.typeId,
  ...(v.filter === undefined ? {} : { filter: v.filter }),
  ...(v.groupBy === undefined ? {} : { groupBy: v.groupBy }),
  measures: v.measures ?? [{ fn: 'count' }],
});
const refusedUnknownField = (res: { status: number; data: unknown }, label: string) => {
  expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(422);
  expect(res.data, label).toMatchObject({ code: 'VALIDATION' });
  expect(JSON.stringify(res.data), label).toContain('unknown_field');
};

beforeAll(async () => {
  g = await grantWorkspace({ features: { 'views.core': true, [ROLE_PREVIEW_FEATURE]: true } });
  await g.discard();
  const before = await g.draft();
  const applied = await ok<View>(
    g.call(admin(), 'builder.draftApply', {
      expectedRev: before.rev,
      ops: [
        view(V_NAME, 'x_v_name', {
          sort: [{ field: NAME, dir: 'asc' }],
          columns: [NAME, 'createdAt'],
        }),
        view(V_AMOUNT, 'x_v_amount', {
          filter: notEmpty(AMOUNT),
          sort: [{ field: NAME, dir: 'asc' }],
          columns: [NAME, AMOUNT],
        }),
        view(V_SUM, 'x_v_sum', { measures: [{ fn: 'count' }, { fn: 'sum', field: AMOUNT }] }),
        view(V_STAGE, 'x_v_stage', { filter: notEmpty(STAGE), columns: [NAME, STAGE] }),
      ],
    }),
    'adding the views',
  );
  await ok(
    g.call(admin(), 'builder.publish', {
      baseVersion: applied.baseVersion,
      expectedRev: applied.rev,
    }),
    'publishing the views',
  );
  amountDeal = await ok<Row>(
    g.call(admin(), 'records.create', {
      typeId: DEAL,
      values: {
        [NAME]: 'with amount',
        [STAGE]: 'lead',
        [AMOUNT]: { amount: 900, currency: 'EUR' },
      },
    }),
  );
}, 240_000);

afterAll(async () => {
  await g?.discard();
});

describe('a preview as roles', () => {
  it('gives the views of the previewed roles; a read through one naming a field hidden from the previewer is refused', async () => {
    // The mover publishes and holds the limited role (deals without their amount) and views the
    // app as sales, who see the amount.
    await hold(g.roleOf['config.publish'], LIMITED_ROLE);
    const own = await resolvedAs(mover(), READ_ONLY);
    expect(own.views?.map((v) => v.id)).toEqual([V_NAME, V_STAGE]);

    const headers = { ...READ_ONLY, ...asRoles(ROLE_IDS.sales) };
    const previewed = await resolvedAs(mover(), headers);
    expect(previewed.heldRoleIds).toEqual([ROLE_IDS.sales]);
    const sales = await resolvedAs(g.ws.members.sales);
    expect(sales.views?.map((v) => v.id)).toEqual([V_AMOUNT, V_NAME, V_STAGE, V_SUM]);
    // Of those, the ones that name no field hidden from the previewer.
    expect(previewed.views).toEqual(
      sales.views?.filter((v) => v.id === V_NAME || v.id === V_STAGE),
    );

    // The records calls of the others, made all the same, are refused.
    refusedUnknownField(
      await g.call(mover(), 'records.list', listOf(viewOf(sales, V_AMOUNT)), headers),
      'list through the amount view',
    );
    refusedUnknownField(
      await g.call(mover(), 'records.totals', totalsOf(viewOf(sales, V_SUM)), headers),
      'totals through the sum view',
    );
    // A view that names only what the previewer sees reads, without the amount.
    const names = await ok<{ rows: Row[] }>(
      g.call(mover(), 'records.list', listOf(viewOf(previewed, V_NAME)), headers),
    );
    expect(names.rows.map((r) => r.id)).toContain(amountDeal.id);
    expect(JSON.stringify(names.rows)).not.toContain(AMOUNT);

    // Control: the admin, who sees the amount, previewing as sales reads through the same view.
    const asAdmin = await ok<{ rows: Row[] }>(
      g.call(admin(), 'records.list', listOf(viewOf(sales, V_AMOUNT)), {
        ...READ_ONLY,
        ...asRoles(ROLE_IDS.sales),
      }),
    );
    expect(asAdmin.rows.find((r) => r.id === amountDeal.id)?.values[AMOUNT]).toEqual({
      amount: 900,
      currency: 'EUR',
    });
  }, 120_000);
});

describe('a pages and a full preview of a draft that changes views and a role', () => {
  it('gives the published views to a pages preview and the draft views, by the draft policy within the live roles, to a full one', async () => {
    // The draft: the limited role sees the amount but no longer the stage, the name view is
    // renamed, a view and a page are added.
    await g.discard();
    const d = await g.draft();
    await ok<View>(
      g.call(admin(), 'builder.draftApply', {
        expectedRev: d.rev,
        ops: [
          {
            op: 'update',
            id: LIMITED_ROLE,
            body: {
              name: { en: 'Limited' },
              grants: {},
              rules: {
                [DEAL]: {
                  read: { allow: true },
                  create: { allow: true },
                  update: { allow: true },
                  fields: { [STAGE]: 'hidden' },
                },
              },
            },
          },
          {
            op: 'update',
            id: V_NAME,
            body: {
              name: { en: 'Draft name' },
              typeId: DEAL,
              sort: [{ field: NAME, dir: 'asc' }],
              columns: [NAME, 'createdAt'],
            },
          },
          view(V_DRAFT, 'x_v_draft', { columns: [NAME] }),
          {
            op: 'add',
            object: {
              id: DRAFT_PAGE,
              kind: 'page',
              key: 'x_draft_page',
              body: {
                title: { en: 'Draft page' },
                params: [],
                vars: [],
                root: { id: newId(), type: 'text', v: 1, settings: { text: { en: 'Draft' } } },
              },
            },
          },
        ],
      }),
      'the draft',
    );
    try {
      // Without the preview header: the published views of the published policy.
      await hold(g.roleOf['config.edit.pages'], LIMITED_ROLE);
      const published = await resolvedAs(mover());
      expect(published.views?.map((v) => v.id)).toEqual([V_NAME, V_STAGE]);

      // `pages` (may edit pages, may not publish): the draft's page, the published views.
      const pages = await resolvedAs(mover(), READ_ONLY);
      expect(pages.pages.map((p) => p.id)).toContain(DRAFT_PAGE);
      expect(pages.views).toEqual(published.views);
      expect(viewOf(pages, V_NAME).name).toEqual({ en: 'x_v_name' });
      // Its records follow the published policy: the stage view reads, the amount stays hidden.
      await ok(g.call(mover(), 'records.list', listOf(viewOf(pages, V_STAGE)), READ_ONLY));

      // `full` (a publisher): the draft's views, judged with the draft's limited role within the
      // published one: neither the stage (the draft hides it) nor the amount (the published role
      // hides it) is theirs to see, so no view that names one is given.
      await hold(g.roleOf['config.publish'], LIMITED_ROLE);
      const full = await resolvedAs(mover(), READ_ONLY);
      expect(full.pages.map((p) => p.id)).toContain(DRAFT_PAGE);
      expect(full.views?.map((v) => v.id)).toEqual([V_DRAFT, V_NAME]);
      expect(viewOf(full, V_NAME).name).toEqual({ en: 'Draft name' });
      // Its reads follow the same policy: the draft view reads, without the amount; the amount view
      // and the published stage view, which the preview does not give, are refused.
      const names = await ok<{ rows: Row[] }>(
        g.call(mover(), 'records.list', listOf(viewOf(full, V_DRAFT)), READ_ONLY),
      );
      expect(names.rows.map((r) => r.id)).toContain(amountDeal.id);
      expect(JSON.stringify(names.rows)).not.toContain(AMOUNT);
      const amountView = viewOf(await resolvedAs(admin()), V_AMOUNT);
      refusedUnknownField(
        await g.call(mover(), 'records.list', listOf(amountView), READ_ONLY),
        'the amount view in the full preview',
      );
      refusedUnknownField(
        await g.call(mover(), 'records.list', listOf(viewOf(published, V_STAGE)), READ_ONLY),
        'the stage view in the full preview',
      );
      // Outside the preview nothing of the draft counts.
      expect((await resolvedAs(mover())).views).toEqual(published.views);
    } finally {
      await g.discard();
    }
  }, 120_000);
});
