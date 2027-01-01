// The action `runWorkflow` (T08CS02, design part 8, 2.23 and 4.3; configuration.md §2.7, §4.3): a
// block of a page can name a workflow to start. The format checks its shape, `referencedIds` of
// the page names the workflow, and a workflow that is not live is a `missing_ref`.
import { describe, expect, it } from 'vitest';
import {
  ACTION_KINDS,
  type Action,
  type BlockNode,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigIssue,
  type ConfigObject,
  type ConfigStack,
  parseConfigDoc,
  referencedIds,
  stackIssues,
  type WorkflowBody,
} from '../src/index.ts';

const id = (n: number): string => `0190f108-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(9000);
const TYPE = id(1);
const ROLE = id(21);
const PAGE = id(301);
const WORKFLOW = id(101);
const STEP = id(201);
const NODE = (n: number) => id(400 + n);

const workflow = (objectId: string): ConfigObject => {
  const body: WorkflowBody = {
    name: { en: 'Alert' },
    enabled: true,
    trigger: { kind: 'record', typeId: TYPE, on: ['created'] },
    runAs: { kind: 'trigger' },
    start: STEP,
    steps: [{ id: STEP, type: 'notify', to: { roles: [ROLE] }, title: { en: '{record}' } }],
  };
  return { id: objectId, kind: 'workflow', key: 'x_alert', rev: 1, body };
};
const button = (action: unknown): BlockNode => ({
  id: NODE(1),
  type: 'button',
  v: 1,
  settings: {},
  on: { press: action as Action },
});
const page = (action: unknown, objectId = PAGE): ConfigObject => ({
  id: objectId,
  kind: 'page',
  key: 'x_home',
  rev: 1,
  body: {
    title: { en: 'Home' },
    params: [],
    vars: [],
    root: { id: NODE(0), type: 'stack', v: 1, settings: {}, children: [button(action)] },
  },
});
const docOf = (...objects: ConfigObject[]): ConfigDoc => ({ schemaVersion: 2, objects });
const stackOf = (...tenant: ConfigObject[]): ConfigStack => ({
  layers: [
    {
      templateId: TEMPLATE,
      version: 1,
      doc: docOf(
        {
          id: TYPE,
          kind: 'record_type',
          key: 'ticket',
          rev: 1,
          body: { name: { en: 'Ticket' }, pluralName: { en: 'Tickets' }, storage: 'json' },
        },
        {
          id: ROLE,
          kind: 'role',
          key: 'agent',
          rev: 1,
          body: { name: { en: 'Agent' }, grants: {}, rules: {} },
        },
      ),
    },
  ],
  doc: docOf(...tenant),
});
function formatIssues(doc: unknown): ConfigIssue[] {
  try {
    parseConfigDoc(doc);
    return [];
  } catch (error) {
    if (error instanceof ConfigFormatError) return error.issues;
    throw error;
  }
}

describe('the action runWorkflow (§2.7, §4.3)', () => {
  it('is the seventh of ACTION_KINDS, the last before runOperation (part 60)', () => {
    expect(ACTION_KINDS.indexOf('runWorkflow')).toBe(6);
    expect(ACTION_KINDS.slice(7)).toEqual(['runOperation']);
  });

  it.each([
    ['a workflow id', { do: 'runWorkflow', workflowId: WORKFLOW }],
    ['a field operand', { do: 'runWorkflow', workflowId: WORKFLOW, recordId: { field: 'id' } }],
    ['a value operand', { do: 'runWorkflow', workflowId: WORKFLOW, recordId: { value: 'x' } }],
    ['a page variable', { do: 'runWorkflow', workflowId: WORKFLOW, recordId: { var: 'page.r' } }],
  ])('a page with %s parses, unchanged', (_what, action) => {
    const doc = docOf(page(action));
    const copy = structuredClone(doc);
    expect(parseConfigDoc(doc)).toEqual(copy);
    expect(doc).toEqual(copy);
  });

  it.each([
    ['no workflowId', { do: 'runWorkflow' }],
    ['a workflowId that is no id', { do: 'runWorkflow', workflowId: 'alert' }],
    ['a workflowId that is no string', { do: 'runWorkflow', workflowId: 5 }],
    ['an unknown member', { do: 'runWorkflow', workflowId: WORKFLOW, input: {} }],
    ['a recordId that is no operand', { do: 'runWorkflow', workflowId: WORKFLOW, recordId: 'x' }],
    ['a bad variable operand', { do: 'runWorkflow', workflowId: WORKFLOW, recordId: { var: 'x' } }],
  ])('refuses %s as invalid_shape at the page', (_what, action) => {
    const issues = formatIssues(docOf(page(action)));
    expect(
      issues.filter((i) => i.path === `objects.${PAGE}` && i.code === 'invalid_shape'),
    ).toHaveLength(1);
  });

  it('the page names the workflow, each once', () => {
    const object = page({ do: 'runWorkflow', workflowId: WORKFLOW });
    expect(referencedIds(object)).toEqual([WORKFLOW]);
    const twice = page({ do: 'runWorkflow', workflowId: WORKFLOW });
    (twice.body as { root: BlockNode }).root.children?.push({
      ...button({ do: 'runWorkflow', workflowId: WORKFLOW, recordId: { field: 'id' } }),
      id: NODE(2),
    });
    expect(referencedIds(twice)).toEqual([WORKFLOW]);
  });

  it('a live workflow is no missing_ref; one that is not live is, at the page', () => {
    const action = { do: 'runWorkflow', workflowId: WORKFLOW };
    const ok = stackIssues(stackOf(page(action), workflow(WORKFLOW)));
    expect(ok.filter((i) => i.code === 'missing_ref')).toEqual([]);

    const missing = stackIssues(stackOf(page(action)));
    expect(missing.filter((i) => i.code === 'missing_ref')).toEqual([
      { path: `objects.${PAGE}`, code: 'missing_ref' },
    ]);
  });

  it('an id of another kind is a missing_ref too', () => {
    const issues = stackIssues(stackOf(page({ do: 'runWorkflow', workflowId: TYPE })));
    expect(issues.filter((i) => i.code === 'missing_ref')).toEqual([
      { path: `objects.${PAGE}`, code: 'missing_ref' },
    ]);
  });
});
