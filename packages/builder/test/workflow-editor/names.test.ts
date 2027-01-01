// The names offered at a place of a workflow: each is accepted by the check itself in a body that
// uses it, and none of another lane is offered.

import type { LiveObject } from '@erp/config';
import { workflowFormulaIssues } from '@erp/config';
import type { Step, Trigger, WorkflowBody } from '@erp/workflow';
import { describe, expect, it } from 'vitest';
import {
  type WorkflowName,
  workflowNameSchema,
  workflowNamesAt,
  workflowValues,
} from '../../src/workflow-editor/inputs/names.ts';
import { DEAL, flow, id, STAGE, TITLE } from './fixtures.ts';

const COMPANY = id(70);
const COMPANY_NAME = id(71);
const PARENT = id(72);
const CODE = id(73);
const field = (fieldId: string, key: string, typeId: string, body: object, order: number) => ({
  id: fieldId,
  kind: 'field',
  key,
  rev: 1,
  body: { typeId, name: { en: `${key} label` }, order, ...body },
});
const type = (typeId: string, key: string) => ({
  id: typeId,
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: { en: key }, pluralName: { en: key }, storage: 'json' },
});

const objects = [
  type(DEAL, 'deal'),
  type(COMPANY, 'company'),
  field(TITLE, 'title', DEAL, { type: 'text' }, 10),
  field(
    STAGE,
    'stage',
    DEAL,
    { type: 'choice', options: [{ id: 'won', label: { en: 'Won', de: 'Gewonnen' } }] },
    20,
  ),
  field(id(74), 'company', DEAL, { type: 'reference', targetTypeId: COMPANY }, 30),
  field(id(75), 'paper', DEAL, { type: 'attachment' }, 40),
  field(id(76), 'tags', DEAL, { type: 'multiChoice', options: [{ id: 'a' }] }, 50),
  field(id(77), 'price', DEAL, { type: 'money' }, 60),
  // A field with the name of a variable: the field answers.
  field(id(78), 'taken', DEAL, { type: 'number' }, 70),
  field(COMPANY_NAME, 'company_name', COMPANY, { type: 'text' }, 10),
  field(PARENT, 'parent', COMPANY, { type: 'reference', targetTypeId: COMPANY }, 20),
  field(CODE, 'owner', COMPANY, { type: 'text' }, 30),
] as unknown as LiveObject[];
const schema = workflowNameSchema(objects, (name) =>
  name === 'createdAt' ? 'Created' : undefined,
);

const step = (n: number, more: object) => ({ id: id(n), ...more }) as Step;
const LAST = id(90);
/** createRecord, a connector call and an AI step, then the step asked about. */
const chain = (last: Step, saveAs = 'made'): Step[] => [
  step(81, { type: 'createRecord', typeId: DEAL, values: {}, saveAs, next: id(82) }),
  step(82, {
    type: 'callConnector',
    connectionId: id(99),
    operation: 'send',
    input: {},
    outputs: [{ name: 'ref', pointer: '/ref', type: 'text' }],
    saveAs: 'call',
    next: id(83),
  }),
  step(83, {
    type: 'ai',
    instruction: { en: 'x' },
    output: { kind: 'number' },
    saveAs: 'score',
    next: last.id,
  }),
  last,
];
const condition = (formula: string) => step(90, { type: 'condition', when: { formula } });

const TRIGGERS: [string, Trigger][] = [
  ['record', { kind: 'record', typeId: DEAL, on: ['updated'] }],
  ['schedule', { kind: 'schedule', every: 'hour', minute: 0, timeZone: 'Europe/Stockholm' }],
  ['button', { kind: 'button', typeId: DEAL }],
  ['webhook', { kind: 'webhook', inputs: [{ name: 'title', type: 'text' }] }],
];

const bodyOf = (trigger: Trigger, formula: string, saveAs?: string): WorkflowBody =>
  flow('w', trigger, { start: id(81), steps: chain(condition(formula), saveAs) });

/** Every dot path the names give, children walked to the end. */
function paths(names: readonly WorkflowName[], prefix = ''): string[] {
  return names.flatMap((n) => {
    const path = `${prefix}${n.name}`;
    const below = n.children ? paths(n.children(), `${path}.`) : [];
    // A record variable stands only with one of its fields.
    return n.kind === 'variable' && n.children ? below : [path, ...below];
  });
}

const problems = (body: WorkflowBody) =>
  workflowFormulaIssues(schema, body).filter((i) => i.path.startsWith(`steps.${LAST}.`));

