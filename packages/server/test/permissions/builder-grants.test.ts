// The builder grants (design part 4, 4.5 and section 5, K2 case 2): every builder procedure asks
// for the grant that fits it, and every operation of `builder.draftApply` for the grant of the
// kind of object it touches, judged on the stored entry or the object below, never on what the
// request states. One operation without its grant refuses the whole call; nothing is applied.
import { OBJECT_KINDS, type ObjectKind } from '@erp/config';
import { newId } from '@erp/db/id';
import { CONFIG_EDIT_GRANT_KEYS, CONFIG_GRANT_KEYS, type GrantKey } from '@erp/permissions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { forbiddenOp, grantOfKind } from '../../src/procedures/builder.ts';
import { COMPANY, DEAL, NAME, objectOf, ROLE_IDS } from '../procedures/support.ts';
import { GRANT_SETS, type GrantSet, type GrantWorkspace, grantWorkspace } from './support.ts';

/** Whether a grant set holds a key: the key itself, or `customize` for one of the five. */
const holds = (set: GrantSet, key: GrantKey): boolean =>
  set === key || (set === 'customize' && (CONFIG_GRANT_KEYS as readonly string[]).includes(key));
const holdsAny = (set: GrantSet, keys: readonly GrantKey[]): boolean =>
  keys.some((k) => holds(set, k));

/** A valid body of each kind, for an `add` (and, with the template's, for an `update`). */
const freshBody: Record<ObjectKind, () => unknown> = {
  record_type: () => ({ name: { en: 'Thing' }, pluralName: { en: 'Things' }, storage: 'json' }),
  field: () => ({ typeId: DEAL, type: 'text', name: { en: 'Extra' }, order: 900 }),
  nav_item: () => ({ label: { en: 'Extra' }, order: 900 }),
  page: () => ({
    title: { en: 'Extra' },
    params: [],
    vars: [],
    root: { id: newId(), type: 'text', v: 1, settings: { text: { en: 'Hello' } } },
  }),
  role: () => ({ name: { en: 'Extra' }, grants: {}, rules: {} }),
  theme: () => ({ appName: 'Extra', colors: { primary: '#123456' } }),
  // Part 8: a record trigger and one notify step, so the body needs only `workflows.core`.
  workflow: () => {
    const step = newId();
    return {
      name: { en: 'Extra' },
      enabled: true,
      trigger: { kind: 'record', typeId: DEAL, on: ['created'] },
      runAs: { kind: 'trigger' },
      start: step,
      steps: [
        {
          id: step,
          type: 'notify',
          to: { roles: [ROLE_IDS.viewer] },
          title: { en: '{record} was created' },
        },
      ],
    };
  },
  // Part 9: a view of the deals, sorted by name.
  view: () => ({
    name: { en: 'Extra' },
    typeId: DEAL,
    sort: [{ field: NAME, dir: 'asc' }],
    columns: [NAME, 'createdAt'],
  }),
  // T09F: a data source over a connection the workspace need not have.
  data_source: () => ({
    name: { en: 'Extra' },
    kind: 'connector',
    connectionKey: 'shop',
    operation: 'request',
    input: { method: 'GET', path: '/orders' },
    params: [],
    rows: { format: 'json', pointer: '' },
    columns: [{ key: 'number', name: { en: 'Number' }, type: 'text', from: '/number' }],
  }),
};
/**
 * An object of each kind in the template layer under the tenant's draft. The seeded CRM template
 * holds no theme: for such a kind the admin first adds an own object to the draft, and the
 * operations act on that entry.
 */
const below: Partial<Record<ObjectKind, { id: string; body: unknown }>> = {
  record_type: objectOf('record_type', 'company') as { id: string; body: unknown },
  field: objectOf('field', 'name', DEAL) as { id: string; body: unknown },
  nav_item: objectOf('nav_item', 'nav_dashboard') as { id: string; body: unknown },
  page: objectOf('page', 'dashboard') as { id: string; body: unknown },
  role: objectOf('role', 'viewer') as { id: string; body: unknown },
};
const OPS = ['add', 'update', 'remove', 'restore'] as const;
type OpName = (typeof OPS)[number];

