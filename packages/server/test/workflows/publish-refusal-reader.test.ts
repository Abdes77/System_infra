// The builder's reader of a refused publish (T08DS04, `packages/builder/src/workflow-editor/
// issues.ts`) against the real publish check (`workflowPublishIssues`, docs/design/part-08.md
// 2.25, 2.26, 4.3) on stacks built by hand: one fixture per case (a role run-as with cover and
// condition issues, a trigger run-as with write and read issues, `invalid_formula`, `missing_ref`,
// and the limit). Each output is read into the exact refusals, never `unreadable`: the builder's
// local mirror of the message shapes matches what the server writes.
import { type ConfigStack, effectiveConfig } from '@erp/config';
import { buildAccessPolicy, grantsOf, type RoleDef } from '@erp/permissions';
import { describe, expect, it } from 'vitest';
import {
  type WorkflowRefusal,
  type WorkflowRefusals,
  workflowPublishRefusals,
  workflowValidationIssues,
} from '../../../builder/src/workflow-editor/issues.ts';
import {
  type PublishHolder,
  publishedHolder,
  workflowPublishIssues,
} from '../../src/workflows/publish-check.ts';

const id = (n: number): string => `0190f800-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(1);
const USER = id(2);
const TICKET = id(10);
const VAULT = id(11);
const F = { subject: id(20), priority: id(21), secret: id(22), code: id(23) };
const ROLE = { editor: id(30), wide: id(31), conditioned: id(32), tenant: id(33) };
const WF = id(41);
const STEP = id(50);

type Obj = Record<string, unknown>;
const all = { allow: true };
const eq = (fieldId: string, value: string) => ({
  v: 1,
  root: { op: 'eq', left: { field: fieldId }, right: { value } },
});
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
const role = (objectId: string, key: string, grants: Obj, rules: Obj): Obj => ({
  id: objectId,
  kind: 'role',
  key,
  rev: 1,
  body: { name: { en: key }, grants, rules },
});

const TEMPLATE_OBJECTS: Obj[] = [
  recordType(TICKET, 'ticket'),
  recordType(VAULT, 'vault'),
  field(F.subject, TICKET, 'subject', 'text'),
  field(F.priority, TICKET, 'priority', 'number'),
  field(F.secret, TICKET, 'secret', 'text'),
  field(F.code, VAULT, 'code', 'text'),
  // The publisher: the configuration grant, all of tickets but the secret, nothing of the vault.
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
  // Beyond the publisher three ways: a grant, the vault, and the secret.
  role(
    ROLE.wide,
    'svc_wide',
    { manageMembers: true },
    { [TICKET]: { read: all }, [VAULT]: { read: all } },
  ),
  // Covered (it hides the secret too), but its condition names the secret.
  role(
    ROLE.conditioned,
    'svc_conditioned',
    {},
    {
      [TICKET]: {
        read: { allow: true, when: eq(F.secret, 'a') },
        fields: { [F.secret]: 'hidden' },
      },
    },
  ),
];

const stackOf = (tenant: Obj[]): ConfigStack =>
  ({
    layers: [
      { templateId: TEMPLATE, version: 1, doc: { schemaVersion: 2, objects: TEMPLATE_OBJECTS } },
    ],
    doc: { schemaVersion: 2, objects: tenant },
  }) as ConfigStack;
const EMPTY = stackOf([]);
const editor = publishedHolder(EMPTY, [ROLE.editor], USER, null);
/** Reads the tickets only under a condition, creates nothing, updates nothing. */
const conditionalReader: PublishHolder = (() => {
  const def: RoleDef = {
    id: ROLE.tenant,
    grants: {},
    rules: { [TICKET]: { read: { allow: true, when: eq(F.priority, '1') } } },
  } as RoleDef;
  return { policy: buildAccessPolicy([def], { id: USER }), grants: grantsOf([def]) };
})();

const bodyOf = (runAs: Obj, more: Obj = {}): Obj => ({
  name: { en: 'A workflow' },
  enabled: true,
  trigger: { kind: 'record', typeId: TICKET, on: ['created'] },
  runAs,
  start: STEP,
  steps: [{ id: STEP, type: 'notify', to: { roles: [ROLE.editor] }, title: { en: 'Hi' } }],
  ...more,
});
const asRole = (roleId: string) => ({ kind: 'role', roleId });
const asTrigger = { kind: 'trigger' };
const workflow = (body: Obj): Obj => ({ id: WF, kind: 'workflow', key: 'x_flow', rev: 1, body });

/** The real check's issues for publishing `body` as a new workflow, and the builder's reading. */
function read(
  body: Obj,
  opts: { holder?: PublishHolder; activeLimit?: number } = {},
): WorkflowRefusals {
  const after = stackOf([workflow(body)]);
  const issues = workflowPublishIssues({
    holder: opts.holder ?? editor,
    staff: false,
    activeLimit: opts.activeLimit ?? 50,
    before: EMPTY,
    after,
  });
  // As the screen gets them: the data of the VALIDATION error `source.publish` throws.
  const error = Object.assign(new Error('Invalid configuration'), {
    code: 'VALIDATION',
    data: { issues },
  });
  return workflowPublishRefusals(workflowValidationIssues(error), effectiveConfig(after).objects);
}
const refusal = (more: Partial<WorkflowRefusal> & { code: string }): WorkflowRefusal => ({
  workflowId: WF,
  missing: [],
  paths: [],
  unreadable: false,
  ...more,
});

describe('the builder reads what the publish check writes', () => {
  it('a role run-as beyond the publisher: the cover issues, in order', () => {
    expect(read(bodyOf(asRole(ROLE.wide)))).toEqual({
      workflows: [
        refusal({
          code: 'run_as_exceeds',
          missing: [
            { kind: 'grant', grant: 'manageMembers' },
            { kind: 'action', typeId: VAULT, action: 'read' },
            { kind: 'hidden', typeId: TICKET, fieldId: F.secret },
          ],
        }),
      ],
      tooManyActive: false,
    });
  });

  it('a role run-as whose condition names a field hidden from the publisher: the condition issue', () => {
    expect(read(bodyOf(asRole(ROLE.conditioned)))).toEqual({
      workflows: [
        refusal({
          code: 'run_as_exceeds',
          missing: [{ kind: 'hidden', typeId: TICKET, fieldId: F.secret, action: 'read' }],
        }),
      ],
      tooManyActive: false,
    });
  });

  it('a trigger run-as writing beyond the publisher: the write issues, then the missing name', () => {
    const steps = [
      {
        id: STEP,
        type: 'updateRecord',
        target: { kind: 'trigger' },
        values: { [F.subject]: { formula: '"x"' }, [F.secret]: { formula: '"x"' } },
      },
    ];
    // The conditional reader updates nothing; the editor may not write the secret.
    expect(read(bodyOf(asTrigger, { steps }), { holder: conditionalReader }).workflows[0]).toEqual(
      refusal({
        code: 'run_as_exceeds',
        missing: [{ kind: 'write', step: STEP, action: 'update' }],
      }),
    );
    expect(read(bodyOf(asTrigger, { steps }))).toEqual({
      workflows: [
        refusal({
          code: 'run_as_exceeds',
          missing: [{ kind: 'writeField', step: STEP, field: F.secret }],
        }),
        refusal({ code: 'missing_ref', paths: [`steps.${STEP}.values.${F.secret}`] }),
      ],
      tooManyActive: false,
    });
  });

  it('a trigger run-as reading beyond the publisher: the read issues', () => {
    const body = bodyOf(asTrigger, {
      trigger: {
        kind: 'record',
        typeId: TICKET,
        on: ['created'],
        when: { formula: 'subject = "x"' },
      },
      steps: [
        {
          id: STEP,
          type: 'email',
          to: [{ formula: '"someone@example.test"' }],
          subject: { en: 'x' },
          body: { en: '{{ priority }}' },
        },
      ],
    });
    expect(read(body, { holder: conditionalReader })).toEqual({
      workflows: [
        refusal({
          code: 'run_as_exceeds',
          missing: [
            { kind: 'read', path: 'trigger.when', typeId: TICKET, field: F.subject },
            { kind: 'read', path: `steps.${STEP}.body.en`, typeId: TICKET, field: F.priority },
          ],
        }),
      ],
      tooManyActive: false,
    });
  });

  it('TUI04S01: who saved the record: a read of `updatedBy`, run as the person and run as a role', () => {
    const mail = {
      id: STEP,
      type: 'email',
      to: [{ formula: '"someone@example.test"' }],
      subject: { en: 'x' },
      body: { en: '{{ trigger_user }}' },
    };
    const saved = { kind: 'read', path: `steps.${STEP}`, typeId: TICKET, field: 'updatedBy' };
    // A notify step, whatever its text.
    expect(read(bodyOf(asTrigger), { holder: conditionalReader })).toEqual({
      workflows: [
        refusal({ code: 'run_as_exceeds', missing: [saved] as WorkflowRefusal['missing'] }),
      ],
      tooManyActive: false,
    });
    // The name in a mail of a run as a role: after what the role itself has beyond the publisher.
    expect(
      read(bodyOf(asRole(ROLE.conditioned), { steps: [mail] }), { holder: conditionalReader })
        .workflows[0],
    ).toEqual(
      refusal({
        code: 'run_as_exceeds',
        missing: [
          { kind: 'action', typeId: TICKET, action: 'read' },
          { kind: 'read', path: `steps.${STEP}.body.en`, typeId: TICKET, field: 'updatedBy' },
        ],
      }),
    );
    // A type the publisher cannot read at all: the place alone, naming nothing.
    const vault = { kind: 'record', typeId: VAULT, on: ['created'] };
    expect(
      read(bodyOf(asTrigger, { trigger: vault, steps: [mail] })).workflows.find(
        (w) => w.code === 'run_as_exceeds',
      ),
    ).toEqual(
      refusal({
        code: 'run_as_exceeds',
        missing: [{ kind: 'readAny', path: `steps.${STEP}.body.en` }],
      }),
    );
  });

  it('invalid_formula: the paths of the formulas naming what the publisher cannot see', () => {
    const body = bodyOf(asTrigger, {
      trigger: {
        kind: 'record',
        typeId: TICKET,
        on: ['created'],
        when: { formula: 'secret = "x"' },
      },
    });
    expect(read(body)).toEqual({
      workflows: [refusal({ code: 'invalid_formula', paths: ['trigger.when'] })],
      tooManyActive: false,
    });
  });

  it('missing_ref: the body paths of the names hidden from the publisher', () => {
    const body = bodyOf(asTrigger, {
      trigger: { kind: 'record', typeId: TICKET, on: ['updated'], fields: [F.subject, F.secret] },
    });
    expect(read(body)).toEqual({
      workflows: [refusal({ code: 'missing_ref', paths: ['trigger.fields.1'] })],
      tooManyActive: false,
    });
  });

  it('too_many_active: the limit, and nothing else', () => {
    expect(read(bodyOf(asTrigger), { activeLimit: 0 })).toEqual({
      workflows: [],
      tooManyActive: true,
    });
  });
});
