// T12CS06 (design part 12, 2.6, 2.7, 2.9, 4.1): through the API, `builder.draftApply` →
// `builder.draftGet` → `builder.publish` keeps a role with role variables, a link rule (`via`) and
// an `orgUnit` field with `orgUnitDefault` exactly as sent when the tenant has the feature
// `access.rules`; nothing of them is dropped by the API's schemas, and `config.resolved` shows such
// an action as opaque. Without the key each is VALIDATION `feature_off` at its operation, while an
// operation that leaves such a member as it was (a role's name edited next to an unchanged link
// rule, an `orgUnit` field renamed) is not refused, and a change cannot be split over two
// operations.
import { getPublished } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCESS_RULES_FEATURE, featureIssue } from '../../src/procedures/builder.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { lastKnownBodyCases } from './builder-last-known.cases.ts';
import { crmWorkspace, DEAL, type Member, NAME, objectOf, type Workspace } from './support.ts';

const COMPANY_FIELD = objectOf('field', 'company', DEAL).id;
const BRANCH = newId();
const SCOPED = newId();
const LINKED = newId();
const actor = { userId: null, staffId: null, requestId: 'builder-access-rules' };

interface Entry {
  id: string;
  kind: string;
  key: string;
  body?: unknown;
}
interface View {
  open: boolean;
  baseVersion: number;
  rev: number;
  doc: { objects: Entry[] };
}