const add = (kind: ObjectKind, id = newId()) => ({
  op: 'add' as const,
  object: { id, kind, key: `x_${kind}_${id.slice(-8)}`, body: freshBody[kind]() },
});
/** The object an operation on `kind` acts on: the one below, or the own one the admin added. */
const targetOf = (kind: ObjectKind, ownId: string) =>
  below[kind] ?? { id: ownId, body: freshBody[kind]() };
const opOf = (op: OpName, kind: ObjectKind, ownId: string) => {
  const { id, body } = targetOf(kind, ownId);
  if (op === 'add') return add(kind);
  if (op === 'update') return { op, id, body: structuredClone(body) };
  return { op, id };
};

let g: GrantWorkspace;
const mover = () => g.ws.mover;
const admin = () => g.ws.members.admin;

/** Applies operations as the admin (`customize`); they must pass. */
async function adminApply(ops: unknown[]) {
  const d = await g.draft();
  const res = await g.call(admin(), 'builder.draftApply', { expectedRev: d.rev, ops });
  if (res.status !== 200) throw new Error(`the admin's draftApply answered ${res.status}`);
}
/** `draftApply` as the mover on the current draft; the draft's rev before the call. */
async function moverApply(ops: unknown[]) {
  const before = await g.draft();
  const res = await g.call(mover(), 'builder.draftApply', { expectedRev: before.rev, ops });
  return { ...res, before };
}

beforeAll(async () => {
  // Theme objects need the feature `builder.theme` besides the grant (design part 4, 4.5),
  // workflow objects `workflows.core` (part 8, 2.29), view objects `views.core` (part 9, 4.5) and
  // data source objects `datasources.core` (part 9, 4.6); and the CRM `company` type, which is
  // removed and restored here, holds a validation rule, so showing it again needs
  // `records.formulas` (part 7, 4.6; step T15IS01a); with all five on, only the grants decide
  // here. Their refusals are tested in test/branding, test/workflows/permissions.test.ts and
  // test/procedures/builder-views.test.ts, builder-data-sources.test.ts and
  // builder-formulas.test.ts.
  g = await grantWorkspace({
    features: {
      'builder.theme': true,
      'workflows.core': true,
      'views.core': true,
      'datasources.core': true,
      'records.formulas': true,
    },
  });
}, 120_000);
afterAll(async () => {
  await g.discard();
});

describe('grantOfKind', () => {
  it('names the grant of each kind and none for an unknown one', () => {
    expect(grantOfKind('page')).toBe('config.edit.pages');
    expect(grantOfKind('nav_item')).toBe('config.edit.pages');
    expect(grantOfKind('theme')).toBe('config.edit.pages');
    expect(grantOfKind('record_type')).toBe('config.edit.data');
    expect(grantOfKind('field')).toBe('config.edit.data');
    expect(grantOfKind('role')).toBe('config.edit.roles');
    expect(grantOfKind('workflow')).toBe('config.edit.workflows');
    expect(grantOfKind('view')).toBe('config.edit.pages');
    expect(grantOfKind('data_source')).toBe('config.edit.workflows');
    for (const kind of ['', 'customize', 'toString', '__proto__', 'Workflow']) {
      expect(grantOfKind(kind), kind).toBeNull();
    }
    for (const kind of OBJECT_KINDS) expect(grantOfKind(kind), kind).not.toBeNull();
  });

  it('maps every kind of format 2 (with the workflow of part 8) to its grant, so a new kind without a grant fails here', () => {
    const expected: Record<ObjectKind, GrantKey> = {
      record_type: 'config.edit.data',
      field: 'config.edit.data',
      nav_item: 'config.edit.pages',
      page: 'config.edit.pages',
      role: 'config.edit.roles',
      theme: 'config.edit.pages',
      workflow: 'config.edit.workflows',
      view: 'config.edit.pages',
      data_source: 'config.edit.workflows',
    };
    expect([...OBJECT_KINDS].sort()).toEqual(Object.keys(expected).sort());
    for (const kind of OBJECT_KINDS) {
      expect(grantOfKind(kind), `${kind} has no grant`).toBe(expected[kind]);
      expect(CONFIG_EDIT_GRANT_KEYS as readonly string[], kind).toContain(grantOfKind(kind));
    }
  });
});

