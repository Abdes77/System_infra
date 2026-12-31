// The action `runOperation` (TBLK3S01, design part 60, 4.4 and 6; configuration.md §2.7, §4.3): a
// block of a page can name an operation of a module. The format checks its form only, so an
// operation nobody knows publishes and resolves; what `then` names is a reference like any other.
import { PART_NAME_PATTERN as REGISTRY_PATTERN } from '@erp/module-registry/names';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ACTION_KINDS,
  type Action,
  type BlockNode,
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigIssue,
  type ConfigObject,
  type ConfigStack,
  type DraftOp,
  isObjectPatch,
  OPERATION_ARGS_MAX,
  PART_NAME_PATTERN,
  parseConfigDoc,
  referencedIds,
  resolveConfig,
  stackIssues,
} from '../src/index.ts';
import { applyDraftOps, getPublished, publish } from '../src/server/index.ts';
import {
  docOf as fixtureDoc,
  publishFixtures,
  purgeTenants,
  tenantWith,
  userActor,
} from './contract/helpers.ts';

const id = (n: number): string => `0190f160-0000-7000-8000-${String(n).padStart(12, '0')}`;
const PAGE = id(301);
const OTHER = id(302);
const ROLE = id(21);
const NODE = (n: number) => id(400 + n);
const RUN = { do: 'runOperation', operation: 'members.invite' };
/** An action with another one after it. */
const followed = (then: unknown, action: Record<string, unknown> = RUN) => ({ ...action, then });

const page = (action: unknown, objectId = PAGE, key = 'x_home'): ConfigObject => ({
  id: objectId,
  kind: 'page',
  key,
  rev: 1,
  body: {
    title: { en: 'Home' },
    params: [{ name: 'member', type: 'id' }],
    vars: [{ name: 'tab', type: 'text' }],
    root: {
      id: NODE(0),
      type: 'stack',
      v: 1,
      settings: {},
      children: [
        {
          id: NODE(1),
          type: 'button',
          v: 1,
          settings: {},
          ...(action === undefined ? {} : { on: { press: action as Action } }),
        },
      ],
    },
  },
});
const docOf = (...objects: ConfigObject[]): ConfigDoc => ({ schemaVersion: 2, objects });
const stackOf = (...objects: ConfigObject[]): ConfigStack => ({
  layers: [],
  doc: docOf(...objects),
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
/** `count` operands under the names `a0`, `a1`, … */
const manyArgs = (count: number) =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [`a${i}`, { value: i }]));

const GOOD: [string, Record<string, unknown>][] = [
  ['an operation alone', RUN],
  ['no args at all', { ...RUN, args: {} }],
  [
    'an arg from each operand',
    {
      ...RUN,
      args: {
        email: { field: 'email' },
        amount: { value: { amount: 1250, currency: 'EUR' } },
        memberId: { var: 'page.member' },
        by: { var: 'user.id' },
      },
    },
  ],
  ['names to ask', { ...RUN, ask: ['email', 'roleIds'] }],
  ['an arg that is given and asked', { ...RUN, args: { email: { value: 'x' } }, ask: ['email'] }],
  [
    '40 args and 40 names to ask',
    {
      ...RUN,
      args: manyArgs(OPERATION_ARGS_MAX),
      ask: Object.keys(manyArgs(OPERATION_ARGS_MAX)),
    },
  ],
  ['then openPage', followed({ do: 'openPage', pageId: PAGE })],
  [
    'then openDrawer with a member of the answer',
    followed({ do: 'openDrawer', pageId: PAGE, params: { member: { field: 'id' } } }),
  ],
  ['then openModal', followed({ do: 'openModal', pageId: PAGE })],
  [
    'then setVariable of the page',
    followed({ do: 'setVariable', name: 'tab', value: { value: 'done' } }),
  ],
  ['an operation nobody knows', { do: 'runOperation', operation: 'nobody.knowsThis' }],
];

const BAD: [string, Record<string, unknown>][] = [
  ['no operation', { do: 'runOperation' }],
  ['an operation that is no string', { do: 'runOperation', operation: 5 }],
  ['a name without a module', { do: 'runOperation', operation: 'invite' }],
  ['a name of three parts', { do: 'runOperation', operation: 'members.roles.set' }],
  ['a name in upper case', { do: 'runOperation', operation: 'Members.invite' }],
  ['a name with a line break', { do: 'runOperation', operation: 'members.invite\n' }],
  ['a name of 41 characters', { do: 'runOperation', operation: `members.${'a'.repeat(41)}` }],
  ['an empty name', { do: 'runOperation', operation: '' }],
  ['another member', { ...RUN, confirm: false }],
  ['a member of another action', { ...RUN, pageId: PAGE }],
  ['args that are a list', { ...RUN, args: [{ value: 1 }] }],
  ['an arg that is no operand', { ...RUN, args: { email: 'x' } }],
  ['an operand of another form', { ...RUN, args: { email: { ask: true } } }],
  ['an operand with two members', { ...RUN, args: { email: { value: 'x', field: 'y' } } }],
  ['an operand of an unknown variable', { ...RUN, args: { email: { var: 'secrets.key' } } }],
  ['an operand of a list', { ...RUN, args: { roleIds: { value: [ROLE] } } }],
  ['an arg name of another form', { ...RUN, args: { 'e-mail': { value: 'x' } } }],
  ['an arg named __proto__', { ...RUN, args: JSON.parse('{"__proto__":{"value":1}}') }],
  ['41 args', { ...RUN, args: manyArgs(41) }],
  ['ask that is no list', { ...RUN, ask: 'email' }],
  ['ask without a name', { ...RUN, ask: [] }],
  ['ask with a name twice', { ...RUN, ask: ['email', 'roleIds', 'email'] }],
  ['ask with a name of another form', { ...RUN, ask: ['roleIds.0'] }],
  ['41 names to ask', { ...RUN, ask: Object.keys(manyArgs(41)) }],
  ['then createRecord', followed({ do: 'createRecord', typeId: id(1), values: {} })],
  [
    'then updateRecord',
    followed({ do: 'updateRecord', typeId: id(1), id: { field: 'id' }, values: {} }),
  ],
  ['then runWorkflow', followed({ do: 'runWorkflow', workflowId: id(101) })],
  ['then runOperation', followed(RUN)],
  ['then an unknown action', followed({ do: 'runScript' })],
  ['then null', followed(null)],
  ['then a list of actions', followed([{ do: 'openPage', pageId: PAGE }])],
  ['then with another member', followed(followed(RUN, { do: 'openPage', pageId: PAGE }))],
  ['then openPage without a page', followed({ do: 'openPage' })],
  [
    'then setVariable of no variable of the page',
    followed({ do: 'setVariable', name: 'mode', value: { value: 'x' } }),
  ],
  [
    'then setVariable of a page parameter',
    followed({ do: 'setVariable', name: 'member', value: { value: 'x' } }),
  ],
];

