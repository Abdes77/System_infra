// The workspace the tests of the workflow editor work in: a record type, a role and one workflow of
// each trigger kind; and the bodies the check in the browser is held to. No React, no `.tsx`
// module: the server's test (`packages/server/test/workflows/browser-check.test.ts`) imports it.
import type { ConfigDoc, ConfigLayer, WorkflowBody } from '@erp/config';

export const id = (n: number) => `0190f300-0000-7000-8000-${String(n).padStart(12, '0')}`;
export const TEMPLATE = id(9);
export const DEAL = id(10);
export const TITLE = id(11);
export const STAGE = id(12);
export const SALES = id(41);
/** A role for the customers of the portal: no form of a workflow offers it. */
export const CUSTOMERS = id(42);
export const ON_DEAL = id(51);
export const EVERY_MONDAY = id(52);
export const ON_BUTTON = id(53);
export const ON_CALL = id(54);
export const STEP = id(61);
export const STEP_2 = id(62);

export const ALL_FEATURES = [
  'core',
  'builder',
  'workflows.core',
  'workflows.schedule',
  'workflows.incoming',
  'workflows.approvals',
];

const text = (en: string) => ({ en });

export const flow = (
  name: string,
  trigger: WorkflowBody['trigger'],
  more: Partial<WorkflowBody> = {},
): WorkflowBody => ({
  name: text(name),
  enabled: false,
  trigger,
  runAs: { kind: 'role', roleId: SALES },
  steps: [],
  ...more,
});

export const FOUR: { id: string; key: string; body: WorkflowBody }[] = [
  {
    id: ON_DEAL,
    key: 'a_deal',
    body: flow(
      'Tell sales',
      { kind: 'record', typeId: DEAL, on: ['updated'], fields: [STAGE] },
      {
        enabled: true,
        start: STEP,
        steps: [
          { id: STEP, type: 'wait', hours: 1, next: STEP_2 },
          { id: STEP_2, type: 'wait', hours: 2 },
        ],
      },
    ),
  },
  {
    id: EVERY_MONDAY,
    key: 'b_monday',
    body: flow('Weekly summary', {
      kind: 'schedule',
      every: 'week',
      weekday: 1,
      hour: 8,
      minute: 0,
      timeZone: 'Europe/Stockholm',
    }),
  },
  { id: ON_BUTTON, key: 'c_button', body: flow('Check deal', { kind: 'button', typeId: DEAL }) },
  { id: ON_CALL, key: 'd_call', body: flow('From the web', { kind: 'webhook', inputs: [] }) },
];

export function layerOf(workflows: typeof FOUR): ConfigLayer {
  return {
    templateId: TEMPLATE,
    version: 1,
    doc: {
      schemaVersion: 1,
      objects: [
        {
          id: DEAL,
          kind: 'record_type',
          key: 'deal',
          rev: 1,
          body: {
            name: text('Deal'),
            pluralName: text('Deals'),
            storage: 'json',
            labelFieldId: TITLE,
          },
        },
        {
          id: TITLE,
          kind: 'field',
          key: 'title',
          rev: 1,
          body: { typeId: DEAL, type: 'text', name: text('Title'), order: 10, required: true },
        },
        {
          id: STAGE,
          kind: 'field',
          key: 'stage',
          rev: 1,
          body: { typeId: DEAL, type: 'text', name: text('Stage'), order: 20 },
        },
        {
          id: SALES,
          kind: 'role',
          key: 'sales',
          rev: 1,
          body: { name: text('Sales'), grants: {}, rules: {} },
        },
        {
          id: CUSTOMERS,
          kind: 'role',
          key: 'customers',
          rev: 1,
          body: { name: text('Customers'), audience: 'portal', grants: {}, rules: {} },
        },
        ...workflows.map((w) => ({ ...w, kind: 'workflow' as const, rev: 1 })),
      ],
    } satisfies ConfigDoc,
  };
}

const UNKNOWN = id(99);
/** Bodies, and the path and code of each problem the check finds in the workspace above. */
export const CHECKED_BODIES: [name: string, body: unknown, problems: [string, string][]][] = [
  ['a sound body', flow('ok', { kind: 'button', typeId: DEAL }), []],
  [
    'a schedule that runs as its starter',
    flow(
      's',
      { kind: 'schedule', every: 'hour', minute: 0, timeZone: 'Europe/Stockholm' },
      { runAs: { kind: 'trigger' } },
    ),
    [['runAs', 'run_as_required']],
  ],
  [
    'an incoming call that runs as its starter',
    flow('c', { kind: 'webhook', inputs: [] }, { runAs: { kind: 'trigger' } }),
    [['runAs', 'run_as_required']],
  ],
  [
    'a record trigger on a type that is gone',
    flow('r', { kind: 'record', typeId: UNKNOWN, on: ['updated'], fields: [STAGE] }),
    [
      ['trigger.fields.0', 'missing_ref'],
      ['trigger.typeId', 'missing_ref'],
      ['trigger.typeId', 'trigger_needs_type'],
    ],
  ],
  [
    'a role and a field that are gone',
    flow(
      'r',
      { kind: 'record', typeId: DEAL, on: ['updated'], fields: [STAGE, UNKNOWN] },
      { runAs: { kind: 'role', roleId: UNKNOWN } },
    ),
    [
      ['runAs.roleId', 'missing_ref'],
      ['trigger.fields.1', 'missing_ref'],
    ],
  ],
  [
    'a role of the portal, to run as and for a button',
    flow(
      'c',
      { kind: 'button', roles: [SALES, CUSTOMERS] },
      { runAs: { kind: 'role', roleId: CUSTOMERS } },
    ),
    [
      ['runAs.roleId', 'missing_ref'],
      ['trigger.roles.1', 'missing_ref'],
    ],
  ],
  [
    'a button on a type and for a role that are gone',
    flow('b', { kind: 'button', typeId: UNKNOWN, roles: [SALES, UNKNOWN] }),
    [
      ['trigger.roles.1', 'missing_ref'],
      ['trigger.typeId', 'missing_ref'],
    ],
  ],
  [
    'a step that names a role that is gone, and a person, whom the draft does not hold',
    flow(
      'n',
      { kind: 'button' },
      {
        start: STEP,
        steps: [
          {
            id: STEP,
            type: 'approval',
            title: { en: 'Ok?' },
            approvers: { roles: [SALES, UNKNOWN], users: [UNKNOWN] },
            mode: 'any',
          } as never,
        ],
      },
    ),
    [[`steps.${STEP}.approvers.roles.1`, 'missing_ref']],
  ],
  [
    'a formula with an unknown name',
    flow('f', { kind: 'record', typeId: DEAL, on: ['created'], when: { formula: 'nothing = 1' } }),
    [['trigger.when', 'unknown_name']],
  ],
  [
    'a step that is never reached',
    flow('t', { kind: 'button' }, { steps: [{ id: STEP, type: 'wait', hours: 1 }] }),
    [['start', 'start_missing']],
  ],
  [
    'a body of the wrong shape',
    { ...flow('x', { kind: 'button' }), more: 1 },
    [['more', 'invalid_shape']],
  ],
];