describe('forbiddenOp', () => {
  const P = newId();
  const R = newId();
  const grants = (...keys: GrantKey[]) =>
    Object.fromEntries(
      ['customize', 'manageMembers', ...CONFIG_GRANT_KEYS].map((k) => [
        k,
        keys.includes(k as GrantKey),
      ]),
    ) as Record<GrantKey, boolean>;
  const target = {
    layers: [{ templateId: newId(), version: 1, doc: { objects: [{ id: R, kind: 'role' }] } }],
    doc: { schemaVersion: 1, objects: [{ id: P, kind: 'page', key: 'x_p', rev: 1, body: {} }] },
  } as never;

  it('takes the kind of an update from the entry or the object below, never from the body', () => {
    const pages = grants('config.edit.pages');
    expect(forbiddenOp(target, [{ op: 'update', id: P, body: {} as never }], pages)).toBeNull();
    expect(forbiddenOp(target, [{ op: 'update', id: R, body: {} as never }], pages)).toBe(0);
    expect(forbiddenOp(target, [{ op: 'restore', id: R }], pages)).toBe(0);
    expect(forbiddenOp(target, [{ op: 'remove', id: R }], grants('config.edit.roles'))).toBeNull();
  });

  it('gives an id the kind an earlier add of the same call gave it, and finds a later refusal', () => {
    const X = newId();
    const roles = grants('config.edit.roles');
    const addRole = { op: 'add', object: { id: X, kind: 'role', key: 'x_r', body: {} } } as never;
    expect(forbiddenOp(target, [addRole, { op: 'update', id: X, body: {} as never }], roles)).toBe(
      null,
    );
    // Removing the tenant's page and adding its id again as a role is judged as a role.
    const asRole = { op: 'add', object: { id: P, kind: 'role', key: 'x_r', body: {} } } as never;
    expect(
      forbiddenOp(target, [{ op: 'remove', id: P }, asRole], grants('config.edit.pages')),
    ).toBe(1);
  });

  it('asks for both grants when an entry of the draft covers another kind below', () => {
    // An id whose kind changed under the draft: the draft holds a page override and a page
    // tombstone over what the layers now hold as roles.
    const O = newId();
    const T = newId();
    const D = newId();
    const layer = (objects: unknown[]) => ({ templateId: newId(), version: 1, doc: { objects } });
    const covered = {
      layers: [
        layer([
          { id: O, kind: 'role' },
          { id: T, kind: 'role' },
          { id: D, kind: 'role' },
        ]),
        // A later layer removes D: it is not live below, as the store reads the layers.
        layer([{ id: D, kind: 'role', removed: true }]),
      ],
      doc: {
        schemaVersion: 1,
        objects: [
          { id: O, kind: 'page', key: 'o', rev: 2, base: {}, body: {} },
          { id: T, kind: 'page', key: 't', rev: 2, base: {}, removed: true },
          { id: D, kind: 'page', key: 'x_d', rev: 1, body: {} },
        ],
      },
    } as never;
    const pages = grants('config.edit.pages');
    const roles = grants('config.edit.roles');
    const both = grants('config.edit.pages', 'config.edit.roles');
    for (const id of [O, T]) {
      for (const op of [
        { op: 'restore', id },
        { op: 'remove', id },
        { op: 'update', id, body: {} as never },
      ] as const) {
        expect(forbiddenOp(covered, [op], pages), `${op.op} with pages`).toBe(0);
        expect(forbiddenOp(covered, [op], roles), `${op.op} with roles`).toBe(0);
        expect(forbiddenOp(covered, [op], both), `${op.op} with both`).toBeNull();
      }
    }
    // The tenant's own page under an id that is dead below is a page and nothing else.
    expect(forbiddenOp(covered, [{ op: 'remove', id: D }], pages)).toBeNull();
    expect(forbiddenOp(covered, [{ op: 'remove', id: D }], roles)).toBe(0);
  });

  it('leaves an unknown id to the store and refuses everything without an edit grant', () => {
    expect(forbiddenOp(target, [{ op: 'remove', id: newId() }], grants())).toBeNull();
    expect(forbiddenOp(target, [{ op: 'remove', id: P }], grants('config.publish'))).toBe(0);
    expect(forbiddenOp(target, [{ op: 'remove', id: P }], grants('config.edit.workflows'))).toBe(0);
  });
});

