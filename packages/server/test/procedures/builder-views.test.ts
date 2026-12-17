// The feature rule of views (T09BS02, design part 9, 4.5): any operation of `builder.draftApply`
// that touches a view needs `views.core`, read as for a theme or a workflow: an `add` of a view, or
// an id that is a view in the draft, live below, or added as one by an earlier `add` of the call.
// Without the key the operation is VALIDATION `feature_off` at `ops.<index>` and nothing of the
// call is applied. "Without the key" is the default test plan, which leaves `views.core` out.
// T09BS04: the grant of a view, `config.edit.pages`, is judged before the feature: without it each
// of the four operations on a view is FORBIDDEN at the API, the feature on or not, and an id whose
// kind changed under the draft needs the grants of both kinds.
import { applyDraftOps, getDraft } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { featureIssue, forbiddenOp, VIEWS_FEATURE } from '../../src/procedures/builder.ts';
import { type GrantWorkspace, grantWorkspace } from '../permissions/support.ts';
import { DEAL, NAME } from './support.ts';

const viewBody = (name = 'Deals') => ({
  name: { en: name },
  typeId: DEAL,
  sort: [{ field: NAME, dir: 'asc' }],
  columns: [NAME, 'createdAt'],
});
const addView = (id = newId()) => ({
  op: 'add' as const,
  object: { id, kind: 'view', key: `x_view_${id.slice(-8)}`, body: viewBody() },
});
const pageBody = () => ({
  title: { en: 'Extra' },
  params: [],
  vars: [],
  root: { id: newId(), type: 'text', v: 1, settings: { text: { en: 'Hello' } } },
});
const addPage = (id = newId()) => ({
  op: 'add' as const,
  object: { id, kind: 'page', key: `x_page_${id.slice(-8)}`, body: pageBody() },
});

const seedActor = { userId: null, staffId: null, requestId: 'builder-views-seed' };

/** Helpers bound to one workspace; the mover holds `config.edit.pages`, the grant of a view. */
function on(g: GrantWorkspace) {
  /** `draftApply` as the mover on the current draft; the draft before the call. */
  const apply = async (ops: unknown[]) => {
    const before = await g.draft();
    const res = await g.call(g.ws.mover, 'builder.draftApply', { expectedRev: before.rev, ops });
    return { ...res, before };
  };
  /** Refused with `feature_off` at `index`; the draft is left as it was. */
  const refusedAt = async (ops: unknown[], index: number, label: string) => {
    const res = await apply(ops);
    expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(422);
    expect(res.data, label).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: `ops.${index}`, code: 'feature_off' }] },
    });
    const after = await g.draft();
    expect(after.rev, `${label}: nothing applied`).toBe(res.before.rev);
    expect(after.doc, `${label}: nothing applied`).toEqual(res.before.doc);
  };
  const applied = async (ops: unknown[], label: string) => {
    const res = await apply(ops);
    expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(200);
    expect((await g.draft()).rev, label).toBeGreaterThan(res.before.rev);
  };
  /**
   * Puts a view into the draft through the store itself, past every check of the request path:
   * how a draft can hold a view while the tenant's features are off.
   */
  const plant = async () => {
    const op = addView();
    const draft = await getDraft(g.ws.db);
    await applyDraftOps(g.ws.db, seedActor, { expectedRev: draft?.rev ?? 0, ops: [op as never] });
    return op.object.id;
  };
  return { apply, refusedAt, applied, plant };
}

/** The default test plan: no `views.core`. */
let off: GrantWorkspace;
/** `views.core` by override. */
let keyed: GrantWorkspace;

beforeAll(async () => {
  off = await grantWorkspace();
  keyed = await grantWorkspace({ features: { [VIEWS_FEATURE]: true } });
  await off.hold('config.edit.pages');
  await keyed.hold('config.edit.pages');
}, 180_000);
afterAll(async () => {
  await off?.discard();
  await keyed?.discard();
});

