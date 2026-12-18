// A refused publish read as data, apart from the screen (T08DS04): each message shape the server's
// publish check writes (literal fixtures), a plain issue, an unreadable message or entry,
// `too_many_active`, issues of other objects, and the issues of a VALIDATION error.
import type { LiveObject } from '@erp/config';
import { describe, expect, it } from 'vitest';
import type { DraftIssue } from '../../src/source.ts';
import {
  type WorkflowRefusal,
  workflowPublishRefusals,
  workflowValidationIssues,
} from '../../src/workflow-editor/issues.ts';

const W1 = '0190f300-0000-7000-8000-0000000000c1';
const W2 = '0190f300-0000-7000-8000-0000000000c2';
const ROLE = '0190f300-0000-7000-8000-0000000000d1';
const TYPE = '0190f300-0000-7000-8000-00000000000a';
const FIELD = '0190f300-0000-7000-8000-00000000000b';
const STEP = '0190f300-0000-7000-8000-0000000000a1';

const objects = [
  { id: W1, kind: 'workflow', key: 'x_one', rev: 1, body: {} },
  { id: W2, kind: 'workflow', key: 'x_two', rev: 1, body: {} },
  { id: ROLE, kind: 'role', key: 'x_role', rev: 1, body: {} },
] as unknown as LiveObject[];

const at = (id: string, code: string, message?: unknown): DraftIssue =>
  message === undefined
    ? { path: `objects.${id}`, code }
    : { path: `objects.${id}`, code, message: JSON.stringify(message) };
const refusal = (more: Partial<WorkflowRefusal> & { code: string }): WorkflowRefusal => ({
  workflowId: W1,
  missing: [],
  paths: [],
  unreadable: false,
  ...more,
});
const one = (issue: DraftIssue): WorkflowRefusal | undefined =>
  workflowPublishRefusals([issue], objects).workflows[0];

describe('workflowPublishRefusals: run_as_exceeds', () => {
  it('a role run-as: the cover issues and a condition issue, in the message order', () => {
    const message = [
      { kind: 'grant', grant: 'manageMembers' },
      { kind: 'action', typeId: TYPE, action: 'read' },
      { kind: 'hidden', typeId: TYPE, fieldId: FIELD },
      { kind: 'readonly', typeId: TYPE, fieldId: FIELD },
      { kind: 'hidden', typeId: TYPE, action: 'update', fieldId: FIELD },
    ];
    expect(one(at(W1, 'run_as_exceeds', message))).toEqual(
      refusal({
        code: 'run_as_exceeds',
        missing: [
          { kind: 'grant', grant: 'manageMembers' },
          { kind: 'action', typeId: TYPE, action: 'read' },
          { kind: 'hidden', typeId: TYPE, fieldId: FIELD },
          { kind: 'readonly', typeId: TYPE, fieldId: FIELD },
          { kind: 'hidden', typeId: TYPE, fieldId: FIELD, action: 'update' },
        ],
      }),
    );
  });

  it('a trigger run-as: write and read issues, in the message order', () => {
    const message = [
      { step: STEP, action: 'create' },
      { step: STEP, action: 'update' },
      { step: STEP, field: FIELD },
      { path: `steps.${STEP}.body.en`, typeId: TYPE, field: FIELD },
      { path: 'trigger.when' },
    ];
    expect(one(at(W1, 'run_as_exceeds', message))?.missing).toEqual([
      { kind: 'write', step: STEP, action: 'create' },
      { kind: 'write', step: STEP, action: 'update' },
      { kind: 'writeField', step: STEP, field: FIELD },
      { kind: 'read', path: `steps.${STEP}.body.en`, typeId: TYPE, field: FIELD },
      { kind: 'readAny', path: 'trigger.when' },
    ]);
  });

  it('an entry with extra keys is matched, and keeps only its shape’s keys', () => {
    const message = [
      { kind: 'grant', grant: 'customize', note: 'x' },
      { step: STEP, action: 'create', field: FIELD, extra: 1 },
      { path: 'trigger.when', typeId: 7 },
    ];
    expect(one(at(W1, 'run_as_exceeds', message))).toEqual(
      refusal({
        code: 'run_as_exceeds',
        missing: [
          { kind: 'grant', grant: 'customize' },
          { kind: 'write', step: STEP, action: 'create' },
          { kind: 'readAny', path: 'trigger.when' },
        ],
      }),
    );
  });

  it('an unknown entry is skipped and makes the refusal unreadable; the rest are kept', () => {
    const message = [
      { kind: 'grant', grant: 'notAGrant' },
      { kind: 'action', typeId: TYPE, action: 'fly' },
      { kind: 'hidden', typeId: TYPE, fieldId: FIELD, action: 'fly' },
      { kind: 'readonly', typeId: TYPE },
      { step: STEP, action: 'delete' },
      { typeId: TYPE, field: FIELD },
      'steps',
      null,
      { kind: 'action', typeId: TYPE, action: 'delete' },
    ];
    expect(one(at(W1, 'run_as_exceeds', message))).toEqual(
      refusal({
        code: 'run_as_exceeds',
        missing: [{ kind: 'action', typeId: TYPE, action: 'delete' }],
        unreadable: true,
      }),
    );
  });
});