describe('every builder procedure against every grant set', () => {
  for (const set of GRANT_SETS) {
    it(`gives ${set} what its grant opens`, async () => {
      await g.hold(set);
      const m = mover();
      const reads = holdsAny(set, CONFIG_GRANT_KEYS);
      expect((await g.call(m, 'builder.draftGet')).status).toBe(reads ? 200 : 403);
      expect((await g.call(m, 'builder.versions')).status).toBe(reads ? 200 : 403);

      // An operation on an id nobody knows passes the grant check and is refused by the store.
      const d = await g.draft();
      const unknown = await g.call(m, 'builder.draftApply', {
        expectedRev: d.rev,
        ops: [{ op: 'remove', id: newId() }],
      });
      expect(unknown.status).toBe(holdsAny(set, CONFIG_EDIT_GRANT_KEYS) ? 422 : 403);

      // A stale revision: CONFLICT for a publisher (the request reached the store), else 403.
      const publishes = holds(set, 'config.publish');
      const stale = d.rev + 1000;
      expect((await g.call(m, 'builder.draftDiscard', { expectedRev: stale })).status).toBe(
        publishes ? 409 : 403,
      );
      expect(
        (await g.call(m, 'builder.publish', { baseVersion: d.baseVersion, expectedRev: stale }))
          .status,
      ).toBe(publishes ? 409 : 403);
      const rollback = await g.call(m, 'builder.rollback', { toVersion: 999_999 });
      if (publishes) expect([403, 200]).not.toContain(rollback.status);
      else expect(rollback.status).toBe(403);
    }, 60_000);
  }

  it('lets config.publish alone discard, publish and roll back', async () => {
    await g.hold('config.publish');
    const m = mover();
    await adminApply([add('field')]);
    let d = await g.draft();
    const discarded = await g.call(m, 'builder.draftDiscard', { expectedRev: d.rev });
    expect(discarded.status).toBe(200);
    expect((await g.draft()).open).toBe(false);

    await adminApply([add('field')]);
    d = await g.draft();
    const published = await g.call(m, 'builder.publish', {
      baseVersion: d.baseVersion,
      expectedRev: d.rev,
    });
    expect(published.status, JSON.stringify(published.data)).toBe(200);
    const version = (published.data as { version: number }).version;
    const back = await g.call(m, 'builder.rollback', { toVersion: version - 1 });
    expect(back.status, JSON.stringify(back.data)).toBe(200);
  }, 60_000);
});

describe('every operation against every object kind', () => {
  for (const set of GRANT_SETS) {
    it(`judges each operation of ${set} by the kind it touches`, async () => {
      await g.hold(set);
      await g.discard();
      for (const kind of OBJECT_KINDS) {
        const grant = grantOfKind(kind) as GrantKey;
        const ownOnly = below[kind] === undefined;
        for (const op of OPS) {
          const ownId = newId();
          if (ownOnly && op !== 'add') await adminApply([add(kind, ownId)]);
          // A restore needs something to restore: the admin removes the object first.
          else if (op === 'restore') {
            await adminApply([{ op: 'remove', id: targetOf(kind, ownId).id }]);
          }
          const res = await moverApply([opOf(op, kind, ownId)]);
          const label = `${set}: ${op} ${kind}`;
          if (holds(set, grant) && ownOnly && op === 'restore') {
            // Judged by the own entry's kind and let through; the store then finds nothing below
            // to restore (configuration.md §6.4) and refuses it, so nothing is applied.
            expect(res.status, `${label} ${JSON.stringify(res.data)}`).not.toBe(403);
            expect(res.status, label).not.toBe(200);
            expect((await g.draft()).rev, `${label}: nothing applied`).toBe(res.before.rev);
          } else if (holds(set, grant)) {
            expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(200);
          } else {
            expect(res.status, label).toBe(403);
            expect((await g.draft()).rev, `${label}: nothing applied`).toBe(res.before.rev);
          }
          await g.discard();
        }
      }
    }, 120_000);
  }
});

