// The formula and tree checks of a workflow in the draft (T08CS04; docs/design/part-08.md 2.20,
// 2.21, 2.24, 2.26, 4.3): `stackIssues` reports the codes of a broken workflow at its object, the
// checker names what the trigger and the steps above give, an expected type is met or is
// `result_type`, a hidden field is no name, the purpose rules are `planFormula`'s, and the cache
// plans a body once per schema, body and hidden set.
import { PURPOSE_RULES } from '@erp/records/formula/server';
import type { Step, Trigger } from '@erp/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  type ConfigObject,
  type ConfigStack,
  checkerFor,
  effectiveConfig,
  resetWorkflowCheckCache,
  stackIssues,
  toSchemaView,
  WORKFLOW_CHECK_CACHE_MAX,
  WORKFLOW_PURPOSE_RULES,
  type WorkflowBody,
  workflowCheckCounters,
  workflowFormulaIssues,
  workflowFormulaReads,
  workflowPersonReads,
} from '../src/index.ts';

const id = (n: number): string => `0190f10c-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(9000);
const TICKET = id(1);
const COMPANY = id(2);
const F = {
  subject: id(11),
  priority: id(12),
  due: id(13),
  closedAt: id(14),
  assignee: id(15),
  customer: id(16),
  secret: id(17),
  name: id(21),
  revenue: id(22),
};
const ROLE = id(31);
const CONNECTION = id(41);
const WORKFLOW = id(101);
const OTHER_WORKFLOW = id(102);
const STEP = (n: number) => id(200 + n);

const recordType = (objectId: string, key: string): ConfigObject => ({
  id: objectId,
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: { en: key }, pluralName: { en: `${key}s` }, storage: 'json' },
});
const field = (
  objectId: string,
  typeId: string,
  key: string,
  type: string,
  more: Record<string, unknown> = {},
): ConfigObject =>
  ({
    id: objectId,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId, type, name: { en: key }, order: 1, ...more },
  }) as ConfigObject;
const role: ConfigObject = {
  id: ROLE,
  kind: 'role',
  key: 'agent',
  rev: 1,
  body: { name: { en: 'Agent' }, grants: { customize: true }, rules: {} },
};
const LIVE: ConfigObject[] = [
  recordType(TICKET, 'ticket'),
  recordType(COMPANY, 'company'),
  field(F.subject, TICKET, 'subject', 'text'),
  field(F.priority, TICKET, 'priority', 'number'),
  field(F.due, TICKET, 'due', 'date'),
  field(F.closedAt, TICKET, 'closed_at', 'dateTime'),
  field(F.assignee, TICKET, 'assignee', 'user'),
  field(F.customer, TICKET, 'customer', 'reference', { targetTypeId: COMPANY }),
  field(F.secret, TICKET, 'secret', 'text'),
  field(F.name, COMPANY, 'name', 'text'),
  field(F.revenue, COMPANY, 'revenue', 'number'),
  role,
];

const workflow = (objectId: string, body: WorkflowBody): ConfigObject => ({
  id: objectId,
  kind: 'workflow',
  key: `x_w${objectId.slice(-3)}`,
  rev: 1,
  body,
});
const stackOf = (...tenant: ConfigObject[]): ConfigStack => ({
  layers: [{ templateId: TEMPLATE, version: 1, doc: { schemaVersion: 2, objects: LIVE } }],
  doc: { schemaVersion: 2, objects: tenant },
});
const SCHEMA = toSchemaView(effectiveConfig(stackOf()));

const RECORD: Trigger = { kind: 'record', typeId: TICKET, on: ['created'] };
const UPDATED: Trigger = { kind: 'record', typeId: TICKET, on: ['updated'] };
const notify = (n: number, more: Partial<Step> = {}): Step =>
  ({
    id: STEP(n),
    type: 'notify',
    to: { roles: [ROLE] },
    title: { en: '{record}' },
    ...more,
  }) as Step;
/** A step whose one input is the formula under test (purpose `value`, no expected type). */
const probe = (n: number, formula: string, more: Partial<Step> = {}): Step =>
  ({
    id: STEP(n),
    type: 'callConnector',
    connectionId: CONNECTION,
    operation: 'send',
    input: { v: { formula } },
    ...more,
  }) as Step;
const bodyOf = (
  trigger: Trigger,
  steps: Step[],
  over: Partial<WorkflowBody> = {},
): WorkflowBody => ({
  name: { en: 'Test' },
  enabled: true,
  trigger,
  runAs:
    trigger.kind === 'schedule' || trigger.kind === 'webhook'
      ? { kind: 'role', roleId: ROLE }
      : { kind: 'trigger' },
  ...(steps.length > 0 ? { start: (steps[0] as Step).id } : {}),
  steps,
  ...over,
});
const codesAt = (stack: ConfigStack, objectId = WORKFLOW) =>
  stackIssues(stack)
    .filter((i) => i.path === `objects.${objectId}`)
    .map((i) => i.code);
/** The codes of the formula issues of a body (the tree's included). */
const codes = (body: WorkflowBody, opts = {}) =>
  workflowFormulaIssues(SCHEMA, body, opts).map((i) => `${i.path} ${i.code}`);
/** The issue codes of one probe formula at the end of `steps` under `trigger`. */
const probeCodes = (trigger: Trigger, formula: string, above: Step[] = [], opts = {}) => {
  const last = probe(99, formula);
  const chain = [...above, last].map((s, i, all) =>
    i < all.length - 1 && !('next' in s) ? ({ ...s, next: (all[i + 1] as Step).id } as Step) : s,
  );
  return workflowFormulaIssues(SCHEMA, bodyOf(trigger, chain), opts)
    .filter((i) => i.path === `steps.${STEP(99)}.input.v`)
    .map((i) => i.code);
};

beforeEach(() => resetWorkflowCheckCache());

describe('stackIssues of a live workflow (configuration.md §4.2, design 4.3)', () => {
  it('a sound workflow has no issue', () => {
    const body = bodyOf(UPDATED, [notify(1)], {
      trigger: { ...UPDATED, when: { formula: 'priority >= 3' } },
    });
    expect(stackIssues(stackOf(workflow(WORKFLOW, body)))).toEqual([]);
  });

  it.each([
    [
      'a formula issue of the trigger condition',
      bodyOf({ ...RECORD, when: { formula: 'nosuch > 1' } }, [notify(1)]),
    ],
    ['a formula issue of a step', bodyOf(RECORD, [probe(1, 'subject +')])],
    [
      "a template's placeholder that fails",
      bodyOf(RECORD, [
        {
          id: STEP(1),
          type: 'email',
          to: [{ formula: '"a@example.com"' }],
          subject: { en: 'About {{ nosuch }}' },
          body: { en: 'Hello' },
        },
      ]),
    ],
    [
      'a record name the tree does not know (`unknown_name` of the tree)',
      bodyOf(RECORD, [
        { id: STEP(1), type: 'updateRecord', target: { kind: 'var', name: 'nope' }, values: {} },
      ]),
    ],
  ])('invalid_formula: %s', (_what, body) => {
    expect(codesAt(stackOf(workflow(WORKFLOW, body)))).toEqual(['invalid_formula']);
  });

  it('start_missing: no start with steps, and with no steps', () => {
    const steps = bodyOf(RECORD, [notify(1)]);
    delete steps.start;
    expect(codesAt(stackOf(workflow(WORKFLOW, steps)))).toEqual(['start_missing']);
    expect(codesAt(stackOf(workflow(WORKFLOW, bodyOf(RECORD, []))))).toEqual(['start_missing']);
  });

  it('invalid_workflow: every other issue of the tree', () => {
    const unreachable = bodyOf(RECORD, [notify(1), notify(2)]);
    expect(codesAt(stackOf(workflow(WORKFLOW, unreachable)))).toEqual(['invalid_workflow']);
    const deleted = bodyOf({ kind: 'record', typeId: TICKET, on: ['created', 'deleted'] }, [
      notify(1),
    ]);
    expect(codesAt(stackOf(workflow(WORKFLOW, deleted)))).toEqual(['invalid_workflow']);
  });

  it.each([
    ['a schedule', { kind: 'schedule', every: 'day', minute: 0, hour: 7, timeZone: 'UTC' }],
    ['an incoming call', { kind: 'webhook', inputs: [] }],
  ] as [string, Trigger][])('run_as_required: %s that runs as its trigger', (_what, trigger) => {
    const asTrigger = bodyOf(trigger, [notify(1)], { runAs: { kind: 'trigger' } });
    expect(codesAt(stackOf(workflow(WORKFLOW, asTrigger)))).toEqual(['run_as_required']);
    expect(codesAt(stackOf(workflow(WORKFLOW, bodyOf(trigger, [notify(1)]))))).toEqual([]);
  });

  it('a record or button trigger may run as its trigger', () => {
    const button = bodyOf({ kind: 'button', typeId: TICKET }, [notify(1)]);
    expect(codesAt(stackOf(workflow(WORKFLOW, button)))).toEqual([]);
  });

  it('trigger_needs_type: a record trigger whose type is not live, a missing_ref too', () => {
    const body = bodyOf({ kind: 'record', typeId: id(3), on: ['created'] }, [notify(1)]);
    expect(codesAt(stackOf(workflow(WORKFLOW, body)))).toEqual([
      'missing_ref',
      'trigger_needs_type',
    ]);
  });

  it('each pair once, at the workflow it belongs to', () => {
    const bad = bodyOf({ ...RECORD, when: { formula: 'nosuch' } }, [probe(1, 'other +')]);
    const good = bodyOf(RECORD, [notify(1)]);
    const issues = stackIssues(stackOf(workflow(WORKFLOW, bad), workflow(OTHER_WORKFLOW, good)));
    expect(issues).toEqual([{ path: `objects.${WORKFLOW}`, code: 'invalid_formula' }]);
  });

  it('a workflow removed by a tombstone is not checked', () => {
    const broken = { ...workflow(WORKFLOW, bodyOf(RECORD, [])), key: 'broken' };
    const stack: ConfigStack = {
      layers: [
        { templateId: TEMPLATE, version: 1, doc: { schemaVersion: 2, objects: [...LIVE, broken] } },
      ],
      doc: { schemaVersion: 2, objects: [] },
    };
    expect(codesAt(stack)).toEqual(['start_missing']);
    const tombstone = {
      id: WORKFLOW,
      kind: 'workflow',
      key: 'broken',
      rev: 1,
      base: { layer: TEMPLATE, rev: 1 },
      removed: true,
    } as ConfigObject;
    expect(stackIssues({ ...stack, doc: { schemaVersion: 2, objects: [tombstone] } })).toEqual([]);
  });
});

describe('what a formula names (design 2.21)', () => {
  it('the fields of the trigger record of a record or button trigger', () => {
    expect(probeCodes(RECORD, 'subject & customer.name')).toEqual([]);
    expect(probeCodes({ kind: 'button', typeId: TICKET }, 'priority + 1')).toEqual([]);
    expect(probeCodes(RECORD, 'nosuch')).toEqual(['unknown_name']);
  });

  it('a typeless trigger names no field: schedule, incoming call, button without type, deleted', () => {
    const typeless: Trigger[] = [
      { kind: 'schedule', every: 'day', minute: 0, hour: 7, timeZone: 'UTC' },
      { kind: 'webhook', inputs: [] },
      { kind: 'button' },
      { kind: 'record', typeId: TICKET, on: ['deleted'] },
    ];
    for (const trigger of typeless) {
      expect(probeCodes(trigger, 'subject'), trigger.kind).toEqual(['unknown_name']);
      expect(probeCodes(trigger, 'id'), trigger.kind).toEqual(['unknown_name']);
      expect(probeCodes(trigger, '"text"'), trigger.kind).toEqual([]);
    }
  });

  it('`old` only with a record trigger that fires on updated', () => {
    expect(probeCodes(UPDATED, 'old.subject & subject')).toEqual([]);
    expect(
      probeCodes({ kind: 'record', typeId: TICKET, on: ['created', 'updated'] }, 'old.priority'),
    ).toEqual([]);
    expect(probeCodes(RECORD, 'old.subject')).toEqual(['unknown_name']);
    // Own fields only: no path through a reference after a record variable.
    expect(probeCodes(UPDATED, 'old.customer.name')).toEqual(['relation_too_deep']);
    expect(probeCodes(UPDATED, 'old.nosuch')).toEqual(['unknown_name']);
  });

  it('`trigger_user` with record and button triggers, never with a schedule or incoming call', () => {
    expect(probeCodes(RECORD, 'trigger_user')).toEqual([]);
    expect(probeCodes({ kind: 'button' }, 'trigger_user')).toEqual([]);
    expect(probeCodes({ kind: 'webhook', inputs: [] }, 'trigger_user')).toEqual(['unknown_name']);
  });

  it('`input`: the declared inputs of an incoming call, by name and type', () => {
    const webhook: Trigger = {
      kind: 'webhook',
      inputs: [
        { name: 'title', type: 'text' },
        { name: 'urgency', type: 'number' },
      ],
    };
    expect(probeCodes(webhook, 'input.title & ""')).toEqual([]);
    expect(probeCodes(webhook, 'input.urgency + 1')).toEqual([]);
    expect(probeCodes(webhook, 'input.title + 1')).toEqual(['type_mismatch']);
    expect(probeCodes(webhook, 'input.nosuch')).toEqual(['unknown_name']);
    expect(probeCodes(webhook, 'input')).toEqual(['not_allowed_here']);
    expect(probeCodes(RECORD, 'input.title')).toEqual(['unknown_name']);
  });

  it('a created record saved above: a record of its type, its own fields only', () => {
    const create: Step = {
      id: STEP(1),
      type: 'createRecord',
      typeId: COMPANY,
      values: { [F.name]: { formula: '"Acme"' } },
      saveAs: 'firm',
    };
    expect(probeCodes(RECORD, 'firm.name & subject', [create])).toEqual([]);
    expect(probeCodes(RECORD, 'firm.revenue + 1', [create])).toEqual([]);
    expect(probeCodes(RECORD, 'firm.nosuch', [create])).toEqual(['unknown_name']);
    expect(probeCodes(RECORD, 'firm.name', [])).toEqual(['unknown_name']);
  });

  it("a connector call's result saved above: status and the declared outputs", () => {
    const call = probe(1, '"x"', {
      saveAs: 'call',
      outputs: [{ name: 'ref', pointer: '/id', type: 'text' }],
    } as Partial<Step>);
    expect(probeCodes(RECORD, 'call.status + 1', [call])).toEqual([]);
    expect(probeCodes(RECORD, 'call.ref & ""', [call])).toEqual([]);
    expect(probeCodes(RECORD, 'call.body', [call])).toEqual(['unknown_name']);
  });

  it("an ai step's answer saved above: a text, or a number for the number kind", () => {
    const answer = (output: Record<string, unknown>): Step =>
      ({
        id: STEP(1),
        type: 'ai',
        instruction: { en: 'Summarise {{ subject }}' },
        output,
        saveAs: 'verdict',
      }) as Step;
    const text = answer({ kind: 'text' });
    const choice = answer({ kind: 'choice', options: ['Hot', 'Cold'] });
    const number = answer({ kind: 'number' });
    expect(probeCodes(RECORD, 'verdict.answer & ""', [text])).toEqual([]);
    expect(probeCodes(RECORD, 'verdict.answer & ""', [choice])).toEqual([]);
    expect(probeCodes(RECORD, 'verdict.answer + 1', [number])).toEqual([]);
    expect(probeCodes(RECORD, 'verdict.answer + 1', [text])).toEqual(['type_mismatch']);
    expect(probeCodes(RECORD, 'verdict.nosuch', [text])).toEqual(['unknown_name']);
    expect(probeCodes(RECORD, 'verdict.answer', [])).toEqual(['unknown_name']);
  });

  it("an ai step's instruction names what a template names: a readable field is no issue, an unknown name is invalid_formula", () => {
    const ai = (instruction: string): Step =>
      ({
        id: STEP(1),
        type: 'ai',
        instruction: { en: instruction },
        output: { kind: 'text' },
        saveAs: 'verdict',
      }) as Step;
    const good = bodyOf(RECORD, [ai('Summarise {{ subject }} for {{ customer.name }}')]);
    expect(codes(good)).toEqual([]);
    expect(codesAt(stackOf(workflow(WORKFLOW, good)))).toEqual([]);
    const bad = bodyOf(RECORD, [ai('Summarise {{ nosuch }}')]);
    expect(codes(bad)).toEqual([`steps.${STEP(1)}.instruction.en unknown_name`]);
    expect(codesAt(stackOf(workflow(WORKFLOW, bad)))).toEqual(['invalid_formula']);
    const hidden = (typeId: string, fieldId: string) => typeId === TICKET && fieldId === F.secret;
    expect(codes(bodyOf(RECORD, [ai('{{ secret }}')]), { hidden })).toEqual([
      `steps.${STEP(1)}.instruction.en unknown_name`,
    ]);
  });

  it('a variable saved in another branch is unknown_name', () => {
    const body = bodyOf(RECORD, [
      {
        id: STEP(1),
        type: 'condition',
        when: { formula: 'priority > 2' },
        // biome-ignore lint/suspicious/noThenProperty: `then` is the condition branch member of the format (part-08 4.2a)
        then: STEP(2),
        else: STEP(3),
      },
      {
        id: STEP(2),
        type: 'createRecord',
        typeId: COMPANY,
        values: { [F.name]: { formula: '"Acme"' } },
        saveAs: 'firm',
        next: STEP(4),
      },
      probe(3, 'firm.name'),
      probe(4, 'firm.name'),
    ]);
    expect(workflowFormulaIssues(SCHEMA, body)).toEqual([
      { path: `steps.${STEP(3)}.input.v`, code: 'unknown_name', from: 0, to: 9 },
    ]);
  });

  it('a field hidden from the user is no name (2.26), on the trigger record and on a variable', () => {
    const hidden = (typeId: string, fieldId: string) => typeId === TICKET && fieldId === F.secret;
    expect(probeCodes(UPDATED, 'secret', [], { hidden })).toEqual(['unknown_name']);
    expect(probeCodes(UPDATED, 'old.secret', [], { hidden })).toEqual(['unknown_name']);
    expect(probeCodes(UPDATED, 'secret', [])).toEqual([]);
    const body = bodyOf({ ...UPDATED, when: { formula: 'secret = "x"' } }, [notify(1)]);
    expect(stackIssues(stackOf(workflow(WORKFLOW, body)))).toEqual([]);
    expect(codes(body, { hidden })).toEqual(['trigger.when unknown_name']);
  });
});

describe('who saved the record is a read of `updatedBy` (TUI04S01)', () => {
  const TEXT = `steps.${STEP(1)}.body.en`;
  const person = (path: string) => ({ path, typeId: TICKET, fieldId: 'updatedBy' });
  const mail = (text: string): Step => ({
    id: STEP(1),
    type: 'email',
    to: [],
    subject: { en: 'x' },
    body: { en: text },
  });
  const flow = (trigger: Trigger, text: string, runAs?: WorkflowBody['runAs']): WorkflowBody => ({
    name: { en: 'W' },
    enabled: true,
    trigger,
    runAs: runAs ?? { kind: 'trigger' },
    start: STEP(1),
    steps: [mail(text)],
  });
  const asRole = { kind: 'role', roleId: ROLE } as const;

  it('`trigger_user` of a record trigger, `deleted` too, run as the person or as a role', () => {
    for (const on of ['created', 'updated', 'deleted'] as const) {
      for (const runAs of [undefined, asRole]) {
        const body = flow(
          { kind: 'record', typeId: TICKET, on: [on] },
          '{{ trigger_user }}',
          runAs,
        );
        expect(workflowFormulaReads(SCHEMA, body), on).toEqual([person(TEXT)]);
        expect(workflowPersonReads(SCHEMA, body), on).toEqual([person(TEXT)]);
      }
    }
    // Also in the condition, inside a function, and in a formula the checker refuses.
    const when = { ...RECORD, when: { formula: 'trigger_user = assignee' } };
    expect(workflowPersonReads(SCHEMA, flow(when, 'x'))).toEqual([person('trigger.when')]);
    expect(workflowPersonReads(SCHEMA, flow(RECORD, '{{ IF(TRUE, trigger_user) }}'))).toEqual([
      person(TEXT),
    ]);
    expect(workflowPersonReads(SCHEMA, flow(RECORD, '{{ trigger_user.email }}'))).toEqual([
      person(TEXT),
    ]);
  });

  it('no other trigger, and no formula without the person', () => {
    for (const trigger of [
      { kind: 'button', typeId: TICKET },
      { kind: 'button' },
    ] satisfies Trigger[]) {
      const body = flow(trigger, '{{ trigger_user }} {{ CURRENT_USER() }}');
      expect(workflowFormulaIssues(SCHEMA, body)).toEqual([]);
      expect(workflowFormulaReads(SCHEMA, body)).toEqual([]);
      expect(workflowPersonReads(SCHEMA, body)).toEqual([]);
    }
    expect(workflowPersonReads(SCHEMA, flow(RECORD, 'trigger_user {{ subject }}'))).toEqual([]);
  });

  it('`CURRENT_USER()` is the person in a run as the triggering user, nobody in a run as a role', () => {
    for (const text of ['{{ CURRENT_USER() }}', '{{ IF(assignee = CURRENT_USER(), 1, 2) }}']) {
      expect(workflowPersonReads(SCHEMA, flow(RECORD, text)), text).toEqual([person(TEXT)]);
      expect(workflowPersonReads(SCHEMA, flow(RECORD, text, asRole)), text).toEqual([]);
    }
  });

  it('the field `updated_by` is a read of its own: only the person counts as the person', () => {
    const body = flow(RECORD, '{{ updated_by }}');
    expect(workflowFormulaReads(SCHEMA, body)).toEqual([person(TEXT)]);
    expect(workflowPersonReads(SCHEMA, body)).toEqual([]);
    const both = flow(RECORD, '{{ updated_by }} {{ trigger_user }}');
    expect(workflowFormulaReads(SCHEMA, both)).toEqual([person(TEXT)]);
    expect(workflowPersonReads(SCHEMA, both)).toEqual([person(TEXT)]);
  });

  it('a field with the key `trigger_user` answers first, a hidden one leaves the name to the person', () => {
    const own = field(id(18), TICKET, 'trigger_user', 'text');
    const schema = toSchemaView(
      effectiveConfig({
        ...stackOf(),
        layers: [
          { templateId: TEMPLATE, version: 1, doc: { schemaVersion: 2, objects: [...LIVE, own] } },
        ],
      }),
    );
    const body = flow(RECORD, '{{ trigger_user }}');
    expect(workflowFormulaReads(schema, body)).toEqual([
      { path: TEXT, typeId: TICKET, fieldId: id(18) },
    ]);
    expect(workflowPersonReads(schema, body)).toEqual([]);
    const hidden = (_typeId: string, fieldId: string) => fieldId === id(18);
    expect(workflowPersonReads(schema, body, { hidden })).toEqual([person(TEXT)]);
  });
});

describe('expected types (design 4.2a `ExpectType`)', () => {
  const step = (s: Partial<Step> & { type: string }): WorkflowBody =>
    bodyOf(RECORD, [{ id: STEP(1), ...s } as Step]);

  it('boolean: a condition', () => {
    expect(codes(step({ type: 'condition', when: { formula: 'priority > 1' } }))).toEqual([]);
    expect(codes(step({ type: 'condition', when: { formula: 'subject' } }))).toEqual([
      `steps.${STEP(1)}.when result_type`,
    ]);
    expect(codes(bodyOf({ ...RECORD, when: { formula: 'priority' } }, [notify(1)]))).toEqual([
      'trigger.when result_type',
    ]);
  });

  it('text: an email address', () => {
    const email = (to: string) =>
      step({ type: 'email', to: [{ formula: to }], subject: { en: 'Hi' }, body: { en: 'Hi' } });
    expect(codes(email('"a@example.com"'))).toEqual([]);
    expect(codes(email('assignee'))).toEqual([`steps.${STEP(1)}.to.0 result_type`]);
  });

  it('user: a recipient formula', () => {
    const to = (formula: string) =>
      step({ type: 'notify', to: { userFields: [{ formula }] }, title: { en: '{record}' } });
    expect(codes(to('assignee'))).toEqual([]);
    expect(codes(to('subject'))).toEqual([`steps.${STEP(1)}.to.userFields.0 result_type`]);
  });

  it('date_or_datetime: a date or a date-time', () => {
    const until = (formula: string) => step({ type: 'wait', until: { formula } });
    expect(codes(until('due'))).toEqual([]);
    expect(codes(until('closed_at'))).toEqual([]);
    expect(workflowFormulaIssues(SCHEMA, until('priority'))).toEqual([
      { path: `steps.${STEP(1)}.until`, code: 'result_type', from: 0, to: 8 },
    ]);
  });

  it('{ field, typeId }: the formula type of the field it fills', () => {
    const create = (formula: string) =>
      step({ type: 'createRecord', typeId: TICKET, values: { [F.priority]: { formula } } });
    expect(codes(create('priority + 1'))).toEqual([]);
    expect(codes(create('"high"'))).toEqual([`steps.${STEP(1)}.values.${F.priority} result_type`]);
    const update = (formula: string) =>
      step({ type: 'updateRecord', target: { kind: 'trigger' }, values: { [F.due]: { formula } } });
    expect(codes(update('due'))).toEqual([]);
    expect(codes(update('closed_at'))).toEqual([`steps.${STEP(1)}.values.${F.due} result_type`]);
  });

  it('{ record }: a record of that type', () => {
    const target = (formula: string) =>
      step({
        type: 'updateRecord',
        target: { kind: 'formula', typeId: COMPANY, id: { formula } },
        values: { [F.name]: { formula: '"Acme"' } },
      });
    expect(codes(target('customer'))).toEqual([]);
    expect(codes(target('id'))).toEqual([`steps.${STEP(1)}.target.id result_type`]);
  });
});

describe('the checker', () => {
  it('uses the purpose rules of planFormula for condition and value', () => {
    expect([...WORKFLOW_PURPOSE_RULES.keys()]).toEqual(['condition', 'value']);
    expect(WORKFLOW_PURPOSE_RULES.get('condition')).toEqual(PURPOSE_RULES.get('condition'));
    expect(WORKFLOW_PURPOSE_RULES.get('value')).toEqual(PURPOSE_RULES.get('value'));
  });

  it('refuses a rollup in a workflow formula, as the purposes do', () => {
    const company: Trigger = { kind: 'record', typeId: COMPANY, on: ['created'] };
    expect(probeCodes(company, 'COUNT(ticket)')).toEqual(['not_allowed_here']);
  });

  it('keeps the formula positions and the path; a placeholder is shifted into its text', () => {
    const check = checkerFor(SCHEMA, RECORD);
    expect(
      check({ path: 'p', formula: 'priority > nosuch', purpose: 'condition', scope: [] }),
    ).toEqual([{ path: 'p', code: 'unknown_name', from: 11, to: 17 }]);
    expect(check({ path: 'p', formula: '1 +', purpose: 'value', scope: [] })).toEqual([
      { path: 'p', code: 'syntax', from: 3, to: 3 },
    ]);
    const email = bodyOf(RECORD, [
      {
        id: STEP(1),
        type: 'email',
        to: [{ formula: '"a@example.com"' }],
        subject: { en: 'About {{ nosuch }}' },
        body: { en: 'Hello' },
      },
    ]);
    expect(workflowFormulaIssues(SCHEMA, email)).toEqual([
      { path: `steps.${STEP(1)}.subject.en`, code: 'unknown_name', from: 9, to: 15 },
    ]);
  });
});

describe('the cache (design 2.24)', () => {
  const body = bodyOf({ ...UPDATED, when: { formula: 'priority >= 3' } }, [
    probe(1, 'subject & old.subject'),
  ]);

  it('a second call plans nothing', () => {
    const first = workflowFormulaIssues(SCHEMA, body);
    const planned = workflowCheckCounters().plans;
    expect(planned).toBe(2);
    expect(workflowFormulaIssues(SCHEMA, structuredClone(body))).toEqual(first);
    expect(workflowCheckCounters()).toMatchObject({ plans: planned, hits: 1, misses: 1 });
  });

  it('reading a draft twice plans nothing twice', () => {
    const stack = stackOf(workflow(WORKFLOW, body));
    expect(stackIssues(stack)).toEqual([]);
    const planned = workflowCheckCounters().plans;
    expect(planned).toBeGreaterThan(0);
    expect(stackIssues(structuredClone(stack))).toEqual([]);
    expect(workflowCheckCounters().plans).toBe(planned);
  });

  it('two hidden sets never share an entry', () => {
    const hideSubject = (t: string, f: string) => t === TICKET && f === F.subject;
    const hidePriority = (t: string, f: string) => t === TICKET && f === F.priority;
    expect(codes(body, { hidden: hideSubject })).toEqual([`steps.${STEP(1)}.input.v unknown_name`]);
    expect(codes(body, { hidden: hidePriority })).toEqual(['trigger.when unknown_name']);
    expect(codes(body)).toEqual([]);
    expect(workflowCheckCounters()).toMatchObject({ plans: 6, hits: 0, misses: 3, entries: 3 });
    // The same set given by another function is the same entry.
    expect(codes(body, { hidden: (t: string, f: string) => hideSubject(t, f) })).toEqual([
      `steps.${STEP(1)}.input.v unknown_name`,
    ]);
    expect(workflowCheckCounters()).toMatchObject({ plans: 6, hits: 1 });
  });

  it('another schema is another entry', () => {
    workflowFormulaIssues(SCHEMA, body);
    const other = toSchemaView(effectiveConfig(stackOf(field(id(19), TICKET, 'extra', 'text'))));
    workflowFormulaIssues(other, body);
    expect(workflowCheckCounters()).toMatchObject({ plans: 4, misses: 2, entries: 2 });
  });

  it('a caller changing its result does not change the cache', () => {
    const broken = bodyOf(RECORD, [probe(1, 'nosuch')]);
    const first = workflowFormulaIssues(SCHEMA, broken);
    (first[0] as { code: string }).code = 'changed';
    expect(workflowFormulaIssues(SCHEMA, broken)[0]?.code).toBe('unknown_name');
  });

  it(`holds at most ${WORKFLOW_CHECK_CACHE_MAX} entries, the oldest dropped first`, () => {
    const numbered = (n: number) => bodyOf(RECORD, [probe(1, `${n}`)]);
    for (let n = 0; n <= WORKFLOW_CHECK_CACHE_MAX; n++) workflowFormulaIssues(SCHEMA, numbered(n));
    expect(workflowCheckCounters()).toMatchObject({
      plans: WORKFLOW_CHECK_CACHE_MAX + 1,
      entries: WORKFLOW_CHECK_CACHE_MAX,
    });
    workflowFormulaIssues(SCHEMA, numbered(WORKFLOW_CHECK_CACHE_MAX));
    expect(workflowCheckCounters().plans).toBe(WORKFLOW_CHECK_CACHE_MAX + 1);
    workflowFormulaIssues(SCHEMA, numbered(1));
    expect(workflowCheckCounters().plans).toBe(WORKFLOW_CHECK_CACHE_MAX + 1);
    workflowFormulaIssues(SCHEMA, numbered(0));
    expect(workflowCheckCounters().plans).toBe(WORKFLOW_CHECK_CACHE_MAX + 2);
    expect(workflowCheckCounters().entries).toBe(WORKFLOW_CHECK_CACHE_MAX);
  });
});