describe('without views.core (the default test plan)', () => {
  it('refuses an add of a view at its index', async () => {
    const w = on(off);
    await off.discard();
    await w.refusedAt([addView()], 0, 'add');
    await w.refusedAt([addPage(), addView()], 1, 'add after a page');
  });

  it('refuses an update, a remove and a restore of a view the draft holds, each at its index', async () => {
    const w = on(off);
    await off.discard();
    const id = await w.plant();
    await w.refusedAt([{ op: 'update', id, body: viewBody('Other') }], 0, 'update');
    await w.refusedAt([addPage(), { op: 'update', id, body: viewBody('Other') }], 1, 'update');
    await w.refusedAt([{ op: 'remove', id }], 0, 'remove');
    await w.refusedAt([addPage(), { op: 'remove', id }], 1, 'remove');
    await w.refusedAt([{ op: 'restore', id }], 0, 'restore');
    await w.refusedAt([addPage(), addPage(), { op: 'restore', id }], 2, 'restore');
  });

  it('refuses an add that reuses the id of a view, whatever kind it states', async () => {
    const w = on(off);
    await off.discard();
    const id = await w.plant();
    // A page added under the id of a view the draft holds touches that view.
    await w.refusedAt([addPage(id)], 0, 'a page under the id of a view');
  });

  it('refuses a mixed call whole: the page operations before and after the view are not applied', async () => {
    const w = on(off);
    await off.discard();
    await w.refusedAt([addPage(), addView(), addPage()], 1, 'mixed');
    // the same pages alone pass
    await w.applied([addPage(), addPage()], 'pages alone');
  });

  it('refuses an update of an id an earlier add of the call added as a view', async () => {
    const w = on(off);
    await off.discard();
    const id = newId();
    await w.refusedAt([addView(id), { op: 'update', id, body: viewBody('Again') }], 0, 'add');
  });
});

describe('with views.core', () => {
  it('applies an add, an update and a remove of a view', async () => {
    const w = on(keyed);
    await keyed.discard();
    const id = newId();
    await w.applied([addPage(), addView(id)], 'add');
    await w.applied([{ op: 'update', id, body: viewBody('Other') }], 'update');
    await w.applied([{ op: 'remove', id }], 'remove');
  });

  it('lets a restore of a view through the feature rule; the store then finds nothing below', async () => {
    const w = on(keyed);
    await keyed.discard();
    const id = await w.plant();
    // The tenant's own view has no template object below (configuration.md §6.4): the store
    // refuses with `not_found`, never `feature_off`; that a restore of a view below passes is
    // shown on documents built by hand below.
    const res = await w.apply([{ op: 'restore', id }]);
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect(res.data).toMatchObject({ data: { issues: [{ path: 'ops.0', code: 'not_found' }] } });
    expect(JSON.stringify(res.data)).not.toContain('feature_off');
  });

  it('applies an add and an update of the same view in one call', async () => {
    const w = on(keyed);
    await keyed.discard();
    const id = newId();
    await w.applied([addView(id), { op: 'update', id, body: viewBody('Again') }], 'add, update');
  });
});

describe('featureIssue on documents built by hand', () => {
  // The template holds a view (V) and a page (P). The draft holds an override over V, a page
  // entry over the template's view U (an id whose kind changed under the draft), a tombstone over
  // the template's view T and the tenant's own view O.
  const [V, U, T, P, O] = [newId(), newId(), newId(), newId(), newId()];
  const view = (id: string, key: string) => ({ id, kind: 'view', key, rev: 1, body: viewBody() });
  const target = {
    layers: [
      {
        templateId: newId(),
        version: 1,
        doc: {
          objects: [
            view(V, 'v'),
            view(U, 'u'),
            view(T, 't'),
            { id: P, kind: 'page', key: 'p', rev: 1, body: pageBody() },
          ],
        },
      },
    ],
    doc: {
      schemaVersion: 2,
      objects: [
        { ...view(V, 'v'), rev: 2, base: {}, body: viewBody('Mine') },
        { id: U, kind: 'page', key: 'u', rev: 2, base: {}, body: pageBody() },
        { id: T, kind: 'view', key: 't', rev: 2, base: {}, removed: true },
        view(O, 'x_o'),
      ],
    },
  } as never;
  const update = (id: string, body: unknown = viewBody()) => ({ op: 'update', id, body }) as never;
  const remove = (id: string) => ({ op: 'remove', id }) as never;
  const restore = (id: string) => ({ op: 'restore', id }) as never;
  const add = (id: string, kind: string) =>
    ({ op: 'add', object: { id, kind, key: 'x_n', body: {} } }) as never;
  const BASE = ['builder', 'builder.theme', 'builder.role_apps', 'access.rules'];
  const KEYED = [...BASE, VIEWS_FEATURE];

  it('judges add, update, remove and restore of a view: refused without the key, passed with it', () => {
    for (const id of [V, T, O]) {
      for (const op of [update(id), remove(id), restore(id)]) {
        expect(featureIssue(target, [op], BASE), id).toBe(0);
        expect(featureIssue(target, [op], KEYED), id).toBeNull();
      }
    }
    expect(featureIssue(target, [add(newId(), 'view')], BASE)).toBe(0);
    expect(featureIssue(target, [add(newId(), 'view')], KEYED)).toBeNull();
  });

  it('refuses an add that reuses the id of a view below, or of one in the draft', () => {
    // V is a view below and in the draft, T a view below covered by a tombstone, O the tenant's own.
    for (const id of [V, T, O, U]) {
      expect(featureIssue(target, [add(id, 'page')], BASE), id).toBe(0);
      expect(featureIssue(target, [add(id, 'page')], KEYED), id).toBeNull();
    }
  });

  it('judges an id whose kind changed under the draft as a view', () => {
    expect(featureIssue(target, [update(U, pageBody())], BASE)).toBe(0);
    expect(featureIssue(target, [remove(U)], BASE)).toBe(0);
    expect(featureIssue(target, [restore(U)], BASE)).toBe(0);
    expect(featureIssue(target, [restore(U)], KEYED)).toBeNull();
  });

  it('gives an id the kind an earlier add of the call gave it, and refuses a mixed call at the view', () => {
    const X = newId();
    expect(featureIssue(target, [add(X, 'view'), update(X)], KEYED)).toBeNull();
    expect(featureIssue(target, [add(X, 'page'), update(X, pageBody())], BASE)).toBeNull();
    expect(featureIssue(target, [update(P, pageBody()), remove(V)], BASE)).toBe(1);
    expect(featureIssue(target, [update(P, pageBody()), add(X, 'view'), update(X)], BASE)).toBe(1);
    expect(featureIssue(target, [add(X, 'page'), update(X, viewBody())], BASE)).toBeNull();
    // An id nobody knows asks for nothing; the store refuses it.
    expect(featureIssue(target, [update(newId())], BASE)).toBeNull();
    expect(featureIssue(target, [update(P, pageBody())], BASE)).toBeNull();
  });
});