describe('what cannot slip through', () => {
  it('refuses a call of two operations of which one lacks its grant, in either order', async () => {
    await g.hold('config.edit.pages');
    await g.discard();
    const page = add('page');
    const field = add('field');
    for (const ops of [
      [page, field],
      [field, page],
      [page, { op: 'remove', id: COMPANY }],
      [page, { op: 'update', id: ROLE_IDS.viewer, body: below.role.body }],
    ]) {
      const res = await moverApply(ops);
      expect(res.status).toBe(403);
      const after = await g.draft();
      expect(after.rev).toBe(res.before.rev);
      expect(after.doc.objects.some((o) => o.id === page.object.id)).toBe(false);
    }
    expect((await moverApply([page])).status).toBe(200);
    await g.discard();
  }, 60_000);

  it('judges an update of a role sent with a body shaped like a page as a role', async () => {
    await g.discard();
    const pageBody = structuredClone(below.page.body);
    await g.hold('config.edit.pages');
    const asPages = await moverApply([{ op: 'update', id: ROLE_IDS.viewer, body: pageBody }]);
    expect(asPages.status).toBe(403);
    expect((await g.draft()).rev).toBe(asPages.before.rev);
    // With the grant of roles the check passes and the store refuses a role with that body.
    await g.hold('config.edit.roles');
    const asRoles = await moverApply([{ op: 'update', id: ROLE_IDS.viewer, body: pageBody }]);
    expect(asRoles.status).toBe(422);
    // The same holds for the tenant's own role of the draft, and for a tombstone of a role.
    await g.hold('config.edit.pages');
    const own = add('role');
    await adminApply([own]);
    expect((await moverApply([{ op: 'update', id: own.object.id, body: pageBody }])).status).toBe(
      403,
    );
    await adminApply([{ op: 'remove', id: ROLE_IDS.sales }]);
    expect((await moverApply([{ op: 'restore', id: ROLE_IDS.sales }])).status).toBe(403);
    expect((await moverApply([{ op: 'update', id: ROLE_IDS.sales, body: pageBody }])).status).toBe(
      403,
    );
    await g.discard();
  }, 60_000);

  it('judges an id by the kind it has now, also when it is removed and added again', async () => {
    await g.discard();
    const page = add('page');
    await adminApply([page]);
    const id = page.object.id;
    const asRole = {
      op: 'add',
      object: { id, kind: 'role', key: 'x_turned', body: freshBody.role() },
    };
    await g.hold('config.edit.pages');
    // In one call: removing the page passes, adding its id as a role does not.
    const both = await moverApply([{ op: 'remove', id }, asRole]);
    expect(both.status).toBe(403);
    expect((await g.draft()).doc.objects.find((o) => o.id === id)?.kind).toBe('page');
    // In two calls: the removal passes, the add as a role is refused.
    expect((await moverApply([{ op: 'remove', id }])).status).toBe(200);
    expect((await moverApply([asRole])).status).toBe(403);
    // An id an earlier add of the same call added takes that kind.
    const fresh = add('page');
    const again = await moverApply([
      fresh,
      { op: 'update', id: fresh.object.id, body: pageBody() },
    ]);
    expect(again.status, JSON.stringify(again.data)).toBe(200);
    // An operation naming an id before the add of that id cannot hide the add from the check.
    const role = add('role');
    expect(
      (await moverApply([{ op: 'update', id: role.object.id, body: pageBody() }, role])).status,
    ).toBe(403);
    await g.hold('config.edit.roles');
    expect(
      (await moverApply([role, { op: 'update', id: role.object.id, body: freshBody.role() }]))
        .status,
    ).toBe(200);
    await g.discard();
  }, 60_000);

  it('answers a stale expectedRev with CONFLICT, also for an operation without its grant', async () => {
    await g.discard();
    await g.hold('config.edit.data');
    const old = await g.draft();
    await adminApply([add('page')]);
    for (const ops of [[add('field')], [add('page')], [{ op: 'remove', id: NAME }]]) {
      const res = await g.call(mover(), 'builder.draftApply', { expectedRev: old.rev, ops });
      expect(res.status).toBe(409);
      expect(res.data).toMatchObject({ data: { reason: 'draft_rev' } });
    }
    await g.discard();
  }, 60_000);
});

const pageBody = () => freshBody.page();
