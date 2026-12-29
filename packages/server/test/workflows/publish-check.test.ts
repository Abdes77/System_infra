// The builder's check of a publish or a rollback (docs/design/part-08.md 2.25, 2.26, 4.3; T08CS07),
// on stacks built by hand: which workflows are checked (new, changed, re-enabled, or whose service
// role changed; never an unchanged or disabled one, a template object the tenant did not change,
// or staff's work), each rule (`run_as_exceeds`, `invalid_formula`, `too_many_active`), the
// hidden-field predicate and the limit. T08CS09: a workflow moved from the trigger's user to a
// role, a role removed and added again, a role condition on a field hidden from the holder
// (`conditionIssues`), and a schema change that points an unchanged workflow's formula at what
// the holder cannot see. T08ES18 closes T08C's open points 1 and 2: a workflow that runs as the
// triggering user may create, update and write only what its holder may without a condition
// (`run_as_exceeds`), and no checked workflow may name a record type, trigger field or value key
// hidden from the holder (`missing_ref`).
import { type ConfigStack, changeIssues, stackIssues } from '@erp/config';
import {
  buildAccessPolicy,
  type CoverIssue,
  coverIssues,
  grantsOf,
  type RoleDef,
} from '@erp/permissions';
import type { AccessPolicy } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import {
  conditionIssues,
  hiddenFor,
  hiddenNameIssues,
  type PublishHolder,
  publishedHolder,
  triggerWriteIssues,
  WORKFLOWS_ACTIVE_DEFAULT,
  WORKFLOWS_ACTIVE_KEY,
  workflowPublishIssues,
  workflowsActiveOf,
} from '../../src/workflows/publish-check.ts';

