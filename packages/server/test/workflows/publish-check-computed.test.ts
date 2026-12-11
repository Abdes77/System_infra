// The publish check of workflows applies `effectivePolicy` (docs/design/part-07.md 2.25;
// docs/contracts/permissions.md §3.10; T07DS03): a computed field that reads a field hidden from
// the acting user is hidden from them too, so a workflow formula naming it is `invalid_formula`
// (directly and two computed fields deep), a service role whose condition names it is
// `run_as_exceeds` although `coverIssues` lets that role pass, a schema change that makes the
// computed field read a hidden field is news for an unchanged workflow, and a computed field over
// a visible input is no issue. A role that hides the input as the holder does passes: the
// read-only computed fields add no `readonly` cover issue.
import { type ConfigStack, effectiveConfig, toSchemaView } from '@erp/config';
import { coverIssues } from '@erp/permissions';
import { effectivePolicy } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { workflowCheck } from '../../src/procedures/workflows.ts';
import {
  conditionIssues,
  hiddenFor,
  type PublishHolder,
  publishedHolder,
  WORKFLOWS_ACTIVE_DEFAULT,
  workflowPublishIssues,
} from '../../src/workflows/publish-check.ts';

const id = (n: number): string => `0190f800-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(1);
const USER = id(2);
const TICKET = id(10);
const F = {
  subject: id(20),
  secret: id(22),
  shout: id(23),
  twice: id(24),
  loud: id(25),
  calc: id(26),
};
const ROLE = { editor: id(30), tenant: id(35) };
const WF = { a: id(41), b: id(42) };
const STEP = id(50);

type Obj = Record<string, unknown>;
const all = { allow: true };
const field = (objectId: string, key: string, type: string, more: Obj = {}, rev = 1): Obj => ({
  id: objectId,
  kind: 'field',
  key,
  rev,
  body: { typeId: TICKET, type, name: { en: key }, order: 1, ...more },
});
const computedField = (objectId: string, key: string, formula: string, rev = 1): Obj =>
  field(objectId, key, 'text', { computed: { formula } }, rev);
const role = (objectId: string, key: string, rules: Obj, grants: Obj = {}): Obj => ({
  id: objectId,
  kind: 'role',
  key,
  rev: 1,
  body: { name: { en: key }, grants, rules },
});

/** The template: tickets with a secret, three computed fields, and the editor who may not see the secret. */
const TEMPLATE_OBJECTS: Obj[] = [
  {
    id: TICKET,
    kind: 'record_type',
    key: 'ticket',
    rev: 1,
    body: { name: { en: 'ticket' }, pluralName: { en: 'tickets' }, storage: 'json' },
  },
  field(F.subject, 'subject', 'text'),
  field(F.secret, 'secret', 'text'),
  computedField(F.shout, 'shout', 'secret & "!"'),
  computedField(F.twice, 'twice', 'shout & shout'),
  computedField(F.loud, 'loud', 'subject & "!"'),
  role(
    ROLE.editor,
    'editor',
    {
      [TICKET]: {
        read: all,
        create: all,
        update: all,
        delete: all,
        fields: { [F.secret]: 'hidden' },
      },
    },
    { customize: true },
  ),
];

function stackOf(tenant: Obj[]): ConfigStack {
  return {
    layers: [
      { templateId: TEMPLATE, version: 1, doc: { schemaVersion: 2, objects: TEMPLATE_OBJECTS } },
    ],
    doc: { schemaVersion: 2, objects: tenant },
  };
}
const EMPTY = stackOf([]);
const holder = (before: ConfigStack = EMPTY): PublishHolder =>
  publishedHolder(before, [ROLE.editor], USER);

function bodyOf(runAs: string | 'trigger', formula?: string): Obj {
  return {
    name: { en: 'A workflow' },
    enabled: true,
    trigger: {
      kind: 'record',
      typeId: TICKET,
      on: ['created'],
      ...(formula === undefined ? {} : { when: { formula } }),
    },
    runAs: runAs === 'trigger' ? { kind: 'trigger' } : { kind: 'role', roleId: runAs },
    start: STEP,
    steps: [{ id: STEP, type: 'notify', to: { roles: [ROLE.editor] }, title: { en: '{record}' } }],
  };
}
const workflow = (objectId: string, body: Obj): Obj => ({
  id: objectId,
  kind: 'workflow',
  key: `x_w${objectId.slice(-3)}`,
  rev: 1,
  body,
});

function issues(before: ConfigStack, after: ConfigStack): [string, string][] {
  return workflowPublishIssues({
    holder: holder(before),
    staff: false,
    activeLimit: WORKFLOWS_ACTIVE_DEFAULT,
    before,
    after,
  }).map((i) => [i.path, i.code]);
}
const at = (objectId: string, code: string): [string, string] => [`objects.${objectId}`, code];
const eq = (fieldId: string, value: string) => ({
  v: 1,
  root: { op: 'eq', left: { field: fieldId }, right: { value } },
});

describe('the publish check sees computed fields as the store does (§3.10)', () => {
  it('the holder policy as the store applies it hides the computed fields over the secret', () => {
    const hidden = hiddenFor({
      policy: effectivePolicy(holder().policy, toSchemaView(effectiveConfig(EMPTY))),
    });
    expect([F.secret, F.shout, F.twice].map((f) => hidden(TICKET, f))).toEqual([true, true, true]);
    expect([F.subject, F.loud].map((f) => hidden(TICKET, f))).toEqual([false, false]);
  });

  it('a workflow formula naming a computed field over a hidden input is invalid_formula', () => {
    for (const formula of ['shout = "x"', 'twice = "x"', 'LEN(shout) > 2']) {
      expect(issues(EMPTY, stackOf([workflow(WF.a, bodyOf('trigger', formula))])), formula).toEqual(
        [at(WF.a, 'invalid_formula')],
      );
    }
    // Over a visible input it is no issue.
    expect(issues(EMPTY, stackOf([workflow(WF.a, bodyOf('trigger', 'loud = "x"'))]))).toEqual([]);
  });

  it('a workflow role whose condition names the computed field exceeds the holder, though coverIssues passes', () => {
    // The role hides the secret as the editor does, and reads the tickets whose shout is "x".
    const byShout = role(ROLE.tenant, 'x_svc', {
      [TICKET]: { read: { allow: true, when: eq(F.shout, 'x') }, fields: { [F.secret]: 'hidden' } },
    });
    const def = { id: ROLE.tenant, grants: {}, rules: (byShout.body as Obj).rules };
    expect(coverIssues(holder(), def as never)).toEqual([]);
    const seen = {
      ...holder(),
      policy: effectivePolicy(holder().policy, toSchemaView(effectiveConfig(stackOf([byShout])))),
    };
    expect(conditionIssues(seen, def as never)).toEqual([
      { kind: 'hidden', typeId: TICKET, action: 'read', fieldId: F.shout },
    ]);
    const found = workflowPublishIssues({
      holder: holder(),
      staff: false,
      activeLimit: WORKFLOWS_ACTIVE_DEFAULT,
      before: EMPTY,
      after: stackOf([byShout, workflow(WF.a, bodyOf(ROLE.tenant))]),
    });
    expect(found).toEqual([
      {
        path: `objects.${WF.a}`,
        code: 'run_as_exceeds',
        message: JSON.stringify([
          { kind: 'hidden', typeId: TICKET, action: 'read', fieldId: F.shout },
        ]),
      },
    ]);
    // On the visible computed field the same role passes.
    const byLoud = role(ROLE.tenant, 'x_svc', {
      [TICKET]: { read: { allow: true, when: eq(F.loud, 'x') }, fields: { [F.secret]: 'hidden' } },
    });
    expect(issues(EMPTY, stackOf([byLoud, workflow(WF.a, bodyOf(ROLE.tenant))]))).toEqual([]);
  });

  it('a role that writes tickets and hides the input as the holder does passes: read-only computed fields are no cover issue', () => {
    const writer = role(ROLE.tenant, 'x_svc', {
      [TICKET]: { read: all, create: all, update: all, fields: { [F.secret]: 'hidden' } },
    });
    expect(
      issues(EMPTY, stackOf([writer, workflow(WF.a, bodyOf(ROLE.tenant, 'loud = "x"'))])),
    ).toEqual([]);
    // A role that sees the secret still exceeds the holder (its computed fields with it).
    const seer = role(ROLE.tenant, 'x_svc', { [TICKET]: { read: all } });
    expect(issues(EMPTY, stackOf([seer, workflow(WF.a, bodyOf(ROLE.tenant))]))).toEqual([
      at(WF.a, 'run_as_exceeds'),
    ]);
  });

  it('workflows.check answers a computed field over a hidden input as publishing does: it does not exist', () => {
    const check = (formula: string) =>
      workflowCheck({
        id: WF.a,
        body: bodyOf('trigger', formula),
        draft: EMPTY,
        holder: holder(),
        features: ['workflows.core'],
      }).issues.map((i) => i.code);
    expect(check('shout = "x"')).toEqual(['unknown_name']);
    expect(check('twice = "x"')).toEqual(['unknown_name']);
    expect(check('loud = "x"')).toEqual([]);
  });

  it('a schema change that makes a computed field read the hidden input is news for an unchanged workflow', () => {
    const usesCalc = workflow(WF.b, bodyOf('trigger', 'x_calc = "x"'));
    const published = stackOf([computedField(F.calc, 'x_calc', 'subject & ""'), usesCalc]);
    expect(issues(EMPTY, published)).toEqual([]);
    const after = stackOf([computedField(F.calc, 'x_calc', 'secret & ""', 2), usesCalc]);
    expect(issues(published, after)).toEqual([at(WF.b, 'invalid_formula')]);
    // Back to a visible input: no issue.
    expect(issues(after, published)).toEqual([]);
  });
});