describe('workflowNamesAt', () => {
  it.each(TRIGGERS)('%s: the check accepts every name offered', (_kind, trigger) => {
    const offered = paths(workflowNamesAt(bodyOf(trigger, 'TRUE'), LAST, schema, 'en'));
    expect(offered).toEqual(expect.arrayContaining(['made.title', 'call.ref', 'score.answer']));
    for (const path of offered) {
      expect([path, problems(bodyOf(trigger, `ISBLANK(${path})`))]).toEqual([path, []]);
    }
  });

  it.each(TRIGGERS)('%s: the names of the trigger', (kind, trigger) => {
    const names = workflowNamesAt(bodyOf(trigger, 'TRUE'), 'trigger', schema, 'en');
    const own = names.filter((n) => n.kind !== 'variable').map((n) => n.name);
    const variables = names.filter((n) => n.kind === 'variable').map((n) => n.name);
    const fields = ['title', 'stage', 'company', 'tags', 'price', 'taken'];
    const system = ['id', 'owner', 'created_at', 'created_by', 'updated_at', 'updated_by'];
    expect(own).toEqual(kind === 'record' || kind === 'button' ? [...fields, ...system] : []);
    expect(variables).toEqual(
      {
        record: ['old', 'trigger_user'],
        schedule: [],
        button: ['trigger_user'],
        webhook: ['input'],
      }[kind],
    );
    for (const path of paths(names)) {
      const body = flow('w', {
        ...trigger,
        ...(kind === 'record' ? { when: { formula: `ISBLANK(${path})` } } : {}),
      } as Trigger);
      expect([
        path,
        workflowFormulaIssues(schema, body).filter((i) => i.path === 'trigger.when'),
      ]).toEqual([path, []]);
    }
  });

  it('gives labels, options, kinds and two hops of a relation', () => {
    const names = workflowNamesAt(
      bodyOf(TRIGGERS[0]?.[1] as Trigger, 'TRUE'),
      'trigger',
      schema,
      'de',
    );
    const byName = new Map(names.map((n) => [n.name, n]));
    expect(byName.get('stage')).toMatchObject({
      label: 'stage label',
      kind: 'field',
      options: [{ id: 'won', label: 'Gewonnen' }],
    });
    expect(byName.get('created_at')).toMatchObject({ label: 'Created', kind: 'system' });
    expect(byName.has('paper')).toBe(false);
    const company = byName.get('company');
    expect(company?.kind).toBe('relation');
    const parent = company?.children?.().find((n) => n.name === 'parent');
    expect(parent?.kind).toBe('relation');
    expect(parent?.children?.().find((n) => n.name === 'parent')?.children).toBeUndefined();
    // The related type's own field `owner` stands for the system name.
    expect(company?.children?.().filter((n) => n.name === 'owner')).toHaveLength(1);
    expect(workflowValues(names).map((v) => v.path)).toEqual(
      expect.arrayContaining(['title', 'company', 'company.company_name', 'old.title']),
    );
    expect(workflowValues(names).map((v) => v.path)).not.toContain('old');
  });

  it('leaves out a variable a field answers before', () => {
    const body = bodyOf(TRIGGERS[0]?.[1] as Trigger, 'TRUE', 'taken');
    const taken = workflowNamesAt(body, LAST, schema, 'en').filter((n) => n.name === 'taken');
    expect(taken.map((n) => n.kind)).toEqual(['field']);
  });

  it('takes a field whose key is a system column or `version` for a field, never for the system', () => {
    const more = [
      ...objects,
      field(id(79), 'owner_id', DEAL, { type: 'text' }, 80),
      field(id(80), 'version', DEAL, { type: 'text' }, 90),
    ] as unknown as LiveObject[];
    const names = workflowNamesAt(
      flow('w', TRIGGERS[0]?.[1] as Trigger),
      'trigger',
      workflowNameSchema(more),
      'en',
    );
    const kinds = (name: string) => names.filter((n) => n.name === name).map((n) => n.kind);
    expect([kinds('owner_id'), kinds('version'), kinds('owner')]).toEqual([
      ['field'],
      ['field'],
      ['system'],
    ]);
  });

  it('offers no name of another lane', () => {
    const body = flow(
      'w',
      { kind: 'button' },
      {
        start: id(84),
        steps: [
          // biome-ignore lint/suspicious/noThenProperty: a condition step's branch.
          step(84, { type: 'condition', when: { formula: 'TRUE' }, then: id(85), else: id(86) }),
          step(85, { type: 'createRecord', typeId: DEAL, values: {}, saveAs: 'yes' }),
          step(86, { type: 'createRecord', typeId: DEAL, values: {}, saveAs: 'no', next: LAST }),
          condition('TRUE'),
        ],
      },
    );
    expect(workflowNamesAt(body, LAST, schema, 'en').map((n) => n.name)).toEqual([
      'trigger_user',
      'no',
    ]);
  });

  it('gives nothing for a body it cannot read', () => {
    expect(workflowNamesAt(null, LAST, schema, 'en')).toEqual([]);
  });
});