const id = (n: number): string => `0190f800-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(1);
const USER = id(2);
const TICKET = id(10);
const VAULT = id(11);
const F = { subject: id(20), priority: id(21), secret: id(22), code: id(23) };
const ROLE = {
  editor: id(30),
  ok: id(31),
  vault: id(32),
  secret: id(33),
  members: id(34),
  tenant: id(35),
};
const WF = { template: id(40), a: id(41), b: id(42), c: id(43) };
const STEP = id(50);

type Obj = Record<string, unknown>;
const all = { allow: true };
const recordType = (objectId: string, key: string): Obj => ({
  id: objectId,
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: { en: key }, pluralName: { en: `${key}s` }, storage: 'json' },
});
const field = (objectId: string, typeId: string, key: string, type: string): Obj => ({
  id: objectId,
  kind: 'field',
  key,
  rev: 1,
  body: { typeId, type, name: { en: key }, order: 1 },
});
const role = (objectId: string, key: string, grants: Obj, rules: Obj, rev = 1): Obj => ({
  id: objectId,
  kind: 'role',
  key,
  rev,
  body: { name: { en: key }, grants, rules },
});
const ticketRead = { [TICKET]: { read: all, fields: { [F.secret]: 'hidden' } } };

/** The template: two record types, the editor's role, four service roles and a workflow. */
const TEMPLATE_OBJECTS: Obj[] = [
  recordType(TICKET, 'ticket'),
  recordType(VAULT, 'vault'),
  field(F.subject, TICKET, 'subject', 'text'),
  field(F.priority, TICKET, 'priority', 'number'),
  field(F.secret, TICKET, 'secret', 'text'),
  field(F.code, VAULT, 'code', 'text'),
  // The acting user: every config grant, all of tickets but the secret, nothing of the vault.
  role(
    ROLE.editor,
    'editor',
    { customize: true },
    {
      [TICKET]: {
        read: all,
        create: all,
        update: all,
        delete: all,
        fields: { [F.secret]: 'hidden' },
      },
    },
  ),
  // Covered by the editor.
  role(ROLE.ok, 'svc_ok', {}, ticketRead),
  // Reads a type the editor cannot read.
  role(ROLE.vault, 'svc_vault', {}, { [VAULT]: { read: all } }),
  // Sees the field hidden from the editor.
  role(ROLE.secret, 'svc_secret', {}, { [TICKET]: { read: all } }),
  // Holds a grant the editor lacks.
  role(ROLE.members, 'svc_members', { manageMembers: true }, ticketRead),
];

type Body = Record<string, unknown>;
function bodyOf(runAs: string | 'trigger', more: Body = {}): Body {
  return {
    name: { en: 'A workflow' },
    enabled: true,
    trigger: { kind: 'record', typeId: TICKET, on: ['created'] },
    runAs: runAs === 'trigger' ? { kind: 'trigger' } : { kind: 'role', roleId: runAs },
    start: STEP,
    steps: [{ id: STEP, type: 'notify', to: { roles: [ROLE.editor] }, title: { en: '{record}' } }],
    ...more,
  };
}
const workflow = (objectId: string, body: Body, more: Obj = {}): Obj => ({
  id: objectId,
  kind: 'workflow',
  key: `x_w${objectId.slice(-3)}`,
  rev: 1,
  body,
  ...more,
});
const templateWorkflow = workflow(WF.template, bodyOf(ROLE.vault), { key: 'tw' });

/** A stack on the template (with `layerExtra` in it) and a tenant document of `tenant`. */
function stackOf(tenant: Obj[], layerExtra: Obj[] = []): ConfigStack {
  return {
    layers: [
      {
        templateId: TEMPLATE,
        version: 1,
        doc: { schemaVersion: 2, objects: [...TEMPLATE_OBJECTS, ...layerExtra] },
      },
    ],
    doc: { schemaVersion: 2, objects: tenant },
  };
}
const EMPTY = stackOf([]);
const holder = (before: ConfigStack = EMPTY): PublishHolder =>
  publishedHolder(before, [ROLE.editor], USER, null);

/** The issues as `[path, code]`, for a member (default) with the default limit. */
function issues(
  before: ConfigStack | null,
  after: ConfigStack,
  opts: { staff?: boolean; activeLimit?: number; holder?: PublishHolder } = {},
): [string, string][] {
  return workflowPublishIssues({
    holder: opts.holder ?? holder(before ?? EMPTY),
    staff: opts.staff ?? false,
    activeLimit: opts.activeLimit ?? WORKFLOWS_ACTIVE_DEFAULT,
    before,
    after,
  }).map((i) => [i.path, i.code]);
}
const at = (objectId: string, code: string): [string, string] => [`objects.${objectId}`, code];

describe('run_as_exceeds', () => {
  it('a new workflow running as a role the holder holds all of passes; as a trigger is not covered', () => {
    expect(issues(EMPTY, stackOf([workflow(WF.a, bodyOf(ROLE.ok))]))).toEqual([]);
    expect(issues(EMPTY, stackOf([workflow(WF.a, bodyOf('trigger'))]))).toEqual([]);
  });

  it('each way a role can exceed the holder: an unreadable type, a hidden field, a grant', () => {
    const cases: [string, CoverIssue[]][] = [
      [ROLE.vault, [{ kind: 'action', typeId: VAULT, action: 'read' }]],
      [ROLE.secret, [{ kind: 'hidden', typeId: TICKET, fieldId: F.secret }]],
      [ROLE.members, [{ kind: 'grant', grant: 'manageMembers' }]],
    ];
    for (const [roleId, cover] of cases) {
      const found = workflowPublishIssues({
        holder: holder(),
        staff: false,
        activeLimit: 50,
        before: EMPTY,
        after: stackOf([workflow(WF.a, bodyOf(roleId))]),
      });
      expect(found, roleId).toEqual([
        { path: `objects.${WF.a}`, code: 'run_as_exceeds', message: JSON.stringify(cover) },
      ]);
    }
  });

  it('with nothing published (before null) every enabled workflow of the tenant is new', () => {
    expect(issues(null, stackOf([workflow(WF.a, bodyOf(ROLE.vault))]))).toEqual([
      at(WF.a, 'run_as_exceeds'),
    ]);
  });

  it('an unchanged and a disabled workflow are not checked', () => {
    const exceeding = workflow(WF.a, bodyOf(ROLE.vault));
    const published = stackOf([exceeding]);
    expect(issues(published, stackOf([exceeding]))).toEqual([]);
    // A new workflow that is disabled.
    const disabled = workflow(WF.b, bodyOf(ROLE.vault, { enabled: false }));
    expect(issues(EMPTY, stackOf([disabled]))).toEqual([]);
    // Disabling one that was enabled.
    expect(
      issues(
        published,
        stackOf([{ ...exceeding, body: { ...bodyOf(ROLE.vault), enabled: false } }]),
      ),
    ).toEqual([]);
  });

  it('a changed body, a re-enabled workflow and a changed role are checked', () => {
    const exceeding = workflow(WF.a, bodyOf(ROLE.vault));
    const published = stackOf([exceeding]);
    // The body changed (its name only).
    const renamed = workflow(WF.a, bodyOf(ROLE.vault, { name: { en: 'Renamed' } }));
    expect(issues(published, stackOf([renamed]))).toEqual([at(WF.a, 'run_as_exceeds')]);
    // Re-enabled.
    const off = stackOf([workflow(WF.a, bodyOf(ROLE.vault, { enabled: false }))]);
    expect(issues(off, published)).toEqual([at(WF.a, 'run_as_exceeds')]);
    // The workflow is unchanged; the tenant's role it runs as is widened.
    const narrow = role(ROLE.tenant, 'x_svc', {}, ticketRead);
    const wide = role(ROLE.tenant, 'x_svc', {}, { ...ticketRead, [VAULT]: { read: all } }, 2);
    const usesTenantRole = workflow(WF.b, bodyOf(ROLE.tenant));
    const v1 = stackOf([narrow, usesTenantRole]);
    expect(issues(v1, stackOf([wide, usesTenantRole]))).toEqual([at(WF.b, 'run_as_exceeds')]);
    // A role edit the holder covers passes; one that changes only its name is no change.
    const stillCovered = role(
      ROLE.tenant,
      'x_svc',
      {},
      { [TICKET]: { read: all, update: all, fields: { [F.secret]: 'hidden' } } },
      2,
    );
    expect(issues(v1, stackOf([stillCovered, usesTenantRole]))).toEqual([]);
    const wideV1 = stackOf([wide, usesTenantRole]);
    const renamedRole = { ...wide, body: { ...(wide.body as Obj), name: { en: 'Other' } } };
    expect(issues(wideV1, stackOf([renamedRole, usesTenantRole]))).toEqual([]);
  });

  it('a record type only the draft has is not in the published holder: a role naming it exceeds', () => {
    const NEW_TYPE = id(12);
    const after = stackOf([
      recordType(NEW_TYPE, 'x_new'),
      role(ROLE.tenant, 'x_svc', {}, { [NEW_TYPE]: { read: all } }),
      workflow(WF.a, bodyOf(ROLE.tenant)),
    ]);
    expect(issues(EMPTY, after)).toEqual([at(WF.a, 'run_as_exceeds')]);
  });
});

describe('the template exemption', () => {
  it('a template workflow the tenant did not change is not checked, even when new', () => {
    // An upgrade (or a rollback across one) brought it; the tenant document holds neither it nor its role.
    expect(issues(EMPTY, stackOf([], [templateWorkflow]))).toEqual([]);
    expect(issues(stackOf([], [templateWorkflow]), EMPTY)).toEqual([]);
  });

  it('a template workflow the tenant overrides, or whose role the tenant changed, is checked', () => {
    const base = { layer: TEMPLATE, rev: 1 };
    const before = stackOf([], [templateWorkflow]);
    const override = workflow(WF.template, bodyOf(ROLE.vault, { name: { en: 'Mine' } }), {
      key: 'tw',
      rev: 2,
      base,
    });
    expect(issues(before, stackOf([override], [templateWorkflow]))).toEqual([
      at(WF.template, 'run_as_exceeds'),
    ]);
    // The tenant widens the template role the template workflow runs as.
    const widened = {
      ...role(ROLE.vault, 'svc_vault', {}, { [VAULT]: { read: all, update: all } }, 2),
      base,
    };
    expect(issues(before, stackOf([widened], [templateWorkflow]))).toEqual([
      at(WF.template, 'run_as_exceeds'),
    ]);
    // A tenant entry over the role that leaves grants and rules as they were is no change.
    const same = { ...role(ROLE.vault, 'svc_vault', {}, { [VAULT]: { read: all } }, 2), base };
    expect(issues(before, stackOf([same], [templateWorkflow]))).toEqual([]);
  });
});

describe('invalid_formula: formulas name only what the holder can see', () => {
  it('a condition naming a field hidden from the holder', () => {
    const when = (formula: string) =>
      bodyOf('trigger', {
        trigger: { kind: 'record', typeId: TICKET, on: ['created'], when: { formula } },
      });
    expect(issues(EMPTY, stackOf([workflow(WF.a, when('secret = "x"'))]))).toEqual([
      at(WF.a, 'invalid_formula'),
    ]);
    expect(issues(EMPTY, stackOf([workflow(WF.a, when('subject = "x"'))]))).toEqual([]);
    // A condition step as well.
    const step = bodyOf('trigger', {
      start: STEP,
      steps: [{ id: STEP, type: 'condition', when: { formula: 'priority > 2 and secret = "x"' } }],
    });
    expect(issues(EMPTY, stackOf([workflow(WF.b, step)]))).toEqual([at(WF.b, 'invalid_formula')]);
  });

  it('a trigger on a type the holder cannot read: its fields are unknown names', () => {
    const body = bodyOf('trigger', {
      trigger: { kind: 'record', typeId: VAULT, on: ['created'], when: { formula: 'code = "x"' } },
    });
    // T08ES18 (open point 2): the trigger's type itself is a hidden name as well.
    expect(issues(EMPTY, stackOf([workflow(WF.a, body)]))).toEqual([
      at(WF.a, 'missing_ref'),
      at(WF.a, 'invalid_formula'),
    ]);
    // The system names of that type are hidden as well; on a readable type they are not.
    const system = (typeId: string) =>
      bodyOf('trigger', {
        trigger: {
          kind: 'record',
          typeId,
          on: ['created'],
          when: { formula: 'NOT(ISBLANK(created_by))' },
        },
      });
    expect(issues(EMPTY, stackOf([workflow(WF.b, system(VAULT))]))).toEqual([
      at(WF.b, 'missing_ref'),
      at(WF.b, 'invalid_formula'),
    ]);
    expect(issues(EMPTY, stackOf([workflow(WF.b, system(TICKET))]))).toEqual([]);
  });

  it('both rules on one workflow, in order; unchanged ones are not checked again', () => {
    const body = bodyOf(ROLE.vault, {
      trigger: {
        kind: 'record',
        typeId: TICKET,
        on: ['created'],
        when: { formula: 'secret = "x"' },
      },
    });
    const w = workflow(WF.a, body);
    expect(issues(EMPTY, stackOf([w]))).toEqual([
      at(WF.a, 'run_as_exceeds'),
      at(WF.a, 'invalid_formula'),
    ]);
    expect(issues(stackOf([w]), stackOf([w]))).toEqual([]);
  });
});

describe('staff', () => {
  it('staff meet no cover and no formula check, only the limit', () => {
    const body = bodyOf(ROLE.vault, {
      trigger: {
        kind: 'record',
        typeId: TICKET,
        on: ['created'],
        when: { formula: 'secret = "x"' },
      },
    });
    const after = stackOf([workflow(WF.a, body), workflow(WF.b, bodyOf(ROLE.members))]);
    const nobody: PublishHolder = { policy: { types: {} }, grants: holder().grants };
    expect(issues(EMPTY, after, { staff: true, holder: nobody })).toEqual([]);
    expect(issues(EMPTY, after, { staff: true, holder: nobody, activeLimit: 1 })).toEqual([
      ['objects', 'too_many_active'],
    ]);
  });
});

describe('too_many_active', () => {
  const three = stackOf(
    [workflow(WF.a, bodyOf('trigger')), workflow(WF.b, bodyOf(ROLE.ok))],
    [templateWorkflow],
  );
  it('counts the live enabled workflows, templates included, against the limit', () => {
    expect(issues(EMPTY, three, { activeLimit: 3 })).toEqual([]);
    expect(issues(EMPTY, three, { activeLimit: 2 })).toEqual([['objects', 'too_many_active']]);
    const found = workflowPublishIssues({
      holder: holder(),
      staff: false,
      activeLimit: 2,
      before: EMPTY,
      after: three,
    });
    expect(found.at(-1)).toEqual({
      path: 'objects',
      code: 'too_many_active',
      message: WORKFLOWS_ACTIVE_KEY,
    });
    // A disabled workflow does not count.
    const oneOff = stackOf(
      [
        workflow(WF.a, bodyOf('trigger')),
        workflow(WF.b, bodyOf(ROLE.ok, { enabled: false })),
        workflow(WF.c, bodyOf(ROLE.ok)),
      ],
      [templateWorkflow],
    );
    expect(issues(EMPTY, oneOff, { activeLimit: 3 })).toEqual([]);
    // Unchanged workflows count as well: the limit is on what is live.
    expect(issues(three, three, { activeLimit: 2 })).toEqual([['objects', 'too_many_active']]);
  });

  it('workflowsActiveOf: an override of a whole number of 0 or more, else the default 50', () => {
    expect(WORKFLOWS_ACTIVE_DEFAULT).toBe(50);
    expect(workflowsActiveOf({})).toBe(50);
    expect(workflowsActiveOf({ [WORKFLOWS_ACTIVE_KEY]: 3 })).toBe(3);
    expect(workflowsActiveOf({ [WORKFLOWS_ACTIVE_KEY]: 500 })).toBe(500);
    // 0 allows none (docs/DECISIONS.md, repairs 7 of chain F).
    expect(workflowsActiveOf({ [WORKFLOWS_ACTIVE_KEY]: 0 })).toBe(0);
    for (const bad of [-1, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(workflowsActiveOf({ [WORKFLOWS_ACTIVE_KEY]: bad }), String(bad)).toBe(50);
    }
    expect(workflowsActiveOf({ [WORKFLOWS_ACTIVE_KEY]: '7' as unknown as number })).toBe(50);
    expect(workflowsActiveOf({ 'workflows.other': 3 })).toBe(50);
  });
});

describe('hiddenFor', () => {
  const rule = (allow: boolean, more: Obj = {}) => ({ allow, ...more });
  const typePolicy = (read: Obj, hidden: string[] = []) =>
    ({
      read,
      create: rule(false),
      update: rule(false),
      delete: rule(false),
      hidden,
      readonly: [],
    }) as AccessPolicy['types'][string];

  it('a type without an entry, an entry that does not read, and a hidden field are hidden', () => {
    const policy: AccessPolicy = {
      types: {
        [TICKET]: typePolicy(rule(true), [F.secret]),
        [VAULT]: typePolicy(rule(false)),
      },
    };
    const hidden = hiddenFor({ policy });
    expect(hidden(TICKET, F.subject)).toBe(false);
    expect(hidden(TICKET, F.secret)).toBe(true);
    expect(hidden(VAULT, F.code)).toBe(true);
    expect(hidden(id(99), id(98))).toBe(true);
  });

  it('a read with a condition still reads; `all` stands for a type without an entry', () => {
    const when = {
      v: 1,
      root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
    };
    const policy: AccessPolicy = {
      types: { [TICKET]: typePolicy(rule(true, { when })) },
      all: typePolicy(rule(true), [F.code]),
    };
    const hidden = hiddenFor({ policy });
    expect(hidden(TICKET, F.subject)).toBe(false);
    expect(hidden(VAULT, F.subject)).toBe(false);
    expect(hidden(VAULT, F.code)).toBe(true);
    // An entry wins over `all`.
    const closed: AccessPolicy = {
      types: { [TICKET]: typePolicy(rule(false)) },
      all: typePolicy(rule(true)),
    };
    expect(hiddenFor({ policy: closed })(TICKET, F.subject)).toBe(true);
  });

  it('the published holder: the editor reads tickets but not the secret, and nothing of the vault', () => {
    const hidden = hiddenFor(holder());
    expect(hidden(TICKET, F.subject)).toBe(false);
    expect(hidden(TICKET, F.secret)).toBe(true);
    expect(hidden(VAULT, F.code)).toBe(true);
    // A user without a role holds nothing.
    const none = publishedHolder(EMPTY, [], USER, null);
    expect(hiddenFor(none)(TICKET, F.subject)).toBe(true);
    expect(none.grants.customize).toBe(false);
  });
});

// ---------- T08CS09: every way a workflow or a role changes reaches the checks ----------

describe('every way a workflow or its role changes is checked', () => {
  it('a workflow changed from runAs trigger to a role is checked as a new one', () => {
    const asTrigger = workflow(WF.a, bodyOf('trigger'));
    const published = stackOf([asTrigger]);
    expect(issues(published, stackOf([workflow(WF.a, bodyOf(ROLE.vault))]))).toEqual([
      at(WF.a, 'run_as_exceeds'),
    ]);
    expect(issues(published, stackOf([workflow(WF.a, bodyOf(ROLE.ok))]))).toEqual([]);
  });

  it('a role removed and added again under the same id is checked against its new rules', () => {
    const narrow = role(ROLE.tenant, 'x_svc', {}, ticketRead);
    const wide = role(ROLE.tenant, 'x_svc', {}, { ...ticketRead, [VAULT]: { read: all } }, 3);
    const uses = workflow(WF.a, bodyOf(ROLE.tenant));
    const v1 = stackOf([narrow, uses]);
    // In one draft: the entry of the role replaced by a wider one under the same id.
    expect(issues(v1, stackOf([wide, uses]))).toEqual([at(WF.a, 'run_as_exceeds')]);
    // Over two versions: v2 holds neither; v3 adds both again, the role wider.
    const v2 = stackOf([]);
    expect(issues(v2, stackOf([wide, uses]))).toEqual([at(WF.a, 'run_as_exceeds')]);
    // A rollback from v3 to v1 makes the narrow role live again: covered.
    expect(issues(stackOf([wide, uses]), v1)).toEqual([]);
    // Added again as it was: covered.
    expect(issues(v2, stackOf([{ ...narrow, rev: 3 }, uses]))).toEqual([]);
  });
});

describe('the conditions of a service role name only what the holder can see', () => {
  const eq = (fieldId: string, value: string) => ({
    v: 1,
    root: { op: 'eq', left: { field: fieldId }, right: { value } },
  });
  const onSecret = { allow: true, when: eq(F.secret, 'x') };
  /** Reads the tickets whose secret is "x"; the secret itself hidden, as the editor's is. */
  const bySecret = role(
    ROLE.tenant,
    'x_svc',
    {},
    {
      [TICKET]: { read: onSecret, fields: { [F.secret]: 'hidden' } },
    },
  );
  const defOf = (o: Obj) => ({
    id: o.id as string,
    grants: (o.body as { grants: Obj }).grants,
    rules: (o.body as { rules: Obj }).rules,
  });

  it('run_as_exceeds for a role whose condition names a field hidden from the holder, though coverIssues passes', () => {
    const def = defOf(bySecret);
    // permissions.md §2.12 lets it pass: the editor reads every ticket and the role hides the field.
    expect(coverIssues(holder(), def as never)).toEqual([]);
    expect(conditionIssues(holder(), def as never)).toEqual([
      { kind: 'hidden', typeId: TICKET, action: 'read', fieldId: F.secret },
    ]);
    const found = workflowPublishIssues({
      holder: holder(),
      staff: false,
      activeLimit: 50,
      before: EMPTY,
      after: stackOf([bySecret, workflow(WF.a, bodyOf(ROLE.tenant))]),
    });
    expect(found).toEqual([
      {
        path: `objects.${WF.a}`,
        code: 'run_as_exceeds',
        message: JSON.stringify([
          { kind: 'hidden', typeId: TICKET, action: 'read', fieldId: F.secret },
        ]),
      },
    ]);
    // The same role edited onto a published workflow: refused as well.
    const narrow = role(ROLE.tenant, 'x_svc', {}, ticketRead);
    const uses = workflow(WF.a, bodyOf(ROLE.tenant));
    expect(issues(stackOf([narrow, uses]), stackOf([{ ...bySecret, rev: 2 }, uses]))).toEqual([
      at(WF.a, 'run_as_exceeds'),
    ]);
    // Staff are not checked.
    expect(
      issues(EMPTY, stackOf([bySecret, workflow(WF.a, bodyOf(ROLE.tenant))]), { staff: true }),
    ).toEqual([]);
  });

  it('a condition on a field the holder sees, or the very condition the holder holds, passes', () => {
    const onSubject = role(
      ROLE.tenant,
      'x_svc',
      {},
      {
        [TICKET]: {
          read: { allow: true, when: eq(F.subject, 'x') },
          update: { allow: true, when: eq(F.priority, '1') },
          fields: { [F.secret]: 'hidden' },
        },
      },
    );
    expect(conditionIssues(holder(), defOf(onSubject) as never)).toEqual([]);
    expect(issues(EMPTY, stackOf([onSubject, workflow(WF.a, bodyOf(ROLE.tenant))]))).toEqual([]);
    // A holder who reads tickets by the same condition on the secret learns nothing new.
    const same: PublishHolder = {
      policy: buildAccessPolicy([defOf(bySecret) as never], { id: USER }),
      grants: holder().grants,
    };
    expect(conditionIssues(same, defOf(bySecret) as never)).toEqual([]);
    // One whose condition is wider (an `or` holding it) does: which of the records they see
    // meet the role's condition is news to them.
    const wider = role(
      ROLE.ok,
      'svc_ok',
      {},
      {
        [TICKET]: {
          read: { allow: true, when: eq(F.subject, 'y') },
          fields: { [F.secret]: 'hidden' },
        },
      },
    );
    const both: PublishHolder = {
      policy: buildAccessPolicy([defOf(bySecret), defOf(wider)] as never, { id: USER }),
      grants: holder().grants,
    };
    expect(both.policy.types[TICKET]?.read.when?.root.op).toBe('or');
    expect(conditionIssues(both, defOf(bySecret) as never)).toEqual([
      { kind: 'hidden', typeId: TICKET, action: 'read', fieldId: F.secret },
    ]);
  });

  it('every action, every operand, each field once; a refused condition asks nothing', () => {
    const roleDef = {
      id: ROLE.tenant,
      grants: {},
      rules: {
        [TICKET]: {
          read: { allow: true, when: { v: 1, root: { op: 'not', arg: eq(F.secret, 'a').root } } },
          update: {
            allow: true,
            when: {
              v: 1,
              root: {
                op: 'or',
                args: [
                  { op: 'empty', arg: { field: F.secret } },
                  { op: 'in', left: { value: 'b' }, right: [{ field: F.secret }, { value: 'c' }] },
                ],
              },
            },
          },
          delete: { allow: true, when: 'not an expression' },
          fields: { [F.secret]: 'hidden' },
        },
        // A type the holder cannot read at all: every field it names is hidden from them.
        [VAULT]: { read: { allow: true, when: eq(F.code, 'z') } },
      },
    };
    expect(conditionIssues(holder(), roleDef as never)).toEqual([
      { kind: 'hidden', typeId: TICKET, action: 'read', fieldId: F.secret },
      { kind: 'hidden', typeId: TICKET, action: 'update', fieldId: F.secret },
      { kind: 'hidden', typeId: VAULT, action: 'read', fieldId: F.code },
    ]);
  });
});

describe('a schema change under an unchanged workflow', () => {
  const VAULT_SUBJECT = id(24);
  const LINK = id(25);
  const LINK_AGAIN = id(26);
  const vaultSubject = field(VAULT_SUBJECT, VAULT, 'subject', 'text');
  const link = (objectId: string, target: string, rev = 1): Obj => ({
    ...field(objectId, TICKET, 'x_link', 'reference'),
    rev,
    body: {
      typeId: TICKET,
      type: 'reference',
      name: { en: 'Link' },
      order: 9,
      targetTypeId: target,
    },
  });
  /** Runs as the trigger's user when the linked record's subject is "x". */
  const usesLink = workflow(
    WF.a,
    bodyOf('trigger', {
      trigger: {
        kind: 'record',
        typeId: TICKET,
        on: ['created'],
        when: { formula: 'x_link.subject = "x"' },
      },
    }),
  );
  const published = stackOf([link(LINK, TICKET), usesLink], [vaultSubject]);

  it('a reference retargeted to a type the holder cannot read: invalid_formula', () => {
    const after = stackOf([link(LINK, VAULT, 2), usesLink], [vaultSubject]);
    // The store takes the change: the stack has no issue and nothing permanent changed.
    expect(stackIssues(after)).toEqual([]);
    expect(changeIssues(published, after)).toEqual([]);
    expect(issues(published, after)).toEqual([at(WF.a, 'invalid_formula')]);
    // Staff are not checked; nor is a template workflow the tenant did not change.
    expect(issues(published, after, { staff: true })).toEqual([]);
  });

  it('a field removed and another added under its key: invalid_formula', () => {
    const after = stackOf([link(LINK_AGAIN, VAULT), usesLink], [vaultSubject]);
    expect(stackIssues(after)).toEqual([]);
    expect(issues(published, after)).toEqual([at(WF.a, 'invalid_formula')]);
    // Pointing it at a type the holder reads is no news.
    expect(
      issues(published, stackOf([link(LINK_AGAIN, TICKET), usesLink], [vaultSubject])),
    ).toEqual([]);
  });

  it('a template reference the tenant retargets under an unchanged template workflow: invalid_formula', () => {
    // Review of T08CS09: the template's workflow and reference field; the tenant overrides the
    // field to point at the vault, which the holder cannot read.
    const tw = workflow(
      WF.template,
      bodyOf('trigger', {
        trigger: {
          kind: 'record',
          typeId: TICKET,
          on: ['created'],
          when: { formula: 'link.subject = "x"' },
        },
      }),
      { key: 'tw' },
    );
    /** The template's own reference field (a template key has no `x_`). */
    const tLink = (target: string, rev = 1): Obj => ({ ...link(LINK, target, rev), key: 'link' });
    const templateLink = tLink(TICKET);
    const before = stackOf([], [templateLink, tw, vaultSubject]);
    const retargeted = { ...tLink(VAULT, 2), base: { layer: TEMPLATE, rev: 1 } };
    const after = stackOf([retargeted], [templateLink, tw, vaultSubject]);
    expect(stackIssues(after)).toEqual([]);
    expect(changeIssues(before, after)).toEqual([]);
    expect(issues(before, after)).toEqual([at(WF.template, 'invalid_formula')]);
    expect(issues(before, after, { staff: true })).toEqual([]);
    // Pointed at a type the holder reads: no news, no issue.
    const toTicket = { ...tLink(TICKET, 2), base: { layer: TEMPLATE, rev: 1 } };
    expect(issues(before, stackOf([toTicket], [templateLink, tw, vaultSubject]))).toEqual([]);
    // Staff's own template pointing there already is staff's work: a rollback onto it is not
    // judged (the template layers alone give the issue).
    const staffs = stackOf([], [tLink(VAULT), tw, vaultSubject]);
    expect(issues(before, staffs)).toEqual([]);
  });

  it('an unchanged workflow that already named a hidden field is not judged again', () => {
    // Published by someone who reads the secret; this holder changes the schema elsewhere.
    const secret = workflow(
      WF.b,
      bodyOf('trigger', {
        trigger: {
          kind: 'record',
          typeId: TICKET,
          on: ['created'],
          when: { formula: 'secret = "x"' },
        },
      }),
    );
    const before = stackOf([secret], [vaultSubject]);
    const after = stackOf([secret, link(LINK, TICKET)], [vaultSubject]);
    expect(issues(before, after)).toEqual([]);
  });
});

// ---------- T08ES18: T08C's open points 1 and 2 ----------

const STEP2 = id(51);
const STEP3 = id(52);
/** A value of the field's type for each field: the priority is a number, the rest text. */
const value = (...fields: string[]): Obj =>
  Object.fromEntries(fields.map((f) => [f, { formula: f === F.priority ? '1' : '"x"' }]));
const createStep = (typeId: string, fields: string[], more: Obj = {}): Obj => ({
  id: STEP,
  type: 'createRecord',
  typeId,
  values: value(...fields),
  ...more,
});
const updateStep = (stepId: string, target: Obj, fields: string[]): Obj => ({
  id: stepId,
  type: 'updateRecord',
  target,
  values: value(...fields),
});
/** A workflow on tickets created that runs as the triggering user, with `steps` (the first starts). */
const triggerBody = (steps: Obj[], more: Body = {}): Body =>
  bodyOf('trigger', { start: steps[0]?.id ?? STEP, steps, ...more });
/** The rights of one role with `rules` and no grant: a holder built by hand. */
const holderOf = (rules: Obj): PublishHolder => {
  const def: RoleDef = { id: ROLE.tenant, grants: {}, rules };
  return { policy: buildAccessPolicy([def], { id: USER }), grants: grantsOf([def]) };
};
/** Reads and creates tickets, the secret hidden; updates nothing. */
const createsOnly = holderOf({
  [TICKET]: { read: all, create: all, fields: { [F.secret]: 'hidden' } },
});
/** The one `run_as_exceeds` of `WF.a` with the JSON of `found`, then `more` issues of it. */
const exceeds = (found: unknown[]) => ({
  path: `objects.${WF.a}`,
  code: 'run_as_exceeds',
  message: JSON.stringify(found),
});
const full = (after: ConfigStack, h: PublishHolder = holder(), staff = false) =>
  workflowPublishIssues({ holder: h, staff, activeLimit: 50, before: EMPTY, after });

describe('open point 1: a runAs trigger workflow writes only what its holder may', () => {
  it('open point 1: create on a type the holder may not create is run_as_exceeds', () => {
    const body = triggerBody([createStep(VAULT, [])]);
    expect(triggerWriteIssues(holder(), body)).toEqual([{ step: STEP, action: 'create' }]);
    expect(full(stackOf([workflow(WF.a, body)]))).toEqual([
      exceeds([{ step: STEP, action: 'create' }]),
    ]);
    // The same step on tickets, which the editor creates: published.
    expect(full(stackOf([workflow(WF.a, triggerBody([createStep(TICKET, [F.subject])]))]))).toEqual(
      [],
    );
  });

  it('open point 1: update via each target kind (trigger, var, formula) the holder may not update', () => {
    const made = createStep(TICKET, [F.subject], { saveAs: 'made', next: STEP2 });
    const viaVar = updateStep(STEP2, { kind: 'var', name: 'made' }, [F.priority]);
    const cases: [string, Body][] = [
      ['trigger', triggerBody([updateStep(STEP, { kind: 'trigger' }, [F.priority])])],
      ['var', triggerBody([made, viaVar])],
      [
        'formula',
        triggerBody([
          updateStep(STEP, { kind: 'formula', typeId: TICKET, id: { formula: 'id' } }, [
            F.priority,
          ]),
        ]),
      ],
    ];
    for (const [kind, body] of cases) {
      const step = kind === 'var' ? STEP2 : STEP;
      expect(triggerWriteIssues(createsOnly, body), kind).toEqual([{ step, action: 'update' }]);
      expect(
        full(stackOf([workflow(WF.a, body)]), createsOnly).map((i) => [i.path, i.code]),
        kind,
      ).toEqual([at(WF.a, 'run_as_exceeds')]);
      // The editor updates tickets: nothing to say.
      expect(triggerWriteIssues(holder(), body), kind).toEqual([]);
    }
    // A var target on a vault record the step above created: the vault's rights decide.
    const vaultMade = createStep(VAULT, [], { saveAs: 'made', next: STEP2 });
    const vaultUpdate = updateStep(STEP2, { kind: 'var', name: 'made' }, []);
    expect(triggerWriteIssues(holder(), triggerBody([vaultMade, vaultUpdate]))).toEqual([
      { step: STEP, action: 'create' },
      { step: STEP2, action: 'update' },
    ]);
    // A var no createRecord saved: its type is not known, so the step is not covered.
    const unknown = updateStep(STEP, { kind: 'var', name: 'nothing' }, [F.subject]);
    expect(triggerWriteIssues(holder(), triggerBody([unknown]))).toEqual([
      { step: STEP, action: 'update' },
    ]);
  });

  it('open point 1: a field hidden from the holder is run_as_exceeds (and missing_ref)', () => {
    const body = triggerBody([updateStep(STEP, { kind: 'trigger' }, [F.subject, F.secret])]);
    const found = full(stackOf([workflow(WF.a, body)]));
    expect(found.slice(0, 2)).toEqual([
      exceeds([{ step: STEP, field: F.secret }]),
      {
        path: `objects.${WF.a}`,
        code: 'missing_ref',
        message: JSON.stringify([`steps.${STEP}.values.${F.secret}`]),
      },
    ]);
  });

  it('open point 1: a field read-only for the holder is run_as_exceeds, not missing_ref', () => {
    const readonly = holderOf({
      [TICKET]: { read: all, create: all, update: all, fields: { [F.priority]: 'readonly' } },
    });
    for (const step of [
      createStep(TICKET, [F.subject, F.priority]),
      updateStep(STEP, { kind: 'trigger' }, [F.priority, F.subject]),
    ]) {
      const body = triggerBody([step]);
      expect(full(stackOf([workflow(WF.a, body)]), readonly), String(step.type)).toEqual([
        exceeds([{ step: STEP, field: F.priority }]),
      ]);
    }
  });

  it('open point 1: a holder whose update has a condition does not cover the step', () => {
    const subjectSet = {
      v: 1,
      root: { op: 'not', arg: { op: 'empty', arg: { field: F.subject } } },
    };
    const conditional = holderOf({
      [TICKET]: { read: all, create: all, update: { allow: true, when: subjectSet } },
    });
    const body = triggerBody([updateStep(STEP, { kind: 'trigger' }, [F.subject])]);
    expect(full(stackOf([workflow(WF.a, body)]), conditional)).toEqual([
      exceeds([{ step: STEP, action: 'update' }]),
    ]);
    // The same for create.
    const createIf = holderOf({
      [TICKET]: { read: all, create: { allow: true, when: subjectSet } },
    });
    expect(triggerWriteIssues(createIf, triggerBody([createStep(TICKET, [F.subject])]))).toEqual([
      { step: STEP, action: 'create' },
    ]);
  });

  it('open point 1: an allowed workflow passes; unchanged, disabled and role workflows are not judged so', () => {
    const made = createStep(TICKET, [F.subject, F.priority], { saveAs: 'made', next: STEP2 });
    const body = triggerBody([
      made,
      { ...updateStep(STEP2, { kind: 'var', name: 'made' }, [F.priority]), next: STEP3 },
      updateStep(STEP3, { kind: 'trigger' }, [F.subject]),
    ]);
    expect(full(stackOf([workflow(WF.a, body)]))).toEqual([]);
    // One beyond the holder that is already published unchanged, or disabled, is not checked.
    const beyond = workflow(WF.a, triggerBody([createStep(VAULT, [])]));
    expect(issues(stackOf([beyond]), stackOf([beyond]))).toEqual([]);
    const off = workflow(WF.b, triggerBody([createStep(VAULT, [])], { enabled: false }));
    expect(issues(EMPTY, stackOf([off]))).toEqual([]);
    // A workflow that runs as a role is judged by the role's cover, not by these steps.
    const asRole = workflow(WF.c, bodyOf(ROLE.ok, { steps: [createStep(VAULT, [])] }));
    expect(issues(EMPTY, stackOf([asRole]))).toEqual([]);
  });

  it('open point 1: a template trigger workflow the tenant did not change, and staff, stay exempt', () => {
    const tw = workflow(WF.template, triggerBody([createStep(VAULT, [F.code])]), { key: 'tw' });
    expect(issues(EMPTY, stackOf([], [tw]))).toEqual([]);
    // The tenant overrides it: checked.
    const mine = {
      ...workflow(
        WF.template,
        triggerBody([createStep(VAULT, [F.code])], { name: { en: 'Mine' } }),
      ),
      key: 'tw',
      rev: 2,
      base: { layer: TEMPLATE, rev: 1 },
    };
    expect(issues(stackOf([], [tw]), stackOf([mine], [tw]))).toEqual([
      at(WF.template, 'run_as_exceeds'),
      at(WF.template, 'missing_ref'),
    ]);
    // Staff meet only the limit, whoever the holder is.
    const nobody: PublishHolder = { policy: { types: {} }, grants: holder().grants };
    const own = workflow(WF.a, triggerBody([createStep(VAULT, [F.code])]));
    expect(full(stackOf([own]), nobody, true)).toEqual([]);
  });
});

describe('open point 2: names hidden from the holder are missing_ref at publish', () => {
  const missing = (objectId: string, paths: string[]) => ({
    path: `objects.${objectId}`,
    code: 'missing_ref',
    message: JSON.stringify(paths),
  });

  it('open point 2: a trigger on a type the holder cannot read is missing_ref', () => {
    for (const runAs of ['trigger', ROLE.ok]) {
      const body = bodyOf(runAs, { trigger: { kind: 'record', typeId: VAULT, on: ['created'] } });
      expect(full(stackOf([workflow(WF.a, body)])), runAs).toEqual([
        missing(WF.a, ['trigger.typeId']),
      ]);
    }
    // A button on that type as well.
    const button = bodyOf(ROLE.ok, { trigger: { kind: 'button', typeId: VAULT } });
    expect(hiddenNameIssues(holder(), button)).toEqual(['trigger.typeId']);
  });

  it('open point 2: a trigger field hidden from the holder is missing_ref', () => {
    const body = bodyOf(ROLE.ok, {
      trigger: { kind: 'record', typeId: TICKET, on: ['updated'], fields: [F.subject, F.secret] },
    });
    expect(full(stackOf([workflow(WF.a, body)]))).toEqual([missing(WF.a, ['trigger.fields.1'])]);
  });

  it('open point 2: a values key hidden from the holder is missing_ref, whatever runs the workflow', () => {
    const steps = [createStep(TICKET, [F.subject, F.secret])];
    const asRole = workflow(WF.a, bodyOf(ROLE.ok, { steps }));
    const found = full(stackOf([asRole]));
    expect(found[0]).toEqual(missing(WF.a, [`steps.${STEP}.values.${F.secret}`]));
    // Every key of an updateRecord whose type the holder cannot read.
    const vault = bodyOf(ROLE.ok, {
      steps: [
        updateStep(STEP, { kind: 'formula', typeId: VAULT, id: { formula: 'id' } }, [F.code]),
      ],
    });
    expect(hiddenNameIssues(holder(), vault)).toEqual([`steps.${STEP}.values.${F.code}`]);
  });

  it('open point 2: names that exist and are visible pass; unchanged and template workflows are not judged', () => {
    const body = bodyOf(ROLE.ok, {
      trigger: { kind: 'record', typeId: TICKET, on: ['updated'], fields: [F.subject, F.priority] },
      steps: [updateStep(STEP, { kind: 'trigger' }, [F.subject, F.priority])],
    });
    expect(hiddenNameIssues(holder(), body)).toEqual([]);
    expect(full(stackOf([workflow(WF.a, body)]))).toEqual([]);
    const hidden = workflow(
      WF.a,
      bodyOf(ROLE.ok, { trigger: { kind: 'record', typeId: VAULT, on: ['created'] } }),
    );
    expect(issues(stackOf([hidden]), stackOf([hidden]))).toEqual([]);
    const tw = workflow(
      WF.template,
      bodyOf(ROLE.vault, { trigger: { kind: 'button', typeId: VAULT } }),
      {
        key: 'tw',
      },
    );
    expect(issues(EMPTY, stackOf([], [tw]))).toEqual([]);
  });
});

describe('the link rules of a service role name only what the holder can see (design part 12, 2.10)', () => {
  const eq = (fieldId: string, value: string) => ({
    v: 1,
    root: { op: 'eq', left: { field: fieldId }, right: { value } },
  });
  const viaRole = (read: Obj) => ({
    id: ROLE.tenant,
    grants: {},
    rules: { [TICKET]: { read, fields: { [F.secret]: 'hidden' } } },
  });
  const issue = (fieldId: string) => ({ kind: 'hidden', typeId: TICKET, action: 'read', fieldId });

  it('reports a branch through a field hidden from the holder, and the fields of its `when`', () => {
    expect(
      conditionIssues(holder(), viaRole({ allow: true, via: [{ field: F.secret }] }) as never),
    ).toEqual([issue(F.secret)]);
    expect(
      conditionIssues(
        holder(),
        viaRole({ allow: true, when: eq(F.secret, 'x'), via: [{ field: F.subject }] }) as never,
      ),
    ).toEqual([issue(F.secret)]);
    // Through a field the holder sees, on a condition the holder sees: nothing.
    expect(
      conditionIssues(
        holder(),
        viaRole({ allow: true, when: eq(F.priority, '1'), via: [{ field: F.subject }] }) as never,
      ),
    ).toEqual([]);
  });

  it('only a holder with the same `when` and the same branches learns nothing new', () => {
    // The branch goes through a field the holder sees; its condition reads the secret.
    const onSecret = viaRole({
      allow: true,
      when: eq(F.secret, 'x'),
      via: [{ field: F.subject }],
    });
    const sameCondition: PublishHolder = {
      policy: buildAccessPolicy([onSecret as never], { id: USER }),
      grants: holder().grants,
    };
    expect(sameCondition.policy.types[TICKET]?.hidden).toEqual([F.secret]);
    expect(conditionIssues(sameCondition, onSecret as never)).toEqual([]);
    const bySecret = viaRole({ allow: true, via: [{ field: F.secret }] });
    const same: PublishHolder = {
      policy: buildAccessPolicy([bySecret as never], { id: USER }),
      grants: holder().grants,
    };
    // Another link rule has the same false `when`: it stands in for nothing.
    const other: PublishHolder = {
      policy: buildAccessPolicy([viaRole({ allow: true, via: [{ field: F.subject }] }) as never], {
        id: USER,
      }),
      grants: holder().grants,
    };
    expect(other.policy.types[TICKET]?.read.when).toEqual(same.policy.types[TICKET]?.read.when);
    expect(conditionIssues(other, bySecret as never)).toEqual([issue(F.secret)]);
    // A holder with the role's `when` but no branches does not stand in either.
    const plain: PublishHolder = {
      policy: {
        types: {
          [TICKET]: {
            read: { allow: true, when: { v: 1, root: { op: 'or', args: [] } } },
            create: { allow: false },
            update: { allow: false },
            delete: { allow: false },
            hidden: [F.secret],
            readonly: [],
          },
        },
      },
      grants: holder().grants,
    };
    expect(conditionIssues(plain, bySecret as never)).toEqual([issue(F.secret)]);
    // Nor does the same link rule excuse the field its branch goes through (the next case).
    expect(conditionIssues(same, bySecret as never)).toEqual([issue(F.secret)]);
  });

  it('an equal branch through a hidden field is reported: its target rule may differ', () => {
    // Holder and service role have the same link rule on tickets, through a field both hide. The
    // holder reads every vault, the role only those with one code: `coverIssues` passes (the
    // holder reads more), yet a run as the role touches exactly the tickets whose hidden field
    // points to such a vault, which the holder's own rule does not tell them.
    const linked = {
      read: { allow: true, via: [{ field: F.secret }] },
      fields: { [F.secret]: 'hidden' },
    };
    const holderRole = {
      id: ROLE.editor,
      grants: {},
      rules: { [TICKET]: linked, [VAULT]: { read: all } },
    };
    const serviceRole = {
      id: ROLE.tenant,
      grants: {},
      rules: { [TICKET]: linked, [VAULT]: { read: { allow: true, when: eq(F.code, 'x') } } },
    };
    const holding: PublishHolder = {
      policy: buildAccessPolicy([holderRole as never], { id: USER }),
      grants: holder().grants,
    };
    expect(holding.policy.types[TICKET]?.read).toEqual(
      buildAccessPolicy([serviceRole as never], { id: USER }).types[TICKET]?.read,
    );
    expect(coverIssues(holding, serviceRole as never)).toEqual([]);
    expect(conditionIssues(holding, serviceRole as never)).toEqual([issue(F.secret)]);
    // Through a field the holder sees, the same pair passes.
    const open = { read: { allow: true, via: [{ field: F.subject }] } };
    const seeing: PublishHolder = {
      policy: buildAccessPolicy(
        [{ ...holderRole, rules: { ...holderRole.rules, [TICKET]: open } } as never],
        { id: USER },
      ),
      grants: holder().grants,
    };
    const through = { ...serviceRole, rules: { ...serviceRole.rules, [TICKET]: open } };
    expect(coverIssues(seeing, through as never)).toEqual([]);
    expect(conditionIssues(seeing, through as never)).toEqual([]);
  });
});

describe('the holder attributes (design part 12, 2.7, 2.8; T12CS07)', () => {
  const UNIT_A = id(60);
  const UNIT_B = id(61);
  const SCOPED = id(62);
  const SVC_A = id(63);
  const attrs = (unitId: string) => ({
    orgUnits: [unitId],
    orgUnitsBelow: [unitId],
    groups: [],
    colleagues: [USER],
    primaryOrgUnit: unitId,
  });
  const onSubject = (right: Record<string, unknown>) => ({
    v: 1,
    root: { op: 'eq', left: { field: F.subject }, right },
  });
  // The holder reads the tickets of their primary unit; the service role those of unit A.
  const before = stackOf([
    role(
      SCOPED,
      'x_scoped',
      { customize: true },
      { [TICKET]: { read: { allow: true, when: onSubject({ var: 'user.primaryOrgUnit' }) } } },
    ),
    role(
      SVC_A,
      'x_svc_a',
      {},
      { [TICKET]: { read: { allow: true, when: onSubject({ value: UNIT_A }) } } },
    ),
  ]);
  const after = stackOf([...before.doc.objects, workflow(WF.a, bodyOf(SVC_A))] as Obj[]);
  const asHolder = (attributes: ReturnType<typeof attrs> | null) =>
    issues(before, after, { holder: publishedHolder(before, [SCOPED], USER, attributes) });

  it("the holder's variable rule counts as theirs: in unit A they hold all of the role of unit A", () => {
    expect(asHolder(attrs(UNIT_A))).toEqual([]);
  });

  it('in another unit, or with no attributes read, the same workflow exceeds the holder', () => {
    expect(asHolder(attrs(UNIT_B))).toEqual([at(WF.a, 'run_as_exceeds')]);
    expect(asHolder(null)).toEqual([at(WF.a, 'run_as_exceeds')]);
  });

  it('the policy is built with the attributes given', () => {
    const held = publishedHolder(before, [SCOPED], USER, attrs(UNIT_A));
    expect(held.policy.types[TICKET]?.read).toEqual({
      allow: true,
      when: { v: 1, root: { op: 'eq', left: { field: F.subject }, right: { value: UNIT_A } } },
    });
    expect(held.grants).toEqual(publishedHolder(before, [SCOPED], USER, null).grants);
  });
});
