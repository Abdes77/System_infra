// The kind `workflow` (T08CS01, design part 8, 2.22 and 4.3; configuration.md §1.2, §2.10, §4.3,
// §5.9): format 2 holds workflows without a new version. A body is checked by the schema of
// `@erp/workflow` (a bad one is `invalid_shape` at the entry), a workflow names record types,
// fields and roles (users and connections are tenant data), `resolveConfig` gives nothing of a
// workflow, and `effectiveConfig` lists workflows last. Issues of a stack with workflows are
// asserted by code only: later steps add codes for workflows.
import { treeIssues } from '@erp/workflow';
import { describe, expect, it } from 'vitest';
import {
  type ConfigDoc,
  ConfigFormatError,
  type ConfigIssue,
  type ConfigLayer,
  type ConfigObject,
  type ConfigStack,
  effectiveConfig,
  OBJECT_KINDS,
  parseConfigDoc,
  referencedIds,
  resolveConfig,
  stackIssues,
  type WorkflowBody,
  workflowObjectBodySchema,
  workflowObjectInputSchema,
} from '../src/index.ts';
import { fixture } from './contract/helpers.ts';

const id = (n: number): string => `0190f108-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(9000);
const TYPE = id(1);
const OTHER_TYPE = id(2);
const FIELD = id(11);
const OTHER_FIELD = id(12);
const ROLE = id(21);
const BUTTON_ROLE = id(22);
const NOTIFY_ROLE = id(23);
const USER = id(31);
const CONNECTION = id(41);
const WORKFLOW = id(101);
const STEP = (n: number) => id(200 + n);

const recordType = (objectId: string, key: string): ConfigObject => ({
  id: objectId,
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: { en: key }, pluralName: { en: `${key}s` }, storage: 'json' },
});
const field = (objectId: string, typeId: string, key: string): ConfigObject => ({
  id: objectId,
  kind: 'field',
  key,
  rev: 1,
  body: { typeId, type: 'text', name: { en: key }, order: 1 },
});
const role = (objectId: string, key: string): ConfigObject => ({
  id: objectId,
  kind: 'role',
  key,
  rev: 1,
  body: {
    name: { en: key },
    grants: { customize: true },
    rules: { [TYPE]: { read: { allow: true } } },
  },
});
const workflow = (objectId: string, key: string, body: WorkflowBody): ConfigObject => ({
  id: objectId,
  kind: 'workflow',
  key,
  rev: 1,
  body,
});

/** A record trigger on TYPE with one step. */
const simple = (over: Partial<WorkflowBody> = {}): WorkflowBody => ({
  name: { en: 'Simple' },
  enabled: true,
  trigger: { kind: 'record', typeId: TYPE, on: ['created'] },
  runAs: { kind: 'trigger' },
  start: STEP(1),
  steps: [{ id: STEP(1), type: 'notify', to: { roles: [ROLE] }, title: { en: '{record}' } }],
  ...over,
});

/**
 * Names every kind of reference: the trigger's type and field, the `runAs` role, a role of the
 * recipients, fields of a step's type; and a user and a connection, which are no references.
 */
const everything: WorkflowBody = {
  name: { en: 'Everything' },
  enabled: true,
  trigger: { kind: 'record', typeId: TYPE, on: ['updated'], fields: [FIELD] },
  runAs: { kind: 'role', roleId: ROLE },
  start: STEP(1),
  steps: [
    {
      id: STEP(1),
      type: 'createRecord',
      typeId: OTHER_TYPE,
      values: { [OTHER_FIELD]: { formula: '"Follow up"' } },
      next: STEP(2),
    },
    {
      id: STEP(2),
      type: 'notify',
      to: { users: [USER], roles: [NOTIFY_ROLE] },
      title: { en: '{record} changed' },
      next: STEP(3),
    },
    {
      id: STEP(3),
      type: 'callConnector',
      connectionId: CONNECTION,
      operation: 'send',
      input: { text: { formula: '"Hi"' } },
    },
  ],
};

const docOf = (...objects: ConfigObject[]): ConfigDoc => ({ schemaVersion: 2, objects });
const live: ConfigObject[] = [
  recordType(TYPE, 'ticket'),
  recordType(OTHER_TYPE, 'task'),
  field(FIELD, TYPE, 'subject'),
  field(OTHER_FIELD, OTHER_TYPE, 'title'),
  role(ROLE, 'agent'),
  role(BUTTON_ROLE, 'lead'),
  role(NOTIFY_ROLE, 'boss'),
];
const stackOf = (...tenant: ConfigObject[]): ConfigStack => ({
  layers: [{ templateId: TEMPLATE, version: 1, doc: docOf(...live) }],
  doc: docOf(...tenant),
});
const codesAt = (issues: ConfigIssue[], objectId: string, code: string) =>
  issues.filter((i) => i.path === `objects.${objectId}` && i.code === code);
/** The issues a document fails with; `[]` when it opens. */
function formatIssues(doc: unknown): ConfigIssue[] {
  try {
    parseConfigDoc(doc);
    return [];
  } catch (error) {
    if (error instanceof ConfigFormatError) return error.issues;
    throw error;
  }
}

describe('the kind workflow (§1.2, §2.10)', () => {
  it('comes after theme in OBJECT_KINDS, just before view (part 9)', () => {
    expect(OBJECT_KINDS.at(-1)).toBe('view');
    expect(OBJECT_KINDS.indexOf('workflow')).toBe(OBJECT_KINDS.length - 2);
    expect(OBJECT_KINDS.indexOf('theme')).toBe(OBJECT_KINDS.length - 3);
  });

  it('accepts a valid body in a document of format 2, unchanged', () => {
    const doc = docOf(
      workflow(WORKFLOW, 'x_simple', simple()),
      workflow(id(102), 'x_all', everything),
    );
    const copy = structuredClone(doc);
    expect(parseConfigDoc(doc)).toEqual(copy);
    expect(doc).toEqual(copy);
    expect(workflowObjectBodySchema.safeParse(everything).success).toBe(true);
  });

  it.each([
    ['an unknown member', { ...simple(), extra: 1 }],
    ['no trigger', { ...simple(), trigger: undefined }],
    ['an unknown trigger kind', { ...simple(), trigger: { kind: 'email' } }],
    ['a step of an unknown type', { ...simple(), steps: [{ id: STEP(1), type: 'script' }] }],
    ['a step id that is no UUID', { ...simple(), start: 'first' }],
    ['a name without en', { ...simple(), name: { de: 'Einfach' } }],
    [
      'a schedule in an unknown time zone',
      {
        ...simple(),
        trigger: { kind: 'schedule', every: 'day', hour: 7, minute: 0, timeZone: 'Mars/Base' },
      },
    ],
    ['not an object', 'workflow'],
  ])('refuses %s as invalid_shape at objects.<id>', (_what, body) => {
    const doc = {
      schemaVersion: 2,
      objects: [{ id: WORKFLOW, kind: 'workflow', key: 'x_w', rev: 1, body }],
    };
    expect(codesAt(formatIssues(doc), WORKFLOW, 'invalid_shape')).toHaveLength(1);
    expect(workflowObjectBodySchema.safeParse(body).success).toBe(false);
  });

  it('reads a workflow whose event a later build brought, and refuses it on a stack', () => {
    const later = (trigger: object) =>
      docOf(
        role(ROLE, 'x_role'),
        recordType(TYPE, 'x_type'),
        workflow(WORKFLOW, 'x_w', {
          ...simple(),
          runAs: { kind: 'role', roleId: ROLE },
          trigger: { kind: 'event', ...trigger } as never,
        }),
      );
    for (const trigger of [
      { topic: 'advertising.unheard', where: { later: ['a'] } },
      { topic: 'advertising.started', where: { later: ['a'] } },
    ]) {
      const doc = later(trigger);
      expect(parseConfigDoc(doc)).toEqual(doc);
      expect(
        stackIssues({ layers: [], doc })
          .filter((i) => i.path === `objects.${WORKFLOW}`)
          .map((i) => i.code),
      ).toEqual(['invalid_workflow']);
      expect(workflowObjectInputSchema.safeParse(doc.objects.at(-1)?.body).success).toBe(false);
    }
  });

  it('keeps the other entries of a document judged on their own', () => {
    const doc = {
      schemaVersion: 2,
      objects: [
        recordType(TYPE, 'ticket'),
        { id: WORKFLOW, kind: 'workflow', key: 'x_w', rev: 1, body: { name: { en: 'Bad' } } },
      ],
    };
    const issues = formatIssues(doc);
    expect(codesAt(issues, WORKFLOW, 'invalid_shape')).toHaveLength(1);
    expect(issues.filter((i) => i.path === `objects.${TYPE}`)).toEqual([]);
  });
});

describe('references of a workflow (§4.3)', () => {
  it('names the record types, fields and roles, never users or connections', () => {
    const ids = referencedIds(workflow(WORKFLOW, 'x_all', everything));
    expect(ids).toEqual([TYPE, OTHER_TYPE, FIELD, OTHER_FIELD, ROLE, NOTIFY_ROLE].sort());
    expect(ids).not.toContain(USER);
    expect(ids).not.toContain(CONNECTION);
  });

  it('names the type and the roles of a button trigger', () => {
    const body = simple({ trigger: { kind: 'button', typeId: TYPE, roles: [BUTTON_ROLE] } });
    expect(referencedIds(workflow(WORKFLOW, 'x_b', body))).toEqual(
      [TYPE, BUTTON_ROLE, ROLE].sort(),
    );
  });

  it('names nothing of a body the schema refuses, nor of a tombstone', () => {
    const bad = { ...workflow(WORKFLOW, 'x_w', simple()), body: { name: 5 } } as never;
    expect(referencedIds(bad)).toEqual([]);
    const tombstone: ConfigObject = {
      id: WORKFLOW,
      kind: 'workflow',
      key: 'w',
      rev: 2,
      base: { layer: TEMPLATE, rev: 1 },
      removed: true,
    };
    expect(referencedIds(tombstone)).toEqual([]);
  });

  it('a stack whose workflow names only live objects has no missing_ref', () => {
    const issues = stackIssues(stackOf(workflow(WORKFLOW, 'x_all', everything)));
    expect(issues.filter((i) => i.code === 'missing_ref')).toEqual([]);
  });

  it.each([
    ['a role that is not live', simple({ runAs: { kind: 'role', roleId: id(29) } })],
    ['a button role that is not live', simple({ trigger: { kind: 'button', roles: [id(29)] } })],
    [
      'a record type that is not live',
      simple({ trigger: { kind: 'record', typeId: id(9), on: ['created'] } }),
    ],
    [
      'a field that is not live',
      simple({ trigger: { kind: 'record', typeId: TYPE, on: ['updated'], fields: [id(19)] } }),
    ],
    [
      'a field of another record type',
      simple({ trigger: { kind: 'record', typeId: TYPE, on: ['updated'], fields: [OTHER_FIELD] } }),
    ],
    [
      'a role as a field',
      simple({ trigger: { kind: 'record', typeId: TYPE, on: ['updated'], fields: [ROLE] } }),
    ],
    [
      'a field of a step that is not of its type',
      simple({
        steps: [
          {
            id: STEP(1),
            type: 'createRecord',
            typeId: OTHER_TYPE,
            values: { [FIELD]: { formula: '1' } },
          },
        ],
      }),
    ],
  ])('reports missing_ref at the workflow for %s', (_what, body) => {
    const issues = stackIssues(stackOf(workflow(WORKFLOW, 'x_w', body)));
    expect(codesAt(issues, WORKFLOW, 'missing_ref')).toEqual([
      { path: `objects.${WORKFLOW}`, code: 'missing_ref' },
    ]);
  });

  it('reports missing_ref when a role the workflow names is removed by a tombstone', () => {
    const tombstone: ConfigObject = {
      id: ROLE,
      kind: 'role',
      key: 'agent',
      rev: 2,
      base: { layer: TEMPLATE, rev: 1 },
      removed: true,
    };
    const issues = stackIssues(stackOf(tombstone, workflow(WORKFLOW, 'x_w', simple())));
    expect(codesAt(issues, WORKFLOW, 'missing_ref')).toHaveLength(1);
  });
});

describe('workflows in the effective configuration and in resolveConfig (§3.5, §5.9)', () => {
  const v2 = fixture<{ templateId: string; version: number; doc: ConfigDoc }>(
    'apps-template-v2',
    'v2',
  );
  const tenant = fixture<{ doc: ConfigDoc }>('tenant-workflows', 'v2').doc;
  const withoutWorkflows = (doc: ConfigDoc): ConfigDoc => ({
    ...doc,
    objects: doc.objects.filter((o) => o.kind !== 'workflow'),
  });
  const layer: ConfigLayer = { templateId: v2.templateId, version: v2.version, doc: v2.doc };
  const bare: ConfigLayer = { ...layer, doc: withoutWorkflows(v2.doc) };
  const ADMIN = '0190f100-0000-7000-8000-000000003501';
  const AGENT = '0190f100-0000-7000-8000-000000003502';

  it('lists workflows after every other kind but view (part 9), by id', () => {
    const objects = effectiveConfig({ layers: [layer], doc: tenant }).objects;
    const kinds = objects.map((o) => o.kind);
    const first = kinds.indexOf('workflow');
    const end = kinds.lastIndexOf('workflow') + 1;
    expect(first).toBeGreaterThan(0);
    expect(kinds.slice(first, end).every((k) => k === 'workflow')).toBe(true);
    expect(kinds.slice(first, end)).toHaveLength(5);
    expect(kinds.slice(end).every((k) => k === 'view')).toBe(true);
    const ids = objects.slice(first, end).map((o) => o.id);
    expect(ids).toEqual([...ids].sort());
    expect(new Set(kinds.slice(0, first)).has('workflow')).toBe(false);
  });

  it.each([
    ['the admin', [ADMIN]],
    ['an agent', [AGENT]],
    ['both', [ADMIN, AGENT]],
    ['nobody with a role', []],
  ])('gives %s the same result with the workflows as without them', (_who, roles) => {
    const user = { id: '0190f1aa-0000-7000-8000-000000000001' };
    const features = ['apps.tickets'];
    const withThem = resolveConfig({ layers: [layer], doc: tenant, features }, roles, user);
    const without = resolveConfig(
      { layers: [bare], doc: withoutWorkflows(tenant), features },
      roles,
      user,
    );
    expect(withThem).toEqual(without);
    expect(JSON.stringify(withThem)).not.toContain('"workflow"');
    expect(JSON.stringify(withThem)).not.toContain('x_daily_review');
  });
});

describe('the fixtures with workflows open (§11.5)', () => {
  const template = (v: 1 | 2) =>
    fixture<{ templateId: string; version: number; doc: ConfigDoc }>(`apps-template-v${v}`, 'v2');
  const tenant = fixture<{ on: string[]; doc: ConfigDoc }>('tenant-workflows', 'v2');
  /** The codes this step knows a stack with workflows by; later steps add their own. */
  const CODES = ['invalid_shape', 'missing_ref', 'duplicate_key', 'reserved_key', 'invalid_base'];
  const known = (issues: ConfigIssue[]) => issues.filter((i) => CODES.includes(i.code));
  const workflowsOf = (doc: ConfigDoc) =>
    doc.objects.flatMap((o) => (o.kind === 'workflow' && o.removed !== true ? [o] : []));

  it.each([1, 2] as const)('apps-template-v%s holds one workflow and its stack is sound', (v) => {
    const t = template(v);
    parseConfigDoc(t.doc);
    const layers = [{ templateId: t.templateId, version: t.version, doc: t.doc }];
    expect(known(stackIssues({ layers, doc: { schemaVersion: 2, objects: [] } }))).toEqual([]);
    const flows = workflowsOf(t.doc);
    expect(flows.map((o) => o.key)).toEqual(['new_ticket_alert']);
    for (const o of flows) expect(treeIssues(o.body), o.key).toEqual([]);
  });

  it('both template versions hold the same workflow', () => {
    expect(workflowsOf(template(1).doc)).toEqual(workflowsOf(template(2).doc));
  });

  it('tenant-workflows holds one workflow of each trigger kind on apps-template-v2', () => {
    expect(tenant.on).toEqual(['apps-template-v2.json']);
    parseConfigDoc(tenant.doc);
    const t = template(2);
    const stack = {
      layers: [{ templateId: t.templateId, version: t.version, doc: t.doc }],
      doc: tenant.doc,
    };
    expect(known(stackIssues(stack))).toEqual([]);
    const flows = workflowsOf(tenant.doc);
    expect(flows.map((o) => o.body.trigger.kind).sort()).toEqual([
      'button',
      'record',
      'schedule',
      'webhook',
    ]);
    for (const o of flows) {
      expect(o.key.startsWith('x_'), o.key).toBe(true);
      expect(treeIssues(o.body), o.key).toEqual([]);
      expect(o.body.steps.length, o.key).toBeGreaterThan(0);
      if (o.body.trigger.kind === 'schedule' || o.body.trigger.kind === 'webhook') {
        expect(o.body.runAs.kind, o.key).toBe('role');
      }
    }
  });
});
