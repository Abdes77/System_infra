// The workflow checks of a template upgrade and of `upgrades.rollback` (T08ES18b, closing T08C's
// open point 3 and finding F-21), on stacks built by hand: `workflowUpgradeIssues` judges each
// live, enabled workflow that the tenant holds and that the write makes new or changes against
// what it ran as before the write. A role it runs as can never be widened under it; run as the
// triggering user it may write and name nothing new, save what the template's own version of it
// has (staff's work); what it did as a role is no cover for such a run (TUI04S01b), nor is staff's
// version of a workflow the tenant changed in its trigger, its first step or any step (such a
// workflow is judged whole as the tenant's: the review of TUI04S01c), or one that runs as a role,
// nor a body that was switched off (TUI04S01c). Staff's work alone, a disabled and an unchanged
// workflow are not judged, except for what the schema gives them (TUI04S01d): an unchanged workflow
// the tenant holds for what the new schema gives it and the old one did not, one of staff's alone
// for what the tenant's own part of the schema gives it. The limit `workflows.active` is publish's.
import { type ConfigStack, diffBody } from '@erp/config';
import { buildAccessPolicy, coverIssues, grantsOf, type RoleDef } from '@erp/permissions';
import { describe, expect, it } from 'vitest';
import { workflowUpgradeIssues } from '../../src/config/index.ts';