describe('the action runOperation (§2.7)', () => {
  it('is the last of the eight ACTION_KINDS, and the format stays 2', () => {
    expect(ACTION_KINDS.at(-1)).toBe('runOperation');
    expect(ACTION_KINDS).toHaveLength(8);
    expect(CONFIG_SCHEMA_VERSION).toBe(2);
  });

  it('names an operation by the pattern of the module registry, given again by @erp/config', () => {
    expect(PART_NAME_PATTERN).toBe(REGISTRY_PATTERN);
  });

  it.each(GOOD)('a page with %s parses, unchanged', (_what, action) => {
    const doc = docOf(page(action));
    const text = JSON.stringify(doc);
    expect(JSON.stringify(parseConfigDoc(doc))).toBe(text);
    expect(JSON.stringify(doc)).toBe(text);
  });

  it.each(BAD)('refuses %s as invalid_shape at the page', (_what, action) => {
    expect(formatIssues(docOf(page(action)))).toEqual([
      { path: `objects.${PAGE}`, code: 'invalid_shape' },
    ]);
  });

  it('a patch entry holds the good forms and none with a bad `then`', () => {
    const patch = (action: unknown) => ({
      nodes: { [NODE(1)]: { on: { set: { press: action } } } },
    });
    for (const [what, action] of GOOD)
      expect(isObjectPatch('page', patch(action)), what).toBe(true);
    // Whether a variable is one of the page is known only once the patch is applied.
    for (const [what, action] of BAD.filter(([w]) => !w.startsWith('then setVariable'))) {
      expect(isObjectPatch('page', patch(action)), what).toBe(false);
    }
  });
});

describe('what the action names (§4.3)', () => {
  it.each(['openPage', 'openDrawer', 'openModal'])('the page in a then of %s, once', (what) => {
    const then = { do: what, pageId: OTHER };
    expect(referencedIds(page({ ...RUN, then }))).toEqual([OTHER]);
    expect(stackIssues(stackOf(page({ ...RUN, then }), page(undefined, OTHER, 'x_two')))).toEqual(
      [],
    );
    expect(stackIssues(stackOf(page({ ...RUN, then })))).toEqual([
      { path: `objects.${PAGE}`, code: 'missing_ref' },
    ]);
  });

  it('an id of another kind in then is a missing_ref too', () => {
    const role: ConfigObject = {
      id: ROLE,
      kind: 'role',
      key: 'x_agent',
      rev: 1,
      body: { name: { en: 'Agent' }, grants: {}, rules: {} },
    };
    const then = { do: 'openPage', pageId: ROLE };
    expect(stackIssues(stackOf(page({ ...RUN, then }), role))).toEqual([
      { path: `objects.${PAGE}`, code: 'missing_ref' },
    ]);
  });

  it('neither the operation, its args, the asked names nor a variable is a reference', () => {
    const then = { do: 'setVariable', name: 'tab', value: { field: OTHER } };
    const action = { ...RUN, args: { memberId: { value: OTHER } }, ask: ['email'], then };
    expect(referencedIds(page(action))).toEqual([]);
    expect(stackIssues(stackOf(page(action)))).toEqual([]);
  });
});

describe('an operation nobody knows', () => {
  const action = {
    do: 'runOperation',
    operation: 'nobody.knowsThis',
    args: { memberId: { var: 'page.member' } },
    ask: ['reason'],
    // biome-ignore lint/suspicious/noThenProperty: `then` is the member of the format that names what follows an operation (part-60 4.4)
    then: { do: 'setVariable', name: 'tab', value: { field: 'id' } },
  };
  beforeAll(() => publishFixtures('crm-template-v1'));
  afterAll(() => purgeTenants());

  it('publishes, and resolves to the page as it was written', async () => {
    const tenant = await tenantWith(fixtureDoc('tenant-empty'));
    const { rev: _rev, ...object } = page(action);
    await applyDraftOps(tenant.db, userActor, {
      expectedRev: 0,
      ops: [{ op: 'add', object } as DraftOp],
    });
    const version = await publish(tenant.db, userActor, { baseVersion: 1, expectedRev: 1 });
    expect(version).toMatchObject({ version: 2, source: 'publish' });

    const published = await getPublished(tenant.db);
    const resolved = resolveConfig({ layers: [], doc: published?.doc, features: [] }, [], {
      id: userActor.userId,
    });
    const root = resolved.pages.find((p) => p.id === PAGE)?.root as BlockNode;
    expect(root.children?.[0]?.on).toEqual({ press: action });
  });
});