describe('without config.edit.pages (T09BS04)', () => {
  /** The mover holds only `config.edit.data`; FORBIDDEN, and the draft is left as it was. */
  const forbidden = async (g: GrantWorkspace, ops: unknown[], label: string) => {
    const res = await on(g).apply(ops);
    expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(403);
    expect(res.data, label).toMatchObject({ code: 'FORBIDDEN' });
    const after = await g.draft();
    expect(after.rev, `${label}: nothing applied`).toBe(res.before.rev);
    expect(after.doc, `${label}: nothing applied`).toEqual(res.before.doc);
  };

  it('refuses an add, an update, a remove and a restore of a view, with or without views.core', async () => {
    for (const g of [keyed, off]) {
      const w = on(g);
      await g.discard();
      const id = await w.plant();
      await g.hold('config.edit.data');
      try {
        await forbidden(g, [addView()], 'add');
        await forbidden(g, [{ op: 'update', id, body: viewBody('Other') }], 'update');
        await forbidden(g, [{ op: 'remove', id }], 'remove');
        await forbidden(g, [{ op: 'restore', id }], 'restore');
        // A page under the id of the view touches the view.
        await forbidden(g, [addPage(id)], 'a page under the id of a view');
      } finally {
        await g.hold('config.edit.pages');
      }
    }
  });

  it('asks for the grants of both kinds when an entry of the draft covers a view below', () => {
    // The template holds a view W; the draft holds a field entry under the same id.
    const W = newId();
    const target = {
      layers: [{ templateId: newId(), version: 1, doc: { objects: [{ id: W, kind: 'view' }] } }],
      doc: { schemaVersion: 2, objects: [{ id: W, kind: 'field', key: 'x_w', rev: 2, body: {} }] },
    } as never;
    const grants = (...keys: string[]) =>
      Object.fromEntries(
        ['config.edit.pages', 'config.edit.data'].map((k) => [k, keys.includes(k)]),
      ) as never;
    for (const op of [
      { op: 'update', id: W, body: {} },
      { op: 'remove', id: W },
      { op: 'restore', id: W },
    ] as never[]) {
      expect(forbiddenOp(target, [op], grants('config.edit.data'))).toBe(0);
      expect(forbiddenOp(target, [op], grants('config.edit.pages'))).toBe(0);
      expect(forbiddenOp(target, [op], grants('config.edit.data', 'config.edit.pages'))).toBeNull();
    }
    // And the feature: the view below is touched, so `views.core` is needed as well.
    expect(featureIssue(target, [{ op: 'restore', id: W } as never], ['builder'])).toBe(0);
    expect(featureIssue(target, [{ op: 'restore', id: W } as never], [VIEWS_FEATURE])).toBeNull();
  });
});