const expr = (root: Record<string, unknown>) => ({ v: 1, root });
const branchField = {
  id: BRANCH,
  kind: 'field' as const,
  key: 'x_branch',
  body: {
    typeId: DEAL,
    type: 'orgUnit',
    name: { en: 'Branch' },
    order: 200,
    orgUnitDefault: 'creator',
  },
};
const scopedRole = {
  id: SCOPED,
  kind: 'role' as const,
  key: 'x_scoped',
  body: {
    name: { en: 'Scoped' },
    grants: {},
    rules: {
      [DEAL]: {
        read: {
          allow: true,
          when: expr({ op: 'in', left: { field: BRANCH }, right: [{ var: 'user.orgUnitsBelow' }] }),
        },
        update: {
          allow: true,
          when: expr({ op: 'eq', left: { field: BRANCH }, right: { var: 'user.primaryOrgUnit' } }),
        },
      },
    },
  },
};
const linkedRole = {
  id: LINKED,
  kind: 'role' as const,
  key: 'x_linked',
  body: {
    name: { en: 'Linked' },
    grants: {},
    rules: {
      [DEAL]: {
        read: {
          allow: true,
          when: expr({ op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.colleagues' }] }),
          via: [{ field: COMPANY_FIELD }],
        },
        create: { allow: true },
      },
    },
  },
};

let ws: Workspace;
let app: ReturnType<typeof testApp>;

async function call(m: Member, procedure: string, input?: unknown) {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        cookie: m.session.cookie,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  return { status: res.status, data: text ? (JSON.parse(text) as { json?: unknown }).json : {} };
}
const admin = () => ws.members.admin;
const draft = async () => ((await call(admin(), 'builder.draftGet')).data as { draft: View }).draft;
const apply = async (ops: unknown[]) => {
  const before = await draft();
  return call(admin(), 'builder.draftApply', { expectedRev: before.rev, ops });
};
const discard = async () => {
  const d = await draft();
  if (d.open) await call(admin(), 'builder.draftDiscard', { expectedRev: d.rev });
};
/** Sets the key by override and makes a new app, which reads the tenant's features afresh. */
async function withAccessRules(on: boolean): Promise<void> {
  await overrideFeatures(ws.tenantId, { 'access.rules': on });
  app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
}
const bodyIn = (objects: Entry[], id: string) => objects.find((o) => o.id === id)?.body;

beforeAll(async () => {
  ws = await crmWorkspace();
}, 120_000);
afterAll(async () => {
  await discard();
});

describe('with the feature access.rules', () => {
  it('draftApply, draftGet and publish keep every new member unchanged', async () => {
    await withAccessRules(true);
    const applied = await apply([
      { op: 'add', object: branchField },
      { op: 'add', object: scopedRole },
      { op: 'add', object: linkedRole },
    ]);
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const view = await draft();
    expect(bodyIn(view.doc.objects, BRANCH)).toEqual(branchField.body);
    expect(bodyIn(view.doc.objects, SCOPED)).toEqual(scopedRole.body);
    expect(bodyIn(view.doc.objects, LINKED)).toEqual(linkedRole.body);
    expect((applied.data as { issues: unknown[] }).issues).toEqual([]);

    const published = await call(admin(), 'builder.publish', {
      baseVersion: view.baseVersion,
      expectedRev: view.rev,
    });
    expect(published.status, JSON.stringify(published.data)).toBe(200);
    const stored = await getPublished(ws.db);
    expect(stored).not.toBeNull();
    const objects = (stored?.doc as { objects: Entry[] } | undefined)?.objects ?? [];
    expect(bodyIn(objects, BRANCH)).toEqual(branchField.body);
    expect(bodyIn(objects, SCOPED)).toEqual(scopedRole.body);
    expect(bodyIn(objects, LINKED)).toEqual(linkedRole.body);
  });

  it('config.resolved shows the variable role and the link rule as opaque', async () => {
    for (const [roleId, action] of [
      [SCOPED, 'update'],
      [LINKED, 'read'],
    ] as const) {
      await setUserRoles(ws.db, actor, ws.mover.userId, [roleId]);
      const res = await call(ws.mover, 'config.resolved');
      expect(res.status).toBe(200);
      const config = (res.data as { config: { recordTypes: Record<string, unknown>[] } }).config;
      const deal = config.recordTypes.find((t) => t.id === DEAL) as {
        access: Record<string, unknown>;
        fields: Record<string, unknown>[];
      };
      expect(deal.access[action]).toEqual({ allow: true, opaque: true });
      expect(deal.fields.find((f) => f.id === BRANCH)).toMatchObject({
        type: 'orgUnit',
        orgUnitDefault: 'creator',
      });
    }
  });
});

describe('without the feature access.rules', () => {
  beforeAll(async () => {
    await withAccessRules(false);
  });

  const refused = async (ops: unknown[], index: number, label: string) => {
    const before = await draft();
    const res = await apply(ops);
    expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(422);
    expect(res.data, label).toMatchObject({
      data: { issues: [{ path: `ops.${index}`, code: 'feature_off' }] },
    });
    const after = await draft();
    expect(after.rev, `${label}: nothing applied`).toBe(before.rev);
  };
  const role = (key: string, rules: Record<string, unknown>) => ({
    op: 'add',
    object: { id: newId(), kind: 'role', key, body: { name: { en: key }, grants: {}, rules } },
  });

  it('refuses a variable role, a link rule and an orgUnit field', async () => {
    await refused([role('x_v', scopedRole.body.rules)], 0, 'role variable');
    await refused(
      [role('x_l', { [DEAL]: { read: { allow: true, via: [{ field: COMPANY_FIELD }] } } })],
      0,
      'link rule',
    );
    await refused(
      [{ op: 'add', object: { ...branchField, id: newId(), key: 'x_other' } }],
      0,
      'orgUnit field with orgUnitDefault',
    );
    const { orgUnitDefault: _d, ...plainUnit } = branchField.body;
    await refused(
      [{ op: 'add', object: { ...branchField, id: newId(), key: 'x_plain', body: plainUnit } }],
      0,
      'orgUnit field',
    );
    // A change of the link rule of a published role, and the default of a published field.
    const rules = {
      [DEAL]: { ...linkedRole.body.rules[DEAL], read: { allow: true, via: [{ field: NAME }] } },
    };
    await refused(
      [{ op: 'update', id: LINKED, body: { ...linkedRole.body, rules } }],
      0,
      'changed via',
    );
    await refused([{ op: 'update', id: BRANCH, body: plainUnit }], 0, 'orgUnitDefault dropped');
  });

  // "Copy this role's app" sends the source's rules whole. In the CRM template the lines of a quote
  // follow their quote (`via`), so `sales` cannot be copied here; its button is off for that.
  it('refuses the copy of the role sales of the CRM template, for the links of its quote lines', async () => {
    const { grants, rules } = objectOf('role', 'sales').body as {
      grants: Record<string, unknown>;
      rules: Record<string, Record<string, { via?: unknown }>>;
    };
    const copy = (key: string, of: typeof rules) => ({
      op: 'add',
      object: { id: newId(), kind: 'role', key, body: { name: { en: key }, grants, rules: of } },
    });
    await refused([copy('x_sales_copy', rules)], 0, 'sales');

    const line = objectOf('record_type', 'quote_line').id;
    const linked = Object.entries(rules).flatMap(([typeId, actions]) =>
      Object.entries(actions).flatMap(([action, r]) => (r.via ? [[typeId, action]] : [])),
    );
    expect(linked).toEqual(['create', 'update', 'delete'].map((action) => [line, action]));
    // Nothing else in it needs the key: without those links the same role is taken.
    const plain = structuredClone(rules);
    for (const r of Object.values(plain[line] ?? {})) delete r.via;
    const res = await apply([copy('x_sales_plain', plain)]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    await discard();
  });

  it('does not refuse an operation that leaves such members as they were', async () => {
    const renamed = { ...linkedRole.body, name: { en: 'Linked, renamed' } };
    const res = await apply([
      { op: 'update', id: LINKED, body: renamed },
      { op: 'update', id: BRANCH, body: { ...branchField.body, name: { en: 'Office' } } },
      // A plain role needs no key.
      role('x_plain_role', { [DEAL]: { read: { allow: true } } }),
    ]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const view = await draft();
    expect(bodyIn(view.doc.objects, LINKED)).toEqual(renamed);
    await discard();
  });

  it('cannot be passed by changing a role in two operations', async () => {
    const renamed = { ...linkedRole.body, name: { en: 'Linked, renamed' } };
    const changed = {
      ...renamed,
      rules: { [DEAL]: { read: { allow: true, via: [{ field: NAME }] } } },
    };
    await refused(
      [
        { op: 'update', id: LINKED, body: renamed },
        { op: 'update', id: LINKED, body: changed },
      ],
      1,
      'split change',
    );
    // A new plain role given a variable condition by a second operation of the call.
    const add = role('x_later', { [DEAL]: { read: { allow: true } } });
    const later = {
      op: 'update',
      id: add.object.id,
      body: { ...add.object.body, rules: scopedRole.body.rules },
    };
    await refused([add, later], 1, 'added, then scoped');
  });
});

// The comparison itself, without a database: what each operation is compared with (review of
// T12CS06). Every operation is judged against the state before the call, so no order of
// operations in one call writes a governed member the tenant did not already have.
describe('featureIssue and access.rules', () => {
  const R = newId();
  const F = newId();
  const TEMPLATE = newId();
  const via = [{ field: COMPANY_FIELD }];
  const scoped = expr({ op: 'in', left: { field: F }, right: [{ var: 'user.orgUnits' }] });
  const roleBody = (more: Record<string, unknown> = {}) => ({
    name: { en: 'Agent' },
    grants: {},
    rules: {
      [DEAL]: {
        read: { allow: true, when: scoped, via },
        update: { allow: true, when: scoped },
        create: { allow: true },
      },
    },
    ...more,
  });
  const plainBody = {
    name: { en: 'Agent' },
    grants: {},
    rules: { [DEAL]: { read: { allow: true } } },
  };
  const fieldBody = (more: Record<string, unknown> = {}) => ({ ...branchField.body, ...more });
  const layers = [
    {
      templateId: TEMPLATE,
      version: 1,
      doc: {
        schemaVersion: 2,
        objects: [
          { id: R, kind: 'role', key: 'agent', rev: 1, body: roleBody() },
          { id: F, kind: 'field', key: 'branch', rev: 1, body: fieldBody() },
        ],
      },
    },
  ];
  const targetOf = (objects: unknown[]) =>
    ({ layers, doc: { schemaVersion: 2, objects } }) as never;
  const target = targetOf([]);
  const update = (id: string, body: unknown) => ({ op: 'update', id, body }) as never;
  const add = (id: string, kind: string, body: unknown) =>
    ({ op: 'add', object: { id, kind, key: 'x_new', body } }) as never;
  const remove = (id: string) => ({ op: 'remove', id }) as never;
  const restore = (id: string) => ({ op: 'restore', id }) as never;
  const issue = (t: never, ops: never[], features: string[] = []) => featureIssue(t, ops, features);

  it('passes what leaves the governed members as they were, whatever the order of their keys', () => {
    expect(issue(target, [update(R, roleBody({ name: { en: 'Renamed' } }))])).toBeNull();
    expect(
      issue(target, [update(F, fieldBody({ name: { en: 'Office' }, required: true }))]),
    ).toBeNull();
    // The same rules written with their members in another order.
    const reordered = {
      grants: {},
      rules: {
        [DEAL]: {
          create: { allow: true },
          update: { when: scoped, allow: true },
          read: { via, when: scoped, allow: true },
        },
      },
      name: { en: 'Agent' },
    };
    expect(issue(target, [update(R, reordered)])).toBeNull();
    // A rule beside them that uses nothing of the key may change.
    const more = roleBody();
    (more.rules[DEAL] as Record<string, unknown>).delete = { allow: true };
    (more.rules[DEAL] as Record<string, unknown>).create = { allow: false };
    expect(issue(target, [update(R, more)])).toBeNull();
    expect(issue(target, [remove(R), restore(R), remove(F)])).toBeNull();
  });

  it('refuses every change of a governed member, and none with the key', () => {
    const rulesOf = (read: unknown, updateRule: unknown = { allow: true, when: scoped }) =>
      roleBody({ rules: { [DEAL]: { read, update: updateRule, create: { allow: true } } } });
    const other = expr({ op: 'in', left: { field: F }, right: [{ var: 'user.orgUnitsBelow' }] });
    const changes: [string, never][] = [
      [
        'another link field',
        update(R, rulesOf({ allow: true, when: scoped, via: [{ field: NAME }] })),
      ],
      [
        'one more link field',
        update(R, rulesOf({ allow: true, when: scoped, via: [...via, { field: NAME }] })),
      ],
      ['the link rule dropped', update(R, rulesOf({ allow: true, when: scoped }))],
      ['the condition beside the link rule', update(R, rulesOf({ allow: true, via }))],
      [
        'another variable',
        update(R, rulesOf({ allow: true, when: scoped, via }, { allow: true, when: other })),
      ],
      [
        'the variable rule dropped',
        update(R, rulesOf({ allow: true, when: scoped, via }, { allow: true })),
      ],
      [
        'a link rule on another action',
        update(R, {
          ...roleBody(),
          rules: { [DEAL]: { ...roleBody().rules[DEAL], delete: { allow: true, via } } },
        }),
      ],
      [
        'a refusing rule with a link rule',
        update(R, {
          ...roleBody(),
          rules: { [DEAL]: { ...roleBody().rules[DEAL], delete: { allow: false, via } } },
        }),
      ],
      [
        'the rules on another record type',
        update(R, roleBody({ rules: { [newId()]: roleBody().rules[DEAL] } })),
      ],
      ['orgUnitDefault dropped', update(F, { ...fieldBody(), orgUnitDefault: undefined })],
      ['a new variable role', add(newId(), 'role', roleBody())],
      ['a new orgUnit field', add(newId(), 'field', fieldBody())],
    ];
    for (const [label, op] of changes) {
      expect(issue(target, [op]), label).toBe(0);
      expect(issue(target, [op], [ACCESS_RULES_FEATURE]), label).toBeNull();
    }
  });

  it('judges every operation against the state before the call', () => {
    const renamed = roleBody({ name: { en: 'Renamed' } });
    const changed = roleBody({
      rules: { [DEAL]: { read: { allow: true, via: [{ field: NAME }] } } },
    });
    // An allowed operation first does not open the way for the next one.
    expect(issue(target, [update(R, renamed), update(R, changed)])).toBe(1);
    // An object is compared with the last body known under its id (TUI02-F1).
    expect(issue(target, [remove(R), add(R, 'role', roleBody())])).toBeNull();
    expect(issue(target, [remove(R), add(R, 'role', plainBody)])).toBe(1);
    // A plain role added and then scoped, and a text field added and then typed anew.
    const id = newId();
    expect(issue(target, [add(id, 'role', plainBody), update(id, roleBody())])).toBe(1);
    const text = fieldBody({ type: 'text', orgUnitDefault: undefined });
    expect(issue(target, [add(id, 'field', text), update(id, fieldBody())])).toBe(1);
    expect(
      issue(target, [add(id, 'field', text), update(id, { ...text, name: { en: 'B' } })]),
    ).toBeNull();
  });

  it('compares with the entry of the draft, not with what a restore brings back', () => {
    // The draft holds the tenant's plain override of the template's role, and a tombstone over
    // the template's field.
    const covered = targetOf([
      {
        id: R,
        kind: 'role',
        key: 'agent',
        rev: 2,
        base: { layer: TEMPLATE, rev: 1 },
        body: plainBody,
      },
      {
        id: F,
        kind: 'field',
        key: 'branch',
        rev: 2,
        base: { layer: TEMPLATE, rev: 1 },
        removed: true,
      },
    ]);
    // Writing the template's members again is a change of what the draft had.
    expect(issue(covered, [update(R, roleBody())])).toBe(0);
    expect(issue(covered, [update(R, { ...plainBody, name: { en: 'Renamed' } })])).toBeNull();
    // A restore alone shows the template's body as the template wrote it and passes; an update
    // after it is still compared with the draft before the call.
    expect(issue(covered, [restore(R), restore(F)])).toBeNull();
    expect(issue(covered, [restore(R), update(R, roleBody({ name: { en: 'Renamed' } }))])).toBe(1);
    // Where the draft has no body, the one below is the last one known (TUI02-F1): the field keeps
    // its type and its default.
    expect(
      issue(covered, [restore(F), update(F, fieldBody({ name: { en: 'Office' } }))]),
    ).toBeNull();
    expect(issue(covered, [restore(F), update(F, fieldBody({ orgUnitDefault: undefined }))])).toBe(
      1,
    );
    expect(
      issue(covered, [restore(R), update(R, { ...plainBody, name: { en: 'Renamed' } })]),
    ).toBeNull();
  });

  it('TUI02-F1: the governed members of a member role stay with its id, whatever audience is written under it', () => {
    const id = newId();
    const portalOf = (body: Record<string, unknown>) => ({ ...body, audience: 'portal' });
    const entry = (body: unknown) => ({ id, kind: 'role', key: 'x_new', rev: 1, body });
    const doc = (...objects: unknown[]) => ({ schemaVersion: 2, objects });
    const stack = (draft: unknown[], published: unknown[] = []) =>
      ({ layers: [], doc: doc(...draft), published: doc(...published) }) as never;
    const again = (body: unknown) => [remove(id), add(id, 'role', body)];
    const anew = (body: unknown) => [add(id, 'role', body)];
    /** Where the member role with governed members is last known from. */
    const places: [string, never, (body: unknown) => never[], number, never?][] = [
      ['the draft', stack([entry(roleBody())]), again, 1],
      ['the published version', stack([], [entry(roleBody())]), anew, 0],
      ['the versions', stack([]), anew, 0, new Map([[id, entry(roleBody())]]) as never],
    ];
    for (const features of [[], ['portal']]) {
      for (const [where, t, write, at, history] of places) {
        const judge = (body: unknown, on: string[] = features) =>
          featureIssue(t, write(body), on, history);
        const label = `${where}, features: ${features.join()}`;
        expect(judge(portalOf(plainBody)), label).toBe(at);
        expect(judge(portalOf(roleBody())), label).toBe(at);
        expect(judge(plainBody), label).toBe(at);
        expect(judge(roleBody()), label).toBeNull();
        expect(judge(portalOf(plainBody), [...features, ACCESS_RULES_FEATURE]), label).toBeNull();
      }
    }
    // Nor does a restore show a portal role in its place, whatever members that one has.
    const below = { templateId: TEMPLATE, version: 1, doc: doc(entry(portalOf(roleBody()))) };
    const own = doc(entry(roleBody()));
    const overPortal = { layers: [below], doc: own, published: own } as never;
    for (const features of [[], ['portal']]) {
      expect(issue(overPortal, [restore(id)], features), features.join()).toBe(0);
      expect(issue(overPortal, [restore(id)], [...features, ACCESS_RULES_FEATURE])).toBeNull();
    }
    // A member role without them may become a portal role, which with `portal` may use them.
    const bare = stack([entry(plainBody)]);
    expect(issue(bare, [update(id, portalOf(plainBody))])).toBeNull();
    expect(issue(bare, [update(id, portalOf(roleBody()))], ['portal'])).toBeNull();
    expect(issue(bare, [update(id, portalOf(roleBody()))])).toBe(0);
    expect(issue(target, [add(newId(), 'role', portalOf(roleBody()))], ['portal'])).toBeNull();
    // A portal role stays free with `portal`; to a member role nothing of it carries over.
    const customer = stack([entry(portalOf(roleBody()))]);
    expect(issue(customer, [update(id, portalOf(plainBody))], ['portal'])).toBeNull();
    expect(issue(customer, [update(id, roleBody())], ['portal'])).toBe(0);
    expect(issue(customer, [update(id, plainBody)], ['portal'])).toBeNull();
    // Without `portal` the governed members of a portal role stay with its id too: wherever it is
    // last known from, no body of another audience and no object of another kind is written.
    const portalPlaces: [
      string,
      never,
      (body: unknown, kind?: string) => never[],
      number,
      never?,
    ][] = [
      ['the draft', customer, (body, kind = 'role') => [remove(id), add(id, kind, body)], 1],
      [
        'the published version',
        stack([], [entry(portalOf(roleBody()))]),
        (body, kind = 'role') => [add(id, kind, body)],
        0,
      ],
      [
        'the versions',
        stack([]),
        (body, kind = 'role') => [add(id, kind, body)],
        0,
        new Map([[id, entry(portalOf(roleBody()))]]) as never,
      ],
    ];
    // A field without any governed member: only what the id had can refuse it.
    const text = fieldBody({ type: 'text', orgUnitDefault: undefined });
    for (const [where, t, write, at, history] of portalPlaces) {
      const judge = (body: unknown, on: string[] = [], kind?: string) =>
        featureIssue(t, write(body, kind), on, history);
      expect(judge(plainBody), where).toBe(at);
      expect(judge(roleBody()), where).toBe(at);
      expect(judge(portalOf(plainBody)), where).toBe(at);
      expect(judge(text, [], 'field'), where).toBe(at);
      expect(judge(portalOf(roleBody({ name: { en: 'Renamed' } }))), where).toBeNull();
      // Either key lets the members go: `portal` as before, `access.rules` as for every role.
      expect(judge(plainBody, ['portal']), where).toBeNull();
      expect(judge(plainBody, [ACCESS_RULES_FEATURE]), where).toBeNull();
    }
    expect(issue(customer, [update(id, plainBody)]), 'an update').toBe(0);
    // A portal role without them may become a member role, with `portal` on or off.
    const guest = stack([entry(portalOf(plainBody))]);
    expect(issue(guest, [update(id, plainBody)])).toBeNull();
    expect(issue(guest, [update(id, roleBody())])).toBe(0);
  });
});

lastKnownBodyCases(ACCESS_RULES_FEATURE);