describe('workflowPublishRefusals: paths and plain refusals', () => {
  it('invalid_formula gives the paths of its { path, code } entries', () => {
    const message = [
      { path: 'trigger.when', code: 'unknown_name' },
      { path: `steps.${STEP}.values.${FIELD}`, code: 'unknown_name', from: 0 },
    ];
    expect(one(at(W1, 'invalid_formula', message))).toEqual(
      refusal({
        code: 'invalid_formula',
        paths: ['trigger.when', `steps.${STEP}.values.${FIELD}`],
      }),
    );
    const odd = one(at(W1, 'invalid_formula', [{ path: 'trigger.when' }, 'trigger.when']));
    expect(odd).toEqual(refusal({ code: 'invalid_formula', unreadable: true }));
  });

  it('missing_ref gives its body paths; an entry that is not a string is unreadable', () => {
    expect(one(at(W1, 'missing_ref', ['trigger.typeId', 'trigger.fields.1']))).toEqual(
      refusal({ code: 'missing_ref', paths: ['trigger.typeId', 'trigger.fields.1'] }),
    );
    expect(one(at(W1, 'missing_ref', ['trigger.typeId', { path: 'start' }]))).toEqual(
      refusal({ code: 'missing_ref', paths: ['trigger.typeId'], unreadable: true }),
    );
  });

  it('an issue without a message is a plain refusal, whatever its code', () => {
    for (const code of ['run_as_exceeds', 'invalid_formula', 'missing_ref', 'invalid_shape']) {
      expect(one(at(W1, code)), code).toEqual(refusal({ code }));
    }
  });

  it('a message that is not JSON, or not a list, is unreadable', () => {
    for (const code of ['run_as_exceeds', 'invalid_formula', 'missing_ref']) {
      for (const message of ['not json', '', '{"path":"start"}', '"trigger.typeId"', 'null']) {
        expect(one({ path: `objects.${W1}`, code, message }), `${code} ${message}`).toEqual(
          refusal({ code, unreadable: true }),
        );
      }
    }
  });

  it('the message of any other code is not read', () => {
    expect(one({ path: `objects.${W1}`, code: 'invalid_shape', message: 'not json' })).toEqual(
      refusal({ code: 'invalid_shape' }),
    );
  });

  it('too_many_active sets tooManyActive only; other objects and paths are left out', () => {
    const issues: DraftIssue[] = [
      at(W2, 'missing_ref', ['trigger.typeId']),
      { path: 'objects', code: 'too_many_active', message: 'workflows.active' },
      at(ROLE, 'run_as_exceeds', [{ kind: 'grant', grant: 'customize' }]), // not a workflow
      at('0190f300-0000-7000-8000-0000000000c9', 'missing_ref'), // not live
      { path: `objects.${W1}.body.name`, code: 'invalid_name' }, // below the workflow
      { path: 'objects', code: 'invalid_shape' },
      { path: '', code: 'invalid_shape' },
      at(W1, 'run_as_exceeds'),
      at(W2, 'invalid_formula', [{ path: 'start', code: 'x' }]),
    ];
    expect(workflowPublishRefusals(issues, objects)).toEqual({
      workflows: [
        refusal({ workflowId: W2, code: 'missing_ref', paths: ['trigger.typeId'] }),
        refusal({ code: 'run_as_exceeds' }),
        refusal({ workflowId: W2, code: 'invalid_formula', paths: ['start'] }),
      ],
      tooManyActive: true,
    });
    expect(workflowPublishRefusals([], objects)).toEqual({ workflows: [], tooManyActive: false });
  });
});

describe('workflowValidationIssues', () => {
  it('the issues of a VALIDATION error, each as { path, code, message? }', () => {
    const error = {
      code: 'VALIDATION',
      message: 'Invalid',
      data: {
        issues: [
          { path: `objects.${W1}`, code: 'missing_ref', message: '["trigger.typeId"]' },
          { path: 'objects', code: 'too_many_active', extra: true },
          { path: 3, code: 'bad' },
          'not an issue',
        ],
      },
    };
    expect(workflowValidationIssues(error)).toEqual([
      { path: `objects.${W1}`, code: 'missing_ref', message: '["trigger.typeId"]' },
      { path: 'objects', code: 'too_many_active' },
    ]);
    // An Error object carrying the same members (as the client throws it).
    const thrown = Object.assign(new Error('Invalid'), {
      code: 'VALIDATION',
      data: { issues: [{ path: `objects.${W1}`, code: 'run_as_exceeds' }] },
    });
    expect(workflowValidationIssues(thrown)).toEqual([
      { path: `objects.${W1}`, code: 'run_as_exceeds' },
    ]);
  });

  it('another error, or a VALIDATION error without a list of issues, gives []', () => {
    const issues = [{ path: `objects.${W1}`, code: 'missing_ref' }];
    expect(workflowValidationIssues({ code: 'CONFLICT', data: { issues } })).toEqual([]);
    expect(workflowValidationIssues({ code: 'VALIDATION', data: { issues: 'x' } })).toEqual([]);
    expect(workflowValidationIssues({ code: 'VALIDATION' })).toEqual([]);
    expect(workflowValidationIssues(new Error('boom'))).toEqual([]);
    expect(workflowValidationIssues(null)).toEqual([]);
    expect(workflowValidationIssues('VALIDATION')).toEqual([]);
  });
});