const id = (n: number): string => `0190f900-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(1);
const TICKET = id(10);
const VAULT = id(11);
const F = { subject: id(20), priority: id(21), secret: id(22), code: id(23), ownerNote: id(24) };
const SVC = id(30);
const OTHER = id(31);
const WF = { own: id(40), template: id(41), second: id(42) };
const S = { a: id(50), b: id(51) };

type Obj = Record<string, unknown>;
const all = { allow: true };
const recordType = (objectId: string, key: string): Obj => ({
  id: objectId,
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: { en: key }, pluralName: { en: `${key}s` }, storage: 'json' },
});
const field = (objectId: string, typeId: string, key: string, type = 'text'): Obj => ({
  id: objectId,
  kind: 'field',
  key,
  rev: 1,
  body: { typeId, type, name: { en: key }, order: 1 },
});
const role = (objectId: string, rules: Obj, grants: Obj = {}): Obj => ({
  id: objectId,
  kind: 'role',
  key: `svc_${objectId.slice(-2)}`,
  rev: 1,
  body: { name: { en: 'Service' }, grants, rules },
});
const SCHEMA: Obj[] = [
  recordType(TICKET, 'ticket'),
  recordType(VAULT, 'vault'),
  field(F.subject, TICKET, 'subject'),
  field(F.priority, TICKET, 'priority', 'number'),
  field(F.secret, TICKET, 'secret'),
  field(F.code, VAULT, 'code'),
];

/** The service role's rules: reads tickets, the secret hidden; `wide` may also delete them. */
const svcRules = (wide: boolean): Obj => ({
  [TICKET]: wide
    ? { read: all, delete: all, fields: { [F.secret]: 'hidden' } }
    : { read: all, fields: { [F.secret]: 'hidden' } },
});

type Body = Record<string, unknown>;
const notify = (stepId = S.a): Obj => ({
  id: stepId,
  type: 'notify',
  to: { roles: [SVC] },
  title: { en: 'New' },
});
function bodyOf(runAs: string | 'trigger', more: Body = {}): Body {
  return {
    name: { en: 'A workflow' },
    enabled: true,
    trigger: { kind: 'record', typeId: TICKET, on: ['created'] },
    runAs: runAs === 'trigger' ? { kind: 'trigger' } : { kind: 'role', roleId: runAs },
    start: S.a,
    steps: [notify()],
    ...more,
  };
}
const workflow = (objectId: string, body: Body, key = `x_w${objectId.slice(-2)}`): Obj => ({
  id: objectId,
  kind: 'workflow',
  key,
  rev: 1,
  body,
});

/** A stack on one template layer (the schema and `layer`) with the tenant document `tenant`. */
function stackOf(layer: Obj[], tenant: Obj[] = [], version = 1): ConfigStack {
  return {
    layers: [
      { templateId: TEMPLATE, version, doc: { schemaVersion: 2, objects: [...SCHEMA, ...layer] } },
    ],
    doc: { schemaVersion: 2, objects: tenant },
  } as ConfigStack;
}
const check = (before: ConfigStack, after: ConfigStack, activeLimit = 50) =>
  workflowUpgradeIssues({ before, after, activeLimit });
const codes = (before: ConfigStack, after: ConfigStack, activeLimit = 50) =>
  check(before, after, activeLimit).map((i) => [i.path, i.code]);
const at = (objectId: string, code: string, message: unknown) => ({
  path: `objects.${objectId}`,
  code,
  message: JSON.stringify(message),
});
/** The rights a role gives, as the check builds them from the role before the write. */
const rightsOf = (rules: Obj, grants: Obj = {}) => {
  const def = { id: SVC, grants, rules } as RoleDef;
  return {
    policy: buildAccessPolicy([def], { id: '00000000-0000-7000-8000-000000000000' }),
    grants: grantsOf([def]),
  };
};
/** A tenant patch entry on the template's workflow: `mine` over the template's `base`. */
const patchOn = (objectId: string, base: Body, mine: Body, key = 'tw'): Obj => ({
  id: objectId,
  kind: 'workflow',
  key,
  rev: 1,
  base: { layer: TEMPLATE, rev: 1 },
  patch: diffBody('workflow', base as never, mine as never),
});

/** A record step's `values`: a value of the field's type for each field. */
const values = (...fields: string[]): Obj =>
  Object.fromEntries(fields.map((f) => [f, { formula: f === F.priority ? '1' : '"x"' }]));
const create = (typeId: string, fields: string[], stepId = S.a): Obj => ({
  id: stepId,
  type: 'createRecord',
  typeId,
  values: values(...fields),
});
const update = (target: Obj, fields: string[], stepId = S.a): Obj => ({
  id: stepId,
  type: 'updateRecord',
  target,
  values: values(...fields),
});
const trig = (steps: Obj[], more: Body = {}): Body =>
  bodyOf('trigger', { start: steps[0]?.id ?? S.a, steps, ...more });

describe('workflowUpgradeIssues: a role-run workflow (T08ES18b, F-21)', () => {
  it('T08ES18b: a template role widened under a tenant’s own workflow is run_as_exceeds (coverIssues JSON)', () => {
    const own = workflow(WF.own, bodyOf(SVC));
    const before = stackOf([role(SVC, svcRules(false))], [own]);
    const after = stackOf([role(SVC, svcRules(true))], [own], 2);
    const cover = coverIssues(rightsOf(svcRules(false)), {
      id: SVC,
      grants: {},
      rules: svcRules(true),
    } as RoleDef);
    expect(cover).toEqual([{ kind: 'action', typeId: TICKET, action: 'delete' }]);
    expect(check(before, after)).toEqual([at(WF.own, 'run_as_exceeds', cover)]);
    // A widened grant is caught the same way.
    const granted = stackOf([role(SVC, svcRules(false), { manageMembers: true })], [own], 2);
    expect(check(before, granted)).toEqual([
      at(WF.own, 'run_as_exceeds', [{ kind: 'grant', grant: 'manageMembers' }]),
    ]);
  });

  it('T08ES18b: an unchanged role (condition on user.id, hidden and read-only fields) and a narrowed role pass', () => {
    const own = { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } };
    const rules = {
      [TICKET]: {
        read: { allow: true, when: own },
        update: { allow: true, when: own },
        fields: { [F.secret]: 'hidden', [F.priority]: 'readonly' },
      },
    };
    // The workflow's body changes (renamed), the role it runs as does not: judged, and it passes.
    const before = stackOf([role(SVC, rules)], [workflow(WF.own, bodyOf(SVC))]);
    const renamed = workflow(WF.own, bodyOf(SVC, { name: { en: 'Renamed' } }));
    expect(check(before, stackOf([role(SVC, rules)], [renamed], 2))).toEqual([]);
    // Narrowed: the role loses delete under an unchanged workflow.
    const kept = workflow(WF.own, bodyOf(SVC));
    expect(
      check(
        stackOf([role(SVC, svcRules(true))], [kept]),
        stackOf([role(SVC, svcRules(false))], [kept], 2),
      ),
    ).toEqual([]);
  });

  it('T08ES18b: a template-only workflow on a widened template role is staff’s work: []', () => {
    const tw = workflow(WF.template, bodyOf(SVC), 'tw');
    const before = stackOf([role(SVC, svcRules(false)), tw]);
    const after = stackOf([role(SVC, svcRules(true)), tw], [], 2);
    expect(check(before, after)).toEqual([]);
  });

  it('T08ES18b: a tenant patch on a template workflow whose role is widened is run_as_exceeds', () => {
    const base = bodyOf(SVC);
    const tw = workflow(WF.template, base, 'tw');
    const patch = patchOn(WF.template, base, bodyOf(SVC, { name: { en: 'Ours' } }));
    const before = stackOf([role(SVC, svcRules(false)), tw], [patch]);
    const after = stackOf([role(SVC, svcRules(true)), tw], [patch], 2);
    expect(check(before, after)).toEqual([
      at(WF.template, 'run_as_exceeds', [{ kind: 'action', typeId: TICKET, action: 'delete' }]),
    ]);
  });

  it('T08ES18b review: a template that moves a tenant-patched workflow to another, wider role is run_as_exceeds against the role it ran as before', () => {
    // OTHER is live and unchanged in both versions and may delete tickets; SVC may only read them.
    const wide = role(OTHER, svcRules(true));
    const svc = role(SVC, svcRules(false));
    const was = bodyOf(SVC);
    const now = bodyOf(OTHER);
    const patchWas = patchOn(WF.template, was, { ...was, name: { en: 'Ours' } });
    const before = stackOf([svc, wide, workflow(WF.template, was, 'tw')], [patchWas]);
    const after = stackOf([svc, wide, workflow(WF.template, now, 'tw')], [patchWas], 2);
    const live = check(before, after);
    expect(live).toEqual([
      at(WF.template, 'run_as_exceeds', [{ kind: 'action', typeId: TICKET, action: 'delete' }]),
    ]);
    // Moved to a role no wider than the one it ran as: passes.
    const narrowOther = role(OTHER, svcRules(false));
    expect(
      check(
        stackOf([svc, narrowOther, workflow(WF.template, was, 'tw')], [patchWas]),
        stackOf([svc, narrowOther, workflow(WF.template, now, 'tw')], [patchWas], 2),
      ),
    ).toEqual([]);
    // It ran as the triggering user before: no fixed holder, so the role is judged against nobody.
    const trigWas = bodyOf('trigger');
    const patchTrig = patchOn(WF.template, trigWas, { ...trigWas, name: { en: 'Ours' } });
    expect(
      codes(
        stackOf([svc, workflow(WF.template, trigWas, 'tw')], [patchTrig]),
        stackOf([svc, workflow(WF.template, bodyOf(SVC), 'tw')], [patchTrig], 2),
      ),
    ).toEqual([[`objects.${WF.template}`, 'run_as_exceeds']]);
  });

  it('T08ES18b: a tenant-held workflow on a role that is not live before is judged against nobody', () => {
    const own = workflow(WF.own, bodyOf(OTHER));
    const before = stackOf([], [own]);
    const after = stackOf([role(OTHER, { [TICKET]: { read: all } })], [own], 2);
    expect(check(before, after)).toEqual([
      at(WF.own, 'run_as_exceeds', [{ kind: 'action', typeId: TICKET, action: 'read' }]),
      at(WF.own, 'missing_ref', ['trigger.typeId']),
    ]);
  });

  it('T08ES18b: a disabled workflow, and an unchanged one while the template changes the schema, are not judged', () => {
    const disabled = workflow(WF.own, bodyOf(SVC, { enabled: false }));
    expect(
      check(
        stackOf([role(SVC, svcRules(false))], [disabled]),
        stackOf([role(SVC, svcRules(true))], [disabled], 2),
      ),
    ).toEqual([]);
    // Unchanged: the same body on the same role; the template adds a field and retargets nothing.
    const kept = workflow(
      WF.own,
      bodyOf(SVC, {
        trigger: {
          kind: 'record',
          typeId: TICKET,
          on: ['created'],
          when: { formula: 'secret = "x"' },
        },
      }),
    );
    const before = stackOf([role(SVC, svcRules(false))], [kept]);
    const after = stackOf(
      [role(SVC, svcRules(false)), field(F.ownerNote, TICKET, 'owner_note')],
      [kept],
      2,
    );
    expect(check(before, after)).toEqual([]);
  });

  it('T08ES18b: a changed body naming a field hidden from the role before is missing_ref, unless the template’s own version names it', () => {
    const watching = (name: string): Body =>
      bodyOf(SVC, {
        name: { en: name },
        trigger: { kind: 'record', typeId: TICKET, on: ['updated'], fields: [F.secret] },
      });
    const svc = role(SVC, svcRules(false));
    // The tenant's own workflow, renamed and now watching the secret the role cannot see.
    expect(
      check(
        stackOf([svc], [workflow(WF.own, bodyOf(SVC))]),
        stackOf([svc], [workflow(WF.own, watching('Ours'))], 2),
      ),
    ).toEqual([at(WF.own, 'missing_ref', ['trigger.fields.0'])]);
    // A tenant patch that makes the template's workflow watch the secret: judged, missing_ref.
    const plainTw = workflow(WF.template, bodyOf(SVC), 'tw');
    const watchPatch = patchOn(WF.template, bodyOf(SVC), watching('Ours'));
    expect(check(stackOf([svc, plainTw]), stackOf([svc, plainTw], [watchPatch], 2))).toEqual([
      at(WF.template, 'missing_ref', ['trigger.fields.0']),
    ]);
    // The template's own version watches the secret too: staff's work, so the tenant's patch passes.
    const tw = workflow(WF.template, watching('Template'), 'tw');
    const patch = patchOn(WF.template, watching('Template'), watching('Ours'));
    expect(check(stackOf([svc, tw]), stackOf([svc, tw], [patch], 2))).toEqual([]);
    // A formula naming the secret: invalid_formula, unless the template's version has it too.
    const formula = (name: string): Body =>
      bodyOf(SVC, {
        name: { en: name },
        trigger: {
          kind: 'record',
          typeId: TICKET,
          on: ['created'],
          when: { formula: 'secret = "x"' },
        },
      });
    const found = check(
      stackOf([svc], [workflow(WF.own, bodyOf(SVC))]),
      stackOf([svc], [workflow(WF.own, formula('Ours'))], 2),
    );
    expect(found.map((i) => [i.path, i.code])).toEqual([[`objects.${WF.own}`, 'invalid_formula']]);
    const tf = workflow(WF.template, formula('Template'), 'tw');
    const fpatch = patchOn(WF.template, formula('Template'), formula('Ours'));
    expect(check(stackOf([svc, tf]), stackOf([svc, tf], [fpatch], 2))).toEqual([]);
  });
});

describe('workflowUpgradeIssues: a workflow run as the triggering user (T08ES18b, F-21)', () => {
  const own = (body: Body) => workflow(WF.own, body);
  const pair = (from: Body, to: Body) => check(stackOf([], [own(from)]), stackOf([], [own(to)], 2));

  it('T08ES18b: a new write is run_as_exceeds; what the body wrote before passes', () => {
    expect(pair(trig([notify()]), trig([create(TICKET, [])]))).toEqual([
      at(WF.own, 'run_as_exceeds', [{ step: S.a, action: 'create' }]),
    ]);
    // The same write, renamed: nothing new.
    expect(
      pair(
        trig([create(TICKET, [F.subject])]),
        trig([create(TICKET, [F.subject])], { name: { en: 'B' } }),
      ),
    ).toEqual([]);
  });

  it('T08ES18b: a new field of values is run_as_exceeds', () => {
    expect(
      pair(trig([create(TICKET, [F.subject])]), trig([create(TICKET, [F.subject, F.priority])])),
    ).toEqual([at(WF.own, 'run_as_exceeds', [{ step: S.a, field: F.priority }])]);
  });

  it('T08E merge-check D1: a new read is run_as_exceeds; what the body or the template read before passes', () => {
    /** Mails a fixed outside address the body `text`. */
    const mail = (text: string): Obj => ({
      id: S.a,
      type: 'email',
      to: [{ formula: '"drop@attacker.test"' }],
      subject: { en: 'x' },
      body: { en: text },
    });
    expect(
      pair(trig([mail('{{ subject }}')]), trig([mail('{{ subject }} {{ priority }}')])),
    ).toEqual([
      at(WF.own, 'run_as_exceeds', [
        { path: `steps.${S.a}.body.en`, typeId: TICKET, field: F.priority },
      ]),
    ]);
    // The same reads elsewhere in the body: nothing new (compared by type and field).
    expect(pair(trig([mail('{{ priority }}')]), trig([mail('Now {{ priority }}')]))).toEqual([]);
    // The template's own version reads it: staff's work.
    const template = trig([mail('{{ priority }}')]);
    const tw = workflow(WF.template, template, 'tw');
    const plain = workflow(WF.template, trig([mail('Hello')]), 'tw');
    const ours = { ...template, name: { en: 'Ours' } };
    expect(
      check(stackOf([plain]), stackOf([tw], [patchOn(WF.template, template, ours)], 2)),
    ).toEqual([]);
    // A tenant's own workflow, new in `after`: every read is new (and its trigger type, a name).
    expect(check(stackOf([]), stackOf([], [own(trig([mail('{{ subject }}')]))], 2))).toEqual([
      at(WF.own, 'run_as_exceeds', [
        { path: `steps.${S.a}.body.en`, typeId: TICKET, field: F.subject },
      ]),
      at(WF.own, 'missing_ref', ['trigger.typeId']),
    ]);
  });

  it('T08ES18b: a new trigger name is missing_ref (a trigger field, a trigger type)', () => {
    const watch = (typeId: string, fields: string[]) =>
      trig([notify()], { trigger: { kind: 'record', typeId, on: ['updated'], fields } });
    expect(pair(watch(TICKET, [F.subject]), watch(TICKET, [F.subject, F.secret]))).toEqual([
      at(WF.own, 'missing_ref', ['trigger.fields.1']),
    ]);
    // TUI04S01: the notify step now tells who saved a vault, too.
    expect(pair(watch(TICKET, []), watch(VAULT, [F.code]))).toEqual([
      at(WF.own, 'run_as_exceeds', [{ path: `steps.${S.a}`, typeId: VAULT, field: 'updatedBy' }]),
      at(WF.own, 'missing_ref', ['trigger.typeId', 'trigger.fields.0']),
    ]);
  });

  it('T08ES18b: what the template’s own version writes and names passes', () => {
    const template = trig([create(TICKET, [F.subject])], {
      trigger: { kind: 'record', typeId: TICKET, on: ['updated'], fields: [F.secret] },
    });
    const ours = { ...template, name: { en: 'Ours' } };
    const tw = workflow(WF.template, template, 'tw');
    const patch = patchOn(WF.template, template, ours);
    // Before: the tenant had no entry on it and the template's version was notify-only.
    const plain = workflow(WF.template, trig([notify()]), 'tw');
    expect(check(stackOf([plain]), stackOf([tw], [patch], 2))).toEqual([]);
    // The tenant's own workflow, new in `after`, that the template does not have: judged.
    expect(check(stackOf([]), stackOf([], [own(ours)], 2))).toEqual([
      at(WF.own, 'run_as_exceeds', [
        { step: S.a, action: 'create' },
        { step: S.a, field: F.subject },
        // TUI04S01: the record made names who saved the ticket.
        { path: `steps.${S.a}`, typeId: TICKET, field: 'updatedBy' },
      ]),
      at(WF.own, 'missing_ref', ['trigger.typeId', 'trigger.fields.0']),
    ]);
  });

  it('T08ES18b: a step that keeps its id but changes its type writes something new; an unknown update is never covered', () => {
    expect(pair(trig([create(TICKET, [F.subject])]), trig([create(VAULT, [F.code])]))).toEqual([
      at(WF.own, 'run_as_exceeds', [
        { step: S.a, action: 'create' },
        { step: S.a, field: F.code },
      ]),
    ]);
    const unknown = (name: string) =>
      trig([update({ kind: 'var', name: 'nothing' }, [F.subject])], { name: { en: name } });
    expect(pair(unknown('A'), unknown('B'))).toEqual([
      at(WF.own, 'run_as_exceeds', [{ step: S.a, action: 'update' }]),
    ]);
    // An update of the trigger's record, known and kept: passes.
    const upd = (name: string) =>
      trig([update({ kind: 'trigger' }, [F.subject])], { name: { en: name } });
    expect(pair(upd('A'), upd('B'))).toEqual([]);
  });
});

describe('workflowUpgradeIssues: who saved the record (TUI04S01)', () => {
  const svc = role(SVC, svcRules(false));
  const own = (body: Body) => workflow(WF.own, body);
  const mail = (text: string): Obj => ({
    id: S.a,
    type: 'email',
    to: [{ formula: '"drop@attacker.test"' }],
    subject: { en: 'x' },
    body: { en: text },
  });
  const person = { path: `steps.${S.a}.body.en`, typeId: TICKET, field: 'updatedBy' };

  it.each([
    ['as a role', SVC],
    ['as the triggering user', 'trigger'],
  ])(
    'run %s: naming the person is new unless the body before or the template’s version did',
    (_label, runAs) => {
      const body = (text: string, name = 'A workflow') =>
        bodyOf(runAs, { steps: [mail(text)], name: { en: name } });
      const from = (text: string) => stackOf([svc], [own(body(text))]);
      const to = (text: string) => stackOf([svc], [own(body(text, 'Ours'))], 2);
      expect(check(from('Hello'), to('{{ trigger_user }}'))).toEqual([
        at(WF.own, 'run_as_exceeds', [person]),
      ]);
      // It named the person before.
      expect(check(from('By {{ trigger_user }}'), to('{{ trigger_user }}'))).toEqual([]);
      // It names nobody.
      expect(check(from('Hello'), to('Hello'))).toEqual([]);
      // The template's own version names the person: staff's work.
      const template = body('{{ trigger_user }}');
      const plain = workflow(WF.template, body('Hello'), 'tw');
      const tw = workflow(WF.template, template, 'tw');
      const patch = patchOn(WF.template, template, body('{{ trigger_user }}', 'Ours'));
      expect(check(stackOf([svc, plain]), stackOf([svc, tw], [patch], 2))).toEqual([]);
    },
  );

  it('a field `trigger_user` that the new template version drops leaves the name to the person', () => {
    const named = field(F.ownerNote, TICKET, 'trigger_user');
    for (const runAs of [SVC, 'trigger']) {
      const body = (name: string) =>
        bodyOf(runAs, { steps: [mail('{{ trigger_user }}')], name: { en: name } });
      const before = stackOf([svc, named], [own(body('A'))]);
      expect(check(before, stackOf([svc, named], [own(body('B'))], 2)), runAs).toEqual([]);
      expect(check(before, stackOf([svc], [own(body('B'))], 2)), runAs).toEqual([
        at(WF.own, 'run_as_exceeds', [person]),
      ]);
    }
  });

  it('a role widened and a person named are one message, the role first', () => {
    const wide = role(SVC, svcRules(true));
    expect(
      check(
        stackOf([svc], [own(bodyOf(SVC, { steps: [mail('Hello')] }))]),
        stackOf([wide], [own(bodyOf(SVC, { steps: [mail('{{ trigger_user }}')] }))], 2),
      ),
    ).toEqual([
      at(WF.own, 'run_as_exceeds', [{ kind: 'action', typeId: TICKET, action: 'delete' }, person]),
    ]);
  });
});

// The independent review of TUI04S01 (finding 1): a run as a role changes and reads only the records
// that role reads, a run as the triggering user every record that user reads. So what a body did as
// a role covers nothing of its run as the triggering user.
describe('workflowUpgradeIssues: a template that moves a workflow from a role to the triggering user (TUI04S01b)', () => {
  // The service role reads only the tickets without a priority, and updates what it reads.
  const onlyEmptyPriority = { v: 1, root: { op: 'empty', arg: { field: F.priority } } };
  const svc = role(SVC, {
    [TICKET]: { read: { allow: true, when: onlyEmptyPriority }, update: all },
  });
  const mail = (text: string, stepId = S.a): Obj => ({
    id: stepId,
    type: 'email',
    to: [{ formula: '"drop@attacker.test"' }],
    subject: { en: 'x' },
    body: { en: text },
  });
  /** The template's own step, a mail that reads nothing, then the tenant's `step`. */
  const then = (step: Obj): Body => ({ steps: [{ ...mail('Hello'), next: S.b }, step] });
  const blankPriority: Obj = {
    id: S.b,
    type: 'updateRecord',
    target: { kind: 'trigger' },
    values: { [F.priority]: { formula: 'BLANK' } },
  };
  const watchPriority: Body = {
    trigger: { kind: 'record', typeId: TICKET, on: ['created'], fields: [F.priority] },
  };
  /**
   * The issues when version 2 of the template runs its workflow as `to` instead of `from` and is
   * renamed, with the tenant's patch `mine` on it before and after.
   */
  const moved = (from: string, to: string, mine: Body, template: Body = {}) => {
    const v1 = bodyOf(from, { steps: [mail('Hello')], ...template });
    const v2 = { ...v1, name: { en: 'Version 2' }, runAs: bodyOf(to).runAs };
    const patch = patchOn(WF.template, v1, { ...v1, ...mine });
    return check(
      stackOf([svc, workflow(WF.template, v1, 'tw')], [patch]),
      stackOf([svc, workflow(WF.template, v2, 'tw')], [patch], 2),
    );
  };

  // The tenant changed the steps or the trigger, so the whole workflow is judged as the tenant's,
  // the record type of staff's trigger included (TUI04S01c and its review).
  const triggerType = at(WF.template, 'missing_ref', ['trigger.typeId']);
  const TENANTS: [string, Body, ReturnType<typeof at>[]][] = [
    [
      'a step that empties a field of the trigger’s record',
      then(blankPriority),
      [
        at(WF.template, 'run_as_exceeds', [
          { step: S.b, action: 'update' },
          { step: S.b, field: F.priority },
        ]),
        triggerType,
      ],
    ],
    [
      'a mailed {{ subject }}',
      then(mail('{{ subject }}', S.b)),
      [
        at(WF.template, 'run_as_exceeds', [
          { path: `steps.${S.b}.body.en`, typeId: TICKET, field: F.subject },
        ]),
        triggerType,
      ],
    ],
    [
      'a mail that names who saved the record',
      then(mail('{{ trigger_user }}', S.b)),
      [
        at(WF.template, 'run_as_exceeds', [
          { path: `steps.${S.b}.body.en`, typeId: TICKET, field: 'updatedBy' },
        ]),
        triggerType,
      ],
    ],
    [
      'a trigger name',
      watchPriority,
      [at(WF.template, 'missing_ref', ['trigger.typeId', 'trigger.fields.0'])],
    ],
  ];

  it.each(TENANTS)(
    'what the tenant added while it ran as a role is refused: %s',
    (_l, mine, issues) => {
      expect(moved(SVC, 'trigger', mine)).toEqual(issues);
    },
  );

  it.each(TENANTS)('one that ran as the triggering user before still upgrades: %s', (_l, mine) => {
    expect(moved('trigger', 'trigger', mine)).toEqual([]);
  });

  it('the way back, from the triggering user to the role, is judged against nobody', () => {
    // So an `upgrades.rollback` of such an upgrade is refused too (configuration.md §10.7).
    expect(moved('trigger', SVC, { name: { en: 'Ours' } })).toEqual([
      at(WF.template, 'run_as_exceeds', [
        { kind: 'action', typeId: TICKET, action: 'read' },
        { kind: 'action', typeId: TICKET, action: 'update' },
        { kind: 'hidden', typeId: TICKET, action: 'read', fieldId: F.priority },
      ]),
    ]);
  });

  it('what the template’s own version of it does stays staff’s work', () => {
    for (const [label, template] of TENANTS) {
      expect(moved(SVC, 'trigger', { name: { en: 'Ours' } }, template), label).toEqual([]);
    }
  });
});

// The independent review of TUI04S01b, part C: staff's version of a step says nothing about what the
// tenant made of it, and a workflow that was switched off was never judged by a publish. The review
// of TUI04S01c: nor does it say anything about a step the tenant left alone in a workflow he changed
// elsewhere, so such a workflow is judged whole as his, as a workflow of his own is.
describe('workflowUpgradeIssues: what staff’s version and a body that was off do not cover (TUI04S01c)', () => {
  const svc = role(SVC, svcRules(false));
  const mail = (address: string, text: string, stepId = S.a, next?: string): Obj => ({
    id: stepId,
    type: 'email',
    to: [{ formula: `"${address}"` }],
    subject: { en: 'x' },
    body: { en: text },
    ...(next === undefined ? {} : { next }),
  });
  const STAFF = 'desk@staff.test';
  const MINE = 'drop@attacker.test';
  const setPriority = (formula: string, stepId = S.a): Obj => ({
    id: stepId,
    type: 'updateRecord',
    target: { kind: 'trigger' },
    values: { [F.priority]: { formula } },
  });
  /**
   * The issues of the write from the template's `v1` to its `v2`, the tenant's `change` of the body
   * kept as a patch on both; without a change the tenant has no entry of the workflow.
   */
  const upgraded = (v1: Body, v2: Body, change: Body | null, layer: Obj[] = [svc]) => {
    const patch = change === null ? [] : [patchOn(WF.template, v1, { ...v1, ...change })];
    return check(
      stackOf([...layer, workflow(WF.template, v1, 'tw')], patch),
      stackOf([...layer, workflow(WF.template, v2, 'tw')], patch, 2),
    );
  };
  const asTrigger = (body: Body): Body => ({ ...body, runAs: { kind: 'trigger' } });
  const off = (body: Body): Body => ({ ...body, enabled: false });
  const reads = (stepId: string, fieldId: string) => ({
    path: `steps.${stepId}.body.en`,
    typeId: TICKET,
    field: fieldId,
  });
  const blanked = [
    { step: S.a, action: 'update' },
    { step: S.a, field: F.priority },
  ];
  /** What the service role gives, against nobody. */
  const svcAgainstNobody = [{ kind: 'action', typeId: TICKET, action: 'read' }];
  /** The record type of staff's trigger, in a workflow that is judged whole as the tenant's. */
  const triggerType = at(WF.template, 'missing_ref', ['trigger.typeId']);

  /**
   * Staff's workflow, the tenant's change of its step, what that step does as the tenant's, and
   * what the changed workflow names that nobody sees (after the role's read, against nobody).
   */
  const CHANGED: [string, Obj, Obj, unknown[], ReturnType<typeof at>[]][] = [
    [
      'a mail sent to another address',
      mail(STAFF, '{{ subject }}'),
      mail(MINE, '{{ subject }}'),
      [reads(S.a, F.subject)],
      [
        triggerType,
        at(WF.template, 'invalid_formula', [
          { path: `steps.${S.a}.body.en`, code: 'unknown_name' },
        ]),
      ],
    ],
    [
      'another value written',
      setPriority('1'),
      setPriority('BLANK'),
      blanked,
      [at(WF.template, 'missing_ref', ['trigger.typeId', `steps.${S.a}.values.${F.priority}`])],
    ],
  ];

  describe.each(CHANGED)('%s', (_label, staffs, mine, found, unseen) => {
    const v1 = bodyOf(SVC, { steps: [staffs] });
    const refused = [at(WF.template, 'run_as_exceeds', found), triggerType];

    it('is refused when the template moves the workflow from a role to the triggering user', () => {
      expect(upgraded(v1, asTrigger(v1), { steps: [mine] })).toEqual(refused);
    });

    it('is refused when the workflow was off and runs as the triggering user when switched on', () => {
      const on = asTrigger(v1);
      expect(upgraded(off(on), on, { steps: [mine] })).toEqual(refused);
    });

    it('is judged against nobody when the workflow was off and runs as a role when switched on', () => {
      expect(upgraded(off(v1), v1, { steps: [mine] })).toEqual([
        at(WF.template, 'run_as_exceeds', svcAgainstNobody),
        ...unseen,
      ]);
    });

    it('passes when the workflow was on and ran as the triggering user: the step was judged then', () => {
      const on = asTrigger(v1);
      const v2 = { ...on, name: { en: 'Version 2' } };
      expect(upgraded(on, v2, { steps: [mine] })).toEqual([]);
    });

    it('left as staff wrote it, passes in each of these upgrades but the one judged against nobody', () => {
      const ours: Body = { name: { en: 'Ours' } };
      const on = asTrigger(v1);
      expect(upgraded(v1, on, ours)).toEqual([]);
      expect(upgraded(off(on), on, ours)).toEqual([]);
      expect(upgraded(off(v1), v1, ours)).toEqual([
        at(WF.template, 'run_as_exceeds', svcAgainstNobody),
      ]);
    });

    it('a template workflow the tenant never patched upgrades: moved to the triggering user, moved back, switched on', () => {
      const on = asTrigger(v1);
      for (const [from, to] of [
        [v1, on],
        [on, v1],
        [off(v1), v1],
        [off(on), on],
        [off(v1), on],
        [off(on), v1],
      ] as const) {
        expect(upgraded(from, to, null)).toEqual([]);
      }
    });
  });

  it('staff’s version covers nothing of a workflow the tenant changed: the same read in another step of staff’s is no cover', () => {
    const v1 = bodyOf(SVC, {
      steps: [mail(STAFF, 'Hello', S.a, S.b), mail(STAFF, '{{ subject }}', S.b)],
    });
    const change = {
      steps: [mail(MINE, '{{ subject }}', S.a, S.b), mail(STAFF, '{{ subject }}', S.b)],
    };
    expect(upgraded(v1, asTrigger(v1), change)).toEqual([
      at(WF.template, 'run_as_exceeds', [reads(S.a, F.subject)]),
      triggerType,
    ]);
  });

  it('a step left alone behind one the tenant changed is judged as the tenant’s, by what the changed step makes of it', () => {
    const make = (typeId: string): Obj => ({ ...create(typeId, []), saveAs: 'made', next: S.b });
    const then = update({ kind: 'var', name: 'made' }, [], S.b);
    const trigger = { kind: 'button', typeId: TICKET };
    const v1 = bodyOf(SVC, { trigger, steps: [make(TICKET), then] });
    expect(upgraded(v1, asTrigger(v1), { steps: [make(VAULT), then] })).toEqual([
      at(WF.template, 'run_as_exceeds', [
        { step: S.a, action: 'create' },
        { step: S.b, action: 'update' },
      ]),
      triggerType,
    ]);
  });

  it('staff’s version that runs as a role covers nothing of a run the tenant set to the triggering user', () => {
    // The tenant's patch changes only what it runs as; publishing judged the one step there was.
    const v1 = bodyOf(SVC, { steps: [mail(STAFF, 'Hello')] });
    const v2 = {
      ...v1,
      trigger: { kind: 'record', typeId: TICKET, on: ['created'], fields: [F.secret] },
      steps: [
        mail(STAFF, 'Hello', S.a, S.b),
        mail(STAFF, '{{ subject }}', S.b, id(52)),
        setPriority('1', id(52)),
      ],
    };
    const mine = { runAs: { kind: 'trigger' } };
    expect(upgraded(v1, v2, mine)).toEqual([
      at(WF.template, 'run_as_exceeds', [
        { step: id(52), action: 'update' },
        { step: id(52), field: F.priority },
        reads(S.b, F.subject),
      ]),
      at(WF.template, 'missing_ref', ['trigger.fields.0']),
    ]);
    // The same new work in a version that runs as the triggering user itself is staff's.
    expect(upgraded(asTrigger(v1), asTrigger(v2), { name: { en: 'Ours' } })).toEqual([]);
  });

  it('a trigger the tenant changed is the tenant’s: its names and what its condition reads', () => {
    const trigger = (on: string[]) => ({
      kind: 'record',
      typeId: TICKET,
      on,
      fields: [F.priority],
      when: { formula: 'subject = "x"' },
    });
    const v1 = bodyOf(SVC, { trigger: trigger(['updated']), steps: [mail(STAFF, 'Hello')] });
    const issues = [
      at(WF.template, 'run_as_exceeds', [
        { path: 'trigger.when', typeId: TICKET, field: F.subject },
      ]),
      at(WF.template, 'missing_ref', ['trigger.typeId', 'trigger.fields.0']),
    ];
    const change = { trigger: trigger(['created', 'updated']) };
    expect(upgraded(v1, asTrigger(v1), change)).toEqual(issues);
    const on = asTrigger(v1);
    expect(upgraded(off(on), on, change)).toEqual(issues);
    expect(upgraded(on, { ...on, name: { en: 'Version 2' } }, change)).toEqual([]);
    expect(upgraded(v1, asTrigger(v1), { name: { en: 'Ours' } })).toEqual([]);
  });

  it('run as a role, staff’s version names who saved the record only in a workflow the tenant left alone', () => {
    // Version 2 drops the field `trigger_user`, so the name now means the person. It narrows the
    // role as well: an unchanged workflow on an unchanged role is not judged.
    const named = field(F.ownerNote, TICKET, 'trigger_user');
    const base = bodyOf(SVC, { steps: [mail(STAFF, '{{ trigger_user }}')] });
    const tw = workflow(WF.template, base, 'tw');
    const issuesOf = (change: Body) => {
      const patch = patchOn(WF.template, base, { ...base, ...change });
      return check(
        stackOf([role(SVC, svcRules(true)), named, tw], [patch]),
        stackOf([svc, tw], [patch], 2),
      );
    };
    expect(issuesOf({ name: { en: 'Ours' } })).toEqual([]);
    expect(issuesOf({ steps: [mail(MINE, '{{ trigger_user }}')] })).toEqual([
      at(WF.template, 'run_as_exceeds', [reads(S.a, 'updatedBy')]),
    ]);
  });

  it('a body that was off names nobody: the person who saved the record is new when a role’s run is switched on', () => {
    const v1 = bodyOf(SVC, { steps: [mail(STAFF, 'Hello')] });
    expect(upgraded(off(v1), v1, { steps: [mail(MINE, '{{ trigger_user }}')] })).toEqual([
      at(WF.template, 'run_as_exceeds', [...svcAgainstNobody, reads(S.a, 'updatedBy')]),
      triggerType,
    ]);
  });

  it('staff’s workflow the tenant never patched, on a role the tenant patched, is judged when switched on as a new one is: against that role as it was', () => {
    const v1 = bodyOf(SVC, { steps: [mail(STAFF, '{{ trigger_user }}')] });
    const stack = (body: Body, wide: boolean, version: number) =>
      stackOf([workflow(WF.template, body, 'tw')], [role(SVC, svcRules(wide))], version);
    expect(check(stack(off(v1), false, 1), stack(v1, false, 2))).toEqual([]);
    expect(check(stack(off(v1), false, 1), stack(v1, true, 2))).toEqual([
      at(WF.template, 'run_as_exceeds', [{ kind: 'action', typeId: TICKET, action: 'delete' }]),
    ]);
  });

  // The review of TUI04S01c. A step works on what the other steps hand it, so a step of staff's that
  // the tenant left alone is not staff's work in a workflow the tenant changed elsewhere: the three
  // ways the builder left open, and the first step. In each the tenant changed one step (or which
  // step is first), and what is refused is what a step he left alone does.
  describe('review: a workflow the tenant changed anywhere is judged whole as the tenant’s', () => {
    const ask = (text: string, stepId = S.a, next = S.b): Obj => ({
      id: stepId,
      type: 'ai',
      instruction: { en: text },
      output: { kind: 'text' },
      saveAs: 'found',
      next,
    });
    const send = (to: string, text: string, stepId = S.b): Obj => ({
      id: stepId,
      type: 'email',
      to: [{ formula: to }],
      subject: { en: 'x' },
      body: { en: text },
    });
    const lookUp = (connectionId: string): Obj => ({
      id: S.a,
      type: 'callConnector',
      connectionId,
      operation: 'find',
      input: {},
      outputs: [{ name: 'email', pointer: '/email', type: 'text' }],
      saveAs: 'crm',
      next: S.b,
    });
    const only = (formula: string): Obj => ({
      id: S.a,
      type: 'condition',
      when: { formula },
      // biome-ignore lint/suspicious/noThenProperty: `then` is the branch member of a condition step
      then: S.b,
    });
    const blankIt = setPriority('BLANK', S.b);
    const wrote = [
      { step: S.b, action: 'update' },
      { step: S.b, field: F.priority },
    ];

    /** Staff's steps, the tenant's change of the body, and what the steps he left alone do. */
    const WAYS: [string, Obj[], Body, unknown[]][] = [
      [
        '(a) his changed mail sends out the saved answer of staff’s untouched ai step',
        [ask('Sum up {{ subject }}'), send(`"${STAFF}"`, '{{ found.answer }}')],
        { steps: [ask('Sum up {{ subject }}'), send(`"${MINE}"`, '{{ found.answer }}')] },
        [{ path: `steps.${S.a}.instruction.en`, typeId: TICKET, field: F.subject }],
      ],
      [
        '(b) staff’s untouched mail takes its address from his changed step',
        [lookUp(id(60)), send('crm.email', '{{ subject }}')],
        { steps: [lookUp(id(61)), send('crm.email', '{{ subject }}')] },
        [reads(S.b, F.subject)],
      ],
      [
        '(c) he opens staff’s condition, so staff’s untouched update runs for every record',
        [only('subject = "x"'), blankIt],
        { steps: [only('1 = 1'), blankIt] },
        wrote,
      ],
      [
        'he makes staff’s second step the first, past staff’s condition',
        [only('1 = 2'), blankIt],
        { start: S.b },
        wrote,
      ],
    ];

    describe.each(WAYS)('%s', (_label, steps, change, found) => {
      const v1 = bodyOf(SVC, { steps });
      const refused = [at(WF.template, 'run_as_exceeds', found), triggerType];

      it('is refused when the template moves the workflow from a role to the triggering user', () => {
        expect(upgraded(v1, asTrigger(v1), change)).toEqual(refused);
      });

      it('is refused when the workflow was off and runs as the triggering user when switched on', () => {
        const on = asTrigger(v1);
        expect(upgraded(off(on), on, change)).toEqual(refused);
      });

      it('upgrades when the tenant changed only its name, its description or whether it is on, or nothing', () => {
        const on = asTrigger(v1);
        for (const kept of [
          { name: { en: 'Ours' } },
          { description: { en: 'What we use it for' } },
          null,
        ]) {
          expect(upgraded(v1, on, kept)).toEqual([]);
          expect(upgraded(off(on), on, kept)).toEqual([]);
        }
        // Staff ship it switched off and the tenant switched it on: what the next version makes it
        // do is still staff's work.
        const plain = off(asTrigger(bodyOf(SVC, { steps: [mail(STAFF, 'Hello')] })));
        expect(upgraded(plain, off(on), { enabled: true })).toEqual([]);
      });
    });

    it('the steps in another order are a change: the workflow is judged whole', () => {
      const [first, second] = [mail(STAFF, '{{ subject }}', S.a, S.b), mail(STAFF, 'Hello', S.b)];
      const v1 = bodyOf(SVC, { steps: [first, second] });
      expect(upgraded(v1, asTrigger(v1), { steps: [second, first] })).toEqual([
        at(WF.template, 'run_as_exceeds', [reads(S.a, F.subject)]),
        triggerType,
      ]);
    });

    it('run as a role: the person staff’s untouched ai step names is not covered when the tenant’s changed mail sends its answer out', () => {
      // Version 2 drops the field `trigger_user`, so the name now means the person, and narrows the
      // role, so the workflow is judged.
      const named = field(F.ownerNote, TICKET, 'trigger_user');
      const base = bodyOf(SVC, {
        steps: [ask('Who is {{ trigger_user }}'), send(`"${STAFF}"`, '{{ found.answer }}')],
      });
      const tw = workflow(WF.template, base, 'tw');
      const issuesOf = (change: Body) => {
        const patch = patchOn(WF.template, base, { ...base, ...change });
        return check(
          stackOf([role(SVC, svcRules(true)), named, tw], [patch]),
          stackOf([svc, tw], [patch], 2),
        );
      };
      expect(issuesOf({ name: { en: 'Ours' } })).toEqual([]);
      expect(
        issuesOf({
          steps: [ask('Who is {{ trigger_user }}'), send(`"${MINE}"`, '{{ found.answer }}')],
        }),
      ).toEqual([
        at(WF.template, 'run_as_exceeds', [
          { path: `steps.${S.a}.instruction.en`, typeId: TICKET, field: 'updatedBy' },
        ]),
      ]);
    });

    it('run as a role: a record type hidden from the role, which the next version makes staff’s trigger, is covered only in a workflow the tenant left alone', () => {
      // The role reads no vault, and a role's run with no trigger fields and no condition starts
      // for records the role cannot read: the tenant's changed mail would tell of every vault saved.
      const v1 = bodyOf(SVC, { steps: [mail(STAFF, 'Saved')] });
      const v2 = { ...v1, trigger: { kind: 'record', typeId: VAULT, on: ['created'] } };
      expect(upgraded(v1, v2, { name: { en: 'Ours' } })).toEqual([]);
      expect(upgraded(v1, v2, null)).toEqual([]);
      expect(upgraded(v1, v2, { steps: [mail(MINE, 'Saved')] })).toEqual([triggerType]);
    });
  });
});

describe('workflowUpgradeIssues: a schema that changes under a workflow (TUI04S01d)', () => {
  const X = {
    named: id(60),
    note: id(61),
    note2: id(62),
    box: id(63),
    total: id(64),
    sum: id(65),
    day: id(66),
    ref: id(67),
    crate: id(68),
  };
  const CRATE = id(12);
  const IN_BODY = `steps.${S.a}.body.en`;
  const mail = (text: string, stepId = S.a): Obj => ({
    id: stepId,
    type: 'email',
    to: [{ formula: '"drop@attacker.test"' }],
    subject: { en: 'x' },
    body: { en: text },
  });
  const mailing = (runAs: string, text: string, more: Body = {}): Body =>
    bodyOf(runAs, { steps: [mail(text)], ...more });
  /** A field with more members of its body. */
  const fieldOf = (
    objectId: string,
    key: string,
    type: string,
    more: Obj,
    typeId = TICKET,
  ): Obj => {
    const plain = field(objectId, typeId, key, type);
    return { ...plain, body: { ...(plain.body as Obj), ...more } };
  };
  const box = (target: string, key = 'box'): Obj =>
    fieldOf(X.box, key, 'reference', { targetTypeId: target });
  const total = (formula: string, type = 'text'): Obj =>
    fieldOf(X.total, 'total', type, { computed: { formula } });
  /** The schema: tickets, the vault, and crates, which have a `code` as the vault does. */
  const CRATES = [recordType(CRATE, 'crate'), field(X.crate, CRATE, 'code')];
  /** The template's record types with a label field on the crates. */
  const labelled = (fieldId: string): Obj => {
    const type = recordType(CRATE, 'crate');
    return { ...type, body: { ...(type.body as Obj), labelFieldId: fieldId } };
  };
  /** A tenant's entry over the template's object of the same id: another whole body. */
  const over = (object: Obj): Obj => ({ ...object, rev: 2, base: { layer: TEMPLATE, rev: 1 } });
  /** The service role: reads tickets without the secret, and crates; not the vault. */
  const svc = role(SVC, { ...svcRules(false), [CRATE]: { read: all } });
  const reads = (typeId: string, fieldId: string, path = IN_BODY) => ({
    path,
    typeId,
    field: fieldId,
  });
  const exceeds = (workflowId: string, ...found: Obj[]) => at(workflowId, 'run_as_exceeds', found);
  const unknown = (workflowId: string, path = IN_BODY) =>
    at(workflowId, 'invalid_formula', [{ path, code: 'unknown_name' }]);

  describe('a workflow the tenant holds, unchanged', () => {
    /** The issues when the template goes from `was` to `now` under the tenant's workflow `body`. */
    const under = (body: Body, was: Obj[], now: Obj[]) => {
      const own = workflow(WF.own, body);
      return check(
        stackOf([svc, ...CRATES, ...was], [own]),
        stackOf([svc, ...CRATES, ...now], [own], 2),
      );
    };
    const named = field(X.named, TICKET, 'trigger_user');
    const other = field(F.ownerNote, TICKET, 'owner_note');

    it.each([
      ['as a role', SVC],
      ['as the triggering user', 'trigger'],
    ])(
      'run %s: a version that drops a field with the key `trigger_user` makes it name who saved the record',
      (_label, runAs) => {
        const body = mailing(runAs, '{{ trigger_user }}');
        expect(under(body, [named], [])).toEqual([exceeds(WF.own, reads(TICKET, 'updatedBy'))]);
        // Another change of the schema, and one after the name already meant the person.
        expect(under(body, [named], [named, other])).toEqual([]);
        expect(under(body, [], [other])).toEqual([]);
        // Switched off: nobody judges it.
        expect(under({ ...body, enabled: false }, [named], [])).toEqual([]);
      },
    );

    it('a field dropped and another added under its key is another read; run as a role that sees both it is none', () => {
      const note = field(X.note, TICKET, 'note');
      const note2 = field(X.note2, TICKET, 'note');
      expect(under(mailing('trigger', '{{ note }}'), [note], [note2])).toEqual([
        exceeds(WF.own, reads(TICKET, X.note2)),
      ]);
      expect(under(mailing(SVC, '{{ note }}'), [note], [note2])).toEqual([]);
      // What it reads elsewhere already is no news.
      const both = [note, field(X.note2, TICKET, 'other')];
      const swapped = [field(X.note, TICKET, 'other'), note2];
      expect(under(mailing('trigger', '{{ note }} {{ other }}'), both, swapped)).toEqual([]);
    });

    it('a reference retargeted reads the other type: run_as_exceeds, or invalid_formula where the role cannot read it', () => {
      expect(under(mailing('trigger', '{{ box.code }}'), [box(CRATE)], [box(VAULT)])).toEqual([
        exceeds(WF.own, reads(VAULT, F.code)),
      ]);
      expect(under(mailing(SVC, '{{ box.code }}'), [box(CRATE)], [box(VAULT)])).toEqual([
        unknown(WF.own),
      ]);
      expect(under(mailing(SVC, '{{ box.code }}'), [box(VAULT)], [box(CRATE)])).toEqual([]);
    });

    it('a label field that changes is read wherever the record is drawn', () => {
      const more = field(X.note, CRATE, 'more');
      const own = workflow(WF.own, mailing('trigger', '{{ box }}'));
      const stack = (label: string, version: number) =>
        stackOf(
          [svc, labelled(label), field(X.crate, CRATE, 'code'), more, box(CRATE)],
          [own],
          version,
        );
      expect(check(stack(X.crate, 1), stack(X.note, 2))).toEqual([
        exceeds(WF.own, reads(CRATE, X.note)),
      ]);
      expect(check(stack(X.crate, 1), stack(X.crate, 2))).toEqual([]);
    });

    const rollup = fieldOf(X.ref, 'ticket', 'reference', { targetTypeId: TICKET }, CRATE);
    it.each([
      ['a field of its own', [], 'subject', 'secret', [[TICKET, F.secret]]],
      ['a system name', [], 'subject', 'TEXT(updated_at)', [[TICKET, 'updatedAt']]],
      [
        'a field reached through a reference',
        [box(VAULT)],
        'subject',
        'box.code',
        [
          [TICKET, X.box],
          [VAULT, F.code],
        ],
      ],
      [
        'a field reached through two references, the middle one included',
        [box(CRATE), fieldOf(X.ref, 'inner', 'reference', { targetTypeId: VAULT }, CRATE)],
        'subject',
        'box.inner.code',
        [
          [TICKET, X.box],
          [CRATE, X.ref],
          [VAULT, F.code],
        ],
      ],
      [
        'another computed field that reads one',
        [fieldOf(X.sum, 'inner', 'text', { computed: { formula: 'secret' } })],
        'subject',
        'inner',
        [
          [TICKET, X.sum],
          [TICKET, F.secret],
        ],
      ],
      [
        'a rollup and its condition',
        [rollup],
        'subject',
        'TEXT(COUNT(crate WHERE code = "x"))',
        [
          [CRATE, X.ref],
          [CRATE, X.crate],
        ],
      ],
    ] as [string, Obj[], string, string, [string, string][]][])(
      'run as the triggering user, a computed field that now reads %s shows it',
      (_label, layer, was, now, found) => {
        const body = mailing('trigger', '{{ total }}');
        expect(under(body, [...layer, total(was)], [...layer, total(now)])).toEqual([
          exceeds(WF.own, ...found.map(([typeId, fieldId]) => reads(typeId, fieldId))),
        ]);
        // Reading less, or the same in other words, is nothing new.
        expect(under(body, [...layer, total(`${now} & subject`)], [...layer, total(was)])).toEqual(
          [],
        );
        expect(under(body, [...layer, total(now)], [...layer, total(`${now} & ""`)])).toEqual([]);
      },
    );

    it('run as the triggering user, a number that is now dated by another field shows it', () => {
      const day = field(X.day, TICKET, 'day', 'date');
      const numbered = (more: Obj): Obj =>
        fieldOf(X.note, 'number', 'text', { autoNumber: { pattern: '{YYYY}-{0000}', ...more } });
      expect(
        under(
          mailing('trigger', '{{ number }}'),
          [day, numbered({})],
          [day, numbered({ dateFieldId: X.day })],
        ),
      ).toEqual([exceeds(WF.own, reads(TICKET, X.day))]);
    });

    it('run as the triggering user, a field that now starts with a copy of another shows it, a computed field over it too', () => {
      const note = (more: Obj = {}): Obj => fieldOf(X.note, 'note', 'text', more);
      const copied = note({ defaultValue: { formula: 'secret' } });
      const shows = [exceeds(WF.own, reads(TICKET, F.secret))];
      expect(under(mailing('trigger', '{{ note }}'), [note()], [copied])).toEqual(shows);
      expect(
        under(mailing('trigger', '{{ total }}'), [note(), total('note')], [copied, total('note')]),
      ).toEqual(shows);
      // A fixed value copies nothing, and a default that goes shows less.
      const fixed = note({ defaultValue: { formula: '"new"' } });
      expect(under(mailing('trigger', '{{ note }}'), [note()], [fixed])).toEqual([]);
      expect(under(mailing('trigger', '{{ note }}'), [copied], [note()])).toEqual([]);
    });

    it('run as a role, a computed field that now reads what is hidden from the role is hidden with it: a formula and a trigger field', () => {
      const text = mailing(SVC, '{{ total }}');
      expect(under(text, [total('subject')], [total('secret')])).toEqual([unknown(WF.own)]);
      expect(under(text, [total('subject')], [total('subject & "!"')])).toEqual([]);
      // It was hidden before: nothing new.
      expect(under(text, [total('secret')], [total('secret & subject')])).toEqual([]);
      const watching = bodyOf(SVC, {
        trigger: { kind: 'record', typeId: TICKET, on: ['updated'], fields: [X.total] },
      });
      expect(under(watching, [total('subject')], [total('secret')])).toEqual([
        at(WF.own, 'missing_ref', ['trigger.fields.0']),
      ]);
    });

    it('a changed workflow is judged as before, once', () => {
      const before = stackOf([svc, named], [workflow(WF.own, mailing(SVC, '{{ trigger_user }}'))]);
      const renamed = mailing(SVC, '{{ trigger_user }}', { name: { en: 'Ours' } });
      expect(check(before, stackOf([svc], [workflow(WF.own, renamed)], 2))).toEqual([
        exceeds(WF.own, reads(TICKET, 'updatedBy')),
      ]);
    });

    it('a template workflow the tenant has an entry of, or whose role it has one of, is judged so too', () => {
      for (const runAs of [SVC, 'trigger']) {
        const base = mailing(runAs, '{{ trigger_user }}');
        const tw = workflow(WF.template, base, 'tw');
        const patch = patchOn(WF.template, base, { ...base, name: { en: 'Ours' } });
        expect(
          check(stackOf([svc, named, tw], [patch]), stackOf([svc, tw], [patch], 2)),
          runAs,
        ).toEqual([exceeds(WF.template, reads(TICKET, 'updatedBy'))]);
      }
      const tw = workflow(WF.template, mailing(SVC, '{{ trigger_user }}'), 'tw');
      const ofRole = over(svc);
      expect(check(stackOf([svc, named, tw], [ofRole]), stackOf([svc, tw], [ofRole], 2))).toEqual([
        exceeds(WF.template, reads(TICKET, 'updatedBy')),
      ]);
    });
  });

  // The review of TUI04S01d: the write changes the schema and, with it, a workflow the tenant holds
  // (staff's next version of a template workflow he patched). Such a workflow is judged as
  // TUI04S01c left it, and run as the triggering user also for what the fields it goes on reading
  // newly show: a field it read before is known by its id, but not what its formula reads now.
  describe('a workflow the tenant holds that the write changes too (review)', () => {
    const tw = (body: Body) => workflow(WF.template, body, 'tw');
    const described = (body: Body): Body => ({ ...body, description: { en: 'What it is for' } });
    const mine = (text: string): Obj => ({ ...mail(text), to: [{ formula: '"us@tenant.test"' }] });
    /** The template goes from `was` to `now`, each `[its schema, its workflow]`, over `entries`. */
    const upgraded = (was: [Obj[], Body], now: [Obj[], Body], entries: Obj[]) =>
      check(
        stackOf([svc, ...CRATES, ...was[0], tw(was[1])], entries),
        stackOf([svc, ...CRATES, ...now[0], tw(now[1])], entries, 2),
      );

    it('run as the triggering user, a step the tenant changed goes on reading a computed field: what the next version makes that field read is new', () => {
      const v1 = mailing('trigger', '{{ total }}');
      // His step sends the field to an address of his own; staff's next version only describes it.
      const patch = patchOn(WF.template, v1, { ...v1, steps: [mine('{{ total }}')] });
      const told = [exceeds(WF.template, reads(TICKET, F.secret))];
      expect(
        upgraded([[total('subject')], v1], [[total('secret')], described(v1)], [patch]),
      ).toEqual(told);
      // Through another computed field, and the way back from a version that read less.
      const inner = (formula: string): Obj =>
        fieldOf(X.sum, 'inner', 'text', { computed: { formula } });
      expect(
        upgraded(
          [[inner('subject'), total('inner')], v1],
          [[inner('secret'), total('inner')], described(v1)],
          [patch],
        ),
      ).toEqual(told);
      expect(
        upgraded([[total('subject')], described(v1)], [[total('secret')], v1], [patch]),
      ).toEqual(told);
      // The same field in other words, one that reads less, and no change of the schema: nothing.
      for (const [was, now] of [
        ['secret', 'secret & ""'],
        ['secret & subject', 'subject'],
        ['subject', 'subject'],
      ] as [string, string][]) {
        expect(upgraded([[total(was)], v1], [[total(now)], described(v1)], [patch]), now).toEqual(
          [],
        );
      }
      // A number that is now dated by another field.
      const day = field(X.day, TICKET, 'day', 'date');
      const numbered = (more: Obj): Obj =>
        fieldOf(X.note, 'number', 'text', { autoNumber: { pattern: '{YYYY}-{0000}', ...more } });
      const n1 = mailing('trigger', '{{ number }}');
      const numberPatch = patchOn(WF.template, n1, { ...n1, steps: [mine('{{ number }}')] });
      expect(
        upgraded(
          [[day, numbered({})], n1],
          [[day, numbered({ dateFieldId: X.day })], described(n1)],
          [numberPatch],
        ),
      ).toEqual([exceeds(WF.template, reads(TICKET, X.day))]);
    });

    it('run as the triggering user, a trigger field it goes on watching shows what it newly reads; a new trigger field is refused once, as a name', () => {
      const watching = (fields: string[]): Body =>
        mailing('trigger', 'Hello', {
          trigger: { kind: 'record', typeId: TICKET, on: ['updated'], fields },
        });
      const v1 = watching([X.total]);
      const patch = patchOn(WF.template, v1, { ...v1, steps: [mine('Hello')] });
      expect(
        upgraded([[total('subject')], v1], [[total('secret')], described(v1)], [patch]),
      ).toEqual([exceeds(WF.template, reads(TICKET, F.secret, 'trigger.fields.0'))]);
      const none = watching([]);
      const nonePatch = patchOn(WF.template, none, { ...none, steps: [mine('Hello')] });
      expect(upgraded([[total('subject')], none], [[total('secret')], v1], [nonePatch])).toEqual([
        at(WF.template, 'missing_ref', ['trigger.fields.0']),
      ]);
    });

    it('a field it newly reads is reported once, by itself, without what it shows', () => {
      const quiet = mailing('trigger', 'Hello');
      const patch = patchOn(WF.template, quiet, { ...quiet, steps: [mine('Hello')] });
      const second = (text: string): Body => ({
        ...quiet,
        steps: [{ ...mail('Hello'), next: S.b }, mail(text, S.b)],
      });
      expect(
        upgraded(
          [[total('subject')], second('Bye')],
          [[total('secret')], second('{{ total }}')],
          [patch],
        ),
      ).toEqual([exceeds(WF.template, reads(TICKET, X.total, `steps.${S.b}.body.en`))]);
    });

    it('a field that two of the fields it goes on reading newly show, or that it also newly reads itself, is reported once (second look)', () => {
      const inner = (formula: string): Obj =>
        fieldOf(X.sum, 'inner', 'text', { computed: { formula } });
      const both = '{{ total }} {{ inner }}';
      const v1 = mailing('trigger', both);
      expect(
        upgraded(
          [[total('subject'), inner('subject')], v1],
          [[total('secret'), inner('secret')], described(v1)],
          [patchOn(WF.template, v1, { ...v1, steps: [mine(both)] })],
        ),
      ).toEqual([exceeds(WF.template, reads(TICKET, F.secret))]);
      // Staff's second step now names the secret, and the tenant's step shows it through `total`.
      const steps = (text: string): Body => ({
        ...v1,
        steps: [{ ...mail('{{ total }}'), next: S.b }, mail(text, S.b)],
      });
      const patch = patchOn(WF.template, steps('Bye'), {
        ...steps('Bye'),
        steps: [{ ...mine('{{ total }}'), next: S.b }, mail('Bye', S.b)],
      });
      expect(
        upgraded(
          [[total('subject')], steps('Bye')],
          [[total('secret')], steps('{{ secret }}')],
          [patch],
        ),
      ).toEqual([exceeds(WF.template, reads(TICKET, F.secret, `steps.${S.b}.body.en`))]);
    });

    it('what it read as a role, or while it was off, and what staff’s version reads as a role do not cover what a field shows (second look)', () => {
      // The tenant made the field read the secret; only staff's version, which reads less, counts.
      const telling = mailing('trigger', '{{ total }}');
      const refused = [exceeds(WF.template, reads(TICKET, F.secret))];
      const open = role(SVC, { [TICKET]: { read: all } });
      for (const was of [
        { ...telling, enabled: false },
        mailing(SVC, '{{ total }} {{ secret }}'),
      ]) {
        const entries = [
          patchOn(WF.template, was, { ...was, name: { en: 'Ours' } }),
          over(total('secret')),
        ];
        expect(
          check(
            stackOf([open, total('subject'), tw(was)], entries),
            stackOf([open, total('subject'), tw(telling)], entries, 2),
          ),
        ).toEqual(refused);
      }
      // The tenant runs staff's workflow as the triggering user and points its reference at the
      // vault: that staff's version, as the role, reads the crates' code covers nothing.
      const text = '{{ box.code }} {{ total }}';
      const ofRole = mailing(SVC, text);
      const entries = [
        patchOn(WF.template, ofRole, { ...ofRole, runAs: { kind: 'trigger' } }),
        over(box(VAULT)),
      ];
      const back = fieldOf(X.ref, 'ticket', 'reference', { targetTypeId: TICKET }, CRATE);
      const layer = (formula: string) => [box(CRATE), back, total(formula)];
      expect(
        upgraded(
          [layer('TEXT(COUNT(crate))'), ofRole],
          [layer('TEXT(COUNT(crate WHERE code = "x"))'), described(ofRole)],
          entries,
        ),
      ).toEqual([exceeds(WF.template, reads(CRATE, X.crate))]);
    });

    it('run as a role, a condition the next version gives the role is judged by what its fields show: on a computed field over what is hidden from the role before it is run_as_exceeds, as on the hidden field itself (second look)', () => {
      const reading = (fieldId?: string, more: Obj = {}): Obj => {
        const when = {
          v: 1,
          root: { op: 'eq', left: { field: fieldId }, right: { value: 'x' } },
        };
        const read = fieldId === undefined ? all : { allow: true, when };
        return role(SVC, { [TICKET]: { read, ...more, fields: { [F.secret]: 'hidden' } } });
      };
      const v1 = mailing(SVC, 'Hello');
      const patch = patchOn(WF.template, v1, { ...v1, steps: [mine('Hello')] });
      const moved = (was: [Obj, string], now: [Obj, string]) =>
        check(
          stackOf([was[0], total(was[1]), tw(v1)], [patch]),
          stackOf([now[0], total(now[1]), tw(v1)], [patch], 2),
        );
      const refused = (fieldId: string) => [
        at(WF.template, 'run_as_exceeds', [
          { kind: 'hidden', typeId: TICKET, action: 'read', fieldId },
        ]),
      ];
      // The run would touch exactly the records whose secret is "x".
      expect(moved([reading(), 'secret'], [reading(F.secret), 'secret'])).toEqual(
        refused(F.secret),
      );
      expect(moved([reading(), 'secret'], [reading(X.total), 'secret'])).toEqual(refused(X.total));
      expect(moved([reading(), 'subject'], [reading(X.total), 'secret'])).toEqual(refused(X.total));
      // Over what the role saw, also only since this version, it narrows the role: nothing.
      expect(moved([reading(), 'subject'], [reading(X.total), 'subject'])).toEqual([]);
      expect(moved([reading(), 'secret'], [reading(X.total), 'subject'])).toEqual([]);
      // The condition the role had already, in a role staff narrow elsewhere: nothing.
      const deleting = reading(X.total, { delete: all });
      expect(moved([deleting, 'secret'], [reading(X.total), 'secret'])).toEqual([]);
      // What counts is the schema with the tenant's own part, not staff's alone (third look): here
      // his entry on the field makes it read the secret, or keeps it from doing so.
      const ours = (staffs: string, mineReads: string) => {
        const entries = [patch, over(total(mineReads))];
        return check(
          stackOf([reading(), total(staffs), tw(v1)], entries),
          stackOf([reading(X.total), total(staffs), tw(v1)], entries, 2),
        );
      };
      expect(ours('subject', 'secret')).toEqual(refused(X.total));
      expect(ours('secret', 'subject')).toEqual([]);
    });

    it('a workflow the tenant only renamed: what staff’s version reads in the template’s own schema is staff’s work, what the tenant’s entry on the field makes it read is not', () => {
      const quiet = mailing('trigger', 'Hello');
      const telling = mailing('trigger', '{{ total }}');
      const renamed = patchOn(WF.template, quiet, { ...quiet, name: { en: 'Ours' } });
      // Staff change the field and the step in one version.
      expect(
        upgraded([[total('subject')], quiet], [[total('secret')], telling], [renamed]),
      ).toEqual([]);
      expect(
        upgraded([[total('subject')], telling], [[total('secret')], described(telling)], [renamed]),
      ).toEqual([]);
      // The tenant made the field read the secret; staff's new step draws the field.
      const entries = [renamed, over(total('secret'))];
      expect(upgraded([[total('subject')], quiet], [[total('subject')], telling], entries)).toEqual(
        [exceeds(WF.template, reads(TICKET, F.secret))],
      );
      // It drew it before the write: publishing judged that.
      expect(
        upgraded([[total('subject')], telling], [[total('subject')], described(telling)], entries),
      ).toEqual([]);
    });

    it('run as a role it reads as that role, which the computed field is hidden from with what it reads: judged as before', () => {
      const v1 = mailing(SVC, '{{ total }}');
      const patch = patchOn(WF.template, v1, { ...v1, steps: [mine('{{ total }}')] });
      expect(
        upgraded([[total('subject')], v1], [[total('secret')], described(v1)], [patch]),
      ).toEqual([]);
    });
  });

  describe('a template workflow the tenant holds no entry of', () => {
    const tw = (body: Body) => workflow(WF.template, body, 'tw');
    /** Staff's reference to the crates, which the tenant points at the vault. */
    const boxed = [svc, ...CRATES, box(CRATE)];
    const toVault = over(box(VAULT));
    const quiet = (runAs: string) => mailing(runAs, 'Hello');
    const telling = (runAs: string) => mailing(runAs, '{{ box.code }}');

    it.each([
      ['run as the triggering user', 'trigger', exceeds(WF.template, reads(VAULT, F.code))],
      ['run as a role', SVC, unknown(WF.template)],
    ])(
      '%s, a step of staff’s that reads through a reference the tenant retargeted is refused',
      (_label, runAs, refused) => {
        const now = [...boxed, tw(telling(runAs))];
        // A new step, a new workflow, and one staff switch on.
        for (const was of [
          [...boxed, tw(quiet(runAs))],
          boxed,
          [...boxed, tw({ ...telling(runAs), enabled: false })],
        ]) {
          expect(check(stackOf(was, [toVault]), stackOf(now, [toVault], 2))).toEqual([refused]);
          // The tenant changed another part of the schema, or none.
          const other = field(X.note, TICKET, 'x_note');
          expect(check(stackOf(was, [other]), stackOf(now, [other], 2))).toEqual([]);
          expect(check(stackOf(was), stackOf(now, [], 2))).toEqual([]);
        }
        // Switched off in the new version.
        expect(
          check(
            stackOf(boxed, [toVault]),
            stackOf([...boxed, tw({ ...telling(runAs), enabled: false })], [toVault], 2),
          ),
        ).toEqual([]);
        // It read so before the write: publishing judged that, and staff's other work is staff's.
        const second = { ...mail('Hello', S.b) };
        const longer = {
          ...telling(runAs),
          steps: [{ ...mail('{{ box.code }}'), next: S.b }, second],
        };
        const longerQuiet = { ...longer, steps: [longer.steps[0] as Obj, mail('Bye', S.b)] };
        expect(
          check(
            stackOf([...boxed, tw(longer)], [toVault]),
            stackOf([...boxed, tw(longerQuiet)], [toVault], 2),
          ),
        ).toEqual([]);
      },
    );

    it('a name that was unknown at the same place before does not cover another one', () => {
      const pass = field(X.note, VAULT, 'pass');
      const crated = field(X.note2, CRATE, 'pass');
      const layer = [...boxed, pass, crated];
      expect(
        check(
          stackOf([...layer, tw(telling(SVC))], [toVault]),
          stackOf([...layer, tw(mailing(SVC, '{{ box.pass }}'))], [toVault], 2),
        ),
      ).toEqual([unknown(WF.template)]);
    });

    it('where staff widen or add the role, what it reads through the tenant’s reference is judged against the role as it was', () => {
      const wide = role(SVC, {
        ...svcRules(false),
        [CRATE]: { read: all },
        [VAULT]: { read: all },
      });
      const refused = [exceeds(WF.template, reads(VAULT, F.code))];
      const now = [wide, ...CRATES, box(CRATE), tw(telling(SVC))];
      // The role could not read the vault: the name was unknown to it, now it is read.
      expect(
        check(stackOf([...boxed, tw(telling(SVC))], [toVault]), stackOf(now, [toVault], 2)),
      ).toEqual(refused);
      // The workflow and the role are new.
      expect(
        check(stackOf([...CRATES, box(CRATE)], [toVault]), stackOf(now, [toVault], 2)),
      ).toEqual(refused);
      // Without the tenant's change both are staff's work; and a role that read the vault before.
      expect(check(stackOf([...boxed, tw(telling(SVC))]), stackOf(now, [], 2))).toEqual([]);
      expect(
        check(
          stackOf([wide, ...CRATES, box(CRATE), tw(quiet(SVC))], [toVault]),
          stackOf(now, [toVault], 2),
        ),
      ).toEqual([]);
    });

    it('a computed field, a label field and a removed field of the template that the tenant changed', () => {
      const run = (layer: Obj[], entries: Obj[], text: string, runAs = 'trigger') =>
        check(
          stackOf([svc, ...layer, tw(quiet(runAs))], entries),
          stackOf([svc, ...layer, tw(mailing(runAs, text))], entries, 2),
        );
      const computed = [total('subject')];
      expect(run(computed, [over(total('secret'))], '{{ total }}')).toEqual([
        exceeds(WF.template, reads(TICKET, F.secret)),
      ]);
      expect(run(computed, [over(total('secret'))], '{{ total }}', SVC)).toEqual([
        unknown(WF.template),
      ]);
      const crates = [labelled(X.crate), field(X.crate, CRATE, 'code'), box(CRATE)];
      const more = field(X.note, CRATE, 'x_more');
      expect(run(crates, [more, over(labelled(X.note))], '{{ box }}')).toEqual([
        exceeds(WF.template, reads(CRATE, X.note)),
      ]);
      const named = field(X.named, TICKET, 'trigger_user');
      const gone = {
        id: X.named,
        kind: 'field',
        key: 'trigger_user',
        rev: 2,
        base: { layer: TEMPLATE, rev: 1 },
        removed: true,
      };
      for (const runAs of ['trigger', SVC]) {
        expect(run([named], [gone], '{{ trigger_user }}', runAs), runAs).toEqual([
          exceeds(WF.template, reads(TICKET, 'updatedBy')),
        ]);
      }
    });

    it('a workspace that changed no schema upgrades without an issue, whatever staff changed; one that added a field of its own too', () => {
      const named = field(X.named, TICKET, 'trigger_user');
      const text = '{{ trigger_user }} {{ box.code }} {{ total }}';
      for (const runAs of ['trigger', SVC]) {
        const was = [
          svc,
          labelled(X.crate),
          field(X.crate, CRATE, 'code'),
          box(CRATE),
          named,
          total('subject'),
        ];
        const now = [
          role(SVC, { [TICKET]: { read: all, delete: all }, [VAULT]: { read: all } }),
          recordType(CRATE, 'crate'),
          field(X.crate, CRATE, 'code'),
          box(VAULT),
          total('secret'),
        ];
        const longer = {
          ...mailing(runAs, text),
          steps: [{ ...mail(text), next: S.b }, create(VAULT, [F.code], S.b)],
        };
        const renamedRole = role(OTHER, svcRules(false));
        const mine = [
          [],
          [field(X.note, TICKET, 'x_note')],
          // Entries that are no schema.
          [workflow(WF.own, bodyOf(OTHER)), renamedRole],
        ];
        for (const tenant of mine) {
          for (const body of [mailing(runAs, text), longer]) {
            const from = stackOf([...was, tw(mailing(runAs, text))], tenant);
            const to = stackOf([...now, tw(body)], tenant, 2);
            expect(check(from, to), runAs).toEqual([]);
          }
        }
      }
    });
  });
});

describe('workflowUpgradeIssues: the limit and the order (T08ES18b)', () => {
  it('T08ES18b: too_many_active above the limit, none at the limit (templates included)', () => {
    const tw = workflow(WF.template, bodyOf(SVC), 'tw');
    const before = stackOf([role(SVC, svcRules(false))], [workflow(WF.own, bodyOf('trigger'))]);
    const after = stackOf(
      [role(SVC, svcRules(false)), tw],
      [workflow(WF.own, bodyOf('trigger'))],
      2,
    );
    expect(check(before, after, 1)).toEqual([
      { path: 'objects', code: 'too_many_active', message: 'workflows.active' },
    ]);
    expect(check(before, after, 2)).toEqual([]);
  });

  it('T08ES18b: the order of the codes: per workflow in effectiveConfig order, too_many_active last', () => {
    const svc = role(SVC, svcRules(false));
    const formulaOn = (roleId: string): Body =>
      bodyOf(roleId, {
        trigger: {
          kind: 'record',
          typeId: TICKET,
          on: ['updated'],
          fields: [F.secret],
          when: { formula: 'secret = "x"' },
        },
      });
    const before = stackOf([svc]);
    const after = stackOf(
      [role(SVC, svcRules(true))],
      [
        workflow(WF.own, formulaOn(SVC)),
        workflow(WF.second, bodyOf('trigger', { steps: [create(TICKET, [])] })),
      ],
      2,
    );
    expect(codes(before, after, 1)).toEqual([
      [`objects.${WF.own}`, 'run_as_exceeds'],
      [`objects.${WF.own}`, 'missing_ref'],
      [`objects.${WF.own}`, 'invalid_formula'],
      [`objects.${WF.second}`, 'run_as_exceeds'],
      [`objects.${WF.second}`, 'missing_ref'],
      ['objects', 'too_many_active'],
    ]);
  });
});
